import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { createCannedResponse, deleteCannedResponse, listCannedResponses } from '@/lib/repos/conversations';

export async function GET() {
  try {
    await requireAdmin();
    return ok({ items: await listCannedResponses() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      siteId?: number | null;
      shortcut?: string;
      title?: string;
      content?: string;
      category?: string;
    };
    if (!body.shortcut?.trim() || !body.content?.trim()) return fail('请填写快捷词和回复内容');
    const item = await createCannedResponse({
      siteId: body.siteId ?? null,
      shortcut: body.shortcut,
      title: body.title || body.shortcut,
      content: body.content,
      category: body.category || '通用',
    });
    return ok({ item }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    await requireAdmin();
    const id = parseIntId(new URL(req.url).searchParams.get('id') || '');
    await deleteCannedResponse(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
