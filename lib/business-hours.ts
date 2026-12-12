import { queryOne } from './db';

/**
 * V1.5 · 批次 7：站点营业时间（离线留言 / 工单的前置判断）
 *
 * ⚠️ 时间基准：**一律以数据库时钟为准**（`UTC_TIMESTAMP()`），
 * 再用 `Intl.DateTimeFormat` 换算到站点时区 —— 绝不依赖 Node 进程的本地时区，
 * 也不依赖 MySQL 的时区表（容器里可能没装 tzdata）。
 */

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const WEEKDAY_KEYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: '周一',
  tue: '周二',
  wed: '周三',
  thu: '周四',
  fri: '周五',
  sat: '周六',
  sun: '周日',
};

export interface BusinessHoursRange {
  /** `HH:mm`（00:00 – 23:59） */
  start: string;
  /** `HH:mm`（00:01 – 24:00） */
  end: string;
}

export interface BusinessHoursDay {
  enabled: boolean;
  ranges: BusinessHoursRange[];
}

export interface BusinessHours {
  /** 总开关；false = 永远在线，不产生离线留言 */
  enabled: boolean;
  timezone: string;
  days: Record<WeekdayKey, BusinessHoursDay>;
}

export const DEFAULT_TIMEZONE = 'Asia/Shanghai';

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  enabled: false,
  timezone: DEFAULT_TIMEZONE,
  days: {
    mon: { enabled: true, ranges: [{ start: '09:00', end: '18:00' }] },
    tue: { enabled: true, ranges: [{ start: '09:00', end: '18:00' }] },
    wed: { enabled: true, ranges: [{ start: '09:00', end: '18:00' }] },
    thu: { enabled: true, ranges: [{ start: '09:00', end: '18:00' }] },
    fri: { enabled: true, ranges: [{ start: '09:00', end: '18:00' }] },
    sat: { enabled: false, ranges: [] },
    sun: { enabled: false, ranges: [] },
  },
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const END_TIME_RE = /^(([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
const MAX_RANGES_PER_DAY = 4;

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function timeToMinutes(raw: string, allowEndOfDay = false): number | null {
  const re = allowEndOfDay ? END_TIME_RE : TIME_RE;
  if (!re.test(raw)) return null;
  if (raw === '24:00') return 24 * 60;
  const [h, m] = raw.split(':').map((v) => Number(v));
  return h * 60 + m;
}

function normalizeRange(raw: unknown): BusinessHoursRange | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { start?: unknown; end?: unknown };
  const start = typeof r.start === 'string' ? r.start.trim() : '';
  const end = typeof r.end === 'string' ? r.end.trim() : '';
  const s = timeToMinutes(start);
  const e = timeToMinutes(end, true);
  if (s === null || e === null || e <= s) return null;
  return { start, end };
}

function normalizeDay(raw: unknown, fallback: BusinessHoursDay): BusinessHoursDay {
  if (!raw || typeof raw !== 'object') return { enabled: fallback.enabled, ranges: [...fallback.ranges] };
  const d = raw as { enabled?: unknown; ranges?: unknown };
  const enabled = Boolean(d.enabled);
  const list = Array.isArray(d.ranges) ? d.ranges : [];
  const ranges: BusinessHoursRange[] = [];
  for (const item of list) {
    const norm = normalizeRange(item);
    if (norm) ranges.push(norm);
    if (ranges.length >= MAX_RANGES_PER_DAY) break;
  }
  if (enabled && ranges.length === 0) return { enabled: false, ranges: [] };
  return { enabled, ranges };
}

/** 宽容解析：任何脏数据都回落到默认值，绝不抛错 */
export function normalizeBusinessHours(raw: unknown): BusinessHours {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return structuredCloneBusinessHours(DEFAULT_BUSINESS_HOURS);
  }
  const obj = parsed as { enabled?: unknown; timezone?: unknown; days?: unknown };
  const timezone =
    typeof obj.timezone === 'string' && isValidTimezone(obj.timezone.trim())
      ? obj.timezone.trim()
      : DEFAULT_TIMEZONE;
  const daysRaw = (obj.days && typeof obj.days === 'object' ? obj.days : {}) as Record<string, unknown>;
  const days = {} as Record<WeekdayKey, BusinessHoursDay>;
  for (const key of WEEKDAY_KEYS) {
    days[key] = normalizeDay(daysRaw[key], DEFAULT_BUSINESS_HOURS.days[key]);
  }
  return { enabled: Boolean(obj.enabled), timezone, days };
}

export function structuredCloneBusinessHours(bh: BusinessHours): BusinessHours {
  const days = {} as Record<WeekdayKey, BusinessHoursDay>;
  for (const key of WEEKDAY_KEYS) {
    days[key] = { enabled: bh.days[key].enabled, ranges: bh.days[key].ranges.map((r) => ({ ...r })) };
  }
  return { enabled: bh.enabled, timezone: bh.timezone, days };
}

export interface BusinessState {
  /** 营业时间总开关是否开启 */
  enabled: boolean;
  /** 当前是否在营业时间内 */
  open: boolean;
  /** 需要走「离线留言」流程：开关开启 且 当前不在营业时间 */
  offline: boolean;
  timezone: string;
  weekday: WeekdayKey;
  /** 站点时区下的 `YYYY-MM-DD` */
  localDate: string;
  /** 站点时区下的 `HH:mm` */
  localTime: string;
  todayRanges: BusinessHoursRange[];
  /** 人类可读的下次开门时间，例如「今天 09:00」「周一 09:00」；始终营业时为 null */
  nextOpenAt: string | null;
}

const WEEKDAY_FROM_SHORT: Record<string, WeekdayKey> = {
  Mon: 'mon',
  Tue: 'tue',
  Wed: 'wed',
  Thu: 'thu',
  Fri: 'fri',
  Sat: 'sat',
  Sun: 'sun',
};

function localParts(now: Date, timezone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hourRaw = Number(get('hour'));
  const hour = Number.isFinite(hourRaw) ? hourRaw % 24 : 0;
  const minute = Number(get('minute')) || 0;
  return {
    weekday: WEEKDAY_FROM_SHORT[get('weekday')] ?? 'mon',
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
  };
}

function findNextOpen(bh: BusinessHours, from: WeekdayKey, minutesNow: number): string | null {
  const startIdx = WEEKDAY_KEYS.indexOf(from);
  for (let offset = 0; offset < 7; offset += 1) {
    const key = WEEKDAY_KEYS[(startIdx + offset) % WEEKDAY_KEYS.length];
    const day = bh.days[key];
    if (!day.enabled) continue;
    const sorted = [...day.ranges].sort((a, b) => (timeToMinutes(a.start) ?? 0) - (timeToMinutes(b.start) ?? 0));
    for (const r of sorted) {
      const startMin = timeToMinutes(r.start);
      if (startMin === null) continue;
      if (offset === 0 && startMin <= minutesNow) continue;
      const label = offset === 0 ? '今天' : offset === 1 ? '明天' : WEEKDAY_LABELS[key];
      return `${label} ${r.start}`;
    }
  }
  return null;
}

/** 纯函数：给定「绝对时刻」判断营业状态（便于单测 / 验收脚本复用） */
export function evaluateBusinessHours(bh: BusinessHours, now: Date): BusinessState {
  const timezone = isValidTimezone(bh.timezone) ? bh.timezone : DEFAULT_TIMEZONE;
  const { weekday, date, time, minutes } = localParts(now, timezone);
  const today = bh.days[weekday] ?? { enabled: false, ranges: [] };
  const todayRanges = today.enabled ? today.ranges : [];

  let open = false;
  if (bh.enabled && today.enabled) {
    for (const r of today.ranges) {
      const s = timeToMinutes(r.start);
      const e = timeToMinutes(r.end, true);
      if (s === null || e === null) continue;
      if (minutes >= s && minutes < e) {
        open = true;
        break;
      }
    }
  }

  return {
    enabled: bh.enabled,
    open,
    offline: bh.enabled && !open,
    timezone,
    weekday,
    localDate: date,
    localTime: time,
    todayRanges,
    nextOpenAt: bh.enabled && !open ? findNextOpen(bh, weekday, minutes) : null,
  };
}

/** 数据库当前时刻（UTC）—— 营业时间的唯一时钟来源 */
export async function getDbNow(): Promise<Date> {
  const row = await queryOne<{ now: string }>('SELECT UTC_TIMESTAMP() AS now');
  const raw = row?.now;
  if (!raw) return new Date();
  const iso = String(raw).trim().replace(' ', 'T');
  const d = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** 用数据库时钟评估站点营业状态 */
export async function getBusinessState(bh: BusinessHours | null | undefined): Promise<BusinessState> {
  const hours = bh ? normalizeBusinessHours(bh) : structuredCloneBusinessHours(DEFAULT_BUSINESS_HOURS);
  const now = await getDbNow();
  return evaluateBusinessHours(hours, now);
}

/** 人类可读的营业时间摘要，例如「周一至周五 09:00-18:00」 */
export function describeBusinessHours(bh: BusinessHours): string {
  if (!bh.enabled) return '全天在线（未启用营业时间）';
  const openDays = WEEKDAY_KEYS.filter((k) => bh.days[k].enabled && bh.days[k].ranges.length > 0);
  if (openDays.length === 0) return '未设置任何营业时段（始终离线）';
  const signature = (k: WeekdayKey) => bh.days[k].ranges.map((r) => `${r.start}-${r.end}`).join('、');
  const groups: { keys: WeekdayKey[]; text: string }[] = [];
  for (const k of openDays) {
    const text = signature(k);
    const last = groups[groups.length - 1];
    const prevIdx = last ? WEEKDAY_KEYS.indexOf(last.keys[last.keys.length - 1]) : -2;
    if (last && last.text === text && prevIdx === WEEKDAY_KEYS.indexOf(k) - 1) {
      last.keys.push(k);
    } else {
      groups.push({ keys: [k], text });
    }
  }
  const parts = groups.map((g) => {
    const name = g.keys.length === 1 ? WEEKDAY_LABELS[g.keys[0]] : `${WEEKDAY_LABELS[g.keys[0]]}至${WEEKDAY_LABELS[g.keys[g.keys.length - 1]]}`;
    return `${name} ${g.text}`;
  });
  return `${parts.join('；')}（${bh.timezone}）`;
}

/**
 * 严格校验（管理端写入用）：结构不对就报错，绝不「静默丢弃」用户填的时段。
 * 与宽容的 normalizeBusinessHours 区分开 —— 前者用于保存，后者用于读取历史脏数据。
 */
export function validateBusinessHours(
  raw: unknown,
): { ok: true; value: BusinessHours } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: '营业时间格式不正确' };
  }
  const obj = raw as { enabled?: unknown; timezone?: unknown; days?: unknown };
  const timezone = typeof obj.timezone === 'string' ? obj.timezone.trim() : '';
  if (!isValidTimezone(timezone)) return { ok: false, message: '无效的时区' };

  if (obj.days !== undefined && (typeof obj.days !== 'object' || obj.days === null || Array.isArray(obj.days))) {
    return { ok: false, message: '营业时间格式不正确' };
  }
  const daysRaw = (obj.days ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(daysRaw)) {
    if (!WEEKDAY_KEYS.includes(key as WeekdayKey)) {
      return { ok: false, message: `未知的星期字段：${key}` };
    }
  }

  const days = {} as Record<WeekdayKey, BusinessHoursDay>;
  for (const key of WEEKDAY_KEYS) {
    const day = daysRaw[key];
    if (day === undefined || day === null) {
      days[key] = { enabled: false, ranges: [] };
      continue;
    }
    if (typeof day !== 'object' || Array.isArray(day)) {
      return { ok: false, message: `${WEEKDAY_LABELS[key]}的营业时间格式不正确` };
    }
    const d = day as { enabled?: unknown; ranges?: unknown };
    const enabled = Boolean(d.enabled);
    const list = d.ranges === undefined ? [] : d.ranges;
    if (!Array.isArray(list)) {
      return { ok: false, message: `${WEEKDAY_LABELS[key]}的营业时段格式不正确` };
    }
    if (list.length > MAX_RANGES_PER_DAY) {
      return { ok: false, message: `${WEEKDAY_LABELS[key]}最多支持 ${MAX_RANGES_PER_DAY} 个时段` };
    }
    const ranges: BusinessHoursRange[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') {
        return { ok: false, message: `${WEEKDAY_LABELS[key]}的营业时段格式不正确` };
      }
      const r = item as { start?: unknown; end?: unknown };
      const start = typeof r.start === 'string' ? r.start.trim() : '';
      const end = typeof r.end === 'string' ? r.end.trim() : '';
      const s = timeToMinutes(start);
      const e = timeToMinutes(end, true);
      if (s === null || e === null) {
        return { ok: false, message: `${WEEKDAY_LABELS[key]}的时间格式应为 HH:mm` };
      }
      if (e <= s) {
        return { ok: false, message: `${WEEKDAY_LABELS[key]}的结束时间必须晚于开始时间` };
      }
      ranges.push({ start, end });
    }
    if (enabled && ranges.length === 0) {
      return { ok: false, message: `${WEEKDAY_LABELS[key]}已启用但没有营业时段` };
    }
    days[key] = { enabled, ranges };
  }

  const enabled = Boolean(obj.enabled);
  if (enabled && !WEEKDAY_KEYS.some((k) => days[k].enabled && days[k].ranges.length > 0)) {
    return { ok: false, message: '启用营业时间后，至少需要设置一个营业时段' };
  }
  return { ok: true, value: { enabled, timezone, days } };
}
