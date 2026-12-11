import nodemailer from 'nodemailer';

/**
 * V1.5 · 批次 6：SMTP 发信（聊天记录邮件发送）
 * ------------------------------------------------------------
 * 全部走环境变量，不落库（部署时配一次即可）：
 *
 *   SMTP_HOST=smtp.example.com
 *   SMTP_PORT=465                 # 465 = 隐式 TLS；587 = STARTTLS；25 = 明文（内网）
 *   SMTP_SECURE=true              # true 时直接 TLS 握手（465 必须 true）
 *   SMTP_USER=notice@example.com  # 留空 = 不认证（内网 relay / 调试用）
 *   SMTP_PASS=***
 *   SMTP_FROM="WaaChat <notice@example.com>"
 *   SMTP_TLS_REJECT_UNAUTHORIZED=true   # 自签证书的内网 relay 可设 false
 *
 * 未配置（SMTP_HOST 为空）时 `sendMail` 抛 `MailNotConfiguredError`，
 * 路由层把它翻译成 400「邮件服务未配置」，前端据此禁用发送按钮。
 */

export class MailNotConfiguredError extends Error {
  constructor() {
    super('邮件服务未配置（SMTP_HOST 未设置）');
    this.name = 'MailNotConfiguredError';
  }
}

export class MailSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailSendError';
  }
}

export interface MailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  rejectUnauthorized: boolean;
}

export interface MailStatus {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  from: string;
  auth: boolean;
}

const TRUE_RE = /^(1|true|yes|on)$/i;
const FALSE_RE = /^(0|false|no|off)$/i;

export function getMailConfig(): MailConfig | null {
  const host = (process.env.SMTP_HOST || '').trim();
  if (!host) return null;

  const port = Number(process.env.SMTP_PORT || 587) || 587;
  const secure = TRUE_RE.test((process.env.SMTP_SECURE || '').trim());
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  const from = (process.env.SMTP_FROM || `WaaChat <no-reply@${host}>`).trim();
  const rejectUnauthorized = !FALSE_RE.test((process.env.SMTP_TLS_REJECT_UNAUTHORIZED || '').trim());

  return { host, port, secure, user, pass, from, rejectUnauthorized };
}

export function isMailConfigured(): boolean {
  return getMailConfig() !== null;
}

/** 给前端看的状态（**绝不回显密码**） */
export function getMailStatus(): MailStatus {
  const cfg = getMailConfig();
  if (!cfg) return { configured: false, host: '', port: 0, secure: false, from: '', auth: false };
  return {
    configured: true,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    from: cfg.from,
    auth: Boolean(cfg.user),
  };
}

let cached: { key: string; transporter: ReturnType<typeof nodemailer.createTransport> } | null = null;

function getTransporter(cfg: MailConfig): ReturnType<typeof nodemailer.createTransport> {
  const key = [cfg.host, cfg.port, cfg.secure, cfg.user, cfg.pass, cfg.rejectUnauthorized].join('|');
  if (cached && cached.key === key) return cached.transporter;

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    tls: { rejectUnauthorized: cfg.rejectUnauthorized },
  });
  cached = { key, transporter };
  return transporter;
}

export interface SendMailInput {
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: Array<{ filename: string; content: string; contentType?: string }>;
}

export interface SendMailResult {
  messageId: string;
  accepted: string[];
}

function sanitizeError(err: unknown, cfg: MailConfig): string {
  let msg = err instanceof Error ? err.message : String(err);
  if (cfg.pass) msg = msg.split(cfg.pass).join('***');
  msg = msg.replace(/\s+/g, ' ').trim();
  return msg.slice(0, 200) || '未知错误';
}

export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const cfg = getMailConfig();
  if (!cfg) throw new MailNotConfiguredError();

  try {
    const info = await getTransporter(cfg).sendMail({
      from: cfg.from,
      to: input.to.join(', '),
      subject: input.subject,
      text: input.text,
      html: input.html,
      attachments: input.attachments,
    });
    return {
      messageId: String(info.messageId ?? ''),
      accepted: (info.accepted ?? []).map((a: unknown) => String(a)),
    };
  } catch (err) {
    throw new MailSendError(`邮件发送失败：${sanitizeError(err, cfg)}`);
  }
}
