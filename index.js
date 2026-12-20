// Prompt-on-demand bundle for DeepSeek Harness.
//
// The bundle uses public DSH extension points only:
//   - system-prompt/assemble (waterfall) to observe the full assembled prompt,
//     archive its sections, then return a tiny complete presentation;
//   - agent/pre-step (prepended waterfall) to archive skill catalogs and keep
//     them out of model requests;
//   - ctx.tools.register for prompt_read, plus per-agent short tool stubs;
//   - agent/created|disposed for per-agent lazy tool definitions.
//
// Sections owned by a different complete prompt (for example adaptive-harness
// in its lean tier) are archived but never replaced: the host restores that
// complete section after every waterfall and would reject a second one.
import { readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { oneLineSummary, TOOL_SUMMARIES } from './tool-summaries.js';

export const name = 'prompt-on-demand';
export const inject = ['tools', 'systemPrompt', 'agents'];

export const TOOL_NAME = 'prompt_read';
export const CORE_SECTION = 'prompt-on-demand:core';
export const TOOL_MANUAL_PREFIX = 'tool:';
export { TOOL_SUMMARIES };
const DEFAULT_LIMIT = 12000;
const MAX_LIMIT = 20000;
const CORE_TEXT = readFileSync(new URL('./core.md', import.meta.url), 'utf8').trim();

const LABELS = Object.freeze({
  'harness:identity': 'DSH 身份与总则',
  'deployment:persona-prefix': '模型与角色前缀',
  'plugin:dsh-imagegen': 'AI 生图插件（dsh-imagegen）',
  'free-search:engines': '联网搜索与图片检索（free-search）',
  'context:file-reference': '文件引用（@ 路径）',
  'tool:pwsh': 'pwsh 工具细则',
  'tool:read': 'read 工具细则',
  'tool:write': 'write 工具细则',
  'tool:edit': 'edit 工具细则',
  'tool:apply_patch': 'apply_patch 工具细则',
  'tool:glob': 'glob 工具细则',
  'tool:grep': 'grep 工具细则',
  'tool:jobs': '后台任务工具细则',
  'tool:pty': '持久终端（pty）细则',
  'tool:pty-panel': '终端侧边面板细则',
  'tool:web_search': 'web_search 工具细则',
  'tool:web_fetch': 'web_fetch 工具细则',
  'tool:session-query': '历史会话查询工具细则',
  'tool:goal': 'goal 目标工具细则',
  'tool:schedule': '定时任务工具细则',
  'tool:workflow': 'workflow 多代理编排细则',
  'tool:subagent': '子 Agent 委派细则',
  'computer-use:dsh-cua': '桌面控制（computer-use）细则',
  'adaptive:guided:method': 'Adaptive guided 工作法',
  'mcp-resource-servers': 'MCP 资源服务器',
  'mcp:context7': 'MCP server: context7',
  'mcp:kensaku': 'MCP server: kensaku',
  'ui:deliverable-file-references': '交付文件与图片引用',
  'harness:source': 'DSH 源码目录与工作区关系',
  'app:web-surface': 'DSH Web GUI 交互规则',
});

function warn(ctx, ...args) {
  try {
    ctx.logger?.warn?.('[prompt-on-demand]', ...args);
  } catch {
    // Logging must never break an agent request.
  }
}

function expandHome(value) {
  if (value === '~') return os.homedir();
  if (/^~[\\/]/.test(value)) return path.join(os.homedir(), value.slice(2));
  return value;
}

function clampInteger(value, fallback, min, max) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function resolveConfig(raw) {
  const libraryDir = typeof raw.libraryDir === 'string' && raw.libraryDir.trim() !== ''
    ? path.resolve(expandHome(raw.libraryDir.trim()))
    : path.join(os.homedir(), '.dsh', 'prompt-library');
  return {
    libraryDir,
    takeoverPrompt: raw.takeoverPrompt !== false,
    archiveSystemSections: raw.archiveSystemSections !== false,
    archiveAndSuppressSkillCatalog: raw.archiveAndSuppressSkillCatalog !== false,
    defaultLimit: clampInteger(raw.defaultLimit, DEFAULT_LIMIT, 200, MAX_LIMIT),
    maxLimit: MAX_LIMIT,
  };
}

export function slugifySectionName(value) {
  const slug = String(value)
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .toLowerCase();
  return slug || 'section';
}

function collapse(value, maximum = 120) {
  const text = String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[`*_>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maximum) return text;
  return `${text.slice(0, Math.max(0, maximum - 1)).trimEnd()}…`;
}

export function deriveSummary(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim());
  const candidate = lines.find(line => line !== '' && !/^#{1,6}\s/.test(line) && !line.startsWith('```'))
    ?? lines.find(line => line !== '')
    ?? '';
  return collapse(candidate.replace(/^[-*>]\s+/, ''), 108);
}

function quoteMeta(value) {
  return JSON.stringify(String(value ?? '').replace(/\s+/g, ' ').trim());
}

function buildDoc(meta, body) {
  const lines = ['---', `title: ${quoteMeta(meta.title)}`, `summary: ${quoteMeta(meta.summary)}`, `source: ${quoteMeta(meta.source)}`];
  if (meta.section !== undefined) lines.push(`section: ${quoteMeta(meta.section)}`);
  if (meta.order !== undefined) lines.push(`order: ${Number(meta.order)}`);
  if (Array.isArray(meta.tags) && meta.tags.length > 0) lines.push(`tags: ${JSON.stringify(meta.tags)}`);
  lines.push(`updated: ${quoteMeta(meta.updated)}`, '---', '', String(body).trim(), '');
  return lines.join('\n');
}

export function parseDoc(raw) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return { meta: {}, body: text.trim() };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = /^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
    if (!field) continue;
    let value = field[2].trim();
    if (value.startsWith('"') || value.startsWith('[') || value.startsWith('{')) {
      try { value = JSON.parse(value); } catch { /* keep the literal string */ }
    }
    if (field[1] === 'order' && value !== '' && Number.isFinite(Number(value))) {
      meta[field[1]] = Number(value);
    } else {
      meta[field[1]] = value;
    }
  }
  return { meta, body: text.slice(match[0].length).trim() };
}

