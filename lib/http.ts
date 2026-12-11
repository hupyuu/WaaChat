import { NextResponse } from 'next/server';

export function ok<T>(data: T, status = 200, headers?: HeadersInit): NextResponse {
  return NextResponse.json({ ok: true, data }, { status, headers });
}

export function fail(message: string, status = 400, code?: string, headers?: HeadersInit): NextResponse {
  return NextResponse.json({ ok: false, error: message, code }, { status, headers });
}

export function handleApiError(err: unknown, headers?: HeadersInit): NextResponse {
  if (err instanceof Error) {
    if (err.message === 'UNAUTHORIZED') return fail('请先登录', 401, 'UNAUTHORIZED', headers);
    if (err.message === 'FORBIDDEN') return fail('无权限执行此操作', 403, 'FORBIDDEN', headers);
    return fail(err.message, 400, undefined, headers);
  }
  return fail('服务器内部错误', 500, 'INTERNAL_ERROR', headers);
}

export function corsHeaders(origin?: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Visitor-Token',
    'Access-Control-Allow-Credentials': 'true',
  };
}

export function parseIntId(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error('无效的 ID');
  return n;
}
