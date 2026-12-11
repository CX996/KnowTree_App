import './style.css';
import { mountCompanion, type Companion } from './companion/pet';
import { localDateKey } from './core/date';
import { filterInbox, type InboxFilter } from './core/items';
import { KnowTreeService, type OrganizeScope } from './core/service';
import { TreeService } from './core/tree';
import type { Entry, Node, Settings, Stats } from './core/types';
import { DOCUMENT_FILE_HINT, readDocumentFile } from './documents/file-import';
import { enrichEntry, fetchAiStatus, type AiStatus } from './platform/ai-client';
import {
  clearAiConfig,
  getAiConfig,
  saveAiConfig,
  testAiConnection,
  type AiConfigView,
} from './platform/ai-config';
import { contentFetchSupported, fetchLinkContent } from './platform/content-client';
import { checkForUpdate, normalizeWebUrl, openUpdateLink } from './platform/update-client';
import {
  isDesktopShell,
  nextReminderAt,
  notificationsSupported,
  requestNotificationPermission,
  showReminder,
} from './platform/notifications';
import { pickDirectory } from './platform/storage-location';
import { openDesktopStorage, type DesktopStorage } from './storage/desktop';
import { IndexedDbRepository } from './storage/idb';
import { emptyState, formatBytes, toast } from './ui/format';
import {
  archiveDecisionHtml,
  archiveDetailHtml,
  archiveListHtml,
  archiveView,
  editEntryFormHtml,
} from './views/archive';
import { captureFormHtml } from './views/capture';
import { inboxView } from './views/inbox';
import { organizeCardHtml, organizeIntroHtml, organizeSummaryHtml } from './views/organize';
import { cardSlot, reviewView } from './views/review';
import {
  buildSettingsPatch,
  settingsView,
  type SettingsPage,
  type UpdateViewState,
} from './views/settings';
import { deleteNodeFormHtml, nodeDrawerHtml, nodeFormHtml, treePageHtml } from './views/tree';

type Route = 'inbox' | 'tree' | 'review' | 'settings';
type SheetMode = 'detail' | 'edit' | 'capture' | 'archive' | 'node' | 'node-form' | 'organize';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('页面缺少 #app 容器');
const root: HTMLElement = app;

let service: KnowTreeService | null = null;
let tree: TreeService | null = null;
let desktopStorage: DesktopStorage | null = null;
let companion: Companion | null = null;
let route: Route = 'inbox';
let inboxFilter: InboxFilter = 'all';
let searchQuery = '';
let activeCard = 0;
let reviewTotal = 0;
let dueToday = 0;
let reminderTimer: number | undefined;
let archiveSearchTimer: number | undefined;
let archiveSearchToken = 0;
let sheetMode: SheetMode | null = null;
let sheetRequest = 0;
let detailId: string | null = null;
let treeMode: 'tree' | 'all' = 'tree';
let activeNodeId: string | null = null;
let aiStatus: AiStatus | null = null;
let aiConfig: AiConfigView | null = null;
let aiError: string | null = null;
let settingsPage: SettingsPage = 'root';
let updateState: UpdateViewState = { checking: false, error: null, result: null };
let fileImporting = false;
let dragDepth = 0;
const fetching = new Set<string>();

interface OrganizeFailure {
  entry: Entry;
  message: string;
}

interface OrganizeState {
  queue: Entry[];
  total: number;
  index: number;
  accepted: number;
  skipped: number;
  failures: OrganizeFailure[];
  attempted: Set<string>;
  busy: boolean;
  error: string | null;
}

let organize: OrganizeState | null = null;
const aiRunning = new Set<string>();

function svc(): KnowTreeService {
  if (!service) throw new Error('本地数据还没有准备好');
  return service;
}

function treeSvc(): TreeService {
  if (!tree) throw new Error('知识树还没有准备好');
  return tree;
}

function escapeSettingsPage(value: string | undefined): SettingsPage | null {
  switch (value) {
    case 'review':
    case 'ai':
    case 'companion':
    case 'data':
    case 'about':
      return value;
    default:
      return null;
  }
}

function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;
  return error instanceof Error && error.message ? error.message : fallback;
}

function setDropOverlay(visible: boolean): void {
  const overlay = root.querySelector<HTMLElement>('#dropOverlay');
  if (overlay) overlay.hidden = !visible;
}

function resetDrag(): void {
  dragDepth = 0;
  setDropOverlay(false);
}

function hasFilePayload(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return types ? Array.from(types).includes('Files') : false;
}

async function ingestDocumentFile(file: File): Promise<void> {
  if (fileImporting) {
    toast('正在解析上一份文档，请稍候');
    return;
  }
  fileImporting = true;
  try {
    toast(`正在解析：${file.name}`);
    const parsed = await readDocumentFile(file);
    await svc().capture({
      title: parsed.titleFromFile,
      content: parsed.markdown,
      sourceType: 'file',
      fileName: parsed.sourceName,
      mimeType: parsed.sourceMime,
      previewHtml: parsed.previewHtml ?? null,
    });
    await go('inbox');
    toast(`已收进收件箱：${parsed.titleFromFile}`);
  } catch (error) {
    toast(errorMessage(error, '文档解析失败'));
  } finally {
    fileImporting = false;
  }
}

