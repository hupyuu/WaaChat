import fs from 'node:fs/promises';
import { resolveUploadFile } from '@/lib/storage';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ segments: string[] }> },
) {
  const { segments } = await ctx.params;
  const resolved = resolveUploadFile(segments);
  if (!resolved) return new Response('Not Found', { status: 404 });
  try {
    const buf = await fs.readFile(resolved.filePath);
    return new Response(buf, {
      headers: {
        'Content-Type': resolved.mime,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    return new Response('Not Found', { status: 404 });
  }
}
