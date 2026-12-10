export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatLongDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return '—';
  return `${Number(match[2] ?? 1)} 月 ${Number(match[3] ?? 1)} 日`;
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** 人类可读的字节数；无效输入（NaN/Infinity/负数）返回兜底破折号。 */
export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(1)} GB`;
}

export interface EmptyAction {
  label: string;
  action: string;
}

export function emptyState(title: string, text: string, action?: EmptyAction): string {
  const button = action
    ? `<button class="btn btn-primary" data-action="${escapeHtml(action.action)}" type="button">${escapeHtml(action.label)}</button>`
    : '';
  return `<div class="empty-state">
    <span class="empty-state__sigil" aria-hidden="true">✦</span>
    <h2>${escapeHtml(title)}</h2>
    <p>${escapeHtml(text)}</p>
    ${button}
  </div>`;
}

export interface ToastAction {
  label: string;
  action: string;
  id?: string;
  duration?: number;
}

let toastTimer: number | undefined;

export function toast(message: string, action?: ToastAction): void {
  const element = document.querySelector<HTMLElement>('#toast');
  if (!element) return;
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);

  element.textContent = '';
  const text = document.createElement('span');
  text.textContent = message;
  element.append(text);

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast__action';
    button.dataset.action = action.action;
    if (action.id) button.dataset.id = action.id;
    button.textContent = action.label;
    element.append(button);
  }

  element.classList.toggle('has-action', Boolean(action));
  element.classList.add('show');
  // duration 为 0（或负数）时立即消失，表示「不常驻」，而不是「永不消失」。
  toastTimer = window.setTimeout(() => {
    toastTimer = undefined;
    element.classList.remove('show');
    element.classList.remove('has-action');
  }, action?.duration ?? (action ? 5200 : 2400));
}
