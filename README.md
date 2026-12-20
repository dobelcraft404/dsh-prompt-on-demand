# @local/dsh-prompt-on-demand

给 DeepSeek Harness（DSH）用的本地按需提示词插件。它缩小每次请求里常驻的三类内容：**系统提示词**只留一份极简核心，原系统提示词归档到本机提示词库；**技能目录**从请求中移除，改用原生 `skill` 工具按需加载；**工具定义**默认只向模型展示一行简介，完整说明、参数 Schema 与使用规则在首次使用前通过 `prompt_read` 加载（`prompt_read` 网关自身与宿主以 inclusion 注入的原生 `cua_run_code` 除外）。通用工作规则由 DSH 从 `~/.dsh/AGENTS.md` 作为独立用户消息注入，不归本插件改写；低频专门内容按需读取。

## 行为

1. 监听 `system-prompt/assemble` 瀑布流，在最终装配结果上把每个非空 section 的原名、顺序、正文归档为 `~/.dsh/prompt-library/system/<slug>.md`。
2. 如果这次装配没有其他 `complete` section（普通的 standard / guided 提示词），用 `core.md` 作为唯一 `complete: true` section 返回；`contexts`、`variables` 原样保留。若已有其他 `complete` section（例如 adaptive-harness 的 lean 档），只归档不改写，避免宿主「只能有一个完整提示词」的限制。
3. `agent/pre-step` 外层拦截 `source.kind === "skill-catalog"` 的注入消息：把技能名称与描述保存为 `runtime/skill-catalog.json` 并从本次模型请求移除；原文仍可用原生 `skill({name})` 工具加载。归档失败时保留目录，不影响请求。
4. 在新建 Agent 的 `agent/created` 当步同步给它的独立 `ctx.tools` 装上工具存根。创建监听发生时作用域的初始工具已经组合好，但 Agent 还没有捕获首个模型请求，即使状态已是 `running` 也仍可安全装配：用 `agent.ctx.tools.restrict({deny:names})` 遮住该 Agent 继承而来的原始长定义，再通过 `agent.ctx.tools.register(stub)` 逐名叠加同名存根。只改这个 Agent 自己的工具层，不修改全局工具注册表与其他 Agent。
5. 工具存根是正常工具定义：名称不变，description 是 `tool-summaries.js` 中的一行中文用途，`parameters` 为空对象 `{type:"object",properties:{}}`，`execute` 只加载手册而不会执行原工具。真实宿主中 `cua_run_code` 由官方 CUA 插件的私有 PTC 注册表通过 `tools.include(source)` 注入该 Agent 的作用域，属于 own-layer inclusion；公共 `tools` API 既不能用同名 `register` 遮蔽它，也不能用 `restrict` 拒绝它。插件因此逐个工具容错：这个名称登记为始终可直接使用的原生工具，其余工具照常精简，不让单个冲突回滚整个按需层。
6. 模型在工具表里看到的是「工具名 + 一行用途 + 空对象参数 Schema」，没有具体参数、约束或使用规则；`prompt_read` 本身是网关例外，保留参数 Schema；`cua_run_code` 是原生例外，保留完整定义。首次需要某个被精简的工具时，先调用 `prompt_read({id:"tool:<工具名>"})`：插件释放该工具的遮罩、恢复原始完整定义（含原始 description、JSON Schema 与 guidance），并把完整手册作为本次工具结果返回；**下一步**模型即可直接调用完整工具。模型直接调用存根也会得到同一份手册并完成加载，不会误执行，但推荐先读。
7. 插件加载时对已经存在的 Agent 区别处理：`idle` 的立即装配；正在运行的等它的 `whenIdle()` 完成后、确认仍存活且处于 `idle` 再切，避免这一回合已经捕获旧工具声明的调用因遮罩报 `UNKNOWN_TOOL`。新建 Agent 不等待 `whenIdle()`。保留原生工具定义的 `execute`、guidance 与其余元数据。
8. 注册只读网关工具 `prompt_read`，扫描库目录与当前 Agent 的可用工具元数据，不执行库中内容。

`AGENTS.md` 不属于 system prompt section，由 DSH 的 agent-instructions 作为用户消息注入。它的内容由用户维护，插件不读取、不改写，也不把它纳入工具按需层。

## 提示词库

