'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { withBase } from '@/lib/base-path';
import { BrandLogo } from '@/components/brand-logo';
import { LanguageSwitcher } from '@/components/language-switcher';
import { useI18n } from '@/components/i18n-provider';
import type { TranslateParams } from '@/lib/i18n';

interface ReportRange {
  siteId: number | null;
  from: string;
  to: string;
  slaSec: number;
  days: number;
}

interface ReportKpi {
  conversations: number;
  resolvedInRange: number;
  resolvedOfCreated: number;
  resolutionRate: number;
  openNow: number;
  visitors: number;
  newVisitors: number;
  visitorMessages: number;
  agentMessages: number;
  responded: number;
  firstResponseRate: number;
  avgFirstResponseSec: number | null;
  withinSla: number;
  slaRate: number;
  avgWaitSec: number | null;
  avgResolutionSec: number | null;
  csatResponses: number;
  csatAvg: number | null;
  csatRate: number;
  csatDistribution: number[];
}

interface TrendPoint {
  date: string;
  conversations: number;
  resolved: number;
  messages: number;
  avgFirstResponseSec: number | null;
  csatAvg: number | null;
}

interface AgentRow {
  agentId: number;
  displayName: string;
  role: string;
  isActive: boolean;
  conversations: number;
  resolved: number;
  resolutionRate: number;
  avgFirstResponseSec: number | null;
  avgResolutionSec: number | null;
  replies: number;
  csatResponses: number;
  csatAvg: number | null;
}

interface Report {
  range: ReportRange;
  kpi: ReportKpi;
  trend: TrendPoint[];
  agents: AgentRow[];
  sources: Array<{ source: string; messages: number }>;
  tags: Array<{ tagId: number; name: string; color: string; conversations: number }>;
  hours: Array<{ hour: number; conversations: number }>;
  sites: Array<{ siteId: number; siteKey: string; name: string; conversations: number; resolved: number }>;
  csatComments: Array<{
    conversationId: number;
    ticketNo: string;
    score: number;
    comment: string;
    visitorName: string;
    createdAt: string;
  }>;
  sales?: {
    goalsCount: number;
    assistedCount: number;
    totalRevenue: number;
    assistedRevenue: number;
    avgOrderValue: number;
    recentGoals: Array<{
      id: number;
      goalName: string;
      orderId: string;
      amount: number;
      currency: string;
      visitorName: string;
      agentName: string | null;
      conversationId: number | null;
      createdAt: string;
    }>;
  };
}

interface SiteItem {
  id: number;
  siteKey: string;
  name: string;
}

const SOURCE_LABEL: Record<string, string> = {
  web: '网页聊天窗',
  desk: '客服工作台',
  dingtalk: '钉钉',
  wecom: '企业微信',
  telegram: 'Telegram',
  feishu: '飞书',
  slack: 'Slack',
};

type Preset = 'today' | '7d' | '30d' | 'custom';
type TrendMetric = 'conversations' | 'resolved' | 'messages' | 'avgFirstResponseSec';

const METRIC_LABEL: Record<TrendMetric, string> = {
  conversations: '新增会话',
  resolved: '已解决',
  messages: '消息数',
  avgFirstResponseSec: '平均首响(秒)',
};

function pct(v: number): string {
  return `${Math.round((v || 0) * 100)}%`;
}

function fmtDuration(sec: number | null, t: (key: string, params?: TranslateParams) => string): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return t('{s} 秒', { s });
  if (s < 3600) return t('{m} 分 {s} 秒', { m: Math.floor(s / 60), s: s % 60 });
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return t('{h} 小时 {m} 分', { h, m });
}

