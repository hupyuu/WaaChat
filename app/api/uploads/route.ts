import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { saveUploadedFile } from '@/lib/storage';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return fail('请选择文件', 400, undefined, headers);
    const saved = await saveUploadedFile(file);
    return ok(saved, 201, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
