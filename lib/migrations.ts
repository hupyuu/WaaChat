import type { Pool, RowDataPacket } from 'mysql2/promise';

/**
 * 增量迁移（V1.5 起）
 * ------------------------------------------------------------
 * `db/schema.sql` 只包含 `CREATE TABLE IF NOT EXISTS`，对**已存在的库**没有任何
 * 改表能力；而 MySQL 8 又不支持 `ADD COLUMN IF NOT EXISTS`。
 * 所以凡是「给老表补列 / 补索引」的改动，都写在这里，由 `ensureSchema()` 在建表之后
 * 幂等执行一次（每个进程启动时跑一次，之后走 globalThis 缓存）。
 *
 * 约定：
 *  - 新表：直接写进 `db/schema.sql`（本身就是幂等的），不需要写在这里；
 *  - 补列 / 补索引：写在这里，并用 information_schema 做存在性判定（老库可能已经手工加过）；
 *  - `name` 是迁移的唯一标识，执行过就记进 `lc_schema_migrations`，不会重复跑；
 *  - ⚠️ `db/schema.sql` 里**不要写 `--` 注释行**：ensureSchema 会把「以 -- 开头的整段」
 *    当成注释丢掉，注释后面跟着的 CREATE TABLE 会一起消失。
 */

export interface ColumnMigration {
  name: string;
  table: string;
  column: string;
  /** `ALTER TABLE <table> ` 之后的部分，例如 `ADD COLUMN ...` */
  ddl: string;
}

export interface IndexMigration {
  name: string;
  table: string;
  index: string;
  /** `ALTER TABLE <table> ` 之后的部分，例如 `ADD KEY ...` */
  ddl: string;
}

/**
 * 直接执行的 DDL 迁移（ENUM 扩容这类没法用「加列 / 加索引」表达的改动）。
 * 只执行一次并记入 lc_schema_migrations；语句本身也要幂等（重复执行不报错）。
 */
export interface SqlMigration {
  name: string;
  table: string;
  sql: string;
}

export const COLUMN_MIGRATIONS: ColumnMigration[] = [
  {
    name: '20261211_conv_invited_by_agent',
    table: 'lc_conversations',
    column: 'invited_by_agent_id',
    ddl: 'ADD COLUMN `invited_by_agent_id` BIGINT UNSIGNED NULL AFTER `assigned_agent_id`',
  },
  {
    name: '20261212_conv_reassign_count',
    table: 'lc_conversations',
    column: 'reassign_count',
    ddl: 'ADD COLUMN `reassign_count` INT UNSIGNED NOT NULL DEFAULT 0',
  },
  {
    name: '20261212_site_auto_transfer_sec',
    table: 'lc_sites',
    column: 'auto_transfer_sec',
    ddl: 'ADD COLUMN `auto_transfer_sec` INT UNSIGNED NOT NULL DEFAULT 120',
  },
  {
    name: '20261212_conv_queued_at',
    table: 'lc_conversations',
    column: 'queued_at',
    ddl: 'ADD COLUMN `queued_at` DATETIME NULL',
  },
  {
    name: '20261214_msg_edited_at',
    table: 'lc_messages',
    column: 'edited_at',
    ddl: 'ADD COLUMN `edited_at` DATETIME NULL AFTER `external_msg_id`',
  },
  {
    name: '20261214_msg_recalled_at',
    table: 'lc_messages',
    column: 'recalled_at',
    ddl: 'ADD COLUMN `recalled_at` DATETIME NULL AFTER `edited_at`',
  },
  {
    name: '20261215_visitor_note',
    table: 'lc_visitors',
    column: 'note',
    ddl: "ADD COLUMN `note` VARCHAR(1000) NOT NULL DEFAULT '' AFTER `meta_json`",
  },
  {
    name: '20261214_agent_avatar_url',
    table: 'lc_agents',
    column: 'avatar_url',
    ddl: "ADD COLUMN `avatar_url` VARCHAR(512) NOT NULL DEFAULT '' AFTER `is_active`",
  },
  {
    name: '20261214_agent_show_avatar',
    table: 'lc_agents',
    column: 'show_avatar',
    ddl: 'ADD COLUMN `show_avatar` TINYINT(1) NOT NULL DEFAULT 1 AFTER `avatar_url`',
  },
  {
    name: '20261218_conv_human_handoff_at',
    table: 'lc_conversations',
    column: 'human_handoff_at',
    ddl: 'ADD COLUMN `human_handoff_at` DATETIME NULL',
  },
  {
    name: '20261219_ai_daily_limit_per_ip',
    table: 'lc_site_ai_configs',
    column: 'daily_limit_per_ip',
    ddl: 'ADD COLUMN `daily_limit_per_ip` INT UNSIGNED NOT NULL DEFAULT 50 AFTER `timeout_sec`',
  },
  {
    name: '20261219_product_image_ratio',
    table: 'lc_products',
    column: 'image_ratio',
    ddl: "ADD COLUMN `image_ratio` VARCHAR(16) NOT NULL DEFAULT '' AFTER `image_url`",
  },
];

