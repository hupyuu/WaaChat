'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { withBase } from '@/lib/base-path';

interface Attachment {
  url: string;
  name: string;
  mime: string;
  size: number;
}

interface ChatMessage {
  id: number;
  senderType: 'visitor' | 'agent' | 'system';
  senderName: string;
  msgType: string;
  content: string;
  attachments: Attachment[];
  createdAt: string;
}

interface QueueInfo {
  status: string;
  queued: boolean;
  /** 1 = 下一个被接待；不在队列里为 0 */
  position: number;
  waitingCount: number;
  assignedAgentName: string | null;
}

interface SessionData {
  site: {
    id: number;
    siteKey: string;
    name: string;
    widgetConfig: {
      primaryColor: string;
      title: string;
      subtitle: string;
      welcomeMessage: string;
    };
  };
  visitor: {
    id: number;
    visitorToken: string;
    name: string;
  };
  conversation: {
    id: number;
    ticketNo: string;
    status: string;
    csatScore: number | null;
  };
  messages: ChatMessage[];
  /** V1.5 · 批次 3：排队信息（手动接单 / 暂无可用客服时才会 queued） */
  queue?: QueueInfo | null;
}

function ChatInner() {
  const sp = useSearchParams();
  const siteKey = sp.get('site') || '';
  const token = sp.get('token') || '';
  const isEmbed = sp.get('embed') === '1';
  const pageUrl = sp.get('pageUrl') || '';

  const [session, setSession] = useState<SessionData | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [csatScore, setCsatScore] = useState(5);
  const [csatComment, setCsatComment] = useState('');
  const [csatDone, setCsatDone] = useState(false);
  /** 自动问候语（由宿主页面 widget.js 的触发器 postMessage 过来，不落库、不算真实消息） */
  const [greeting, setGreeting] = useState<{ agentName: string; message: string } | null>(null);
  const [queue, setQueue] = useState<QueueInfo | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 接收宿主页面转发的自动问候语；挂载后通知宿主「我已就绪」（应对 iframe 早已加载完的情况） */
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { source?: string; type?: string; agentName?: string; message?: string } | null;
      if (!d || d.source !== 'waachat-host' || d.type !== 'greeting' || !d.message) return;
      setGreeting((prev) => prev ?? { agentName: d.agentName || '客服', message: String(d.message) });
    };
    window.addEventListener('message', onMessage);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ source: 'waachat', type: 'ready' }, '*');
      }
    } catch {
      /* 跨域父窗口不可达时忽略 */
    }
    return () => window.removeEventListener('message', onMessage);
  }, []);

  /** Sneak peek：把「正在输入的内容」实时推给客服工作台 */
  const reportTyping = useCallback(
    (value: string) => {
      if (!session) return;
      const convId = session.conversation.id;
      const vt = session.visitor.visitorToken;
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(
        () => {
          void fetch('/api/chat/typing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Visitor-Token': vt },
            body: JSON.stringify({ conversationId: convId, visitorToken: vt, text: value.slice(0, 500) }),
          }).catch(() => {});
        },
        value ? 700 : 0,
      );
    },
    [session?.conversation.id, session?.visitor.visitorToken],
  );

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    });
  }, []);

  const initSession = useCallback(
    async (forceNew = false) => {
      if (!siteKey) {
        setError('缺少 site 参数（例如 /chat?site=waayun）');
        return;
      }
      setError('');
      const storageKey = `waachat_vt_${siteKey}`;
      const savedToken = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) || '' : '';
      try {
        const res = await fetch('/api/chat/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteKey,
            token: token || undefined,
            visitorToken: savedToken || undefined,
            pageUrl,
            forceNew,
          }),
        });
        const json = (await res.json()) as { ok: boolean; data?: SessionData; error?: string };
        if (!json.ok || !json.data) throw new Error(json.error || '连接客服失败');
        window.localStorage.setItem(storageKey, json.data.visitor.visitorToken);
        setSession(json.data);
        setMessages(json.data.messages || []);
        setQueue(json.data.queue ?? null);
        setCsatDone(Boolean(json.data.conversation.csatScore));
        scrollToBottom();
      } catch (e) {
        setError(e instanceof Error ? e.message : '连接客服失败');
      }
    },
    [siteKey, token, pageUrl, scrollToBottom],
  );

  useEffect(() => {
    void initSession(false);
  }, [initSession]);

  useEffect(() => {
    if (!session) return;
    const convId = session.conversation.id;
    const vt = session.visitor.visitorToken;
    const es = new EventSource(`/api/stream/chat/${convId}?visitorToken=${encodeURIComponent(vt)}`);

    const refresh = async () => {
      try {
        const res = await fetch(`/api/chat/conversations/${convId}/messages`, {
          headers: { 'X-Visitor-Token': vt },
        });
        const json = (await res.json()) as {
          ok: boolean;
          data?: { conversation: SessionData['conversation']; messages: ChatMessage[]; queue?: QueueInfo | null };
        };
        if (json.ok && json.data) {
          setMessages(json.data.messages);
          setSession((prev) => (prev ? { ...prev, conversation: json.data!.conversation } : prev));
          if ('queue' in json.data) setQueue(json.data.queue ?? null);
          scrollToBottom();
        }
      } catch {
        // ignore
      }
    };

    es.addEventListener('message.created', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { payload?: { message?: ChatMessage } };
        const m = parsed.payload?.message;
        if (m) {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
          scrollToBottom();
          if (m.senderType === 'agent' && isEmbed && window.parent !== window) {
            window.parent.postMessage({ source: 'waachat', type: 'unread', count: 1 }, '*');
          }
          void fetch(`/api/chat/conversations/${convId}/read`, {
            method: 'POST',
            headers: { 'X-Visitor-Token': vt },
          }).catch(() => {});
        } else {
          void refresh();
        }
      } catch {
        void refresh();
      }
    });

    es.addEventListener('conversation.updated', () => {
      void refresh();
    });

    return () => es.close();
  }, [session?.conversation.id, session?.visitor.visitorToken, isEmbed, scrollToBottom]);

  /** V1.5 · 批次 3：排队中每 10 秒刷新一次位次（被自动分配 / 客服接单后横幅自动消失） */
  useEffect(() => {
    if (!session || !queue?.queued) return;
    const convId = session.conversation.id;
    const vt = session.visitor.visitorToken;
    const siteKey = session.site.siteKey;
    let cancelled = false;
    const poll = async () => {
      try {
        const qs = new URLSearchParams({ siteKey, visitorToken: vt, conversationId: String(convId) });
        const res = await fetch(`/api/chat/queue?${qs.toString()}`, { headers: { 'X-Visitor-Token': vt } });
        const json = (await res.json()) as { ok: boolean; data?: QueueInfo };
        if (!cancelled && json.ok && json.data) {
          setQueue(json.data);
          if (json.data.assignedAgentName) {
            setSession((prev) =>
              prev
                ? {
                    ...prev,
                    conversation: { ...prev.conversation, status: json.data!.status },
                  }
                : prev,
            );
          }
        }
      } catch {
        // ignore
      }
    };
    const timer = setInterval(() => void poll(), 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [session?.conversation.id, session?.visitor.visitorToken, session?.site.siteKey, queue?.queued]);

  const sendMessage = async (content: string, attachments: Attachment[] = []) => {
    if (!session || sending) return;
    if (!content.trim() && attachments.length === 0) return;
    setSending(true);
    try {
      const res = await fetch(`/api/chat/conversations/${session.conversation.id}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Visitor-Token': session.visitor.visitorToken,
        },
        body: JSON.stringify({ content, attachments }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { message: ChatMessage; queue?: QueueInfo | null };
        error?: string;
      };
      if (!json.ok) throw new Error(json.error || '发送失败');
      if (json.data && 'queue' in json.data) setQueue(json.data.queue ?? null);
      if (json.data?.message) {
        setMessages((prev) => (prev.some((x) => x.id === json.data!.message.id) ? prev : [...prev, json.data!.message]));
        scrollToBottom();
      }
      setText('');
      reportTyping('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '发送失败');
    } finally {
      setSending(false);
    }
  };

  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/uploads', { method: 'POST', body: fd });
      const json = (await res.json()) as { ok: boolean; data?: Attachment; error?: string };
      if (!json.ok || !json.data) throw new Error(json.error || '上传失败');
      await sendMessage('', [json.data]);
    } catch (e) {
      setError(e instanceof Error ? e.message : '上传失败');
    } finally {
      setUploading(false);
    }
  };

  const submitCsat = async () => {
    if (!session) return;
    await fetch(`/api/chat/conversations/${session.conversation.id}/csat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Visitor-Token': session.visitor.visitorToken,
      },
      body: JSON.stringify({ score: csatScore, comment: csatComment }),
    });
    setCsatDone(true);
  };

  const primary = session?.site.widgetConfig.primaryColor || '#2563eb';

  if (error && !session) {
    return (
      <div className="h-screen flex items-center justify-center p-6 bg-slate-50 text-center">
        <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm">
          <div className="text-red-600 font-medium mb-2">无法连接到客服</div>
          <div className="text-xs text-slate-500">{error}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-white">
      <div
        className="px-4 py-3 text-white flex items-center justify-between shrink-0"
        style={{ backgroundColor: primary }}
      >
        <div>
          <div className="font-semibold text-sm flex items-center gap-2">
            <span>{session?.site.widgetConfig.title || '在线客服'}</span>
            {session?.conversation.ticketNo && (
              <span className="text-[11px] bg-white/20 px-1.5 py-0.5 rounded">#{session.conversation.ticketNo}</span>
            )}
          </div>
          <div className="text-xs text-white/85">{session?.site.widgetConfig.subtitle || '实时在线为您解答'}</div>
        </div>
        <div className="flex items-center gap-2">
          {session?.conversation.status === 'resolved' && (
            <button
              onClick={() => void initSession(true)}
              className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-md"
            >
              新对话
            </button>
          )}
          {isEmbed && (
            <button
              onClick={() => window.parent.postMessage({ source: 'waachat', type: 'close' }, '*')}
              className="w-7 h-7 rounded-full hover:bg-white/20 flex items-center justify-center text-lg leading-none"
              aria-label="关闭"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {queue?.queued && session?.conversation.status !== 'resolved' && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center gap-2 shrink-0">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
          <span>
            正在为您排队，当前第 <b>{Math.max(1, queue.position)}</b> 位
            {queue.waitingCount > 1 ? `（共 ${queue.waitingCount} 人在等待）` : ''}，客服接入后会第一时间回复您。
          </span>
        </div>
      )}

      <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
        {session?.site.widgetConfig.welcomeMessage && (
          <div className="flex justify-start">
            <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 shadow-xs">
              {session.site.widgetConfig.welcomeMessage}
            </div>
          </div>
        )}

        {greeting && (
          <div className="flex flex-col items-start">
            <div className="text-[11px] text-slate-400 mb-1 px-1">
              {greeting.agentName} · 自动问候
            </div>
            <div className="max-w-[82%] rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 shadow-xs whitespace-pre-wrap break-words">
              {greeting.message}
            </div>
          </div>
        )}

        {messages.map((m) => {
          const isVisitor = m.senderType === 'visitor';
          // V1.5 · 批次 3：系统消息（分配 / 转接 / 排队提示）居中灰字，不占用气泡
          if (m.senderType === 'system') {
            return (
              <div key={m.id} className="flex justify-center">
                <div className="max-w-[86%] text-[11px] text-slate-500 bg-slate-200/60 rounded-full px-3 py-1 text-center">
                  {m.content}
                </div>
              </div>
            );
          }
          return (
            <div key={m.id} className={`flex flex-col ${isVisitor ? 'items-end' : 'items-start'}`}>
              <div className="text-[11px] text-slate-400 mb-1 px-1">
                {isVisitor ? '我' : m.senderName} · {m.createdAt.slice(11, 16)}
              </div>
              <div
                className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${
                  isVisitor
                    ? 'text-white rounded-tr-sm'
                    : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm shadow-xs'
                }`}
                style={isVisitor ? { backgroundColor: primary } : undefined}
              >
                {m.content && <div>{m.content}</div>}
                {m.attachments?.map((att, idx) => (
                  <div key={idx} className="mt-1.5">
                    {att.mime.startsWith('image/') ? (
                      <a href={withBase(att.url)} target="_blank" rel="noreferrer">
                        <img src={withBase(att.url)} alt={att.name} className="max-w-[220px] rounded-lg border border-black/10" />
                      </a>
                    ) : (
                      <a href={withBase(att.url)} target="_blank" rel="noreferrer" className="underline text-xs">
                        📎 {att.name}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {session?.conversation.status === 'resolved' && !csatDone && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-center space-y-2">
            <div className="text-sm font-medium text-slate-800">本次会话已结束，请为客服打分</div>
            <div className="flex justify-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => setCsatScore(n)}
                  className={`text-2xl ${n <= csatScore ? 'text-amber-400' : 'text-slate-300'}`}
                >
                  ★
                </button>
              ))}
            </div>
            <input
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              placeholder="可选：留下您的建议…"
              value={csatComment}
              onChange={(e) => setCsatComment(e.target.value)}
            />
            <button
              onClick={submitCsat}
              className="px-4 py-1.5 text-xs text-white rounded-lg"
              style={{ backgroundColor: primary }}
            >
              提交评价
            </button>
          </div>
        )}
      </div>

      {error && <div className="px-3 py-1.5 text-xs text-red-600 bg-red-50 border-t border-red-100">{error}</div>}

      <div className="p-3 border-t border-slate-200 bg-white shrink-0">
        <div className="flex items-end gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 text-sm shrink-0"
            title="发送图片/文件"
          >
            {uploading ? '…' : '📎'}
          </button>
          <textarea
            rows={2}
            className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="输入消息，Enter 发送（支持粘贴截图）…"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              reportTyping(e.target.value);
            }}
            onPaste={(e) => {
              const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith('image/'));
              const f = item?.getAsFile();
              if (f) {
                e.preventDefault();
                void uploadFile(f);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(text);
              }
            }}
          />
          <button
            type="button"
            disabled={sending || !text.trim()}
            onClick={() => void sendMessage(text)}
            className="px-4 py-2 rounded-xl text-white text-sm font-medium shrink-0 disabled:opacity-50"
            style={{ backgroundColor: primary }}
          >
            发送
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="h-screen flex items-center justify-center text-sm text-slate-400">加载中…</div>}>
      <ChatInner />
    </Suspense>
  );
}