async function readUtf8IfExists(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return null;
    throw error;
  }
}

function messageText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n');
}

async function readCatalog(libraryDir) {
  const entries = [];
  async function walk(dir, prefix) {
    let children;
    try {
      children = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error && typeof error === 'object' && error.code === 'ENOENT') return;
      throw error;
    }
    children.sort((left, right) => left.name.localeCompare(right.name));
    for (const child of children) {
      if (child.name.startsWith('.')) continue;
      const fullPath = path.join(dir, child.name);
      if (child.isDirectory()) {
        await walk(fullPath, `${prefix}${child.name}/`);
      } else if (child.isFile() && child.name.toLowerCase().endsWith('.md')) {
        const raw = await readFile(fullPath, 'utf8');
        const { meta, body } = parseDoc(raw);
        const id = `${prefix}${child.name.slice(0, -3)}`;
        const heading = /^#\s+(.+)$/m.exec(body)?.[1];
        const numericOrder = Number(meta.order);
        entries.push({
          id,
          title: typeof meta.title === 'string' && meta.title ? meta.title : collapse(heading ?? path.basename(id), 72),
          summary: typeof meta.summary === 'string' && meta.summary ? meta.summary : deriveSummary(body),
          source: typeof meta.source === 'string' ? meta.source : (id.startsWith('system/') ? 'system-section' : 'guide'),
          order: Number.isFinite(numericOrder) ? numericOrder : 100000,
          tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
          section: typeof meta.section === 'string' ? meta.section : undefined,
          chars: body.length,
          body,
        });
      }
    }
  }
  await walk(libraryDir, '');
  return entries;
}

