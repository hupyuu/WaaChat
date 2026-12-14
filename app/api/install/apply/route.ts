import { setAgentSessionCookie } from '@/lib/auth';
import { randomHex } from '@/lib/crypto';
import { ensureSchema, resetDbPool } from '@/lib/db';
import { fail, handleApiError, ok } from '@/lib/http';
import { assertInstallable } from '@/lib/install-guard';
import {
  normalizeBasePath,
  writeInstallConfig,
  type InstallConfig,
} from '@/lib/install-config';
import { buildArtifacts } from '@/lib/install-artifacts';
import { createAgent } from '@/lib/repos/agents';
import { resetRedisConfig } from '@/lib/redis';

/**
 * 安装向导 · 最后一步：落盘 + 建表 + 建管理员。
 *
 * 执行顺序很关键：
 *   1. 写 install.json（连接参数 / 密钥）
 *   2. 断开旧连接池 → 下一个 query() 用新参数重连
 *   3. ensureSchema() 建表（19 张 lc_ 表 + 迁移）
 *   4. 建首个超级管理员
 *   5. 返回部署产物（docker-compose.yml / .env / nginx 示例）
 */
export async function POST(req: Request) {
  try {
    await assertInstallable();
    const body = (await req.json()) as {
      db?: {
        host?: string;
        port?: number;
        database?: string;
        user?: string;
        password?: string;
        timezone?: string;
      };
      redis?: { host?: string; port?: number; password?: string; prefix?: string };
      app?: {
        appUrl?: string;
        basePath?: string;
        containerName?: string;
        hostPort?: number;
        useBundledDatabase?: boolean;
        useBundledRedis?: boolean;
      };
      secrets?: { masterKey?: string; sessionSecret?: string };
      admin?: { username?: string; password?: string; displayName?: string };
    };

    const db = body.db || {};
    const redis = body.redis || {};
    const app = body.app || {};
    const admin = body.admin || {};

    const dbHost = (db.host || '').trim();
    const dbName = (db.database || '').trim();
    const dbUser = (db.user || '').trim();
    if (!dbHost) return fail('请填写数据库地址', 400);
    if (!dbName) return fail('请填写数据库名', 400);
    if (!dbUser) return fail('请填写数据库用户', 400);

    const redisHost = (redis.host || '').trim();
    if (!redisHost) return fail('请填写 Redis 地址', 400);

    const username = (admin.username || '').trim();
    const password = admin.password || '';
    if (!username) return fail('请填写管理员用户名', 400);
    if (password.length < 6) return fail('管理员密码至少 6 位', 400);

    const containerName = (app.containerName || 'app-waachat').trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(containerName)) {
      return fail('容器名只能包含字母、数字、点、下划线和短横线', 400);
    }
    const hostPort = Math.max(1, Math.min(65535, Number(app.hostPort) || 3003));
    const basePath = normalizeBasePath(app.basePath || '');

    const config: InstallConfig = {
      version: 1,
      installedAt: new Date().toISOString(),
      db: {
        host: dbHost,
        port: Number(db.port) || 3306,
        database: dbName,
        user: dbUser,
        password: db.password || '',
        timezone: (db.timezone || '+08:00').trim(),
      },
      redis: {
        host: redisHost,
        port: Number(redis.port) || 6379,
        password: redis.password || '',
        prefix: (redis.prefix || 'waachat:').trim(),
      },
      app: {
        appUrl: (app.appUrl || '').trim(),
        basePath,
        containerName,
        hostPort,
        dataDir: process.env.WAACHAT_DATA_DIR || `${process.cwd()}/data`,
        useBundledDatabase: app.useBundledDatabase !== false,
        useBundledRedis: app.useBundledRedis !== false,
      },
      secrets: {
        masterKey: (body.secrets?.masterKey || '').trim() || randomHex(32),
        sessionSecret: (body.secrets?.sessionSecret || '').trim() || randomHex(32),
      },
    };

    // ① 落盘
    writeInstallConfig(config);
    // ② 断开旧连接池（下一个 query 会用新参数重建）
    await resetDbPool();
    resetRedisConfig();
    // ③ 建表 + 增量迁移
    await ensureSchema();
    // ④ 建管理员
    const agent = await createAgent({
      username,
      password,
      displayName: (admin.displayName || '超级管理员').trim(),
      role: 'owner',
    });
    await setAgentSessionCookie(agent.id, agent.role);

    const artifacts = buildArtifacts(config);
    return ok({ ok: true, agent: { id: agent.id, displayName: agent.displayName }, artifacts, config }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
