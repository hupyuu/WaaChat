# CLAUDE.md — WaaChat（在线客服中心）

> 本文件是**给 AI 助手的工作备忘录**：只记录「踩过坑才知道」的约定和当前真实状态。
> 改代码前先读一遍；本文件没写的，说明还不重要。
>
> 最后更新：2026-12-19 · 对应版本：**V1.0 + V1.5 批次 1–7 + V1.6 + V1.7 + V1.8 + V1.9 + V1.10 + V1.11 全部已交付并部署**
> （V1.6 = 安装向导 / LOGO / 客服头像 / Context 图片 / 中英双语 / 子路径迁移到 /waachat；
>  V1.7 = 客服头像预设（默认 = 本站 LOGO + 备用 + 自定义上传）/ nginx 前缀根重定向修复；
>  V1.8 = 预设头像升级为 15 个角色（分男女 / 装扮 / 发型，中英双语名）；
>  V1.9 = AI 单 IP 每日限额 / 系统默认提示词弹窗 / 客服昵称（含 owner）可编辑；
>  V1.10 = AI 添加知识库（网站内容读取 + 自动判重 + 每次最多 100 条）；
>  V1.11 = 知识库条目 / 商品卡片库批量删除）

---

## 0. 一句话说明项目

WaaChat = **开源多租户实时客服中心**（对标 LiveChat 工作台体验）+ **5 大 IM 通道插件化热连接池**
（钉钉 / 企业微信 / Telegram / 飞书 / Slack）。

- 访客侧：`/chat` 聊天窗（由 `public/widget.js` 以 iframe 嵌入任意站点）
- 客服侧：`/desk` 多会话工作台；`/admin` 管理后台；`/admin/reports` 报表
- **完全独立、可迁移**：独立数据库（MySQL 库 `waachat`）+ 独立后台，**不依赖任何业务站代码**。
  目标形态：可以被别的站直接拿去用 / 二次开发 / 开源。
- **V1.6 新增**：`/setup` **一次性安装向导**（配置数据库 / Redis / 容器名 / 端口 / 子路径，
  并生成可用的 `docker-compose.yml` + `.env`）、**中英双语**、**客服头像**、**Context 卡片支持图片**。

**架构**：Next.js 16 App Router（`output:'standalone'`）+ React 19 + TypeScript strict + Tailwind v4
+ MySQL 8 + Redis 7，单 Docker 容器（`app-waachat`，端口 **3003**），nginx 反代在
**`https://www.waayun.com/waachat/`** 子路径下（**不单独申请域名**；旧路径 `/kf/` 有 301 兼容）。

---

## 1. ⚠️ 最高优先级的硬约束（改代码前必读）

### C1 · ★ 改完代码必须走 `scripts/deploy.sh` 重新构建 + 重建容器

线上跑的是 Docker 镜像 `app-waachat:latest` 里的 Next.js **standalone 产物**，**不是工作区源码**。
只改文件 / 只 `pnpm build` / 只重启旧容器都**不会**让线上生效。

```bash
cd /root/app-waachat
./scripts/deploy.sh          # typecheck → next build → docker build → 重建容器 → 健康检查
```

- 健康检查地址**必须带 basePath**：`http://127.0.0.1:3003/waachat/api/health`
  （脚本已自动从 `.env.local` 读 `NEXT_PUBLIC_BASE_PATH`；Next 只在 basePath 下挂路由）。
- 容器参数（照抄，别随手改）：`--network app-network`、`-p 0.0.0.0:3003:3003`、
  `--env-file .env.local`、`-v $(pwd)/data:/app/data`（**整个 data 目录**，含 `uploads/` 与 `install.json`）、
  `TZ=Asia/Shanghai`。
- 部署后**必须实际验证线上 URL**（`https://www.waayun.com/waachat/...`），不能只看容器起来了。
- ⚠️ **不要**把 waayun 主站的部署脚本（`deploy-fast.sh` / `run-web.sh` / `cleanup-build.sh`）用到这里，
  也不要照搬 `/root/app-waayun-web/CLAUDE.md` 里的任何规则 —— 那是另一个项目。

### C2 · ★ 子路径部署（`/waachat`）：三类 URL 的处理方式各不相同

`NEXT_PUBLIC_BASE_PATH=/waachat`（**构建期**内联进产物 → 改它必须重新 build）。

| URL 类型 | 会不会自动带 `/waachat` | 该怎么写 |
|---|---|---|
| `next/link` / `router.push` / `redirect()` / 静态资源 | ✅ Next 自动加 | 正常写 `/desk` |
| 业务代码里的 `fetch('/api/…')`、`new EventSource('/api/stream/…')` | ❌ **不会**自动加 | 根相对写法即可，由 `app/layout.tsx` 的内联脚本统一 patch `window.fetch` / `window.EventSource` 兜底；或显式 `withBase()` |
| 直接写进 DOM / 邮件 / 导出文件的 URL（`<img src>`、`location`、附件链接） | ❌ | **必须 `withBase()`**；对外（邮件、导出、通知）用**绝对** `APP_URL` + `/api/uploads/<monthDir>/<fileName>` |

- `lib/base-path.ts`：`BASE_PATH` + **幂等**的 `withBase(url)`（绝对地址 / `data:` / `blob:` / 已带前缀的原样返回）。
- `public/widget.js` 里的地址一律用**绝对** URL（它被别的站点跨域加载，不知道 basePath）。
- nginx（`/root/app-nginx/conf/default.conf` 的 `location ^~ /waachat/`）：**路径原样透传，不剥 `/waachat` 前缀**
  （WaaChat 自己配了 basePath，它只在这个前缀下挂路由）；SSE 必须 `proxy_buffering off` +
  `proxy_read_timeout 3600s`；`client_max_body_size 25m`；**该 location 里故意不下发 `X-Frame-Options`**
  （否则跨站 iframe 嵌不了聊天窗），改用 CSP `frame-ancestors *`。
- 旧路径 `/kf/` 有 **301 兼容**（`rewrite ^/kf/(.*)$ /waachat/$1 permanent`），主站历史缓存的
  widget.js 地址会自动跟上；**主站 `/root/app-waayun-web/.env.local` 的 `WAACHAT_BASE_URL` 仍是旧值**，
  靠这条 301 兜底，等主站下次部署时改成 `https://www.waayun.com/waachat`。
- ⚠️ **子路径前缀根必须单独配一条精确匹配**：`location = /waachat { proxy_pass $waachat_upstream; }`
  （现由 `scripts/patch-nginx-waachat-root.py` 插入）。
  原因：`location ^~ /waachat/` **接不住** `/waachat`（前缀少一个斜杠就不匹配）→ 请求落到主站
  `location /` → 主站把尾斜杠加回来（301）→ Next 又把尾斜杠去掉（308）→ **浏览器报「重定向太多次」**。
  精确匹配优先级最高，把前缀根直接交给 WaaChat 容器，循环就断了。
  验收入口：`https://www.waayun.com/waachat/` 应 2 跳内到 `/waachat/login`（200）。
- 改 nginx 必须走主站的 `/root/app-nginx/scripts/nginx-apply.sh` + 重载（单文件 bind mount 的 inode 坑），
  不要直接改文件；**源文件是 `conf/default.conf.src`**（apply 脚本负责同步到 `default.conf`）。

### C3 · ★ 独立性：不要把 waayun 的东西耦合进来

WaaChat 必须能被**独立部署 / 独立迁移 / 开源**。因此：

- 代码里**不得** import 任何 `/root/app-waayun-web` 的模块，也不得写死 waayun 的域名 / 用户体系 / 订单字段。
- 业务站与 WaaChat 之间只通过 **widget.js + `siteKey`/`siteSecret`（JWT 身份透传）+ Context Webhook** 三条标准接口交互。
- 反向（waayun 侧）的接入代码只有三处，属于**业务站**，不要往 WaaChat 里搬：
  `components/waachat-widget.tsx`、`.env.local`、
  `app/api/support/waachat-{token,context}/route.ts`。

### C4 · ★ 时间语义：**MySQL 是 +08 的「事实时钟」**，Node/浏览器 JS 是 UTC

- MySQL `@@global.time_zone = '+08:00'`；应用进程用 UTC。
- 凡是「时长 / 窗口 / 是否今天 / 营业时间」的判断，**必须用数据库时间**：
  `NOW()`、`TIMESTAMPDIFF`、`CURDATE()`，或 `UTC_TIMESTAMP()` + 显式时区换算
  （`lib/business-hours.ts` 的 `getDbNow()` 就是 `SELECT UTC_TIMESTAMP() AS now`）。
- mysql2 返回的聚合值（`COUNT`/`SUM`/`AVG`）是**字符串** → 用之前 `Number()`。
- `getPool` 开了 `dateStrings: true`（日期按字符串返回，别再 `new Date()` 解析后当 UTC 用）。

### C5 · ★ 客户端组件**绝不能** import 会拉进 `./db` 的服务端模块

`lib/business-hours.ts`、`lib/repos/*`、`lib/offline.ts` 等都 import `./db`（`mysql2`）——
一旦被 `'use client'` 组件 import，build 直接炸。**做法：客户端侧复制一份类型 / 常量**
（`app/admin/page.tsx` 的 `BusinessHoursEditor`、`app/desk/page.tsx` 的 `TicketsPanel` 都是这么做的）。

