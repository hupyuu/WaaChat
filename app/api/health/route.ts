import { NextResponse } from 'next/server';
import { ensureSchema } from '@/lib/db';

export async function GET() {
  try {
    await ensureSchema();
    return NextResponse.json({ ok: true, service: 'waachat', ts: Date.now() });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'db_error' },
      { status: 500 },
    );
  }
}
