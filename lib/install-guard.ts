import { countAgents } from './repos/agents';

/**
 * 安装接口的守卫。
 *
 * 安装相关接口（写 install.json、重建连接池）**只能在系统还没初始化时**调用，
 * 否则任何人都能改生产配置。
 *
 * ⚠️ 数据库连不上时 `countAgents()` 会抛错 —— 这恰恰说明「还没装好」，
 * 所以这里吞掉异常当作「未初始化」，让向导能继续往下走。
 */
export async function isSystemInitialized(): Promise<boolean> {
  try {
    return (await countAgents()) > 0;
  } catch {
    return false;
  }
}

export async function assertInstallable(): Promise<void> {
  if (await isSystemInitialized()) {
    throw new Error('系统已完成初始化，安装向导已关闭');
  }
}