function installFileDrop(): void {
  window.addEventListener('dragenter', (event) => {
    if (!hasFilePayload(event)) return;
    event.preventDefault();
    dragDepth += 1;
    setDropOverlay(true);
  });

  window.addEventListener('dragover', (event) => {
    if (!hasFilePayload(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    setDropOverlay(true);
  });

  window.addEventListener('dragleave', () => {
    if (dragDepth === 0) return;
    dragDepth -= 1;
    if (dragDepth === 0) setDropOverlay(false);
  });

  window.addEventListener('dragend', resetDrag);

  window.addEventListener('drop', (event) => {
    const files = event.dataTransfer?.files;
    if (!hasFilePayload(event) && !(files && files.length > 0)) return;
    event.preventDefault();
    resetDrag();
    const file = files?.[0];
    if (file) void ingestDocumentFile(file);
  });
}

function escapeRoute(value: string): Route | null {
  return value === 'inbox' || value === 'tree' || value === 'review' || value === 'settings'
    ? value
    : null;
}

function download(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sheetDialog(): HTMLDialogElement | null {
  return root.querySelector<HTMLDialogElement>('#sheet');
}

function sheetPanel(): HTMLElement | null {
  return root.querySelector<HTMLElement>('#sheetPanel');
}

function shell(): void {
  root.innerHTML = `
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">知</span>
          <span class="brand-name">知树</span>
        </div>
        <span class="local-badge">仅存本机</span>
      </header>
      <main id="view" class="view"></main>
      <button class="capture-fab" id="captureFab" data-action="open-capture" type="button" aria-label="收一条">
        <span class="capture-fab__plus" aria-hidden="true">＋</span>
        <span>收一条</span>
      </button>
      <nav class="tabbar" aria-label="主导航">
        <button class="tab" data-route="inbox" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z"/><path d="M4 13h5l2 3h2l2-3h5"/></svg>
          <span>收件箱</span>
          <span class="tab__badge" id="inboxBadge" hidden></span>
        </button>
        <button class="tab" data-route="review" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="12" height="14" rx="2"/><path d="M8 9h4M8 13h4M18 8l2 2-2 2"/></svg>
          <span>回顾</span>
        </button>
        <button class="tab" data-route="tree" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v5M12 9H6v4M12 9h6v4M6 13v3M18 13v3"/><circle cx="12" cy="4" r="1.5"/><circle cx="6" cy="18" r="1.5"/><circle cx="18" cy="18" r="1.5"/></svg>
          <span>树</span>
        </button>
        <button class="tab" data-route="settings" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/></svg>
          <span>设置</span>
        </button>
      </nav>
      <div class="drop-overlay" id="dropOverlay" hidden aria-hidden="true">
        <div class="drop-overlay__card">
          <div class="drop-overlay__sigil" aria-hidden="true">收</div>
          <h2 class="drop-overlay__title">松手，收进知树</h2>
          <p class="drop-overlay__hint">${DOCUMENT_FILE_HINT}</p>
        </div>
      </div>
      <div id="toast" class="toast" role="status" aria-live="polite"></div>
      <dialog class="sheet" id="sheet" aria-label="详情与操作">
        <div class="sheet__panel" id="sheetPanel"></div>
      </dialog>
    </div>
  `;
}

function syncNav(inboxCount: number): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-route]')) {
    const active = button.dataset.route === route;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }

  const badge = root.querySelector<HTMLElement>('#inboxBadge');
  if (badge) {
    badge.textContent = inboxCount > 99 ? '99+' : String(inboxCount);
    badge.hidden = inboxCount <= 0;
  }
}

function syncFab(): void {
  const fab = root.querySelector<HTMLButtonElement>('#captureFab');
  if (fab) fab.hidden = route === 'review' || route === 'settings';
}

function refreshCompanion(routeOverride?: string): void {
  companion?.refresh({ dueCount: dueToday, route: routeOverride ?? route });
}

function normalizeActive(): void {
  if (reviewTotal <= 0) {
    activeCard = 0;
    return;
  }
  activeCard = ((activeCard % reviewTotal) + reviewTotal) % reviewTotal;
}

function syncOrbit(): void {
  const deck = root.querySelector<HTMLElement>('#orbitDeck');
  if (!deck) return;

  for (const card of deck.querySelectorAll<HTMLElement>('.oracle-card')) {
    const index = Number(card.dataset.cardIndex ?? '-1');
    if (!Number.isInteger(index) || index < 0) continue;
    card.classList.remove('slot-0', 'slot--1', 'slot-1', 'slot-far');
    card.classList.add(cardSlot(index, activeCard, reviewTotal));
    const active = index === activeCard;
    card.classList.toggle('is-active', active);
    const actions = card.querySelector<HTMLElement>('.oracle-actions');
    if (actions) actions.hidden = !(active && card.classList.contains('pending'));
  }

  const counter = root.querySelector<HTMLElement>('#orbitCounter');
  if (counter) counter.textContent = reviewTotal ? `${activeCard + 1} / ${reviewTotal}` : '0 / 0';

  root.querySelectorAll<HTMLElement>('.orbit-dot').forEach((dot, index) => {
    const active = index === activeCard;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-pressed', String(active));
  });
}

async function render(): Promise<void> {
  const view = root.querySelector<HTMLElement>('#view');
  if (!view) return;

  const statsBefore = await svc().stats();

  if (route === 'inbox') {
    const inbox = await svc().listInbox();
    view.innerHTML = inboxView({
      entries: filterInbox(inbox, inboxFilter),
      filter: inboxFilter,
      counts: {
        total: inbox.length,
        aiPending: inbox.filter((entry) => entry.aiStatus === 'none').length,
        duplicate: inbox.filter((entry) => entry.duplicateOf !== null).length,
        aiError: inbox.filter((entry) => entry.aiStatus === 'error').length,
      },
      canFetch: contentFetchSupported(),
    });
  } else if (route === 'review') {
    const today = await svc().today();
    reviewTotal = today.total;
    normalizeActive();
    view.innerHTML = reviewView({
      date: today.date,
      reviews: today.reviews,
      total: today.total,
      done: today.done,
      activeCard,
      archivedCount: statsBefore.archived,
    });
  } else if (route === 'tree') {
    if (treeMode === 'all') {
      view.innerHTML = archiveView({
        query: searchQuery,
        entries: await svc().searchArchive(searchQuery),
        mode: 'all',
      });
    } else {
      view.innerHTML = treePageHtml({
        listing: await treeSvc().list(),
        activeNodeId,
      });
    }
  } else {
    const [settings, stats] = await Promise.all([svc().getSettings(), svc().stats()]);
    view.innerHTML = settingsView({
      settings,
      stats,
      aiStatus,
      aiError,
      petEnabled: companion?.isEnabled() ?? true,
      isDesktop: Boolean(desktopStorage),
      storageLocation: desktopStorage?.location.currentDir ?? null,
      page: settingsPage,
      storageUsage: await estimateStorageUsage(),
      version: `v${__APP_VERSION__}`,
      aiConfig,
      update: updateState,
    });
  }

  syncNav(statsBefore.inbox);
  syncFab();
  if (route === 'review') syncOrbit();
  else reviewTotal = 0;

  // 首次 today() 会生成当日牌阵，statsBefore 取得过早，必须重取 dueToday。
  dueToday = route === 'review' ? (await svc().stats()).dueToday : statsBefore.dueToday;
  refreshCompanion();
}

async function estimateStorageUsage(): Promise<string | null> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    return estimate?.usage != null ? formatBytes(estimate.usage) : null;
  } catch {
    return null;
  }
}

function showFatal(error: unknown): void {
  const view = root.querySelector<HTMLElement>('#view');
  if (!view) return;
  view.innerHTML = emptyState(
    '本地数据暂时打不开',
    errorMessage(error, '未知错误'),
  );
}

function go(next: Route): Promise<void> {
  if (next === 'tree') treeMode = 'tree';
  route = next;
  // 设置 Tab 导航进入时总是回到根页，不复原子页。
  if (next === 'settings') settingsPage = 'root';
  closeSheet();
  return render().catch(showFatal);
}

