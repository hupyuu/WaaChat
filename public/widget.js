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
    var liveToken = script.getAttribute('data-token') || token || '';
    iframe = document.createElement('iframe');
    iframe.src = buildChatUrl(liveToken);
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;';
    iframe.allow = 'clipboard-read; clipboard-write';
    panel.appendChild(iframe);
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

  function setOpen(next) {
    open = next;
    if (open) ensureIframe();
    panel.style.display = open ? 'block' : 'none';
    if (open) {
      unread = 0;
      badge.style.display = 'none';
    }
  }

  btn.addEventListener('click', function () {
    setOpen(!open);
  });

  window.addEventListener('message', function (e) {
    if (!e.data || e.data.source !== 'waachat') return;
    if (e.data.type === 'close') setOpen(false);
    if (e.data.type === 'unread' && !open) {
      unread = Number(e.data.count || 0);
      if (unread > 0) {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.style.display = 'block';
      } else {
        badge.style.display = 'none';
      }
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
  };

  root.appendChild(panel);
  root.appendChild(btn);
  document.body.appendChild(root);
})();
