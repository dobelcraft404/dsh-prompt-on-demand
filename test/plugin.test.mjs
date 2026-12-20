import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { apply, buildToolManual, CORE_SECTION, parseDoc, slugifySectionName, TOOL_NAME, TOOL_SUMMARIES } from '../index.js';

function harness() {
  const handlers = new Map();
  const tools = [];
  const warnings = [];
  const disposers = [];
  const ctx = {
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    on(event, fn, options) { handlers.set(event, { fn, options }); return () => {}; },
    effect(fn) {
      const result = fn();
      if (typeof result === 'function') disposers.push(result);
      return result;
    },
    tools: { register(tool) { tools.push(tool); return () => {}; } },
  };
  return { ctx, handlers, tools, warnings, disposers };
}

const sampleSections = [
  { name: 'harness:identity', order: -1000, text: 'You are an AI agent powered by DeepSeek Harness.' },
  { name: 'tool:pwsh', order: 1010, text: '# PowerShell\n\nUse `read` to inspect files. ' + 'x'.repeat(320) },
  { name: 'plugin:dsh-imagegen', order: 150, text: '图像生成插件说明。\n第二行。' },
];

test('slugify keeps stable readable ids', () => {
  assert.equal(slugifySectionName('plugin:dsh-imagegen'), 'plugin-dsh-imagegen');
  assert.equal(slugifySectionName('mcp:context7'), 'mcp-context7');
});

test('archives sections, replaces them with one complete core, and reads paged entries', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(path.join(dir, 'guides'), { recursive: true });
  await writeFile(path.join(dir, 'guides', 'safety.md'), '---\ntitle: "安全"\nsummary: "删除前先确认"\ntags: ["safety"]\n---\n# 安全\n\n删除前先确认目标。\n', 'utf8');
  const { ctx, handlers, tools, warnings } = harness();
  apply(ctx, { libraryDir: dir });
  assert.equal(tools.length, 1);
  assert.equal(tools[0].name, TOOL_NAME);

  const waterfall = handlers.get('system-prompt/assemble');
  assert.equal(waterfall.options?.prepend, undefined);
  const assembly = { sections: sampleSections, contexts: [{ name: 'runtime', required: true }], variables: {} };
  const result = await waterfall.fn(assembly, {}, async () => assembly);
  assert.equal(result.sections.length, 1);
  assert.equal(result.sections[0].name, CORE_SECTION);
  assert.equal(result.sections[0].complete, true);
  assert.deepEqual(result.contexts, assembly.contexts);
  assert.deepEqual(warnings, []);

  const files = (await readdir(path.join(dir, 'system'))).sort();
  assert.deepEqual(files, ['harness-identity.md', 'plugin-dsh-imagegen.md', 'tool-pwsh.md']);
  const archived = parseDoc(await readFile(path.join(dir, 'system', 'plugin-dsh-imagegen.md'), 'utf8'));
  assert.equal(archived.meta.section, 'plugin:dsh-imagegen');
  assert.equal(archived.meta.order, 150);
  assert.match(archived.body, /图像生成插件说明/);

  const tool = tools[0];
  const catalog = await tool.execute({});
  assert.match(catalog, /guides\/safety/);
  assert.match(catalog, /system\/tool-pwsh（\d+ 字符）/);
  const search = await tool.execute({ query: '图像生成' });
  assert.match(search, /system\/plugin-dsh-imagegen/);
  const partial = await tool.execute({ query: '图像生成 PowerShell 不存在的词' });
  assert.match(partial, /system\/plugin-dsh-imagegen/);
  assert.match(partial, /system\/tool-pwsh/);
  const full = await tool.execute({ id: 'system/plugin-dsh-imagegen' });
  assert.match(full, /图像生成插件说明/);
  const first = await tool.execute({ id: 'system/tool-pwsh', limit: 200 });
  assert.match(first, /nextOffset/);
  assert.match(first, /offset:200/);
  const rest = await tool.execute({ id: 'system/tool-pwsh', offset: 200, limit: 200 });
  assert.ok(rest.includes('x'.repeat(50)));
  const missing = await tool.execute({ id: '../AGENTS' });
  assert.match(missing, /未找到条目/);
});

test('leaves a foreign complete prompt untouched but still archives it', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { ctx, handlers } = harness();
  apply(ctx, { libraryDir: dir });
  const assembly = {
    sections: [
      { name: 'harness:identity', order: -1000, text: 'identity' },
      { name: 'adaptive:lean:runtime', order: -2000, text: 'lean runtime', complete: true },
    ],
    contexts: [],
    variables: {},
  };
  const result = await handlers.get('system-prompt/assemble').fn(assembly, {}, async () => assembly);
  assert.equal(result, assembly);
  assert.equal((await readdir(path.join(dir, 'system'))).length, 2);
});

