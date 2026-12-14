import fs from 'node:fs/promises';
import path from 'node:path';
import { randomHex } from './crypto';

const ALLOWED_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf']);
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

export function getStorageRoot(): string {
  return process.env.STORAGE_ROOT || path.join(process.cwd(), 'data', 'uploads');
}

export async function saveUploadedFile(
  file: File,
  options?: { allowedExts?: string[] },
): Promise<{
  url: string;
  name: string;
  mime: string;
  size: number;
}> {
  const maxMb = Number(process.env.STORAGE_MAX_SIZE_MB || 20);
  if (file.size <= 0 || file.size > maxMb * 1024 * 1024) {
    throw new Error(`文件大小须在 1B ~ ${maxMb}MB 之间`);
  }
  const origName = (file.name || 'upload.png').replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '_');
  const ext = (origName.split('.').pop() || '').toLowerCase();
  const allowed = options?.allowedExts?.length ? new Set(options.allowedExts) : ALLOWED_EXTS;
  if (!allowed.has(ext)) {
    throw new Error(`不支持的文件类型: .${ext || 'unknown'}`);
  }
  const now = new Date();
  const monthDir = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const fileName = `${Date.now()}-${randomHex(8)}.${ext}`;
  const targetDir = path.join(getStorageRoot(), monthDir);
  await fs.mkdir(targetDir, { recursive: true });
  const buf = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(path.join(targetDir, fileName), buf);
  return {
    url: `/api/uploads/${monthDir}/${fileName}`,
    name: origName,
    mime: MIME_BY_EXT[ext] || 'application/octet-stream',
    size: buf.length,
  };
}

export function resolveUploadFile(segments: string[]): { filePath: string; mime: string } | null {
  if (!segments.length || segments.some((s) => !s || s.includes('..') || s.includes('/') || s.includes('\\'))) {
    return null;
  }
  const root = path.resolve(getStorageRoot());
  const full = path.resolve(root, ...segments);
  if (!full.startsWith(root + path.sep)) return null;
  const ext = (full.split('.').pop() || '').toLowerCase();
  return { filePath: full, mime: MIME_BY_EXT[ext] || 'application/octet-stream' };
}
