import type { Dictionary } from '../types';

/**
 * api 词典：key = 中文原文，value = 英文译文。
 *
 * 收集范围（WaaChat V1.5 全量服务端文案）：
 *  - `app/api` 下各 `route.ts` 里 `fail('…')` 的**第一个参数**（含模板字符串，`${x}` → `{x}`）；
 *  - `lib` 下各 `.ts` 里 `throw new Error('…')` 的文案（经 `handleApiError` 映射成 400 文案）；
 *  - 以 `{ ok: false, message | error | detail }` 返回、最终经 `fail()` / JSON `error` 字段
 *    抛给前端的中文文案（营业时间校验、访客身份解析、路由接单、邮件发送、IM 通道适配器）；
 *  - `app/api/admin/reports/export` 直接返回的 `{ ok: false, error }`。
 *
 * ⚠️ 约定：
 *  - key 与中文原文**逐字一致**（标点 / 全角半角 / 空格都不动）；模板字符串用 `{name}` 占位；
 *  - `UNAUTHORIZED` / `FORBIDDEN` / `INTERNAL_ERROR` 是 **code 不是文案**，不进本表；
 *  - 术语：访客 Visitor · 客服 Agent · 会话 Conversation · 工单 Ticket · 认领 Claim ·
 *    转接 Transfer · 访客侧 visitor side · 营业时间 business hours。
 */
