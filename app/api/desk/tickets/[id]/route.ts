import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { listAgentLoads } from '@/lib/repos/routing';
import {
  getTicketById,
  listTicketNotes,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  updateTicket,
  type TicketPriority,
  type TicketStatus,
} from '@/lib/repos/tickets';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const ticket = await getTicketById(id);
    if (!ticket) return fail('工单不存在', 404);
    const notes = await listTicketNotes(id);
    return ok({ ticket, notes });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const existing = await getTicketById(id);
    if (!existing) return fail('工单不存在', 404);

    const body = (await req.json().catch(() => ({}))) as {
      status?: string;
      priority?: string;
      assignedAgentId?: number | null;
      subject?: string;
    };

    const input: {
      status?: TicketStatus;
      priority?: TicketPriority;
      assignedAgentId?: number | null;
      subject?: string;
    } = {};

    if (body.status !== undefined) {
      if (!TICKET_STATUSES.includes(body.status as TicketStatus)) {
        return fail('无效的工单状态', 400);
      }
      input.status = body.status as TicketStatus;
    }
    if (body.priority !== undefined) {
      if (!TICKET_PRIORITIES.includes(body.priority as TicketPriority)) {
        return fail('无效的优先级', 400);
      }
      input.priority = body.priority as TicketPriority;
    }
    if (body.assignedAgentId !== undefined) {
      if (body.assignedAgentId === null) {
        input.assignedAgentId = null;
      } else {
        const agentId = Number(body.assignedAgentId);
        if (!Number.isInteger(agentId) || agentId <= 0) return fail('无效的客服 ID', 400);
        const loads = await listAgentLoads();
        const target = loads.find((a) => a.id === agentId);
        if (!target || !target.isActive) return fail('客服不存在或已停用', 400);
        input.assignedAgentId = agentId;
      }
    }
    if (body.subject !== undefined) {
      const subject = String(body.subject).trim();
      if (!subject) return fail('工单标题不能为空', 400);
      if (subject.length > 200) return fail('工单标题不能超过 200 字', 400);
      input.subject = subject;
    }

    if (Object.keys(input).length === 0) return fail('没有需要更新的字段', 400);

    const ticket = await updateTicket(id, input);
    return ok({ ticket });
  } catch (err) {
    return handleApiError(err);
  }
}
