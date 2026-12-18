import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok, parseIntId } from '@/lib/http';
import { deleteKbEntry, updateKbEntry } from '@/lib/repos/kb';

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json()) as {
      question?: string;
      answer?: string;
      keywords?: string;
      category?: string;
      sortOrder?: number;
      isActive?: boolean;
    };
    const entry = await updateKbEntry(id, {
      question: body.question,
      answer: body.answer,
      keywords: body.keywords,
      category: body.category,
      sortOrder: body.sortOrder,
      isActive: body.isActive,
    });
    return ok({ entry });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    await deleteKbEntry(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
