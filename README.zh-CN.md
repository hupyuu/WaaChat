# WaaChat

[English](README.md) | **简体中文**

多租户实时客服中心（源码开放，适用于电商独立站、产品、公司门户类网站，一次部署管理多站）+ **5 大 IM 通道插件化热连接池**（钉钉 / 企业微信 / Telegram / 飞书 / Slack）+ **知识库 / AI 客服机器人**。

> **许可提示**：个人学习、非商业使用与 Fork 免费，但任何复制、修改、分发和公开部署都必须保留版权声明并注明来源；公司 / 组织商用、SaaS、客户交付等需另行获取商业授权。商业授权与定制合作：<https://www.hupyuu.com>。完整条款见 [LICENSE](LICENSE)。

## 核心特性

- **完全独立、可迁移**：独立数据库与独立管理后台（`/admin`），不依赖任何业务站代码；支持同机复用 MySQL/Redis 或跨服务器独立部署。
- **一次性安装向导**：第一次打开 `/setup`，点几下就能把**数据库 / Redis / Docker 容器名 / 端口 / 子路径**配好，并直接生成可用的 `docker-compose.yml` 与 `.env`。
- **多站点多租户**：单个 WaaChat 实例可同时接入多个网站（`siteKey` + `siteSecret`），支持多站共用 1 个机器人、每站独立机器人、或 1 站同时绑定多个 IM 通道。
- **知识库问答 + AI 客服**：后台按站点维护知识库；机器人结合知识库与可选 AI 模型接待，答不了自动转人工。支持从网站内容 AI 生成知识库、站点级 OpenAI 兼容模型、自定义提示词和单 IP 每日限额。
- **电商商品卡片库**：后台维护站点级或通用商品（图片 / 价格 / 链接 / 适用站点 / 单商品图片比例），客服在工作台可一键发送商品卡片。
- **批量删除**：知识库条目和商品卡片库都支持逐项勾选、全选和批量删除（每次最多 1000 项，带二次确认）。
- **5 大 IM 通道统一抽象（`ChannelPool`）**：
  - **钉钉（DingTalk）**：Stream 长连接（免公网回调）+ 群 Webhook（加签）+ **机器人单聊推送（免群 Webhook）**
  - **企业微信（WeCom）**：自建应用 AES 加密回调（单聊免 `@机器人`）+ 群 Webhook
  - **Telegram**：Long Polling 长轮询 / Webhook + 支持自定义 API 反代地址 + 引用/Topic 回复路由
  - **飞书 / Lark**：事件回调（支持加密 & 话题回复）+ 应用消息 / 群 Webhook
  - **Slack**：Socket Mode 长连接（免公网回调）+ Events API + 线程回复
- **多站点三栏实时工作台（`/desk`）**：全局 SSE 秒级推送、站点色标、抢单/转接、内部备注、`Ctrl+V` 粘贴截图、`/` 快捷话术、会话标签、右侧 **Context Webhook** 动态业务卡片（**支持图片**）。
- **轻量访客端（`/chat` + `/widget.js`）**：零依赖悬浮气泡、iframe 隔离、无状态 JWT 透传登录态、已读回执、5 星满意度评价（CSAT）。
- **客服头像**：后台可上传头像、单独控制「是否显示客服头像」并配置显示大小；工作台与访客侧同步生效。
- **机器人头像**：按站点设置机器人头像，默认使用 `public/waabot-128.webp`，内置 5 个机器人预设、支持自定义上传并配置显示大小；访客聊天窗与工作台同步显示。
- **中英双语**：内置轻量 i18n（无第三方库），按 cookie / `Accept-Language` 自动选择，右上角可一键切换。

---

## 一、首次安装（推荐：安装向导）

```bash
# 依赖：Node.js 22 + pnpm 11（构建需要）、Docker / Docker Compose、MySQL 8+、Redis 7+
git clone <repo> waachat && cd waachat
cp .env.example .env.local          # 先填好 MySQL / Redis 连接，或稍后在安装向导中写入 data/install.json
pnpm install && pnpm build           # 当前 Dockerfile 复用本地生成的 .next/standalone 产物
docker network create app-network 2>/dev/null || true
docker compose up -d --build
```