async function readArchivedSkills(libraryDir) {
  const raw = await readUtf8IfExists(path.join(libraryDir, 'runtime', 'skill-catalog.json'));
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.entries)) return [];
    return parsed.entries
      .filter(entry => typeof entry?.name === 'string' && entry.name !== '')
      .map(entry => ({ name: entry.name, description: typeof entry.description === 'string' ? entry.description : '' }));
  } catch {
    return [];
  }
}

function catalogText(entries, skills) {
  const guides = entries.filter(entry => entry.id.startsWith('guides/')).sort((a, b) => a.id.localeCompare(b.id));
  const archived = entries.filter(entry => !entry.id.startsWith('guides/')).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const line = entry => `- ${entry.id}（${entry.chars} 字符）：${entry.title} — ${collapse(entry.summary, 96)}`;
  const output = [
    '提示词库目录（长尾参考，不是常驻规则的替代；仅在本任务确实需要专业细则时查阅，不要例行全量加载）。',
    '',
    'tools/ —— 工具细则（不列在磁盘目录中）：工具表只保留每个工具的一行简介；首次使用某个工具前，用 prompt_read({id:"tool:<工具名>"}) 读取它的原始说明、参数定义并加载完整定义，加载后下一步起可直接调用。',
  ];
  if (guides.length > 0) {
    output.push('', 'guides/ —— 可选的长尾补充指南：', ...guides.map(line));
  }
  output.push('', 'system/ —— 原系统提示词中专业工具/插件的详细说明归档：',
    ...(archived.length > 0 ? archived.map(line) : ['- （暂无：下次模型装配提示词时自动归档）']));
  if (skills.length > 0) {
    output.push('', `已归档技能摘要（共 ${skills.length} 个；用 prompt_read({id:"skill:<名称>"}) 看摘要，用 skill({name:"<名称>"}) 加载正文）：`, skills.map(skill => skill.name).join(', '));
  }
  output.push('', '读取：prompt_read({id:"条目 id"})；搜索：prompt_read({query:"关键词"})。长文默认每次最多返回 12000 字符，按返回的 nextOffset 继续。');
  return output.join('\n');
}

function searchEntries(entries, skills, query, maximum = 12) {
  const terms = String(query).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (terms.length === 0) return 'query 不能为空。请用 prompt_read({}) 查看目录。';
  const scored = [];
  for (const entry of entries) {
    const id = entry.id.toLowerCase();
    const title = entry.title.toLowerCase();
    const tags = entry.tags.join(' ').toLowerCase();
    const summary = entry.summary.toLowerCase();
    const body = entry.body.toLowerCase();
    const haystack = `${id}\n${title}\n${tags}\n${summary}\n${body}`;
    if (!terms.some(term => haystack.includes(term))) continue;
    let score = 0;
    let firstBodyHit = -1;
    for (const term of terms) {
      let termScore = 0;
      if (id.includes(term)) termScore += 8;
      if (title.includes(term)) termScore += 5;
      if (tags.includes(term)) termScore += 4;
      if (summary.includes(term)) termScore += 2;
      const hit = body.indexOf(term);
      if (hit >= 0) {
        termScore += 1;
        if (firstBodyHit < 0 || hit < firstBodyHit) firstBodyHit = hit;
      }
      // Every matching term contributes; entries matching more terms rank higher.
      if (termScore > 0) score += termScore + 2;
    }
    const snippet = firstBodyHit >= 0
      ? collapse(body.slice(Math.max(0, firstBodyHit - 42), firstBodyHit + 115), 140)
      : collapse(entry.summary, 140);
    scored.push({ score, id: entry.id, title: entry.title, chars: entry.chars, snippet });
  }
  for (const skill of skills) {
    const name = skill.name.toLowerCase();
    const description = skill.description.toLowerCase();
    const haystack = `skill:${name}\n${description}`;
    if (!terms.some(term => haystack.includes(term))) continue;
    let score = 0;
    for (const term of terms) {
      let termScore = 0;
      if (name.includes(term)) termScore += 6;
      if (description.includes(term)) termScore += 2;
      if (termScore > 0) score += termScore + 2;
    }
    scored.push({ score, id: `skill:${skill.name}`, title: `技能摘要：${skill.name}`, chars: skill.description.length, snippet: collapse(skill.description, 140) });
  }
  scored.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
  if (scored.length === 0) return `没有匹配 “${collapse(query, 80)}” 的条目。可换关键词，或用 prompt_read({}) 查看目录。`;
  const shown = scored.slice(0, maximum);
  return [
    `找到 ${scored.length} 条匹配，显示前 ${shown.length} 条（按相关度排序）：`,
    ...shown.map(hit => `- ${hit.id}（${hit.chars} 字符）：${hit.title} — ${hit.snippet}`),
    '',
    '读取全文：prompt_read({id:"上面的 id"})。',
  ].join('\n');
}