默认位置 `~/.dsh/prompt-library`（Windows 下为 `C:\Users\<用户>\.dsh\prompt-library`）：

```text
guides/                 可选：手工维护的专门指南（例如 windows-wsl.md）
system/                 运行时自动归档的原系统提示词 section
runtime/skill-catalog.json  最近一次归档的技能目录摘要
```

工具手册不落盘到库里：它在运行时从当前 Agent 工具表里的原始定义现场生成，避免复制多份容易过期的工具文档。

条目格式：

```markdown
---
title: "标题"
summary: "一句话索引摘要"
source: "guide"
tags: ["tag-a", "tag-b"]
---
# 正文标题

正文……
```

`system/` 文件额外记录 `section`（原 section 名）与 `order`。`system/` 是原始快照，原提示词更新后会重写，不要在 `system/` 上手改。`guides/` 用于低频、任务相关的操作参考；例如 `guides/windows-wsl.md` 仅在涉及 Linux/POSIX 工具链、跨平台项目或 WSL 时读取，不常驻 `AGENTS.md`。

## 工具 `prompt_read`

`prompt_read` 是模型进入按需层的入口，因此它本身是例外：描述是一句短说明，但参数 Schema 必须保留字段说明，才能被模型正确调用。返回纯文本。

| 调用 | 作用 |
| --- | --- |
| `prompt_read({})` | 列出 `system/…`、可选的 `guides/…`、已归档技能名，以及首次使用前读取 `tool:<工具名>` 的简短说明 |
| `prompt_read({query:"关键词 另一词"})` | 空格分隔多个关键词，任一命中即列出；命中越多、字段权重越高越靠前（id / 标题 / tags / 摘要 / 正文），返回最多 12 条 |
| `prompt_read({id:"system/computer-use-dsh-cua"})` | 读取归档正文；`id` 优先于 `query` |
| `prompt_read({id:"system/computer-use-dsh-cua",offset:12000,limit:12000})` | 从字符偏移续读；默认 12000 字符、最小 200、最大 20000；截断返回 `nextOffset` |
| `prompt_read({id:"tool:read"})` | 首次加载 `read`：返回其原名、原始完整说明、参数 JSON Schema 与原始 guidance；同时把完整工具定义装回当前 Agent 的工具表 |
| `prompt_read({id:"tool:mcp__memory__search_memory"})` | 对 MCP 工具同样适用；名称是工具表里的精确名称，含 MCP 前缀 |
| `prompt_read({id:"skill:<名称>"})` | 只返回技能目录摘要，提示改用原生 `skill({name})` 加载技能正文 |

`id` 只接受目录内精确 id 或当前 Agent 工具表中存在的精确工具名，不接受任意文件路径。读取一个工具手册后，下一步该工具在工具表里恢复为完整定义；重复读取只返回「已在工具表中可用」与手册，不重复注册。

### 工具映射

`tool-summaries.js` 收录了一组常用工具（作者本机验证时为 128 个，含 DSH 原生工具、插件工具与已连接 MCP 工具）的中文一行简介，每条不超过 80 个字符且不含换行；文件名中的 `mcp__memory__session_search` 与会话检索 `session_search` 是两个不同工具，分别有条目。`oneLineSummary()` 对日后新增、映射表尚未收录的工具退化为「取原 description 的第一句并截到 64 字符」，仍不会泄露参数或详细规则。新增工具后可在映射表补更清楚的一行说明。

## 配置

`cordis.patch.yml` 默认无需配置。可在安装后的 profile 补丁中覆盖：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `libraryDir` | `~/.dsh/prompt-library` | 库目录，支持 `~` |
| `takeoverPrompt` | `true` | 非 complete 装配替换成极简核心；`false` 仅归档 |
| `archiveSystemSections` | `true` | 自动快照系统提示词 section |
| `archiveAndSuppressSkillCatalog` | `true` | 归档并从请求中移除技能目录 |
| `defaultLimit` | `12000` | 默认每页字符数，限制在 200–20000 |

工具按需层没有独立配置开关：停用 bundle 就会清理所有存根与遮罩并恢复宿主原生工具表。要回滚版本，停用当前 bundle、把仓库检出到上一可用提交（或恢复事先备份的旧文件），再重新启用 bundle。

## 安装与回滚

