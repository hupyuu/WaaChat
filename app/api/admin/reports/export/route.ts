import { requireAdmin } from '@/lib/auth';
import { handleApiError } from '@/lib/http';
import {
  SOURCE_LABEL,
  STATUS_LABEL,
  getReportOverview,
  listConversationReport,
  normalizeReportRange,
  toCsv,
} from '@/lib/repos/reports';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/reports/export?type=conversations|agents|trend|overview&from=&to=&siteId=
 * 导出 CSV（带 BOM，Excel 双击不乱码）
 */
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const sp = new URL(req.url).searchParams;
    const type = sp.get('type') || 'conversations';
    const range = await normalizeReportRange({
      siteId: sp.get('siteId') ? Number(sp.get('siteId')) : null,
      from: sp.get('from'),
      to: sp.get('to'),
      slaSec: sp.get('slaSec') ? Number(sp.get('slaSec')) : null,
    });

    let csv: string;
    if (type === 'conversations') {
      const rows = await listConversationReport(range);
      csv = toCsv(
        [
          '工单号',
          '站点',
          '访客',
          '邮箱',
          '电话',
          '状态',
          '接待客服',
          '创建时间',
          '首次响应时间',
          '解决时间',
          '首响耗时(秒)',
          '解决耗时(秒)',
          '满意度(1-5)',
          '满意度评价',
          '访客消息数',
          '客服消息数',
          '标签',
        ],
        rows.map((r) => [
          r.ticketNo,
          r.siteName,
          r.visitorName,
          r.visitorEmail,
          r.visitorPhone,
          STATUS_LABEL[r.status] ?? r.status,
          r.agentName,
          r.createdAt,
          r.firstResponseAt ?? '',
          r.resolvedAt ?? '',
          r.firstResponseSec ?? '',
          r.resolutionSec ?? '',
          r.csatScore ?? '',
          r.csatComment,
          r.visitorMessages,
          r.agentMessages,
          r.tags,
        ]),
      );
    } else {
      const report = await getReportOverview(range);
      const { kpi } = report;
      if (type === 'agents') {
        csv = toCsv(
          [
            '客服',
            '角色',
            '启用',
            '会话数',
            '已解决',
            '解决率',
            '平均首响(秒)',
            '平均解决耗时(秒)',
            '工作台回复数',
            '满意度评价数',
            '平均满意度',
          ],
          report.agents.map((a) => [
            a.displayName,
            a.role,
            a.isActive ? '是' : '否',
            a.conversations,
            a.resolved,
            `${Math.round(a.resolutionRate * 100)}%`,
            a.avgFirstResponseSec ?? '',
            a.avgResolutionSec ?? '',
            a.replies,
            a.csatResponses,
            a.csatAvg ?? '',
          ]),
        );
      } else if (type === 'trend') {
        csv = toCsv(
          ['日期', '新增会话', '已解决', '消息数', '平均首响(秒)', '平均满意度'],
          report.trend.map((t) => [
            t.date,
            t.conversations,
            t.resolved,
            t.messages,
            t.avgFirstResponseSec ?? '',
            t.csatAvg ?? '',
          ]),
        );
      } else if (type === 'overview') {
        csv = toCsv(
          ['指标', '数值'],
          [
            ['统计区间', `${range.from} ~ ${range.to}`],
            ['新增会话', kpi.conversations],
            ['区间内解决', kpi.resolvedInRange],
            ['已解决(按创建会话)', kpi.resolvedOfCreated],
            ['解决率', `${Math.round(kpi.resolutionRate * 100)}%`],
            ['当前未结束', kpi.openNow],
            ['独立访客', kpi.visitors],
            ['新增访客', kpi.newVisitors],
            ['访客消息', kpi.visitorMessages],
            ['客服消息', kpi.agentMessages],
            ['已首响会话', kpi.responded],
            ['首响覆盖率', `${Math.round(kpi.firstResponseRate * 100)}%`],
            ['平均首响(秒)', kpi.avgFirstResponseSec ?? ''],
            [`${range.slaSec} 秒内首响`, kpi.withinSla],
            ['首响达标率', `${Math.round(kpi.slaRate * 100)}%`],
            ['平均等待接入(秒)', kpi.avgWaitSec ?? ''],
            ['平均解决耗时(秒)', kpi.avgResolutionSec ?? ''],
            ['满意度评价数', kpi.csatResponses],
            ['评价率', `${Math.round(kpi.csatRate * 100)}%`],
            ['平均满意度', kpi.csatAvg ?? ''],
            ...report.sources.map((s) => [
              `消息来源·${SOURCE_LABEL[s.source] ?? s.source}`,
              s.messages,
            ] as [string, number]),
          ],
        );
      } else {
        return new Response(JSON.stringify({ ok: false, error: '不支持的导出类型' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
    }

    const filename = `waachat-${type}-${range.from}_${range.to}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
