const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTime(time: string): { hours: number; minutes: number } {
  const match = TIME_PATTERN.exec(time);
  if (!match) return { hours: 20, minutes: 0 };
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

/** 下一次本地提醒时间；今天的点已过就顺延到明天。 */
export function nextReminderAt(now: Date, time: string): Date {
  const { hours, minutes } = parseTime(time);
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return target;
}

export function reminderBody(pending: number): string {
  if (pending <= 0) return '今天的回顾已经完成，休息一下吧。';
  return `今天还有 ${pending} 条回顾等你。`;
}

export function isDesktopShell(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function notificationsSupported(): boolean {
  return isDesktopShell() || typeof globalThis.Notification !== 'undefined';
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (isDesktopShell()) {
    try {
      const plugin = await import('@tauri-apps/plugin-notification');
      if (await plugin.isPermissionGranted()) return true;
      const permission = await plugin.requestPermission();
      return permission === 'granted';
    } catch {
      return false;
    }
  }
  if (!notificationsSupported()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

/** 桌面壳走系统通知；网页壳只在页面打开时生效。 */
export async function showReminder(pending: number): Promise<void> {
  const body = reminderBody(pending);

  if (isDesktopShell()) {
    try {
      const plugin = await import('@tauri-apps/plugin-notification');
      plugin.sendNotification({ title: '知树 · 该回顾了', body });
    } catch {
      // 通知失败不影响回顾本身
    }
    return;
  }

  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  new Notification('知树 · 该回顾了', {
    body,
    tag: 'knowtree-daily-reminder',
  });
}