浏览器打开 `http://<服务器IP>:3003/setup`，按向导走 5 步：

| 步骤 | 内容 |
|---|---|
| 1 · 环境检查 | Node 版本 / 是否在容器内 / 数据目录是否可写 / 当前端口 |
| 2 · 数据库 | MySQL 地址、端口、**库名**、用户、密码、时区 → **测试连接并自动建库建表** |
| 3 · Redis | 地址、端口、密码、**键前缀** → 测试连接 |
| 4 · 部署参数 | **Docker 容器名**、宿主机端口、**子路径前缀**、对外访问地址 |
| 5 · 管理员 | 首个超级管理员账号 + 密钥（留空自动生成） |

向导结束后会给出 4 个**可直接使用**的部署文件（可复制 / 下载）：

- `docker-compose.yml` —— MySQL + Redis + WaaChat 一键编排（容器名、端口按你填的生成）
- `.env` —— 环境变量（数据库 / Redis / 密钥 / 子路径）
- `nginx.conf.example` —— 反代示例（含 SSE 必需的 `proxy_buffering off`）
- `README-INSTALL.md` —— 部署说明

### 安装配置存在哪？

向导把连接参数与密钥写到 **`<数据目录>/install.json`**（默认 `process.cwd()/data/install.json`，容器内 `/app/data/install.json`，权限 600）。

**优先级：`install.json` > 环境变量 > 默认值。** 所以「先跑起来再向导配置」是成立的：环境变量没配好也不影响向导工作，向导写完后进程内重建连接池即刻生效，**不需要重启容器**。

> ⚠️ 数据库**必须先存在**（应用只建表不建库），但向导的「测试连接」按钮会帮你把库建出来。

---

## 二、接入自己的网站（业务站）

### 1. 前端悬浮气泡

```html
<script
  src="http://你的WaaChat地址:3003/widget.js"
  data-site="你的siteKey"
  data-token="可选_HS256_JWT"
  defer
></script>
```

- `data-site`：**必填**，后台「接入站点」里创建站点时拿到的 siteKey；
- `data-token`：可选，带上后访客是「已登录用户」身份（见下）；
- `data-color` / `data-position=left|right` / `data-base-url`：可选；
- widget.js 会**从自身 src 自动推导部署根地址**（`https://x.com/waachat/widget.js` → `https://x.com/waachat`），子路径部署无需额外配置；
- iframe 是**懒加载**的：访客第一次点开才建会话，只逛页面不会在工作台产生排队会话。

### 2. JWT 用户身份透传（可选但强烈建议）

用后台生成的 `siteSecret` 以 `HS256` 签发：

```json
{
  "sub": "user_1001",
  "name": "张三",
  "phone": "138****1234",
  "email": "user@example.com",
  "meta": { "plan": "VIP" }
}
```

`sub` 是业务侧用户 ID，工作台右侧会显示成「业务 UID」，Context Webhook 也会收到它。

### 3. Context Webhook（右侧业务卡片，可选）

WaaChat 在客服打开会话时向站点配置的 `contextWebhookUrl` 发送 `POST`：

- 请求头：`X-WaaChat-Timestamp` + `X-WaaChat-Signature = HMAC_SHA256(ts + "." + body, siteSecret)`
- 请求体：`{ siteKey, externalUserId, visitorName, email, phone }`
- 超时 4 秒；失败 / 格式不对 → 静默不显示卡片（不影响聊天）

返回：

```json
{
  "sections": [
    {
      "title": "我的订单",
      "image": "https://cdn.example.com/orders.png",
      "items": [
        { "label": "SN-001", "value": "运行中 · 剩 12 天", "badge": "ok",
          "image": "https://cdn.example.com/device.png", "imageShape": "circle",
          "href": "https://example.com/orders/SN-001" }
      ]
    }
  ]
}
```

