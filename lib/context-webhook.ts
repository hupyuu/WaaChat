import { signHmacSha256 } from './crypto';

export interface ContextCardSection {
  title: string;
  items: Array<{
    label: string;
    value: string;
    badge?: 'ok' | 'warn' | 'error' | 'info';
  }>;
}

export async function fetchSiteContext(params: {
  url: string;
  siteKey: string;
  siteSecret: string;
  externalUserId: string | null;
  visitorName: string;
  email: string;
  phone: string;
}): Promise<ContextCardSection[] | null> {
  const url = params.url.trim();
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return null;
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    siteKey: params.siteKey,
    externalUserId: params.externalUserId,
    visitorName: params.visitorName,
    email: params.email,
    phone: params.phone,
  });
  const sig = signHmacSha256(`${ts}.${body}`, params.siteSecret);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WaaChat-Timestamp': ts,
        'X-WaaChat-Signature': sig,
      },
      body,
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { sections?: unknown };
    if (!Array.isArray(data?.sections)) return null;
    return data.sections
      .filter((s): s is ContextCardSection => Boolean(s && typeof s === 'object' && typeof (s as ContextCardSection).title === 'string' && Array.isArray((s as ContextCardSection).items)))
      .slice(0, 8);
  } catch {
    return null;
  }
}
