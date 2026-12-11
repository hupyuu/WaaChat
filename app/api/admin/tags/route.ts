import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok, parseIntId } from '@/lib/http';
import { createTag, deleteTag, listTags } from '@/lib/repos/conversations';

export async function GET() {
  try {
    await requireAdmin();
    return ok({ tags: await listTags() });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as { name?: string; color?: string };
    const tag = await createTag(body.name || '', body.color || '#3b82f6');
    return ok({ tag }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    await requireAdmin();
    const id = parseIntId(new URL(req.url).searchParams.get('id') || '');
    await deleteTag(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