export const apiEn: Dictionary = {
  // ── 会话 / 消息 ────────────────────────────────────────────────
  '会话不存在': 'Conversation not found',
  '会话已结束': 'This conversation has ended',
  '机器人问答未启用': 'Bot Q&A is not enabled',
  '会话已结束，无法接单': 'This conversation has ended and can no longer be claimed',
  '会话刚被分配给其他客服，请刷新后重试':
    'This conversation was just assigned to another agent; please refresh and try again',
  '无效的会话': 'Invalid conversation',
  '无效的会话 ID': 'Invalid conversation ID',
  '消息不存在': 'Message not found',
  '消息内容不能为空': 'Message content cannot be empty',
  '消息内容过长': 'Message content is too long',
  '消息已撤回': 'This message has been recalled',
  '消息保存失败': 'Failed to save the message',
  '只能编辑或撤回自己发送的消息': 'You can only edit or recall messages you sent yourself',
  '只能撤回自己发送的消息': 'You can only recall messages you sent yourself',
  '只有纯文本消息可以编辑': 'Only plain text messages can be edited',
  '来自 IM 渠道的消息不支持编辑或撤回': 'Messages from an IM channel cannot be edited or recalled',
  '超过 15 分钟的消息不能编辑': 'Messages older than 15 minutes cannot be edited',
  '超过 15 分钟的消息不能撤回': 'Messages older than 15 minutes cannot be recalled',
  '超过 2 分钟的消息不能撤回': 'Messages older than 2 minutes cannot be recalled',
  '不支持的操作': 'Unsupported operation',
  '该消息不支持撤回': 'This message cannot be recalled',

  // ── 访客 / 离线留言 ───────────────────────────────────────────
  '访客不存在': 'Visitor not found',
  '访客姓名不能为空': 'Visitor name cannot be empty',
  '访客初始化失败': 'Failed to initialize the visitor',
  '当前访客已被限制访问': 'This visitor has been blocked from accessing',
  '当前访客已被限制发起对话': 'This visitor is not allowed to start a chat',
  '邮箱格式不正确': 'Invalid email address',
  '留言内容不能超过 2000 字': 'Message content cannot exceed 2000 characters',

  // ── 工单 ─────────────────────────────────────────────────────
  '工单不存在': 'Ticket not found',
  '工单标题不能为空': 'Ticket subject cannot be empty',
  '工单标题不能超过 200 字': 'Ticket subject cannot exceed 200 characters',
  '工单创建失败': 'Failed to create the ticket',
  '无效的工单状态': 'Invalid ticket status',
  '无效的工单状态筛选': 'Invalid ticket status filter',
  '无效的优先级': 'Invalid priority',
  '无效的客服 ID': 'Invalid agent ID',
  '备注内容不能为空': 'Note content cannot be empty',
  '备注内容不能超过 1000 字': 'Note content cannot exceed 1000 characters',

  // ── 客服 / 权限 / 协作人 ───────────────────────────────────────
  '客服不存在': 'Agent not found',
  '客服不存在或已停用': 'Agent not found or disabled',
  '该客服已停用': 'This agent has been disabled',
  '该客服已是会话负责人': 'This agent is already the owner of the conversation',
  '请选择要邀请的同事': 'Please choose the colleague to invite',
  '无需邀请自己': 'You cannot invite yourself',
  '只有会话负责人或管理员可以移出协作人':
    'Only the conversation owner or an administrator can remove a collaborator',
  '「{target.displayName}」当前接待量已达上限（{target.openCount}/{target.maxConcurrentChats}）':
    'Agent "{target.displayName}" has reached the concurrent chat limit ({target.openCount}/{target.maxConcurrentChats})',
  '请先登录': 'Please sign in first',
  '无权限执行此操作': 'You do not have permission to perform this action',
  '参数错误': 'Invalid parameters',
  '不能删除当前登录账号': 'You cannot delete the account you are currently signed in with',

  // ── 客服账号 ──────────────────────────────────────────────────
  '用户名须为 3-40 位字母、数字或 _.-':
    'The username must be 3-40 characters of letters, digits, _ or -',
  '用户名已存在': 'This username already exists',
  '密码至少 6 位': 'The password must be at least 6 characters',
  '客服昵称不能为空': 'Agent display name cannot be empty',
  '客服昵称不能超过 64 字': 'Agent display name cannot exceed 64 characters',
  '创建客服失败': 'Failed to create the agent',

  // ── 站点 / 触发器 ─────────────────────────────────────────────
  '站点不存在': 'Site not found',
  '站点不存在或已停用': 'Site not found or disabled',
  '站点标识已存在': 'This site key already exists',
  '站点标识须为 2-40 位小写字母、数字、下划线或短横线':
    'The site key must be 2-40 lowercase letters, digits, underscores or hyphens',
  '缺少 siteKey': 'siteKey is missing',
  '请选择站点': 'Please choose a site',
  '触发器不存在': 'Trigger not found',
  '触发器不存在或已停用': 'Trigger not found or disabled',
  '「指定页面」触发必须填写页面匹配规则':
    'A "specified page" trigger must have a page match rule',
  '问候语不能为空': 'The greeting message cannot be empty',
  '无效的 triggerId': 'Invalid triggerId',

  // ── 搜索 / 报表 / 导出 ────────────────────────────────────────
  '请输入搜索关键词': 'Please enter a search keyword',
  '关键词至少 2 个字符': 'The keyword must be at least 2 characters',
  '无效的状态筛选': 'Invalid status filter',
  '无效的归属筛选': 'Invalid assignment filter',
  '起始日期格式应为 YYYY-MM-DD': 'The start date must be in YYYY-MM-DD format',
  '结束日期格式应为 YYYY-MM-DD': 'The end date must be in YYYY-MM-DD format',
  '不支持的导出格式（支持 txt / csv / html）':
    'Unsupported export format (supported: txt / csv / html)',
  '不支持的导出类型': 'Unsupported export type',

  // ── 营业时间 ──────────────────────────────────────────────────
  '营业时间格式不正确': 'The business hours format is invalid',
  '无效的时区': 'Invalid time zone',
  '未知的星期字段：{key}': 'Unknown weekday field: {key}',
  '{WEEKDAY_LABELS[key]}的营业时间格式不正确':
    'The business hours for {WEEKDAY_LABELS[key]} are invalid',
  '{WEEKDAY_LABELS[key]}的营业时段格式不正确':
    'The business hour range for {WEEKDAY_LABELS[key]} is invalid',
  '{WEEKDAY_LABELS[key]}最多支持 {MAX_RANGES_PER_DAY} 个时段':
    '{WEEKDAY_LABELS[key]} supports at most {MAX_RANGES_PER_DAY} ranges',
  '{WEEKDAY_LABELS[key]}的时间格式应为 HH:mm':
    'The time format for {WEEKDAY_LABELS[key]} must be HH:mm',
  '{WEEKDAY_LABELS[key]}的结束时间必须晚于开始时间':
    'The end time for {WEEKDAY_LABELS[key]} must be later than the start time',
  '{WEEKDAY_LABELS[key]}已启用但没有营业时段':
    '{WEEKDAY_LABELS[key]} is enabled but has no business hour range',
  '启用营业时间后，至少需要设置一个营业时段':
    'After enabling business hours, at least one business hour range must be set',
  '当前为营业时间，请直接发起对话': 'We are currently open; please start a chat directly',

  // ── 登录 / 安装向导 ────────────────────────────────────────────
  '请输入用户名和密码': 'Please enter your username and password',
  '用户名或密码错误': 'Incorrect username or password',
  '系统已完成初始化，请直接登录': 'Setup is already complete; please sign in directly',
  '系统已完成初始化，安装向导已关闭': 'Setup is already complete; the installation wizard is closed',
  '请填写管理员用户名': 'Please provide the administrator username',
  '管理员密码至少 6 位': 'The administrator password must be at least 6 characters',
  '请填写数据库地址': 'Please provide the database host address',
  '请填写数据库名': 'Please provide the database name',
  '请填写数据库用户': 'Please provide the database user',
  '请填写 Redis 地址': 'Please provide the Redis address',
  '容器名只能包含字母、数字、点、下划线和短横线':
    'The container name may only contain letters, digits, dots, underscores and hyphens',
  '该接口只支持 GET': 'This endpoint only supports GET',
  '尚未完成安装，无法生成部署产物':
    'Installation is not complete; deployment artifacts cannot be generated',
  '连接失败：{message}': 'Connection failed: {message}',

  // ── 邮件 / 上传 ───────────────────────────────────────────────
  '请填写正确的收件邮箱': 'Please provide a valid recipient email address',
  '一次最多发送给 {MAX_RECIPIENTS} 个邮箱':
    'You can send to at most {MAX_RECIPIENTS} email addresses at a time',
  '邮件服务未配置（SMTP_HOST 未设置）':
    'The mail service is not configured (SMTP_HOST is not set)',
  '邮件发送失败：{sanitizeError(err, cfg)}': 'Failed to send the email: {sanitizeError(err, cfg)}',
  '未知错误': 'Unknown error',
  '请选择文件': 'Please choose a file',
  '文件大小须在 1B ~ {maxMb}MB 之间': 'The file size must be between 1B and {maxMb}MB',
  "不支持的文件类型: .{ext || 'unknown'}": 'Unsupported file type: .{ext || \'unknown\'}',

  // ── 标签 / 话术 / 通道 ────────────────────────────────────────
  '缺少 tagId': 'tagId is missing',
  '标签名不能为空': 'Tag name cannot be empty',
  '请填写快捷词和回复内容': 'Please provide both the shortcut keyword and the reply content',
  '不支持的 IM 平台': 'Unsupported IM platform',
  '通道不存在': 'Channel not found',
  '创建通道失败': 'Failed to create the channel',
  '缺少 sessionKey': 'sessionKey is missing',
  '请输入要发送的消息': 'Please enter the message to send',
  '评分须为 1~5 星': 'The rating must be between 1 and 5 stars',
  '数据不完整': 'Incomplete data',

  // ── IM 通道（Telegram / Slack / 飞书 / 企微 / 钉钉）────────────
  '未配置 Telegram Chat ID': 'The Telegram Chat ID is not configured',
  '缺少 Telegram Bot Token': 'The Telegram Bot Token is missing',
  '缺少 Bot Token': 'The Bot Token is missing',
  '请配置 Bot Token + Channel ID 或 Webhook URL':
    'Please configure a Bot Token + Channel ID or a Webhook URL',
  'Telegram API HTTP {res.status}': 'Telegram API HTTP {res.status}',
  '请配置 Slack Bot Token + Channel ID 或 Incoming Webhook':
    'Please configure a Slack Bot Token + Channel ID or an Incoming Webhook',
  'Slack Socket Mode 需要 App-Level Token (xapp-...)':
    'Slack Socket Mode requires an App-Level Token (xapp-...)',
  'Slack apps.connections.open 失败': 'Slack apps.connections.open failed',
  'Slack chat.postMessage HTTP {res.status}': 'Slack chat.postMessage HTTP {res.status}',
  'Slack Webhook HTTP {res.status}': 'Slack Webhook HTTP {res.status}',
  '请配置飞书应用（App ID/Secret + Chat ID）或自定义机器人 Webhook':
    'Please configure a Feishu app (App ID/Secret + Chat ID) or a custom bot webhook',
  '请填写飞书 App ID/Secret 或群 Webhook':
    'Please provide a Feishu App ID/Secret or a group webhook',
  '飞书缺少 App ID / App Secret': 'The Feishu App ID / App Secret is missing',
  '飞书鉴权失败 code={data.code}': 'Feishu authentication failed, code={data.code}',
  '飞书 Webhook 失败 HTTP {res.status}': 'Feishu webhook failed with HTTP {res.status}',
  '飞书发消息失败 code={data.code}': 'Failed to send the Feishu message, code={data.code}',
  '未配置企微自建应用凭据或群 Webhook':
    'No WeCom custom app credentials or group webhook are configured',
  '请配置自建应用（CorpID/AgentID/CorpSecret）或群 Webhook':
    'Please configure a custom app (CorpID/AgentID/CorpSecret) or a group webhook',
  '企微自建应用缺少 corpId / corpSecret / agentId':
    'The WeCom custom app is missing corpId / corpSecret / agentId',
  '企微 Webhook 必须为 https://qyapi.weixin.qq.com/...':
    'The WeCom webhook must be https://qyapi.weixin.qq.com/...',
  '企微 gettoken errcode={data.errcode}': 'WeCom gettoken errcode={data.errcode}',
  '企微发送失败 errcode={data.errcode}': 'Failed to send via WeCom, errcode={data.errcode}',
  '企微 Webhook 失败 errcode={data.errcode}': 'The WeCom webhook failed, errcode={data.errcode}',
  '钉钉 Webhook 必须为 https://*.dingtalk.com': 'The DingTalk webhook must be https://*.dingtalk.com',
  '钉钉 accessToken HTTP {res.status}': 'DingTalk accessToken HTTP {res.status}',
  '获取钉钉 accessToken 失败': 'Failed to get the DingTalk accessToken',
  '缺少 Client ID / Client Secret': 'The Client ID / Client Secret is missing',
  '缺少 Client ID 或 Client Secret': 'The Client ID or Client Secret is missing',
  '缺少 robotCode': 'The robotCode is missing',
  '请至少配置 Client ID/Secret、群 Webhook 或通知接收人 UserID':
    'Please configure at least one of Client ID/Secret, a group webhook, or a recipient UserID',
  '未配置通知出口：请在通道里填「群 Webhook」或「通知接收人 UserID」；也可以让客服在钉钉里 @机器人 发一条带 #单号 的消息，系统会自动登记该客服。':
    'No notification target configured: fill in "Group Webhook" or "Recipient UserID" in the channel; alternatively an agent can send a message carrying a #ticket number to @the bot in DingTalk and the system will register that agent automatically.',
  '机器人单聊 HTTP {res.status}': 'Robot direct message HTTP {res.status}',
  '机器人单聊：{e instanceof Error ? e.message : String(e)}':
    'Robot direct message: {e instanceof Error ? e.message : String(e)}',
  '机器人单聊发送失败：{e instanceof Error ? e.message : String(e)}':
    'Failed to send the robot direct message: {e instanceof Error ? e.message : String(e)}',
  '群 Webhook：{e instanceof Error ? e.message : String(e)}':
    'Group Webhook: {e instanceof Error ? e.message : String(e)}',
  '群 Webhook 发送失败：{e instanceof Error ? e.message : String(e)}':
    'Failed to send the group webhook: {e instanceof Error ? e.message : String(e)}',
  '企业应用凭据校验失败：{e instanceof Error ? e.message : String(e)}':
    'Enterprise app credential validation failed: {e instanceof Error ? e.message : String(e)}',

  // ── IM 通道回执 / 兜底回复 ────────────────────────────────────
  '未找到会话单号 #{ticketMatch[1]}，请核对单号后重试。':
    'Conversation ticket #{ticketMatch[1]} not found; please check the ticket number and try again.',
  '请带上会话单号回复，格式：#单号 回复内容（例如 #WY202612111234 你好，已为您处理）。单聊或话题内首次带单号后会自动记住会话。':
    'Please include the conversation ticket number in your reply, in the format: #ticket-number your message (e.g. #WY202612111234 Hello, I have handled your request). The conversation is remembered after the first reply carrying a ticket number in a direct chat or thread.',
  '已定位到会话 #{conversation.ticketNo}，请在单号后附上要发送给访客的文字内容。':
    'Located conversation #{conversation.ticketNo}; please append the text you want to send to the visitor after the ticket number.',
  '目前钉钉兜底回复仅支持文字消息，图片/文件请在 WaaChat 工作台发送。':
    'DingTalk fallback replies currently support text messages only; please send images or files from the WaaChat desk.',

  // ── 通用 ──────────────────────────────────────────────────────
  '服务器内部错误': 'Internal server error',
  '无效状态': 'Invalid status',
  '无效的 ID': 'Invalid ID',
  'HTTP {res.status}': 'HTTP {res.status}',
  'Webhook HTTP {res.status}': 'Webhook HTTP {res.status}',
  'gateway HTTP {res.status}': 'Gateway HTTP {res.status}',
  'gateway 未返回 endpoint/ticket': 'The gateway did not return an endpoint/ticket',
  'Invalid encrypted secret format': 'Invalid encrypted secret format',

  // ── AI 模型（批次 G）────────────────────────────────────────
  '无效的站点 ID': 'Invalid site ID',
  '请填写 API Key': 'Please enter an API Key',
  '启用 AI 回答前请填写 API Key': 'Please enter an API Key before enabling AI answers',
  'AI 接口地址不能超过 512 字符': 'The AI API URL cannot exceed 512 characters',
  'AI 接口地址格式不正确（需以 http:// 或 https:// 开头）':
    'Invalid AI API URL (must start with http:// or https://)',
  '模型名称不能超过 128 字符': 'The model name cannot exceed 128 characters',
  '超时时间须为 3–60 秒': 'Timeout must be between 3 and 60 seconds',
  '系统提示词不能超过 4000 字': 'The system prompt cannot exceed 4000 characters',
  '单 IP 每日 AI 回答上限须为 0–100000 的整数':
    'The daily AI reply limit per IP must be an integer between 0 and 100000',
  'API Key 不能超过 512 字符': 'The API Key cannot exceed 512 characters',
  'AI 接口请求超时': 'AI API request timed out',
  'AI 接口请求失败': 'AI API request failed',
  'AI 接口请求失败：{message}': 'AI API request failed: {message}',
  'AI 接口返回 HTTP {status}：{detail}': 'AI API returned HTTP {status}: {detail}',
  'AI 接口返回 HTTP {status}': 'AI API returned HTTP {status}',
  'AI 接口返回格式不正确': 'Invalid response format from the AI API',
  'AI 接口返回内容为空': 'The AI API returned an empty response',

  // ── 知识库 / 商品批量删除 ──────────────────────────────────────
  '请选择要删除的知识库条目': 'Please select knowledge entries to delete',
  '请选择要删除的商品': 'Please select products to delete',
  '一次最多删除 1000 项': 'You can delete at most 1000 items at a time',

  // ── 知识库 AI 添加 ─────────────────────────────────────────────
  '请输入提示词': 'Please enter a prompt',
  '提示词不能超过 4000 字': 'The prompt cannot exceed 4000 characters',
  '提示词中请包含网站地址（例如 https://www.example.com）':
    'The prompt must include a website URL (e.g. https://www.example.com)',
  '请先在「AI 模型回答」中配置 API Key':
    'Please configure an API Key in "AI model answers" first',
  'AI 返回内容格式不正确': 'The AI response format is invalid',
  '请求超时': 'Request timed out',
  '网络请求失败': 'Network request failed',
  '页面没有可读取的内容': 'The page has no readable content',
  '页面没有可读取的文本': 'The page has no readable text',
  '不是网页内容': 'Not a web page',
  '未能读取到网站内容': 'Could not read any website content',
  '网站地址格式不正确': 'Invalid website URL',
  '无法读取网站内容：{reason}': 'Unable to read website content: {reason}',
};
