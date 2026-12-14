import { commonEn } from './dictionaries/common';
import { deskEn } from './dictionaries/desk';
import { adminEn } from './dictionaries/admin';
import { chatEn } from './dictionaries/chat';
import { setupEn } from './dictionaries/setup';
import { apiEn } from './dictionaries/api';
import type { Dictionary, Locale, TranslateParams } from './types';

export * from './types';

/**
 * 翻译表：**中文原文 → 译文**。
 *
 * 为什么不用 `desk.header.title` 这种抽象 key？
 *  - 改动成本低：页面里只要把 `"工作台"` 换成 `{t('工作台')}`，不需要发明 key 名；
 *  - 漏翻译一眼可见：`t()` 找不到译文时**原样返回中文**，不会出现 `desk.header.title` 这种乱码；
 *  - 服务端返回的错误文案（本来就是中文）可以直接进同一张表（见 `dictionaries/api.ts`）。
 *
 * 占位符统一 `{name}`：`t('角色：{role}', { role: a.role })`。
 */
export const EN_DICTIONARY: Dictionary = {
  ...commonEn,
  ...deskEn,
  ...adminEn,
  ...chatEn,
  ...setupEn,
  ...apiEn,
};

export const DICTIONARIES: Record<Locale, Dictionary> = {
  zh: {},
  en: EN_DICTIONARY,
};

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale] ?? {};
}

function interpolate(template: string, params?: TranslateParams): string {
  if (!params) return template;
  let out = template;
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

/**
 * 取译文。
 * - 中文语言：原文 + 插值；
 * - 英文语言：查表 → 查不到就**回退中文原文**（不会显示 key 之类的乱码）。
 */
export function translate(
  locale: Locale,
  key: string,
  params?: TranslateParams,
  dict?: Dictionary,
): string {
  const table = dict ?? DICTIONARIES[locale] ?? {};
  const raw = locale === 'zh' ? key : (table[key] ?? key);
  return interpolate(raw, params);
}

/**
 * 服务端返回的中文错误文案 → 当前语言的译文。
 *
 * 两级查找：
 *  1. **精确匹配**：文案本身就是 key（绝大多数情况）；
 *  2. **正则兜底**：key 里带 `{占位符}` 时（例如「一次最多发送给 {MAX_RECIPIENTS} 个邮箱」），
 *     服务端返回的是**已插值**的文案（「一次最多发送给 5 个邮箱」），精确匹配必然落空 →
 *     把 key 里的占位符转成通配正则再匹配一次，命中后按顺序把捕获组填回译文。
 *
 * 未收录的文案原样返回（中文兜底），不报错。
 */
export function translateApiMessage(locale: Locale, message: string): string {
  if (!message) return message;
  if (locale === 'zh') return message;

  const exact = EN_DICTIONARY[message];
  if (exact) return exact;

  const regex = getPatternIndex();
  for (const item of regex) {
    const m = item.re.exec(message);
    if (!m) continue;
    let out = item.template;
    for (let i = 1; i < m.length; i++) {
      out = out.split(`{${item.placeholders[i - 1]}}`).join(m[i]);
    }
    return out;
  }
  return message;
}

interface PatternEntry {
  re: RegExp;
  template: string;
  placeholders: string[];
}

let patternIndex: PatternEntry[] | null = null;

function getPatternIndex(): PatternEntry[] {
  if (patternIndex) return patternIndex;
  const list: PatternEntry[] = [];
  for (const [key, value] of Object.entries(EN_DICTIONARY)) {
    const placeholders = [...key.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
    if (placeholders.length === 0) continue;
    const source = `^${key
      .split(/(\{[^}]+\})/)
      .map((part) => {
        if (/^\{[^}]+\}$/.test(part)) return '(.+?)';
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('')}$`;
    try {
      list.push({ re: new RegExp(source), template: value, placeholders });
    } catch {
      /* ignore invalid pattern */
    }
  }
  patternIndex = list;
  return list;
}

export function createTranslator(locale: Locale, dict?: Dictionary) {
  return (key: string, params?: TranslateParams) => translate(locale, key, params, dict);
}
