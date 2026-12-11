# WaaChat

开源多租户实时客服中心（对标 LiveChat 核心工作台体验）+ **5 大 IM 通道插件化热连接池**（钉钉 / 企业微信 / Telegram / 飞书 / Slack）。

## 核心特性

- **完全独立、可迁移**：独立数据库与独立管理后台（`/admin`），不依赖任何业务站代码；支持同机复用 MySQL/Redis 或跨服务器独立部署。
- **多站点多租户**：单个 WaaChat 实例可同时接入多个网站（`siteKey` + `siteSecret`），支持多站共用 1 个机器人、每站独立机器人、或 1 站同时绑定多个 IM 通道。
- **5 大 IM 通道统一抽象（`ChannelPool`）**：
  - **钉钉（DingTalk）**：Stream 长连接（免公网回调）+ 群 Webhook（加签）+ **机器人单聊推送（免群 Webhook）**
  - **企业微信（WeCom）**：自建应用 AES 加密回调（单聊免 `@机器人`）+ 群 Webhook
  - **Telegram**：Long Polling 长轮询 / Webhook + 支持自定义 API 反代地址 + 引用/Topic 回复路由
  - **飞书 / Lark**：事件回调（支持加密 & 话题回复）+ 应用消息 / 群 Webhook
  - **Slack**：Socket Mode 长连接（免公网回调）+ Events API + 线程回复
- **多站点三栏实时工作台（`/desk`）**：全局 SSE 秒级推送、站点色标、抢单/转接、内部备注、`Ctrl+V` 粘贴截图、`/` 快捷话术、会话标签、右侧 **Context Webhook** 动态业务卡片。
- **轻量访客端（`/chat` + `/widget.js`）**：零依赖悬浮气泡、iframe 隔离、无状态 JWT 透传登录态、已读回执、5 星满意度评价（CSAT）。

## 快速接入（业务站）

### 1. 前端悬浮气泡

```html
<script
  src="http://你的WaaChat地址:3003/widget.js"
  data-site="waayun"
  data-token="可选_HS256_JWT"
  defer
></script>
```

### 2. JWT 用户身份透传（可选）

使用后台生成的 `siteSecret` 以 `HS256` 签发：

```json
{
  "sub": "user_1001",
  "name": "张三",
  "phone": "138****1234",
  "email": "user@example.com",
  "meta": { "plan": "VIP" }
}
```

### 3. Context Webhook（右侧业务卡片，可选）

WaaChat 在客服打开会话时向站点配置的 `contextWebhookUrl` 发送 `POST` 请求（带 `X-WaaChat-Timestamp` 与 `X-WaaChat-Signature = HMAC_SHA256(ts + "." + body, siteSecret)`），返回：

```json
{
  "sections": [
    {
      "title": "云手机设备",
      "items": [{ "label": "SN-001", "value": "运行中 · 剩12天" }]
    }
  ]
}
```

## 本地部署

```bash
cp .env.example .env.local
# 填写 MySQL / Redis / MASTER_KEY / SESSION_SECRET
bash scripts/deploy.sh
```

首次启动后访问 `http://<服务器IP>:3003/setup` 创建首个超级管理员账号。

## 反向代理子路径部署（如 `https://example.com/kf/`）

设置 `NEXT_PUBLIC_BASE_PATH=/kf` + `APP_URL=https://example.com/kf` 即可，**无需独立域名**：

- Next 的 `basePath` 会自动给 `next/link`、`router.push`、`redirect()`、`/_next/*` 加前缀；
  用户自己写的 `fetch('/api/...')`、`new EventSource('/api/...')`、`<img src="/api/uploads/...">`
  由根布局里的内联引导脚本 + `withBase()` 统一补前缀；
- `public/widget.js` 会按自身 `src` 自动推导站点根路径（也可用 `data-base-url` 显式覆盖），
  因此业务站只要写 `<script src="https://example.com/kf/widget.js" data-site="xxx">` 即可；
- nginx 侧 `location ^~ /kf/ { proxy_pass http://waachat:3003; }`（**不要**在 `proxy_pass` 末尾加 `/`，
  路径原样透传），并保留 `proxy_buffering off` + `Upgrade/Connection` 头（SSE 与 WebSocket 需要）；
- ⚠️ nginx 的 `location` 级 `add_header` 会**丢弃** server 级继承的所有 `add_header`，
  需要的头要在 location 里重写一遍。

## 历史搜索 / 访客档案 / 聊天记录导出（V1.5 批次 6）

工作台（`/desk`）提供：

| 功能 | 接口 | 说明 |
|---|---|---|
| 历史搜索 | `GET /api/desk/search?q=&siteId=&status=&assigned=&from=&to=&internal=&limit=` | 全文检索聊天内容（默认最近 90 天，最长 366 天）；撤回的消息不参与检索；内部备注默认参与（`internal=0` 可排除），界面上有「内部」角标 |
| 访客档案 | `GET / PATCH /api/desk/visitors/:id` | 资料（姓名 / 邮箱 / 手机 / 备注，可编辑）+ 统计 + 历史会话 + 最近访问与浏览轨迹 |
| 聊天记录导出 | `GET /api/desk/conversations/:id/export?format=txt\|csv\|html&internal=0\|1` | `internal` 默认 **0**（给访客看的版本，不含内部备注）；撤回的消息显示「消息已撤回」 |
| 邮件发送 | `POST /api/desk/conversations/:id/export/email` | 正文 = HTML 聊天记录，附件 = TXT / CSV；默认不含内部备注；发送成功后自动写一条**内部备注**留痕 |
| 邮件状态 | `GET /api/desk/mail` | `{ configured, host, port, secure, from, auth }`，未配置时前端会禁用「发送邮件」 |

发信走 SMTP，配置下列环境变量后重启容器即可（未配置 `SMTP_HOST` 时接口返回 400「邮件服务未配置」）：

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=465            # 465 = 隐式 TLS（需 SMTP_SECURE=true）；587 = STARTTLS
SMTP_SECURE=true
SMTP_USER=notice@example.com
SMTP_PASS=***
SMTP_FROM="WaaChat <notice@example.com>"
SMTP_TLS_REJECT_UNAUTHORIZED=true   # 内网自签 relay 可设 false
```

## 钉钉通知怎么送达客服

WaaChat 的钉钉通道用 **Stream 长连接**接收消息（客服在钉钉里 `@机器人 #单号 回复内容` 即可写回工作台），
通知出口支持三种方式，可同时配置：

| 方式 | 配置项 | 说明 |
|---|---|---|
| 群自定义机器人 Webhook | `webhookUrl` + `webhookSecret`（SEC 加签） | 在钉钉群「智能群助手」里添加自定义机器人后复制 |
| 机器人单聊推送 | `notifyUserIds`（逗号分隔的钉钉 UserID） | 走 `oToMessages/batchSend`，**不需要群 Webhook** |
| 自动登记 | —— | 客服第一次在钉钉里 `@机器人 #任意单号 内容` 时，其 UserID 会自动写入 `notifyUserIds` |

若三者都没有配置，新会话不会推送到钉钉（工作台仍会实时收到），后台日志会打印
`[waachat] notify failed channel#N(dingtalk) …`。

> 提示：机器人单聊推送要求应用具备「机器人」能力；`userIds` 为企业内成员的 UserID
> （不是手机号）。通讯录搜索接口需要额外开通 `qyapi_addresslist_search` 权限，本项目不依赖它。
