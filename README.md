# WaaChat

**English** | [简体中文](README.zh-CN.md)

Multi-tenant live customer support center (source-available; for e-commerce stores, product sites, and company portals — manage multiple sites from one deployment) + **5 pluggable IM channels with hot-reconnecting connection pools** (DingTalk, WeCom, Telegram, Feishu/Lark, Slack) + **knowledge base / AI customer service bot**.

> **License notice**: Personal learning, non-commercial use, and forking are free, but any copying, modification, distribution, or public deployment must retain copyright notices and attribution. Commercial use by a company or organization, SaaS, or client delivery requires a separate commercial license. Commercial licensing and customization: <https://www.hupyuu.com>. See [LICENSE](LICENSE) for the full terms.

## Key Features

- **Fully standalone and portable**: independent database and admin console (`/admin`), with no dependency on business-site code. Reuse MySQL/Redis on the same host or deploy independently across servers.
- **One-shot setup wizard**: open `/setup` once and configure **database / Redis / Docker container name / port / base path**, then generate ready-to-use `docker-compose.yml` and `.env` files.
- **Multi-site, multi-tenant**: a single WaaChat instance can serve multiple websites (`siteKey` + `siteSecret`). Sites can share one bot, use independent bots, or bind multiple IM channels to one site.
- **Knowledge base Q&A + AI support**: maintain a per-site knowledge base in the admin console. The bot uses the knowledge base and an optional AI model; if it cannot answer, it hands off to a human agent. Supports AI-generated knowledge base from website content, per-site OpenAI-compatible models, custom prompts, and per-IP daily limits.
- **E-commerce product catalog**: maintain global or site-specific products (image, price, link, applicable sites, per-product image ratio). Agents can send product cards to visitors with one click from the workbench.
- **Bulk delete**: knowledge base entries and product cards support per-item selection, select-all, and bulk delete (up to 1,000 items per request, with confirmation).
- **Unified abstraction for 5 IM channels (`ChannelPool`)**:
  - **DingTalk**: Stream long connection (no public callback required) + group webhook (with signature) + **direct bot messages (no group webhook required)**
  - **WeCom**: self-built app with AES-encrypted callback (direct chats do not require `@bot`) + group webhook
  - **Telegram**: long polling / webhook + configurable API reverse-proxy URL + quoted/topic reply routing
  - **Feishu / Lark**: event callbacks (encryption and topic replies) + app messages / group webhook
  - **Slack**: Socket Mode long connection (no public callback required) + Events API + thread replies
- **Multi-site three-pane real-time workbench (`/desk`)**: real-time SSE delivery, site color labels, claim/transfer, internal notes, `Ctrl+V` screenshot paste, `/` canned replies, conversation tags, and **Context Webhook** business cards on the right (images supported).
- **Lightweight visitor client (`/chat` + `/widget.js`)**: zero-dependency floating bubble, iframe isolation, stateless JWT pass-through, read receipts, and 5-star CSAT ratings.
- **Agent avatars**: upload custom avatars, independently control whether agent avatars are displayed, and configure the displayed size; applies to both the workbench and visitor side.
- **Bot avatars**: per-site bot avatar, defaulting to `public/waabot-128.webp`, with 5 bundled robot presets, custom upload, and configurable display size; shown on bot messages in both the visitor chat and workbench.
- **Chinese/English UI**: built-in lightweight i18n with no third-party libraries, automatically selected from cookie / `Accept-Language`, with a one-click switch in the top-right corner.

---

## 1. Quick Start (Setup Wizard Recommended)

```bash
# Requirements: Node.js 22 + pnpm 11 (needed for local builds), Docker / Docker Compose, MySQL 8+, Redis 7+
git clone <repo> waachat && cd waachat
cp .env.example .env.local          # fill in MySQL / Redis now, or let the setup wizard write data/install.json later
pnpm install && pnpm build           # the current Dockerfile reuses the locally built .next/standalone output
docker network create app-network 2>/dev/null || true
docker compose up -d --build
```

Open `http://<server-ip>:3003/setup` in a browser and follow the 5 steps:

