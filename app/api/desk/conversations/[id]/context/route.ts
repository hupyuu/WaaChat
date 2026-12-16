import { requireAgent } from '@/lib/auth';
import { fetchSiteContext, type ContextCardItem, type ContextCardSection } from '@/lib/context-webhook';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { query } from '@/lib/db';
import { getConversationById, getVisitorById } from '@/lib/repos/conversations';
import { getSiteById } from '@/lib/repos/sites';

function fmtMoney(amount: unknown, currency = 'CNY'): string {
  const map: Record<string, string> = { CNY: '¥', RMB: '¥', USD: '$', EUR: '€', GBP: '£', HKD: 'HK$' };
  const sym = map[String(currency || 'CNY').toUpperCase()] ?? `${currency} `;
  const n = Number(amount ?? 0);
  return `${sym}${Number.isFinite(n) ? n.toFixed(2).replace(/\.00$/, '') : '0'}`;
}

function buildBuiltinSections(
  meta: Record<string, unknown>,
  recentGoals: Array<{ goal_name: string; order_id: string; amount: string | number; currency: string; created_at: string }>,
): ContextCardSection[] {
  const sections: ContextCardSection[] = [];
  const ecom = (meta.ecommerce && typeof meta.ecommerce === 'object' ? meta.ecommerce : {}) as Record<string, unknown>;

  // 1. 当前浏览商品
  const prod = ecom.viewingProduct as Record<string, unknown> | undefined;
  if (prod && typeof prod === 'object' && prod.title) {
    sections.push({
      title: '当前浏览商品',
      items: [
        {
          label: String(prod.title),
          value: fmtMoney(prod.price, String(prod.currency || 'CNY')) + (prod.sku ? ` · ${prod.sku}` : ''),
          badge: 'info',
          image: typeof prod.imageUrl === 'string' ? prod.imageUrl : undefined,
          imageShape: 'rounded',
          href: typeof prod.url === 'string' ? prod.url : undefined,
        },
      ],
    });
  }

  // 2. 实时购物车
  const cart = ecom.cart as Record<string, unknown> | undefined;
  if (cart && typeof cart === 'object' && Array.isArray(cart.items) && cart.items.length > 0) {
    const currency = String(cart.currency || 'CNY');
    const items: ContextCardItem[] = (cart.items as Array<Record<string, unknown>>).slice(0, 6).map((it) => ({
      label: String(it.title || '商品'),
      value: `${fmtMoney(it.price, currency)} × ${Number(it.qty || 1)}`,
      image: typeof it.imageUrl === 'string' ? it.imageUrl : undefined,
      imageShape: 'rounded',
      href: typeof it.url === 'string' ? it.url : undefined,
    }));
    items.push({
      label: '购物车合计',
      value: fmtMoney(cart.total, currency),
      badge: 'ok',
    });
    sections.push({
      title: `购物车 (${cart.items.length} 件)`,
      items,
    });
  }

  // 3. 客户属性 / 聊前表单补充信息
  const cust = ecom.customer as Record<string, unknown> | undefined;
  const preChat = meta.preChat as Record<string, unknown> | undefined;
  const profileItems: ContextCardItem[] = [];
  if (cust && typeof cust === 'object') {
    if (cust.tier) profileItems.push({ label: '会员等级', value: String(cust.tier), badge: 'ok' });
    if (cust.totalOrders !== undefined) {
      profileItems.push({ label: '历史订单数', value: String(cust.totalOrders) });
    }
    if (cust.totalSpent !== undefined) {
      profileItems.push({ label: '累计消费', value: fmtMoney(cust.totalSpent, String(cust.currency || 'CNY')) });
    }
  }
  if (preChat && typeof preChat === 'object') {
    for (const [k, v] of Object.entries(preChat)) {
      if (k === 'name' || k === 'email' || k === 'phone' || !v) continue;
      profileItems.push({
        label: k === 'orderNo' ? '聊前订单号' : k === 'topic' ? '咨询类型' : k,
        value: String(v),
        badge: k === 'orderNo' ? 'warn' : undefined,
      });
    }
  }
  if (profileItems.length > 0) {
    sections.push({ title: '电商客户 / 聊前信息', items: profileItems });
  }

  // 4. 转化订单（Sales Tracker）
  if (recentGoals.length > 0) {
    sections.push({
      title: '已追踪转化 / 订单',
      items: recentGoals.map((g) => ({
        label: g.order_id ? `#${g.order_id}` : g.goal_name,
        value: `${fmtMoney(g.amount, g.currency)} · ${String(g.created_at).slice(0, 16)}`,
        badge: 'ok',
      })),
    });
  }

  return sections;
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const [site, visitor, recentGoals] = await Promise.all([
      getSiteById(conv.siteId),
      getVisitorById(conv.visitorId),
      query<{ goal_name: string; order_id: string; amount: string | number; currency: string; created_at: string }>(
        'SELECT goal_name, order_id, amount, currency, created_at FROM lc_sales_goals WHERE visitor_id = ? ORDER BY id DESC LIMIT 5',
        [conv.visitorId],
      ),
    ]);
    if (!site || !visitor) return fail('数据不完整', 404);

    const webhookSections = site.contextWebhookUrl
      ? await fetchSiteContext({
          url: site.contextWebhookUrl,
          siteKey: site.siteKey,
          siteSecret: site.siteSecret,
          externalUserId: visitor.externalUserId,
          visitorName: visitor.name,
          email: visitor.email,
          phone: visitor.phone,
        })
      : null;

    const builtinSections = buildBuiltinSections(visitor.meta || {}, recentGoals);

    return ok({
      visitor,
      sections: [...builtinSections, ...(webhookSections ?? [])],
      hasWebhook: Boolean(site.contextWebhookUrl) || builtinSections.length > 0,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