- `title`：**分组标题**，WaaChat 完全不理解业务语义，返回什么就显示什么（云手机设备 / 最近订单 / 我的订单 / 会员等级…都是站点自己的事）；
- `items[].image`：**可选图片**（绝对 http(s) 地址，或 WaaChat 自己的 `/api/uploads/...`）；
- `items[].imageShape`：`circle`（圆形头像）/ `rounded`（默认）/ `square`；
- `items[].href`：可选点击链接；
- `items[].badge`：`ok` / `warn` / `error` / `info`，渲染成彩色小标签；
- 最多 8 个 section；只放行 `http(s)` 与根相对地址（挡掉 `javascript:` / `data:`）。

> **不配 `contextWebhookUrl` 也完全没问题**：右栏就只剩「访客信息 / 会话标签 / 快捷话术」，干净通用。

---

## 三、部署

### 依赖

- Node.js 22 + pnpm 11（本地构建 `.next` 时需要）
- Docker / Docker Compose
- MySQL 8+ 与 Redis 7+（可使用外部服务，也可使用安装向导生成的完整编排）

> 当前仓库的 `Dockerfile` 直接复用本地构建好的 `.next/standalone`，不会在镜像内执行 `next build`。首次部署请先执行 `pnpm install && pnpm build`。仓库自带的 `docker-compose.yml` 是单容器示例，默认使用外部 Docker 网络 `app-network`，并假定 MySQL / Redis 已在同一网络，或可通过 `.env.local` 中的地址访问。

### 启动

```bash
cp .env.example .env.local   # 填写 MySQL / Redis 连接；可稍后在安装向导中覆盖
pnpm install && pnpm build
docker network create app-network 2>/dev/null || true
docker compose up -d --build
```

如果 MySQL / Redis 跑在宿主机，请把 `MYSQL_HOST` / `REDIS_HOST` 改成容器可达的地址（Linux 可用 Docker 网关地址）。首次启动后打开 `http://<服务器IP>:3003/setup`，按向导完成数据库、Redis、子路径和管理员配置；向导会生成一份自带 MySQL + Redis 的完整 `docker-compose.yml`、`.env`、`nginx.conf.example` 与部署说明。

- 本地开发：`pnpm dev`（默认端口 `3003`）。
- 健康检查：`http://127.0.0.1:3003/api/health`；使用子路径时加上前缀，例如 `/waachat/api/health`。
- 容器重建后，`data/` 会保留上传文件与 `install.json`，请勿把它提交到 Git。

### 子路径部署（如 `https://example.com/waachat/`）

设置 `NEXT_PUBLIC_BASE_PATH=/waachat` + `APP_URL=https://example.com/waachat` 即可，**无需独立域名**：

- Next 的 `basePath` 会自动给 `next/link`、`router.push`、`redirect()`、`/_next/*` 加前缀；
- 用户自己写的 `fetch('/api/...')`、`new EventSource('/api/...')`、`<img src="/api/uploads/...">`
  由根布局里的内联引导脚本 + `withBase()` 统一补前缀；
- `public/widget.js` 按自身 `src` 自动推导站点根路径，业务站只要写
  `<script src="https://example.com/waachat/widget.js" data-site="xxx">` 即可；
- nginx 侧 `location ^~ /waachat/ { proxy_pass http://waachat:3003; }`（**不要**在 `proxy_pass` 末尾加 `/`，路径原样透传），并保留 `proxy_buffering off` + `Upgrade/Connection` 头（SSE 需要）；
- 如果子路径前缀根（如 `/waachat`，无尾斜杠）被访问，建议单独加一条精确匹配 `location = /waachat { ... }`，避免与 Next 的去尾斜杠 308 规则形成重定向循环；
- ⚠️ nginx 的 `location` 级 `add_header` 会**丢弃** server 级继承的所有 `add_header`，需要的头要在 location 里重写一遍；
- ⚠️ 该 location 里**故意不下发** `X-Frame-Options`（否则跨站 iframe 嵌不了聊天窗），改用 CSP `frame-ancestors *`。

