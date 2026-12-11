import { redirect } from 'next/navigation';
import { getCurrentAgent } from '@/lib/auth';
import { countAgents } from '@/lib/repos/agents';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const total = await countAgents();
  if (total === 0) redirect('/setup');
  const agent = await getCurrentAgent();
  if (agent) redirect('/desk');
  redirect('/login');
}
