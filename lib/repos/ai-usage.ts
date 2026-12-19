import { execute, transaction } from '../db';

/**
 * AI 模型回答的分 IP 每日用量（V1.9）。
 *
 * 口径：按「站点 + IP + 数据库当天（MySQL CURDATE，+08 时区）」计数。
 *  - 调用 AI 前先原子占位，避免并发请求同时越过上限；
 *  - AI 调用异常（网络 / 超时 / 上游报错）时释放本次占位，不扣次数；
 *  - `dailyLimit <= 0` 表示不限制（也不写用量记录）。
 */

function quotaIp(ip: string): string {
  const key = (ip || '').trim().slice(0, 64);
  return key || 'unknown';
}

export async function reserveAiIpQuota(siteId: number, ip: string, dailyLimit: number): Promise<boolean> {
  const limit = Number(dailyLimit);
  if (!Number.isFinite(limit) || limit <= 0) return true;
  const key = quotaIp(ip);

  return transaction(async (conn) => {
    // 先保证当天这一行存在（并发插入由唯一键串行化），再加行锁读当前用量
    await conn.execute(
      `INSERT INTO lc_site_ai_ip_usage (site_id, ip, stat_date, used_count)
       VALUES (?, ?, CURDATE(), 0)
       ON DUPLICATE KEY UPDATE used_count = used_count`,
      [siteId, key],
    );
    const [rows] = await conn.execute(
      `SELECT used_count FROM lc_site_ai_ip_usage
       WHERE site_id = ? AND ip = ? AND stat_date = CURDATE() FOR UPDATE`,
      [siteId, key],
    );
    const list = rows as Array<{ used_count?: number | string }>;
    const used = Number(list[0]?.used_count ?? 0);
    if (used >= limit) return false;
    await conn.execute(
      `UPDATE lc_site_ai_ip_usage SET used_count = used_count + 1
       WHERE site_id = ? AND ip = ? AND stat_date = CURDATE()`,
      [siteId, key],
    );
    return true;
  });
}

export async function releaseAiIpQuota(siteId: number, ip: string): Promise<void> {
  const key = quotaIp(ip);
  await execute(
    `UPDATE lc_site_ai_ip_usage
        SET used_count = IF(used_count > 0, used_count - 1, 0)
      WHERE site_id = ? AND ip = ? AND stat_date = CURDATE()`,
    [siteId, key],
  );
}
