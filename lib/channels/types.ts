import type { ChannelProvider, ChannelRecord, ChannelRuntimeStatus } from '../repos/channels';

export interface NormalizedInboundMessage {
  channelId: number;
  provider: ChannelProvider;
  externalMsgId?: string;
  externalChatId: string;
  externalThreadId?: string;
  replyToMsgId?: string;
  isDirectChat?: boolean;
  senderName: string;
  senderId?: string;
  text: string;
  /** Optional reply callback (e.g. DingTalk sessionWebhook, TG reply, Slack thread) */
  replyFn?: (text: string) => Promise<void>;
}

export interface OutboundNotifyPayload {
  ticketNo: string;
  conversationId: number;
  siteName: string;
  siteKey: string;
  visitorName: string;
  visitorContact: string;
  messageText: string;
  deskUrl: string;
  isNewConversation: boolean;
  extraConfig?: Record<string, string>;
}

export interface OutboundSendResult {
  ok: boolean;
  error?: string;
  externalChatId?: string;
  externalThreadId?: string;
  externalMsgId?: string;
}

export interface ChannelRunnerHandle {
  stop: () => void;
}

export interface ChannelAdapter {
  provider: ChannelProvider;
  /** Send a visitor notification to the IM platform */
  sendNotification(channel: ChannelRecord, payload: OutboundNotifyPayload): Promise<OutboundSendResult>;
  /** Send a test message to verify credentials/webhook */
  sendTest(channel: ChannelRecord): Promise<{ ok: boolean; detail: string }>;
  /** Start long-lived receiver (Stream / Polling / Socket Mode) if applicable */
  startReceiver?(
    channel: ChannelRecord,
    callbacks: {
      onStatus: (status: ChannelRuntimeStatus, error?: string) => Promise<void>;
      onInbound: (msg: NormalizedInboundMessage) => Promise<void>;
    },
  ): ChannelRunnerHandle | null;
}

export function buildDefaultNoticeText(p: OutboundNotifyPayload): string {
  const tag = p.isNewConversation ? '【新会话】' : '【访客消息】';
  const lines = [
    `${tag}[${p.siteName}] #${p.ticketNo}`,
    `访客：${p.visitorName}${p.visitorContact ? ` (${p.visitorContact})` : ''}`,
    `内容：${p.messageText.slice(0, 400)}`,
    `工作台直达：${p.deskUrl}`,
    `快捷回复：#${p.ticketNo} 你的回复内容`,
  ];
  return lines.join('\n');
}
