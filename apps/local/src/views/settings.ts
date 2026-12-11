import type { Settings, Stats } from '../core/types';
import type { AiStatus } from '../platform/ai-client';
import type { UpdateCheckResult } from '../platform/update-client';
import { escapeHtml, formatDateTime } from '../ui/format';

export type SettingsPage = 'root' | 'review' | 'ai' | 'companion' | 'data' | 'about';

export type SettingsPatch = Partial<
  Pick<
    Settings,
    'dailyCount' | 'notificationTime' | 'notificationsEnabled' | 'aiEnabled' | 'updateUrl'
  >
>;

export interface UpdateViewState {
  checking: boolean;
  error: string | null;
  result: UpdateCheckResult | null;
}

const EMPTY_UPDATE_STATE: UpdateViewState = { checking: false, error: null, result: null };

/**
 * 从子页表单提取设置补丁：只包含表单里实际存在的字段，缺失字段不填默认值，
 * 避免一个子页的改动把另一个子页的设置覆盖回默认。
 */
export function settingsPatchFromForm(data: FormData): SettingsPatch {
  const patch: SettingsPatch = {};
  if (data.has('dailyCount')) patch.dailyCount = Number(data.get('dailyCount'));
  if (data.has('notificationTime')) patch.notificationTime = String(data.get('notificationTime'));
  if (data.has('aiEnabled')) patch.aiEnabled = data.get('aiEnabled') === 'on';
  if (data.has('notificationsEnabled')) {
    patch.notificationsEnabled = data.get('notificationsEnabled') === 'on';
  }
  if (data.has('updateUrl')) patch.updateUrl = String(data.get('updateUrl') ?? '').trim();
  return patch;
}

/**
 * 从子页表单元素构建设置补丁。未选中的复选框不会出现在 FormData 里，
 * 但它属于当前表单的字段，必须把真实状态（false）带进补丁，否则关掉开关不会保存。
 */
export function buildSettingsPatch(form: HTMLFormElement): SettingsPatch {
  const data = new FormData(form);
  for (const name of ['notificationsEnabled', 'aiEnabled'] as const) {
    const control = form.elements.namedItem(name);
    if (control instanceof HTMLInputElement && control.type === 'checkbox' && !data.has(name)) {
      data.set(name, control.checked ? 'on' : '');
    }
  }
  return settingsPatchFromForm(data);
}

export interface AiConfigForm {
  configured: boolean;
  baseUrl: string;
  model: string;
  maskedKey: string | null;
  lastTestedAt: string | null;
  mode: 'real' | 'mock';
}

export interface SettingsViewInput {
  settings: Settings;
  stats: Stats;
  aiStatus: AiStatus | null;
  aiError: string | null;
  petEnabled: boolean;
  isDesktop: boolean;
  storageLocation: string | null;
  page: SettingsPage;
  storageUsage: string | null;
  version: string;
  aiConfig?: AiConfigForm | null;
  update?: UpdateViewState;
}

function aiStateText(status: AiStatus | null): string {
  if (!status) return '检查中';
  return status.configured ? `真实 AI · ${status.model}` : `模拟 AI · ${status.model}`;
}

function aiStateClass(status: AiStatus | null): string {
  if (!status) return 'is-checking';
  return status.configured ? 'is-real' : 'is-mock';
}

function subpageHead(title: string): string {
  return `<header class="settings-subpage-head">
    <button class="settings-back" type="button" data-action="settings-back" aria-label="返回设置">‹ 设置</button>
    <h1>${escapeHtml(title)}</h1>
  </header>`;
}

