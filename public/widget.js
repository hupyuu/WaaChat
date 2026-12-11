(function () {
  if (window.__WAACHAT_LOADED__) return;
  window.__WAACHAT_LOADED__ = true;

  var script = document.currentScript;
  if (!script) return;
  // 自动识别部署根地址：支持独立域名/端口，也支持子路径部署（如 https://x.com/kf/widget.js）
  var srcUrl = new URL(script.src);
  var autoBase = srcUrl.origin + srcUrl.pathname.replace(/\/widget\.js$/, '');
  var baseUrl = (script.getAttribute('data-base-url') || autoBase).replace(/\/+$/, '');
  var siteKey = script.getAttribute('data-site') || '';
  var token = script.getAttribute('data-token') || '';
  var color = script.getAttribute('data-color') || '#2563eb';
  var pos = script.getAttribute('data-position') === 'left' ? 'left' : 'right';
  if (!siteKey) return;

  var open = false;
  var unread = 0;

  var root = document.createElement('div');
  root.id = 'waachat-widget-root';
  root.style.cssText =
    'position:fixed;bottom:20px;' +
    pos +
    ':20px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

  var panel = document.createElement('div');
  panel.style.cssText =
    'display:none;width:380px;max-width:calc(100vw - 24px);height:580px;max-height:calc(100vh - 96px);' +
    'margin-bottom:12px;border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(15,23,42,.22);' +
    'border:1px solid rgba(15,23,42,.08);background:#fff;';

  var iframe = null;

  function liveToken() {
    return script.getAttribute('data-token') || token || '';
  }

  function buildChatUrl(tok) {
    return (
      baseUrl.replace(/\/+$/, '') +
      '/chat?site=' +
      encodeURIComponent(siteKey) +
      (tok ? '&token=' + encodeURIComponent(tok) : '') +
      '&embed=1&pageUrl=' +
      encodeURIComponent(window.location.href)
    );
  }

  /**
   * ★ iframe 懒加载：只有访客**第一次点开**聊天窗口时才创建。
   *   原因：/chat 页面挂载即调用 /api/chat/session 建会话，
   *   如果 widget 一加载就插 iframe，**每一次页面浏览都会在客服工作台里生成一条
   *   「排队中」会话并触发钉钉提醒**，噪音不可接受。
   *   懒加载后，未点开客服的访客不会产生任何会话；点开过一次后 iframe 常驻，
   *   收起窗口时仍能收到未读角标。
   */
  function ensureIframe() {
    if (iframe) return;
    // 每次创建时重新读一次 data-token：宿主站点可以定时刷新令牌（JWT 有有效期），
    // 这样「打开页面很久之后才点开客服」也不会因为令牌过期而退回匿名身份。
    iframe = document.createElement('iframe');
    iframe.src = buildChatUrl(liveToken());
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
    iframe.allow = 'clipboard-read; clipboard-write';
    panel.appendChild(iframe);
  }

  // ------------------------------------------------------------------
  // 访客实时追踪（心跳 + 浏览轨迹 + Sneak peek 通道）
  // ★ 全部发生在**宿主页面**，与懒加载的 iframe 无关：不点开客服也在线。
  // ------------------------------------------------------------------
  var HEARTBEAT_MS = 20000;
  var vtKey = 'waachat_vt_' + siteKey;
  var skKey = 'waachat_sk_' + siteKey;

  function rand() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }

  function lsGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch (e) {
      return '';
    }
  }
  function lsSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (e) {
      /* 隐私模式等场景忽略 */
    }
  }

  // 访客 token 必须**先在本地生成并落盘**，否则服务端每次心跳都会当成新访客
  function visitorToken() {
    var vt = lsGet(vtKey);
    if (!vt) {
      vt = 'v_' + rand();
      lsSet(vtKey, vt);
    }
    return vt;
  }

  var sessionKey = (function () {
    try {
      var k = window.sessionStorage.getItem(skKey);
      if (!k) {
        k = 's_' + rand();
        window.sessionStorage.setItem(skKey, k);
      }
      return k;
    } catch (e) {
      return 's_' + rand();
    }
  })();

  var lastPageUrl = '';
  var streamStarted = false;

  function presenceBody(event) {
    return {
      siteKey: siteKey,
      token: liveToken(),
      visitorToken: visitorToken(),
      sessionKey: sessionKey,
      event: event,
      pageUrl: window.location.href,
      pageTitle: document.title || '',
      referrer: document.referrer || '',
    };
  }

  function postPresence(event) {
    var body = JSON.stringify(presenceBody(event));
    var url = baseUrl + '/api/chat/presence';
    try {
      window
        .fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          keepalive: event === 'leave',
        })
        .then(function (r) {
          return r.json();
        })
        .then(function (json) {
          if (json && json.ok && json.data && json.data.visitorToken) {
            // 登录用户的规范 token 以服务端为准（external_user_id 命中的老访客）
            lsSet(vtKey, json.data.visitorToken);
          }
          if (!streamStarted) startVisitorStream();
        })
        .catch(function () {
          /* 静默失败，不影响宿主页面 */
        });
    } catch (e) {
      /* ignore */
    }
  }

  function trackPageview() {
    if (window.location.href === lastPageUrl) return;
    lastPageUrl = window.location.href;
    postPresence('pageview');
  }

  // SPA 路由切换：包一层 history API（失败就退化成心跳轮询检测）
  ['pushState', 'replaceState'].forEach(function (name) {
    try {
      var orig = window.history[name];
      if (typeof orig !== 'function') return;
      window.history[name] = function () {
        var ret = orig.apply(this, arguments);
        window.setTimeout(trackPageview, 0);
        return ret;
      };
    } catch (e) {
      /* ignore */
    }
  });
  window.addEventListener('popstate', function () {
    window.setTimeout(trackPageview, 0);
  });

  // ------------------------------------------------------------------
  // 访客侧 SSE：客服主动邀请 / 折叠状态下的新消息
  // ------------------------------------------------------------------
  var es = null;

  function startVisitorStream() {
    if (streamStarted || !window.EventSource) return;
    streamStarted = true;
    var url =
      baseUrl +
      '/api/stream/visitor?siteKey=' +
      encodeURIComponent(siteKey) +
      '&visitorToken=' +
      encodeURIComponent(visitorToken()) +
      (liveToken() ? '&token=' + encodeURIComponent(liveToken()) : '');
    try {
      es = new EventSource(url);
      es.addEventListener('invite', function (e) {
        try {
          var ev = JSON.parse(e.data);
          var p = ev.payload || {};
          showBubble(p.agentName || '客服', p.text || '你好，有什么可以帮您？');
          if (!open) bumpUnread();
        } catch (err) {
          /* ignore */
        }
      });
      es.addEventListener('message.created', function (e) {
        if (open) return; // 面板打开时 iframe 自己会收
        try {
          var ev = JSON.parse(e.data);
          var msg = (ev.payload || {}).message || {};
          if (msg.senderType === 'agent') {
            showBubble(msg.senderName || '客服', msg.content || '[新消息]');
            bumpUnread();
          }
        } catch (err) {
          /* ignore */
        }
      });
      // onerror 不做处理：浏览器会自动重连
    } catch (e) {
      streamStarted = false;
    }
  }

  // ------------------------------------------------------------------
  // 邀请气泡 + 未读角标
  // ------------------------------------------------------------------
  var bubble = document.createElement('div');
  bubble.style.cssText =
    'display:none;cursor:pointer;max-width:280px;margin-bottom:12px;padding:10px 12px;border-radius:14px;' +
    'background:#fff;box-shadow:0 10px 30px rgba(15,23,42,.18);border:1px solid rgba(15,23,42,.06);' +
    'font-size:13px;line-height:1.5;color:#0f172a;';
  var bubbleHtml = '';

  function showBubble(name, text) {
    if (open) return;
    var safeName = String(name).replace(/[<&>]/g, '');
    var safeText = String(text).replace(/[<&>]/g, '');
    bubbleHtml =
      '<div style="font-weight:600;font-size:12px;color:' +
      color +
      ';margin-bottom:2px;">' +
      safeName +
      '</div><div style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">' +
      safeText +
      '</div>';
    bubble.innerHTML = bubbleHtml;
    bubble.style.display = 'block';
  }

  function hideBubble() {
    bubble.style.display = 'none';
  }

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', '打开在线客服');
  btn.style.cssText =
    'position:relative;width:56px;height:56px;border-radius:9999px;border:none;cursor:pointer;' +
    'background:' +
    color +
    ';color:#fff;box-shadow:0 8px 24px rgba(37,99,235,.35);display:flex;align-items:center;justify-content:center;' +
    'transition:transform .15s ease;margin-' +
    (pos === 'right' ? 'left' : 'right') +
    ':auto;';
  btn.innerHTML =
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';

  var badge = document.createElement('span');
  badge.style.cssText =
    'display:none;position:absolute;top:-4px;right:-4px;min-width:20px;height:20px;padding:0 5px;' +
    'border-radius:9999px;background:#ef4444;color:#fff;font-size:11px;font-weight:700;line-height:20px;text-align:center;';
  btn.appendChild(badge);

  function renderBadge() {
    if (unread > 0) {
      badge.textContent = unread > 99 ? '99+' : String(unread);
      badge.style.display = 'block';
    } else {
      badge.style.display = 'none';
    }
  }

  function bumpUnread() {
    unread += 1;
    renderBadge();
  }

  function setOpen(next) {
    open = next;
    if (open) ensureIframe();
    panel.style.display = open ? 'block' : 'none';
    if (open) {
      unread = 0;
      renderBadge();
      hideBubble();
    }
  }

  btn.addEventListener('click', function () {
    setOpen(!open);
  });
  bubble.addEventListener('click', function () {
    setOpen(true);
  });

  window.addEventListener('message', function (e) {
    if (!e.data || e.data.source !== 'waachat') return;
    if (e.data.type === 'close') setOpen(false);
    if (e.data.type === 'unread' && !open) {
      unread = Number(e.data.count || 0);
      renderBadge();
    }
  });

  window.WaaChat = {
    open: function () {
      setOpen(true);
    },
    close: function () {
      setOpen(false);
    },
    toggle: function () {
      setOpen(!open);
    },
    /** 手动上报一次浏览（宿主站点做虚拟路由时可用） */
    track: function () {
      trackPageview();
    },
  };

  root.appendChild(panel);
  root.appendChild(bubble);
  root.appendChild(btn);
  document.body.appendChild(root);

  // ---- 启动：首次 pageview + 定时心跳 + 离开上报 ----
  trackPageview();
  window.setInterval(function () {
    if (window.location.href !== lastPageUrl) {
      trackPageview(); // SPA 路由变了（history 包装失败时的兜底）
    } else {
      postPresence('heartbeat');
    }
  }, HEARTBEAT_MS);

  window.addEventListener('pagehide', function () {
    var body = JSON.stringify(presenceBody('leave'));
    var url = baseUrl + '/api/chat/presence';
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
        return;
      }
    } catch (e) {
      /* ignore */
    }
    try {
      window.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        keepalive: true,
      });
    } catch (e) {
      /* ignore */
    }
  });
})();