---

## 四、客服头像

后台「客服账号」tab 里，点客服的「**选择头像**」展开选择器：

| 选项 | 说明 |
|---|---|
| **本站 LOGO**（默认） | 第一个预设，`public/avatars/default.png`；**没设置过头像的客服默认就是它** |
| **15 个角色头像** | `public/avatars/avatar-01..15.png`，**分男女、不同装扮、不同发型**：<br>男：西装 / 衬衫 / 卫衣 / POLO / 针织衫 / 工装 × 短发 / 寸头 / 光头 / 卷发 / 马尾<br>女：西装 / 衬衫 / 卫衣 / POLO / 针织衫 / 工装 × 长发 / 丸子头 / 马尾 / 卷发 / 波波头 |
| 自定义上传 | png / jpg / webp / gif，走 `POST /api/admin/upload`（需管理员登录） |

预设头像带**中英文名**（如「男 · 西装 · 短发」/ `Man · Suit · Short hair`），中英界面分别显示，
鼠标悬停可看名称。

另外每个客服都有独立的「**显示客服头像**」开关。

规则：

- 关掉「显示客服头像」→ 工作台与访客侧**完全不渲染**任何头像；
- 头像地址存在 `lc_agents.avatar_url`（`lc_agents.show_avatar` 控制开关）；
  **空串 = 用默认头像（LOGO）**，所以老客服无需迁移就会自动显示 LOGO；
- 预设头像是**项目内置资源**，任何部署开箱即用；重新生成：`node scripts/generate-avatars.mjs`。
- 显示大小按站点在「接入站点 → 挂件外观」配置（`agentAvatarSize`，20–56px）；留空使用默认：聊天消息 26px、聊天顶部 30px、工作台消息 30px、工作台顶部 26px。

