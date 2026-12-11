import { clearAgentSessionCookie } from '@/lib/auth';
import { ok } from '@/lib/http';

export async function POST() {
  await clearAgentSessionCookie();
  return ok({ loggedOut: true });
}
