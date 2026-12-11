import type { ChannelProvider } from '../repos/channels';
import { dingtalkAdapter } from './providers/dingtalk';
import { feishuAdapter } from './providers/feishu';
import { slackAdapter } from './providers/slack';
import { telegramAdapter } from './providers/telegram';
import { wecomAdapter } from './providers/wecom';
import type { ChannelAdapter } from './types';

export const CHANNEL_ADAPTERS: Record<ChannelProvider, ChannelAdapter> = {
  dingtalk: dingtalkAdapter,
  wecom: wecomAdapter,
  telegram: telegramAdapter,
  feishu: feishuAdapter,
  slack: slackAdapter,
};

export function getChannelAdapter(provider: ChannelProvider): ChannelAdapter {
  return CHANNEL_ADAPTERS[provider];
}
