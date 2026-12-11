// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEntry, makeNode, makeReview, makeSettings } from '../test/factories';
import { toast } from '../ui/format';
import { archiveDecisionHtml, archiveDetailHtml, archiveView, editEntryFormHtml } from './archive';
import { organizeCardHtml, organizeIntroHtml, organizeSummaryHtml } from './organize';
import { buildSettingsPatch, settingsPatchFromForm, settingsView } from './settings';
import { inboxView } from './inbox';
import { captureFormHtml } from './capture';
import { cardSlot, reviewView } from './review';
import { deleteNodeFormHtml, nodeDrawerHtml, nodeFormHtml, pathOf, treePageHtml } from './tree';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('inboxView', () => {
  it('escapes titles and shows triage actions', () => {
    const html = inboxView({
      filter: 'all',
      counts: { total: 1, aiPending: 0, duplicate: 1, aiError: 0 },
      entries: [
        makeEntry({
          id: 'a',
          title: '<img src=x onerror=alert(1)>',
          content: '正文',
          sourceType: 'link',
          captureType: 'link',
          fetchStatus: 'error',
          duplicateOf: 'other',
          aiStatus: 'done',
          aiSuggestion: 'archive',
          aiTags: ['产品'],
          aiScore: 0.82,
        }),
      ],
    });

    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
    expect(html).toContain('data-action="archive"');
    expect(html).toContain('data-action="discard"');
    expect(html).toContain('data-action="edit-entry"');
    expect(html).toContain('data-action="fetch-link"');
    expect(html).toContain('疑似重复');
    expect(html).toContain('建议存档');
    expect(html).toContain('产品');
    expect(html).toContain('1 条待确认');
    expect(html).toContain('1 条疑似重复');
  });

  it('hides fetch actions when the packaged desktop has no proxy', () => {
    const html = inboxView({
      filter: 'all',
      counts: { total: 1, aiPending: 0, duplicate: 0, aiError: 0 },
      canFetch: false,
      entries: [
        makeEntry({
          sourceType: 'link',
          captureType: 'link',
          sourceUrl: 'https://example.com/post',
          fetchStatus: 'none',
        }),
      ],
    });

    expect(html).not.toContain('data-action="fetch-link"');
    expect(html).toContain('桌面版暂不支持抓取正文');
    expect(html).toContain('data-action="archive"');
  });

  it('shows file formats and original file names', () => {
    const html = inboxView({
      filter: 'all',
      counts: { total: 1, aiPending: 1, duplicate: 0, aiError: 0 },
      entries: [
        makeEntry({
          sourceType: 'file',
          captureType: 'pdf',
          fileName: '报告.pdf',
        }),
      ],
    });

    expect(html).toContain('>PDF<');
    expect(html).toContain('报告.pdf');
  });

  it('shows a capture entry point when empty', () => {
    const html = inboxView({
      entries: [],
      filter: 'all',
      counts: { total: 0, aiPending: 0, duplicate: 0, aiError: 0 },
    });
    expect(html).toContain('收件箱是空的');
    expect(html).toContain('data-action="open-capture"');
  });

  it('escapes entry ids used in action attributes', () => {
    const html = inboxView({
      entries: [makeEntry({ id: '"><img src=x onerror=alert(1)>' })],
      filter: 'all',
      counts: { total: 1, aiPending: 1, duplicate: 0, aiError: 0 },
    });
    expect(html).not.toContain('data-id=""><img');
    expect(html).toContain('data-id="&quot;&gt;&lt;img');
  });

  it('escapes aiTags, aiReason, aiModel and sourceApp', () => {
    const html = inboxView({
      filter: 'all',
      counts: { total: 1, aiPending: 0, duplicate: 0, aiError: 0 },
      entries: [
        makeEntry({
          aiStatus: 'done',
          aiSuggestion: 'archive',
          aiTags: ['<script>alert(1)</script>'],
          aiReason: '"><img src=x>',
          aiModel: '</span><script>x</script>',
          sourceApp: '"><iframe>',
        }),
      ],
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&quot;&gt;&lt;img src=x&gt;');
    expect(html).toContain('&lt;/span&gt;&lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('&quot;&gt;&lt;iframe&gt;');
  });
});

describe('captureFormHtml', () => {
  it('contains content, optional title and optional source URL', () => {
    const html = captureFormHtml();
    expect(html).toContain('name="content"');
    expect(html).toContain('name="title"');
    expect(html).toContain('name="sourceUrl"');
    expect(html).toContain('data-form="capture"');
  });

  it('offers local file selection and lists supported formats', () => {
    const html = captureFormHtml();
    expect(html).toContain('data-action="pick-file"');
    expect(html).toContain('data-file-input');
    expect(html).toContain('accept=".md,.markdown,.txt,.html,.htm,.docx,.pdf"');
    expect(html).toContain('文本型 PDF');
  });

  it('does not block source-url-only capture with native validation', () => {
    const doc = new DOMParser().parseFromString(captureFormHtml(), 'text/html');
    const content = doc.querySelector<HTMLTextAreaElement>('textarea[name="content"]');
    expect(content?.required).toBe(false);
  });
});

describe('toast', () => {
  it('renders an undo action and clears it after five seconds', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="toast" class="toast"></div>';

    toast('已丢弃', {
      label: '撤销',
      action: 'undo-discard',
      id: 'entry-1',
      duration: 5000,
    });

    const element = document.querySelector<HTMLElement>('#toast');
    const button = element?.querySelector<HTMLButtonElement>('[data-action="undo-discard"]');
    expect(element?.classList.contains('has-action')).toBe(true);
    expect(button?.textContent).toBe('撤销');
    expect(button?.dataset.id).toBe('entry-1');

    vi.advanceTimersByTime(4999);
    expect(element?.classList.contains('show')).toBe(true);
    vi.advanceTimersByTime(2);
    expect(element?.classList.contains('show')).toBe(false);
    expect(element?.classList.contains('has-action')).toBe(false);
  });
});

describe('reviewView', () => {
  it('renders one active card with review actions', () => {
    const view = {
      review: makeReview({ id: 'r1', entryId: 'a' }),
      entry: makeEntry({ id: 'a', status: 'archived', title: '知识收件箱' }),
    };
    const html = reviewView({
      date: '2026-11-18',
      reviews: [view],
      total: 1,
      done: 0,
      activeCard: 0,
      archivedCount: 1,
    });
    expect(html).toContain('知识收件箱');
    expect(html).toContain('data-action="done"');
    expect(html).toContain('data-action="skip"');
    expect(html).toContain('data-action="open-detail"');
  });

  it('does not render a 3D deck when there is nothing to review', () => {
    const html = reviewView({
      date: '2026-11-18',
      reviews: [],
      total: 0,
      done: 0,
      activeCard: 0,
      archivedCount: 0,
    });
    expect(html).toContain('今天没有回顾');
    expect(html).not.toContain('orbit-deck');
  });

  it('escapes the card aria-label', () => {
    const view = {
      review: makeReview({ id: 'r1', entryId: 'a' }),
      entry: makeEntry({ id: 'a', title: '"><img src=x>' }),
    };
    const html = reviewView({
      date: '2026-11-18',
      reviews: [view],
      total: 1,
      done: 0,
      activeCard: 0,
      archivedCount: 0,
    });
    expect(html).toContain('aria-label="查看卡牌：&quot;&gt;&lt;img src=x&gt;"');
    expect(html).not.toContain('"><img');
  });

  it('clamps activeCard so the counter stays in range', () => {
    const reviews = [0, 1, 2].map((n) => ({
      review: makeReview({ id: `r${n}`, entryId: `e${n}` }),
      entry: makeEntry({ id: `e${n}`, title: `条目 ${n}` }),
    }));
    const html = reviewView({
      date: '2026-11-18',
      reviews,
      total: 3,
      done: 0,
      activeCard: 3,
      archivedCount: 0,
    });
    expect(html).toContain('3 / 3');
    expect(html.match(/oracle-card[^"]*is-active/g) ?? []).toHaveLength(1);
  });

  it('clamps done so progress and copy never go negative or past 100%', () => {
    const reviews = [0, 1].map((n) => ({
      review: makeReview({ id: `r${n}`, entryId: `e${n}` }),
      entry: makeEntry({ id: `e${n}`, title: `条目 ${n}` }),
    }));
    const html = reviewView({
      date: '2026-11-18',
      reviews,
      total: 2,
      done: 5,
      activeCard: 0,
      archivedCount: 0,
    });
    expect(html).toContain('今天的牌阵已经全部翻开');
    expect(html).toContain('width:100%');
    expect(html).not.toContain('width:250%');
    expect(html).not.toContain('-3');
  });
});

describe('cardSlot', () => {
  it('wraps around the deck', () => {
    expect(cardSlot(0, 2, 3)).toBe('slot-1');
    expect(cardSlot(2, 0, 3)).toBe('slot--1');
    expect(cardSlot(1, 1, 1)).toBe('slot-0');
  });
});

describe('archiveView', () => {
  it('escapes the query and archived titles', () => {
    const html = archiveView({
      query: '<script>alert(1)</script>',
      entries: [
        makeEntry({
          id: 'a',
          title: '<b>档案标题</b>',
          status: 'archived',
          archivedAt: '2026-11-18T09:00:00.000Z',
          aiTags: ['标签 & 更多'],
        }),
      ],
    });

    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<b>档案标题</b>');
    expect(html).toContain('&lt;b&gt;档案标题&lt;/b&gt;');
    expect(html).toContain('标签 &amp; 更多');
  });

  it('offers the inbox when there is nothing archived', () => {
    const html = archiveView({ query: '', entries: [] });
    expect(html).toContain('档案还是空的');
    expect(html).toContain('data-action="go-inbox"');
  });
});

describe('archiveDetailHtml', () => {
  it('renders AI metadata and a sanitized snapshot', () => {
    const html = archiveDetailHtml(
      makeEntry({
        id: 'a',
        title: '档案 <x>',
        status: 'archived',
        archivedAt: '2026-11-18T09:00:00.000Z',
        aiSummary: '摘要 <b>',
        aiTags: ['标签 & 更多'],
        aiScore: 0.66,
        aiSuggestion: 'review',
        aiReason: '值得再看',
        previewHtml:
          '<!doctype html><html><body><script>alert(1)</script><p>快照</p></body></html>',
      }),
    );

    expect(html).toContain('档案 &lt;x&gt;');
    expect(html).toContain('摘要 &lt;b&gt;');
    expect(html).toContain('标签 &amp; 更多');
    expect(html).toContain('建议回顾');
    expect(html).toContain('网页快照');
    expect(html).toContain('detail__snapshot');
    expect(html).not.toContain('<details');
    expect(html).not.toContain('<script>alert');
  });

  it('renders markdown body instead of raw syntax', () => {
    const html = archiveDetailHtml(
      makeEntry({
        id: 'a',
        status: 'archived',
        content:
          '# 原理说明\n\n- 第一条\n- 第二条\n\n**重点** 和 `code`\n\n<script>alert(1)</script>',
      }),
    );

    expect(html).toContain('<h3>原理说明</h3>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>第一条</li>');
    expect(html).toContain('<strong>重点</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).not.toContain('# 原理说明');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('renders PDF and TXT content as plain text', () => {
    const pdf = archiveDetailHtml(
      makeEntry({
        status: 'archived',
        captureType: 'pdf',
        fileName: '报告.pdf',
        content: '# 不是标题\n\n**不是加粗**',
      }),
    );
    expect(pdf).toContain('# 不是标题');
    expect(pdf).toContain('**不是加粗**');
    expect(pdf).not.toContain('<h3>不是标题</h3>');
    expect(pdf).not.toContain('<strong>不是加粗</strong>');

    const txt = archiveDetailHtml(
      makeEntry({
        status: 'archived',
        captureType: 'docx',
        fileName: '说明.txt',
        content: '> 不是引用',
      }),
    );
    expect(txt).toContain('&gt; 不是引用');
    expect(txt).not.toContain('<blockquote>');
  });

  it('hides fetch actions in the packaged desktop detail', () => {
    const html = archiveDetailHtml(
      makeEntry({
        status: 'archived',
        sourceType: 'link',
        captureType: 'link',
        sourceUrl: 'https://example.com/post',
        fetchStatus: 'none',
      }),
      { canFetch: false },
    );

    expect(html).not.toContain('data-action="fetch-link"');
    expect(html).toContain('桌面版暂不支持抓取正文');
    expect(html).toContain('当前桌面版暂不支持抓取正文');
  });

  it('shows the original file name in archive details', () => {
    const html = archiveDetailHtml(
      makeEntry({
        status: 'archived',
        sourceType: 'file',
        captureType: 'pdf',
        fileName: '报告.pdf',
      }),
    );

    expect(html).toContain('>PDF<');
    expect(html).toContain('报告.pdf');
  });

  it('shows the stored fetch error reason', () => {
    const html = archiveDetailHtml(
      makeEntry({
        status: 'archived',
        sourceType: 'link',
        captureType: 'link',
        sourceUrl: 'https://example.com/post',
        fetchStatus: 'error',
        fetchError: '抓取超时 <x>',
      }),
    );

    expect(html).toContain('抓取失败原因');
    expect(html).toContain('抓取超时 &lt;x&gt;');
    expect(html).not.toContain('抓取超时 <x>');
  });

  it('keeps inbox actions available from the detail sheet', () => {
    const html = archiveDetailHtml(makeEntry({ id: 'a', status: 'inbox' }));
    expect(html).toContain('data-action="archive"');
    expect(html).toContain('data-action="discard"');
    expect(html).toContain('data-action="edit-entry"');
  });

  it('builds an inbox edit form with content but no archive summary', () => {
    const html = editEntryFormHtml(makeEntry({ id: 'a', status: 'inbox', content: '正文' }));
    expect(html).toContain('name="content"');
    expect(html).toContain('name="title"');
    expect(html).not.toContain('name="summary"');
  });

  it('builds an archive edit form with summary and tags', () => {
    const html = editEntryFormHtml(
      makeEntry({
        id: 'a',
        status: 'archived',
        archivedAt: '2026-11-18T09:00:00.000Z',
        aiSummary: '旧摘要',
        aiTags: ['旧标签'],
      }),
    );
    expect(html).toContain('name="summary"');
    expect(html).toContain('name="tags"');
    expect(html).not.toContain('name="content"');
    expect(html).toContain('旧摘要');
  });

  it('marks the next review state for both toggle directions', () => {
    const excluded = archiveDetailHtml(
      makeEntry({
        id: 'a',
        status: 'archived',
        archivedAt: '2026-11-18T09:00:00.000Z',
        reviewExcluded: true,
      }),
    );
    expect(excluded).toContain('data-excluded="false"');
    expect(excluded).toContain('加入回顾');

    const included = archiveDetailHtml(
      makeEntry({
        id: 'a',
        status: 'archived',
        archivedAt: '2026-11-18T09:00:00.000Z',
        reviewExcluded: false,
      }),
    );
    expect(included).toContain('data-excluded="true"');
    expect(included).toContain('排除回顾');
  });

  it('offers restore and permanent delete on discarded details', () => {
    const html = archiveDetailHtml(makeEntry({ id: 'a', status: 'discarded' }));
    expect(html).toContain('data-action="restore"');
    expect(html).toContain('data-action="delete-entry"');
    expect(html).not.toContain('data-action="archive"');
    expect(html).not.toContain('data-action="edit-entry"');
    expect(html).not.toContain('data-action="run-ai"');
    expect(html).not.toContain('data-action="discard"');
  });

  it('does not render unsafe or malformed links', () => {
    for (const sourceUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'example.com',
    ]) {
      const html = archiveDetailHtml(makeEntry({ id: 'a', sourceUrl }));
      expect(html).not.toContain('detail__link');
      expect(html).not.toContain('javascript:');
      expect(html).not.toContain('data:text/html');
    }
  });

  it('prevents closing the summary textarea from inside the value', () => {
    const html = editEntryFormHtml(
      makeEntry({
        id: 'a',
        status: 'archived',
        aiSummary: '</textarea><script>alert(1)</script>',
      }),
    );
    expect(html).not.toContain('</textarea><script>');
    expect(html).toContain('&lt;/textarea&gt;&lt;script&gt;');
  });
});

describe('settingsView', () => {
  const emptyStats = { total: 0, inbox: 0, archived: 0, discarded: 0, reviewedToday: 0, dueToday: 0 };

  it('lists the five root entries with summaries and no legacy save UI', () => {
    const html = settingsView({
      settings: makeSettings({ dailyCount: 2, notificationTime: '21:30', aiEnabled: false }),
      stats: { total: 63, inbox: 40, archived: 20, discarded: 3, reviewedToday: 0, dueToday: 1 },
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: false,
      isDesktop: false,
      storageLocation: null,
      page: 'root',
      storageUsage: '1.2 MB',
      version: 'v0.1.0',
    });

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const rows = Array.from(doc.querySelectorAll('[data-action="settings-open"]'));
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.getAttribute('data-page'))).toEqual([
      'review',
      'ai',
      'companion',
      'data',
      'about',
    ]);
    expect(html).toContain('每日 2 条 · 21:30');
    expect(html).toContain('已关闭 · 真实 AI');
    expect(html).toContain('隐藏');
    expect(html).toContain('63 条 · 1.2 MB');
    expect(html).toContain('v0.1.0');
    expect(html).not.toContain('settings-save');
    expect(html).not.toContain('settings-card');
  });

  it('omits the storage usage from the root summary on desktop', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: { total: 63, inbox: 40, archived: 20, discarded: 3, reviewedToday: 0, dueToday: 1 },
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: true,
      isDesktop: true,
      storageLocation: 'E:\\知树\\knowtree.sqlite3',
      page: 'root',
      storageUsage: '1.2 MB',
      version: 'v0.1.0',
    });
    expect(html).toContain('63 条');
    expect(html).not.toContain('63 条 · 1.2 MB');
  });

  it('shows 检查中 on the root AI row until the local config is known', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: null,
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'root',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(html).toContain('检查中');
  });

  it('renders the review controls and a back button', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: { configured: false, model: 'deepseek-flash', mode: 'mock' },
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'review',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(html).toContain('data-form="settings"');
    expect(html).toContain('name="dailyCount"');
    expect(html).toContain('name="notificationTime"');
    expect(html).toContain('name="notificationsEnabled"');
    expect(html).toContain('data-action="settings-back"');
    expect(html).toContain('aria-label="返回设置"');
    expect(html).toContain('‹ 设置');
  });

  it('shows the AI mode and consent actions', () => {
    const html = settingsView({
      settings: makeSettings({ aiConsentAt: '2026-11-18T12:00:00.000Z' }),
      stats: { total: 2, inbox: 1, archived: 1, discarded: 0, reviewedToday: 0, dueToday: 1 },
      aiStatus: { configured: false, model: 'deepseek-flash', mode: 'mock' },
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'ai',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(html).toContain('模拟 AI · deepseek-flash');
    expect(html).toContain('name="aiEnabled"');
    expect(html).toContain('data-action="check-ai"');
    expect(html).toContain('data-action="revoke-ai-consent"');
    expect(html).toContain('已同意 · ');
  });

  it('renders the desktop AI config form with a masked key', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: true,
      isDesktop: true,
      storageLocation: null,
      page: 'ai',
      storageUsage: null,
      version: 'v0.1.0',
      aiConfig: {
        configured: true,
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-flash',
        maskedKey: 'sk-****abcd',
        lastTestedAt: '2026-12-10T08:00:00Z',
        mode: 'real',
      },
    });

    expect(html).toContain('data-form="ai-config"');
    expect(html).toContain('name="apiKey"');
    expect(html).toContain('name="baseUrl"');
    expect(html).toContain('name="model"');
    expect(html).toContain('sk-****abcd');
    expect(html).toContain('data-action="test-ai-config"');
    expect(html).toContain('data-action="clear-ai-config"');
    expect(html).toContain('Windows 凭据管理器');
    expect(html).not.toContain('sk-real-secret');
  });

  it('shows 检查中 on the AI status row until the local config is known', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: null,
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'ai',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(html).toContain('检查中');
    expect(html).not.toContain('正在检查');
  });

  it('keeps the pet toggle outside the settings form', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: { configured: false, model: 'deepseek-flash', mode: 'mock' },
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'companion',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(html).toContain('data-pet-enabled');
    expect(html).toContain('显示灵狐');
    expect(html).not.toContain('data-form="settings"');
  });

  it('shows storage usage on the web and the data directory on desktop', () => {
    const web = settingsView({
      settings: makeSettings(),
      stats: { total: 2, inbox: 1, archived: 1, discarded: 0, reviewedToday: 0, dueToday: 1 },
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: false,
      isDesktop: false,
      storageLocation: null,
      page: 'data',
      storageUsage: '1.2 MB',
      version: 'v0.1.0',
    });
    expect(web).toContain('存储占用');
    expect(web).toContain('1.2 MB');
    expect(web).toContain('data-action="export-json"');
    expect(web).toContain('data-action="export-markdown"');
    expect(web).toContain('data-import');
    expect(web).toContain('class="settings-file-input"');
    expect(web).not.toContain('data-import hidden');
    expect(web).not.toContain('数据目录');
    expect(web).not.toContain('data-action="choose-directory"');

    const webNoUsage = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: false,
      isDesktop: false,
      storageLocation: null,
      page: 'data',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(webNoUsage).toContain('存储占用');
    expect(webNoUsage).toContain('无法读取');

    const desktop = settingsView({
      settings: makeSettings(),
      stats: { total: 2, inbox: 1, archived: 1, discarded: 0, reviewedToday: 0, dueToday: 1 },
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: false,
      isDesktop: true,
      storageLocation: 'E:\\知树\\knowtree.sqlite3',
      page: 'data',
      storageUsage: '1.2 MB',
      version: 'v0.1.0',
    });
    expect(desktop).toContain('E:\\知树\\knowtree.sqlite3');
    expect(desktop).toContain('data-action="choose-directory"');
    expect(desktop).not.toContain('存储占用');
  });

  it('shows the app version and update controls on the about page', () => {
    const html = settingsView({
      settings: makeSettings({ updateUrl: 'http://10.0.0.8/knowtree/latest.json' }),
      stats: emptyStats,
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'about',
      storageUsage: null,
      version: 'v0.1.0',
    });
    expect(html).toContain('v0.1.0');
    expect(html).toContain('name="updateUrl"');
    expect(html).toContain('http://10.0.0.8/knowtree/latest.json');
    expect(html).toContain('data-action="check-update"');
    expect(html).toContain('不会自动安装');
    expect(html).toContain('data-action="settings-back"');
  });

  it('renders an available update and escapes its text', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: { configured: true, model: 'deepseek-flash', mode: 'real' },
      aiError: null,
      petEnabled: true,
      isDesktop: false,
      storageLocation: null,
      page: 'about',
      storageUsage: null,
      version: 'v0.1.0',
      update: {
        checking: false,
        error: null,
        result: {
          status: 'update',
          currentVersion: '0.1.0',
          latestVersion: '0.2.0',
          notes: '<b>更新说明</b>',
          downloadUrl: 'http://10.0.0.8/knowtree/KnowTree-0.2.0.zip',
          sha256: 'a'.repeat(64),
        },
      },
    });
    expect(html).toContain('发现新版本');
    expect(html).toContain('v0.2.0');
    expect(html).toContain('&lt;b&gt;更新说明&lt;/b&gt;');
    expect(html).not.toContain('<b>更新说明</b>');
    expect(html).toContain('data-action="open-update"');
    expect(html).toContain(`data-url="http://10.0.0.8/knowtree/KnowTree-0.2.0.zip"`);
    expect(html).toContain('SHA-256');
  });

  it('shows update check errors without raw HTML', () => {
    const html = settingsView({
      settings: makeSettings(),
      stats: emptyStats,
      aiStatus: null,
      aiError: null,
      petEnabled: true,
      isDesktop: true,
      storageLocation: null,
      page: 'about',
      storageUsage: null,
      version: 'v0.1.0',
      update: { checking: false, result: null, error: '<img src=x onerror=alert(1)>' },
    });
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  });
});