### C6 · ★ 改表的唯一姿势

| 改动 | 写在哪 |
|---|---|
| **新表** | `db/schema.sql`（`CREATE TABLE IF NOT EXISTS`，本身幂等） |
| **给老表补列 / 补索引** | `lib/migrations.ts`（`COLUMN_MIGRATIONS` / `INDEX_MIGRATIONS`，`information_schema` 判定 + 记进 `lc_schema_migrations`） |
| **改 ENUM / 其它无法用列·索引表达的改表** | `lib/migrations.ts` 的 `SQL_MIGRATIONS`（直接跑幂等 DDL；已用它把 status / sender_type 扩成含 `bot`） |

- MySQL 8 **不支持** `ADD COLUMN IF NOT EXISTS` / `INSERT … RETURNING`。
- ⚠️ **`db/schema.sql` 里不要写 `--` 注释行**：`ensureSchema()` 会把「以 `--` 开头的整段」当注释丢掉，
  注释后面跟着的 `CREATE TABLE` 会一起消失（已踩过，现在文件里 0 行注释）。
- `ensureSchema()` = 建表（schema.sql）→ `runMigrations()`；每个进程启动跑一次（`instrumentation.ts`）。

### C7 · ★ 内部备注绝不能出现在访客侧

`isInternalNote = true` 的消息：**不推** `rt:chat:*` / `rt:visitor:*`，**不**进访客侧 SSE，
**不**发给 IM 通道，只推 `rt:desk`。改任何消息写入 / 广播路径时都要确认这一条。

### C8 · ★ 会话归属 = `assigned_agent_id`（**不是**参与者）

`lc_conversation_participants` 只是「协作 / @同事」，**不拥有会话**：不计入负载、不进报表、不影响归属。
抢单 / 转接 / 客服回复 / 报表指标一律以 `assigned_agent_id` 为准。

### C9 · ★ 密钥与密码

- 通道密钥等敏感配置用 **AES-256-GCM** 落库：`v1:<iv_b64>:<tag_b64>:<cipher_b64>`，
  密钥 = `sha256(MASTER_KEY)`（`lib/crypto.ts`）。后台回显一律打码（`SECRET_KEYS`）。
- 客服密码 `scrypt`（`hashPassword` / `verifyPassword`）。
- 会话 Cookie `waachat_sid`：HS256 JWT（`SESSION_SECRET || MASTER_KEY`），httpOnly、`sameSite=lax`、
  `path:'/'`、**14 天**。
- **不要把任何口令 / 密钥写进仓库文件**（含本文件）。本机凭据看 `.env.local` 与宿主运维记录。

---

## 2. 目录结构

```
/root/app-waachat
├── app/
│   ├── chat/page.tsx            # 访客聊天窗（iframe 内）
│   ├── desk/page.tsx            # 客服工作台（3400+ 行，单文件）
│   ├── admin/page.tsx           # 管理后台（tab: channels | sites | agents | canned | triggers | products | kb）
│   ├── admin/reports/page.tsx   # 报表
│   ├── login / setup / page.tsx
│   ├── layout.tsx               # fetch/EventSource basePath 兜底
│   └── api/
│       ├── auth/                # login / logout / me / setup / status
│       ├── chat/                # 访客侧：session、messages、read、typing、presence、queue、csat、
│       │                        #          triggers、offline
│       ├── desk/                # 客服侧：conversations(含 messages/read/status/tags/typing/
│       │                        #          participants/claim/context/export/export.email)、
│       │                        #          visitors、search、canned-responses、mail、tickets
│       ├── admin/               # agents、sites、channels(+test/reconnect)、canned、tags、triggers、reports
│       ├── stream/              # SSE：desk、chat/[id]、visitor
│       ├── webhooks/            # feishu|wecom|telegram|slack 的 [id] 回调
│       ├── uploads/             # 上传 + [...segments] 读取
│       └── health/
├── components/emoji-picker.tsx
├── db/schema.sql                # 21 张表，幂等，无 `--` 注释
├── lib/
│   ├── auth.ts http.ts db.ts redis.ts crypto.ts realtime.ts migrations.ts
│   ├── base-path.ts             # BASE_PATH / withBase
│   ├── business-hours.ts        # 营业时间（server-only）
│   ├── offline.ts               # 离线留言 → 工单
│   ├── visitor-auth.ts visitor-identity.ts user-agent.ts
│   ├── channels/                # types / index / pool / router + providers/{dingtalk,wecom,telegram,feishu,slack}
│   ├── repos/                   # agents sites channels conversations participants presence
│   │                            # reports routing search tickets triggers visitors
│   ├── mailer.ts transcript.ts transcript-server.ts storage.ts notify.ts
│   ├── context-webhook.ts message-actions.ts
│   ├── avatars.ts         # V1.7-8 默认头像 / 16 个预设 / resolveAvatarUrl()
│   ├── install-config.ts    # V1.6 安装配置中心（install.json 读写，mtime 缓存）
│   ├── install-artifacts.ts # V1.6 生成 docker-compose.yml / .env / nginx 示例 / 部署说明
│   ├── install-guard.ts     # V1.6 安装接口守卫（已初始化就拒绝改配置）
│   └── i18n/                # V1.6 国际化：types / index / server + dictionaries/*.ts
├── public/
│   ├── widget.js             # 零依赖悬浮气泡（绝对 URL）
│   ├── waachat-logo.png      # V1.6 项目 LOGO（256px）
│   ├── apple-touch-icon.png
│   └── avatars/              # V1.8 预设头像：default.png(LOGO) + avatar-01..15.png
├── scripts/
│   ├── deploy.sh                 # 唯一部署入口
│   ├── generate-avatars.mjs      # V1.8 生成 15 个角色头像（参数化 SVG → public/avatars/）
│   └── patch-nginx-waachat-root.py # 补 nginx `location = /waachat`（子路径前缀根）
├── Dockerfile docker-compose.yml next.config.ts instrumentation.ts
└── .env.example / .env.local（不进 git）
```

---

## 3. 技术栈与版本（照 `package.json`，别乱升）

Next.js **16.4.5**（App Router，`output:'standalone'`）· React **19.3.1** · TypeScript **5.9.3**（strict）
· Tailwind **v4**（`@tailwindcss/postcss` 4.3.5）· `mysql2` 3.24.6 · `ioredis` 6.0.0 · `ws` ^8.18.0
· `zod` 4.6.7 · `nodemailer` ^10.6.6（+ `@types/nodemailer`）· pnpm **11.28.11** · Node **v22.22.1**
（容器 `node:22-alpine`）· 脚本 `tsx` 4.20.6。

**验收用 Playwright 1.65.0**（全局装在 `/usr/local/lib/node_modules/playwright`）：
```js
import { chromium } from '/usr/local/lib/node_modules/playwright/index.mjs';
```

---

## 4. 部署与运维

| 项 | 值 |
|---|---|
| 目录 | `/root/app-waachat`（git `main`） |
| 容器 / 镜像 | `app-waachat` / `app-waachat:latest`，网络 `app-network` |
| 端口 | `0.0.0.0:3003:3003`（容器内 `PORT=3003`） |
| 公网地址 | `https://www.waayun.com/waachat/`（`APP_URL=https://www.waayun.com/waachat`，`NEXT_PUBLIC_BASE_PATH=/waachat`）；旧 `/kf/` 301 到新路径 |
| 健康检查 | `http://127.0.0.1:3003/waachat/api/health` |
| 数据目录 | 宿主 `data/` → 容器 `/app/data`（`data/uploads` 存附件，`data/install.json` 存安装配置；`WAACHAT_DATA_DIR=/app/data`） |
| MySQL | 复用宿主 `app-mysql`（宿主 `127.0.0.1:3268→3306`），**独立库 `waachat`** |
| Redis | 复用宿主 `app-redis`（`127.0.0.1:6379`），**独立前缀 `waachat:`** |

同机其它容器（不要动）：`app-crh8:3002`、`app-waayun-web`（`127.0.0.1:3001`）、`app-nginx`（80/443），
Docker 网关 `172.18.0.1`。

⚠️ **`http://IP:3003` 不能作为对外地址**（HTTPS 页面里嵌 http 会被混合内容拦截）；
`waachat.waayun.com` 没有 DNS / 证书 —— 所以才用子路径方案。

**生产数据现状（验证脚本必须以此为基线做增量）**：站点 id `1`（key `waayun`，名称「蛙云手机」，
`routing_mode=manual`，`auto_transfer_sec=120`，`business_hours_json=NULL`）；客服只有 owner id `1`
（`admin` / 超级管理员）；钉钉通道 id `1`（enabled / online）；触发器为空；
**会话 72（active，访客 2）、73（queued，访客 95）是真实数据，绝不能删**。

---

## 5. 数据库

**21 张表**在 `db/schema.sql`（前缀 `lc_`）+ 迁移登记表 `lc_schema_migrations`（由 `lib/migrations.ts` 建）：
`lc_agents` `lc_sites` `lc_agent_sites`（当前未使用） `lc_channels` `lc_site_channels` `lc_visitors`
`lc_conversations` `lc_conversation_bindings` `lc_conversation_participants` `lc_messages` `lc_tags`
`lc_conversation_tags` `lc_canned_responses` `lc_visitor_sessions` `lc_visitor_pageviews` `lc_triggers`
`lc_trigger_fires` `lc_tickets` `lc_ticket_notes` `lc_kb_entries` `lc_site_ai_configs` `lc_schema_migrations`。

