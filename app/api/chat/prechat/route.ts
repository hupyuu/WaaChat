import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { execute, queryOne } from '@/lib/db';
import { addMessage } from '@/lib/repos/conversations';
import { getSiteByKey } from '@/lib/repos/sites';
import { publishDeskEvent } from '@/lib/realtime';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 批次 B：访客提交聊前表单（Pre-chat Survey）
 * 更新访客姓名 / 邮箱 / 手机及自定义字段（如订单号、咨询类型），并写入系统摘要方便客服查看。
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      visitorToken?: string;
      conversationId?: number;
      fields?: Record<string, string>;
    };
    const siteKey = (body.siteKey || '').trim();
    const visitorToken = (req.headers.get('x-visitor-token') || body.visitorToken || '').trim();
    if (!siteKey) return fail('缺少 siteKey', 400, undefined, headers);
    if (!visitorToken) return fail('缺少访客凭证', 401, undefined, headers);

    const site = await getSiteByKey(siteKey);
    if (!site || !site.isActive) return fail('站点不存在或已停用', 404, undefined, headers);

    const visitor = await queryOne<{
      id: number;
      name: string;
      email: string;
      phone: string;
      meta_json: string | Record<string, unknown> | null;
      is_banned: number;
    }>(
      'SELECT id, name, email, phone, meta_json, is_banned FROM lc_visitors WHERE site_id = ? AND visitor_token = ? LIMIT 1',
      [site.id, visitorToken],
    );
    if (!visitor) return fail('访客不存在', 404, undefined, headers);
    if (visitor.is_banned) return fail('当前访客已被限制访问', 403, undefined, headers);

    const rawFields = body.fields && typeof body.fields === 'object' ? body.fields : {};
    const fieldsDef = site.widgetConfig.preChatFields ?? [];
    const cleaned: Record<string, string> = {};
    const summaryParts: string[] = [];

    for (const def of fieldsDef) {
      const val = typeof rawFields[def.key] === 'string' ? rawFields[def.key].trim().slice(0, 200) : '';
      if (def.required && !val) {
        return fail(`请填写「${def.label}」`, 400, undefined, headers);
      }
      if (def.type === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
        return fail('邮箱格式不正确', 400, undefined, headers);
      }
      if (val) {
        cleaned[def.key] = val;
        if (def.key !== 'name') {
          summaryParts.push(`${def.label}：${val}`);
        }
      }
    }

    let existingMeta: Record<string, unknown> = {};
    if (typeof visitor.meta_json === 'string') {
      try {
        existingMeta = JSON.parse(visitor.meta_json) as Record<string, unknown>;
      } catch {
        existingMeta = {};
      }
    } else if (visitor.meta_json && typeof visitor.meta_json === 'object') {
      existingMeta = { ...visitor.meta_json };
    }

    const nextMeta = {
      ...existingMeta,
      preChatCompleted: true,
      preChat: cleaned,
    };

    const nextName = cleaned.name || visitor.name;
    const nextEmail = cleaned.email || visitor.email;
    const nextPhone = cleaned.phone || visitor.phone;

    await execute(
      'UPDATE lc_visitors SET name = ?, email = ?, phone = ?, meta_json = ? WHERE id = ?',
      [nextName.slice(0, 80), nextEmail.slice(0, 128), nextPhone.slice(0, 48), JSON.stringify(nextMeta), visitor.id],
    );

    // 若绑定了会话且填了补充信息，写一条系统提示方便客服在工作台一眼看到
    if (body.conversationId && Number.isInteger(body.conversationId) && body.conversationId > 0) {
      const conv = await queryOne<{ id: number }>(
        'SELECT id FROM lc_conversations WHERE id = ? AND visitor_id = ? LIMIT 1',
        [body.conversationId, visitor.id],
      );
      if (conv && summaryParts.length > 0) {
        const msg = await addMessage({
          conversationId: conv.id,
          senderType: 'system',
          senderName: '系统',
          msgType: 'system',
          content: `聊前信息 · ${summaryParts.join(' · ')}`,
          source: 'web',
        });
        await publishDeskEvent({
          type: 'conversation.updated',
          conversationId: conv.id,
          payload: { message: msg },
        });
      }
    }

    return ok(
      {
        visitor: {
          id: visitor.id,
          name: nextName,
          email: nextEmail,
          phone: nextPhone,
          preChatCompleted: true,
        },
        preChat: cleaned,
      },
      200,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
