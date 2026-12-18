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
  var launcherStyle = 'circle';
  var launcherText = '在线咨询';
  // 悬浮图标大小：small / medium（默认）/ large（后台「挂件外观」可配）
  var launcherSize = 'medium';
  var eyeCatcherEnabled = false;
  var eyeCatcherText = '';
  var eyeDismissedKey = 'waachat_eye_dismissed_' + siteKey;

  // ---- 显示页面规则（后台站点配置 widget_config_json.displayRules） ----
  // mode: all = 所有页面；include = 仅命中 patterns 的页面；exclude = 除命中之外的所有页面
  // ⚠️ 规则要等 /api/chat/widget-config 返回，初始按「未知」处理并先隐藏，避免排除页先闪一下图标。
  var displayRules = { mode: 'all', patterns: [] };
  var displayRulesKnown = false;
  // 宿主手动覆盖（window.WaaChat.hide()/show()）：null = 按站点规则
  var manualVisibility = null;

  var root = document.createElement('div');
  root.id = 'waachat-widget-root';
  root.style.cssText =
    'position:fixed;bottom:20px;' +
    pos +
    ':20px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif;' +
    'display:flex;flex-direction:column;align-items:' +
    (pos === 'right' ? 'flex-end' : 'flex-start') +
    ';';

  var panel = document.createElement('div');
  panel.id = 'waachat-widget-panel';
  panel.style.cssText =
    'display:none;width:392px;max-width:calc(100vw - 24px);height:610px;max-height:calc(100vh - 96px);' +
    'margin-bottom:14px;border-radius:20px;overflow:hidden;' +
    'box-shadow:0 24px 60px -12px rgba(15,23,42,.26),0 4px 16px rgba(15,23,42,.08);' +
    'border:1px solid rgba(15,23,42,.08);background:#fff;' +
    'opacity:0;transform:translateY(10px) scale(.98);transition:opacity .2s cubic-bezier(.16,1,.3,1),transform .2s cubic-bezier(.16,1,.3,1);';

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

  // ---- 显示页面规则：判定逻辑必须与 lib/repos/triggers.ts 的 matchesPage 保持一致 ----
  // 多行/逗号分隔的 patterns，`*` 匹配任意字符，整串匹配 pathname 或完整 href，忽略大小写。
  function normalizeDisplayRules(raw) {
    if (!raw || typeof raw !== 'object') return { mode: 'all', patterns: [] };
    var mode = raw.mode === 'include' || raw.mode === 'exclude' ? raw.mode : 'all';
    var patterns = [];
    if (raw.patterns && raw.patterns.length) {
      for (var i = 0; i < raw.patterns.length; i++) {
        var p = raw.patterns[i];
        if (typeof p === 'string' && p.trim()) patterns.push(p.trim());
      }
    }
    return { mode: mode, patterns: patterns };
  }

  function pagePatternMatches(pattern, path, href) {
    var re;
    try {
      re = new RegExp(
        '^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$',
        'i',
      );
    } catch (e) {
      return false;
    }
    return re.test(path) || re.test(href);
  }

  function isPageAllowed(href) {
    if (displayRules.mode === 'all') return true;
    // include 但没填规则 → 哪都不显示；exclude 但没填规则 → 哪都显示
    if (!displayRules.patterns.length) return displayRules.mode === 'exclude';
    var path = href;
    var full = href;
    try {
      var u = new URL(href);
      path = u.pathname;
      full = u.href;
    } catch (e) {
      /* 相对地址：直接按原样匹配 */
    }
    for (var i = 0; i < displayRules.patterns.length; i++) {
      if (pagePatternMatches(displayRules.patterns[i], path, full)) {
        return displayRules.mode === 'include';
      }
    }
    return displayRules.mode === 'exclude';
  }

  function isDisplayVisible() {
    if (manualVisibility !== null) return manualVisibility;
    if (!displayRulesKnown) return false; // 配置还没回来：先不显示（applyVisibility 初始也会隐藏）
    return isPageAllowed(window.location.href);
  }

  function applyVisibility() {
    root.style.display = isDisplayVisible() ? 'flex' : 'none';
  }

  /**
   * ★ iframe 懒加载：只有访客**第一次点开**聊天窗口时才创建。
   *   原因：/chat 页面挂载即调用 /api/chat/session 建会话，
   *   如果 widget 一加载就插 iframe，**每一次页面浏览都会在客服工作台里生成一条
   *   「排队中」会话并触发钉钉提醒**，噪音不可接受。
   *   懒加载后，未点开客服的访客不会产生任何会话；点开过一次后 iframe 常驻，
   *   收起窗口时仍能收到未读角标。
   */
  var greetingSent = false;
  var iframeReady = false;

  function ensureIframe() {
    if (iframe) return;
    // 每次创建时重新读一次 data-token：宿主站点可以定时刷新令牌（JWT 有有效期），
    // 这样「打开页面很久之后才点开客服」也不会因为令牌过期而退回匿名身份。
    iframe = document.createElement('iframe');
    iframe.src = buildChatUrl(liveToken());
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
    iframe.allow = 'clipboard-read; clipboard-write';
    iframeReady = false;
    iframe.addEventListener('load', function () {
      iframeReady = true;
      postGreeting();
    });
    panel.appendChild(iframe);
  }

  /**
   * 把自动问候语转发给聊天窗口。
   * ⚠️ 必须等 iframe 里的聊天页真正挂载完（load 事件 / 聊天页主动 postMessage 'ready'）
   * 才能发 —— 往还没加载完的窗口发会被丢掉，而这里一旦发过就置 greetingSent，
   * 会导致问候语永远送不到。
   */
  function postGreeting(force) {
    if (!iframeReady || !pendingGreeting || !iframe || !iframe.contentWindow) return;
    if (greetingSent && !force) return;
    try {
      iframe.contentWindow.postMessage(
        {
          source: 'waachat-host',
          type: 'greeting',
          agentName: pendingGreeting.agentName,
          message: pendingGreeting.message,
        },
        '*',
      );
      greetingSent = true;
    } catch (e) {
      /* ignore */
    }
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
          if (event === 'pageview') loadTriggers();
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
        window.setTimeout(function () {
          trackPageview();
          applyVisibility(); // SPA 路由切换后重算「当前页面是否显示挂件」
        }, 0);
        return ret;
      };
    } catch (e) {
      /* ignore */
    }
  });
  window.addEventListener('popstate', function () {
    window.setTimeout(function () {
      trackPageview();
      applyVisibility();
    }, 0);
  });

  // ------------------------------------------------------------------
  // 自动问候与触发器（V1.5 批次 2）
  //   load = 进站/进页面后延迟 N 秒；page = 只在命中页面的规则上触发；
  //   exit = 鼠标移向浏览器顶部（离开意图）时触发
  // 展示前必须向服务端原子认领（/api/chat/triggers/fire），多标签页只会展示一次。
  // ------------------------------------------------------------------
  var pendingGreeting = null;
  var handledRules = {};
  var exitRules = [];
  var exitListenerAdded = false;

  function enc(v) {
    return encodeURIComponent(v == null ? '' : v);
  }

  function loadTriggers() {
    if (!window.fetch) return;
    var url =
      baseUrl +
      '/api/chat/triggers?siteKey=' +
      enc(siteKey) +
      '&visitorToken=' +
      enc(visitorToken()) +
      '&sessionKey=' +
      enc(sessionKey) +
      '&pageUrl=' +
      enc(window.location.href) +
      (liveToken() ? '&token=' + enc(liveToken()) : '');
    window
      .fetch(url)
      .then(function (r) {
        return r.json();
      })
      .then(function (json) {
        if (!json || !json.ok || !json.data) return;
        (json.data.rules || []).forEach(scheduleRule);
      })
      .catch(function () {
        /* 静默失败，不影响宿主页面 */
      });
  }

  function scheduleRule(rule) {
    if (!rule || handledRules[rule.id]) return;
    handledRules[rule.id] = true;
    if (rule.event === 'exit') {
      exitRules.push(rule);
      ensureExitListener();
      return;
    }
    var delay = Math.max(0, Number(rule.delaySec) || 0) * 1000;
    window.setTimeout(function () {
      showRule(rule);
    }, delay);
  }

  function claimRule(rule) {
    return window
      .fetch(baseUrl + '/api/chat/triggers/fire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteKey: siteKey,
          token: liveToken(),
          visitorToken: visitorToken(),
          sessionKey: sessionKey,
          triggerId: rule.id,
        }),
      })
      .then(function (r) {
        return r.json();
      })
      .then(function (json) {
        return !!(json && json.ok && json.data && json.data.fired);
      })
      .catch(function () {
        return false;
      });
  }

  function showRule(rule) {
    if (!isDisplayVisible()) return; // 当前页面按站点规则不显示挂件 → 不打扰、也不消耗一次触发
    if (open) return; // 已经在聊天就不打扰
    if (bubble && bubble.style.display === 'block') return; // 已有气泡（客服邀请）时不覆盖
    claimRule(rule).then(function (fired) {
      if (!fired) return; // 别的标签页已经展示过
      pendingGreeting = {
        agentName: rule.agentName || '客服',
        message: rule.message || '你好，有什么可以帮您？',
      };
      greetingSent = false;
      showBubble(pendingGreeting.agentName, pendingGreeting.message);
      if (rule.autoOpen) {
        setOpen(true);
      } else {
        // 面板可能早就创建过，直接把问候推过去
        window.setTimeout(function () {
          postGreeting();
        }, 0);
      }
    });
  }

  function ensureExitListener() {
    if (exitListenerAdded) return;
    exitListenerAdded = true;
    document.addEventListener('mouseout', function (e) {
      if (e.relatedTarget || e.clientY > 0) return;
      exitRules.slice().forEach(function (rule) {
        showRule(rule);
      });
    });
  }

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
  // 邀请气泡 + Eye-catcher + 启动按钮 + 未读角标
  // ------------------------------------------------------------------
  var bubble = document.createElement('div');
  bubble.id = 'waachat-widget-bubble';
  bubble.style.cssText =
    'display:none;cursor:pointer;max-width:290px;margin-bottom:12px;padding:12px 14px;border-radius:16px;' +
    'background:#fff;box-shadow:0 12px 32px rgba(15,23,42,.16),0 2px 6px rgba(15,23,42,.06);' +
    'border:1px solid rgba(15,23,42,.06);font-size:13px;line-height:1.5;color:#0f172a;position:relative;';
  var bubbleHtml = '';

  function showBubble(name, text) {
    if (!isDisplayVisible()) return;
    if (open) return;
    hideEyeCatcher();
    var safeName = String(name).replace(/[<&>]/g, '');
    var safeText = String(text).replace(/[<&>]/g, '');
    bubbleHtml =
      '<div style="font-weight:600;font-size:12px;color:' +
      color +
      ';margin-bottom:3px;">' +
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

  // Eye-catcher 悬浮引导条（独立站 / 电商促聊）
  var eyeCatcher = document.createElement('div');
  eyeCatcher.id = 'waachat-widget-eyecatcher';
  eyeCatcher.style.cssText =
    'display:none;cursor:pointer;max-width:270px;margin-bottom:10px;padding:10px 30px 10px 14px;border-radius:14px;' +
    'background:#fff;box-shadow:0 10px 28px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.05);' +
    'border:1px solid rgba(15,23,42,.07);font-size:13px;line-height:1.45;color:#0f172a;position:relative;';
  var eyeClose = document.createElement('button');
  eyeClose.type = 'button';
  eyeClose.setAttribute('aria-label', '关闭提示');
  eyeClose.textContent = '×';
  eyeClose.style.cssText =
    'position:absolute;top:6px;right:6px;width:20px;height:20px;border:none;border-radius:9999px;' +
    'background:transparent;color:#94a3b8;font-size:15px;line-height:20px;cursor:pointer;padding:0;';
  eyeClose.addEventListener('click', function (e) {
    e.stopPropagation();
    hideEyeCatcher();
    try {
      window.sessionStorage.setItem(eyeDismissedKey, '1');
    } catch (err) {
      /* ignore */
    }
  });
  var eyeTextNode = document.createElement('div');
  eyeCatcher.appendChild(eyeTextNode);
  eyeCatcher.appendChild(eyeClose);
  eyeCatcher.addEventListener('click', function () {
    setOpen(true);
  });

  function showEyeCatcher() {
    if (!isDisplayVisible()) return;
    if (open || !eyeCatcherEnabled || !eyeCatcherText) return;
    if (bubble.style.display === 'block') return;
    try {
      if (window.sessionStorage.getItem(eyeDismissedKey) === '1') return;
    } catch (e) {
      /* ignore */
    }
    eyeTextNode.textContent = eyeCatcherText;
    eyeCatcher.style.display = 'block';
  }

  function hideEyeCatcher() {
    eyeCatcher.style.display = 'none';
  }

  var CHAT_SVG =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';
  var CLOSE_SVG =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<polyline points="6 9 12 15 18 9"></polyline></svg>';

  var btn = document.createElement('button');
  btn.id = 'waachat-widget-btn';
  btn.type = 'button';
  btn.setAttribute('aria-label', '打开在线客服');

  var btnIcon = document.createElement('span');
  btnIcon.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;';
  btnIcon.innerHTML = CHAT_SVG;

  var btnLabel = document.createElement('span');
  btnLabel.style.cssText = 'display:none;font-size:14px;font-weight:600;margin-left:8px;white-space:nowrap;';

  var badge = document.createElement('span');
  badge.id = 'waachat-widget-badge';
  badge.style.cssText =
    'display:none;position:absolute;top:-4px;right:-4px;min-width:20px;height:20px;padding:0 5px;' +
    'border-radius:9999px;background:#ef4444;color:#fff;font-size:11px;font-weight:700;line-height:20px;text-align:center;' +
    'box-shadow:0 2px 6px rgba(239,68,68,.45);';

  btn.appendChild(btnIcon);
  btn.appendChild(btnLabel);
  btn.appendChild(badge);

  // 悬浮图标尺寸表（后台「挂件外观 → 悬浮图标大小」）
  var LAUNCHER_SIZE_PX = { small: 34, medium: 44, large: 54 };
  var LAUNCHER_ICON_PX = { small: 17, medium: 20, large: 24 };
  var LAUNCHER_FONT_PX = { small: 12, medium: 13, large: 14 };

  function applyLauncherStyle() {
    var isPill = launcherStyle === 'pill' && !open;
    var sizePx = LAUNCHER_SIZE_PX[launcherSize] || LAUNCHER_SIZE_PX.medium;
    var iconPx = LAUNCHER_ICON_PX[launcherSize] || LAUNCHER_ICON_PX.medium;
    var fontPx = LAUNCHER_FONT_PX[launcherSize] || LAUNCHER_FONT_PX.medium;
    btn.style.cssText =
      'position:relative;height:' +
      sizePx +
      'px;' +
      (isPill ? 'padding:0 20px 0 16px;' : 'width:' + sizePx + 'px;padding:0;') +
      'border-radius:9999px;border:none;cursor:pointer;' +
      'background:linear-gradient(135deg,' +
      color +
      ' 0%,' +
      color +
      'dd 100%);color:#fff;' +
      'box-shadow:0 10px 26px -4px rgba(15,23,42,.32),0 4px 12px rgba(15,23,42,.12);' +
      // ⚠️ 打开聊天窗口后隐藏悬浮图标（聊天窗头部自带关闭按钮）
      'display:' +
      (open ? 'none' : 'inline-flex') +
      ';align-items:center;justify-content:center;' +
      'transition:transform .16s ease,box-shadow .16s ease,padding .16s ease;';
    btnIcon.innerHTML = open ? CLOSE_SVG : CHAT_SVG;
    var svg = btnIcon.querySelector('svg');
    if (svg) {
      svg.setAttribute('width', String(iconPx));
      svg.setAttribute('height', String(iconPx));
    }
    btnLabel.style.fontSize = fontPx + 'px';
    if (isPill && launcherText) {
      btnLabel.textContent = launcherText;
      btnLabel.style.display = 'inline';
    } else {
      btnLabel.style.display = 'none';
    }
  }
  applyLauncherStyle();

  btn.addEventListener('mouseenter', function () {
    btn.style.transform = 'scale(1.04)';
  });
  btn.addEventListener('mouseleave', function () {
    btn.style.transform = 'scale(1)';
  });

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
    if (next && !isDisplayVisible()) return; // 规则不显示/宿主强制隐藏时，不允许弹出（也不提前建会话）
    open = next;
    // 供宿主 CSS 判断（如 waayun 的「关闭悬浮窗 ×」在聊天打开时一起隐藏）
    if (open) root.dataset.open = '1';
    else delete root.dataset.open;
    applyLauncherStyle();
    if (open) {
      ensureIframe();
      panel.style.display = 'block';
      requestAnimationFrame(function () {
        panel.style.opacity = '1';
        panel.style.transform = 'translateY(0) scale(1)';
      });
      unread = 0;
      renderBadge();
      hideBubble();
      hideEyeCatcher();
      window.setTimeout(function () {
        postGreeting();
      }, 0);
    } else {
      panel.style.opacity = '0';
      panel.style.transform = 'translateY(10px) scale(.98)';
      window.setTimeout(function () {
        if (!open) panel.style.display = 'none';
      }, 180);
    }
  }

  // 拉取站点远端挂件配置（颜色、位置、按钮样式、Eye-catcher、显示页面规则）
  function loadWidgetConfig() {
    var rulesTimer = 0;
    function finishRules() {
      if (rulesTimer) {
        window.clearTimeout(rulesTimer);
        rulesTimer = 0;
      }
      if (!displayRulesKnown) {
        displayRulesKnown = true;
        applyVisibility();
      }
    }
    if (!window.fetch) {
      finishRules();
      return;
    }
    // 兜底：配置接口超时/失败也要放行（fail-open），不能让入口一直隐身
    rulesTimer = window.setTimeout(finishRules, 1500);
    window
      .fetch(baseUrl + '/api/chat/widget-config?siteKey=' + enc(siteKey))
      .then(function (r) {
        return r.json();
      })
      .then(function (json) {
        if (json && json.ok && json.data && json.data.widgetConfig) {
          displayRules = normalizeDisplayRules(json.data.widgetConfig.displayRules);
        }
        finishRules();
        // 规则可能在超时之后才回来：即使已经放行过，也要按真实规则再收敛一次
        applyVisibility();
        if (!json || !json.ok || !json.data || !json.data.widgetConfig) return;
        var wc = json.data.widgetConfig;
        if (wc.primaryColor && !script.getAttribute('data-color')) color = wc.primaryColor;
        if ((wc.position === 'left' || wc.position === 'right') && !script.getAttribute('data-position')) {
          pos = wc.position;
          root.style.left = pos === 'left' ? '20px' : 'auto';
          root.style.right = pos === 'right' ? '20px' : 'auto';
          root.style.alignItems = pos === 'right' ? 'flex-end' : 'flex-start';
        }
        if (wc.launcherStyle === 'pill' || wc.launcherStyle === 'circle') launcherStyle = wc.launcherStyle;
        if (wc.launcherSize === 'small' || wc.launcherSize === 'medium' || wc.launcherSize === 'large') {
          launcherSize = wc.launcherSize;
        }
        if (typeof wc.launcherText === 'string' && wc.launcherText.trim()) launcherText = wc.launcherText.trim();
        eyeCatcherEnabled = !!wc.eyeCatcherEnabled;
        eyeCatcherText = typeof wc.eyeCatcherText === 'string' ? wc.eyeCatcherText.trim() : '';
        applyLauncherStyle();
        if (eyeCatcherEnabled && eyeCatcherText) {
          window.setTimeout(showEyeCatcher, 1500);
        }
      })
      .catch(function () {
        finishRules(); // 静默降级为脚本默认配置
      });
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
    if (e.data.type === 'ready') {
      // 聊天窗口挂载完成：强制补发一次自动问候。
      // （load 事件触发时聊天页可能还没 hydrate，那一次 postMessage 会丢；
      //   聊天页对重复的问候语自带去重，所以这里 force 重发最稳。）
      iframeReady = true;
      postGreeting(true);
    }
    if (e.data.type === 'unread' && !open) {
      unread = Number(e.data.count || 0);
      renderBadge();
    }
  });

  function postEcommerce(type, payload) {
    if (!window.fetch || !payload || typeof payload !== 'object') return;
    try {
      window
        .fetch(baseUrl + '/api/chat/ecommerce', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Visitor-Token': visitorToken(),
          },
          body: JSON.stringify({
            siteKey: siteKey,
            token: liveToken(),
            visitorToken: visitorToken(),
            type: type,
            payload: payload,
          }),
          keepalive: type === 'goal',
        })
        .catch(function () {
          /* 静默失败，不影响宿主电商站 */
        });
    } catch (e) {
      /* ignore */
    }
  }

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
    /** 宿主手动隐藏入口（全屏/投屏等规则不适用的场景）；一直生效到 show()/auto() */
    hide: function () {
      manualVisibility = false;
      applyVisibility();
    },
    /** 宿主手动显示入口（覆盖站点「显示页面」规则） */
    show: function () {
      manualVisibility = true;
      applyVisibility();
    },
    /** 取消手动覆盖，恢复按站点「显示页面」规则判断 */
    auto: function () {
      manualVisibility = null;
      applyVisibility();
    },
    /** setVisible(true/false)；传 null 等价 auto() */
    setVisible: function (visible) {
      manualVisibility = visible === null || visible === undefined ? null : !!visible;
      applyVisibility();
    },
    /** 手动上报一次浏览（宿主站点做虚拟路由时可用） */
    track: function () {
      trackPageview();
    },
    /** 电商 SDK：同步购物车（items, total, currency） */
    setCart: function (cart) {
      postEcommerce('cart', cart);
    },
    /** 电商 SDK：上报当前浏览商品（title, price, currency, imageUrl, url, sku） */
    setProduct: function (product) {
      postEcommerce('product', product);
    },
    /** 电商 SDK：同步客户资料与会员等级（name, email, phone, tier, totalOrders, totalSpent） */
    setCustomer: function (customer) {
      postEcommerce('customer', customer);
    },
    /** 电商 SDK：追踪转化 / 成交目标（name, orderId, amount, currency, meta） */
    trackGoal: function (goal) {
      postEcommerce('goal', goal);
    },
  };

  root.appendChild(panel);
  root.appendChild(bubble);
  root.appendChild(eyeCatcher);
  root.appendChild(btn);
  document.body.appendChild(root);

  // ---- 启动：先按「规则未知」隐藏（避免排除页闪一下），配置回来后决定是否显示 ----
  applyVisibility();
  loadWidgetConfig();
  trackPageview();
  window.setInterval(function () {
    if (window.location.href !== lastPageUrl) {
      trackPageview(); // SPA 路由变了（history 包装失败时的兜底）
      applyVisibility();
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