**访问层** `lib/db.ts`：`getPool()`（`connectionLimit: 15`，`utf8mb4`，`dateStrings: true`）、
`query` / `queryOne` / `execute` / `transaction`；`execute` 返回 `{ affectedRows, insertId }`。
⚠️ 预编译 `LIMIT ?` **必须传 number**（传字符串会报类型错）。

**工单相关（批次 7）**
- `lc_tickets`：`ticket_no VARCHAR(40) UNIQUE`、`conversation_id`（`UNIQUE KEY uq_ticket_conv` → **会话↔工单 1:1**）、
  `site_id` `visitor_id` `subject VARCHAR(200)` `content TEXT` `contact_name/email/phone`、
  `status ENUM('open','processing','resolved','closed')`、`priority ENUM('low','normal','high')`、
  `source ENUM('offline','desk','channel')`、`assigned_agent_id`（无 FK）、`created_at` `updated_at`
  `resolved_at` `last_reply_at`；索引 `idx_ticket_site_status` / `idx_ticket_assignee`；FK `ON DELETE CASCADE`。
- `lc_ticket_notes`：`ticket_id` `agent_id`（无 FK）`agent_name` `content` `created_at`，
  `KEY idx_tn_ticket (ticket_id, id)`，FK `fk_tn_ticket ON DELETE CASCADE`。
- 单号 `WT{yyyymmdd}{1000-9999}`；创建**幂等**：
  `INSERT … ON DUPLICATE KEY UPDATE updated_at = updated_at` → `{ ticket, created }`。

**MySQL 命令行（本机）**
```bash
docker exec app-mysql mysql --default-character-set=utf8mb4 -uroot -p'<宿主运维记录里的口令>' waachat -e "…" 2>&1 | grep -v "Using a password"
```
⚠️ 语句**没有输出**时 `grep -v` 退出码是 1 → 脚本里要 `|| true`。

---

## 6. 认证与安全

**客服侧**（`lib/auth.ts`）
- `SESSION_COOKIE = 'waachat_sid'`（HS256，14 天）；`getCurrentAgent()` / `requireAgent()` / `requireAdmin()`。
- `requireAgent()` 未登录抛 `UNAUTHORIZED`；`requireAdmin()` 非 `owner|admin` 抛 `FORBIDDEN`
  （由 `handleApiError` 映射成 401 / 403）。
- `AgentUser { id, username, displayName, role, status, maxConcurrentChats }`；`status: online|away|offline`。

**访客侧**
- 身份：`resolveVisitorIdentity()`（`lib/visitor-identity.ts`）：`siteKey` + 可选 JWT（`siteSecret` HS256，
  字段 `sub/name/phone/email/meta`）或 `visitorToken`；错误文案：`缺少 siteKey`(400)、
  `站点不存在或已停用`(404)、`当前访客已被限制访问`(403)。
- 授权：`authorizeVisitor()`（`lib/visitor-auth.ts`）—— **只认 header `x-visitor-token` 或 query `?visitorToken=`**，
  必须等于 `visitor.visitorToken`；**只放在 body 里会被忽略**（踩过）。

**Context Webhook**（`lib/context-webhook.ts`）：客服打开会话时 POST 站点配置的 `contextWebhookUrl`，
带 `X-WaaChat-Timestamp` 与 `X-WaaChat-Signature = HMAC_SHA256(ts + "." + body, siteSecret)`。

---

## 7. API 约定

- 统一响应：`ok<T>(data, status=200, headers?)` → `{ ok:true, data }`；
  `fail(message, status=400, code?, headers?)` → `{ ok:false, error, code }`；
  `handleApiError(err, headers?)`：`UNAUTHORIZED`→401「请先登录」、`FORBIDDEN`→403「无权限执行此操作」、
  普通 `Error.message`→**400**、其它→500 `INTERNAL_ERROR`。
  ⚠️ 业务校验失败**一律 throw `new Error('中文文案')`**，直接被映射成 400。
- `parseIntId(raw)` 失败抛 `无效的 ID`。
- 访客接口带 `corsHeaders`（允许 `X-Visitor-Token`）。
- **所有面向用户的报错文案用中文**，且与既有文案保持一致（验收脚本按文案断言）。
- `/api/chat/session` 是 **POST**（不是 GET）。
- 列表类查询必须**按日期有界 + 有限 LIMIT**（搜索默认 90 天、上限 366 天；见 §11）。

---

## 8. 实时：Redis Pub/Sub + SSE

`lib/realtime.ts`：Redis 前缀 `waachat:`；频道 `rt:desk`、`rt:chat:<convId>`、`rt:visitor:<visitorId>`；
进程内 `EventEmitter` 兜底（Redis 不可用时降级），订阅用 `psubscribe('waachat:rt:*')`。

SSE 端点：`/api/stream/desk`、`/api/stream/chat/[id]`、`/api/stream/visitor`
（25s 心跳 ping，响应头 `X-Accel-Buffering: no`）。

事件类型：`message.created` `message.updated` `conversation.created` `conversation.updated`
`participants.updated` `queue.updated` `channel.status` `typing` `agent.typing` `agent.status`
`visitor.presence` `visitor.pageview` `visitor.typing` `visitor.left` `invite`。

⚠️ 工作台的 `conversation.updated` 会**追加** `payload.message`；所以「编辑 / 撤回」这类
**只改消息、不带新消息**的事件**不能再带 `message` 字段**，否则会被当成新消息插进去。
访客侧的 `message.updated` 按 id **替换**。

---

## 9. 会话与消息语义

**状态**：`queued | active | resolved | offline | bot`；「打开」= `queued|active|offline`（`bot` 是机器人接待，不算人工排队）。
`lc_messages.sender_type` 另有 `bot`（机器人回复）；`bot` 消息只推访客侧，不进人工未读、不跑分配 / IM 通知。

**写入副作用（`addMessage` 等）**
- 客服回复（`sender_type='agent'`）：`queued|offline|bot` → `active`；
  `first_response_at = COALESCE(first_response_at, NOW())`；清 `unread_agent_count`；`unread_visitor_count++`。
  客服回复还会**自动认领**未分配会话（`app/api/desk/conversations/[id]/messages/route.ts`，
  内部备注 / 参与者除外）。
- 访客消息：bot 会话**不**加 `unread_agent_count`（其余正常 +1）、更新预览与时间；`resolved` 会**复活**成 `queued`（`queued_at=NOW()`）。
- 机器人回复（`sender_type='bot'`）：只更新预览 / `last_message_at` / `unread_visitor_count`，**不动**会话状态和 `first_response_at`。
- 系统消息 / 内部备注：**不动**任何计数。

**消息编辑 / 撤回（批次 5，`lib/message-actions.ts`）**

| 角色 | 可编辑 | 可撤回 |
|---|---|---|
| 客服 | 仅本人 `sender_type='agent'` + `source='desk'`、**纯文本**、**15 分钟**内；已撤回不可再编辑 | 同样 15 分钟 |
| 访客 | ❌ 不可编辑 | 仅本人 `sender_type='visitor'` + `source='web'`、**2 分钟**内 |

撤回后 `mapMessageRow` 把内容置空，但**库里保留原文**（并记 `edited_at` / `recalled_at`）。
**IM 渠道来源的消息只读**（不可编辑 / 撤回）—— 保护 `lc_messages` 的 `UNIQUE(source, external_msg_id)`。

**路由（`lib/repos/routing.ts`）**
- `claimForAgent` 只认 `status IN ('queued','active','offline','bot')`（人工可以从「全部」里接手机器人会话）。
- **离线会话不占容量、不会被自动分配**，只能人工认领 / 回复 / 转接来推进。
- 生产环境 `routing_mode = manual`（**验收时不要改成自动**，会污染队列）。

**报表口径（批次 4）**：转接后指标算给**当前**受理人；重新解决会**覆盖** `resolved_at`；
`source` = 消息**发出**的位置；没有访客消息的会话不计入 FRT / SLA。

**触发器（批次 2）**：按 `v:<visitorId>` 或 `s:<sessionKey||'default'>` 去重，用 `INSERT IGNORE` 原子占位。

---

## 10. IM 通道（`lib/channels/`）

统一抽象 `ChannelAdapter`（`types.ts`）：`sendNotification(channel, payload)`、`sendTest(channel)`、
可选 `startReceiver(channel, { onStatus, onInbound })`；入站归一化成 `NormalizedInboundMessage`
（`externalChatId` / `externalThreadId` / `replyToMsgId` / `isDirectChat` / `replyFn`）。
`ChannelPool`（`pool.ts`）在 `instrumentation.ts` 启动时热连接；`router.ts` 统一处理入站。

| Provider | 接入方式 |
|---|---|
| 钉钉 | Stream 长连接（免公网回调）+ 群 Webhook（加签）+ 企业机器人**单聊**直推 |
| 企业微信 | 自建应用 AES-256-CBC 加密回调（单聊免 `@机器人`）+ 群 Webhook |
| Telegram | Long Polling（可配 `apiBaseUrl` 反代）/ Webhook，引用与 Topic 回复路由 |
| 飞书 | 事件回调（支持加密）+ 话题回复；应用消息 / 群 Webhook |
| Slack | Socket Mode 长连接 + Events API 签名校验 + 线程回复 |