机器人头像在「知识库问答」tab 按站点单独配置，不受客服「显示客服头像」开关影响（见[第八节](#八知识库问答与-ai-客服)）。

---

## 五、中英双语

- 语言存在 cookie `waachat_lang`；服务端按 **cookie → `Accept-Language` → 中文** 决定；
- 工作台 / 后台 / 访客窗 / 安装向导右上角都有 `中文 / EN` 切换器，切换即时生效（不刷新页面）；
- 翻译表在 `lib/i18n/dictionaries/*.ts`，**key 就是中文原文**：

  ```ts
  export const deskEn: Dictionary = {
    '工作台': 'Desk',
  };
  ```

  漏翻的文案会**原样显示中文**（不会出现 `desk.header.title` 这种 key 乱码）；
- 服务端返回的中文错误文案也进同一张表（`lib/i18n/dictionaries/api.ts`），页面用 `tApi(msg)` 取译文。

---

## 六、历史搜索 / 访客档案 / 聊天记录导出（V1.5 批次 6）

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

## 七、钉钉通知怎么送达客服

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

---

## 八、知识库问答与 AI 客服

后台「知识库问答」tab 按站点维护知识库，并为每个站点配置机器人 / AI 模型。

### 知识库条目

- 每个条目包含问题、答案、关键词、分类和排序，可新增、编辑、启用 / 停用、删除。
- 列表支持逐项勾选、全选、已选计数和「批量删除」；删除前会二次确认，单次最多删除 1000 项。
- 批量删除接口：`POST /api/admin/kb/bulk-delete`，请求 `{ "ids": [1, 2, 3] }`，返回 `{ "deleted": 3 }`。
- 启用的条目会作为机器人问答匹配和 AI 回答的参考资料。

### 机器人接待

- 站点可开启 / 关闭机器人接待（默认开启），并设置机器人名称与兜底文案。
- 新会话默认先由机器人接待；AI 开启时优先由 AI 回答，未开启或 AI 答不了时走知识库匹配。
- 机器人答不了时回复兜底文案，并附带「转人工客服」按钮；访客也可发送「转人工 / 人工客服」等触发转人工。
- 人工服务结束后，访客可切回机器人；机器人消息不计入人工未读、不触发 IM 通知 / 离线工单。
- 机器人头像：默认使用 `public/waabot-128.webp`，另有 5 个内置预设（`public/avatars/bot-01..05.webp`）并支持自定义上传。在「知识库问答」tab 按站点配置，展示在访客聊天窗与工作台的机器人消息上；头像显示大小也在同一区域配置（`botAvatarSize`，20–56px），留空时聊天 26px / 工作台 30px。预设可用 `node scripts/generate-bot-avatars.mjs` 重新生成。

### AI 模型回答（可选）

- 在「知识库问答」tab 的 AI 配置卡片中填写 OpenAI 兼容接口地址、模型名、API Key、超时时间、单 IP 每日调用上限和可选系统提示词。
- API Key 使用 AES-256-GCM 加密存储，后台只返回是否已配置，不返回明文。
- 每次 AI 回答会带上当前站点启用的知识库（最多 30 条 / 4000 字）和最近 12 条消息；可在后台测试连接。
- 未启用、调用失败、超时、返回空内容或单 IP 超限时，系统会自动回退到知识库匹配 / 兜底回复，不影响聊天。
- 单 IP 每日上限按「站点 + IP + 当天」统计，`0` 表示不限制。

### AI 自动生成知识库

- 「知识库条目」工具栏的「AI添加」会从提示词中解析网站地址，读取首页及同域名页面并生成问答，自动跳过重复内容。
- 提示词中用 `***` 占位网站地址（例如 `https://www.example.com`）；单次最多生成 100 条，读取的是服务端静态 HTML（不执行页面 JavaScript）。
- 生成接口为 `POST /api/admin/kb/ai-generate`；只要站点已配置 AI API Key 即可调用，不要求开启「AI 模型回答」。
- 知识库生成使用独立的约 4 分钟超时，不受站点聊天 AI 超时时间影响。

---

## 九、商品卡片库

后台「商品卡片库」tab 维护可发送给访客的商品卡片。

- 支持新增、删除和行内调整单个商品图片比例；可设置适用站点（全部站点通用 / 指定站点）、SKU、名称、卖点、售价、原价、币种、图片、购买链接和按钮文案。
- 站点级可在「接入站点 → 挂件外观」统一设置商品卡片尺寸（自适应 / 小 / 中 / 大 / 自定义）和默认图片比例（auto / 1:1 / 4:3 / 3:4 / 16:9）；单个商品可覆盖图片比例。
- 客服在 `/desk` 会话中可选择商品卡片发送给访客；卡片按会话所属站点配置渲染。
- 列表支持逐项勾选、全选、已选计数和批量删除：`POST /api/admin/products/bulk-delete`，请求 `{ "ids": [1, 2] }`，返回 `{ "deleted": 2 }`；单次最多 1000 项。

---

## 十、许可与商业合作

WaaChat 使用 **WaaChat Source-Available License（源码可用许可）**，**不是 OSI 定义的开源许可证**。核心规则如下：

| 使用方式 | 说明 |
|---|---|
| 个人学习、评估、非商业项目 | 免费 |
| Fork / 修改 / 非商业分发 | 允许，但必须保留版权声明和本许可，并注明修改 |
| 公司 / 组织内部使用、生产环境、SaaS、客户交付、转售、商业集成 | 需另行获取商业授权 |
| 定制开发 / 部署 / 集成合作 | 联系 <https://www.hupyuu.com> |

- **来源标注**：任何使用、复制、修改、Fork、分发或公开部署，都应保留版权与许可声明，并明确注明来源 WaaChat 及 <https://www.hupyuu.com>。公开部署应在页脚、关于页面或同等显著位置保留 `Powered by WaaChat` 及链接（或同等来源说明）。
- **商业授权 / 定制合作**：<https://www.hupyuu.com>
- **完整条款**：见 [LICENSE](LICENSE)（中文版本优先）。
- 欢迎个人 Fork 和提交改进；提交贡献即表示同意按本项目的许可发布。
