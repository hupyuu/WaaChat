export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureSchema } = await import('./lib/db');
    const { startChannelPool } = await import('./lib/channels/pool');
    try {
      await ensureSchema();
      await startChannelPool();
    } catch (err) {
      console.error('[waachat] instrumentation init error:', err);
    }
  }
}