将本仓库放在任意本地目录，在 DSH 中调用 `plugin_manager({action:"install_bundle",target:"<仓库的绝对路径>"})` 即可安装为本地 bundle。热加载后若宿主仍使用旧的 `core.md`、工具描述或未出现存根，停用再启用 bundle 即可重新装配，无需重启。

停用：`plugin_manager({action:"set_bundle",target:"@local/dsh-prompt-on-demand",enabled:false})`。卸载插件不会删除 `~/.dsh/prompt-library`。

回滚分两种：只想撤销工具按需层时可退回上一可用提交并重新启用 bundle；要完整恢复安装前的 DSH 环境，则先停用/卸载本 bundle，再恢复你安装前备份的 `AGENTS.md`、adaptive-harness 文件与 profile 配置，并按需重启 DSH。

## 开发与测试

```powershell
cd <仓库目录>
npm test
```

测试用临时目录和伪造的 `ctx` 验证：section 归档与替换、foreign complete 放行、frontmatter 往返、目录/搜索/全文/分页、非法 id、技能目录归档与摘要；以及 128 个一条简介映射、完整手册生成、原继承长定义不可见、按 Agent 隔离的 restrict、`prompt_read({id:"tool:…"})` 激活完整定义、直接调存根兜底、重复读取、清理恢复、插件加载时运行中的旧 Agent 延迟到 idle 再装配，新建的运行中 Agent 在 `agent/created` 当步即装配而不等 `whenIdle()`，以及模拟 `cua_run_code` 属于不可遮蔽 included 注册表时的逐工具回退和清理。当前共 10 项测试。

一次真实装配对照（停用再启用本 bundle）中：新建子代理的首个 `request/header` 含 128 个工具，序列化长度从原生约 101,583 字符降到 19,346 字符；其中 126 个为一行空参数存根，只有 `prompt_read` 与 `cua_run_code` 保留完整参数。该子代理首轮由网关 `prompt_read({id:"tool:read"})` 加载手册，随后日志出现 `reason:"change"` 的新工具快照，`read` 恢复完整参数并成功读取文件；首轮提示词 token 从原生基线合计 32,604（input 2,652 + cacheRead 29,952）降到 11,241（input 8,937 + cacheRead 2,304）。这是单次实验，缓存命中与计费以模型网关为准。

## 边界

- 工具存根只作用于 Agent 的 `ctx.tools` 执行层；被 inherited/global 注册的工具可被 restrict 遮蔽并换成存根。由子作用域 own-layer `include` 注入的原生工具无法用公共 API 覆盖：当前实际命中的只有 `cua_run_code`，它保留约 3,576 字符的原始长说明与完整参数 Schema，**没有达到“所有工具都只有一句话”**。`prompt_read` 自身也必须保留四字段 Schema。插件不修改官方 CUA 包或任何全局工具定义，也不处理 `mcp_connector_session_tools` 一类的**按会话启用**流程的专用工具列表。历史会话里已经存在的旧长工具描述不会被追溯改写，新请求需由新装配产生。
- 已经加载过的工具只在当前 Agent 生命周期内保持完整定义；之后产生的新 Agent 重新从一行简介开始。停止/重建插件会清理存根和遮罩；子代理是独立 Agent，不会继承父 Agent 的「已加载」状态。
- `mcp_connector_session_tools` 若要列工具详情，其自身属于按需激活的 MCP 业务工具，不在常驻工具表。`run_code` 保留给 PTC 模式，其代码内可调用的内层描述不由本插件的 native stub 处理。
- 压缩的是输入提示词，不是运行时 token 计量：工具调用与手册回传会增加后续消息，常用工具越多越接近原生占用；收益在「大量工具仅少数用到」和长会话反复请求时最明显。实际 token 以模型网关计量为准。
- 只处理系统提示词正文、技能目录与 native 工具表元数据；`AGENTS.md`、运行时上下文、时间、情绪等由其他插件注入的内容不在替换范围内。
- 已写进当前会话历史的旧系统消息或旧工具声明可能仍留在上下文中；已压缩/存档的历史是否被替换取决于宿主的 prompt-cache/compaction 机制。
- 热加载时安装/卸载可能产生其他无关插件的告警；应只检查本插件 `prompt-on-demand` 是否处于 active 以及新 Agent 是否用上新逻辑。