function shiftDate(date: string, deltaDays: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function KpiCard({
  label,
  value,
  sub,
  accent = 'text-slate-900',
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${accent}`}>{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-1">{sub}</div>}
    </div>
  );
}

/** 纯 SVG 柱状图（不引入图表库，保持 WaaChat 可迁移 / 轻量） */
function BarChart({
  points,
  getValue,
  getLabel,
  color = '#2563eb',
  height = 180,
}: {
  points: Array<Record<string, unknown>>;
  getValue: (p: Record<string, unknown>) => number;
  getLabel: (p: Record<string, unknown>) => string;
  color?: string;
  height?: number;
}) {
  const { t } = useI18n();
  const max = Math.max(1, ...points.map((p) => getValue(p)));
  const width = Math.max(640, points.length * 18);
  const slot = width / Math.max(points.length, 1);
  const barWidth = Math.max(2, Math.min(28, slot * 0.62));
  return (
    <div className="overflow-x-auto">
      <svg
        width={width}
        height={height + 26}
        viewBox={`0 0 ${width} ${height + 26}`}
        role="img"
        aria-label={t('趋势柱状图')}
      >
        <line x1={0} y1={height} x2={width} y2={height} stroke="#e2e8f0" strokeWidth={1} />
        {[0.25, 0.5, 0.75, 1].map((r) => (
          <line
            key={r}
            x1={0}
            y1={height - height * r}
            x2={width}
            y2={height - height * r}
            stroke="#f1f5f9"
            strokeWidth={1}
          />
        ))}
        {points.map((p, i) => {
          const value = getValue(p);
          const barHeight = Math.max(value > 0 ? 2 : 0, (value / max) * (height - 8));
          const x = i * slot + (slot - barWidth) / 2;
          const showTick = points.length <= 14 || i % Math.ceil(points.length / 14) === 0;
          return (
            <g key={getLabel(p) + i}>
              <title>{t('{label}：{value}', { label: getLabel(p), value })}</title>
              <rect
                x={x}
                y={height - barHeight}
                width={barWidth}
                height={barHeight}
                rx={3}
                fill={color}
                data-value={value}
                data-label={getLabel(p)}
              />
              {showTick && (
                <text x={x + barWidth / 2} y={height + 16} fontSize={10} fill="#94a3b8" textAnchor="middle">
                  {getLabel(p).slice(5)}
                </text>
              )}
            </g>
          );
        })}
        <text x={0} y={10} fontSize={10} fill="#94a3b8">
          {t('峰值 {max}', { max })}
        </text>
      </svg>
    </div>
  );
}

export default function AdminReportsPage() {
  const router = useRouter();
  const { t, tApi } = useI18n();
  const [sites, setSites] = useState<SiteItem[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [preset, setPreset] = useState<Preset>('7d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [siteId, setSiteId] = useState<number>(0);
  const [slaSec, setSlaSec] = useState<number>(60);
  const [metric, setMetric] = useState<TrendMetric>('conversations');
  /** 服务端（MySQL CURDATE）给出的「今天」，预设区间都相对它推算，避免 Node/浏览器时区差异 */
  const [today, setToday] = useState('');

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const load = useCallback(
    async (opts: { from?: string; to?: string; siteId?: number; slaSec?: number }) => {
      setLoading(true);
      try {
        const sp = new URLSearchParams();
        if (opts.from) sp.set('from', opts.from);
        if (opts.to) sp.set('to', opts.to);
        if (opts.siteId) sp.set('siteId', String(opts.siteId));
        if (opts.slaSec) sp.set('slaSec', String(opts.slaSec));
        const res = await fetch(`/api/admin/reports?${sp.toString()}`);
        const j = (await res.json()) as { ok: boolean; data?: { report: Report }; error?: string };
        if (!j.ok || !j.data) {
          notify(j.error ? tApi(j.error) : t('报表加载失败'));
          return;
        }
        setReport(j.data.report);
        setToday((prev) => prev || j.data!.report.range.to);
      } catch {
        notify(t('报表加载失败'));
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void (async () => {
      const meRes = await fetch('/api/auth/me');
      const meJson = (await meRes.json()) as {
        ok: boolean;
        data?: { agent: { role: string } | null; needsSetup: boolean };
      };
      if (meJson.data?.needsSetup) {
        router.push('/setup');
        return;
      }
      if (!meJson.data?.agent) {
        router.push('/login');
        return;
      }
      if (meJson.data.agent.role === 'agent') {
        router.push('/desk');
        return;
      }
      const sRes = await fetch('/api/admin/sites');
      const sJ = (await sRes.json()) as { ok: boolean; data?: { sites: SiteItem[] } };
      if (sJ.ok && sJ.data) setSites(sJ.data.sites);
      await load({});
    })();
  }, [router, load]);

  const applyPreset = (next: Preset) => {
    setPreset(next);
    const base = today || new Date().toISOString().slice(0, 10);
    if (next === 'custom') return;
    const days = next === 'today' ? 0 : next === '7d' ? 6 : 29;
    const nextFrom = shiftDate(base, -days);
    setFrom(nextFrom);
    setTo(base);
    void load({ from: nextFrom, to: base, siteId, slaSec });
  };

  const applyCustom = () => {
    if (!from || !to) return notify(t('请选择开始与结束日期'));
    setPreset('custom');
    void load({ from, to, siteId, slaSec });
  };

  const changeSite = (nextSiteId: number) => {
    setSiteId(nextSiteId);
    void load({ from: from || undefined, to: to || undefined, siteId: nextSiteId, slaSec });
  };

  const changeSla = (nextSla: number) => {
    setSlaSec(nextSla);
    void load({ from: from || undefined, to: to || undefined, siteId, slaSec: nextSla });
  };

  const exportHref = (type: string) => {
    const sp = new URLSearchParams();
    sp.set('type', type);
    if (from) sp.set('from', from);
    if (to) sp.set('to', to);
    if (siteId) sp.set('siteId', String(siteId));
    if (slaSec) sp.set('slaSec', String(slaSec));
    return withBase(`/api/admin/reports/export?${sp.toString()}`);
  };

  const trendPoints = useMemo(() => (report ? (report.trend as unknown as Array<Record<string, unknown>>) : []), [report]);
  const hourPoints = useMemo(() => (report ? (report.hours as unknown as Array<Record<string, unknown>>) : []), [report]);

  const kpi = report?.kpi;
  const maxTag = Math.max(1, ...(report?.tags.map((t) => t.conversations) ?? [1]));
  const maxSource = Math.max(1, ...(report?.sources.map((s) => s.messages) ?? [1]));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="h-14 bg-white/95 backdrop-blur border-b border-slate-200/90 px-6 flex items-center justify-between sticky top-0 z-30 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3">
          <BrandLogo size={28} className="rounded-lg" />
          <span className="font-bold text-sm text-slate-900 tracking-tight">{t('WaaChat 数据报表中心')}</span>
          <span className="hidden sm:inline text-xs text-slate-400 border-l border-slate-200 pl-3">
            {t('会话量 · 响应时效 · 客服绩效 · 满意度')}
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs">
          <LanguageSwitcher />
          <Link
            href="/admin"
            className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-medium transition-colors"
          >
            {t('返回管理后台')}
          </Link>
          <Link
            href="/desk"
            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-xs transition-colors"
          >
            {t('进入客服工作台')}
          </Link>
        </div>
      </header>

      {toast && (
        <div className="fixed top-16 right-6 z-50 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-xl shadow-lg">
          {toast}
        </div>
      )}

      <div className="max-w-6xl mx-auto p-6 space-y-6">
        {/* 筛选区 */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['today', t('今日')],
                ['7d', t('近 7 天')],
                ['30d', t('近 30 天')],
                ['custom', t('自定义')],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => applyPreset(k)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                  preset === k
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}

            <div className="flex items-center gap-1 text-sm text-slate-600 ml-2">
              <input
                type="date"
                aria-label={t('开始日期')}
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPreset('custom');
                }}
                className="border border-slate-200 rounded-lg px-2 py-1 text-sm"
              />
              <span>{t('至')}</span>
              <input
                type="date"
                aria-label={t('结束日期')}
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPreset('custom');
                }}
                className="border border-slate-200 rounded-lg px-2 py-1 text-sm"
              />
              <button
                onClick={applyCustom}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
              >
                {t('查询')}
              </button>
            </div>

            <select
              aria-label={t('站点筛选')}
              value={siteId}
              onChange={(e) => changeSite(Number(e.target.value))}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-sm text-slate-700"
            >
              <option value={0}>{t('全部站点')}</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}（{s.siteKey}）
                </option>
              ))}
            </select>

            <select
              aria-label={t('首响达标阈值')}
              value={slaSec}
              onChange={(e) => changeSla(Number(e.target.value))}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-sm text-slate-700"
            >
              <option value={30}>{t('首响达标：30 秒内')}</option>
              <option value={60}>{t('首响达标：60 秒内')}</option>
              <option value={180}>{t('首响达标：3 分钟内')}</option>
              <option value={300}>{t('首响达标：5 分钟内')}</option>
            </select>

            <button
              onClick={() => load({ from: from || undefined, to: to || undefined, siteId, slaSec })}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-100"
            >
              {loading ? t('加载中…') : t('刷新')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>
              {t('统计区间：')}<b className="text-slate-700">{report ? `${report.range.from} ~ ${report.range.to}` : '—'}</b>
              {report ? t('（{days} 天）', { days: report.range.days }) : ''}
            </span>
            <span className="mx-1">·</span>
            <span>{t('导出：')}</span>
            {(
              [
                ['overview', t('概览指标')],
                ['trend', t('每日趋势')],
                ['agents', t('客服绩效')],
                ['conversations', t('会话明细')],
              ] as const
            ).map(([type, label]) => (
              <a
                key={type}
                href={exportHref(type)}
                download
                className="px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                {label} CSV
              </a>
            ))}
          </div>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label={t('新增会话')}
            value={kpi ? String(kpi.conversations) : '—'}
            sub={kpi ? t('独立访客 {v}（新访客 {n}）', { v: kpi.visitors, n: kpi.newVisitors }) : ''}
          />
          <KpiCard
            label={t('解决率')}
            value={kpi ? pct(kpi.resolutionRate) : '—'}
            sub={kpi ? t('区间内解决 {a} · 当前未结束 {b}', { a: kpi.resolvedInRange, b: kpi.openNow }) : ''}
            accent="text-emerald-600"
          />
          <KpiCard
            label={t('平均首次响应')}
            value={kpi ? fmtDuration(kpi.avgFirstResponseSec, t) : '—'}
            sub={kpi ? t('首响覆盖率 {p}（{r}/{c}）', { p: pct(kpi.firstResponseRate), r: kpi.responded, c: kpi.conversations }) : ''}
            accent="text-blue-600"
          />
          <KpiCard
            label={t('{n} 秒内首响达标率', { n: report?.range.slaSec ?? slaSec })}
            value={kpi ? pct(kpi.slaRate) : '—'}
            sub={kpi ? t('达标 {a} / 已首响 {b}', { a: kpi.withinSla, b: kpi.responded }) : ''}
            accent="text-indigo-600"
          />
          <KpiCard
            label={t('平均等待接入')}
            value={kpi ? fmtDuration(kpi.avgWaitSec, t) : '—'}
            sub={t('排队 → 客服接入')}
          />
          <KpiCard
            label={t('平均解决耗时')}
            value={kpi ? fmtDuration(kpi.avgResolutionSec, t) : '—'}
            sub={t('会话创建 → 标记已解决')}
          />
          <KpiCard
            label={t('客户满意度')}
            value={kpi && kpi.csatAvg !== null ? `${kpi.csatAvg} / 5` : '—'}
            sub={kpi ? t('评价 {n} 条 · 评价率 {p}', { n: kpi.csatResponses, p: pct(kpi.csatRate) }) : ''}
            accent="text-amber-600"
          />
          <KpiCard
            label={t('消息总量')}
            value={kpi ? String(kpi.visitorMessages + kpi.agentMessages) : '—'}
            sub={kpi ? t('访客 {a} · 客服 {b}', { a: kpi.visitorMessages, b: kpi.agentMessages }) : ''}
          />
        </div>

        {/* 趋势 */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-semibold text-slate-900">{t('每日趋势')}</h2>
            <div className="flex gap-1">
              {(Object.keys(METRIC_LABEL) as TrendMetric[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMetric(m)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                    metric === m ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t(METRIC_LABEL[m])}
                </button>
              ))}
            </div>
          </div>
          <BarChart
            points={trendPoints}
            getValue={(p) => {
              const v = p[metric];
              return typeof v === 'number' ? v : Number(v ?? 0) || 0;
            }}
            getLabel={(p) => String(p.date)}
            color={metric === 'resolved' ? '#059669' : metric === 'messages' ? '#7c3aed' : '#2563eb'}
          />
        </div>

        {/* 客服绩效 */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-semibold text-slate-900 mb-3">{t('客服绩效')}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3">{t('客服')}</th>
                  <th className="py-2 px-3">{t('会话数')}</th>
                  <th className="py-2 px-3">{t('已解决')}</th>
                  <th className="py-2 px-3">{t('解决率')}</th>
                  <th className="py-2 px-3">{t('平均首响')}</th>
                  <th className="py-2 px-3">{t('平均解决耗时')}</th>
                  <th className="py-2 px-3">{t('工作台回复数')}</th>
                  <th className="py-2 px-3">{t('满意度')}</th>
                </tr>
              </thead>
              <tbody>
                {(report?.agents ?? []).map((a) => (
                  <tr key={a.agentId} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 pr-3">
                      <span className="font-medium text-slate-800">{a.displayName}</span>
                      {!a.isActive && <span className="ml-2 text-xs text-slate-400">{t('（已停用）')}</span>}
                    </td>
                    <td className="py-2 px-3">{a.conversations}</td>
                    <td className="py-2 px-3">{a.resolved}</td>
                    <td className="py-2 px-3">{pct(a.resolutionRate)}</td>
                    <td className="py-2 px-3">{fmtDuration(a.avgFirstResponseSec, t)}</td>
                    <td className="py-2 px-3">{fmtDuration(a.avgResolutionSec, t)}</td>
                    <td className="py-2 px-3">{a.replies}</td>
                    <td className="py-2 px-3">
                      {a.csatAvg !== null ? t('{avg} / 5（{count}）', { avg: a.csatAvg, count: a.csatResponses }) : '—'}
                    </td>
                  </tr>
                ))}
                {(report?.agents.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-slate-400 text-sm">
                      {t('暂无客服数据')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-400 mt-3">
            {t('口径：会话数 / 解决数 / 满意度按「当前归属客服」统计；转接过的会话计入最终接待人。回复数只统计在工作台发出的消息（IM 群内回复计入消息来源分布）。')}
          </p>
        </div>

        {/* 满意度 + 来源/标签 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">{t('满意度分布')}</h2>
            <div className="space-y-2">
              {[5, 4, 3, 2, 1].map((score) => {
                const n = kpi?.csatDistribution[score - 1] ?? 0;
                const total = kpi?.csatResponses ?? 0;
                const ratio = total > 0 ? n / total : 0;
                return (
                  <div key={score} className="flex items-center gap-3 text-sm">
                    <span className="w-12 text-slate-600">{t('{score} 分', { score })}</span>
                    <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400"
                        style={{ width: `${Math.round(ratio * 100)}%` }}
                      />
                    </div>
                    <span className="w-20 text-right text-slate-500 text-xs">
                      {n}（{pct(ratio)}）
                    </span>
                  </div>
                );
              })}
            </div>
            <h3 className="font-medium text-slate-800 text-sm mt-5 mb-2">{t('最新评价留言')}</h3>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {(report?.csatComments ?? []).map((c) => (
                <div key={c.conversationId} className="border border-slate-100 rounded-xl p-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>
                      {(c.visitorName || t('匿名访客'))} · {c.ticketNo}
                    </span>
                    <span className="text-amber-600 font-medium">{t('{score} 分', { score: c.score })}</span>
                  </div>
                  <div className="text-slate-700 mt-1 break-words">{c.comment}</div>
                </div>
              ))}
              {(report?.csatComments.length ?? 0) === 0 && (
                <div className="text-xs text-slate-400 py-4 text-center">{t('暂无评价留言')}</div>
              )}
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h2 className="font-semibold text-slate-900 mb-3">{t('消息来源分布')}</h2>
              <div className="space-y-2">
                {(report?.sources ?? []).map((s) => (
                  <div key={s.source} className="flex items-center gap-3 text-sm">
                    <span className="w-24 text-slate-600">{t(SOURCE_LABEL[s.source] ?? s.source)}</span>
                    <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500"
                        style={{ width: `${Math.round((s.messages / maxSource) * 100)}%` }}
                      />
                    </div>
                    <span className="w-16 text-right text-slate-500 text-xs">{s.messages}</span>
                  </div>
                ))}
                {(report?.sources.length ?? 0) === 0 && (
                  <div className="text-xs text-slate-400 py-4 text-center">{t('区间内没有消息')}</div>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5">
              <h2 className="font-semibold text-slate-900 mb-3">{t('标签分布')}</h2>
              <div className="space-y-2">
                {(report?.tags ?? []).map((t) => (
                  <div key={t.tagId} className="flex items-center gap-3 text-sm">
                    <span className="w-24 truncate text-slate-600">{t.name}</span>
                    <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.round((t.conversations / maxTag) * 100)}%`,
                          backgroundColor: t.color || '#3b82f6',
                        }}
                      />
                    </div>
                    <span className="w-16 text-right text-slate-500 text-xs">{t.conversations}</span>
                  </div>
                ))}
                {(report?.tags.length ?? 0) === 0 && (
                  <div className="text-xs text-slate-400 py-4 text-center">{t('区间内没有打标签的会话')}</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 时段分布 + 站点 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">{t('咨询时段分布（按小时）')}</h2>
            <BarChart
              points={hourPoints}
              getValue={(p) => Number(p.conversations ?? 0) || 0}
              getLabel={(p) => `${String(p.hour).padStart(2, '0')}:00`}
              color="#0ea5e9"
              height={140}
            />
          </div>
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900 mb-3">{t('站点分布')}</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="py-2">{t('站点')}</th>
                  <th className="py-2">{t('会话')}</th>
                  <th className="py-2">{t('已解决')}</th>
                </tr>
              </thead>
              <tbody>
                {(report?.sites ?? []).map((s) => (
                  <tr key={s.siteId} className="border-b border-slate-100 last:border-0">
                    <td className="py-2">
                      {s.name}
                      <span className="text-xs text-slate-400 ml-1">{s.siteKey}</span>
                    </td>
                    <td className="py-2">{s.conversations}</td>
                    <td className="py-2">{s.resolved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 电商转化与辅助成交（Sales Tracker · 批次 D） */}
        {report?.sales && (
          <div
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
            data-testid="reports-sales-section"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-slate-900">{t('电商转化与辅助成交 (Sales Tracker)')}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('统计通过 WaaChat.trackGoal() 上报的下单转化；近 7 天内参与聊天的订单自动归因为「客服辅助成交」。')}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                <div className="text-[11px] text-slate-500">{t('总转化笔数')}</div>
                <div className="text-xl font-bold text-slate-900 mt-1" data-testid="sales-goals-count">
                  {report.sales.goalsCount}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3">
                <div className="text-[11px] text-emerald-700">{t('客服辅助成交')}</div>
                <div className="text-xl font-bold text-emerald-800 mt-1" data-testid="sales-assisted-count">
                  {report.sales.assistedCount}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                <div className="text-[11px] text-slate-500">{t('总成交额')}</div>
                <div className="text-xl font-bold text-slate-900 mt-1">¥{report.sales.totalRevenue.toFixed(2)}</div>
              </div>
              <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 p-3">
                <div className="text-[11px] text-blue-700">{t('辅助成交额')}</div>
                <div className="text-xl font-bold text-blue-800 mt-1" data-testid="sales-assisted-revenue">
                  ¥{report.sales.assistedRevenue.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                <div className="text-[11px] text-slate-500">{t('平均客单价')}</div>
                <div className="text-xl font-bold text-slate-900 mt-1">¥{report.sales.avgOrderValue.toFixed(2)}</div>
              </div>
            </div>

            {report.sales.recentGoals.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200">
                      <th className="py-2">{t('订单 / 目标')}</th>
                      <th className="py-2">{t('访客')}</th>
                      <th className="py-2">{t('金额')}</th>
                      <th className="py-2">{t('归因客服')}</th>
                      <th className="py-2">{t('时间')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.sales.recentGoals.map((g) => (
                      <tr key={g.id} className="border-b border-slate-100 last:border-0">
                        <td className="py-2 font-medium text-slate-800">
                          {g.orderId ? `#${g.orderId}` : g.goalName}
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                            {g.goalName}
                          </span>
                        </td>
                        <td className="py-2 text-slate-600">{g.visitorName}</td>
                        <td className="py-2 font-semibold text-emerald-700">
                          {g.currency} {g.amount.toFixed(2)}
                        </td>
                        <td className="py-2 text-slate-600">
                          {g.agentName || (g.conversationId ? t('聊后转化') : '—')}
                        </td>
                        <td className="py-2 text-slate-400">{g.createdAt.slice(0, 16)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 口径说明 */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700 mb-1">{t('指标口径')}</div>
          <div>· {t('新增会话 / 独立访客 / 满意度：按区间内创建的会话统计。')}</div>
          <div>· {t('首次响应时长 = 访客第一条消息 → 客服第一条回复（工作台或 IM 回复都算）；访客没发过消息的会话不计入首响覆盖率与达标率。')}</div>
          <div>· {t('等待接入时长 = 进入排队 → 客服接单 / 自动分配；解决耗时 = 会话创建 → 标记已解决。')}</div>
          <div>· {t('解决率 = 区间内创建且已标记解决的会话 / 区间内创建的会话；「区间内解决」按解决时间落在区间内统计。')}</div>
          <div>· {t('时区以数据库服务器为准（东八区），日期为闭区间。')}</div>
        </div>
      </div>
    </div>
  );
}
