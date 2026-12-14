import type { InstallConfig } from './install-config';

/**
 * 安装产物生成（V1.6 首次安装向导）
 * ------------------------------------------------------------
 * 向导走完之后，用户手里应该有「可以直接复制就能跑」的文件，而不是一句
 * 「你自己写个 docker-compose 吧」。这里统一生成：
 *   1. `.env`                 —— 应用的环境变量（数据库 / Redis / 密钥 / 子路径）
 *   2. `docker-compose.yml`  —— 一条 `docker compose up -d` 起全套（MySQL + Redis + WaaChat）
 *   3. `nginx.conf.example`  —— 反向代理到子路径的示例（含 SSE 必需项）
 *
 * ⚠️ 生成的 compose **自带 MySQL / Redis 服务**，是给「独立部署」的默认答案；
 * 如果用户想复用已有的 MySQL / Redis，把对应 service 删掉即可（向导里也能勾选）。
 */

export interface InstallArtifacts {
  envFile: string;
  dockerCompose: string;
  nginxExample: string;
  readme: string;
}

function yamlQuote(value: string): string {
  return `"${(value || '').replace(/"/g, '\\"')}"`;
}

export function generateEnvFile(cfg: InstallConfig): string {
  const basePath = cfg.app.basePath || '';
  return `# WaaChat 环境变量（由安装向导生成）
# 生成时间：${new Date().toISOString()}

# 对外访问地址（浏览器能打开的地址；子路径部署时必须带 basePath）
APP_URL=${cfg.app.appUrl || `http://localhost:${cfg.app.hostPort}`}
# 子路径部署前缀（构建期生效）。留空 = 根路径部署
NEXT_PUBLIC_BASE_PATH=${basePath}
PORT=3003
NODE_ENV=production
TZ=Asia/Shanghai

# MySQL 8+
MYSQL_HOST=${cfg.db.host}
MYSQL_PORT=${cfg.db.port}
MYSQL_DATABASE=${cfg.db.database}
MYSQL_USER=${cfg.db.user}
MYSQL_PASSWORD=${cfg.db.password}
MYSQL_TIMEZONE=${cfg.db.timezone || '+08:00'}

# Redis 7+
REDIS_HOST=${cfg.redis.host}
REDIS_PORT=${cfg.redis.port}
REDIS_PASSWORD=${cfg.redis.password}
REDIS_PREFIX=${cfg.redis.prefix}

# 安全（openssl rand -hex 32 生成）
MASTER_KEY=${cfg.secrets.masterKey}
SESSION_SECRET=${cfg.secrets.sessionSecret}

# 本地上传目录（容器内路径，compose 里已把 ./data 挂到 /app/data）
WAACHAT_DATA_DIR=/app/data
STORAGE_ROOT=/app/data/uploads
STORAGE_MAX_SIZE_MB=20

# SMTP 邮件（可选；留空 = 不启用发信）
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
SMTP_TLS_REJECT_UNAUTHORIZED=true
`;
}

export function generateDockerCompose(cfg: InstallConfig): string {
  const container = cfg.app.containerName || 'app-waachat';
  const hostPort = cfg.app.hostPort || 3003;
  const mysqlService = cfg.app.useBundledDatabase
    ? `
  mysql:
    image: mysql:8.0
    container_name: ${container}-mysql
    restart: always
    environment:
      MYSQL_ROOT_PASSWORD: ${yamlQuote(cfg.db.password)}
      MYSQL_DATABASE: ${yamlQuote(cfg.db.database)}
      MYSQL_USER: ${yamlQuote(cfg.db.user)}
      MYSQL_PASSWORD: ${yamlQuote(cfg.db.password)}
      TZ: Asia/Shanghai
    command:
      - --default-time-zone=${cfg.db.timezone || '+08:00'}
      - --character-set-server=utf8mb4
      - --collation-server=utf8mb4_unicode_ci
    volumes:
      - mysql-data:/var/lib/mysql
    ports:
      - "${cfg.db.port}:3306"
    networks:
      - waachat-network
`
    : '';

  const redisService = cfg.app.useBundledRedis
    ? `
  redis:
    image: redis:7-alpine
    container_name: ${container}-redis
    restart: always
    command: >
      redis-server
      ${cfg.redis.password ? `--requirepass ${cfg.redis.password}` : ''}
    volumes:
      - redis-data:/data
    ports:
      - "${cfg.redis.port}:6379"
    networks:
      - waachat-network
`
    : '';

  const volumes = [
    cfg.app.useBundledDatabase ? '  mysql-data:' : null,
    cfg.app.useBundledRedis ? '  redis-data:' : null,
  ]
    .filter(Boolean)
    .join('\n');

  return `# WaaChat 一键部署（由安装向导生成）
# 用法：
#   1) 把本文件与 .env 放在项目根目录
#   2) docker compose up -d --build
#   3) 浏览器打开 ${cfg.app.appUrl || `http://服务器IP:${hostPort}`}/setup 完成安装向导

services:
  waachat:
    build: .
    image: app-waachat:latest
    container_name: ${container}
    restart: always
    depends_on:
${cfg.app.useBundledDatabase ? '      - mysql\n' : ''}${cfg.app.useBundledRedis ? '      - redis\n' : ''}    env_file:
      - .env
    environment:
      TZ: Asia/Shanghai
    ports:
      - "${hostPort}:3003"
    volumes:
      - ./data:/app/data
    networks:
      - waachat-network
${mysqlService}${redisService}
networks:
  waachat-network:
    name: waachat-network
    driver: bridge
${volumes ? `\nvolumes:\n${volumes}\n` : ''}`;
}

export function generateNginxExample(cfg: InstallConfig): string {
  const basePath = cfg.app.basePath || '';
  if (!basePath) {
    return `# WaaChat 根路径部署的反向代理示例
# 把 server_name / 证书路径换成你自己的

server {
    listen 80;
    server_name support.example.com;

    location / {
        proxy_pass http://127.0.0.1:${cfg.app.hostPort || 3003};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;          # SSE 必需
        proxy_read_timeout 3600s;
        client_max_body_size 25m;
    }
}
`;
  }
  return `# WaaChat 子路径部署的反向代理示例（basePath = ${basePath}）
# ⚠️ 路径**原样透传**，不要在 proxy_pass 末尾加 '/'（WaaChat 自己挂了 basePath）
# ⚠️ 这里**故意不下发** X-Frame-Options（否则跨站 iframe 嵌聊天窗会被浏览器拦）

server {
    listen 80;
    server_name support.example.com;

    location ^~ ${basePath}/ {
        proxy_pass http://127.0.0.1:${cfg.app.hostPort || 3003};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;          # SSE 必需
        proxy_read_timeout 3600s;
        client_max_body_size 25m;
    }
}
`;
}

export function generateInstallReadme(cfg: InstallConfig): string {
  const basePath = cfg.app.basePath || '';
  const url = cfg.app.appUrl || `http://服务器IP:${cfg.app.hostPort || 3003}`;
  return `# WaaChat 部署说明（由安装向导生成）

## 1. 放文件

把下面 4 个文件放在同一个目录（就是 WaaChat 项目根目录）：

| 文件 | 说明 |
|---|---|
| \`.env\` | 环境变量（数据库 / Redis / 密钥） |
| \`docker-compose.yml\` | 编排文件：MySQL + Redis + WaaChat |
| \`nginx.conf.example\` | 反向代理示例（复制到你的 nginx 配置里） |
| \`data/\` | 数据目录（上传文件 + install.json），需要可写 |

## 2. 起服务

\`\`\`bash
docker compose up -d --build
\`\`\`

- 容器名：\`${cfg.app.containerName || 'app-waachat'}\`
- 端口：\`${cfg.app.hostPort || 3003}\`（容器内 3003）
- 数据库：\`${cfg.db.host}:${cfg.db.port}\` / 库名 \`${cfg.db.database}\`
- Redis：\`${cfg.redis.host}:${cfg.redis.port}\` / 前缀 \`${cfg.redis.prefix}\`

## 3. 反向代理

参考 \`nginx.conf.example\`。
${basePath ? `本站部署在子路径 \`${basePath}\`，业务站引入聊天窗时用：\n\n\`\`\`html\n<script src="${url}${basePath}/widget.js" data-site="你的siteKey" defer></script>\n\`\`\`` : '根路径部署，引入聊天窗：\n\n```html\n<script src="' + url + '/widget.js" data-site="你的siteKey" defer></script>\n```'}

## 4. 完成安装

浏览器打开：${url}${basePath}/setup

向导会做这几件事：
1. 检测并**创建数据库**（${cfg.db.database}）与表结构；
2. 写入 \`data/install.json\`（连接参数 + 密钥，权限 600）；
3. 创建首个超级管理员账号。

## 5. 接入自己的网站

1. 后台「接入站点」→ 新建站点，拿到 **siteKey** 与 **siteSecret**（只显示一次）；
2. 业务站加一行 \`<script src="…/widget.js" data-site="你的siteKey">\`；
3. 需要带登录态就再签一个 HS256 JWT 放进 \`data-token\`。
`;
}

export function buildArtifacts(cfg: InstallConfig): InstallArtifacts {
  return {
    envFile: generateEnvFile(cfg),
    dockerCompose: generateDockerCompose(cfg),
    nginxExample: generateNginxExample(cfg),
    readme: generateInstallReadme(cfg),
  };
}