describe('settingsPatchFromForm', () => {
  it('keeps only the fields present in the form data', () => {
    const data = new FormData();
    data.append('dailyCount', '2');
    expect(settingsPatchFromForm(data)).toEqual({ dailyCount: 2 });
  });

  it('maps a present aiEnabled flag without touching other settings', () => {
    const data = new FormData();
    data.append('aiEnabled', 'on');
    expect(settingsPatchFromForm(data)).toEqual({ aiEnabled: true });
  });

  it('trims a present update url and keeps an empty value as empty', () => {
    const data = new FormData();
    data.append('updateUrl', ' http://10.0.0.8/knowtree/latest.json ');
    expect(settingsPatchFromForm(data)).toEqual({
      updateUrl: 'http://10.0.0.8/knowtree/latest.json',
    });

    const empty = new FormData();
    empty.append('updateUrl', '   ');
    expect(settingsPatchFromForm(empty)).toEqual({ updateUrl: '' });
  });

  it('returns an empty patch for an empty form', () => {
    expect(settingsPatchFromForm(new FormData())).toEqual({});
  });

  it('reads all four fields when the full form is present', () => {
    const data = new FormData();
    data.append('dailyCount', '3');
    data.append('notificationTime', '21:30');
    data.append('notificationsEnabled', 'on');
    data.append('aiEnabled', 'on');
    expect(settingsPatchFromForm(data)).toEqual({
      dailyCount: 3,
      notificationTime: '21:30',
      notificationsEnabled: true,
      aiEnabled: true,
    });
  });
});