**入站快捷回复**：消息里带工单号 `/#([A-Z0-9]{2,4}\d{8,14})/i` 即可路由到对应会话（走
`lc_conversation_bindings` 绑定查询）。通知文案末尾自带「快捷回复：#单号 你的回复内容」。

**通知**：`notifySiteChannelsOnVisitorMessage(..., { offline?: boolean })` —— 离线留言加 `【离线留言】` 前缀并**立即**下发。

---

## 11. V1.5 批次 1–7（全部已交付、已部署、已验收）

| 批次 | 内容 | 关键文件 |
|---|---|---|
| 1 | 访客实时追踪 + 偷看（presence / pageview / typing / left / invite） | `lib/repos/presence.ts`、`/api/chat/presence`、`/api/desk/visitors`、`/api/desk/visitors/[id]/invite` |
| 2 | 问候语 / 触发器 | `lib/repos/triggers.ts`、`/api/chat/triggers`、`/api/chat/triggers/fire` |
| 3 | 客服状态 + 智能路由（超时转接、排队自动分配） | `lib/repos/routing.ts`、`startRoutingWorker()` |
| 4 | 报表 | `lib/repos/reports.ts`、`/api/admin/reports`、`/api/admin/reports/export` |
| 5 | 聊天体验（编辑 / 撤回 / @同事 / 参与者） | `lib/message-actions.ts`、`/api/desk/conversations/[id]/participants` |
| 6 | 历史搜索 + 访客档案 / 导出 / 邮件 | `lib/repos/search.ts`、`lib/transcript*.ts`、`lib/mailer.ts` |
| 7 | 离线留言 + 工单 | `lib/business-hours.ts`、`lib/offline.ts`、`lib/repos/tickets.ts` |

> 交付节奏：**分批交付，每个模块单独部署验收** —— 实现 → `pnpm typecheck` → `scripts/deploy.sh`
> → Playwright 验收 → **清理测试数据** → git commit。

### 批次 6 API 契约

- `GET /api/desk/search?q=&siteId=&status=all&assigned=all&from=&to=&internal=&limit=`
  - 400：`请输入搜索关键词` / `关键词至少 2 个字符` / `无效的状态筛选` / `无效的归属筛选` /
    `起始日期格式应为 YYYY-MM-DD` / `结束日期格式应为 YYYY-MM-DD`
  - 常量：`SEARCH_DEFAULT_DAYS=90` `SEARCH_MAX_DAYS=366` `MAX_MESSAGE_ROWS=400`
    `MAX_MATCHES_PER_CONV=3` `MAX_CONVERSATION_MATCHES=20` `MAX_LIMIT=100` `DEFAULT_LIMIT=30`
    `MAX_QUERY_LEN=64` `MIN_QUERY_LEN=2` `SEARCH_DATE_RE=/^\d{4}-\d{2}-\d{2}$/`
    （`isSearchDate` 还要校验可解析 + ISO 往返一致）
- `GET/PATCH /api/desk/visitors/[id]`：404 `访客不存在`；400 `访客姓名不能为空` / `邮箱格式不正确` /
  `没有需要更新的字段`；上限 name ≤80、email ≤128（`/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/`）、phone ≤48、note ≤1000；
  返回统计 + 最近 20 个会话/会话期 + 最近 50 条浏览记录。
- `GET /api/desk/conversations/[id]/export?format=txt|csv|html&internal=0|1`：
  404 `会话不存在`；400 `不支持的导出格式（支持 txt / csv / html）`。
- `POST /api/desk/conversations/[id]/export/email` `{ to: string|string[], format?, internal?, note?≤500 }`：
  400 `请填写正确的收件邮箱` / `一次最多发送给 5 个邮箱` /
  `邮件服务未配置（SMTP_HOST 未设置）`（code `MAIL_NOT_CONFIGURED`）；502 `MAIL_SEND_FAILED`；
  成功后写一条内部备注「聊天记录已发送至 …」，并**只**推工作台 `message.created`。
- `GET /api/desk/mail` → `{ configured, host, port, secure, from, auth }`（未登录 401）。

### 批次 7 API 契约

- `GET /api/desk/tickets?siteId=&status=all&assigned=all&limit=`
  （`requireAgent`；`无效的工单状态筛选` / `无效的归属筛选`；limit 夹到 1..100，默认 50）
  → `{ tickets, counts, statusLabels }`，`counts.all` = 各状态之和。
- `POST /api/desk/tickets` `{ conversationId?, subject?, content?, priority? }` →
  `无效的会话 ID`(400) / `会话不存在`(404)；content 缺省用 `lastMessagePreview || \`会话 #${ticketNo} 转工单\``；
  `source:'desk'`；新建返回 **201**，已存在返回 **200**（幂等）。
- `GET /api/desk/tickets/[id]` → `{ ticket, notes }`（`工单不存在` 404）。
- `PATCH /api/desk/tickets/[id]`：`无效的工单状态` / `无效的优先级` / `无效的客服 ID` /
  `客服不存在或已停用`（对照 `listAgentLoads()` 的在职客服，`null` = 取消指派）/
  `工单标题不能为空` / `工单标题不能超过 200 字` / `没有需要更新的字段`。
  `resolved|closed` 会写 / 清 `resolved_at`，并**单向**把会话同步成 `resolved`。
- `POST /api/desk/tickets/[id]/notes`：`工单不存在` 404 / `备注内容不能为空` / `备注内容不能超过 1000 字`；返回 201。
- `POST /api/chat/offline` `{ siteKey?, token?, visitorToken?, pageUrl?, name?, email?, phone?, content? }`
  - 400 `请填写留言内容` / `留言内容不能超过 2000 字` / `邮箱格式不正确` /
    `请填写手机号或邮箱，方便我们联系您`
  - 身份错误：`缺少 siteKey`(400) / `站点不存在或已停用`(404) / `当前访客已被限制访问`(403)
  - **营业时间内 → 409 `当前为营业时间，请直接发起对话`（code `NOT_OFFLINE`）**
  - 成功 → 201 `{ conversation, message, offline, ticket, ticketCreated }`
  - **只有 `visitorToken` 就够**，不需要 JWT。
- `POST /api/chat/session` 响应里带 `site.businessHours` 与 `site.business { open, offline, summary, nextOpenAt }`。
- `POST /api/chat/conversations/[id]/messages` `{ content?, attachments?, isInternalNote? }`：
  404 `会话不存在` / 400 `消息内容不能为空`；返回 201 `{ message, queue, offline, ticket }`。
- 客服回复（工作台**和** IM 通道）都会 `void markTicketReplied(conversationId)`：
  `open` → `processing`、`last_reply_at` 更新。**fire-and-forget** → 断言前留 ~1.2s。

### 营业时间（`lib/business-hours.ts`，server-only）

结构：`{ enabled, timezone, days: { <weekday>: { enabled, ranges: [{ start, end }] } } }`，
存在 `lc_sites.business_hours_json`；默认 `DEFAULT_TIMEZONE='Asia/Shanghai'`、
`DEFAULT_BUSINESS_HOURS` = 关闭 + 周一至周五 `09:00–18:00`。
判定用 DB `UTC_TIMESTAMP()` + `Intl.DateTimeFormat` 换算到站点时区；**离线 = 启用且站点当地时间不在时段内**。

校验文案：`营业时间格式不正确` / `无效的时区` / `未知的星期字段：<key>` / `<周X>的营业时间格式不正确` /
`<周X>的营业时段格式不正确` / `<周X>最多支持 4 个时段` / `<周X>的时间格式应为 HH:mm` /
`<周X>的结束时间必须晚于开始时间` / `<周X>已启用但没有营业时段` / `启用营业时间后，至少需要设置一个营业时段`。
`describeBusinessHours` 例：`全天在线（未启用营业时间）`；`findNextOpen` → `今天 HH:mm` / `明天 HH:mm` / `周X HH:mm`。

### 离线留言（`lib/offline.ts`）

`handleOfflineCapture(input)` → `{ captured, ticket, ticketCreated, ackMessageId }`。
只在「站点离线 + 会话未分配 + `queued|offline`」时触发；`queued` → `offline`；建 `source:'offline'` 工单；
写系统回执「已收到您的留言，工单号 #<ticketNo>。我们会在上班后尽快联系您。」；
推访客侧 `message.created` + 工作台 `conversation.created`（`{ message: ack, offline: true, ticketId }`）；通知 IM 通道。
访客横幅复用 `widgetConfig.offlineMessage`（默认「当前非工作时间，请留下您的问题与联系方式，我们会尽快回复。」）。


---

## 11.5 V1.6（已交付、已部署、已验收）

| 能力 | 关键文件 |
|---|---|
| **一次性安装向导** | `app/setup/page.tsx`、`app/api/install/{status,test,apply,artifacts}`、`lib/install-config.ts`、`lib/install-artifacts.ts`、`lib/install-guard.ts` |
| **项目 LOGO** | `components/brand-logo.tsx`、`public/waachat-logo.png`、`app/icon.png`、`app/apple-icon.png` |
| **客服头像** | `lib/repos/agents.ts`（`avatarUrl` / `showAvatar`）、`app/api/admin/upload`、`components/agent-avatar.tsx` |
| **Context 卡片支持图片** | `lib/context-webhook.ts`（`ContextCardItem.image` / `imageShape` / `href` / `badge`）、工作台右栏 |
| **中英双语** | `lib/i18n/**`、`components/i18n-provider.tsx`、`components/language-switcher.tsx` |
| **子路径迁移 /kf → /waachat** | `.env.local`、nginx `conf/default.conf.src` |

