import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { query } from '@/lib/db';
import { getConversationById } from '@/lib/repos/conversations';
import {
  createTicketForConversation,
  listTickets,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  type TicketStatus,
} from '@/lib/repos/tickets';

export async function GET(req: Request) {
  try {
    const me = await requireAgent();
    const sp = new URL(req.url).searchParams;
    const siteIdRaw = sp.get('siteId');
    const siteId = siteIdRaw && !Number.isNaN(Number(siteIdRaw)) ? Number(siteIdRaw) : undefined;
    const statusRaw = sp.get('status') || 'all';
    if (statusRaw !== 'all' && !TICKET_STATUSES.includes(statusRaw as TicketStatus)) {
      return fail('无效的工单状态筛选', 400);
    }
    const assignedRaw = sp.get('assigned') || 'all';
    if (!['all', 'mine', 'unassigned'].includes(assignedRaw)) {
      return fail('无效的归属筛选', 400);
    }
    const limitRaw = Number(sp.get('limit') || '50');
    const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 50;

    const tickets = await listTickets({
      siteId,
      status: statusRaw as 'all' | TicketStatus,
      assignedMode: assignedRaw as 'all' | 'mine' | 'unassigned',
      agentId: me.id,
      limit,
    });

    const countRows = await query<{ status: string; cnt: string }>(
      `SELECT status, COUNT(*) AS cnt FROM lc_tickets
        ${siteId ? 'WHERE site_id = ?' : ''}
        GROUP BY status`,
      siteId ? [siteId] : [],
    );
    const counts: Record<string, number> = { all: 0 };
    for (const s of TICKET_STATUSES) counts[s] = 0;
    for (const r of countRows) {
      const n = Number(r.cnt) || 0;
      counts[r.status] = n;
      counts.all += n;
    }

    return ok({
      tickets,
      counts,
      statusLabels: TICKET_STATUS_LABELS,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * 把一个会话转成工单（幂等：同一会话只会有一张工单）。
 */
export async function POST(req: Request) {
  try {
    await requireAgent();
    const body = (await req.json().catch(() => ({}))) as {
      conversationId?: number;
      subject?: string;
      content?: string;
      priority?: 'low' | 'normal' | 'high';
    };
    const conversationId = Number(body.conversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return fail('无效的会话 ID', 400);
    }
    const conv = await getConversationById(conversationId);
    if (!conv) return fail('会话不存在', 404);

    const content =
      (body.content ?? '').trim() || conv.lastMessagePreview || `会话 #${conv.ticketNo} 转工单`;
    const { ticket, created } = await createTicketForConversation({
      conversationId: conv.id,
      siteId: conv.siteId,
      visitorId: conv.visitorId,
      subject: body.subject,
      content,
      contactName: conv.visitorName,
      contactEmail: conv.visitorEmail,
      contactPhone: conv.visitorPhone,
      source: 'desk',
      priority: body.priority,
    });
    return ok({ ticket, created }, created ? 201 : 200);
  } catch (err) {
    return handleApiError(err);
  }
}