describe('buildSettingsPatch', () => {
  it('keeps only the controls the form actually contains', () => {
    document.body.innerHTML =
      '<form><select name="dailyCount"><option value="2" selected>2 条</option></select></form>';
    const form = document.querySelector<HTMLFormElement>('form');
    expect(buildSettingsPatch(form!)).toEqual({ dailyCount: 2 });
  });

  it('records an unchecked aiEnabled checkbox as false', () => {
    document.body.innerHTML = '<form><input type="checkbox" name="aiEnabled"></form>';
    const form = document.querySelector<HTMLFormElement>('form');
    expect(buildSettingsPatch(form!)).toEqual({ aiEnabled: false });
  });

  it('records an unchecked notificationsEnabled checkbox as false', () => {
    document.body.innerHTML = '<form><input type="checkbox" name="notificationsEnabled"></form>';
    const form = document.querySelector<HTMLFormElement>('form');
    expect(buildSettingsPatch(form!)).toEqual({ notificationsEnabled: false });
  });

  it('returns an empty patch for an empty form', () => {
    document.body.innerHTML = '<form></form>';
    const form = document.querySelector<HTMLFormElement>('form');
    expect(buildSettingsPatch(form!)).toEqual({});
  });

  it('reads all four fields when the full form is present', () => {
    document.body.innerHTML = `
      <form>
        <select name="dailyCount"><option value="3" selected>3 条</option></select>
        <input type="time" name="notificationTime" value="21:30">
        <input type="checkbox" name="notificationsEnabled" checked>
        <input type="checkbox" name="aiEnabled">
      </form>`;
    const form = document.querySelector<HTMLFormElement>('form');
    expect(buildSettingsPatch(form!)).toEqual({
      dailyCount: 3,
      notificationTime: '21:30',
      notificationsEnabled: true,
      aiEnabled: false,
    });
  });
});