test('archives and withholds skill catalogs; skill summaries stay lazy', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { ctx, handlers, tools } = harness();
  apply(ctx, { libraryDir: dir });
  const preStep = handlers.get('agent/pre-step');
  assert.equal(preStep.options?.prepend, true);
  const catalogMessage = {
    role: 'user',
    source: { kind: 'skill-catalog', form: 'catalog', entries: [{ name: 'humanizer-zh', description: '润色中文文章' }] },
    content: [{ type: 'text', text: '<system-reminder>catalog</system-reminder>' }],
  };
  const userMessage = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '你好' }] };
  const decision = { kind: 'admit', messages: [userMessage, catalogMessage] };
  const filtered = await preStep.fn({}, async () => decision);
  assert.deepEqual(filtered.messages, [userMessage]);
  const list = await tools[0].execute({});
  assert.match(list, /humanizer-zh/);
  const summary = await tools[0].execute({ id: 'skill:humanizer-zh' });
  assert.match(summary, /skill 工具/);
  assert.match(summary, /润色中文文章/);
});

test('every current native and MCP tool has a concise single-line summary', () => {
  const names = Object.keys(TOOL_SUMMARIES);
  assert.equal(names.length, 128);
  assert.equal(new Set(names).size, 128);
  for (const name of ['read', 'pwsh', 'compress', 'cua_run_code', 'generate_image', 'prompt_read', 'mcp__memory__search_memory', 'mcp__memory__session_search', 'mcp_connector_policy', 'mcp__kensaku__search']) {
    assert.equal(typeof TOOL_SUMMARIES[name], 'string', name);
  }
  for (const [name, summary] of Object.entries(TOOL_SUMMARIES)) {
    assert.ok(summary.length > 0 && summary.length <= 80, `${name} summary length`);
    assert.doesNotMatch(summary, /[\r\n]/, `${name} must stay on one line`);
  }
});

test('a tool manual includes the original description, parameter schema and guidance', () => {
  const original = {
    name: 'read',
    description: 'FULL ORIGINAL READ RULES',
    parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] },
    guidance: { section: 'tool:read', text: () => 'LIVE GUIDANCE' },
  };
  const archived = buildToolManual(original, [{ section: 'tool:read', body: 'ARCHIVED GUIDANCE' }]);
  assert.match(archived, /FULL ORIGINAL READ RULES/);
  assert.match(archived, /"required": \[\s*"file_path"\s*\]/);
  assert.match(archived, /ARCHIVED GUIDANCE/);
  assert.doesNotMatch(archived, /LIVE GUIDANCE/);
  const fallback = buildToolManual(original, []);
  assert.match(fallback, /LIVE GUIDANCE/);
});

function lazyHarness() {
  const handlers = new Map();
  const warnings = [];
  const disposers = [];
  const globalTools = [];
  const includedTools = [];
  const live = [];
  const registerInto = (list, tool) => {
    list.push(tool);
    return () => {
      const index = list.indexOf(tool);
      if (index >= 0) list.splice(index, 1);
    };
  };
  function createAgent(id, status = 'idle') {
    const agent = { id, status, own: [], restrictions: [], ctx: null };
    agent.ctx = {
      tools: {
        register(tool) {
          if (includedTools.some(included => included.name === tool.name)) {
            throw new Error(`tool "${tool.name}" has several definitions`);
          }
          return registerInto(agent.own, tool);
        },
        restrict(filter) {
          const entry = { ...filter };
          agent.restrictions.push(entry);
          return () => {
            const index = agent.restrictions.indexOf(entry);
            if (index >= 0) agent.restrictions.splice(index, 1);
          };
        },
      },
    };
    return agent;
  }
  const ctx = {
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    on(event, fn, options) { handlers.set(event, { fn, options }); return () => {}; },
    effect(fn) {
      const result = fn();
      if (typeof result === 'function') disposers.push(result);
      return result;
    },
    tools: {
      register(tool) {
        // Included registries (such as CUA's private program registry) own
        // their names; an own registration under the same name conflicts.
        if (includedTools.some(included => included.name === tool.name)) {
          throw new Error(`tool "${tool.name}" has several definitions`);
        }
        return registerInto(globalTools, tool);
      },
      getAll(agent) {
        const denied = new Set((agent?.restrictions ?? []).flatMap(filter => filter.deny ?? []));
        const visible = new Map();
        for (const tool of globalTools) if (!denied.has(tool.name)) visible.set(tool.name, tool);
        for (const tool of includedTools) visible.set(tool.name, tool);
        for (const tool of agent?.own ?? []) visible.set(tool.name, tool);
        return [...visible.values()];
      },
    },
    agents: { list: () => [...live], get: id => live.find(agent => agent.id === id) },
  };
  return { ctx, handlers, warnings, disposers, globalTools, includedTools, live, createAgent };
}

