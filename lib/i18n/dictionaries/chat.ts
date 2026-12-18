import type { Dictionary } from '../types';

/**
 * chat 词典：key = 中文原文，value = 英文译文。
 * ⚠️ 只放**页面/接口真正用到的**词条，避免重复维护。
 *
 * 说明：
 * - 占位符统一 `{name}`：`t('当前第 {n} 位', { n: 1 })`。
 * - 少数英文译文**前后带空格**（如 '（共 {n} 人在等待）' → ' ({n} people waiting)'）：
 *   中文原文里这些标点紧贴前一个字，英文需要空格分隔，所以把空格写进译文里。
 * - 站点自己配置的文案（widgetConfig.welcomeMessage / offlineMessage / business.summary 等）
 *   **不进词典**——那是站点内容，不是界面文案。
 */
export const chatEn: Dictionary = {
  // —— 客服名兜底 ——

  // —— 顶部标题 / 按钮 ——
  '在线客服': 'Live Support',
  '实时在线为您解答': 'Real-time answers whenever you need them',
  '新对话': 'New chat',

  // —— 排队横幅 ——
  '正在为您排队，当前第': 'You are in queue, position number',
  '位{note}，客服接入后会第一时间回复您。': 'in line{note}. An agent will reply as soon as they join.',
  '（共 {n} 人在等待）': ' ({n} people waiting)',

  // —— 非营业时间横幅 ——
  '当前非工作时间，请留下您的问题与联系方式，我们会尽快回复。':
    'We are currently outside working hours. Please leave your question and your contact details, and we will get back to you as soon as possible.',
  '营业时间：': 'Business hours: ',
  '下次在线：': 'Next available: ',
  '留言': 'Leave a message',

  // —— 消息流 ——
  '自动问候': 'Auto greeting',
  '留言已收到，工单号': 'Your message has been received, ticket number',
  '。我们会在上班后尽快联系您。': '. We will get back to you as soon as we are back at work.',
  '你撤回了一条消息': 'You recalled a message',
  '{name} 撤回了一条消息': '{name} recalled a message',
  '我': 'Me',
  '{names} 正在输入…': '{names} is typing…',

  // —— 输入区 ——
  '发送图片/文件': 'Send image / file',
  '插入表情': 'Insert emoji',
  '输入消息…': 'Type here…',
  'Enter 发送，Shift+Enter 换行，支持粘贴截图':
    'Enter to send, Shift+Enter for a new line; screenshots can be pasted',
  // —— 知识库问答机器人 ——
  '{name} 正在为您解答': '{name} is answering your questions',
  '转人工客服': 'Talk to a human',
  '转接中…': 'Transferring…',
  '转接失败': 'Transfer failed',
  '机器人': 'Bot',
  '结束人工客服': 'End human support',
  '切换中…': 'Switching…',
  '切换失败': 'Failed to switch',
  '人工客服正在接待': 'An agent is helping you',
  '正在等待人工客服接入': 'Waiting for an agent',
  '已转人工留言': 'Message left for the agent',

  // —— 离线留言弹窗 ——
  '给我们留言': 'Leave us a message',
  '当前不在营业时间，留下问题与联系方式，客服上线后会第一时间联系您。':
    'We are currently outside working hours. Leave your question and your contact details, and an agent will get back to you as soon as they are online.',
  '请描述您的问题…': 'Please describe your question…',
  '您的称呼（选填）': 'Your name (optional)',
  '手机号（手机号 / 邮箱二选一）': 'Phone number (phone number or email, one of them is required)',
  '邮箱（手机号 / 邮箱二选一）': 'Email address (phone number or email, one of them is required)',
  '提交中…': 'Submitting…',
  '提交留言': 'Submit message',

  // —— 满意度评价弹窗 ——
  '满意度评价': 'Satisfaction rating',
  '感谢您的评价': 'Thanks for your feedback',
  '我们会继续改进服务': 'We will keep improving our service',
  '本次会话已结束': 'This conversation has ended',
  '请为客服的服务打个分': 'Please rate the agent service',
  '评分 {n} 分': 'Rating {n}',
  '非常不满意': 'Very dissatisfied',
  '不太满意': 'Somewhat dissatisfied',
  '一般': 'Neutral',
  '满意': 'Satisfied',
  '非常满意': 'Very satisfied',
  '可选：留下您的建议…': 'Optional: leave your suggestions…',
  '跳过': 'Skip',
  '提交评价': 'Submit rating',

  // —— 错误提示（本地兜底文案）——
  '无法连接到客服': 'Unable to connect to the agent',
  '缺少 site 参数（例如 /chat?site=waayun）': 'Missing site parameter (for example /chat?site=waayun)',
  '连接客服失败': 'Failed to connect to the agent',
  '发送失败': 'Failed to send the message',
  '请填写留言内容': 'Please enter your message',
  '请填写手机号或邮箱，方便我们联系您':
    'Please provide either a phone number or an email address so that we can contact you',
  '留言提交失败': 'Failed to submit your message',
  '上传失败': 'Failed to upload the file',
  '提交失败': 'Failed to submit',
  '撤回失败': 'Failed to recall the message',

  // —— 批次 B：聊前表单 & 自助 FAQ ——
  '常见问题': 'FAQ',
  '常见问题自助解答': 'Frequently Asked Questions',
  '返回聊天': 'Back to chat',
  '仍有疑问？发给在线客服 →': 'Still have questions? Ask an agent →',
  '开始咨询前，请填写基本信息': 'Please share a few details before we start',
  '请选择…': 'Select…',
  '开始对话': 'Start chat',
};