function openSheet(html: string, mode: SheetMode): void {
  const dialog = sheetDialog();
  const panel = sheetPanel();
  if (!dialog || !panel) return;
  panel.innerHTML = html;
  sheetMode = mode;
  dialog.setAttribute(
    'aria-label',
    mode === 'capture' ? '收一条' : mode === 'edit' ? '编辑条目' : '详情与操作',
  );
  if (!dialog.open) dialog.showModal();
}

function closeSheet(): void {
  const dialog = sheetDialog();
  const wasCapture = sheetMode === 'capture';
  if (dialog?.open) dialog.close();
  const panel = sheetPanel();
  if (panel) panel.innerHTML = '';
  sheetRequest += 1;
  sheetMode = null;
  detailId = null;
  activeNodeId = null;
  organize = null;
  if (wasCapture) refreshCompanion();
}

function focusCapture(): void {
  window.setTimeout(() => {
    root.querySelector<HTMLTextAreaElement>('#sheetPanel textarea[name="content"]')?.focus();
  }, 30);
}

function openCapture(): void {
  if (sheetMode === 'capture' && sheetDialog()?.open) {
    focusCapture();
    return;
  }
  sheetRequest += 1;
  openSheet(captureFormHtml(), 'capture');
  focusCapture();
  refreshCompanion('capture');
}

async function openDetail(id: string): Promise<void> {
  const request = ++sheetRequest;
  const entry = await svc().getEntry(id);
  if (request !== sheetRequest) return;
  if (!entry) {
    toast('这条内容已经不在了');
    return;
  }
  detailId = id;
  openSheet(archiveDetailHtml(entry, { canFetch: contentFetchSupported() }), 'detail');
}

async function openNode(nodeId: string | null): Promise<void> {
  const request = ++sheetRequest;
  const [listing, entries, path] = await Promise.all([
    treeSvc().list(),
    treeSvc().listEntries(nodeId),
    nodeId ? treeSvc().pathOf(nodeId) : Promise.resolve(['未归类']),
  ]);
  if (request !== sheetRequest) return;
  activeNodeId = nodeId;
  openSheet(
    nodeDrawerHtml({ nodes: listing.nodes, entries, nodeId, path }),
    'node',
  );
}

async function openNodeForm(input: {
  mode: 'create' | 'rename' | 'move';
  node: Node | null;
  parentId: string | null;
  entryId?: string | null;
}): Promise<void> {
  const nodes = await treeSvc().listNodes();
  const moveTargets =
    input.mode === 'move' && input.node
      ? await treeSvc().moveTargets(input.node.id)
      : nodes;
  openSheet(
    nodeFormHtml({
      mode: input.mode,
      node: input.node,
      nodes,
      parentId: input.parentId,
      moveTargets,
      entryId: input.entryId ?? null,
    }),
    'node-form',
  );
}

function organizeText(entry: Entry): string {
  const summary = entry.aiSummary?.trim();
  return summary ? summary : entry.content.slice(0, 6000);
}

async function openOrganize(): Promise<void> {
  const [all, unclassified, settings] = await Promise.all([
    svc().listForOrganize('all'),
    svc().listForOrganize('unclassified'),
    svc().getSettings(),
  ]);
  if (!aiStatus) await loadAiStatus();
  openSheet(
    organizeIntroHtml({
      counts: {
        all: all.length,
        recent: Math.min(50, all.length),
        unclassified: unclassified.length,
        pending: unclassified.filter((entry) => entry.aiNodeSuggestion !== null).length,
      },
      aiReady: aiStatus?.configured === true && settings.aiEnabled,
    }),
    'organize',
  );
}

async function startOrganize(scope: OrganizeScope | 'pending'): Promise<void> {
  const raw = await svc().listForOrganize(scope === 'pending' ? 'all' : scope);
  const selected = scope === 'pending'
    ? raw.filter((entry) => entry.aiNodeSuggestion !== null)
    : raw;
  const queue = selected.filter((entry) => entry.nodeId === null);
  const needsAi = queue.some((entry) => entry.aiNodeSuggestion === null);

  if (needsAi) {
    const settings = await svc().getSettings();
    if (!settings.aiEnabled) {
      toast('先在设置里启用 AI 整理');
      return;
    }
    if (!(await ensureAiConsent())) return;
  }

  organize = {
    queue,
    total: queue.length,
    index: 0,
    accepted: 0,
    skipped: selected.length - queue.length,
    failures: [],
    attempted: new Set(),
    busy: false,
    error: null,
  };
  openSheet('<p class="settings-group__hint">正在准备整理…</p>', 'organize');
  await showOrganizeStep();
}

async function renderOrganizeSheet(): Promise<void> {
  const state = organize;
  if (!state) return;
  const entry = state.queue[state.index];
  if (!entry) {
    renderOrganizeSummary();
    return;
  }
  const [nodes, paths] = await Promise.all([treeSvc().listNodes(), treeSvc().listPaths()]);
  if (state !== organize) return;
  const panel = sheetPanel();
  if (!panel) return;
  panel.innerHTML = organizeCardHtml({
    entry,
    nodes,
    paths,
    position: state.index + 1,
    total: state.total,
    accepted: state.accepted,
    skipped: state.skipped,
    failed: state.failures.length,
    busy: state.busy,
    error: state.error,
  });
}

function renderOrganizeSummary(): void {
  const state = organize;
  if (!state) return;
  const panel = sheetPanel();
  if (!panel) return;
  panel.innerHTML = organizeSummaryHtml({
    total: state.total,
    accepted: state.accepted,
    skipped: state.skipped,
    failures: state.failures.map((failure) => ({
      title: failure.entry.title,
      message: failure.message,
    })),
  });
}

