import Redis from 'ioredis';
import { resolveRedisConfig } from './install-config';

const globalForRedis = globalThis as unknown as {
  __waachatRedis?: Redis;
  __waachatRedisOpts?: string;
};

/**
 * Redis 键前缀。
 * V1.6 起前缀来自安装向导（install.json）优先、环境变量兜底，
 * 所以改成函数（而不是模块级常量），安装向导写完配置后调用
 * `resetRedisConfig()` 即可生效。
 */
export function redisPrefix(): string {
  return resolveRedisConfig().prefix || 'waachat:';
}

function redisOptions() {
  const cfg = resolveRedisConfig();
  return {
    host: cfg.host,
    port: Number(cfg.port) || 6379,
    password: cfg.password || undefined,
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times: number) {
      return Math.min(times * 500, 10_000);
    },
  };
}

export function getRedis(): Redis {
  const opts = redisOptions();
  const fingerprint = JSON.stringify(opts);
  if (!globalForRedis.__waachatRedis || globalForRedis.__waachatRedisOpts !== fingerprint) {
    if (globalForRedis.__waachatRedis) {
      const old = globalForRedis.__waachatRedis;
      globalForRedis.__waachatRedis = undefined;
      old.disconnect();
    }
    const client = new Redis(opts);
    client.on('error', (err) => {
      console.error('[waachat-redis] error:', err.message);
    });
    globalForRedis.__waachatRedis = client;
    globalForRedis.__waachatRedisOpts = fingerprint;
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

/** 安装向导改完 Redis 配置后调用：断开旧连接，下次 getRedis() 重新建立 */
export function resetRedisConfig(): void {
  const old = globalForRedis.__waachatRedis;
  globalForRedis.__waachatRedis = undefined;
  globalForRedis.__waachatRedisOpts = undefined;
  if (old) {
    try {
      old.disconnect();
    } catch {
      /* ignore */
    }
  }
}

export async function redisGet(key: string): Promise<string | null> {
  try {
    return await getRedis().get(redisPrefix() + key);
  } catch {
    return null;
  }
}

export async function redisSet(key: string, value: string, ttlSeconds?: number): Promise<void> {
  try {
    if (ttlSeconds && ttlSeconds > 0) {
      await getRedis().set(redisPrefix() + key, value, 'EX', ttlSeconds);
    } else {
      await getRedis().set(redisPrefix() + key, value);
    }
  } catch {
    // ignore transient redis failure
  }
}

export async function redisDel(key: string): Promise<void> {
  try {
    await getRedis().del(redisPrefix() + key);
  } catch {
    // ignore
  }
}