### 安装向导（V1.6）

- 入口 `/setup`；**已创建过管理员就自动关闭**（`lib/install-guard.ts` 判 `countAgents() > 0`）。
- 配置落盘 **`<dataDir>/install.json`**（`WAACHAT_DATA_DIR`，默认 `process.cwd()/data`，容器内 `/app/data`），
  权限 600；**优先级 install.json > 环境变量 > 默认值**（`lib/install-config.ts` 的 `resolveDbConfig/resolveRedisConfig/resolveSecret`）。
- 写完配置 → `resetDbPool()` + `resetRedisConfig()` → `ensureSchema()` → 建 owner 管理员 → **不需要重启容器**。
- 数据库**不会自动建库**（应用只建表）——向导的「测试连接」按钮会 `CREATE DATABASE IF NOT EXISTS` 建出来。
- 产物：`GET /api/install/artifacts?format=env|compose|nginx|readme` 单文件下载，
  或 `POST /api/install/apply` 的返回值里一次拿全 4 个（compose + .env + nginx 示例 + 部署说明）。
- ⚠️ **子路径与端口是构建期常量**：向导里改了 `basePath`/`hostPort` 后，必须
  `docker compose up -d --build` 重新构建才真正生效（向导 UI 里已写这句提醒）。

### 国际化（V1.6）

- **翻译表的 key 就是中文原文**（不是 `desk.header.title` 那种抽象 key）：
  `lib/i18n/dictionaries/*.ts`，`{ '工作台': 'Desk' }`。
  漏翻时**原样显示中文**（不会出现 key 乱码）。
- 占位符 `{name}`；服务端错误文案走 `tApi(msg)`（`dictionaries/api.ts`）。
  `translateApiMessage` 有**正则兜底**：key 里带占位符、服务端返回的是已插值文案时也能命中。
- **同一个 key 只能在一个词典文件里存在**（合并顺序 `common → desk → admin → chat → setup → api`，后者覆盖前者）。
  加词条前先 `grep -rn "'<中文原文>'" lib/i18n/dictionaries/` 确认没有别的文件已经定义。
- 组件里 `const { t, tApi } = useI18n();`；**变量名 `t` 会被 `xxx.map((t) => …)` 遮蔽** →
  列表回调里改用别名（admin 页 `const translate = t;`）。
- ⚠️ **根布局必须 `export const dynamic = 'force-dynamic'`**，且 `lib/i18n/server.ts` 里
  `cookies()` / `headers()` **不能 try/catch 吞异常** ——
  吞了会让 Next 误判为可静态渲染 → 服务端按 Accept-Language 渲染、客户端按 cookie 渲染 → **hydration 报错**（踩过）。
- 语言来源：cookie `waachat_lang` → `Accept-Language` → 中文；切换器写 cookie + localStorage，**不刷新页面**。
- ⚠️ **业务数据不翻译**：访客名、消息正文、站点名、标签、快捷话术、Context Webhook 返回的文案 ——
  那些是站点自己的数据，翻译会写坏数据。

### 客服头像（V1.6，V1.7 加预设）

- `lc_agents.avatar_url VARCHAR(512)` + `lc_agents.show_avatar TINYINT(1)`（迁移
  `20261214_agent_avatar_url` / `20261214_agent_show_avatar`）。
- 上传走 `POST /api/admin/upload`（**需管理员**；访客侧的 `POST /api/uploads` 是匿名的，别混用）。
- `show_avatar=0` → 工作台 / 访客端**完全不渲染头像**。
- 消息接口带出 `senderAvatarUrl` / `senderShowAvatar`（`listMessages` 里 LEFT JOIN `lc_agents`）。
- **V1.7：默认头像 = 本站 LOGO**
  - `lib/avatars.ts`：`DEFAULT_AVATAR_URL='/avatars/default.png'`、`PRESET_AVATARS`、
    `resolveAvatarUrl(raw)` —— **空串 = 默认头像**；
  - 落点：`toAgentPublic()` / `getCurrentAgent()` / `mapMessageRow()` 三处都走 `resolveAvatarUrl()`；
    访客消息**不**带头像（只有 `sender_type==='agent'` 才解析）；
  - 后台「客服账号」→「选择头像」展开：预设缩略图 + `+` 自定义上传；
  - ⚠️ 头像是**根相对路径**，写进 DOM 必须 `withBase()`。
- **V1.8：预设头像升级为 15 个「角色」**（分男女 / 装扮 / 发型）
  - `PRESET_AVATARS` 元素结构变成 `{ url, label, labelEn }`；
    后台按 `locale === 'en' ? labelEn : label` 显示，**中英界面各一套名字**；
  - 资源：`public/avatars/avatar-01..15.png`（V1.7 的 `avatar-1..7.png` 已删除，
    **老库里若存了旧路径会 404** —— 生产核对过没有）；
  - 生成脚本 `scripts/generate-avatars.mjs` 是**参数化 SVG 绘图**（发型 / 服装 / 肤色 / 发色 / 胡须
    都是函数 + 预设表），改配色或加角色只需改脚本顶部的 `P` 数组；
    脚本会顺带在项目根目录输出 `.avatar-sheet.png` 拼图供人工核对（已 gitignore，不发布）；
  - ⚠️ sharp 是 Next 的**传递依赖**，脚本里做了 pnpm store 兜底查找；
  - ⚠️ SVG 必须闭合 `<g clip-path>`（不闭合 sharp 会报 XML parse error）。

---

## 11.6 知识库问答机器人（批次 F，已交付、已部署、已验收）

- 新表 `lc_kb_entries`（site_id / question / answer / keywords / category / is_active / sort_order）；
  后台新增「知识库问答」tab（`components/admin-kb-tab.tsx`）按站点增删改、启用/停用；API
  `GET/POST /api/admin/kb`、`PATCH/DELETE /api/admin/kb/[id]`。
- 站点配置在 `widget_config_json`（不需要迁移）：`botEnabled`（默认 **true**）、`botName`（默认「智能助手」）、
  `botFallback`（默认兜底文案）。默认即「新会话先由机器人接待」，后台可按站点关闭。
- `POST /api/chat/session` 创建新会话时会传 `botMode`：开启 → `status='bot'`；「离线留言 / 客服邀请」入口不传
  （强制 `queued`）。`lc_conversations.status` 因此多出 `bot`，`lc_messages.sender_type` 多出 `bot`
  （`lib/migrations.ts` 的 `SQL_MIGRATIONS` 扩的 ENUM，别再用普通列迁移）。
- 机器人会话里访客发消息：消息路由在 status=`bot` 时走 `lib/bot.ts`；`lib/bot-match.ts` 做
  「归一化问题包含 + 关键词 + 单/双字 Dice（阈值 0.55）」匹配，命中回 KB 答案；**答不出来才回 `botFallback`，
  并在这条回复的 `attachments` 里带一个 `handoff:true` 的动作按钮**（聊天页渲染为 `[data-testid="bot-handoff-link"]`）。
  机器人消息 `sender_type='bot'`：**不加人工未读、不发 desk SSE、不通知 IM、不跑分配 / 离线工单**。
  聊天页**不再有常驻的「转人工客服」按钮**（机器人条已移除）；只有兜底回复里才出现转人工链接。
- 转人工：兜底回复里的 `bot-handoff-link` 调 `POST /api/chat/conversations/[id]/handoff`；或访客发
  「转人工 / 人工客服 / 我要人工客服」等自动触发。`status bot → queued`、`unread_agent_count=GREATEST(...,1)`，
  写 `human_handoff_at`；在线时写系统消息「已为您转接人工客服，请稍候。」、推 desk `conversation.created`、
  通知 IM、跑一轮分配；站点离线则复用 `handleOfflineCapture` 建离线工单。**幂等**。
- **访客手动结束人工客服**：`POST /api/chat/conversations/[id]/resume-bot` → `status='bot'`、清负责人 / 队列、
  `unread_agent_count=0`，写系统消息「已结束人工客服，已切换回智能助手。」；聊天页人工模式条
  `[data-testid="human-mode-bar"]` 里的 `[data-testid="resume-bot"]` 调它（仅站点 `botEnabled` 时显示，
  queued/active/offline 都可结束；resolved 不显示）。**`human_handoff_at` 不清**，所以这类 bot 会话仍在
  desk「进行中」里（状态「机器人接待」），人工可以继续后台介入；客服回复 / 接单仍会把 `bot → active`。
- desk 的「进行中」= `queued|active|offline` **或** `status='bot' AND human_handoff_at IS NOT NULL`；
  纯 bot 会话（从未转人工）仍只在「全部」/ 搜索 / 访客档案里。`lib/repos/reports.ts` 已用 `c.status <> 'bot'` 排除机器人会话。