async function showOrganizeStep(): Promise<void> {
  const state = organize;
  if (!state) return;

  while (state.index < state.queue.length) {
    const queued = state.queue[state.index];
    if (!queued) {
      state.index += 1;
      continue;
    }
    const fresh = await svc().getEntry(queued.id);
    if (!fresh) {
      state.index += 1;
      continue;
    }
    if (fresh.nodeId !== null) {
      state.skipped += 1;
      state.index += 1;
      continue;
    }
    state.queue[state.index] = fresh;

    if (!fresh.aiNodeSuggestion && !state.attempted.has(fresh.id)) {
      state.attempted.add(fresh.id);
      state.busy = true;
      state.error = null;
      await renderOrganizeSheet();
      try {
        const result = await enrichEntry({
          title: fresh.title,
          text: organizeText(fresh),
          sourceType: fresh.sourceType,
          tree: await treeSvc().listPaths(),
        });
        const updated = await svc().applyAiResult(
          fresh.id,
          result.enrichment,
          result.model,
          result.mode,
        );
        state.queue[state.index] = updated;
      } catch (error) {
        const message = errorMessage(error, 'AI 整理失败');
        state.failures.push({ entry: fresh, message });
        try {
          await svc().markAiError(fresh.id, message);
        } catch {
          // 条目可能在整理期间被删除。
        }
        state.index += 1;
      } finally {
        state.busy = false;
      }
      if (state.index >= state.queue.length) break;
      if (!state.queue[state.index]?.aiNodeSuggestion) continue;
    }

    if (state.index < state.queue.length) {
      await renderOrganizeSheet();
      return;
    }
  }

  state.busy = false;
  renderOrganizeSummary();
}

async function openEdit(id: string): Promise<void> {
  const request = ++sheetRequest;
  const entry = await svc().getEntry(id);
  if (request !== sheetRequest) return;
  if (!entry) {
    toast('这条内容已经不在了');
    return;
  }
  if (entry.status === 'discarded') {
    toast('已丢弃的条目先恢复再编辑');
    return;
  }
  openSheet(editEntryFormHtml(entry), 'edit');
}

