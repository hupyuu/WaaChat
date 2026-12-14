import mysql, { type RowDataPacket } from 'mysql2/promise';
import Redis from 'ioredis';
import { fail, handleApiError, ok } from '@/lib/http';
import { assertInstallable } from '@/lib/install-guard';

/**
 * 安装向导 · 第 2/3 步：连通性测试。
 *
 * - `type: 'db'`    → 连 MySQL，可选**自动创建数据库**（库不存在就建）
 * - `type: 'redis'` → 连 Redis（测试 PING）
 *
 * 测试用独立的连接，不动全局连接池。
 */
export async function POST(req: Request) {
  try {
    await assertInstallable();
    const body = (await req.json()) as {
      type?: 'db' | 'redis';
      host?: string;
      port?: number;
      database?: string;
      user?: string;
      password?: string;
      timezone?: string;
      prefix?: string;
      createDatabase?: boolean;
    };

    if (body.type === 'redis') {
      const host = (body.host || '').trim();
      if (!host) return fail('请填写 Redis 地址', 400);
      const port = Number(body.port) || 6379;
      const client = new Redis({
        host,
        port,
        password: body.password || undefined,
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        connectTimeout: 5000,
        retryStrategy: () => null,
      });
      try {
        const pong = await client.ping();
        const info = await client.info('server').catch(() => '');
        const version = /redis_version:([^\r\n]+)/.exec(info)?.[1]?.trim() || '';
        return ok({ ok: true, message: 'Redis 连接正常', version, pong });
      } finally {
        client.disconnect();
      }
    }

    // 默认测 MySQL
    const host = (body.host || '').trim();
    if (!host) return fail('请填写数据库地址', 400);
    const port = Number(body.port) || 3306;
    const database = (body.database || '').trim();
    const user = (body.user || '').trim();
    const password = body.password || '';

    // ① 先不指定库名连一次，验证账号密码 + 拿版本
    const root = await mysql.createConnection({ host, port, user, password, connectTimeout: 8000 });
    let version = '';
    let timeZone = '';
    try {
      const [rows] = await root.query<Array<RowDataPacket & { VERSION: string; time_zone: string }>>(
        'SELECT VERSION() AS VERSION, @@global.time_zone AS time_zone',
      );
      version = String(rows[0]?.VERSION ?? '');
      timeZone = String(rows[0]?.time_zone ?? '');
    } finally {
      await root.end();
    }

    // ② 需要的话建库
    let created = false;
    if (body.createDatabase && database) {
      const admin = await mysql.createConnection({ host, port, user, password, connectTimeout: 8000 });
      try {
        await admin.query(
          `CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
        );
        created = true;
      } finally {
        await admin.end();
      }
    }

    // ③ 再用目标库连一次，确认库能用
    if (database) {
      const target = await mysql.createConnection({
        host,
        port,
        user,
        password,
        database,
        connectTimeout: 8000,
      });
      await target.end();
    }

    return ok({
      ok: true,
      message: created ? '连接正常，数据库已创建' : '连接正常',
      version,
      timeZone,
      created,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '连接失败';
    return handleApiError(new Error(`连接失败：${message}`));
  }
}