describe('treePageHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术', sortOrder: 0 }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech', sortOrder: 0 }),
    makeNode({ id: 'control', name: '控制', parentId: 'robot', sortOrder: 0 }),
    makeNode({ id: 'reading', name: '阅读', sortOrder: 1 }),
  ];

  it('renders branches, children, counts and the unclassified entry', () => {
    const html = treePageHtml({
      listing: {
        nodes,
        entryCounts: new Map([
          ['tech', 2],
          ['robot', 3],
          ['control', 1],
        ]),
        unclassifiedCount: 4,
        pendingCount: 2,
      },
    });

    expect(html).toContain('data-action="open-node" data-id="tech"');
    expect(html).toContain('data-action="open-node" data-id="robot"');
    expect(html).toContain('data-action="open-node" data-id="control"');
    expect(html).toContain('data-action="open-unclassified"');
    expect(html).toContain('4 条还没找到位置');
    expect(html).toContain('2 条档案等待确认位置');
    expect(html).toContain('data-action="tree-mode" data-mode="all"');
    expect(html).toContain('data-action="new-root-node"');
    expect(html).toContain('data-action="organize-open"');
    expect(html).toContain('技术');
    expect(html).toContain('机器人');
  });

  it('builds paths and escapes node names', () => {
    expect(pathOf(nodes, 'control')).toEqual(['技术', '机器人', '控制']);
    const html = treePageHtml({
      listing: {
        nodes: [makeNode({ id: 'x', name: '<script>alert(1)</script>' })],
        entryCounts: new Map(),
        unclassifiedCount: 0,
        pendingCount: 0,
      },
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('nodeDrawerHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
  ];

  it('lists child nodes and entries with a close action', () => {
    const html = nodeDrawerHtml({
      nodes,
      entries: [
        makeEntry({
          id: 'e1',
          title: '焊接机器人',
          status: 'archived',
          nodeId: 'robot',
          aiNodeSuggestion: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
        }),
      ],
      nodeId: 'robot',
      path: ['技术', '机器人'],
    });

    expect(html).toContain('技术 / 机器人');
    expect(html).toContain('data-action="open-detail" data-id="e1"');
    expect(html).toContain('data-action="new-node" data-id="robot"');
    expect(html).toContain('data-action="edit-node" data-id="robot"');
    expect(html).toContain('data-action="move-node" data-id="robot"');
    expect(html).toContain('data-action="delete-node" data-id="robot"');
    expect(html).toContain('data-action="close-sheet"');
  });

  it('shows unclassified entries without node edit actions', () => {
    const html = nodeDrawerHtml({
      nodes,
      entries: [
        makeEntry({
          id: 'e2',
          title: '待归类',
          status: 'archived',
          nodeId: null,
          aiNodeSuggestion: { path: ['技术'], confidence: 0.6, reason: '同主题' },
        }),
      ],
      nodeId: null,
      path: ['未归类'],
    });

    expect(html).toContain('未归类');
    expect(html).toContain('AI 建议：技术 · 60%');
    expect(html).toContain('data-action="tree-mode" data-mode="all"');
    expect(html).not.toContain('data-action="new-node"');
  });
});

describe('nodeFormHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
    makeNode({ id: 'reading', name: '阅读' }),
  ];

  it('creates a child under a fixed parent', () => {
    const html = nodeFormHtml({
      mode: 'create',
      node: null,
      nodes,
      parentId: 'robot',
      moveTargets: [],
    });
    expect(html).toContain('data-form="node"');
    expect(html).toContain('name="mode" value="create"');
    expect(html).toContain('name="parentId" value="robot"');
    expect(html).toContain('技术 / 机器人');
    expect(html).toContain('name="name"');
  });

  it('only offers move targets that are not descendants', () => {
    const html = nodeFormHtml({
      mode: 'move',
      node: nodes[0] ?? null,
      nodes,
      parentId: null,
      moveTargets: [nodes[2] ?? makeNode({ id: 'reading', name: '阅读' })],
    });
    expect(html).toContain('name="mode" value="move"');
    expect(html).toContain('<option value="reading"');
    expect(html).not.toContain('<option value="robot"');
  });
});

