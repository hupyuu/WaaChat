# WaaChat

开源多租户实时客服中心（对标 LiveChat 核心工作台体验）+ **5 大 IM 通道插件化热连接池**（钉钉 / 企业微信 / Telegram / 飞书 / Slack）。

## 核心特性

- **完全独立、可迁移**：独立数据库与独立管理后台（`/admin`），不依赖任何业务站代码；支持同机复用 MySQL/Redis 或跨服务器独立部署。
- **多站点多租户**：单个 WaaChat 实例可同时接入多个网站（`siteKey` + `siteSecret`），支持多站共用 1 个机器人、每站独立机器人、或 1 站同时绑定多个 IM 通道。
- **5 大 IM 通道统一抽象（`ChannelPool`）**：
  - **钉钉（DingTalk）**：Stream 长连接（免公网回调）+ 群 Webhook（加签）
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
