import { execute, query, queryOne } from '../db';

/**
 * 知识库问答（机器人）条目。
 * 每个站点独立维护；`keywords` 是逗号 / 换行分隔的辅助匹配词（可选）。
 * 回答只用于机器人接待（会话 status='bot'），转人工后由客服接管。
 */
export interface KbEntryRecord {
  id: number;
  siteId: number;
  question: string;
  answer: string;
  keywords: string;
  category: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface KbRow {
  id: number;
  site_id: number;
  question: string;
  answer: string;
  keywords: string;
  category: string;
  is_active: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function mapKbRow(r: KbRow): KbEntryRecord {
  return {
    id: r.id,
    siteId: r.site_id,
    question: r.question,
    answer: r.answer,
    keywords: r.keywords,
    category: r.category,
    isActive: Boolean(r.is_active),
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function splitKbKeywords(raw: string): string[] {
  return String(raw || '')
    .split(/[\n,，;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeKeywords(raw: unknown): string {
  const arr = splitKbKeywords(typeof raw === 'string' ? raw : '');
  const uniq: string[] = [];
  for (const k of arr) {
    if (!uniq.includes(k)) uniq.push(k);
  }
  const joined = uniq.join('，');
  if (joined.length > 500) throw new Error('关键词不能超过 500 字');
  return joined;
}

function normalizeQuestion(raw: unknown): string {
  const q = typeof raw === 'string' ? raw.trim() : '';
  if (!q) throw new Error('请填写知识库问题');
  if (q.length > 255) throw new Error('问题不能超过 255 字');
  return q;
}

function normalizeAnswer(raw: unknown): string {
  const a = typeof raw === 'string' ? raw.trim() : '';
  if (!a) throw new Error('请填写知识库答案');
  if (a.length > 8000) throw new Error('答案不能超过 8000 字');
  return a;
}

function normalizeCategory(raw: unknown): string {
  const c = typeof raw === 'string' ? raw.trim() : '';
  if (c.length > 40) throw new Error('分类不能超过 40 字');
  return c || '通用';
}

export async function listKbEntries(
  siteId: number | undefined,
  opts: { activeOnly?: boolean } = {},
): Promise<KbEntryRecord[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (siteId) {
    where.push('site_id = ?');
    params.push(siteId);
  }
  if (opts.activeOnly) where.push('is_active = 1');
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await query<KbRow>(
    `SELECT * FROM lc_kb_entries ${clause} ORDER BY sort_order ASC, id ASC`,
    params,
  );
  return rows.map(mapKbRow);
}

export async function getKbEntryById(id: number): Promise<KbEntryRecord | null> {
  const row = await queryOne<KbRow>('SELECT * FROM lc_kb_entries WHERE id = ? LIMIT 1', [id]);
  return row ? mapKbRow(row) : null;
}

export async function createKbEntry(input: {
  siteId: number;
  question: string;
  answer: string;
  keywords?: string;
  category?: string;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<KbEntryRecord> {
  const question = normalizeQuestion(input.question);
  const answer = normalizeAnswer(input.answer);
  const keywords = normalizeKeywords(input.keywords ?? '');
  const category = normalizeCategory(input.category);
  const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Math.trunc(Number(input.sortOrder)) : 0;
  const isActive = input.isActive === undefined ? true : Boolean(input.isActive);
  const res = await execute(
    `INSERT INTO lc_kb_entries (site_id, question, answer, keywords, category, is_active, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.siteId, question, answer, keywords, category, isActive ? 1 : 0, sortOrder],
  );
  const created = await getKbEntryById(res.insertId);
  if (!created) throw new Error('知识库条目保存失败');
  return created;
}

export async function updateKbEntry(
  id: number,
  patch: {
    question?: string;
    answer?: string;
    keywords?: string;
    category?: string;
    sortOrder?: number;
    isActive?: boolean;
  },
): Promise<KbEntryRecord> {
  const current = await getKbEntryById(id);
  if (!current) throw new Error('知识库条目不存在');
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (patch.question !== undefined) {
    sets.push('question = ?');
    params.push(normalizeQuestion(patch.question));
  }
  if (patch.answer !== undefined) {
    sets.push('answer = ?');
    params.push(normalizeAnswer(patch.answer));
  }
  if (patch.keywords !== undefined) {
    sets.push('keywords = ?');
    params.push(normalizeKeywords(patch.keywords));
  }
  if (patch.category !== undefined) {
    sets.push('category = ?');
    params.push(normalizeCategory(patch.category));
  }
  if (patch.sortOrder !== undefined) {
    if (!Number.isFinite(Number(patch.sortOrder))) throw new Error('排序值格式不正确');
    sets.push('sort_order = ?');
    params.push(Math.trunc(Number(patch.sortOrder)));
  }
  if (patch.isActive !== undefined) {
    sets.push('is_active = ?');
    params.push(patch.isActive ? 1 : 0);
  }
  if (sets.length === 0) throw new Error('没有需要更新的字段');
  params.push(id);
  await execute(`UPDATE lc_kb_entries SET ${sets.join(', ')} WHERE id = ?`, params);
  const updated = await getKbEntryById(id);
  if (!updated) throw new Error('知识库条目不存在');
  return updated;
}

export async function deleteKbEntry(id: number): Promise<void> {
  await execute('DELETE FROM lc_kb_entries WHERE id = ?', [id]);
}

export async function deleteKbEntries(ids: number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const placeholders = ids.map(() => '?').join(', ');
  const res = await execute(`DELETE FROM lc_kb_entries WHERE id IN (${placeholders})`, ids);
  return res.affectedRows;
}
