import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { execute, queryOne } from '@/lib/db';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';
import { publishDeskEvent } from '@/lib/realtime';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

function safeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (/^https?:\/\//i.test(s) || (s.startsWith('/') && !s.startsWith('//'))) return s.slice(0, 512);
  return '';
}

function parseMeta(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : {};
}

/**
 * 批次 D：电商 JS SDK 上报接口
 * 支持 type: 'cart' | 'product' | 'customer' | 'goal'
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      token?: string;
      visitorToken?: string;
      type?: 'cart' | 'product' | 'customer' | 'goal';
      payload?: Record<string, unknown>;
    };

    const resolved = await resolveVisitorIdentity({
      siteKey: body.siteKey,
      token: body.token,
      visitorToken: req.headers.get('x-visitor-token') || body.visitorToken,
    });
    if (!resolved.ok) return fail(resolved.message, resolved.status, undefined, headers);

    const { site, visitor } = resolved;
    const type = body.type;
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    if (!type || !['cart', 'product', 'customer', 'goal'].includes(type)) {
      return fail('不支持的事件类型', 400, undefined, headers);
    }

    const row = await queryOne<{ name: string; email: string; phone: string; meta_json: unknown }>(
      'SELECT name, email, phone, meta_json FROM lc_visitors WHERE id = ? LIMIT 1',
      [visitor.id],
    );
    const meta = parseMeta(row?.meta_json);
    const ecom = parseMeta(meta.ecommerce);
    const nowIso = new Date().toISOString();

    if (type === 'cart') {
      const rawItems = Array.isArray(payload.items) ? payload.items.slice(0, 20) : [];
      const items = rawItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          title: String(it.title || it.name || '商品').slice(0, 120),
          price: Number(it.price ?? 0) || 0,
          qty: Math.max(1, Math.min(999, Math.floor(Number(it.qty ?? it.quantity ?? 1) || 1))),
          sku: it.sku ? String(it.sku).slice(0, 64) : undefined,
          imageUrl: safeUrl(it.imageUrl || it.image) || undefined,
          url: safeUrl(it.url || it.productUrl) || undefined,
        }));
      const computedTotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
      const total =
        payload.total !== undefined && Number.isFinite(Number(payload.total))
          ? Number(payload.total)
          : Number(computedTotal.toFixed(2));
      const currency = String(payload.currency || 'CNY').slice(0, 12) || 'CNY';

      ecom.cart = { items, total, currency, updatedAt: nowIso };
      meta.ecommerce = ecom;
      await execute('UPDATE lc_visitors SET meta_json = ?, last_seen_at = NOW() WHERE id = ?', [
        JSON.stringify(meta),
        visitor.id,
      ]);
      return ok({ saved: 'cart', itemCount: items.length, total, currency }, 200, headers);
    }

    if (type === 'product') {
      const title = String(payload.title || payload.name || '').trim().slice(0, 160);
      if (!title) return fail('缺少商品名称', 400, undefined, headers);
      ecom.viewingProduct = {
        title,
        price: Number(payload.price ?? 0) || 0,
        currency: String(payload.currency || 'CNY').slice(0, 12) || 'CNY',
        sku: payload.sku ? String(payload.sku).slice(0, 64) : undefined,
        imageUrl: safeUrl(payload.imageUrl || payload.image) || undefined,
        url: safeUrl(payload.url || payload.productUrl) || undefined,
        updatedAt: nowIso,
      };
      meta.ecommerce = ecom;
      await execute('UPDATE lc_visitors SET meta_json = ?, last_seen_at = NOW() WHERE id = ?', [
        JSON.stringify(meta),
        visitor.id,
      ]);
      return ok({ saved: 'product' }, 200, headers);
    }

    if (type === 'customer') {
      const nextName =
        typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim().slice(0, 80) : row?.name || '访客';
      const nextEmail =
        typeof payload.email === 'string' && payload.email.trim()
          ? payload.email.trim().slice(0, 128)
          : row?.email || '';
      const nextPhone =
        typeof payload.phone === 'string' && payload.phone.trim()
          ? payload.phone.trim().slice(0, 48)
          : row?.phone || '';
      const customerInfo: Record<string, unknown> = {
        ...(parseMeta(ecom.customer)),
        updatedAt: nowIso,
      };
      if (payload.tier !== undefined) customerInfo.tier = String(payload.tier).slice(0, 40);
      if (payload.totalOrders !== undefined) customerInfo.totalOrders = Number(payload.totalOrders) || 0;
      if (payload.totalSpent !== undefined) customerInfo.totalSpent = Number(payload.totalSpent) || 0;
      if (payload.currency !== undefined) customerInfo.currency = String(payload.currency).slice(0, 12);

      ecom.customer = customerInfo;
      meta.ecommerce = ecom;
      await execute(
        'UPDATE lc_visitors SET name = ?, email = ?, phone = ?, meta_json = ?, last_seen_at = NOW() WHERE id = ?',
        [nextName, nextEmail, nextPhone, JSON.stringify(meta), visitor.id],
      );
      return ok({ saved: 'customer' }, 200, headers);
    }

    // type === 'goal' (转化 / 成交追踪)
    const goalName = String(payload.name || payload.goalName || 'purchase').trim().slice(0, 80) || 'purchase';
    const orderId = String(payload.orderId || '').trim().slice(0, 80);
    const amount = Math.max(0, Number(payload.amount ?? 0) || 0);
    const currency = String(payload.currency || 'CNY').trim().slice(0, 12) || 'CNY';

    // 若传了 orderId，先做幂等去重，防止支付成功页刷新重复统计
    if (orderId) {
      const dup = await queryOne<{ id: number }>(
        'SELECT id FROM lc_sales_goals WHERE site_id = ? AND order_id = ? LIMIT 1',
        [site.id, orderId],
      );
      if (dup) {
        return ok({ saved: 'goal', duplicate: true, goalId: dup.id }, 200, headers);
      }
    }

    // 自动归因：查找该访客近 7 天内最近一次会话及接待客服
    const recentConv = await queryOne<{ id: number; assigned_agent_id: number | null }>(
      `SELECT id, assigned_agent_id
         FROM lc_conversations
        WHERE site_id = ? AND visitor_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
        ORDER BY id DESC
        LIMIT 1`,
      [site.id, visitor.id],
    );

    const ins = await execute(
      `INSERT INTO lc_sales_goals
        (site_id, visitor_id, conversation_id, assigned_agent_id, goal_name, order_id, amount, currency, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        site.id,
        visitor.id,
        recentConv?.id ?? null,
        recentConv?.assigned_agent_id ?? null,
        goalName,
        orderId,
        amount,
        currency,
        payload.meta && typeof payload.meta === 'object' ? JSON.stringify(payload.meta) : null,
      ],
    );

    ecom.lastOrder = { goalName, orderId, amount, currency, at: nowIso };
    meta.ecommerce = ecom;
    await execute('UPDATE lc_visitors SET meta_json = ?, last_seen_at = NOW() WHERE id = ?', [
      JSON.stringify(meta),
      visitor.id,
    ]);

    if (recentConv?.id) {
      await publishDeskEvent({
        type: 'conversation.updated',
        conversationId: recentConv.id,
        siteId: site.id,
        payload: { salesGoal: { id: ins.insertId, goalName, orderId, amount, currency } },
      });
    }

    return ok(
      {
        saved: 'goal',
        goalId: ins.insertId,
        attributedConversationId: recentConv?.id ?? null,
        attributedAgentId: recentConv?.assigned_agent_id ?? null,
      },
      201,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
