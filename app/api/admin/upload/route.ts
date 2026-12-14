import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { saveUploadedFile } from '@/lib/storage';

/**
 * 后台专用的文件上传（客服头像、站点 LOGO 等）。
 *
 * ⚠️ 与访客侧的 `POST /api/uploads` 区别：那个是**匿名开放**的（聊天附件要用），
 * 这里必须登录且是管理员，避免被当成公共图床。
 */
export async function POST(req: Request) {
  try {
    await requireAdmin();
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return fail('请选择文件', 400);
    const kind = String(form.get('kind') || 'image');
    const saved = await saveUploadedFile(
      file,
      kind === 'avatar' ? { allowedExts: ['png', 'jpg', 'jpeg', 'webp', 'gif'] } : undefined,
    );
    return ok(saved, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