export const INDEX_MIGRATIONS: IndexMigration[] = [
  {
    name: '20261211_conv_created_at',
    table: 'lc_conversations',
    index: 'idx_conv_created',
    ddl: 'ADD KEY `idx_conv_created` (`created_at`)',
  },
  {
    name: '20261212_conv_routing',
    table: 'lc_conversations',
    index: 'idx_conv_routing',
    ddl: 'ADD KEY `idx_conv_routing` (`status`, `assigned_agent_id`, `assigned_at`)',
  },
  {
    name: '20261213_conv_site_created',
    table: 'lc_conversations',
    index: 'idx_conv_site_created',
    ddl: 'ADD KEY `idx_conv_site_created` (`site_id`, `created_at`)',
  },
  {
    name: '20261213_msg_created',
    table: 'lc_messages',
    index: 'idx_msg_created',
    ddl: 'ADD KEY `idx_msg_created` (`created_at`)',
  },
];

export const SQL_MIGRATIONS: SqlMigration[] = [
  {
    name: '20261218_conv_status_bot',
    table: 'lc_conversations',
    sql: "ALTER TABLE `lc_conversations` MODIFY COLUMN `status` ENUM('queued','active','resolved','offline','bot') NOT NULL DEFAULT 'queued'",
  },
  {
    name: '20261218_msg_sender_bot',
    table: 'lc_messages',
    sql: "ALTER TABLE `lc_messages` MODIFY COLUMN `sender_type` ENUM('visitor','agent','system','bot') NOT NULL",
  },
];

async function tableExists(pool: Pool, table: string): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS c FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [table],
  );
  return Number(rows[0]?.c ?? 0) > 0;
}

async function columnExists(pool: Pool, table: string, column: string): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return Number(rows[0]?.c ?? 0) > 0;
}

async function indexExists(pool: Pool, table: string, index: string): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index],
  );
  return Number(rows[0]?.c ?? 0) > 0;
}

export async function runMigrations(pool: Pool): Promise<void> {
  await pool.query(
    `CREATE TABLE IF NOT EXISTS lc_schema_migrations (
       name VARCHAR(128) NOT NULL PRIMARY KEY,
       applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  );

  const [appliedRows] = await pool.query<RowDataPacket[]>('SELECT name FROM lc_schema_migrations');
  const applied = new Set(appliedRows.map((r) => String(r.name)));

  for (const m of COLUMN_MIGRATIONS) {
    if (applied.has(m.name)) continue;
    if (!(await tableExists(pool, m.table))) {
      console.warn(`[waachat] migration skipped (table ${m.table} missing): ${m.name}`);
      continue;
    }
    if (!(await columnExists(pool, m.table, m.column))) {
      await pool.query(`ALTER TABLE \`${m.table}\` ${m.ddl}`);
      console.log(`[waachat] migration applied: ${m.name}`);
    }
    await pool.query('INSERT IGNORE INTO lc_schema_migrations (name) VALUES (?)', [m.name]);
  }

  for (const m of INDEX_MIGRATIONS) {
    if (applied.has(m.name)) continue;
    if (!(await tableExists(pool, m.table))) {
      console.warn(`[waachat] migration skipped (table ${m.table} missing): ${m.name}`);
      continue;
    }
    if (!(await indexExists(pool, m.table, m.index))) {
      await pool.query(`ALTER TABLE \`${m.table}\` ${m.ddl}`);
      console.log(`[waachat] migration applied: ${m.name}`);
    }
    await pool.query('INSERT IGNORE INTO lc_schema_migrations (name) VALUES (?)', [m.name]);
  }

  for (const m of SQL_MIGRATIONS) {
    if (applied.has(m.name)) continue;
    if (!(await tableExists(pool, m.table))) {
      console.warn(`[waachat] migration skipped (table ${m.table} missing): ${m.name}`);
      continue;
    }
    // 语句本身必须幂等：重复跑一次不报错（MODIFY COLUMN 重构 ENUM 可以重复执行）
    await pool.query(m.sql);
    console.log(`[waachat] migration applied: ${m.name}`);
    await pool.query('INSERT IGNORE INTO lc_schema_migrations (name) VALUES (?)', [m.name]);
  }
}
