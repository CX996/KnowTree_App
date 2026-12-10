// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEntry } from '../test/factories';
import { entryPreviewFrame } from './entry-preview';
import {
  emptyState,
  escapeHtml,
  formatBytes,
  formatDateTime,
  formatLongDate,
  formatPercent,
  toast,
} from './format';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('escapeHtml', () => {
  it('escapes all five characters and does not re-escape its own entities', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect(escapeHtml("'")).toBe('&#39;');
    // 已存在的实体不会再被卷一遍：只有 & 被转义一次。
    expect(escapeHtml('&#39;')).toBe('&amp;#39;');
  });
});

describe('formatLongDate', () => {
  it('formats a valid date key', () => {
    expect(formatLongDate('2026-11-18')).toBe('11 月 18 日');
  });

  it('returns a dash for dirty input instead of NaN dates', () => {
    expect(formatLongDate('')).toBe('—');
    expect(formatLongDate('2026')).toBe('—');
    expect(formatLongDate('2026-abc-def')).toBe('—');
    expect(formatLongDate('2026-1-2')).toBe('—');
  });
});

describe('formatDateTime', () => {
  it('returns a dash for null or unparseable input', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('abc')).toBe('—');
  });
});

describe('formatPercent', () => {
  it('rounds to a whole percent', () => {
    expect(formatPercent(0.82)).toBe('82%');
  });
});

describe('emptyState', () => {
  it('escapes the action name so it cannot break out of the attribute', () => {
    document.body.innerHTML = emptyState('标题', '说明', {
      label: '按钮',
      action: 'a" onmouseover="alert(1)',
    });
    const button = document.querySelector<HTMLButtonElement>('button');
    expect(button?.hasAttribute('onmouseover')).toBe(false);
    expect(button?.getAttribute('data-action')).toBe('a" onmouseover="alert(1)');
  });
});

describe('toast durations', () => {
  it('hides after the default 2400ms without an action', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="toast" class="toast"></div>';
    const element = document.querySelector<HTMLElement>('#toast');

    toast('plain');
    vi.advanceTimersByTime(2399);
    expect(element?.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(2);
    expect(element?.classList.contains('show')).toBe(false);
  });

  it('hides after the default 5200ms with an action', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="toast" class="toast"></div>';
    const element = document.querySelector<HTMLElement>('#toast');

    toast('with action', { label: '撤销', action: 'undo' });
    vi.advanceTimersByTime(5199);
    expect(element?.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(2);
    expect(element?.classList.contains('show')).toBe(false);
  });
});

describe('toast safety', () => {
  it('renders the message as text, never as markup', () => {
    document.body.innerHTML = '<div id="toast" class="toast"></div>';
    toast('<img src=x>');
    const element = document.querySelector<HTMLElement>('#toast');
    expect(element?.querySelector('img')).toBeNull();
    expect(element?.textContent).toBe('<img src=x>');
  });

  it('a second toast clears the first timer', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="toast" class="toast"></div>';
    const element = document.querySelector<HTMLElement>('#toast');

    toast('first');
    vi.advanceTimersByTime(100);
    toast('second');
    // 第一个 toast 的 2400ms 已到期：若不清理旧定时器，show 会被摘掉。
    vi.advanceTimersByTime(2301);
    expect(element?.classList.contains('show')).toBe(true);
    expect(element?.textContent).toBe('second');
    // 第二个 toast 到期后才消失。
    vi.advanceTimersByTime(100);
    expect(element?.classList.contains('show')).toBe(false);
  });
});

describe('formatBytes', () => {
  it('shows whole bytes below one KiB', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('switches units at each 1024 boundary with one decimal', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(1.2 * 1024 * 1024)).toBe('1.2 MB');
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB');
    expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GB');
  });

  it('falls back to a dash for invalid input', () => {
    expect(formatBytes(NaN)).toBe('—');
    expect(formatBytes(Infinity)).toBe('—');
    expect(formatBytes(-1)).toBe('—');
  });
});

describe('entryPreviewFrame', () => {
  it('returns an empty string when there is no previewHtml', () => {
    const entry = makeEntry({ previewHtml: null });
    expect(entryPreviewFrame(entry)).toBe('');
  });

  it('sandboxes sanitized HTML and escapes the title', () => {
    const entry = makeEntry({
      title: '标题"引号',
      previewHtml: '<script>alert(1)</script><p>正文</p>',
    });
    const html = entryPreviewFrame(entry);
    expect(html).toContain('sandbox=');
    expect(html).not.toContain('<script>');
    expect(html).toContain('标题&quot;引号');
  });
});
