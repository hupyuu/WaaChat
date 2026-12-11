import { NextResponse } from 'next/server';
import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, parseIntId } from '@/lib/http';
import {
  parseTranscriptFormat,
  renderTranscript,
  transcriptContentType,
  transcriptFilename,
} from '@/lib/transcript';
import { buildTranscript } from '@/lib/transcript-server';

export const dynamic = 'force-dynamic';

/**
 * V1.5 · 批次 6：聊天记录下载
 *
 * GET /api/desk/conversations/:id/export?format=txt|csv|html&internal=0|1
 *   internal 默认 **0**（给访客看的版本，不含内部备注）
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const sp = new URL(req.url).searchParams;

    const format = parseTranscriptFormat(sp.get('format') ?? 'txt');
    if (!format) return fail('不支持的导出格式（支持 txt / csv / html）');

    const includeInternal = sp.get('internal') === '1';

    const data = await buildTranscript(id, { includeInternal, exportedBy: me.displayName });
    if (!data) return fail('会话不存在', 404);

    const body = renderTranscript(format, data);
    const filename = transcriptFilename(data.conversation, format);

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': transcriptContentType(format),
        'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
