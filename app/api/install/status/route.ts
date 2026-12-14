import fs from 'node:fs';
import os from 'node:os';
import { fail, handleApiError, ok } from '@/lib/http';
import { isSystemInitialized } from '@/lib/install-guard';
import {
  getDataDir,
  getInstallConfigPath,
  isInstalled,
  readInstallConfig,
  resolveDbConfig,
  resolveRedisConfig,
} from '@/lib/install-config';

/**
 * 安装向导 · 第 1 步：环境自检。
 *
 * 只读，不改任何东西；任何人都可以调（信息里不含口令）。
 */
export async function GET() {
  try {
    const dataDir = getDataDir();
    let writable = false;
    try {
      fs.accessSync(dataDir, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
    const cfg = readInstallConfig();
    const initialized = await isSystemInitialized();
    return ok({
      /** 已经写过 install.json */
      installed: isInstalled(),
      /** 已经创建过管理员（= 系统在跑，向导关闭） */
      initialized,
      node: process.version,
      platform: `${os.platform()} ${os.arch()}`,
      inDocker: fs.existsSync('/.dockerenv'),
      cwd: process.cwd(),
      dataDir,
      installConfigPath: getInstallConfigPath(),
      dataDirWritable: writable,
      hostPort: Number(process.env.PORT || 3003),
      basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
      appUrl: process.env.APP_URL || '',
      /** 当前生效的连接参数（口令脱敏） */
      current: {
        db: { ...resolveDbConfig(), password: mask(resolveDbConfig().password) },
        redis: { ...resolveRedisConfig(), password: mask(resolveRedisConfig().password) },
        app: cfg?.app ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

function mask(v: string): string {
  if (!v) return '';
  if (v.length <= 4) return '••••';
  return `${v.slice(0, 2)}${'•'.repeat(Math.min(8, v.length - 4))}${v.slice(-2)}`;
}

export async function POST() {
  return fail('该接口只支持 GET', 405);
}
