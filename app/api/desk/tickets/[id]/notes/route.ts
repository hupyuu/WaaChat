import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { addTicketNote, getTicketById, listTicketNotes } from '@/lib/repos/tickets';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const ticket = await getTicketById(id);
    if (!ticket) return fail('工单不存在', 404);

    const body = (await req.json().catch(() => ({}))) as { content?: string };
    const content = String(body.content ?? '').trim();
    if (!content) return fail('备注内容不能为空', 400);
    if (content.length > 1000) return fail('备注内容不能超过 1000 字', 400);

    const note = await addTicketNote(id, {
      agentId: me.id,
      agentName: me.displayName,
      content,
    });
    const notes = await listTicketNotes(id);
    return ok({ note, notes }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
