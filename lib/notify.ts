/**
 * V1.5 · 批次 5：工作台提醒（提示音 + 桌面通知）。
 * ------------------------------------------------------------
 * - 提示音用 WebAudio **现场合成**，不依赖任何音频文件（部署/子路径下都没有 404 风险）；
 * - 浏览器自动播放策略要求「用户先有一次交互」才能出声，所以 AudioContext 懒创建、
 *   遇到 `suspended` 就 `resume()`；
 * - `window.__waachatBeepCount` / `window.__waachatDesktopNotes` 是给自动化验收用的计数，
 *   不影响业务逻辑。
 */

type DebugWindow = Window & {
  __waachatBeepCount?: number;
  __waachatDesktopNotes?: Array<{ title: string; body: string }>;
};

let audioCtx: AudioContext | null = null;

/** 「叮咚」两声短促提示音 */
export function playNotificationBeep(): void {
  if (typeof window === 'undefined') return;
  const w = window as DebugWindow;
  w.__waachatBeepCount = (w.__waachatBeepCount ?? 0) + 1;
  try {
    const AC =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const gain = audioCtx.createGain();
    gain.connect(audioCtx.destination);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    for (const [freq, offset] of [
      [880, 0],
      [1175, 0.13],
    ] as const) {
      const osc = audioCtx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.22);
    }
  } catch {
    // 音频失败不影响消息接收
  }
}

export function isDesktopNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getDesktopNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isDesktopNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestDesktopNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isDesktopNotificationSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/** 仅在已授权时弹桌面通知；返回是否真的弹了 */
export function showDesktopNotification(title: string, body: string, tag?: string): boolean {
  if (!isDesktopNotificationSupported() || Notification.permission !== 'granted') return false;
  const w = window as DebugWindow;
  w.__waachatDesktopNotes = [...(w.__waachatDesktopNotes ?? []), { title, body }];
  try {
    new Notification(title, { body, tag: tag ?? `waachat-${Date.now()}` });
    return true;
  } catch {
    return false;
  }
}