describe('archiveDecisionHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
  ];

  it('offers the AI suggestion, an existing node and unclassified', () => {
    const html = archiveDecisionHtml(
      makeEntry({
        id: 'e1',
        status: 'inbox',
        aiNodeSuggestion: { path: ['技术', '机器人'], confidence: 0.82, reason: '同主题' },
      }),
      nodes,
    );

    expect(html).toContain('data-form="archive"');
    expect(html).toContain('AI 建议：技术 / 机器人');
    expect(html).toContain('82% 把握');
    expect(html).toContain('同主题');
    expect(html).toContain('<option value="tech">技术</option>');
    expect(html).toContain('<option value="robot">技术 / 机器人</option>');
    expect(html).toContain('value="unclassified"');
    expect(html).toContain('data-action="new-node-for-entry" data-id="e1"');
  });

  it('marks a missing suggestion path as new and keeps the suggestion selected', () => {
    const html = archiveDecisionHtml(
      makeEntry({
        id: 'e2',
        status: 'inbox',
        aiNodeSuggestion: { path: ['新领域'], confidence: 0.5, reason: '新方向' },
      }),
      nodes,
    );

    expect(html).toContain('将新建节点');
    expect(html).toContain('value="suggest" selected');
  });
});

describe('deleteNodeFormHtml', () => {
  const nodes = [
    makeNode({ id: 'tech', name: '技术' }),
    makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
  ];

  it('asks where entries go when the node has entries', () => {
    const html = deleteNodeFormHtml({
      node: nodes[1] ?? makeNode({ id: 'robot', name: '机器人', parentId: 'tech' }),
      nodes,
      entryCount: 3,
    });

    expect(html).toContain('data-form="delete-node"');
    expect(html).toContain('3 条条目不会删除');
    expect(html).toContain('value="parent" checked');
    expect(html).toContain('value="unclassified"');
    expect(html).toContain('移到未归类');
  });

  it('keeps the delete simple when the node is empty', () => {
    const html = deleteNodeFormHtml({
      node: nodes[0] ?? makeNode({ id: 'tech', name: '技术' }),
      nodes,
      entryCount: 0,
    });
    expect(html).toContain('这个节点下没有条目');
    expect(html).toContain('name="moveEntriesTo" value="unclassified"');
  });
});

