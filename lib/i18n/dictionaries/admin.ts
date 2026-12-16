import type { Dictionary } from '../types';

/**
 * admin 词典：key = 中文原文，value = 英文译文。
 * ⚠️ 只放**页面/接口真正用到的**词条，避免重复维护。
 *
 * 覆盖两个页面：
 * - `app/admin/page.tsx`（IM 通道池 / 接入站点 / 客服账号 / 快捷话术与标签 / 自动问候与触发器）
 * - `app/admin/reports/page.tsx`（数据报表）
 *
 * 占位符统一 `{name}`：页面写 `t('模式：{mode}', { mode: ch.receiveMode })`。
 * ⚠️ key 一律用引号包起来：中文原文里可能有 `…`、`（）`、`·` 这类不能做标识符的字符。
 */
export const adminEn: Dictionary = {
  // ── 顶栏 / 导航 ───────────────────────────────────────────────
  'WaaChat 独立管理后台': 'WaaChat Admin Console',
  '多站点 · 5 大 IM 通道池 · 开源可迁移': 'Multi-site · 5 IM channel pools · Open source & portable',
  'WaaChat 数据报表中心': 'WaaChat Data Reports',
  '数据报表': 'Data Reports',
  '进入客服工作台': 'Open Agent Workspace',
  '返回管理后台': 'Back to Admin Console',
  '客服工作台': 'Agent Workspace',

  // ── Tab ─────────────────────────────────────────────────────
  'IM 通道池 ({n})': 'IM Channels ({n})',
  '接入站点 ({n})': 'Sites ({n})',
  '客服账号 ({n})': 'Agents ({n})',
  '快捷话术与标签': 'Canned Replies & Tags',
  '自动问候与触发器 ({n})': 'Auto Greetings & Triggers ({n})',

  // ── IM 通道池 ────────────────────────────────────────────────
  '新增 IM 机器人通道': 'Add IM Bot Channel',
  'IM 平台': 'IM Platform',
  '通道名称': 'Channel Name',
  '例如：主客服钉钉群 / 海外TG群': 'e.g. Main support DingTalk group / Overseas TG group',
  '接收模式': 'Receive Mode',
  '保存并热启动通道': 'Save and hot-start the channel',
  '暂无 IM 通道，请在左侧添加（支持钉钉、企业微信、Telegram、飞书、Slack）':
    'No IM channels yet. Add one on the left (DingTalk, WeCom, Telegram, Feishu, Slack).',
  '测试推送': 'Send Test',
  '测试完成': 'Test finished',
  '已触发热重连': 'Hot reconnect triggered',
  '热重连': 'Hot Reconnect',
  '确定删除通道「{name}」？': 'Delete channel "{name}"?',
  '模式：{mode}': 'Mode: {mode}',
  '最后心跳：{time}': 'Last heartbeat: {time}',
  '回调地址：{url}': 'Callback URL: {url}',
  'IM 通道已创建并热加载到连接池': 'IM channel created and hot-loaded into the connection pool',
  '创建失败': 'Failed to create',

  // ── IM 平台 / 接收模式 / 字段（PROVIDER_META 的值） ──────────
  '钉钉 (DingTalk)': 'DingTalk',
  '企业微信 (WeCom)': 'WeCom',
  'Telegram Bot': 'Telegram Bot',
  '飞书 / Lark': 'Feishu / Lark',
  'Slack': 'Slack',
  'Stream 长连接（推荐，免公网回调）': 'Stream long connection (recommended, no public callback)',
  '仅群 Webhook 通知': 'Group Webhook notifications only',
  '自建应用加密回调（免 @机器人）': 'Encrypted callback for in-house apps (no @bot needed)',
  'Long Polling 长轮询（推荐，免公网回调）': 'Long polling (recommended, no public callback)',
  'HTTP Webhook 回调': 'HTTP Webhook callback',
  '事件订阅回调（支持话题回复）': 'Event subscription callback (supports topic replies)',
  'Socket Mode 长连接（免公网回调）': 'Socket Mode long connection (no public callback)',
  'Events API HTTP 回调': 'Events API HTTP callback',
  '仅 Incoming Webhook 通知': 'Incoming Webhook notifications only',
  'Client ID (AppKey)': 'Client ID (AppKey)',
  'Client Secret (AppSecret)': 'Client Secret (AppSecret)',
  'RobotCode（可选，通常同 Client ID）': 'RobotCode (optional, usually the same as Client ID)',
  '群自定义机器人 Webhook（通知用）': 'Group custom bot Webhook (for notifications)',
  '群机器人加签密钥（SEC 开头，可选）': 'Group bot signing secret (starts with SEC, optional)',
  '通知接收人 UserID（逗号分隔，可留空；客服在钉钉里带 #单号 回复过一次会自动登记）':
    'Notification recipients UserID (comma-separated, optional; agents who reply with a #ticket number in DingTalk are registered automatically)',
  'CorpID（企业 ID）': 'CorpID (enterprise ID)',
  'AgentID（应用 ID）': 'AgentID (app ID)',
  'CorpSecret（应用密钥）': 'CorpSecret (app secret)',
  '回调 Token（自建应用接收消息）': 'Callback token (for in-house apps to receive messages)',
  '回调 EncodingAESKey（43 位）': 'Callback EncodingAESKey (43 characters)',
  '默认接收人（如 @all 或 UserID1|UserID2）': 'Default recipients (e.g. @all or UserID1|UserID2)',
  '群机器人 Webhook（可选）': 'Group bot Webhook (optional)',
  'Bot Token': 'Bot Token',
  '通知目标 Chat ID（群或个人）': 'Target chat ID (group or direct message)',
  '默认 Topic Thread ID（可选）': 'Default topic thread ID (optional)',
  'API 反代地址（国内服务器可填反代）': 'API proxy base URL (optional for mainland China servers)',
  'Webhook Secret Token（可选）': 'Webhook secret token (optional)',
  '平台版本（填 feishu 或 lark）': 'Platform variant (fill in feishu or lark)',
  'App ID': 'App ID',
  'App Secret': 'App Secret',
  '通知目标 Chat ID (oc_...) 或 Open ID': 'Target chat ID (oc_...) or open ID',
  '事件校验 Verification Token': 'Event verification token',
  '事件加密 Encrypt Key（可选）': 'Event encryption key (optional)',
  '群自定义机器人 Webhook（可选）': 'Group custom bot Webhook (optional)',
  '群机器人签名密钥（可选）': 'Group bot signing secret (optional)',
  'Bot User OAuth Token (xoxb-...)': 'Bot user OAuth token (xoxb-...)',
  'App-Level Token (xapp-...，Socket Mode 必填)': 'App-level token (xapp-..., required for Socket Mode)',
  '通知频道 Channel ID (C0...)': 'Target channel ID (C0...)',
  'Signing Secret（Events API 验签用）': 'Signing secret (for Events API signature verification)',
  'Incoming Webhook URL（可选）': 'Incoming Webhook URL (optional)',

  // ── 接入站点 ─────────────────────────────────────────────────
  '新增接入站点': 'Add Site',
  '站点标识 (siteKey)': 'Site key (siteKey)',
  '例如：waayun / crh8': 'e.g. waayun / crh8',
  '站点显示名称': 'Site Display Name',
  '例如：蛙云手机': 'e.g. Waayun Phone',
  '主题色': 'Theme Color',
  '业务上下文 Webhook URL（可选）': 'Business context Webhook URL (optional)',
  '允许嵌入域名（每行一个，* 为不限）': 'Allowed embed domains (one per line, * for any)',
  '会话分配方式': 'Conversation Routing',
  '手动接单（客服自己抢）': 'Manual (agents claim by themselves)',
  '轮询分配（按上次接单时间）': 'Round robin (by last pickup time)',
  '空闲优先（谁最闲给谁）': 'Least busy (goes to the freest agent)',
  '接单后无响应自动转接（秒，0=关闭）': 'Auto transfer after no response (seconds, 0 = off)',
  '绑定 IM 通道（支持多选 / 多站共用）': 'Bind IM channels (multi-select, shared across sites)',
  '请先在「IM 通道池」添加通道': 'Add a channel under "IM Channels" first',
  '创建站点并生成接入密钥': 'Create site and generate access key',
  '预览聊天页': 'Preview chat page',
  '查看密钥': 'View key',
  '确定删除站点「{name}」？': 'Delete site "{name}"?',
  'Site Secret（JWT & Webhook 签名）：': 'Site Secret (JWT & Webhook signature):',
  'Context Webhook：': 'Context Webhook:',
  '已绑定的 IM 通道（点击切换）：': 'Bound IM channels (click to toggle):',
  '会话分配策略（V1.5 智能分配）': 'Routing policy (V1.5 smart assignment)',
  '分配方式': 'Routing mode',
  '无响应自动转接（秒，0=关闭）': 'Auto transfer on no response (seconds, 0 = off)',
  '需人工接单': 'Manual pickup required',
  '访客发消息即自动分配': 'Auto-assigned as soon as a visitor sends a message',
  '仅「在线」且未超接待上限的客服参与分配；客服离线或超时未首响的会话会自动转给其他在线客服（最多自动流转 3 次），都不可用时退回队列并给访客显示排队位次。':
    'Only "online" agents below their concurrency limit take part in routing; conversations with an offline agent or no first response are transferred to another online agent (up to 3 automatic transfers), and fall back to the queue with a position number shown to the visitor when nobody is available.',
  '已复制悬浮窗嵌入代码': 'Widget embed code copied',
  '创建站点失败': 'Failed to create site',
  '站点已创建': 'Site created',
  '更新分配策略失败': 'Failed to update the routing policy',
  '分配策略已更新，已对当前排队会话生效':
    'Routing policy updated and applied to the currently queued conversations',
  '已更新站点绑定的 IM 通道': 'Site channel bindings updated',

  // ── 客服账号 ─────────────────────────────────────────────────
  '新增客服 / 管理员': 'Add Agent / Admin',
  '登录用户名': 'Login username',
  '客服昵称': 'Display name',
  '登录密码（至少 6 位）': 'Password (at least 6 characters)',
  '普通客服（仅工作台）': 'Agent (workspace only)',
  '管理员（工作台 + 配置后台）': 'Admin (workspace + admin console)',
  '同时接待上限（V1.5 智能分配用，1–100）':
    'Max concurrent chats (used by V1.5 smart routing, 1–100)',
  '创建账号': 'Create account',
  '客服账号已创建': 'Agent account created',
  '角色：{role} · 状态：{status} · {active}': 'Role: {role} · Status: {status} · {active}',
  '更换头像': 'Change avatar',
  '上传头像': 'Upload avatar',
  '移除头像': 'Remove avatar',
  '头像已更新': 'Avatar updated',
  '头像已移除': 'Avatar removed',
  '头像上传失败': 'Avatar upload failed',
  '头像显示已更新': 'Avatar display updated',
  '显示客服头像': 'Show agent avatar',
  '接待上限': 'Chat limit',
  '接待上限已更新': 'Chat limit updated',
  '更新失败': 'Failed to update',

  // ── 快捷话术与标签 ───────────────────────────────────────────
  '快捷话术（工作台输入 / 触发）': 'Canned replies (workspace input / triggers)',
  '快捷话术已添加': 'Canned reply added',
  '触发词 如 hi': 'Trigger word, e.g. hi',
  '标题 如 欢迎语': 'Title, e.g. Welcome message',
  '回复正文…': 'Reply body…',
  '添加话术': 'Add reply',
  '标签已添加': 'Tag added',
  '标签名 如 支付问题 / VIP / 技术故障': 'Tag name, e.g. Payment issue / VIP / Technical fault',

  // ── 自动问候与触发器 ─────────────────────────────────────────
  '编辑触发器 #{id}': 'Edit trigger #{id}',
  '新增自动问候 / 触发器': 'Add auto greeting / trigger',
  '访客已有进行中的会话时不再打扰；同一条规则默认每个访客只展示一次。':
    'Visitors who already have an ongoing conversation are not interrupted; by default each rule is shown to a visitor only once.',
  '所属站点': 'Site',
  '规则名称': 'Rule name',
  '例如：首页欢迎语 / 价格页挽留': 'e.g. Homepage welcome / Pricing page retention',
  '触发时机': 'Trigger event',
  '延迟（秒）': 'Delay (seconds)',
  '页面匹配（多个用换行或逗号分隔，* 匹配任意字符）':
    'Page match (separate multiple entries with newlines or commas, * matches any characters)',
  '问候语': 'Greeting message',
  '您好！有任何问题都可以直接问我～': 'Hello! Feel free to ask me anything~',
  '显示的客服昵称（可选）': 'Displayed agent name (optional)',
  '例如：小蛙': 'e.g. Xiao Wa',
  '触发时自动展开聊天窗口（否则只显示气泡）':
    'Open the chat window automatically when triggered (otherwise only the bubble is shown)',
  '每个访客只展示一次（取消勾选 = 每次浏览会话都展示）':
    'Show once per visitor (uncheck = show it on every visit)',
  '保存修改': 'Save changes',
  '创建触发器': 'Create trigger',
  '已配置的触发器': 'Configured triggers',
  '还没有触发器，左侧可以创建第一条自动问候。':
    'No triggers yet — create the first auto greeting on the left.',
  '自动展开': 'Auto open',
  '每访客一次': 'Once per visitor',
  '每次会话': 'Every visit',
  '触发器已更新': 'Trigger updated',
  '触发器已创建': 'Trigger created',
  '触发器已删除': 'Trigger deleted',
  '进站后延迟': 'Delayed after entering the site',
  '指定页面': 'Specific page',
  '离开意图（鼠标移向顶部）': 'Exit intent (mouse moves towards the top)',

  // ── 营业时间（V1.5 离线留言） ────────────────────────────────
  '保存营业时间失败': 'Failed to save business hours',
  '营业时间已更新（非营业时间将自动转离线留言）':
    'Business hours updated (outside business hours messages become offline enquiries)',
  '已关闭营业时间限制': 'Business hours restriction disabled',
  '营业时间（V1.5 离线留言）': 'Business hours (V1.5 offline enquiries)',
  '启用营业时间': 'Enable business hours',
  '时区（IANA，如 Asia/Shanghai）': 'Time zone (IANA, e.g. Asia/Shanghai)',
  '另有 {n} 个时段（保留不变）': '{n} more time slot(s) (kept unchanged)',
  '启用后，营业时间外的访客消息会自动转成离线留言并生成工单，IM 通道立即收到「【离线留言】」通知。':
    'Once enabled, visitor messages outside business hours are turned into offline enquiries with a ticket, and the IM channels immediately receive an "[Offline enquiry]" notification.',
  '保存营业时间': 'Save business hours',
  '周一': 'Mon',
  '周二': 'Tue',
  '周三': 'Wed',
  '周四': 'Thu',
  '周五': 'Fri',
  '周六': 'Sat',
  '周日': 'Sun',

  // ── 报表：来源 / 指标 ────────────────────────────────────────
  '网页聊天窗': 'Web chat widget',
  '企业微信': 'WeCom',
  'Telegram': 'Telegram',
  '新增会话': 'New conversations',
  '消息数': 'Messages',
  '平均首响(秒)': 'Avg first response (s)',
  '{s} 秒': '{s}s',
  '{m} 分 {s} 秒': '{m}m {s}s',
  '趋势柱状图': 'Trend bar chart',
  '{label}：{value}': '{label}: {value}',
  '峰值 {max}': 'Peak {max}',

  // ── 报表：筛选区 ─────────────────────────────────────────────
  '会话量 · 响应时效 · 客服绩效 · 满意度':
    'Volume · Response time · Agent performance · Satisfaction',
  '今日': 'Today',
  '近 7 天': 'Last 7 days',
  '近 30 天': 'Last 30 days',
  '自定义': 'Custom',
  '开始日期': 'Start date',
  '至': 'to',
  '结束日期': 'End date',
  '查询': 'Query',
  '站点筛选': 'Site filter',
  '首响达标阈值': 'First response SLA threshold',
  '首响达标：30 秒内': 'SLA met: within 30 seconds',
  '首响达标：60 秒内': 'SLA met: within 60 seconds',
  '首响达标：3 分钟内': 'SLA met: within 3 minutes',
  '首响达标：5 分钟内': 'SLA met: within 5 minutes',
  '统计区间：': 'Reporting period:',
  '（{days} 天）': '({days} days)',
  '导出：': 'Export:',
  '概览指标': 'Overview metrics',
  '每日趋势': 'Daily trend',
  '客服绩效': 'Agent performance',
  '会话明细': 'Conversation details',
  '报表加载失败': 'Failed to load the report',
  '请选择开始与结束日期': 'Please pick a start and an end date',

  // ── 报表：KPI ────────────────────────────────────────────────
  '解决率': 'Resolution rate',
  '独立访客 {v}（新访客 {n}）': '{v} unique visitors ({n} new)',
  '区间内解决 {a} · 当前未结束 {b}': '{a} resolved in period · {b} still open',
  '平均首次响应': 'Average first response',
  '首响覆盖率 {p}（{r}/{c}）': 'First response coverage {p} ({r}/{c})',
  '{n} 秒内首响达标率': 'First response within {n}s',
  '达标 {a} / 已首响 {b}': '{a} within SLA / {b} responded',
  '平均等待接入': 'Average wait for pickup',
  '排队 → 客服接入': 'Queued → agent picked up',
  '平均解决耗时': 'Average resolution time',
  '会话创建 → 标记已解决': 'Conversation created → marked as resolved',
  '客户满意度': 'Customer satisfaction',
  '评价 {n} 条 · 评价率 {p}': '{n} ratings · rating rate {p}',
  '消息总量': 'Total messages',
  '访客 {a} · 客服 {b}': 'Visitor {a} · Agent {b}',

  // ── 报表：客服绩效表 ─────────────────────────────────────────
  '平均首响': 'Avg first response',
  '工作台回复数': 'Workspace replies',
  '（已停用）': '(disabled)',
  '暂无客服数据': 'No agent data',
  '{avg} / 5（{count}）': '{avg} / 5 ({count})',
  '口径：会话数 / 解决数 / 满意度按「当前归属客服」统计；转接过的会话计入最终接待人。回复数只统计在工作台发出的消息（IM 群内回复计入消息来源分布）。':
    'Definition: conversations / resolutions / satisfaction are counted for the agent currently owning the conversation; transferred conversations are attributed to the final handler. Replies only count the messages sent from the workspace (IM group replies are counted in the message source breakdown).',

  // ── 报表：满意度 / 来源 / 标签 / 时段 ─────────────────────────
  '满意度分布': 'Satisfaction distribution',
  '{score} 分': '{score} pts',
  '最新评价留言': 'Latest feedback',
  '暂无评价留言': 'No feedback yet',
  '消息来源分布': 'Message source breakdown',
  '区间内没有消息': 'No messages in this period',
  '标签分布': 'Tag distribution',
  '区间内没有打标签的会话': 'No tagged conversations in this period',
  '咨询时段分布（按小时）': 'Consultation hour distribution',
  '站点分布': 'Site distribution',
  '站点': 'Site',
  '会话': 'Conversations',

  // ── 报表：指标口径 ───────────────────────────────────────────
  '指标口径': 'Metric definitions',
  '新增会话 / 独立访客 / 满意度：按区间内创建的会话统计。':
    'New conversations / unique visitors / satisfaction: counted from the conversations created within the period.',
  '首次响应时长 = 访客第一条消息 → 客服第一条回复（工作台或 IM 回复都算）；访客没发过消息的会话不计入首响覆盖率与达标率。':
    'First response time = visitor first message → agent first reply (workspace or IM); conversations without any visitor message are excluded from the first response coverage and the SLA rate.',
  '等待接入时长 = 进入排队 → 客服接单 / 自动分配；解决耗时 = 会话创建 → 标记已解决。':
    'Wait for pickup = entering the queue → agent pickup / auto assignment; resolution time = conversation created → marked as resolved.',
  '解决率 = 区间内创建且已标记解决的会话 / 区间内创建的会话；「区间内解决」按解决时间落在区间内统计。':
    'Resolution rate = conversations created within the period and marked as resolved / conversations created within the period; "resolved in period" counts the conversations whose resolution time falls inside the period.',
  '时区以数据库服务器为准（东八区），日期为闭区间。':
    'The database server time zone (UTC+8) is authoritative; dates are inclusive on both ends.',
  '选择头像': 'Choose avatar',
  '收起头像': 'Collapse',
  '默认头像为本站 LOGO，也可从预设里选一个，或自定义上传：':
    'The site logo is the default avatar — pick a preset or upload your own:',
  '自定义上传': 'Upload custom',
  '预设头像分男女与不同装扮、发型；也支持 png / jpg / webp / gif 自定义上传。':
    'Presets cover men and women in different outfits and hairstyles; png / jpg / webp / gif uploads are supported too.',
};