test('replaces inherited tools with one-line stubs, then activates the full definition on demand', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = lazyHarness();
  const readDefinition = {
    name: 'read',
    description: 'FULL ORIGINAL READ RULES',
    parameters: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] },
    guidance: { section: 'tool:read', text: () => 'LIVE READ GUIDANCE' },
    async execute({ file_path }) { return `content of ${file_path}`; },
  };
  const writeDefinition = {
    name: 'write',
    description: 'FULL ORIGINAL WRITE RULES',
    parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } } },
    guidance: { section: 'tool:write', text: () => 'LIVE WRITE GUIDANCE' },
    async execute() { return 'written'; },
  };
  h.globalTools.push(readDefinition, writeDefinition);
  const agent = h.createAgent('agent-1');
  h.live.push(agent);
  apply(h.ctx, { libraryDir: dir });
  assert.deepEqual(h.warnings, []);

  const gateway = h.globalTools.find(tool => tool.name === TOOL_NAME);
  assert.equal(gateway.description, TOOL_SUMMARIES.prompt_read);
  let visible = h.ctx.tools.getAll(agent);
  assert.deepEqual(visible.map(tool => tool.name).sort(), ['prompt_read', 'read', 'write']);
  const readStub = visible.find(tool => tool.name === 'read');
  const writeStub = visible.find(tool => tool.name === 'write');
  assert.equal(readStub.description, TOOL_SUMMARIES.read);
  assert.notEqual(readStub, readDefinition);
  assert.deepEqual(readStub.parameters, { type: 'object', properties: {} });
  assert.deepEqual(writeStub.parameters, { type: 'object', properties: {} });
  assert.deepEqual(agent.restrictions, [{ deny: ['read', 'write'] }]);
  // Native/global definitions were not mutated by the per-agent overlay.
  assert.equal(h.globalTools.find(tool => tool.name === 'read'), readDefinition);
  assert.equal(readDefinition.description, 'FULL ORIGINAL READ RULES');

  const loaded = await gateway.execute({ id: 'tool:read' }, { agent });
  assert.match(loaded, /已加载/);
  assert.match(loaded, /FULL ORIGINAL READ RULES/);
  assert.match(loaded, /"required": \[\s*"file_path"\s*\]/);
  assert.match(loaded, /LIVE READ GUIDANCE/);
  visible = h.ctx.tools.getAll(agent);
  const readFull = visible.find(tool => tool.name === 'read');
  assert.notEqual(readFull, readDefinition);
  assert.equal(readFull.description, 'FULL ORIGINAL READ RULES');
  assert.deepEqual(readFull.parameters, readDefinition.parameters);
  assert.equal(readFull.guidance, readDefinition.guidance);
  assert.equal(await readFull.execute({ file_path: 'x.txt' }), 'content of x.txt');
  assert.equal(visible.find(tool => tool.name === 'write').description, TOOL_SUMMARIES.write);

  const again = await gateway.execute({ id: 'tool:read' }, { agent });
  assert.match(again, /已在工具表中可用/);
  assert.match(again, /FULL ORIGINAL READ RULES/);

  // Directly invoking a still-short stub is a friendly fallback: it returns
  // the manual and loads the real tool for the next step.
  const stubResult = await visible.find(tool => tool.name === 'write').execute({ file_path: 'ignored' });
  assert.match(stubResult, /已加入工具表，下一步起可直接调用/);
  assert.match(stubResult, /FULL ORIGINAL WRITE RULES/);
  assert.match(stubResult, /LIVE WRITE GUIDANCE/);
  assert.equal(h.ctx.tools.getAll(agent).find(tool => tool.name === 'write').description, 'FULL ORIGINAL WRITE RULES');
  assert.equal(h.ctx.tools.getAll(agent).find(tool => tool.name === 'write').execute, writeDefinition.execute);

  while (h.disposers.length > 0) h.disposers.pop()();
  assert.equal(agent.own.length, 0);
  assert.equal(agent.restrictions.length, 0);
  visible = h.ctx.tools.getAll(agent);
  assert.deepEqual(visible.map(tool => tool.name).sort(), ['read', 'write']);
  assert.equal(visible.find(tool => tool.name === 'read'), readDefinition);
  assert.equal(visible.find(tool => tool.name === 'write'), writeDefinition);
});