- 站点关闭 `botEnabled` 后：新会话直接 `queued` 走人工；已在 `bot` 的会话在访客下次进入 / 发消息时自动转人工。
- 机器人消息在消息流里是普通左侧气泡，meta 行带「机器人」小标签；`lib/bot.ts` 取名称 / 兜底：站点配置非空优先，否则用默认常量。
- `lc_conversations.human_handoff_at` 是列迁移 `20261218_conv_human_handoff_at`；不要删它（desk 的「进行中」过滤依赖）。

---

## 11.7 AI 模型回答（批次 G，已交付、已部署、已验收）

- 新表 `lc_site_ai_configs`（site_id PK / enabled / base_url / model / api_key_enc / system_prompt / timeout_sec）；
  API Key 用 `encryptSecret`（AES-256-GCM `v1:`）落库；`GET/PATCH /api/admin/ai` 只回 `hasApiKey`，**绝不回明文**，
  也不进 `widget_config_json`（公开 widget-config 不能带 Key）。后台在「知识库问答」tab 的
  `[data-testid="ai-config-card"]` 配置（`ai-enabled` / `ai-base-url` / `ai-model` / `ai-api-key` / `ai-clear-key` /
  `ai-timeout` / `ai-system-prompt` / `ai-save` / `ai-test`）。
- 字段：`enabled`（默认 false）、`baseUrl`（默认 `https://api.openai.com/v1`）、`model`（默认 `gpt-4o-mini`）、
  `systemPrompt`（空 = 默认模板，`{siteName}`/`{botName}` 占位）、`timeoutSec`（3–60，默认 20）。
  启用必须已有 Key；校验见 `lib/repos/ai-config.ts`。`POST /api/admin/ai/test` 用表单未保存值（空白 Key 回落已存 Key）测 `/chat/completions`。
- 运行时（`lib/ai.ts`）：OpenAI 兼容 `POST {baseUrl}/chat/completions`（base 已以 `/chat/completions` 结尾则原样用），
  `Authorization: Bearer <key>`；system = 自定义/默认提示词 + 当前站点启用知识库（最多 30 条 / 4000 字）+
  `如果无法根据以上信息可靠回答，请只回复：[[TRANSFER]]`；历史取最近 12 条（访客=user、bot/客服=assistant、跳过 system）。
- `lib/bot.ts` 的 `produceBotReply`：启用 AI → 调 AI；返回 `[[TRANSFER]]` → 继续走知识库关键词匹配 / 兜底 + 转人工附件；
  API 失败/超时/空内容/未配置 → 自动回退知识库关键词匹配，再不行回兜底 + `bot-handoff-link`。
  AI 正常回答 → 普通机器人消息（无转人工链接），仍走 `sender_type='bot'` 的免打扰规则。
- 只有站点 `botEnabled !== false` 且会话 `status='bot'` 才会用 AI；AI 配置不影响人工会话。
- 线上实测用 mock OpenAI 服务（`http://172.18.0.1:18999/v1`）：AI 回答、历史上下文、KB 作为 system 参考、
  `[[TRANSFER]]` 兜底+链接、上游 500 回退 KB、关闭 AI 后不再调接口、Key 加密/不回显/可清除、测试连接 401 报错无 Key。

---

## 11.8 V1.9（AI IP 每日限额 / 默认提示词弹窗 / 管理员昵称编辑）

- **AI 单 IP 每日限额**：`lc_site_ai_configs.daily_limit_per_ip`（迁移 `20261219_ai_daily_limit_per_ip`，默认 **50**，
  `0` = 不限制；后台 `ai-daily-limit`）。用量落新表 `lc_site_ai_ip_usage`（`site_id + ip + stat_date` 主键，
  `stat_date` 用 MySQL `CURDATE()`，即 +08 当天）。`lib/repos/ai-usage.ts` 的 `reserveAiIpQuota` 在调 AI 前用事务
  + 行锁原子占位，`produceBotReply` 在 AI 异常时 `releaseAiIpQuota` 回滚；**超限不动 AI，自动回退知识库匹配 / 兜底**。
  IP 来自 `X-Forwarded-For` 第一个（`clientIpFromHeaders`；nginx 用 `$proxy_add_x_forwarded_for` 追加）；拿不到时用 `unknown`。
- **默认提示词弹窗**：默认模板常量移到 `lib/ai-defaults.ts`（客户端可安全 import，别从 `lib/ai.ts` 引）。
  系统提示词 label 右侧 `ai-prompt-help` → 弹窗 `ai-prompt-modal` 展示系统默认提示词
  （`ai-prompt-textarea` / `ai-prompt-reset` / `ai-prompt-save`），可编辑后保存为站点自定义提示词；
  与默认模板完全一致时仍存空串（保留「留空 = 跟随默认」）。知识库和 `[[TRANSFER]]` 约定仍由系统自动追加。
- **客服昵称可编辑（含 owner 超级管理员 @admin）**：后台「客服账号」列表每行 `edit-agent-name-<id>` →
  `agent-name-input-<id>` 内联编辑 + `agent-name-save-<id>`；服务端 `updateAgent` 校验非空且 ≤64 字
  （`客服昵称不能为空` / `客服昵称不能超过 64 字`），owner 不再例外。

---

## 11.9 电商商品卡片显示尺寸与图片比例（已交付、已部署、已验收）

- 站点级配置（`widget_config_json`，**不用迁移**）：`widgetConfig.productCardSize = 'auto' | 'small' | 'medium' | 'large' | 'custom'`
  （默认 `auto`），`productCardWidth` 为 custom 宽度（160–440px，默认 280）。常量/归一化在
  `lib/product-card.ts`（客户端可安全 import），`lib/repos/sites.ts` 的 `parseWidgetConfig` 兜底归一化。
- 后台在「接入站点 → 站点详情 → 挂件外观」标签：`wa-product-card-size-<siteKey>`（`auto` / 160 / 200 / 240 / 自定义）、
  `wa-product-card-width-<siteKey>`、预览 `wa-preview-product-card-<siteKey>`；保存仍走
  `PATCH /api/admin/sites/[id]` 的 `widgetConfig`。商品卡片库 tab 顶部有入口提示。
- `ProductCardView` 新增 `size` / `customWidth` / `autoWidth` / `explicitWidth` / `defaultImageRatio` / `preview`；
  图片容器从固定 `h-32` 改为按图片比例渲染。聊天窗与工作台都按会话所属站点的配置渲染；
  desk 的 `/api/desk/conversations` 的 `sites` 已带 `productCardSize` / `productCardWidth` / `productCardImageRatio`。
- 自适应用**容器查询**：给 `/chat` 与 `/desk` 的消息滚动区加 `container-type: inline-size`，
  auto 宽度分别是 chat `min(calc(82cqw - 30px), 340px)`、desk 客服 `min(calc(75cqw - 59px), 340px)`、
  desk 访客 `min(calc(75cqw - 30px), 340px)`（减掉气泡 padding 28px 和边框 2px；desk 客服再减头像+间距 38px）。
  固定宽度仍用 `max-width:100%` 兜底，窄窗自动收缩。
- **图片比例（2026-12-19 追加）**：站点级 `widgetConfig.productCardImageRatio = 'auto' | '1:1' | '4:3' | '3:4' | '16:9'`
  （默认 `auto`，不用迁移）；单商品 `lc_products.image_ratio VARCHAR(16) NOT NULL DEFAULT ''`（迁移
  `20261219_product_image_ratio`，空串 = 跟随站点默认）。后台「挂件外观」`wa-product-image-ratio-<siteKey>`；
  商品库新增表单 `prod-image-ratio`，列表每行 `prod-image-ratio-<id>`，缩略图 `prod-image-<id>` 按生效比例预览。
- `ProductCardView` 的 `card.imageRatio`（单商品覆盖）优先于 `defaultImageRatio`（站点默认）。`auto` 用
  `w-full h-auto max-h-[420px] object-contain` 保留原图比例；固定比例用 `aspect-square` / `aspect-[4/3]` /
  `aspect-[3/4]` / `aspect-video` + `object-cover` 裁剪填充；图片容器带 `data-product-image-ratio`。
- 工作台商品选择器发送时把 `imageRatio` 透传到 productCard 附件，desk 消息接口按白名单落库。**旧消息没有该字段时
  回落到站点当前默认**；单商品改比例只影响之后发送的卡片，站点默认改比例会影响未单独覆盖的已有卡片。
- 卡片宽度验收实测：自定义 280 在 chat 宽 800 / desk 宽 1600 均为 280；auto 在 chat 800 为 340、392 为 265.19，
  desk 1600 为 340；自定义 200 在 chat 392 为 200。测试站点已清理。
- **卡片尺寸预设调整（2026-12-19 追加）**：固定预设 small/medium/large 由 200/240/300 改为 **160/200/240px**，
  后台下拉显示「小号 (160px) / 中号 (200px) / 大号 (240px)」；auto（340px）与 custom（160–440，默认 280）不变。
  线上临时站点 #19 实测 chat 宽 800 下三档实际宽度 160/200/240px，已清理；生产站点 #1 配置未变、会话 72/73 保留。
- 图片比例验收实测（2026-12-19，临时站点 #18 / 商品 #6，300×400 原图，已清理）：站点挂件外观由 4:3
  保存为 auto；商品库新增表单提供 6 个选项并默认跟随站点，行内下拉由「跟随站点」改为 1:1；chat 宽 800 /
  desk 宽 1600、卡片宽 280 下，4:3 实际高/宽 0.7500、auto 为 1.3333、1:1 为 1.0000，原图均 300×400。
  站点默认 4:3→auto 后旧卡片随之变化；新卡片按单品 1:1 渲染，消息附件分别记录未覆盖 / 1:1。
  生产站点 #1 配置未变、会话 72/73 保留。