| Step | Details |
|---|---|
| 1 · Environment check | Node version / container detection / data directory writable / current port |
| 2 · Database | MySQL host, port, **database name**, user, password, timezone → **test connection and create database/tables** |
| 3 · Redis | Host, port, password, **key prefix** → test connection |
| 4 · Deployment settings | **Docker container name**, host port, **base path prefix**, public URL |
| 5 · Administrator | First super-admin account + secret (leave blank to auto-generate) |

When the wizard finishes, it provides 4 **ready-to-use** deployment files (copy or download):

- `docker-compose.yml` — MySQL + Redis + WaaChat orchestration (container name and port are generated from your input)
- `.env` — environment variables (database / Redis / secrets / base path)
- `nginx.conf.example` — reverse-proxy example (includes the `proxy_buffering off` required for SSE)
- `README-INSTALL.md` — deployment notes

### Where Is the Installation Config Stored?

The wizard writes connection parameters and secrets to **`<data-dir>/install.json`** (default `process.cwd()/data/install.json`; `/app/data/install.json` in the container; mode 600).

**Precedence: `install.json` > environment variables > defaults.** This means "start first, configure with the wizard later" works: missing environment variables do not block the wizard, and after it writes the config, the connection pools are rebuilt in-process immediately — **no container restart is required**.

> ⚠️ The database **must already exist** (the app creates tables, not the database), but the wizard's **Test connection** button can create it for you.

---

## 2. Embed in Your Website

### 1. Frontend Floating Widget

```html
<script
  src="https://chat.example.com/waachat/widget.js"
  data-site="your-site-key"
  data-token="optional-HS256-JWT"
  defer
></script>
```

- `data-site`: **required**; the siteKey created under Admin → Sites.
- `data-token`: optional; pass a signed JWT to identify the visitor as a logged-in user (see below).
- `data-color` / `data-position=left|right` / `data-base-url`: optional.
- `widget.js` derives the deployment root from its own `src` (`https://x.com/waachat/widget.js` → `https://x.com/waachat`); no extra configuration is needed for subpath deployments.
- The iframe is **lazy-loaded**: the conversation is created only when the visitor opens the widget, so browsing alone does not create queued conversations in the workbench.

### 2. JWT User Identity Pass-Through (Optional, Strongly Recommended)

Sign with the admin-generated `siteSecret` using `HS256`:

```json
{
  "sub": "user_1001",
  "name": "Jane Doe",
  "phone": "13800001234",
  "email": "user@example.com",
  "meta": { "plan": "VIP" }
}
```

`sub` is the business-side user ID; the workbench displays it as **Business UID**, and Context Webhook also receives it.

### 3. Context Webhook (Right-Side Business Cards, Optional)

When an agent opens a conversation, WaaChat sends a `POST` to the site's configured `contextWebhookUrl`:

- Headers: `X-WaaChat-Timestamp` + `X-WaaChat-Signature = HMAC_SHA256(ts + "." + body, siteSecret)`
- Body: `{ siteKey, externalUserId, visitorName, email, phone }`
- Timeout: 4 seconds; failures or invalid responses silently hide the cards (chat is unaffected)

Return:

```json
{
  "sections": [
    {
      "title": "My Orders",
      "image": "https://cdn.example.com/orders.png",
      "items": [
        { "label": "SN-001", "value": "Running · 12 days left", "badge": "ok",
          "image": "https://cdn.example.com/device.png", "imageShape": "circle",
          "href": "https://example.com/orders/SN-001" }
      ]
    }
  ]
}
```

- `title`: **section title**. WaaChat does not interpret business semantics; it displays exactly what you return (cloud phones, recent orders, membership tier, etc. are up to your site).
- `items[].image`: optional image (absolute http(s) URL or a WaaChat `/api/uploads/...` path).
- `items[].imageShape`: `circle` / `rounded` (default) / `square`.
- `items[].href`: optional clickable link.
- `items[].badge`: `ok` / `warn` / `error` / `info`, rendered as a colored label.
- Up to 8 sections; only `http(s)` and root-relative URLs are allowed (`javascript:` / `data:` are blocked).

> **Not configuring `contextWebhookUrl` is completely fine**: the right pane will simply show Visitor info / Conversation tags / Canned replies, which is clean and generic.

---

## 3. Deployment

### Requirements

- Node.js 22 + pnpm 11 (needed for local `.next` builds)
- Docker / Docker Compose
- MySQL 8+ and Redis 7+ (external services or the complete stack generated by the setup wizard)