function rootPage(input: SettingsViewInput): string {
  const { settings, stats } = input;
  const aiSummary = input.aiStatus
    ? `${settings.aiEnabled ? '已启用' : '已关闭'} · ${input.aiStatus.configured ? '真实 AI' : '模拟 AI'}`
    : '检查中';
  // 桌面版的数据在 SQLite 里，navigator.storage.estimate() 与其无关，根页摘要不拼接。
  const dataSummary =
    !input.isDesktop && input.storageUsage
      ? `${stats.total} 条 · ${escapeHtml(input.storageUsage)}`
      : `${stats.total} 条`;
  const rows: ReadonlyArray<{ page: SettingsPage; label: string; value: string }> = [
    {
      page: 'review',
      label: '回顾',
      value: `每日 ${settings.dailyCount} 条 · ${escapeHtml(settings.notificationTime)}`,
    },
    { page: 'ai', label: 'AI 整理', value: aiSummary },
    { page: 'companion', label: '灵狐同伴', value: input.petEnabled ? '显示' : '隐藏' },
    { page: 'data', label: '数据与备份', value: dataSummary },
    { page: 'about', label: '关于', value: escapeHtml(input.version) },
  ];

  return `<section class="view view--settings">
    <header class="page-head">
      <div>
        <p class="eyebrow">设置</p>
        <h1>把知树调成你的样子</h1>
        <p class="sub">数据默认只留在这台设备；AI 只在你点击时出手。</p>
      </div>
    </header>
    <div class="settings-list">
      <section class="settings-group">
        ${rows
          .map(
            (row) => `<button class="settings-row" type="button" data-action="settings-open" data-page="${row.page}">
          <span class="settings-row__label">${row.label}</span>
          <span class="settings-row__value">${row.value}</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>`,
          )
          .join('')}
      </section>
    </div>
  </section>`;
}

function reviewPage(input: SettingsViewInput): string {
  const { settings } = input;
  return `<section class="view view--settings">
    ${subpageHead('回顾')}
    <form class="settings-list" data-form="settings">
      <section class="settings-group">
        <label class="settings-control">
          <span class="settings-row__label">每日回顾数量</span>
          <select name="dailyCount">
            ${[1, 2, 3]
              .map(
                (count) =>
                  `<option value="${count}"${settings.dailyCount === count ? ' selected' : ''}>${count} 条</option>`,
              )
              .join('')}
          </select>
        </label>
        <label class="settings-control">
          <span class="settings-row__label">提醒时间</span>
          <input name="notificationTime" type="time" value="${escapeHtml(settings.notificationTime)}">
        </label>
        <label class="settings-control">
          <span class="settings-row__label">本地通知</span>
          <span class="switch">
            <input type="checkbox" name="notificationsEnabled" ${settings.notificationsEnabled ? 'checked' : ''}>
            <span class="switch-track" aria-hidden="true"></span>
          </span>
        </label>
      </section>
      <p class="settings-group__hint">网页版只在页面打开时提醒；桌面版关闭窗口后仍留在托盘。</p>
    </form>
  </section>`;
}