describe('nodeFormHtml with entry', () => {
  it('carries the entry id through a create-then-archive flow', () => {
    const html = nodeFormHtml({
      mode: 'create',
      node: null,
      nodes: [],
      parentId: null,
      moveTargets: [],
      entryId: 'e9',
    });
    expect(html).toContain('name="entryId" value="e9"');
    expect(html).toContain('新建节点后归档');
  });
});

describe('organizeIntroHtml', () => {
  it('offers three scopes when AI is ready', () => {
    const html = organizeIntroHtml({
      counts: { all: 42, recent: 42, unclassified: 7, pending: 5 },
      aiReady: true,
    });

    expect(html).toContain('全部已归档');
    expect(html).toContain('最近 50 条');
    expect(html).toContain('仅未归类');
    expect(html).toContain('5 条已有建议');
    expect(html).toContain('data-action="organize-start" data-scope="all"');
    expect(html).toContain('data-action="organize-start" data-scope="unclassified"');
  });

  it('only offers existing suggestions when AI is unavailable', () => {
    const html = organizeIntroHtml({
      counts: { all: 7, recent: 7, unclassified: 7, pending: 2 },
      aiReady: false,
    });

    expect(html).toContain('AI 还没有配置或启用');
    expect(html).toContain('data-action="organize-start" data-scope="pending"');
    expect(html).toContain('继续确认 2 条已有建议');
    expect(html).not.toContain('data-action="organize-start" data-scope="all"');
    expect(html).toContain('data-action="organize-settings"');
  });
});