function parseTags(value: string): string[] {
  return value
    .split(/[,，、\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 5);
}

async function loadAiStatus(): Promise<void> {
  try {
    if (isDesktopShell()) {
      aiConfig = await getAiConfig();
      aiStatus = {
        configured: aiConfig.configured,
        model: aiConfig.model,
        mode: aiConfig.mode,
      };
      aiError = null;
      return;
    }
    aiStatus = await fetchAiStatus();
    aiConfig = null;
    aiError = null;
  } catch (error) {
    aiStatus = null;
    aiError = errorMessage(error, '无法读取 AI 状态');
  }
}

async function refreshAiStatus(): Promise<void> {
  await loadAiStatus();
  if (route === 'settings') await render().catch(showFatal);
}

async function ensureAiConsent(): Promise<boolean> {
  const settings = await svc().getSettings();
  if (settings.aiConsentAt) return true;
  if (!aiStatus) await loadAiStatus();
  if (!aiStatus) {
    toast('无法确认 AI 配置，已取消发送');
    return false;
  }
  if (!aiStatus.configured) return true;

  const target = desktopStorage ? '本机 AI 通道' : '本机的本地代理';
  const model = aiStatus?.model ?? 'deepseek-flash';
  const accepted = window.confirm(
    `首次使用真实 AI 整理，需要把当前条目的标题、正文和类型，以及现有知识树的节点名称（只用于给出归类建议）交给${target}；它只把正文前 6000 字符转给你配置的 AI 接口（模型 ${model}）。\n\n不会上传整个档案库，也不会自动存档或丢弃。\n\n同意状态会保存在本机，可在设置页撤销。\n\n同意并继续吗？`,
  );
  if (!accepted) {
    toast('已取消，AI 没有发送任何内容');
    return false;
  }
  await svc().updateSettings({ aiConsentAt: new Date().toISOString() });
  return true;
}

async function runFetch(id: string): Promise<void> {
  if (fetching.has(id)) return;
  if (!contentFetchSupported()) {
    try {
      await svc().markFetchSkipped(id);
    } catch {
      // 条目可能在操作期间被删除。
    }
    toast('当前桌面版暂不支持抓取正文，链接已保留');
    await render().catch(showFatal);
    if (sheetMode === 'detail' && detailId === id) await openDetail(id);
    return;
  }
  fetching.add(id);
  try {
    const entry = await svc().getEntry(id);
    if (!entry?.sourceUrl) {
      toast('这条没有可抓取的链接');
      return;
    }
    try {
      await svc().markFetchPending(id);
      await render().catch(showFatal);
      const content = await fetchLinkContent(entry.sourceUrl);
      await svc().applyFetchResult(id, content);
      toast('正文已离线保存');
    } catch (error) {
      const message = errorMessage(error, '抓取失败，链接已保留');
      try {
        await svc().markFetchError(id, message);
      } catch {
        // 条目可能在抓取期间被删除。
      }
      toast(message);
    } finally {
      await render().catch(showFatal);
      if (sheetMode === 'detail' && detailId === id) await openDetail(id);
    }
  } finally {
    fetching.delete(id);
  }
}

async function runAi(id: string): Promise<void> {
  if (aiRunning.has(id)) return;
  aiRunning.add(id);
  try {
    const settings = await svc().getSettings();
    if (!settings.aiEnabled) {
      toast('先在设置里启用 AI 整理');
      return;
    }
    if (!(await ensureAiConsent())) return;
    const entry = await svc().getEntry(id);
    if (!entry) {
      toast('这条内容已经不在了');
      return;
    }

    try {
      await svc().markAiPending(id);
      await render().catch(showFatal);
      const result = await enrichEntry({
        title: entry.title,
        text: entry.content || entry.sourceUrl || '',
        sourceType: entry.sourceType,
        tree: await treeSvc().listPaths(),
      });
      await svc().applyAiResult(id, result.enrichment, result.model, result.mode);
      aiError = null;
      const truncatedNote = result.truncated
        ? '（正文超过 6000 字，只发送了前 6000 字）'
        : '';
      toast(
        result.mode === 'mock'
          ? `已用模拟 AI 整理（本机生成）${truncatedNote}`
          : `AI 已整理 · ${result.model}${truncatedNote}`,
      );
    } catch (error) {
      const message = errorMessage(error, 'AI 整理失败');
      try {
        await svc().markAiError(id, message);
      } catch {
        // 条目可能在整理期间被删除。
      }
      aiError = message;
      toast(`AI 整理失败：${message}`);
    } finally {
      await render().catch(showFatal);
      if (sheetMode === 'detail' && detailId === id) await openDetail(id);
    }
  } finally {
    aiRunning.delete(id);
  }
}

async function refreshArchiveResults(): Promise<void> {
  if (route !== 'tree' || treeMode !== 'all') return;
  const token = ++archiveSearchToken;
  const entries = await svc().searchArchive(searchQuery);
  if (token !== archiveSearchToken || route !== 'tree' || treeMode !== 'all') return;
  const results = root.querySelector<HTMLElement>('#archiveResults');
  if (results) results.innerHTML = archiveListHtml(searchQuery, entries);
  const count = root.querySelector<HTMLElement>('#archiveCount');
  if (count) {
    count.textContent = searchQuery
      ? `找到 ${entries.length} 条`
      : `共 ${entries.length} 条已存档`;
  }
}

async function changeDataDir(dir: string | null): Promise<void> {
  if (!desktopStorage) return;
  const target = dir ?? desktopStorage.location.defaultDir;
  const confirmed = window.confirm(
    `把数据移动到：\n${target}\n\n完成后会自动重新加载。确定继续吗？`,
  );
  if (!confirmed) return;

  try {
    await desktopStorage.changeDirectory(dir);
    window.location.reload();
  } catch (error) {
    window.alert(
      `无法更改数据目录：${errorMessage(error, '未知错误')}\n\n将继续使用原来的位置。`,
    );
    window.location.reload();
  }
}

async function handleAction(
  action: string,
  id: string | undefined,
  element?: HTMLElement,
): Promise<void> {
  switch (action) {
    case 'open-capture':
      openCapture();
      return;
    case 'pick-file':
      root.querySelector<HTMLInputElement>('[data-file-input]')?.click();
      return;
    case 'close-capture':
    case 'close-detail':
    case 'close-edit':
    case 'close-sheet':
      closeSheet();
      return;
    case 'settings-open': {
      const page = escapeSettingsPage(element?.dataset.page);
      if (!page) return;
      settingsPage = page;
      await render().catch(showFatal);
      return;
    }
    case 'settings-back':
      settingsPage = 'root';
      await render().catch(showFatal);
      return;
    case 'go-inbox':
      await go('inbox');
      return;
    case 'inbox-filter': {
      const filter = element?.dataset.filter;
      if (filter === 'all' || filter === 'pending' || filter === 'duplicate' || filter === 'ai-error') {
        inboxFilter = filter;
        await render().catch(showFatal);
      }
      return;
    }
    case 'tree-mode': {
      const mode = element?.dataset.mode;
      if (mode === 'tree' || mode === 'all') {
        treeMode = mode;
        await render().catch(showFatal);
      }
      return;
    }
    case 'open-node':
      if (id) await openNode(id);
      return;
    case 'open-unclassified':
      await openNode(null);
      return;
    case 'new-root-node':
      await openNodeForm({ mode: 'create', node: null, parentId: null });
      return;
    case 'new-node':
      if (id) await openNodeForm({ mode: 'create', node: null, parentId: id });
      return;
    case 'new-node-for-entry':
      if (id) await openNodeForm({ mode: 'create', node: null, parentId: null, entryId: id });
      return;
    case 'edit-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (node) await openNodeForm({ mode: 'rename', node, parentId: node.parentId });
      return;
    }
    case 'move-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (node) await openNodeForm({ mode: 'move', node, parentId: node.parentId });
      return;
    }
    case 'delete-node': {
      if (!id) return;
      const nodes = await treeSvc().listNodes();
      const node = nodes.find((item) => item.id === id);
      if (!node) return;
      if (nodes.some((item) => item.parentId === id)) {
        toast('先处理子节点，再删除这个节点');
        return;
      }
      const listing = await treeSvc().list();
      openSheet(
        deleteNodeFormHtml({
          node,
          nodes,
          entryCount: listing.entryCounts.get(id) ?? 0,
        }),
        'node-form',
      );
      return;
    }
    case 'open-detail':
      if (id) await openDetail(id);
      return;
    case 'edit-entry':
      if (id) await openEdit(id);
      return;
    case 'fetch-link':
      if (id) await runFetch(id);
      return;
    case 'run-ai':
      if (id) await runAi(id);
      return;
    case 'archive': {
      if (!id) return;
      const [entry, nodes] = await Promise.all([svc().getEntry(id), treeSvc().listNodes()]);
      if (!entry) return;
      openSheet(archiveDecisionHtml(entry, nodes), 'archive');
      return;
    }
    case 'organize-open':
      await openOrganize();
      return;
    case 'organize-start': {
      const scope = element?.dataset.scope;
      if (
        scope === 'all'
        || scope === 'recent'
        || scope === 'unclassified'
        || scope === 'pending'
      ) {
        await startOrganize(scope);
      }
      return;
    }
    case 'organize-accept': {
      const state = organize;
      const entry = state?.queue[state.index];
      if (!state || !entry) return;
      const suggestion = entry.aiNodeSuggestion;
      if (!suggestion) {
        state.error = '这一条没有 AI 建议，请改选节点或跳过';
        await renderOrganizeSheet();
        return;
      }
      const fresh = await svc().getEntry(entry.id);
      if (!fresh) {
        state.index += 1;
        await showOrganizeStep();
        return;
      }
      if (fresh.nodeId !== null) {
        state.skipped += 1;
        state.index += 1;
        await showOrganizeStep();
        return;
      }
      const paths = await treeSvc().listPaths();
      if (!paths.includes(suggestion.path.join(' / '))) {
        state.error = '建议路径还不存在，请先改选已有节点';
        await renderOrganizeSheet();
        return;
      }
      try {
        const node = await treeSvc().ensurePath(suggestion.path);
        await treeSvc().assignEntry(entry.id, node.id);
        state.accepted += 1;
        state.index += 1;
        state.error = null;
        await showOrganizeStep();
      } catch (error) {
        state.error = errorMessage(error, '放入节点失败');
        await renderOrganizeSheet();
      }
      return;
    }
    case 'organize-choose': {
      const state = organize;
      const entry = state?.queue[state.index];
      if (!state || !entry) return;
      const select = sheetPanel()?.querySelector<HTMLSelectElement>('select[name="organizeNodeId"]');
      const nodeId = select?.value ?? '';
      if (!nodeId) {
        state.error = '先选择一个节点';
        await renderOrganizeSheet();
        return;
      }
      try {
        const fresh = await svc().getEntry(entry.id);
        if (!fresh) {
          state.index += 1;
          await showOrganizeStep();
          return;
        }
        if (fresh.nodeId !== null) {
          state.skipped += 1;
          state.index += 1;
          await showOrganizeStep();
          return;
        }
        await treeSvc().assignEntry(entry.id, nodeId);
        state.accepted += 1;
        state.index += 1;
        state.error = null;
        await showOrganizeStep();
      } catch (error) {
        state.error = errorMessage(error, '放入节点失败');
        await renderOrganizeSheet();
      }
      return;
    }
    case 'organize-skip': {
      const state = organize;
      if (!state) return;
      state.index += 1;
      state.error = null;
      await showOrganizeStep();
      return;
    }
    case 'organize-pause': {
      const state = organize;
      if (!state) return;
      organize = null;
      closeSheet();
      toast('已暂停整理，AI 建议已保留');
      treeMode = 'tree';
      await render().catch(showFatal);
      return;
    }
    case 'organize-retry': {
      const state = organize;
      if (!state || state.failures.length === 0) return;
      const failures = state.failures;
      state.queue = failures.map((failure) => failure.entry);
      state.total = state.queue.length;
      state.index = 0;
      state.failures = [];
      state.error = null;
      for (const failure of failures) state.attempted.delete(failure.entry.id);
      await showOrganizeStep();
      return;
    }
    case 'organize-close': {
      organize = null;
      closeSheet();
      treeMode = 'tree';
      await go('tree');
      return;
    }
    case 'organize-settings':
      organize = null;
      closeSheet();
      await go('settings');
      settingsPage = 'ai';
      await render().catch(showFatal);
      return;
    case 'discard': {
      if (!id) return;
      const entry = await svc().getEntry(id);
      if (!entry) return;
      await svc().discardEntry(id);
      closeSheet();
      await render().catch(showFatal);
      toast(entry.status === 'archived' ? '已移出档案' : '已丢弃', {
        label: '撤销',
        action: 'undo-discard',
        id,
      });
      return;
    }
    case 'undo-discard': {
      if (!id) return;
      await svc().restoreEntry(id);
      toast('已撤销');
      await render().catch(showFatal);
      return;
    }
    case 'restore': {
      if (!id) return;
      await svc().restoreEntry(id);
      closeSheet();
      toast('已恢复');
      await render().catch(showFatal);
      return;
    }
    case 'toggle-review': {
      if (!id) return;
      const excluded = element?.dataset.excluded === 'true';
      await svc().setReviewExcluded(id, excluded);
      toast(excluded ? '已排除回顾' : '已加入回顾');
      await render().catch(showFatal);
      if (sheetMode === 'detail') await openDetail(id);
      return;
    }
    case 'delete-entry': {
      if (!id) return;
      const entry = await svc().getEntry(id);
      if (!entry) return;
      const confirmed = window.confirm(
        `永久删除「${entry.title}」？\n\n这会同时删除它的回顾记录，无法恢复。`,
      );
      if (!confirmed) return;
      await svc().deleteEntry(id);
      closeSheet();
      toast('已永久删除');
      await render().catch(showFatal);
      return;
    }
    case 'done':
    case 'skip': {
      if (!id) return;
      closeSheet();
      await svc().markReview(id, action === 'done' ? 'done' : 'skipped');
      const progress = await svc().today();
      const nextPending = progress.reviews.findIndex((view) => view.review.status === 'pending');
      if (nextPending >= 0) activeCard = nextPending;
      await render().catch(showFatal);
      if (action === 'done') companion?.celebrate();
      return;
    }
    case 'select-card': {
      const index = Number(element?.dataset.index ?? '-1');
      if (!Number.isInteger(index) || index < 0) return;
      if (index === activeCard) {
        const entryId = element?.closest<HTMLElement>('.oracle-card')?.dataset.entryId;
        if (entryId) await openDetail(entryId);
        return;
      }
      activeCard = index;
      normalizeActive();
      syncOrbit();
      return;
    }
    case 'orbit-prev':
      activeCard -= 1;
      normalizeActive();
      syncOrbit();
      return;
    case 'orbit-next':
      activeCard += 1;
      normalizeActive();
      syncOrbit();
      return;
    case 'orbit-dot': {
      const index = Number(element?.dataset.index ?? '-1');
      if (!Number.isInteger(index) || index < 0) return;
      activeCard = index;
      normalizeActive();
      syncOrbit();
      return;
    }
    case 'export-json': {
      const json = await svc().exportJson();
      download(`knowtree-${localDateKey()}.json`, json, 'application/json');
      toast('已导出 JSON 备份');
      return;
    }
    case 'export-markdown': {
      const markdown = await svc().exportMarkdown();
      download(`knowtree-${localDateKey()}.md`, markdown, 'text/markdown');
      toast('已导出 Markdown');
      return;
    }
    case 'test-ai-config': {
      const form = element?.closest<HTMLFormElement>('form[data-form="ai-config"]');
      if (!form) return;
      try {
        const result = await testAiConnection(readAiConfigForm(form));
        aiConfig = result.config;
        aiStatus = {
          configured: aiConfig.configured,
          model: aiConfig.model,
          mode: aiConfig.mode,
        };
        aiError = null;
        toast(result.message);
        await render().catch(showFatal);
      } catch (error) {
        toast(`连接失败：${errorMessage(error, '未知错误')}`);
      }
      return;
    }
    case 'clear-ai-config': {
      const confirmed = window.confirm(
        '清除本机保存的 AI Key？之后需要重新填写才能使用真实 AI。',
      );
      if (!confirmed) return;
      try {
        aiConfig = await clearAiConfig();
        aiStatus = {
          configured: aiConfig.configured,
          model: aiConfig.model,
          mode: aiConfig.mode,
        };
        aiError = null;
        toast('已清除 AI Key');
        await render().catch(showFatal);
      } catch (error) {
        toast(errorMessage(error, '清除失败'));
      }
      return;
    }
    case 'check-ai':
      await refreshAiStatus();
      toast(
        aiStatus?.configured
          ? `${desktopStorage ? '本机' : '本地代理'}已配置 ${aiStatus.model}；发送时才会连接上游`
          : aiError ?? '当前使用模拟 AI',
      );
      return;
    case 'revoke-ai-consent': {
      const confirmed = window.confirm('撤回 AI 授权？下次使用真实 AI 前会再次询问。');
      if (!confirmed) return;
      await svc().updateSettings({ aiConsentAt: null });
      aiError = null;
      toast('已撤回 AI 授权');
      await render().catch(showFatal);
      return;
    }
    case 'choose-directory': {
      const dir = await pickDirectory();
      if (dir) await changeDataDir(dir);
      return;
    }
    case 'check-update': {
      const input = root.querySelector<HTMLInputElement>('input[name="updateUrl"]');
      let manifestUrl: string;
      try {
        manifestUrl = normalizeWebUrl(input?.value ?? '', '更新清单地址');
        await svc().updateSettings({ updateUrl: manifestUrl });
      } catch (error) {
        updateState = {
          checking: false,
          result: null,
          error: errorMessage(error, '保存更新地址失败'),
        };
        await render().catch(showFatal);
        return;
      }

      updateState = { checking: true, result: null, error: null };
      await render().catch(showFatal);
      try {
        const result = await checkForUpdate(manifestUrl, __APP_VERSION__);
        updateState = { checking: false, result, error: null };
      } catch (error) {
        updateState = {
          checking: false,
          result: null,
          error: errorMessage(error, '检查更新失败'),
        };
      }
      if (route === 'settings' && settingsPage === 'about') {
        await render().catch(showFatal);
      }
      return;
    }
    case 'open-update': {
      const url = element?.dataset.url;
      if (!url) return;
      try {
        await openUpdateLink(url);
      } catch (error) {
        toast(errorMessage(error, '无法打开下载地址'));
      }
      return;
    }
    default:
      return;
  }
}

