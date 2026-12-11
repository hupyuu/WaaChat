import { requireAdmin } from '@/lib/auth';
import { reloadChannel } from '@/lib/channels/pool';
import { fail, handleApiError, ok } from '@/lib/http';
import {
  createChannel,
  listChannels,
  sanitizeChannelForAdmin,
  type ChannelProvider,
  type ChannelReceiveMode,
} from '@/lib/repos/channels';

const PROVIDERS = new Set<ChannelProvider>(['dingtalk', 'wecom', 'telegram', 'feishu', 'slack']);
const MODES = new Set<ChannelReceiveMode>(['stream', 'polling', 'webhook', 'outbound_only']);

export async function GET() {
  try {
    await requireAdmin();
    const channels = await listChannels();
    return ok({ channels: channels.map(sanitizeChannelForAdmin) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      name?: string;
      provider?: ChannelProvider;
      receiveMode?: ChannelReceiveMode;
      config?: Record<string, string>;
      enabled?: boolean;
    };
    if (!body.provider || !PROVIDERS.has(body.provider)) return fail('不支持的 IM 平台');
    const receiveMode: ChannelReceiveMode =
      body.receiveMode && MODES.has(body.receiveMode) ? body.receiveMode : 'stream';

    const ch = await createChannel({
      name: body.name || `${body.provider} 通道`,
      provider: body.provider,
      receiveMode,
      config: body.config || {},
      enabled: body.enabled !== false,
    });
    await reloadChannel(ch.id);
    return ok({ channel: sanitizeChannelForAdmin(ch) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