---

## 11.10 AI 添加知识库（2026-12-19 追加、已交付、已部署、已验收）

- 后台「知识库问答 → 知识库条目」工具栏新增 `open-kb-ai-modal`「AI添加」；弹窗
  `kb-ai-modal`（标题同为「AI添加」）：`kb-ai-prompt`（默认提示词见常量）、`kb-ai-submit`、`kb-ai-result`、`kb-ai-error`。
  默认提示词 =「我的网站是***，请读取网站信息帮我生成客服用的问答知识库，用于AI机器人给客户解答」，
  用户把 `***` 替换成网站地址；提交后自动读取网站、生成并写入，结果区显示生成/新增/跳过重复/无效/页数。
- 共享常量 `lib/kb-ai-shared.ts`（客户端可安全 import）：`AI_KB_MAX_ENTRIES_PER_RUN=100`、
  `AI_KB_PROMPT_MAX_LEN=4000`、`DEFAULT_AI_KB_PROMPT`。改上限时 UI 文案和接口会一起变。
- 接口 `POST /api/admin/kb/ai-generate`（`requireAdmin`）请求 `{ siteId, prompt }`，返回
  `{ result: { generated, created, duplicates, invalid, limited, pages, websiteUrl } }`；
  **不新增数据库表/迁移**。只要站点已配置 AI API Key 即可调用（不要求「启用 AI 模型回答」为 true）。
- 网站读取 `lib/website-content.ts`：从提示词中解析第一个 URL（支持 `https://`、`www.`、裸域名，
  会去掉中文标点和尾随句号）；只允许 http/https；读取首页 + 最多 3 个同域名页面（优先 about/help/faq/
  product/pricing/contact 等，跳过登录/购物车/后台/文件链接），每页 7s 超时、2MB HTML 上限，提取正文时
  去掉 script/style/nav/footer 等噪音，单页最多 5000 字、总计最多 18000 字。**这是服务端静态抓取，不执行 JS**，
  纯前端渲染的站点可能拿不到正文。
- AI 生成 `lib/kb-ai.ts`：使用站点现有 OpenAI 兼容配置（`getSiteAiConfigRuntime`），但用独立的「知识库编辑」
  系统提示词，要求输出严格 JSON 数组（`question/answer/keywords/category`），最多 100 条；
  用户消息带网站正文和已有问题列表，且说明「禁止重复」。`callChatCompletion` 已从 `lib/ai.ts` 导出复用。
- 判重：问题/答案都做 `NFKC + 小写 + 去空白/标点/符号` 归一化；问题归一化后完全相同、问题长度 ≥8 且互相包含、
  答案归一化后完全相同都算重复；已有条目 + 本次生成批次内都会判重。重复跳过并计入 `duplicates`；
  空问题/空答案或写入失败计入 `invalid`。AI 返回 >100 条时只处理前 100 条并令 `limited=true`。
- 验收（2026-12-19，临时站点 #20 + 本地 mock 网站/AI，已清理）：35 项全过。覆盖网站正文进入 AI 请求、
  已有问题/答案判重（3 条 → 新增 1、跳过 2）、105 条截断为 100、默认提示词、UI 弹窗提交与列表刷新；
  生产站点 #1 知识库仍 2 条、会话 72/73 保留。
- 超时（2026-12-19 晚修复）：知识库生成使用独立的 240 秒 AI 超时（`lib/kb-ai.ts` 的 `AI_KB_AI_TIMEOUT_SEC`），
  不再沿用站点聊天的 3–60 秒 `timeoutSec`；`callChatCompletion` 的超时现在覆盖响应体读取
  （之前收到响应头就 `clearTimeout`，慢响应/流式响应可能挂住）。
- 2026-12-19 晚复核（临时站点 #22 + mock AI 延迟 15 秒、站点聊天超时设为 10 秒）：API 生成 2 条耗时 15.0s 成功，
  UI 同流程生成 2 条并刷新列表；临时站点已清理，生产站点 #1 知识库仍 2 条。

---

## 11.11 知识库条目 / 商品卡片库批量删除（2026-12-19 追加、已交付、已部署、已验收）

- 接口（均 `requireAdmin`）：`POST /api/admin/kb/bulk-delete` 和 `POST /api/admin/products/bulk-delete`，
  请求 `{ ids: number[] }`，响应 `{ deleted }`（`affectedRows`，不是选中数）。
  空数组 / 缺省 → 400 `请选择要删除的知识库条目` / `请选择要删除的商品`；非法 ID → 400 `无效的 ID`；
  一次最多 1000 项 → 400 `一次最多删除 1000 项`。仓库层 `deleteKbEntries` / `deleteProducts`
  用单条 `DELETE ... WHERE id IN (...)`，选中的 ID 会先去重再删除。
- UI：知识库条目列表和商品卡片库顶部都新增全选复选框、`已选 {n} 项` 计数和「批量删除」按钮；
  每行 / 每张卡片有独立复选框。确认文案 `确定删除选中的 {n} 条知识库条目？` /
  `确定删除选中的 {n} 个商品？`，成功后提示 `已删除 {n} 条知识库条目` / `已删除 {n} 个商品`，并清空选择。
  切换站点、列表刷新、单项删除后会自动剔除已不存在的选中 ID；全选支持部分选中的 `indeterminate` 状态。
- testid：知识库 `kb-select-all` / `kb-select-<id>` / `kb-selected-count` / `kb-bulk-delete`；
  商品库 `prod-select-all` / `prod-select-<id>` / `prod-selected-count` / `prod-bulk-delete`，商品卡片根 `prod-card-<id>`。
- 验收（2026-12-19，临时站点 #23 + 临时商品 #7 / #8，已清理）：23 项全过。覆盖空 ID 校验、全选、取消生产商品选择、
  确认文案、列表清空、数据库删除、选择状态清空、生产商品保留、页面无运行时错误和临时站点清理。
  批量删除验收时生产站点 #1 实际已有 47 条知识库条目、1 个商品，均保持不变；会话 72/73 未触碰。

---

## 12. 前端页面与 testid

- `/chat`（访客）：`offline-banner` `open-offline-form` `offline-content` `offline-name` `offline-phone`
  `offline-email` `offline-submit` `offline-ticket`；提交时带 header `X-Visitor-Token`。
- 批次 F 机器人 UI：兜底回复里的转人工链接 `bot-handoff-link`；人工模式条 `human-mode-bar` + `resume-bot`
  （结束人工客服回机器人）。**没有**常驻的 `bot-mode-bar` / `handoff-to-human`（转人工按钮只在兜底回复里出现）。
- 知识库问答 tab 的 AI 卡片：`ai-config-card` `ai-enabled` `ai-base-url` `ai-model` `ai-api-key` `ai-clear-key`
  `ai-timeout` `ai-system-prompt` `ai-save` `ai-test`；V1.9 新增 `ai-daily-limit`、提示词弹窗
  `ai-prompt-help` / `ai-prompt-modal` / `ai-prompt-textarea` / `ai-prompt-reset` / `ai-prompt-save`。
- 知识库「AI添加」：`open-kb-ai-modal` / `kb-ai-modal` / `kb-ai-prompt` / `kb-ai-submit` /
  `kb-ai-result` / `kb-ai-error`；默认提示词含 `***`，验收时要替换成可访问的网站 URL。
- 批量删除：知识库 `kb-select-all` / `kb-select-<id>` / `kb-selected-count` / `kb-bulk-delete`；
  商品库 `prod-select-all` / `prod-select-<id>` / `prod-selected-count` / `prod-bulk-delete`，
  商品卡片根节点 `prod-card-<id>`。
- `/admin`「客服账号」行：`agent-name-<id>` / `edit-agent-name-<id>` / `agent-name-input-<id>` / `agent-name-save-<id>`。
- `/admin`：tab `channels | sites | agents | canned | triggers | products | kb`，**默认 `channels`**；主内容区为
  `max-w-6xl mx-auto`（2026-12-19 晚按用户要求改回；`data-testid="admin-content"`），各列表页的新增表单改为按钮弹出
  `AdminModal`（`components/admin-modal.tsx`，支持 Esc / 点击遮罩关闭）。营业时间编辑器在「接入站点 → 营业时间」标签里，
  验收先点 `getByRole('button', { name: /接入站点/ })`，再点 `site-tab-<siteKey>-hours`；`business-hours-<siteKey>`
  `bh-enabled-<siteKey>` `bh-timezone-<siteKey>` `bh-day-<key>-<siteKey>` `bh-start-<key>-<siteKey>`
  `bh-end-<key>-<siteKey>` `bh-save-<siteKey>`。**新建站点表单不带 `businessHours`**。
