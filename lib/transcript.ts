import type { ConversationSummary, MessageRecord } from './repos/conversations';
import { SOURCE_LABEL, STATUS_LABEL, toCsv } from './repos/reports';

/**
 * V1.5 · 批次 6：聊天记录导出渲染器（纯函数，不碰 DB）
 * ------------------------------------------------------------
 * 三种格式：
 *  - txt  纯文本（默认，附件里也用它）
 *  - csv  Excel 可直接打开（复用报表的 toCsv：带 BOM + 防公式注入）
 *  - html 邮件正文 / 打印友好
 *
 * ⚠️ 撤回的消息在 repo 层就已经把正文与附件清空了（mapMessageRow），
 *    这里只会看到 `recalledAt` 非空 → 统一渲染成「消息已撤回」。
 * ⚠️ `includeInternal=false`（默认）= **对访客可见的版本**，内部备注整条不出现。
 */

export type TranscriptFormat = 'txt' | 'csv' | 'html';
export const TRANSCRIPT_FORMATS: TranscriptFormat[] = ['txt', 'csv', 'html'];

export interface TranscriptInput {
  conversation: ConversationSummary;
  messages: MessageRecord[];
  includeInternal: boolean;
  /** 导出时间（数据库 NOW()，不要用 JS 的 Date） */
  exportedAt: string;
  /** 附件链接的绝对前缀（APP_URL）；未配置时保持相对路径 */
  appUrl?: string;
  /** 导出人（客服昵称） */
  exportedBy?: string;
  /** 邮件正文顶部的附言（纯文本，HTML/TXT 渲染，CSV 忽略） */
  intro?: string;
  /** 消息条数触顶（listMessages 单次最多 500 条） */
  truncated?: boolean;
}

const SENDER_LABEL: Record<MessageRecord['senderType'], string> = {
  visitor: '访客',
  agent: '客服',
  system: '系统',
  bot: '机器人',
};

const CSAT_TEXT: Record<number, string> = {
  1: '非常不满意',
  2: '不满意',
  3: '一般',
  4: '满意',
  5: '非常满意',
};

function isFormat(v: unknown): v is TranscriptFormat {
  return typeof v === 'string' && (TRANSCRIPT_FORMATS as string[]).includes(v);
}

export function parseTranscriptFormat(raw: unknown): TranscriptFormat | null {
  if (raw === null || raw === undefined || raw === '') return 'txt';
  const v = String(raw).toLowerCase();
  return isFormat(v) ? v : null;
}

export function transcriptContentType(format: TranscriptFormat): string {
  if (format === 'csv') return 'text/csv; charset=utf-8';
  if (format === 'html') return 'text/html; charset=utf-8';
  return 'text/plain; charset=utf-8';
}

export function transcriptFilename(conv: ConversationSummary, format: TranscriptFormat): string {
  const safeTicket = conv.ticketNo.replace(/[^\w.-]/g, '_') || `conversation-${conv.id}`;
  return `${safeTicket}.${format}`;
}

export function absoluteUrl(url: string, appUrl?: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const base = (appUrl || '').replace(/\/+$/, '');
  if (!base) return url;
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
}

function visibleMessages(input: TranscriptInput): MessageRecord[] {
  return input.includeInternal ? input.messages : input.messages.filter((m) => !m.isInternalNote);
}

function messageBody(m: MessageRecord, appUrl?: string): string {
  if (m.recalledAt) return '（消息已撤回）';
  const parts: string[] = [];
  if (m.content) parts.push(m.content);
  for (const a of m.attachments ?? []) {
    if (a.handoff) {
      parts.push('【转人工客服】');
      continue;
    }
    const kind = (a.mime || '').startsWith('image/') ? '图片' : '文件';
    parts.push(`[${kind}] ${a.name || '附件'} <${absoluteUrl(a.url, appUrl)}>`);
  }
  return parts.join('\n') || '（空消息）';
}

function messageState(m: MessageRecord): string {
  if (m.recalledAt) return '已撤回';
  if (m.editedAt) return '已编辑';
  return '';
}

function csatLine(conv: ConversationSummary): string {
  if (conv.csatScore == null) return '';
  const text = CSAT_TEXT[conv.csatScore] ?? '';
  const comment = conv.csatComment ? `（${conv.csatComment}）` : '';
  return `${conv.csatScore} 分${text ? ` · ${text}` : ''}${comment}`;
}

function metaLines(input: TranscriptInput): Array<[string, string]> {
  const c = input.conversation;
  const visitorParts = [c.visitorName, c.visitorEmail, c.visitorPhone].filter(Boolean);
  const lines: Array<[string, string]> = [
    ['工单号', c.ticketNo],
    ['站点', c.siteName],
    ['访客', visitorParts.join(' / ')],
    ['接待客服', c.assignedAgentName || '未分配'],
    ['状态', STATUS_LABEL[c.status] ?? c.status],
    ['创建时间', c.createdAt],
    ['最后消息', c.lastMessageAt],
  ];
  const csat = csatLine(c);
  if (csat) lines.push(['满意度', csat]);
  if (c.tags.length) lines.push(['标签', c.tags.map((t) => t.name).join(' / ')]);
  lines.push(['导出时间', input.exportedAt]);
  if (input.exportedBy) lines.push(['导出人', input.exportedBy]);
  if (input.includeInternal) lines.push(['范围', '含内部备注']);
  if (input.truncated) lines.push(['提示', '仅导出最近 500 条消息']);
  return lines;
}

