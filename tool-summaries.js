// One-line, model-facing catalogue of tools installed in the current web image.
// These are intentionally only "what is this?" hints. Full descriptions,
// parameter schemas and guidance are fetched from the live ToolDefinition by
// prompt_read({id:"tool:<name>"}) when the model decides to use a tool.
export const TOOL_SUMMARIES = Object.freeze({
  // Context, goals, orchestration
  acp_cache: '查看本会话提示词缓存命中率与压缩开销统计。',
  acp_read_original_image: '读取被缩略显示图片的原始全分辨率版本。',
  acp_status: '查看上下文占用、可压缩范围和压缩块明细。',
  compress: '把已消费的上下文折叠成摘要，释放上下文空间。',
  decompress: '按块 ID 或消息编号恢复被压缩的上下文。',
  search_context: '搜索已压缩的摘要与历史消息。',
  create_goal: '创建一个跨自动续轮持续追踪的会话目标。',
  get_goal: '读取当前会话目标及其修订号。',
  update_goal: '更新、暂停、恢复或完成当前会话目标。',
  todo_write: '记录多步任务的待办清单和进度。',
  list_subagent_models: '查看可以显式分配给子代理的模型和推理档位。',
  list_agents: '列出当前代理树里的子代理及其状态。',
  send_message: '向代理树中的另一个代理发送消息。',
  wait_agent: '等待代理消息或其他新输入到达下一步。',
  subagent: '启动一个独立子代理完成自包含子任务。',
  subagent_fork: '启动一个继承当前对话的子代理做后续分析。',
  workflow: '用脚本把工作分发给多个子代理并编排结果。',
  skill: '加载指定可复用技能的完整指令。',
  create_skill: '把一套可复用流程保存为本地 DSH 技能。',
  toolbox_list: '列出可选的 DSH 工具包及加载状态。',
  toolbox_load: '为当前代理加载可选工具包。',
  toolbox_unload: '卸载当前代理的可选工具包。',
  harness_profile_status: '查看当前 Adaptive Harness 档位、规则和可见工具。',
  plugin_manager: '查看、启停、安装或移除 DSH 插件和 bundle。',

  // Workspace files and shell
  read: '读取一个文本文件的内容。',
  read_image: '读取并显示一张图片。',
  write: '新建文本文件或整体重写文件。',
  edit: '对单个文本文件做一次精确的字面量替换。',
  apply_patch: '用一个补丁统一新增、修改或移动多个文本文件。',
  glob: '按路径通配模式查找文件。',
  grep: '用正则表达式搜索文件内容。',
  pwsh: '在 PowerShell 中执行一条命令。',
  terminal_open: '新建一个可持久保留状态的终端会话。',
  terminal_send: '向持久终端发送文本或命令。',
  terminal_read: '读取持久终端保留的输出。',
  terminal_signal: '向持久终端的前台进程组发送信号。',
  terminal_list: '列出当前代理拥有的持久终端及状态。',
  terminal_close: '关闭一个持久终端会话。',
  user_terminal_list: '列出用户在侧边栏控制的终端。',
  user_terminal_read: '只读查看用户所控终端的最近屏幕输出。',
  job_list: '列出当前代理启动的后台作业。',
  job_output: '读取后台作业的输出或等待它结束。',
  job_kill: '请求停止一个不再需要的后台作业。',
  enter_worktree: '进入已有的或新建的 Git worktree（独立工作树）。',
  exit_worktree: '离开当前 worktree，返回原来的检出目录。',

  // Web and media
  web_search: '用联网搜索引擎检索当前信息。',
  web_fetch: '获取一个 URL 的页面并解码为文本。',
  advanced_search: '按时间窗口或指定搜索引擎检索网页。',
  multi_search: '并发查询多个搜索引擎并合并、去重结果。',
  free_search_test: '检测当前哪些联网搜索或图片搜索引擎可用。',
  platform_search: '在 GitHub、V2EX、B 站、Reddit 等特定平台搜索。',
  image_search: '搜索图片并以图片墙展示候选结果。',
  page_images: '从网页中提取图片及来源、许可信息。',
  save_images: '把选中的图片下载到工作区 images/ 目录。',
  generate_image: '用已配置的图片模型进行文生图。',
  edit_image: '按提示词编辑给定图片或做图生图。',
  get_image_generation_task: '查询后台图片生成任务的状态和结果。',
  cancel_image_generation_task: '取消排队或运行中的图片生成任务。',
  view_canvas: '查看当前无限画布选中图片节点的图片。',
  canvas_state: '读取无限画布的标题、视口、节点和选中项。',

  // Desktop
  cua_run_code: '运行 TypeScript 程序来观察和操作桌面应用。',

  // Scheduling and presentation
  schedule_create: '创建一个定时或周期性任务。',
  schedule_list: '列出已有的定时任务。',
  schedule_view: '查看一个定时任务的详情。',
  schedule_edit: '更新、暂停、恢复或删除定时任务。',
  present: '把现有文件声明为最终交付物展示给用户。',
  ask_user_question: '向用户提出带选项的澄清问题并等待回答。',

  // Session inspection
  session_search: '检索历史会话中的真实发言。',
  session_trace: '查看会话的祖先和后代谱系。',
  session_event_search: '在指定会话的事件历史中按内容检索。',
  session_event_read: '读取某个会话事件及相邻事件摘要。',
  session_event_trace: '查看一个事件的所有替换和关联。',

  // Memory and emotion
  'mcp__memory__search_memory': '跨长期、中期和归档记忆做统一检索。',
  'mcp__memory__get_memory_index': '浏览长期或中期记忆索引条目。',
  'mcp__memory__read_memory_entry': '按条目 ID 读取一条长期或中期记忆全文。',
  'mcp__memory__archive_search': '只读检索 memory archive 中归档的笔记。',
  'mcp__memory__archive_read': '读取一篇已归档笔记的全文。',
  'mcp__memory__archive_write': '把一条新笔记写入归档并建立索引。',
  'mcp__memory__read_emotion_state': '读取当前情绪状态和关系档案摘要。',
  'mcp__memory__diary_list': '列出本机加密日记的标题、时间和路径。',
  'mcp__memory__diary_read': '读取一篇本机加密日记的全文。',
  'mcp__memory__diary_write': '写一篇只属于用户的本机加密日记。',
  'mcp__memory__session_search': '在 memory 归档的历史会话中搜索以前聊过的内容。',

  // Runtime, MCP discovery and capabilities
  cordis_inspect: '只读查看 Cordis 运行时的服务、方法和事件接口。',
  capability_find_tools: '按关键词查找当前可调用的工具及其输入模式。',
  capability_execution_evidence: '查看本轮工具完成状态和命令退出码证据。',
  list_mcp_resources: '列出 MCP 服务器提供的资源。',
  list_mcp_resource_templates: '列出 MCP 服务器的参数化资源模板。',
  read_mcp_resource: '按 URI 读取一个 MCP 资源。',
  mcp_connector_catalog: '浏览 MCP 连接器市场目录和安装状态。',
  mcp_connector_status: '查看已配置 MCP 连接的启用、授权和错误状态。',
  mcp_connector_tools_list: '列出某个 MCP 连接或服务器提供的工具。',
  mcp_connector_tool_search: '在已连接 MCP 的工具缓存中搜索能力。',
  mcp_connector_tool_detail: '查看缓存中单个 MCP 工具的详情和参数模式。',
  mcp_connector_configure: '配置一个自定义或市场的 MCP 连接。',
  mcp_connector_connect: '一键连接目录中的一个 MCP 连接器。',
  mcp_connector_disconnect: '断开并移除一个 MCP 连接。',
  mcp_connector_reconnect: '重新建立并复检一条已启用的 MCP 连接。',
  mcp_connector_reconfigure: '原子更新一条自定义或导入的 MCP 连接。',
  mcp_connector_get_editable_config: '读取一条连接的可编辑配置，敏感值被打码。',
  mcp_connector_set_enabled: '启用或停用一条 MCP 连接。',
  mcp_connector_rename: '修改一条自定义或导入 MCP 连接的显示名。',
  mcp_connector_import_json: '批量导入 MCP 连接 JSON 配置。',
  mcp_connector_export_config: '导出脱敏的 MCP 连接配置 JSON。',
  mcp_connector_install_from_url: '从连接器描述 URL 拉取并安装连接器。',
  mcp_connector_refresh_catalog: '强制刷新 MCP 连接器市场目录缓存。',
  mcp_connector_publish: '在本机目录上架或下架一个连接器。',
  mcp_connector_health_check: '检查已配置 MCP 连接的握手、凭据和网络健康。',
  mcp_connector_policy: '查看、预览、应用或回滚 MCP 治理策略。',
  mcp_connector_scope: '查看、预览、应用或回滚连接的作用域。',
  mcp_connector_session_tools: '管理当前会话按需启用的 MCP 业务工具。',
  mcp_connector_snapshot: '列出、创建、预览或恢复 MCP 配置快照。',
  mcp_connector_migration_preview: '只读预览可迁移的旧企查查授权。',
  mcp_connector_migrate_legacy: '把旧企查查 OAuth 授权迁移到 MCP 连接器。',

  // Built-in MCP servers
  'mcp__context7__resolve-library-id': '把库名解析为 Context7 的库 ID。',
  'mcp__context7__query-docs': '按库 ID 查询 Context7 的最新库文档。',
  'mcp__everything__everything_search': '用 Everything 索引快速搜索本机文件。',
  'mcp__everything__everything_glob': '用 Everything 在指定目录按通配符找文件。',
  'mcp__everything__everything_open': '用系统默认程序打开文件或文件夹。',
  'mcp__everything__quick_index_prompt': '按主题查找相关文档并生成摘要提示词。',
  'mcp__kensaku__search': '通过 Kensaku 本地索引搜索文件名、路径和内容。',
  'mcp__kensaku__regex_search': '在 Kensaku 索引内容上做有界正则搜索。',
  'mcp__kensaku__read_snippet': '读取索引文件中围绕关键词的代码片段。',
  'mcp__kensaku__find_symbol': '在索引源码中按名称查找函数、类等符号定义。',
  'mcp__kensaku__index_state': '查看 Kensaku 索引的新鲜度、进度和覆盖范围。',
  'mcp__kensaku__health_check': '检查 Kensaku 本地索引服务的健康状况。',
  'mcp__markitdown__convert_to_markdown': '把文件或网页资源转换为 Markdown。',

  // This plugin's gateway
  prompt_read: '按需读取长尾提示词，或读取工具细则并加载完整工具定义。',
});

export function oneLineSummary(name, description) {
  const curated = TOOL_SUMMARIES[name];
  if (curated) return curated;
  const text = String(description ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[`*_>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return `工具 ${name}（暂无简介，使用前先读取细则）。`;
  const firstSentence = text.split(/(?<=[.!?。！？])\s*/)[0] || text;
  return firstSentence.length <= 64 ? firstSentence : `${firstSentence.slice(0, 63).trimEnd()}…`;
}