- 站点详情标签：`site-tabs-<siteKey>` / `site-tab-<siteKey>-overview|widget|prechat|hours|embed`；`基本信息` 含密钥、
  通道绑定与分配策略，`挂件外观` / `聊前表单与 FAQ` 默认展开编辑器，`营业时间`、`接入代码`（嵌入代码 + SDK 示例）。
  添加弹窗 testid：`open-channel-modal` / `channel-modal`、`open-site-modal` / `site-modal`、`open-agent-modal` /
  `agent-modal`、`open-canned-modal` / `canned-modal`、`open-tag-modal` / `tag-modal`、`open-trigger-modal` /
  `trigger-modal`、`open-product-modal` / `product-modal`、`open-kb-modal` / `kb-modal`。商品库 / KB 的新增、编辑表单
  现在都在弹窗里，验收脚本要先点对应 open 按钮。
- 商品卡片：`wa-product-card-size-<siteKey>` / `wa-product-card-width-<siteKey>` / `wa-product-image-ratio-<siteKey>` /
  `wa-preview-product-card-<siteKey>`；商品库 `prod-image-ratio` / `prod-image-ratio-<id>` / `prod-image-<id>`。
- `/desk`：左侧「工单」入口 + 会话头部「转工单」按钮；`open-tickets` `ticket-row-<ticketNo>`
  `ticket-open-conversation` `ticket-status-select` `ticket-priority-select` `ticket-assignee-select`
  `ticket-note-input` `ticket-note-submit` `ticket-count-all` `ticket-count-open` `convert-to-ticket`。
  工单面板根节点是 `div[role="dialog"][aria-label="工单"]`，关闭按钮 `aria-label="关闭工单面板"`。
- 工作台顶栏实时状态徽章内已有一个 `span` 圆点（连接绿 / 重连黄），文案只写「实时已连接」/「重连中…」；
  **不要**再在翻译 key 里加 `●` / `○`，否则会出现两个点（2026-12-19 晚已按用户要求去掉多余字符）。
- 后台 `PATCH /api/admin/sites/[id]` 用**显式字段列表**（不要 `...body` 展开），`businessHours` 走 `validateBusinessHours`。
- ⚠️ **限宽只能套一层百分比**：`/chat` 的消息列 `flex flex-col max-w-[82%]` 的宽度是「内容决定」的，
  气泡上再写一层 `max-w-[82%]` 会按 0.82×0.82 二次压缩 —— 4 个汉字的气泡被压成 2 行（已踩过，现气泡用
  `max-w-full`，限宽只留外层）。同理 `/desk` 用 `w-full` 外层 + 气泡单层 `max-w-[75%]`，别再加。
- ⚠️ `/chat` 输入框是 `rows={1}` 的单行高度，**placeholder 必须能一行放下**（中文 ≤ 8 字、英文 ≤ ~15 字符，
  窄屏 320px 时输入区只剩 ~110px）：完整提示放 `title`；长 placeholder 会被裁掉半截（已踩过）。
- ⚠️ `/chat` 发送消息时要在**发请求前立即清空输入框**（AI / 机器人回复可能要数秒）；成功后**不要**再 `setText('')`，
  否则会抹掉等待期间新输入的内容。发送失败时只在输入框仍为空才恢复原草稿（`draftBeforeSend`）；`reportTyping('')`
  也跟着立即调用，避免工作台长时间显示旧的「正在输入」。
- **挂件「显示页面」规则**：`lc_sites.widget_config_json.displayRules = { mode: 'all' | 'include' | 'exclude', patterns: string[] }`
  （默认 `all`，不用迁移）。后台在「接入站点 → 挂件外观」里编辑（`wa-display-mode-<siteKey>` /
  `wa-display-patterns-<siteKey>`），保存走现有 `PATCH /api/admin/sites/[id]` 的 `widgetConfig`，
  校验文案：`显示页面规则格式不正确` / `无效的显示页面模式` / `页面匹配规则不能超过 50 条` /
  `请填写页面匹配规则` / `页面匹配规则单条不能超过 255 个字符`。
  `patterns` 与触发器 `page_match` **同语义**（`*` 通配、整串匹配 pathname 或完整 href、忽略大小写）。
  `widget.js` 拿到规则前**先隐藏**（避免排除页闪现），1.5s 超时/接口失败 fail-open；
  SPA 路由重算复用已包的 `history.pushState/replaceState` + `popstate`；已打开的聊天窗口随根节点一起隐藏、
  iframe 不销毁。宿主可用 `window.WaaChat.hide()/show()/auto()/setVisible()` 覆盖站点规则（`auto()` 恢复按规则）。
  ⚠️ 规则**只控制悬浮入口**；要「完全不加载 / 不上报 presence」的页面，必须接入站自己不注入 `widget.js`。
- **挂件悬浮图标**：`widgetConfig.launcherSize = 'small' | 'medium' | 'large'`（34 / 44 / 54px，默认 medium）；
  后台在「挂件外观」里选（`wa-launcher-size-<siteKey>`），预览按 2/3 缩放（`wa-preview-launcher-<siteKey>`）。
  `widget.js` 在聊天窗口打开时**隐藏悬浮按钮**（`applyLauncherStyle` 里 `display:none`），并在根节点写
  `data-open="1"`（关闭时移除）—— 宿主自加的角标（如 waayun 的「×」）要跟着隐藏就靠它；聊天的关闭走聊天窗头部按钮。
  未读红点有 `id="waachat-widget-badge"`（waayun 把「×」挪到右上角后，用 CSS 把红点改到左上角）。
- 消息行头像用 `items-start`，与「昵称 · 时间」行顶部对齐（`/chat` 与 `/desk` 都是）；别改回 `items-end`
  （会贴到气泡底部，看起来和昵称不在同一行）。

---

## 13. 验收脚本约定（每个批次都写一个 `/tmp/verify-bN.mjs`）

- `BASE = process.env.BASE_URL || 'https://www.waayun.com/waachat'`；**默认打线上**。
- ⚠️ **V1.6 起页面会按 `Accept-Language` 自动选语言**：Playwright 默认 `en-US` → 页面渲染英文，
  按中文文案断言会全挂。**每个 context 都要显式 `locale: 'zh-CN'`**。
- ⚠️ `getByRole('button', { name: 'EN' })` 在 dev 模式会同时命中 Next devtools 按钮（"Op**en**" 含 en）
  → 用 `{ name: 'EN', exact: true }`。
- `api(path, opts)` 统一带 `waachat_sid`（`POST /api/auth/login` 拿）；登录账号见运维记录。
- DB 用 `execSync`（ESM 里 `import { execSync } from 'node:child_process'`，**不要 `require`**）。
- **自建自清**：记录 `createdTicketIds/createdConvIds/createdVisitorIds`，`cleanup()` 幂等并注册在
  `process.on('exit')`；**同时在 `main().catch` 里 `cleanup(); process.exit(1)`，末尾
  `process.exit(process.exitCode || 0)`** —— 否则浏览器没关时 node 挂住、`exit` 钩子不跑（踩过）。
- 浏览器收尾用 `Promise.race([browser.close(), 10000ms])`。
- 断言用**相对基线的增量**，不要写死绝对数量。
- 营业时间用**确定性配置**强制离线（`enabled:true` + 只开周一 `00:00–00:01`），与当前时刻无关；
  验完把 `lc_sites.business_hours_json` 置回 `NULL`。
- **headless Chromium 的 `Notification.permission === 'denied'`** → 测桌面通知要自己 stub `window.Notification`。
- ⚠️ 本环境 `read_image` 不可用 → **不要截图看图**，用 Playwright 断言代替。
- `pkill -f <pattern>` 会杀掉自己所在的 shell（pattern 命中命令行）→ 用 `pkill -9 -f "[c]hrome-headless-shell"` 或按 PID 杀。
- MySQL JSON 会规范化空格（`"enabled": true`）→ 断言 JSON 列用 `JSON_EXTRACT(col, '$.enabled')`，别用字符串正则。
- 大文件读取会被截断 → 用窄 `read`（`offset`/`limit`）。
- 删除任何数据前**先确认解析出的绝对路径 / ID**，不要对未核对的计算结果执行删除。

---

## 14. 已知待办 / 运维提醒

- **钉钉群内 `@机器人 #单号 回复`** 需要企业应用机器人**已被拉进该群**；开启加签时还需补签名密钥。
- **生产发信**：`.env.local` 目前**没有** SMTP 变量（`GET /api/desk/mail` 会返回 `configured:false`），
  上线邮件功能要补真实 `SMTP_HOST/PORT/SECURE/USER/PASS/FROM`（内网自签 relay 可设
  `SMTP_TLS_REJECT_UNAUTHORIZED=false`）。
- 手机端工作台 / PWA **未做**（用户明确没选）；后续如做，优先复用现有 SSE + API，不要引入新状态源。
- `lc_agent_sites` 表目前未被使用（客服-站点授权还没做）。
- 通道侧：钉钉 Stream / Telegram Long Polling / Slack Socket Mode 都由 `ChannelPool` 在进程内维持，
  **容器重建会短暂断连并自动重连**；多副本部署前要先确认这些长连接的状态归属。
- **主站 `/root/app-waayun-web/.env.local` 的 `WAACHAT_BASE_URL` 还是 `https://www.waayun.com/kf`**：
  现在靠 nginx 的 301 兼容工作正常；主站下次部署时顺手改成 `https://www.waayun.com/waachat` 即可。
- **生产没有 `data/install.json`**（走环境变量）；`/setup` 因已有管理员而关闭 —— 这是正常的。
- `lc_sites.allowed_origins` 目前**只存不校验**（`corsHeaders()` 直接回显请求 Origin），
  多租户公开部署前建议补白名单校验。
