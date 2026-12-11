export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensureSchema } = await import('./lib/db');
    const { startChannelPool } = await import('./lib/channels/pool');
    try {
      await ensureSchema();
      await startChannelPool();
      // V1.5 · 批次 3：超时转接 + 排队自动分配的定时清扫
      const { startRoutingWorker } = await import('./lib/repos/routing');
      startRoutingWorker();
    } catch (err) {
      console.error('[waachat] instrumentation init error:', err);
    }
  }
}