root.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const routeButton = target.closest<HTMLElement>('[data-route]');
  const next = routeButton?.dataset.route ? escapeRoute(routeButton.dataset.route) : null;
  if (next) {
    void go(next);
    return;
  }

  const actionButton = target.closest<HTMLElement>('[data-action]');
  if (actionButton?.dataset.action) {
    void handleAction(
      actionButton.dataset.action,
      actionButton.dataset.id,
      actionButton,
    ).catch((error) => {
      toast(errorMessage(error, '操作失败'));
    });
  }
});

root.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches('[data-file-input]')) return;
  const file = input.files?.[0];
  input.value = '';
  if (file) void ingestDocumentFile(file);
});

root.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();

  if (form.dataset.form === 'capture') {
    const data = new FormData(form);
    const content = String(data.get('content') ?? '').trim();
    const sourceUrl = String(data.get('sourceUrl') ?? '').trim();
    const title = String(data.get('title') ?? '').trim();
    if (!content && !sourceUrl) {
      toast('先写点什么，或贴一个链接');
      return;
    }

    void (async () => {
      try {
        const entry = await svc().capture({
          title,
          content: content || sourceUrl,
          sourceUrl: sourceUrl || null,
        });
        const canFetch = contentFetchSupported();
        if (entry.sourceType === 'link' && entry.sourceUrl && !canFetch) {
          await svc().markFetchSkipped(entry.id);
        }
        form.reset();
        closeSheet();
        toast('已收进收件箱');
        await go('inbox');
        if (entry.sourceType === 'link' && entry.sourceUrl && canFetch) void runFetch(entry.id);
      } catch (error) {
        toast(errorMessage(error, '收下失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'edit-entry') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const mode = String(data.get('mode') ?? 'inbox');
    const title = String(data.get('title') ?? '').trim();
    if (!id) return;

    void (async () => {
      try {
        if (mode === 'archive') {
          await svc().updateArchiveDetails(id, {
            title,
            summary: String(data.get('summary') ?? ''),
            tags: parseTags(String(data.get('tags') ?? '')),
          });
        } else {
          await svc().updateInboxEntry(id, {
            title,
            content: String(data.get('content') ?? ''),
          });
        }
        closeSheet();
        toast('已保存');
        await render().catch(showFatal);
        await openDetail(id);
      } catch (error) {
        toast(errorMessage(error, '保存失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'archive') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const choice = String(data.get('nodeChoice') ?? 'unclassified');
    if (!id) return;

    void (async () => {
      try {
        const entry = await svc().getEntry(id);
        if (!entry) throw new Error('条目不存在');
        let nodeId: string | null = choice === 'unclassified' ? null : choice;
        if (nodeId === 'suggest') {
          if (!entry.aiNodeSuggestion) throw new Error('没有可用的 AI 建议');
          nodeId = (await treeSvc().ensurePath(entry.aiNodeSuggestion.path)).id;
        }
        await svc().archiveEntry(id, nodeId);
        closeSheet();
        toast(nodeId ? '已存档并放入知识树' : '已存档，之后可在树里归类');
        treeMode = 'tree';
        await go('tree');
        if (nodeId) await openNode(nodeId);
        companion?.celebrate();
      } catch (error) {
        toast(errorMessage(error, '存档失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'delete-node') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const moveEntriesTo = String(data.get('moveEntriesTo') ?? 'unclassified');
    if (!id) return;

    void (async () => {
      try {
        const nodes = await treeSvc().listNodes();
        const node = nodes.find((item) => item.id === id);
        if (!node) return;
        const parentId = node.parentId;
        await treeSvc().remove(id, {
          moveEntriesTo: moveEntriesTo === 'parent' ? parentId : null,
        });
        closeSheet();
        toast('节点已删除，条目已保留');
        await render().catch(showFatal);
        if (parentId) await openNode(parentId);
      } catch (error) {
        toast(errorMessage(error, '删除节点失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'node') {
    const data = new FormData(form);
    const id = String(data.get('id') ?? '');
    const mode = String(data.get('mode') ?? 'create');
    const name = String(data.get('name') ?? '').trim();
    const parentIdRaw = String(data.get('parentId') ?? '');
    const parentId = parentIdRaw || null;

    void (async () => {
      try {
        let nodeId = id;
        if (mode === 'create') {
          nodeId = (await treeSvc().create({ name, parentId })).id;
        } else if (mode === 'rename' && id) {
          await treeSvc().rename(id, name);
        } else if (mode === 'move' && id) {
          await treeSvc().move(id, parentId);
        } else {
          return;
        }
        const entryId = String(data.get('entryId') ?? '');
        if (entryId) {
          await svc().archiveEntry(entryId, nodeId || null);
          closeSheet();
          toast('已新建节点并归档');
          treeMode = 'tree';
          await go('tree');
          if (nodeId) await openNode(nodeId);
          companion?.celebrate();
          return;
        }
        closeSheet();
        toast('知识树已更新');
        await render().catch(showFatal);
        if (nodeId) await openNode(nodeId);
      } catch (error) {
        toast(errorMessage(error, '保存节点失败'));
      }
    })();
    return;
  }

  if (form.dataset.form === 'archive-search') {
    const data = new FormData(form);
    searchQuery = String(data.get('query') ?? '').trim();
    void refreshArchiveResults().catch(showFatal);
    return;
  }

  if (form.dataset.form === 'settings') {
    void saveSettingsChange(form);
    return;
  }

  if (form.dataset.form === 'ai-config') {
    void (async () => {
      try {
        aiConfig = await saveAiConfig(readAiConfigForm(form));
        aiStatus = {
          configured: aiConfig.configured,
          model: aiConfig.model,
          mode: aiConfig.mode,
        };
        aiError = null;
        toast('AI 配置已保存');
        await render().catch(showFatal);
      } catch (error) {
        toast(errorMessage(error, '保存失败'));
      }
    })();
    return;
  }
});

function readAiConfigForm(form: HTMLFormElement): {
  baseUrl: string;
  model: string;
  apiKey?: string;
} {
  const data = new FormData(form);
  const baseUrl = String(data.get('baseUrl') ?? '').trim();
  const model = String(data.get('model') ?? '').trim();
  const apiKey = String(data.get('apiKey') ?? '').trim();
  if (!baseUrl) throw new Error('请填写 Base URL');
  if (!model) throw new Error('请填写模型名');
  return { baseUrl, model, apiKey: apiKey || undefined };
}

let settingsSaveQueue: Promise<void> = Promise.resolve();

/**
 * 设置子页改动即时保存；补丁只含当前表单实际存在的字段，串行化避免
 * updateSettings 先读后写互相覆盖。
 */
function saveSettingsChange(form: HTMLFormElement): Promise<void> {
  const patch = buildSettingsPatch(form);
  if (Object.hasOwn(patch, 'updateUrl')) {
    // 地址变了，上次的检查结果就不再对应当前配置。
    updateState = { checking: false, result: null, error: null };
  }
  const hasNotificationChange = Object.hasOwn(patch, 'notificationsEnabled');
  const wantsNotifications = patch.notificationsEnabled === true;

  const task = settingsSaveQueue
    .then(async () => {
      // 只在通知开关由关闭→开启时请求权限；已开启状态下改数量/时间不请求。
      if (hasNotificationChange && wantsNotifications) {
        const current = await svc().getSettings();
        if (!current.notificationsEnabled) {
          if (notificationsSupported()) {
            patch.notificationsEnabled = await requestNotificationPermission();
            if (!patch.notificationsEnabled) toast('浏览器没有授予通知权限');
          } else {
            patch.notificationsEnabled = false;
            toast('当前环境不支持本地通知');
          }
        }
      }

      await svc().updateSettings(patch);
      // 权限被拒/不支持时，复选框要按保存后的真实状态复位。
      if (hasNotificationChange && wantsNotifications && patch.notificationsEnabled === false) {
        await render().catch(showFatal);
      }
      // 地址保存后清掉旧的检查结果，避免展示与当前地址不相符的升级提示。
      if (Object.hasOwn(patch, 'updateUrl')) {
        await render().catch(showFatal);
      }
      if (hasNotificationChange) void scheduleReminder().catch(() => {});
    })
    .catch((error) => {
      toast(errorMessage(error, '保存失败'));
    });
  settingsSaveQueue = task;
  return task;
}

root.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.matches('.archive-search__input')) return;
  searchQuery = input.value;
  window.clearTimeout(archiveSearchTimer);
  archiveSearchTimer = window.setTimeout(() => {
    void refreshArchiveResults().catch(showFatal);
  }, 180);
});

root.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLSelectElement)) return;

  if (target instanceof HTMLInputElement && target.matches('[data-pet-enabled]')) {
    companion?.setEnabled(target.checked);
    toast(target.checked ? '灵狐回来了' : '已收起灵狐');
    return;
  }

  if (target instanceof HTMLInputElement && target.matches('[data-import]')) {
    const file = target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      toast('文件超过 50MB，已取消导入');
      target.value = '';
      return;
    }
    void file
      .text()
      .then((text) => svc().importLegacyJson(text))
      .then(async (result) => {
        const nodeNote = result.nodesImported ? `，节点 ${result.nodesImported} 个` : '';
        toast(`导入 ${result.imported} 条${nodeNote}，跳过 ${result.skipped} 条`);
        await render().catch(showFatal);
      })
      .catch((error) => toast(errorMessage(error, '导入失败')))
      .finally(() => {
        target.value = '';
      });
    return;
  }

  const settingsForm = target.closest('form[data-form="settings"]');
  if (!(settingsForm instanceof HTMLFormElement)) return;
  void saveSettingsChange(settingsForm);
});

document.addEventListener('keydown', (event) => {
  if (route !== 'review') return;
  if (sheetDialog()?.open) return;
  const target = event.target;
  if (target instanceof Element && target.closest('.pet-mount')) return;
  if (
    target instanceof HTMLElement
    && (target.matches('input, textarea, select') || target.isContentEditable)
  ) {
    return;
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    activeCard -= 1;
    normalizeActive();
    syncOrbit();
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    activeCard += 1;
    normalizeActive();
    syncOrbit();
  }
});

async function scheduleReminder(): Promise<void> {
  window.clearTimeout(reminderTimer);
  const settings: Settings = await svc().getSettings();
  if (!settings.notificationsEnabled || !notificationsSupported()) return;
  if (!isDesktopShell() && Notification.permission !== 'granted') return;

  const now = new Date();
  const next = nextReminderAt(now, settings.notificationTime);
  reminderTimer = window.setTimeout(() => {
    void (async () => {
      try {
        // 提醒前触发生成当日牌阵。
        await svc().today();
        const stats: Stats = await svc().stats();
        const todayKey = localDateKey();
        if (
          stats.dueToday > 0
          && window.localStorage.getItem('knowtree:last-notified') !== todayKey
        ) {
          await showReminder(stats.dueToday);
          window.localStorage.setItem('knowtree:last-notified', todayKey);
        }
      } finally {
        void scheduleReminder().catch(() => {});
      }
    })().catch(() => {});
  }, Math.max(0, next.getTime() - now.getTime()));
}

async function bootstrap(): Promise<void> {
  let repository;
  if (isDesktopShell()) {
    desktopStorage = await openDesktopStorage();
    repository = desktopStorage.repository;
  } else {
    repository = new IndexedDbRepository();
  }
  service = new KnowTreeService(repository);
  tree = new TreeService(repository);
  await svc().recoverInterruptedJobs();
  installFileDrop();

  const dialog = sheetDialog();
  dialog?.addEventListener('click', (event) => {
    if (event.target === dialog) closeSheet();
  });
  dialog?.addEventListener('close', () => {
    // close() 会异步派发 close 事件；若保存后立刻重开详情，事件到达时 dialog 已再次打开，
    // 此时不能清空刚渲染的详情面板。
    if (dialog.open) return;
    const wasCapture = sheetMode === 'capture';
    sheetRequest += 1;
    sheetMode = null;
    detailId = null;
    organize = null;
    const panel = sheetPanel();
    if (panel) panel.innerHTML = '';
    if (wasCapture) refreshCompanion();
  });

  companion = mountCompanion({
    onNavigate(target) {
      if (target === 'capture') {
        openCapture();
        return;
      }
      void go('review');
    },
    onNotice: toast,
    onEnabledChange(enabled) {
      const toggle = root.querySelector<HTMLInputElement>('[data-pet-enabled]');
      if (toggle) toggle.checked = enabled;
    },
  });

  await render();
  void refreshAiStatus();
  void scheduleReminder().catch(() => {});
}

shell();
const loading = root.querySelector<HTMLElement>('#view');
if (loading) {
  loading.innerHTML = emptyState('正在打开本地收件箱', '只读取这台设备上的文件。');
}
void bootstrap().catch(showFatal);
