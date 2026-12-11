/**
 * 极简 UA 解析（访客实时追踪用，只需要「设备 / 浏览器 / 系统」三段粗粒度信息）
 */
export interface ParsedUserAgent {
  device: 'desktop' | 'mobile' | 'tablet' | '';
  browser: string;
  os: string;
}

export function parseUserAgent(uaRaw: string | null | undefined): ParsedUserAgent {
  const ua = (uaRaw || '').trim();
  if (!ua) return { device: '', browser: '', os: '' };

  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = !isTablet && /Mobile|Android|iPhone|iPod|Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(ua);
  const device: ParsedUserAgent['device'] = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  let browser = '';
  if (/MicroMessenger/i.test(ua)) browser = '微信';
  else if (/QQBrowser/i.test(ua)) browser = 'QQ 浏览器';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else browser = '其他';

  let os = '';
  if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  else os = '其他';

  return { device, browser, os };
}

/** 取真实客户端 IP（nginx 已下发 X-Forwarded-For / X-Real-IP） */
export function clientIpFromHeaders(headers: Headers): string {
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const real = headers.get('x-real-ip');
  if (real) return real.trim().slice(0, 64);
  return '';
}