describe('organizeCardHtml', () => {
  const nodes = [makeNode({ id: 'tech', name: '技术' })];

  it('shows an actionable suggestion with existing path', () => {
    const html = organizeCardHtml({
      entry: makeEntry({
        id: 'e1',
        title: '<b>待整理</b>',
        status: 'archived',
        nodeId: null,
        aiNodeSuggestion: { path: ['技术'], confidence: 0.74, reason: '同主题' },
      }),
      nodes,
      paths: ['技术'],
      position: 1,
      total: 3,
      accepted: 0,
      skipped: 0,
      failed: 0,
      busy: false,
      error: null,
    });

    expect(html).toContain('第 1 / 3 条');
    expect(html).toContain('&lt;b&gt;待整理');
    expect(html).toContain('74% 把握');
    expect(html).toContain('同主题');
    expect(html).toContain('data-action="organize-accept">接受建议');
    expect(html).toContain('data-action="organize-skip"');
    expect(html).toContain('data-action="organize-choose"');
    expect(html).toContain('data-action="organize-pause"');
    expect(html).toContain('<option value="tech">技术</option>');
  });

  it('disables accept when the suggested path does not exist', () => {
    const html = organizeCardHtml({
      entry: makeEntry({
        id: 'e2',
        status: 'archived',
        nodeId: null,
        aiNodeSuggestion: { path: ['新领域'], confidence: 0.5, reason: '' },
      }),
      nodes,
      paths: ['技术'],
      position: 2,
      total: 3,
      accepted: 1,
      skipped: 0,
      failed: 0,
      busy: false,
      error: '先改选一个节点',
    });

    expect(html).toContain('路径还不存在');
    expect(html).toContain('data-action="organize-accept" disabled');
    expect(html).toContain('先改选一个节点');
  });

  it('shows the AI busy state', () => {
    const html = organizeCardHtml({
      entry: makeEntry({ id: 'e3', status: 'archived', nodeId: null }),
      nodes,
      paths: [],
      position: 1,
      total: 2,
      accepted: 0,
      skipped: 0,
      failed: 0,
      busy: true,
      error: null,
    });
    expect(html).toContain('AI 正在整理这一条');
    expect(html).toContain('data-action="organize-pause"');
  });
});

describe('organizeSummaryHtml', () => {
  it('lists failures escaped and offers a retry', () => {
    const html = organizeSummaryHtml({
      total: 10,
      accepted: 6,
      skipped: 2,
      failures: [{ title: '<img src=x>', message: '<script>bad</script>' }],
    });

    expect(html).toContain('已归类 6');
    expect(html).toContain('失败 1');
    expect(html).not.toContain('<script>bad</script>');
    expect(html).toContain('&lt;script&gt;bad');
    expect(html).toContain('data-action="organize-retry"');
    expect(html).toContain('data-action="organize-close"');
  });
});