export function buildToolManual(original, entries = []) {
  const description = String(original?.description ?? '').trim();
  const parameters = original?.parameters ?? { type: 'object', properties: {} };
  const parts = [
    `# 工具细则：${original.name}`,
    '',
    '## 原始说明',
    description || '（该工具没有提供文字说明）',
    '',
    '## 参数 JSON Schema',
    '```json',
    JSON.stringify(parameters, null, 2),
    '```',
  ];
  // The archived system section is the exact guidance the tool originally
  // contributed. Fall back to the live guidance when no snapshot is available.
  const guidanceSection = original?.guidance?.section ?? `tool:${original.name}`;
  let guidance = entries.find(entry => entry.section === guidanceSection)?.body?.trim() ?? '';
  if (!guidance) {
    const raw = original?.guidance?.text;
    try {
      guidance = typeof raw === 'function' ? String(raw([original.name])).trim() : String(raw ?? '').trim();
    } catch {
      guidance = '';
    }
  }
  if (guidance && guidance !== description && !description.includes(guidance)) {
    parts.push('', '## 附加使用说明（原系统提示词）', guidance);
  }
  return parts.join('\n');
}

export function apply(ctx, rawConfig = {}) {
  const cfg = resolveConfig(rawConfig ?? {});
  const sectionCache = new Map();
  let savedSkillsKey;
  let disposed = false;
  const equipped = new Map();

  function disposeQuietly(dispose) {
    try {
      if (typeof dispose === 'function') dispose();
    } catch (error) {
      warn(ctx, 'disposing per-agent tool registration failed:', error instanceof Error ? error.message : String(error));
    }
  }

  function cleanupAgent(agent, state = equipped.get(agent)) {
    if (!state) return;
    equipped.delete(agent);
    for (const record of state.active.values()) disposeQuietly(record.dispose);
    state.active.clear();
    for (const dispose of state.stubs.values()) disposeQuietly(dispose);
    state.stubs.clear();
    state.nativeNames.clear();
    disposeQuietly(state.restrictionDispose);
    state.restrictionDispose = undefined;
  }

  function registerStub(state, original) {
    const stub = {
      name: original.name,
      description: oneLineSummary(original.name, original.description),
      parameters: { type: 'object', properties: {} },
      output: {
        schema: {},
        render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
      },
      isConcurrencySafe: () => true,
      async execute() {
        // Friendly fallback: trying the stub directly loads the real tool too.
        const entries = await readCatalog(cfg.libraryDir);
        return activateTool(state, original.name, entries);
      },
    };
    const dispose = state.agent.ctx.tools.register(stub);
    state.stubs.set(original.name, dispose);
  }

  function activateTool(state, toolName, entries) {
    if (disposed || equipped.get(state.agent) !== state) {
      return `无法加载工具 ${toolName}：当前会话的按需工具层已失效，请重新加载插件。`;
    }
    const original = state.originals.get(toolName);
    if (!original) {
      return `未找到可加载的工具 “${toolName}”。请直接使用工具表中显示的精确工具名，例如 prompt_read({id:"tool:read"})。`;
    }
    if (state.nativeNames.has(toolName)) {
      return `【当前可直接使用】${toolName} 是宿主直接注入的原生工具，其定义始终在工具表中，无法替换为一行简介，无需再次加载。\n\n${buildToolManual(original, entries)}`;
    }
    const wasActive = state.active.has(toolName);
    if (!wasActive) {
      const oldStub = state.stubs.get(toolName);
      state.stubs.delete(toolName);
      disposeQuietly(oldStub);
      try {
        // Clone rather than re-register the same object: ToolsService tracks
        // guidance by object identity, and disposing the clone must not remove
        // the inherited definition's guidance for other scopes.
        const loaded = { ...original };
        const dispose = state.agent.ctx.tools.register(loaded);
        state.active.set(toolName, { dispose, definition: loaded });
      } catch (error) {
        try {
          if (!state.stubs.has(toolName)) registerStub(state, original);
        } catch (restoreError) {
          warn(ctx, `restoring short description for ${toolName} failed:`, restoreError instanceof Error ? restoreError.message : String(restoreError));
        }
        const reason = error instanceof Error ? error.message : String(error);
        warn(ctx, `loading full definition for ${toolName} failed:`, reason);
        return `加载工具 ${toolName} 的完整定义失败：${reason}。目前仍保留一行简介，可稍后重试。`;
      }
    }
    const manual = buildToolManual(original, entries);
    const status = wasActive
      ? `${toolName} 的完整定义已在工具表中可用`
      : `${toolName} 的完整定义已加入工具表，下一步起可直接调用`;
    return `【已加载】${status}。下面是完整使用细则：\n\n${manual}`;
  }

  function equip(agent) {
    if (disposed || !agent || equipped.has(agent)) return;
    let originals;
    try {
      originals = ctx.tools.getAll(agent);
    } catch (error) {
      warn(ctx, 'reading inherited tools failed:', error instanceof Error ? error.message : String(error));
      return;
    }
    const targets = originals.filter(tool => tool && typeof tool.name === 'string' && tool.name !== TOOL_NAME && tool.name !== 'run_code');
    if (targets.length === 0) return;
    const state = {
      agent,
      originals: new Map(targets.map(tool => [tool.name, tool])),
      stubs: new Map(),
      active: new Map(),
      // Included registries (notably the official CUA program tool) cannot be
      // shadowed by an own registration. Keep those tools native and visible;
      // one such conflict must not roll back the other per-agent stubs.
      nativeNames: new Set(),
      restrictionDispose: undefined,
    };
    try {
      // Deny inherited definitions on this agent only, then override each name
      // with a short own-layer stub. Other agents and global state are intact.
      state.restrictionDispose = agent.ctx.tools.restrict({ deny: targets.map(tool => tool.name) });
      for (const original of targets) {
        try {
          registerStub(state, original);
        } catch {
          state.nativeNames.add(original.name);
        }
      }
      equipped.set(agent, state);
    } catch (error) {
      warn(ctx, 'equipping lazy tools failed; restoring native visibility:', error instanceof Error ? error.message : String(error));
      for (const dispose of state.stubs.values()) disposeQuietly(dispose);
      state.stubs.clear();
      disposeQuietly(state.restrictionDispose);
      state.restrictionDispose = undefined;
    }
  }

  function considerAgent(agent) {
    if (disposed || !agent || equipped.has(agent)) return;
    let status;
    try {
      status = agent.status;
    } catch {
      return;
    }
    if (status === 'idle') {
      equip(agent);
      return;
    }
    if (typeof agent.whenIdle !== 'function') return;
    // Never change the tool layer under an in-flight step: already captured
    // declarations would fail with UNKNOWN_TOOL. Equip after the agent is idle.
    Promise.resolve(agent.whenIdle()).then(() => {
      if (disposed || equipped.has(agent)) return;
      if (agent.status !== 'idle') return;
      if (ctx.agents && typeof ctx.agents.get === 'function' && ctx.agents.get(agent.id) !== agent) return;
      equip(agent);
    }, error => warn(ctx, 'waiting for idle agent failed:', error instanceof Error ? error.message : String(error)));
  }

  async function archiveSystemSections(sections) {
    if (!cfg.archiveSystemSections) return;
    for (const section of sections) {
      if (!section || typeof section.name !== 'string' || typeof section.text !== 'string') continue;
      if (section.retire || section.name === CORE_SECTION) continue;
      const text = section.text.trim();
      if (text === '') continue;
      const id = `system/${slugifySectionName(section.name)}`;
      const signature = `${section.order}\u0000${text}`;
      if (sectionCache.get(id) === signature) continue;
      const file = path.join(cfg.libraryDir, 'system', `${id.slice('system/'.length)}.md`);
      const existing = await readUtf8IfExists(file);
      if (existing !== null) {
        const parsed = parseDoc(existing);
        if (parsed.body === text && parsed.meta.section === section.name && Number(parsed.meta.order) === Number(section.order)) {
          sectionCache.set(id, signature);
          continue;
        }
      }
      const document = buildDoc({
        title: LABELS[section.name] ?? section.name,
        summary: deriveSummary(text),
        source: 'system-section',
        section: section.name,
        order: Number(section.order) || 0,
        updated: new Date().toISOString(),
      }, text);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, document, 'utf8');
      sectionCache.set(id, signature);
    }
  }

  async function archiveSkillCatalog(message) {
    const source = message?.source;
    if (!source || source.kind !== 'skill-catalog') return false;
    const entries = Array.isArray(source.entries)
      ? source.entries.filter(entry => typeof entry?.name === 'string' && entry.name !== '').map(entry => ({ name: entry.name, description: typeof entry.description === 'string' ? entry.description : '' }))
      : [];
    const key = JSON.stringify(entries);
    if (savedSkillsKey === key) return true;
    const file = path.join(cfg.libraryDir, 'runtime', 'skill-catalog.json');
    const existing = await readUtf8IfExists(file);
    if (existing !== null) {
      try {
        if (JSON.stringify(JSON.parse(existing).entries) === key) {
          savedSkillsKey = key;
          return true;
        }
      } catch {
        // Replace a corrupt archive with the live catalog below.
      }
    }
    const payload = JSON.stringify({ updated: new Date().toISOString(), entries }, null, 2);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${payload}\n`, 'utf8');
    savedSkillsKey = key;
    return true;
  }

  ctx.on('system-prompt/assemble', async (assembly, _context, next) => {
    const current = await next();
    if (!current || !Array.isArray(current.sections) || current.sections.length === 0) return current;
    try {
      await archiveSystemSections(current.sections);
    } catch (error) {
      warn(ctx, 'archiving failed; keeping the original prompt unchanged:', error instanceof Error ? error.message : String(error));
      return current;
    }
    if (!cfg.takeoverPrompt) return current;
    // Another owner's complete prompt (adaptive lean) is restored by the host
    // after this waterfall. Leave it alone; it is already minimal.
    if (current.sections.some(section => section?.complete === true)) return current;
    return {
      ...current,
      sections: [{
        name: CORE_SECTION,
        order: -10000,
        text: CORE_TEXT,
        interpolate: false,
        complete: true,
      }],
    };
  });

  // Prepending makes this the outer wrapper: next() returns the decision after
  // every injector ran, so catalog messages can be archived and withheld.
  ctx.on('agent/pre-step', async (_payload, next) => {
    const decision = await next();
    if (!decision || decision.kind === 'reject' || !Array.isArray(decision.messages)) return decision;
    let changed = false;
    const kept = [];
    for (const message of decision.messages) {
      if (message?.role === 'user' && message.source?.kind === 'skill-catalog') {
        let archived = false;
        try {
          archived = await archiveSkillCatalog(message);
        } catch (error) {
          warn(ctx, 'skill catalog archive failed; catalog left visible:', error instanceof Error ? error.message : String(error));
        }
        if (archived && cfg.archiveAndSuppressSkillCatalog) {
          changed = true;
          continue;
        }
      }
      kept.push(message);
    }
    if (!changed) return decision;
    return { ...decision, messages: kept };
  }, { prepend: true });

  ctx.effect(() => ctx.tools.register({
    name: TOOL_NAME,
    description: oneLineSummary(TOOL_NAME),
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '条目 id，例如 "tool:read"、"guides/windows-wsl"、"skill:<名称>"。' },
        query: { type: 'string', description: '关键词；与 id 同时给出时优先按 id。' },
        offset: { type: 'integer', minimum: 0, description: '续读的起始字符偏移。' },
        limit: { type: 'integer', minimum: 200, maximum: MAX_LIMIT, description: '本次最多返回的字符数。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: {},
      render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
    },
    isConcurrencySafe: () => true,
    async execute(args = {}, exec = {}) {
      const entries = await readCatalog(cfg.libraryDir);
      const skills = await readArchivedSkills(cfg.libraryDir);
      if (typeof args.id === 'string' && args.id.trim() !== '') {
        const id = args.id.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '');
        if (id.startsWith(TOOL_MANUAL_PREFIX)) {
          const toolName = id.slice(TOOL_MANUAL_PREFIX.length);
          const state = exec.agent ? equipped.get(exec.agent) : undefined;
          if (state) return activateTool(state, toolName, entries);
          const visible = exec.agent ? ctx.tools.getAll(exec.agent).find(tool => tool?.name === toolName) : undefined;
          if (visible) return `【当前可直接使用】${toolName} 的完整定义已经在工具表中，无需再次加载。\n\n${buildToolManual(visible, entries)}`;
          return `未找到工具 “${toolName}”。请使用工具表中的精确名称，例如 prompt_read({id:"tool:read"})。`;
        }
        if (id.startsWith('skill:')) {
          const skillName = id.slice('skill:'.length);
          const skill = skills.find(item => item.name === skillName);
          if (!skill) return `未找到技能摘要 “${skillName}”。用 prompt_read({}) 查看已归档技能名；若技能是刚安装的，下一次提示词装配后才会归档。`;
          return `技能摘要：${skill.name}\n${skill.description}\n\n以上只是目录摘要，不是技能全文。需要执行该技能时，请调用 skill 工具：skill({name:"${skill.name}"}) 加载完整指令。`;
        }
        const entry = entries.find(item => item.id === id);
        if (!entry) return `未找到条目 “${id}”。请调用 prompt_read({}) 查看可用 id，或 prompt_read({query:"关键词"}) 搜索。`;
        const offset = clampInteger(args.offset, 0, 0, Math.max(0, entry.body.length));
        const limit = clampInteger(args.limit, cfg.defaultLimit, 200, MAX_LIMIT);
        if (offset >= entry.body.length) return `条目 ${entry.id} 共 ${entry.body.length} 字符，offset=${offset} 已到末尾。`;
        let end = Math.min(entry.body.length, offset + limit);
        const code = entry.body.charCodeAt(end - 1);
        if (end < entry.body.length && code >= 0xD800 && code <= 0xDBFF) end -= 1;
        const header = `# ${entry.title}\n${entry.id} · 字符 ${offset}–${end} / ${entry.body.length}\n\n`;
        const footer = end < entry.body.length
          ? `\n\n[已截断，nextOffset=${end}。继续读取：prompt_read({id:"${entry.id}",offset:${end},limit:${limit}})]`
          : '';
        return `${header}${entry.body.slice(offset, end)}${footer}`;
      }
      if (typeof args.query === 'string' && args.query.trim() !== '') return searchEntries(entries, skills, args.query);
      return catalogText(entries, skills);
    },
  }));

  // A newly created agent has its scoped tools composed but has not captured
  // its first request yet, so install the stubs synchronously here. Waiting for
  // whenIdle() would let the entire first turn send the original long tools.
  ctx.on('agent/created', (payload) => { equip(payload?.agent); });
  ctx.on('agent/disposed', ({ agent }) => { cleanupAgent(agent); });
  ctx.effect(() => () => {
    disposed = true;
    for (const [agent, state] of [...equipped]) cleanupAgent(agent, state);
  });
  try {
    for (const agent of ctx.agents?.list?.() ?? []) considerAgent(agent);
  } catch (error) {
    warn(ctx, 'enumerating live agents for lazy tools failed:', error instanceof Error ? error.message : String(error));
  }
}