export function renderTranscriptText(input: TranscriptInput): string {
  const lines: string[] = ['WaaChat 聊天记录', '='.repeat(60)];
  for (const [k, v] of metaLines(input)) lines.push(`${k}：${v}`);
  lines.push('='.repeat(60), '');
  if (input.intro) lines.push(input.intro, '');

  for (const m of visibleMessages(input)) {
    const who = `${SENDER_LABEL[m.senderType]}${m.senderName ? ` ${m.senderName}` : ''}`;
    const note = m.isInternalNote ? '【内部备注】' : '';
    const state = messageState(m);
    lines.push(`[${m.createdAt}] ${note}${who}：${messageBody(m, input.appUrl)}${state && !m.recalledAt ? `（${state}）` : ''}`);
    lines.push('');
  }

  const msgs = visibleMessages(input);
  if (msgs.length === 0) lines.push('（暂无消息）');
  lines.push('-'.repeat(60), `共 ${msgs.length} 条消息 · 由 WaaChat 导出`);
  return lines.join('\n');
}

export function renderTranscriptCsv(input: TranscriptInput): string {
  const headers = ['时间', '发送方', '身份', '内容', '附件', '来源', '状态', '内部备注'];
  const rows = visibleMessages(input).map((m) => [
    m.createdAt,
    m.senderName,
    SENDER_LABEL[m.senderType],
    messageBody(m, input.appUrl),
    (m.attachments ?? []).map((a) => absoluteUrl(a.url, input.appUrl)).join(' '),
    SOURCE_LABEL[m.source] ?? m.source,
    messageState(m),
    m.isInternalNote ? '是' : '否',
  ]);
  return toCsv(headers, rows);
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderTranscriptHtml(input: TranscriptInput): string {
  const c = input.conversation;
  const msgs = visibleMessages(input);
  const meta = metaLines(input)
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join('');

  const bubbles = msgs
    .map((m) => {
      const cls = m.isInternalNote ? 'note' : m.senderType;
      const who = `${SENDER_LABEL[m.senderType]}${m.senderName ? ` · ${esc(m.senderName)}` : ''}`;
      const state = messageState(m);
      const body = esc(messageBody(m, input.appUrl)).replace(/\n/g, '<br/>');
      const attachments = (m.recalledAt ? [] : (m.attachments ?? []))
        .map((a) => {
          const href = esc(absoluteUrl(a.url, input.appUrl));
          const isImage = (a.mime || '').startsWith('image/');
          return isImage
            ? `<a href="${href}" target="_blank" rel="noreferrer"><img src="${href}" alt="${esc(a.name || '图片')}" style="max-width:220px;border-radius:8px;display:block;margin-top:6px"/></a>`
            : `<a href="${href}" target="_blank" rel="noreferrer">📎 ${esc(a.name || '附件')}</a>`;
        })
        .join('');
      return `<div class="msg ${cls}">
  <div class="meta"><span class="who">${who}</span>${m.isInternalNote ? '<span class="badge">内部备注</span>' : ''}${state ? `<span class="badge warn">${esc(state)}</span>` : ''}<span class="time">${esc(m.createdAt)}</span></div>
  <div class="body">${body}${attachments}</div>
</div>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>聊天记录 ${esc(c.ticketNo)}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#f5f6f8;color:#1f2937;margin:0;padding:24px}
  .wrap{max-width:760px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px}
  h1{font-size:18px;margin:0 0 4px}
  .sub{color:#6b7280;font-size:12px;margin-bottom:16px}
  table{border-collapse:collapse;width:100%;font-size:13px;margin-bottom:20px}
  th{text-align:left;width:96px;color:#6b7280;font-weight:500;padding:6px 8px;background:#f9fafb;border:1px solid #e5e7eb}
  td{padding:6px 8px;border:1px solid #e5e7eb;word-break:break-all}
  .msg{border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px;margin-bottom:10px;background:#fff}
  .msg.visitor{background:#f8fafc}
  .msg.agent{background:#eff6ff;border-color:#bfdbfe}
  .msg.bot{background:#f5f3ff;border-color:#ddd6fe}
  .msg.system{background:#f9fafb;color:#6b7280;text-align:center;font-size:12px}
  .msg.note{background:#fffbeb;border-color:#fde68a}
  .meta{font-size:12px;color:#6b7280;margin-bottom:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .who{font-weight:600;color:#374151}
  .time{margin-left:auto}
  .badge{background:#fef3c7;color:#92400e;border-radius:4px;padding:1px 6px;font-size:11px}
  .badge.warn{background:#fee2e2;color:#991b1b}
  .body{font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word}
  .intro{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:10px 12px;margin-bottom:14px;font-size:14px;line-height:1.6;white-space:pre-wrap}
  footer{margin-top:16px;color:#9ca3af;font-size:12px;text-align:center}
</style>
</head>
<body>
<div class="wrap">
  <h1>聊天记录 · ${esc(c.ticketNo)}</h1>
  <div class="sub">${esc(c.siteName)} · 共 ${msgs.length} 条消息${input.includeInternal ? '（含内部备注）' : ''}</div>
  <table>${meta}</table>
  ${input.intro ? `<div class="intro">${esc(input.intro).replace(/\n/g, '<br/>')}</div>` : ''}
  ${bubbles || '<div class="msg system">（暂无消息）</div>'}
  <footer>由 WaaChat 导出 · ${esc(input.exportedAt)}</footer>
</div>
</body>
</html>
`;
}

export function renderTranscript(format: TranscriptFormat, input: TranscriptInput): string {
  if (format === 'csv') return renderTranscriptCsv(input);
  if (format === 'html') return renderTranscriptHtml(input);
  return renderTranscriptText(input);
}