test('an in-flight agent keeps its captured native tools until it becomes idle', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = lazyHarness();
  const readDefinition = { name: 'read', description: 'FULL ORIGINAL READ RULES', parameters: { type: 'object', properties: {} } };
  h.globalTools.push(readDefinition);
  let releaseIdle;
  const agent = h.createAgent('running-agent', 'running');
  agent.whenIdle = () => new Promise(resolve => { releaseIdle = resolve; });
  h.live.push(agent);
  apply(h.ctx, { libraryDir: dir });

  assert.equal(agent.restrictions.length, 0);
  assert.equal(agent.own.length, 0);
  assert.equal(h.ctx.tools.getAll(agent).find(tool => tool.name === 'read'), readDefinition);

  agent.status = 'idle';
  releaseIdle();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(agent.restrictions, [{ deny: ['read'] }]);
  assert.equal(agent.own[0].description, TOOL_SUMMARIES.read);
  assert.equal(h.ctx.tools.getAll(agent).find(tool => tool.name === 'read'), agent.own[0]);
});

test('a newly created running agent gets lazy tools before its first request', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = lazyHarness();
  const readDefinition = { name: 'read', description: 'FULL ORIGINAL READ RULES', parameters: { type: 'object', properties: { file_path: { type: 'string' } } } };
  h.globalTools.push(readDefinition);
  apply(h.ctx, { libraryDir: dir });

  // Creation fires before queued work starts. The agent may already report
  // "running", and its idle promise must not delay installation of the stubs.
  const agent = h.createAgent('new-running-agent', 'running');
  let idleWaited = false;
  agent.whenIdle = () => { idleWaited = true; return new Promise(() => {}); };
  h.live.push(agent);
  const result = h.handlers.get('agent/created').fn({ agent, source: 'subagent' });

  assert.equal(result, undefined);
  assert.equal(idleWaited, false);
  assert.deepEqual(agent.restrictions, [{ deny: ['read'] }]);
  assert.equal(agent.own.length, 1);
  assert.equal(agent.own[0].description, TOOL_SUMMARIES.read);
  assert.deepEqual(agent.own[0].parameters, { type: 'object', properties: {} });
  const visible = h.ctx.tools.getAll(agent);
  assert.equal(visible.find(tool => tool.name === 'read'), agent.own[0]);
  assert.equal(visible.find(tool => tool.name === 'prompt_read').description, TOOL_SUMMARIES.prompt_read);
  // The shared native definition remains untouched for other scopes.
  assert.equal(h.globalTools.find(tool => tool.name === 'read'), readDefinition);
});

test('an included native tool stays usable when it cannot be shadowed', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prompt-on-demand-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = lazyHarness();
  const readDefinition = { name: 'read', description: 'FULL ORIGINAL READ RULES', parameters: { type: 'object', properties: {} } };
  const cuaDefinition = { name: 'cua_run_code', description: 'FULL NATIVE CUA RULES', parameters: { type: 'object', properties: { code: { type: 'string' } } } };
  h.globalTools.push(readDefinition);
  h.includedTools.push(cuaDefinition);
  const agent = h.createAgent('agent-with-cua');
  h.live.push(agent);
  apply(h.ctx, { libraryDir: dir });

  assert.deepEqual(h.warnings, []);
  let visible = h.ctx.tools.getAll(agent);
  assert.equal(visible.find(tool => tool.name === 'cua_run_code'), cuaDefinition);
  assert.equal(visible.find(tool => tool.name === 'read').description, TOOL_SUMMARIES.read);
  assert.equal(agent.own.some(tool => tool.name === 'cua_run_code'), false);

  const gateway = h.globalTools.find(tool => tool.name === TOOL_NAME);
  const loaded = await gateway.execute({ id: 'tool:cua_run_code' }, { agent });
  assert.match(loaded, /当前可直接使用/);
  assert.match(loaded, /FULL NATIVE CUA RULES/);
  assert.equal(h.ctx.tools.getAll(agent).find(tool => tool.name === 'cua_run_code'), cuaDefinition);

  // The rest of the overlay still works and is cleaned up normally.
  assert.equal(agent.restrictions.length, 1);
  while (h.disposers.length > 0) h.disposers.pop()();
  visible = h.ctx.tools.getAll(agent);
  assert.equal(visible.find(tool => tool.name === 'read'), readDefinition);
  assert.equal(visible.find(tool => tool.name === 'cua_run_code'), cuaDefinition);
});