function aiPage(input: SettingsViewInput): string {
  const { settings } = input;
  const aiError = input.aiError ?? settings.aiLastError;
  const config = input.aiConfig ?? null;
  const desktop = input.isDesktop;
  const statusText = desktop
    ? config
      ? config.configured
        ? `真实 AI · ${config.model}`
        : '未配置'
      : '检查中'
    : aiStateText(input.aiStatus);
  const statusClass = desktop
    ? config?.configured
      ? 'is-real'
      : 'is-mock'
    : aiStateClass(input.aiStatus);
  const keyPlaceholder = config?.configured
    ? `已保存 ${config.maskedKey ?? '****'}，留空表示不修改`
    : 'sk-...';
  const configForm = desktop && config
    ? `<form class="settings-list" data-form="ai-config">
      <section class="settings-group">
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">API Key</span>
          <input name="apiKey" type="password" autocomplete="off" placeholder="${escapeHtml(keyPlaceholder)}">
        </label>
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">Base URL</span>
          <input name="baseUrl" type="url" required value="${escapeHtml(config?.baseUrl ?? 'https://api.deepseek.com')}">
        </label>
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">模型</span>
          <input name="model" type="text" required value="${escapeHtml(config?.model ?? 'deepseek-flash')}">
        </label>
        <div class="settings-row">
          <span class="settings-row__label">最近测试</span>
          <span class="settings-row__value">${config?.lastTestedAt ? escapeHtml(formatDateTime(config.lastTestedAt)) : '尚未测试'}</span>
        </div>
        <button class="settings-row" type="submit">
          <span class="settings-row__label">保存配置</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <button class="settings-row" type="button" data-action="test-ai-config">
          <span class="settings-row__label">测试连接</span>
          <span class="settings-row__value">成功后保存当前配置</span>
        </button>
        <button class="settings-row" type="button" data-action="clear-ai-config">
          <span class="settings-row__label">清除 Key</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
      </section>
      <p class="settings-group__hint">Key 只存本机 Windows 凭据管理器，不上传、不导出、不进入日志；请求由本机直连上面的接口。Base URL 支持 http:// 与 https://；http 会明文传输 Key，只建议在可信内网使用。</p>
    </form>`
    : '';

  return `<section class="view view--settings">
    ${subpageHead('AI 整理')}
    <form class="settings-list" data-form="settings">
      <section class="settings-group">
        <label class="settings-control">
          <span class="settings-row__label">启用 AI 整理</span>
          <span class="switch">
            <input type="checkbox" name="aiEnabled" ${settings.aiEnabled ? 'checked' : ''}>
            <span class="switch-track" aria-hidden="true"></span>
          </span>
        </label>
        <div class="settings-row">
          <span class="settings-row__label">状态</span>
          <span class="settings-row__value ${statusClass}">${escapeHtml(statusText)}</span>
        </div>
        <div class="settings-row">
          <span class="settings-row__label">授权</span>
          <span class="settings-row__value">${settings.aiConsentAt ? `已同意 · ${formatDateTime(settings.aiConsentAt)}` : '首次使用真实 AI 时需确认'}</span>
        </div>
        ${settings.aiConsentAt ? `<button class="settings-row" type="button" data-action="revoke-ai-consent">
          <span class="settings-row__label">撤回 AI 授权</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>` : ''}
        <button class="settings-row" type="button" data-action="check-ai">
          <span class="settings-row__label">重新检查配置</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <button class="settings-row" type="button" data-action="organize-open">
          <span class="settings-row__label">整理已有档案</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
      </section>
      ${aiError ? `<p class="settings-error">${escapeHtml(aiError)}</p>` : ''}
      <p class="settings-group__hint">${desktop ? 'AI 不会自动改状态；摘要、标签和建议都只是参考。' : '网页版通过本地代理的环境变量配置 AI；桌面版可在这里填写 Key。'}</p>
    </form>
    ${configForm}
  </section>`;
}

function companionPage(input: SettingsViewInput): string {
  return `<section class="view view--settings">
    ${subpageHead('灵狐同伴')}
    <div class="settings-list">
      <section class="settings-group">
        <label class="settings-control">
          <span class="settings-row__label">显示灵狐</span>
          <span class="switch">
            <input type="checkbox" data-pet-enabled ${input.petEnabled ? 'checked' : ''}>
            <span class="switch-track" aria-hidden="true"></span>
          </span>
        </label>
      </section>
      <p class="settings-group__hint">灵狐只负责带路和提醒，不替你写、分类、归档或删除。</p>
    </div>
  </section>`;
}

