import Redis from 'ioredis';

export const REDIS_PREFIX = process.env.REDIS_PREFIX || 'waachat:';

const globalForRedis = globalThis as unknown as {
  __waachatRedis?: Redis;
};

function redisOptions() {
  return {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number(process.env.REDIS_PORT || 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times: number) {
      return Math.min(times * 500, 10_000);
    },
  };
}

export function getRedis(): Redis {
  if (!globalForRedis.__waachatRedis) {
    const client = new Redis(redisOptions());
    client.on('error', (err) => {
      console.error('[waachat-redis] error:', err.message);
    });
    globalForRedis.__waachatRedis = client;
  }
  return globalForRedis.__waachatRedis;
}

export function createRedisSubscriber(): Redis {
  const sub = new Redis(redisOptions());
  sub.on('error', (err) => {
    console.error('[waachat-redis-sub] error:', err.message);
  });
  return sub;
}

export async function redisGet(key: string): Promise<string | null> {
  try {
    return await getRedis().get(REDIS_PREFIX + key);
  } catch {
    return null;
  }
}

export async function redisSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  try {
    if (ttlSeconds && ttlSeconds > 0) {
      await getRedis().set(REDIS_PREFIX + key, value, 'EX', ttlSeconds);
    } else {
      await getRedis().set(REDIS_PREFIX + key, value);
    }
  } catch {
    // ignore transient redis failure
  }
}

export async function redisDel(key: string): Promise<void> {
  try {
    await getRedis().del(REDIS_PREFIX + key);
  } catch {
    // ignore
  }
}