> The repository's `Dockerfile` reuses the locally built `.next/standalone` output and does not run `next build` inside the image. For a first deployment, run `pnpm install && pnpm build` first. The included `docker-compose.yml` is a single-container example that uses the external Docker network `app-network` and assumes MySQL / Redis are on the same network or reachable at the addresses in `.env.local`.

### Start

```bash
cp .env.example .env.local   # fill in MySQL / Redis; can be overridden in the setup wizard later
pnpm install && pnpm build
docker network create app-network 2>/dev/null || true
docker compose up -d --build
```

If MySQL / Redis run on the host, change `MYSQL_HOST` / `REDIS_HOST` to a container-reachable address (on Linux, use the Docker gateway address). On first launch, open `http://<server-ip>:3003/setup` and complete database, Redis, base path, and administrator configuration in the wizard. The wizard generates a complete `docker-compose.yml` with MySQL + Redis, plus `.env`, `nginx.conf.example`, and deployment notes.

- Local development: `pnpm dev` (default port `3003`).
- Health check: `http://127.0.0.1:3003/api/health`; with a base path, add the prefix, e.g. `/waachat/api/health`.
- After a container rebuild, `data/` retains uploaded files and `install.json`. Do not commit it to Git.

### Subpath Deployment (e.g. `https://example.com/waachat/`)

Set `NEXT_PUBLIC_BASE_PATH=/waachat` + `APP_URL=https://example.com/waachat`; **no dedicated domain is required**:

- Next's `basePath` automatically prefixes `next/link`, `router.push`, `redirect()`, and `/_next/*`;
- Application code such as `fetch('/api/...')`, `new EventSource('/api/...')`, and `<img src="/api/uploads/...">` gets the prefix from the inline bootstrap script in the root layout plus `withBase()`;
- `public/widget.js` derives the deployment root from its own `src`; a business site only needs:
  `<script src="https://example.com/waachat/widget.js" data-site="xxx">`;
- On the nginx side: `location ^~ /waachat/ { proxy_pass http://waachat:3003; }` (**do not** add a trailing `/` to `proxy_pass`; pass the path through unchanged), and keep `proxy_buffering off` + `Upgrade`/`Connection` headers (required for SSE);
- If the base path itself (e.g. `/waachat` without a trailing slash) is requested, add an exact `location = /waachat { ... }` match to avoid a redirect loop with Next's trailing-slash 308 rule;
- ⚠️ nginx `add_header` at the `location` level **discards all inherited `add_header` directives** from the server level; repeat required headers inside the location;
- ⚠️ This location **intentionally does not send** `X-Frame-Options` (otherwise cross-origin iframes could not embed the chat window); use CSP `frame-ancestors *` instead.

---

## 4. Agent Avatars

In Admin → Agents, click **Choose avatar** on an agent to open the picker:

| Option | Notes |
|---|---|
| **Site logo** (default) | The first preset, `public/avatars/default.png`; **this is the default for agents without an avatar** |
| **15 role avatars** | `public/avatars/avatar-01..15.png`, **male and female, with different outfits and hairstyles**:<br>Men: suit / shirt / hoodie / polo / knit / workwear × short hair / buzz cut / bald / curly hair / ponytail<br>Women: suit / shirt / hoodie / polo / knit / workwear × long hair / bun / ponytail / curly hair / bob |
| Custom upload | png / jpg / webp / gif via `POST /api/admin/upload` (admin login required) |

Preset avatars have **Chinese and English labels** (e.g. `男 · 西装 · 短发` / `Man · Suit · Short hair`), displayed according to the UI language; hover to see the name.

Each agent also has an independent **Show agent avatar** toggle.

Rules:

- When disabled, **no avatar is rendered at all** in the workbench or on the visitor side;
- The avatar URL is stored in `lc_agents.avatar_url` (`lc_agents.show_avatar` controls visibility). **An empty string means the default logo**, so existing agents automatically show the logo without a database migration;
- Preset avatars are **bundled resources**, so they work out of the box. Regenerate with `node scripts/generate-avatars.mjs`.
- Display size is per-site under **Sites → Widget appearance** (`agentAvatarSize`, 20–56px). Leave blank for defaults: chat message 26px, chat header 30px, workbench message 30px, workbench top bar 26px.