function dataPage(input: SettingsViewInput): string {
  const { stats } = input;
  const storageRow = input.isDesktop
    ? `<div class="settings-row">
        <span class="settings-row__label">数据目录</span>
        <code class="settings-row__value">${escapeHtml(input.storageLocation ?? '默认目录')}</code>
        <button class="btn btn-quiet" data-action="choose-directory" type="button">更改</button>
      </div>`
    : `<div class="settings-row">
        <span class="settings-row__label">存储占用</span>
        <span class="settings-row__value">${escapeHtml(input.storageUsage ?? '无法读取')}</span>
      </div>`;
  return `<section class="view view--settings">
    ${subpageHead('数据与备份')}
    <div class="settings-list">
      <section class="settings-group">
        <div class="settings-row">
          <span class="settings-row__label">条目</span>
          <span class="settings-row__value">收件箱 ${stats.inbox} · 已存档 ${stats.archived} · 已丢弃 ${stats.discarded}</span>
        </div>
        ${storageRow}
        <button class="settings-row" type="button" data-action="export-json">
          <span class="settings-row__label">导出 JSON</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <button class="settings-row" type="button" data-action="export-markdown">
          <span class="settings-row__label">导出 Markdown</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <label class="settings-row settings-file-row">
          <span class="settings-row__label">导入 JSON</span>
          <input type="file" accept=".json,application/json" data-import class="settings-file-input">
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </label>
      </section>
      <p class="settings-group__hint">导出包含全部字段，再导入不会丢状态、AI 摘要或离线快照。</p>
    </div>
  </section>`;
}

export function updateStatusHtml(state: UpdateViewState): string {
  if (state.checking) {
    return '<p class="settings-group__hint" role="status">正在检查更新…</p>';
  }
  if (state.error) {
    return `<p class="settings-error" role="alert">${escapeHtml(state.error)}</p>`;
  }
  const result = state.result;
  if (!result) return '';
  if (result.status === 'latest') {
    return `<p class="settings-group__hint" role="status">已是最新版本：v${escapeHtml(result.latestVersion)}。</p>`;
  }

  return `<section class="settings-group update-card" role="status">
    <div class="settings-row">
      <span class="settings-row__label">发现新版本</span>
      <span class="settings-row__value">v${escapeHtml(result.latestVersion)}</span>
    </div>
    ${result.notes ? `<p class="update-card__notes">${escapeHtml(result.notes)}</p>` : ''}
    ${
      result.downloadUrl
        ? `<button class="settings-row" type="button" data-action="open-update" data-url="${escapeHtml(result.downloadUrl)}">
          <span class="settings-row__label">下载更新包</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <code class="update-card__url">${escapeHtml(result.downloadUrl)}</code>`
        : ''
    }
    ${result.sha256 ? `<p class="update-card__hash">SHA-256：${escapeHtml(result.sha256)}</p>` : ''}
    <p class="settings-group__hint">下载后核对校验值，退出知树再替换程序文件；不会静默安装。</p>
  </section>`;
}

function aboutPage(input: SettingsViewInput): string {
  const update = input.update ?? EMPTY_UPDATE_STATE;
  return `<section class="view view--settings">
    ${subpageHead('关于')}
    <form class="settings-list" data-form="settings">
      <section class="settings-group">
        <div class="settings-row">
          <span class="settings-row__label">当前版本</span>
          <span class="settings-row__value">${escapeHtml(input.version)}</span>
        </div>
        <label class="settings-control settings-control--stack">
          <span class="settings-row__label">更新清单地址</span>
          <input name="updateUrl" type="url" value="${escapeHtml(input.settings.updateUrl)}" placeholder="http://内网服务器/knowtree/latest.json" autocomplete="off">
        </label>
        <button class="settings-row" type="submit">
          <span class="settings-row__label">保存地址</span>
          <span class="settings-row__chevron" aria-hidden="true">›</span>
        </button>
        <button class="settings-row" type="button" data-action="check-update">
          <span class="settings-row__label">检查更新</span>
          <span class="settings-row__value">${update.checking ? '正在检查…' : '手动检查'}</span>
        </button>
      </section>
    </form>
    ${updateStatusHtml(update)}
    <p class="settings-group__hint">只检查、提示并打开下载页，不会自动安装；先收下来，再决定要不要留下。没有账号，没有云端，没有静默上传。</p>
  </section>`;
}

export function settingsView(input: SettingsViewInput): string {
  switch (input.page) {
    case 'review':
      return reviewPage(input);
    case 'ai':
      return aiPage(input);
    case 'companion':
      return companionPage(input);
    case 'data':
      return dataPage(input);
    case 'about':
      return aboutPage(input);
    default:
      return rootPage(input);
  }
}
