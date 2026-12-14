import type { Dictionary } from '../types';

/**
 * setup 词典：key = 中文原文，value = 英文译文。
 * ⚠️ 只放**页面/接口真正用到的**词条，避免重复维护。
 *
 * 说明：
 * - 步骤名（STEPS）本身是中文原文，页面里用 `t(step)` 翻译，这里收同名的键。
 * - 少数英文译文**前后带空格**（如 '（容器内）' → ' (in container)'）：
 *   中文原文里这些标点紧贴前一个字，英文需要空格分隔，所以把空格写进译文里。
 * - '与' / '。' 这类**句子碎片**是为了保住 <code> 等标签的排版才拆出来的。
 * - 写进数据库 / 发给服务端的值（siteKey、状态枚举、文件名、URL 示例等）不进词典。
 */
export const setupEn: Dictionary = {
  // —— 步骤名 ——
  '环境检查': 'Environment check',
  '数据库': 'Database',
  '缓存 Redis': 'Cache Redis',
  '部署参数': 'Deployment settings',
  '管理员账号': 'Administrator account',
  '完成': 'Done',

  // —— 顶部 / 已安装提示 ——
  '安装 WaaChat': 'Install WaaChat',
  '开源多租户实时客服中心 · 一次性向导，5 步搞定':
    'Open-source multi-tenant live customer service · a one-time wizard that takes 5 steps',
  '系统已完成安装': 'The system has already been installed',
  '安装向导只在第一次部署时开放。': 'The setup wizard is only available for the first deployment.',
  '去登录': 'Go to login',

  // —— 错误 / 提示（本地兜底文案）——
  '读取环境信息失败': 'Failed to read the environment information',
  '连接失败': 'Connection failed',
  '连接正常': 'Connection OK',
  '安装失败': 'Installation failed',

  // —— Step 0：环境检查 ——
  'Node 版本': 'Node version',
  '运行平台': 'Platform',
  '（容器内）': ' (in container)',
  '工作目录': 'Working directory',
  '数据目录': 'Data directory',
  '（可写 ✓）': ' (writable ✓)',
  '（不可写 ✗）': ' (not writable ✗)',
  '安装配置文件': 'Install config file',
  '当前服务端口': 'Current service port',
  '当前子路径': 'Current base path',
  '（根路径）': ' (root path)',
  '已安装': 'Installed',
  '读取中…': 'Loading…',
  '接下来会发生什么？': 'What happens next?',
  '· 向导会创建数据库': '· The wizard creates the database',
  '与全部表结构；': 'and all of its tables;',
  '· 连接参数与密钥写入': '· Connection settings and secrets are written to',
  '（权限 600）；': ' (permissions 600);',
  '· 生成可直接使用的': '· Generates a ready-to-use',
  '与': 'and',
  '。': '.',
  '开始配置数据库': 'Start configuring the database',

  // —— Step 1：数据库 ——
  '数据库（MySQL 8+）': 'Database (MySQL 8+)',
  '地址': 'Host',
  '端口': 'Port',
  '数据库名': 'Database name',
  '不存在会自动创建（utf8mb4）': 'Created automatically when it does not exist (utf8mb4)',
  '用户名': 'Username',
  '密码': 'Password',
  '时区': 'Time zone',
  '建议 +08:00，与业务时间口径一致': 'Recommended: +08:00, consistent with the business time clock',
  '127.0.0.1 或 mysql': '127.0.0.1 or mysql',
  '测试中…': 'Testing…',
  '测试连接并创建数据库': 'Test the connection and create the database',

  // —— Step 2：Redis ——
  '缓存 / 实时通道（Redis 7+）': 'Cache / realtime channel (Redis 7+)',
  '127.0.0.1 或 redis': '127.0.0.1 or redis',
  '没有密码就留空': 'Leave it empty when there is no password',
  '键前缀': 'Key prefix',
  '与同机其它系统隔离': 'Isolated from the other systems running on the same host',

  // —— Step 3：部署参数 ——
  'Docker 容器名': 'Docker container name',
  '宿主机端口': 'Host port',
  '子路径前缀': 'Base path prefix',
  '根路径部署留空；挂到 https://你的域名/waachat 就填 /waachat':
    'Leave it empty for a root deployment; for https://your-domain/waachat enter /waachat',
  '对外访问地址': 'Public URL',
  '浏览器能打开的地址（含子路径）': 'The URL you can open in a browser (including the base path)',
  '生成的 compose 内置 MySQL 容器（取消勾选 = 复用已有数据库）':
    'The generated compose includes a MySQL container (uncheck it to reuse an existing database)',
  '生成的 compose 内置 Redis 容器（取消勾选 = 复用已有 Redis）':
    'The generated compose includes a Redis container (uncheck it to reuse an existing Redis)',
  '⚠️': '⚠️',
  '子路径与端口在镜像构建期生效': 'The base path and the port take effect at image build time',
  '：这里填的值会写进配置与 compose，但如果你已经跑着旧镜像，需要':
    ': the values entered here are written into the config and the compose file, but if you are already running an old image, you need to ',
  '重新构建后才会真正生效。': 'before it actually takes effect.',
  '下一步：创建管理员': 'Next: create the administrator',

  // —— Step 4：管理员账号 ——
  '超级管理员账号': 'Super administrator account',
  '独立于任何业务站；创建后安装向导自动关闭。':
    'Independent of any business site; the setup wizard closes automatically once it is created.',
  '显示昵称': 'Display name',
  '至少 6 位': 'At least 6 characters',
  '高级：自定义密钥（留空则自动生成）': 'Advanced: custom secrets (generated automatically when left empty)',
  '用于加密通道密钥等敏感配置': 'Used to encrypt sensitive settings such as channel secrets',
  '用于签发客服登录会话': 'Used to sign agent login sessions',
  '安装中…': 'Installing…',
  '完成安装': 'Finish the installation',

  // —— Step 5：完成 ——
  '安装完成': 'Installation complete',
  '数据库已创建、管理员已创建。下面是可以直接用的部署文件。':
    'The database and the administrator have been created. Below are the deployment files you can use right away.',
  'MySQL + Redis + WaaChat 一键编排': 'One-click orchestration of MySQL + Redis + WaaChat',
  '环境变量（数据库 / Redis / 密钥）': 'Environment variables (database / Redis / secrets)',
  '反向代理示例（含 SSE 必需项）': 'Reverse proxy example (including the required SSE settings)',
  '部署说明': 'Deployment notes',
  '进入管理后台': 'Go to the admin console',
  '下一步：到「接入站点」新建站点，拿 siteKey / siteSecret':
    'Next: create a site under "Sites" to get its siteKey / siteSecret',

  // —— 部署文件卡片 ——
};