Bot avatars are configured separately per site in **Knowledge base**; the agent **Show agent avatar** toggle does not hide them (see [Section 8](#8-knowledge-base-qa-and-ai-support)).

---

## 5. Chinese/English Bilingual UI

- Language is stored in cookie `waachat_lang`; the server chooses **cookie → `Accept-Language` → Chinese**;
- The workbench, admin console, visitor widget, and setup wizard all have a `中文 / EN` switcher in the top-right; switching takes effect immediately without a page reload;
- Translation tables live in `lib/i18n/dictionaries/*.ts`; **keys are the Chinese source text**:

  ```ts
  export const deskEn: Dictionary = {
    '工作台': 'Desk',
  };
  ```

  Missing translations are **displayed in Chinese** (no raw keys such as `desk.header.title`);
- Server-returned Chinese error messages use the same table (`lib/i18n/dictionaries/api.ts`); pages translate them with `tApi(msg)`.

---

## 6. Search / Visitor Profiles / Transcript Export (V1.5 Batch 6)

The workbench (`/desk`) provides:

| Feature | Endpoint | Notes |
|---|---|---|
| History search | `GET /api/desk/search?q=&siteId=&status=&assigned=&from=&to=&internal=&limit=` | Full-text search over chat messages (last 90 days by default, max 366 days); recalled messages are excluded; internal notes are included by default (`internal=0` excludes them); the UI shows an **Internal** badge |
| Visitor profiles | `GET / PATCH /api/desk/visitors/:id` | Profile (name / email / phone / notes, editable) + statistics + conversation history + recent visits and browsing history |
| Transcript export | `GET /api/desk/conversations/:id/export?format=txt\|csv\|html&internal=0\|1` | `internal` defaults to **0** (visitor-safe version, no internal notes); recalled messages display **Message recalled** |
| Email delivery | `POST /api/desk/conversations/:id/export/email` | Body = HTML transcript, attachments = TXT / CSV; internal notes excluded by default; an **internal note** records the send after success |
| Mail status | `GET /api/desk/mail` | `{ configured, host, port, secure, from, auth }`; the frontend disables **Send email** when not configured |

Email uses SMTP. Configure these environment variables and restart the container (if `SMTP_HOST` is not set, the API returns 400 **Mail service not configured**):

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=465            # 465 = implicit TLS (requires SMTP_SECURE=true); 587 = STARTTLS
SMTP_SECURE=true
SMTP_USER=notice@example.com
SMTP_PASS=***
SMTP_FROM="WaaChat <notice@example.com>"
SMTP_TLS_REJECT_UNAUTHORIZED=true   # set false for a self-signed internal relay
```

## 7. How DingTalk Notifications Reach Agents

WaaChat's DingTalk channel receives messages over a **Stream long connection** (agents can reply in DingTalk with `@bot #ticket reply text` and it is written back to the workbench). Notifications can be delivered in three ways, which may be combined:

| Method | Configuration | Notes |
|---|---|---|
| Group custom robot webhook | `webhookUrl` + `webhookSecret` (SEC signing) | Add a custom robot under **Smart Group Assistant** in the DingTalk group and copy its credentials |
| Direct bot messages | `notifyUserIds` (comma-separated DingTalk UserIDs) | Uses `oToMessages/batchSend`; **no group webhook required** |
| Auto-registration | — | The first time an agent sends `@bot #any-ticket content` in DingTalk, their UserID is automatically added to `notifyUserIds` |

If none are configured, new conversations are not pushed to DingTalk (the workbench still receives them in real time), and logs print `[waachat] notify failed channel#N(dingtalk) …`.

> Tip: direct bot messages require the app to have the **Robot** capability; `userIds` are enterprise member UserIDs (not phone numbers). Contact search requires the `qyapi_addresslist_search` permission, which this project does not rely on.

---

## 8. Knowledge Base Q&A and AI Support

Admin → **Knowledge base** maintains per-site knowledge bases and configures the bot / AI model for each site.

### Knowledge Base Entries

- Each entry contains a question, answer, keywords, category, and sort order; entries can be added, edited, enabled/disabled, and deleted.
- The list supports per-item selection, select-all, a selected count, and **Bulk delete**; deletion requires confirmation and up to 1,000 items can be deleted at once.
- Bulk delete endpoint: `POST /api/admin/kb/bulk-delete`, request `{ "ids": [1, 2, 3] }`, response `{ "deleted": 3 }`.
- Enabled entries are used as reference material for bot matching and AI answers.

### Bot Reception

- A site can enable/disable bot reception (enabled by default) and configure the bot name and fallback message.
- New conversations start with the bot; when AI is enabled it answers first, otherwise or when AI cannot answer, knowledge base matching is used.
- If the bot cannot answer, it sends the fallback message with a **Talk to a human** button; visitors can also send "talk to a human / human agent" to trigger a handoff.
- After human support ends, the visitor can switch back to the bot; bot messages do not count toward human unread counts and do not trigger IM notifications or offline tickets.
- Bot avatar: defaults to `public/waabot-128.webp`, with 5 bundled presets (`public/avatars/bot-01..05.webp`) and custom upload. Configure it per site in the Knowledge base tab; it appears on bot messages in the visitor chat and workbench. Display size is also configurable there (`botAvatarSize`, 20–56px); blank uses chat 26px / workbench 30px. Presets can be regenerated with `node scripts/generate-bot-avatars.mjs`.

### AI Model Answers (Optional)

- In the AI configuration card under **Knowledge base**, enter an OpenAI-compatible base URL, model name, API key, timeout, per-IP daily request limit, and an optional system prompt.
- API keys are stored encrypted with AES-256-GCM; the admin API returns only whether a key is configured, never the plaintext.
- Each AI answer includes the current site's enabled knowledge base (up to 30 entries / 4,000 characters) and the last 12 messages; the connection can be tested in the admin console.
- If AI is disabled, the call fails, times out, returns empty content, or the per-IP limit is reached, the system automatically falls back to knowledge base matching / fallback replies without affecting chat.
- The per-IP daily limit is counted by **site + IP + day**; `0` means unlimited.

### AI-Generated Knowledge Base

- **AI Add** in the knowledge base toolbar parses a website URL from the prompt, reads the homepage and same-domain pages, and generates question/answer pairs while skipping duplicates.
- Use `***` as the website URL placeholder in the prompt (e.g. `https://www.example.com`); up to 100 entries are generated per run. It reads static server-side HTML only (does not execute page JavaScript).
- Generation endpoint: `POST /api/admin/kb/ai-generate`; it works as soon as the site has an AI API key configured, even if **AI model answers** is disabled.
- Knowledge base generation uses its own ~4-minute timeout, independent of the site's chat AI timeout.

---

## 9. Product Catalog

Admin → **Product catalog** maintains product cards that can be sent to visitors.

- Create and delete products and override the image ratio per product; set applicable sites (global / specific sites), SKU, name, selling points, price, original price, currency, image, purchase link, and button text.
- Site-level product card size (auto / small / medium / large / custom) and default image ratio (auto / 1:1 / 4:3 / 3:4 / 16:9) are configured under **Sites → Widget appearance**; an individual product can override the image ratio.
- Agents can select and send product cards in `/desk` conversations; cards are rendered according to the conversation's site configuration.
- The list supports per-item selection, select-all, a selected count, and bulk delete: `POST /api/admin/products/bulk-delete`, request `{ "ids": [1, 2] }`, response `{ "deleted": 2 }`; up to 1,000 items per request.

---

## 10. License and Commercial Licensing

WaaChat uses the **WaaChat Source-Available License**, and is **not an OSI-approved open-source license**. Key rules:

| Use | Notes |
|---|---|
| Personal learning, evaluation, non-commercial projects | Free |
| Fork / modify / non-commercial distribution | Allowed, but copyright notices and this license must be retained, and modifications must be stated |
| Company/organization internal use, production use, SaaS, client delivery, resale, commercial integration | Requires a separate commercial license |
| Custom development / deployment / integration | Contact <https://www.hupyuu.com> |

- **Attribution**: Any use, copy, modification, fork, distribution, or public deployment must retain copyright and license notices and clearly attribute WaaChat and <https://www.hupyuu.com>. Public deployments should keep `Powered by WaaChat` and a link (or equivalent attribution) in the footer, about page, or another prominent location.
- **Commercial licensing / customization**: <https://www.hupyuu.com>
- **Full terms**: see [LICENSE](LICENSE) (the Chinese version prevails).
- Personal forks and contributions are welcome; by submitting a contribution, you agree to release it under this project's license.
