import fs from 'node:fs';
import path from 'node:path';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { runMigrations } from './migrations';

export type DbParam = string | number | boolean | null | Date | Buffer;

const globalForDb = globalThis as unknown as {
  __waachatPool?: Pool;
  __waachatSchemaReady?: Promise<void>;
};

export function getPool(): Pool {
  if (!globalForDb.__waachatPool) {
    globalForDb.__waachatPool = mysql.createPool({
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: Number(process.env.MYSQL_PORT || 3306),
      database: process.env.MYSQL_DATABASE || 'waachat',
      user: process.env.MYSQL_USER || 'waachat',
      password: process.env.MYSQL_PASSWORD || '',
      waitForConnections: true,
      connectionLimit: 15,
      queueLimit: 0,
      charset: 'utf8mb4',
      dateStrings: true,
    });
  }
  return globalForDb.__waachatPool;
}

export async function ensureSchema(): Promise<void> {
  if (!globalForDb.__waachatSchemaReady) {
    globalForDb.__waachatSchemaReady = (async () => {
      const pool = getPool();
      const schemaPath = path.join(process.cwd(), 'db', 'schema.sql');
      if (fs.existsSync(schemaPath)) {
        const sql = fs.readFileSync(schemaPath, 'utf8');
        const statements = sql
          .split(/;\s*\n/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && !s.startsWith('--'));
        for (const stmt of statements) {
          await pool.query(stmt);
        }
      }
      // 建表之后跑增量迁移（补列 / 补索引），见 lib/migrations.ts
      await runMigrations(pool);
    })().catch((err) => {
      globalForDb.__waachatSchemaReady = undefined;
      throw err;
    });
  }
  return globalForDb.__waachatSchemaReady;
}

export async function query<T = RowDataPacket>(sql: string, params: DbParam[] = []): Promise<T[]> {
  await ensureSchema();
  const [rows] = await getPool().execute<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function queryOne<T = RowDataPacket>(sql: string, params: DbParam[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: DbParam[] = []): Promise<{ affectedRows: number; insertId: number }> {
  await ensureSchema();
  const [res] = await getPool().execute<ResultSetHeader>(sql, params);
  return { affectedRows: res.affectedRows, insertId: res.insertId };
}

export async function transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  await ensureSchema();
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
