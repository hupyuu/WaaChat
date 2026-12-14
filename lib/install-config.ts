import fs from 'node:fs';
import path from 'node:path';

/**
 * 安装配置中心（V1.6 首次安装向导）
 * ------------------------------------------------------------
 * 目标：让「第一次用 WaaChat」的人不用去翻 `.env.example`、不用手写 docker run，
 * 在 `/setup` 向导里点几下就能把 **数据库 / Redis / 容器名 / 端口 / 子路径** 配好。
 *
 * 存储位置：`<dataDir>/install.json`
 *  - dataDir = `WAACHAT_DATA_DIR`，默认 `process.cwd()/data`
 *  - 容器里 = `/app/data/install.json`（docker run 时把宿主 `data` 挂到 `/app/data`）
 *
 * 优先级：**install.json > 环境变量 > 默认值**。
 * 这样「先跑起来再向导配置」的流程成立：环境变量没配好也不影响向导工作，
 * 向导写完配置后进程内重建连接池即刻生效（不需要重启容器）。
 */

export interface InstallDbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  /** MySQL 时区（建议 +08:00，与业务时间语义一致） */
  timezone: string;
}

export interface InstallRedisConfig {
  host: string;
  port: number;
  password: string;
  /** 键前缀，避免与同机其它系统冲突 */
  prefix: string;
}

export interface InstallAppConfig {
  /** 对外访问地址（含子路径），例：https://support.example.com/waachat */
  appUrl: string;
  /** 子路径前缀，例：/waachat；根路径部署留空 */
  basePath: string;
  /** Docker 容器名 */
  containerName: string;
  /** 宿主机映射端口 */
  hostPort: number;
  /** 数据目录（上传文件 + install.json） */
  dataDir: string;
  /** 是否用 compose 内置的 MySQL / Redis 容器（生成产物时用） */
  useBundledDatabase: boolean;
  useBundledRedis: boolean;
}

export interface InstallSecrets {
  masterKey: string;
  sessionSecret: string;
}

export interface InstallConfig {
  version: 1;
  installedAt: string;
  db: InstallDbConfig;
  redis: InstallRedisConfig;
  app: InstallAppConfig;
  secrets: InstallSecrets;
}

export function getDataDir(): string {
  return process.env.WAACHAT_DATA_DIR || path.join(process.cwd(), 'data');
}

export function getInstallConfigPath(): string {
  return path.join(getDataDir(), 'install.json');
}

/**
 * 读取安装配置；文件不存在 / 解析失败都当作「还没装」。
 *
 * 带 mtime 缓存：`resolveSecret()` 每次签 JWT 都会调它，
 * 不缓存的话等于每个请求都读一次盘 + 解析一次 JSON。
 * 文件被改动（mtime 变了）会自动失效；`writeInstallConfig()` 也会主动刷新缓存。
 */
export function readInstallConfig(): InstallConfig | null {
  try {
    const file = getInstallConfigPath();
    if (!fs.existsSync(file)) {
      configCache = null;
      return null;
    }
    const stat = fs.statSync(file);
    if (configCache && configCache.mtimeMs === stat.mtimeMs) {
      return configCache.config;
    }
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<InstallConfig>;
    if (!parsed || parsed.version !== 1 || !parsed.db || !parsed.app) {
      configCache = null;
      return null;
    }
    configCache = { mtimeMs: stat.mtimeMs, config: parsed as InstallConfig };
    return configCache.config;
  } catch {
    configCache = null;
    return null;
  }
}

let configCache: { mtimeMs: number; config: InstallConfig } | null = null;

export function writeInstallConfig(config: InstallConfig): void {
  const dir = getDataDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = getInstallConfigPath();
  fs.writeFileSync(file, JSON.stringify(config, null, 2), 'utf8');
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* ignore */
  }
  // 主动刷新缓存：写完之后紧接着就要用新配置（重建连接池）
  configCache = { mtimeMs: fs.statSync(file).mtimeMs, config };
}

export function isInstalled(): boolean {
  return readInstallConfig() !== null;
}

/** 数据库配置：install.json 优先，其次环境变量 */
export function resolveDbConfig(): InstallDbConfig {
  const cfg = readInstallConfig();
  if (cfg?.db?.host) {
    return {
      host: cfg.db.host,
      port: Number(cfg.db.port) || 3306,
      database: cfg.db.database || 'waachat',
      user: cfg.db.user || 'waachat',
      password: cfg.db.password || '',
      timezone: cfg.db.timezone || '+08:00',
    };
  }
  return {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE || 'waachat',
    user: process.env.MYSQL_USER || 'waachat',
    password: process.env.MYSQL_PASSWORD || '',
    timezone: process.env.MYSQL_TIMEZONE || '+08:00',
  };
}

/** Redis 配置：install.json 优先，其次环境变量 */
export function resolveRedisConfig(): InstallRedisConfig {
  const cfg = readInstallConfig();
  if (cfg?.redis?.host) {
    return {
      host: cfg.redis.host,
      port: Number(cfg.redis.port) || 6379,
      password: cfg.redis.password || '',
      prefix: cfg.redis.prefix || 'waachat:',
    };
  }
  return {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number(process.env.REDIS_PORT || 6379),
    password: process.env.REDIS_PASSWORD || '',
    prefix: process.env.REDIS_PREFIX || 'waachat:',
  };
}

/** 密钥：install.json 优先，其次环境变量（都没有就是开发默认值） */
export function resolveSecret(kind: 'MASTER_KEY' | 'SESSION_SECRET'): string {
  const cfg = readInstallConfig();
  if (cfg?.secrets) {
    const v = kind === 'MASTER_KEY' ? cfg.secrets.masterKey : cfg.secrets.sessionSecret;
    if (v) return v;
  }
  if (kind === 'MASTER_KEY') {
    return process.env.MASTER_KEY || process.env.SESSION_SECRET || 'waachat-dev-insecure-key';
  }
  return process.env.SESSION_SECRET || process.env.MASTER_KEY || 'waachat-session-secret';
}

export function normalizeBasePath(raw: string): string {
  let p = (raw || '').trim();
  if (!p || p === '/') return '';
  if (!p.startsWith('/')) p = `/${p}`;
  p = p.replace(/\/+$/, '');
  return /^\/[a-zA-Z0-9_-]+$/.test(p) ? p : '';
}
