import {
  PET_FRAME_BY_STATE,
  canShowHint,
  clampPetPosition,
  parsePetPreferences,
  resolvePetState,
  serializePetPreferences,
  snapPetToSide,
  type PetFrame,
  type PetPosition,
  type PetPreferences,
  type PetState,
} from './core';
import sitFrame from './assets/kt-fox-01_sit@2x.webp';
import standFrame from './assets/kt-fox-01_stand@2x.webp';
import turnFrame from './assets/kt-fox-01_turn@2x.webp';
import walkFrame from './assets/kt-fox-01_walk@2x.webp';

const PREFERENCE_KEY = 'knowtree:pet:v1';
const HINT_KEY = 'knowtree:pet:last-hint';
const HINT_COOLDOWN_MS = 90_000;
const HINT_DELAY_MS = 4_000;
const CELEBRATE_MS = 1_200;

const FRAME_SOURCE: Record<'stand' | 'sit' | 'walk' | 'turn', string> = {
  stand: standFrame,
  sit: sitFrame,
  walk: walkFrame,
  turn: turnFrame,
};

export interface CompanionContext {
  dueCount: number;
  route: string;
}

export interface CompanionOptions {
  onNavigate: (route: 'review' | 'capture') => void;
  onNotice?: (message: string) => void;
  onEnabledChange?: (enabled: boolean) => void;
}

export interface Companion {
  refresh(context: CompanionContext): void;
  celebrate(): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  resetPosition(): void;
  destroy(): void;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  left: number;
  top: number;
  moved: boolean;
}

function readPreferences(): PetPreferences {
  try {
    return parsePetPreferences(window.localStorage.getItem(PREFERENCE_KEY));
  } catch {
    return parsePetPreferences(null);
  }
}

function readLastHintAt(): number {
  try {
    const value = Number(window.localStorage.getItem(HINT_KEY));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

function markHintShown(at: number): void {
  try {
    window.localStorage.setItem(HINT_KEY, String(at));
  } catch {
    // 隐私模式或存储被禁用时，提示仍然只在当前页面生效。
  }
}

function isTypingElement(element: Element | null): boolean {
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    return ![
      'button',
      'checkbox',
      'color',
      'file',
      'radio',
      'range',
      'reset',
      'submit',
    ].includes(element.type);
  }
  return element instanceof HTMLElement && element.isContentEditable;
}

function frameSource(state: PetState): string | null {
  if (state === 'hidden') return null;
  const frame: PetFrame = PET_FRAME_BY_STATE[state];
  return FRAME_SOURCE[frame as keyof typeof FRAME_SOURCE] ?? standFrame;
}

export function mountCompanion(options: CompanionOptions): Companion {
  const initial = readPreferences();
  let enabled = initial.enabled;
  let position = initial.position;
  let typing = false;
  let celebrating = false;
  let dueCount = 0;
  let route = 'review';
  let focusMode = false;
  let drag: DragState | null = null;
  let suppressClick = false;
  let hintTimer: number | undefined;
  let celebrateTimer: number | undefined;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const mount = document.createElement('div');
  mount.className = 'pet-mount';
  mount.dataset.state = 'hidden';
  mount.dataset.motion = reducedMotion.matches ? 'reduce' : 'full';
  mount.innerHTML = `
    <button class="pet-hit" type="button" aria-label="打开灵狐快捷入口" aria-haspopup="menu" aria-expanded="false" aria-controls="pet-menu">
      <img class="pet-frame" alt="" width="768" height="613" draggable="false">
    </button>
    <div class="pet-bubble" role="status" aria-live="polite" hidden>
      <p class="pet-bubble__text"></p>
      <div class="pet-bubble__actions">
        <button class="pet-bubble__go" data-pet-go type="button">去看看</button>
        <button class="pet-bubble__dismiss" data-pet-dismiss type="button">知道了</button>
      </div>
    </div>
    <div class="pet-menu" id="pet-menu" role="menu" aria-label="灵狐快捷入口" hidden>
      <button role="menuitem" data-pet-route="capture" type="button">收一条</button>
      <button role="menuitem" data-pet-route="review" type="button">去看回顾</button>
      <div class="pet-menu__separator" role="separator"></div>
      <button role="menuitem" data-pet-reset type="button">回到默认位置</button>
      <button role="menuitem" data-pet-hide type="button">收起灵狐</button>
    </div>
  `;
  document.body.append(mount);

  function required<T extends Element>(selector: string): T {
    const element = mount.querySelector<T>(selector);
    if (!element) throw new Error(`宠物组件缺少 ${selector}`);
    return element;
  }

  const button = required<HTMLButtonElement>('.pet-hit');
  const image = required<HTMLImageElement>('.pet-frame');
  const menu = required<HTMLElement>('.pet-menu');
  const bubble = required<HTMLElement>('.pet-bubble');
  const bubbleText = required<HTMLElement>('.pet-bubble__text');
  const bubbleGo = required<HTMLButtonElement>('[data-pet-go]');
  const bubbleDismiss = required<HTMLButtonElement>('[data-pet-dismiss]');

  // 提前解码四个姿态，切换时不会先闪一下空白。
  const preloads = Object.values(FRAME_SOURCE).map((source) => {
    const preload = new Image();
    preload.decoding = 'async';
    preload.src = source;
    return preload;
  });
  void preloads;

  function savePreferences(): void {
    try {
      window.localStorage.setItem(
        PREFERENCE_KEY,
        serializePetPreferences({ enabled, position }),
      );
    } catch {
      // 当前页面仍然可以使用宠物。
    }
  }

  function viewport(): { width: number; height: number; bottomInset: number } {
    return {
      width: Math.max(1, document.documentElement.clientWidth || window.innerWidth),
      height: Math.max(1, window.innerHeight),
      bottomInset: window.innerWidth < 760 ? 92 : 110,
    };
  }

  function applyPosition(point: PetPosition, persist: boolean): PetPosition {
    const rect = mount.getBoundingClientRect();
    const size = viewport();
    const clamped = clampPetPosition({
      left: point.left,
      top: point.top,
      width: rect.width || 108,
      height: rect.height || 128,
      viewportWidth: size.width,
      viewportHeight: size.height,
      margin: 12,
      bottomInset: size.bottomInset,
    });

    mount.style.left = `${clamped.left}px`;
    mount.style.top = `${clamped.top}px`;
    mount.style.right = 'auto';
    mount.style.bottom = 'auto';
    mount.dataset.horizontal = clamped.left < size.width / 2 ? 'left' : 'right';
    mount.dataset.vertical = clamped.top < size.height / 2 ? 'top' : 'bottom';

    if (persist) {
      position = clamped;
      savePreferences();
    }
    return clamped;
  }

  function restorePosition(): void {
    if (position) applyPosition(position, false);
  }

  function updateFrame(): void {
    const state = resolvePetState({
      enabled,
      typing,
      celebrating,
      carrying: !bubble.hidden,
    });
    mount.hidden = state === 'hidden';
    mount.dataset.state = state;
    mount.dataset.motion = reducedMotion.matches ? 'reduce' : 'full';

    const source = frameSource(state);
    if (source && image.getAttribute('src') !== source) {
      image.src = source;
    }
    button.setAttribute(
      'aria-label',
      state === 'carry' ? '灵狐叼着知识叶，打开快捷入口' : '打开灵狐快捷入口',
    );
  }

  function hideBubble(markSeen: boolean): void {
    if (bubble.hidden) return;
    bubble.hidden = true;
    if (markSeen) markHintShown(Date.now());
    updateFrame();
  }

  function openMenu(): void {
    if (!enabled) return;
    hideBubble(true);
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    updateFrame();
    menu.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  function closeMenu(returnFocus: boolean): void {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    updateFrame();
    if (returnFocus) button.focus({ preventScroll: true });
  }

  function toggleMenu(): void {
    if (menu.hidden) {
      openMenu();
      celebrate();
    } else {
      closeMenu(false);
    }
  }

  function showHint(): void {
    if (!enabled || typing || dueCount <= 0 || menu.hidden === false || !bubble.hidden) {
      return;
    }
    bubbleText.textContent = `今天还有 ${dueCount} 条回顾，要我带你去吗？`;
    bubble.hidden = false;
    markHintShown(Date.now());
    updateFrame();
  }

  function scheduleHint(): void {
    window.clearTimeout(hintTimer);
    if (!enabled || typing || focusMode || route === 'review' || dueCount <= 0) return;
    if (
      !canShowHint({
        now: Date.now(),
        lastShownAt: readLastHintAt(),
        typing,
        cooldownMs: HINT_COOLDOWN_MS,
      })
    ) {
      return;
    }
    hintTimer = window.setTimeout(showHint, HINT_DELAY_MS);
  }

  function setTyping(next: boolean): void {
    if (typing === next) return;
    typing = next;
    if (typing) {
      window.clearTimeout(hintTimer);
      hideBubble(true);
    }
    updateFrame();
    if (!typing) scheduleHint();
  }

  function finishDrag(pointerId: number): void {
    if (!drag || drag.pointerId !== pointerId) return;
    const moved = drag.moved;
    drag = null;
    mount.classList.remove('is-dragging');
    if (!moved) return;

    const rect = mount.getBoundingClientRect();
    const size = viewport();
    const snappedLeft = snapPetToSide({
      left: rect.left,
      width: rect.width || 108,
      viewportWidth: size.width,
    });
    applyPosition({ left: snappedLeft, top: rect.top }, true);
    suppressClick = true;
    window.setTimeout(() => {
      suppressClick = false;
    }, 350);
  }

  function resetPosition(): void {
    position = null;
    savePreferences();
    for (const property of ['left', 'top', 'right', 'bottom']) {
      mount.style.removeProperty(property);
    }
    delete mount.dataset.horizontal;
    delete mount.dataset.vertical;
    closeMenu(false);
  }

  function setEnabled(next: boolean): void {
    if (enabled === next) return;
    enabled = next;
    savePreferences();
    if (!enabled) {
      window.clearTimeout(hintTimer);
      bubble.hidden = true;
      closeMenu(false);
    }
    updateFrame();
    if (enabled) {
      restorePosition();
      scheduleHint();
    }
    options.onEnabledChange?.(enabled);
  }

  function celebrate(): void {
    if (!enabled) return;
    celebrating = true;
    updateFrame();
    mount.classList.remove('pet-hop');
    void mount.offsetWidth;
    mount.classList.add('pet-hop');
    window.clearTimeout(celebrateTimer);
    celebrateTimer = window.setTimeout(() => {
      celebrating = false;
      mount.classList.remove('pet-hop');
      updateFrame();
      scheduleHint();
    }, CELEBRATE_MS);
  }

  function refresh(context: CompanionContext): void {
    route = context.route;
    dueCount = Math.max(0, context.dueCount);
    focusMode = route === 'capture';
    mount.dataset.mode = focusMode ? 'focus' : 'ambient';
    if (focusMode) {
      closeMenu(false);
      hideBubble(false);
    }
    if (route === 'review') hideBubble(true);
    updateFrame();
    scheduleHint();
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !enabled || focusMode) return;
    const rect = mount.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top,
      moved: false,
    };
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      // 某些 WebView 不支持指针捕获，文档级监听仍然可以完成拖动。
    }
    mount.classList.add('is-dragging');
  }

  function onPointerMove(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 8) return;
    if (!drag.moved) {
      drag.moved = true;
      closeMenu(false);
    }
    applyPosition({ left: drag.left + deltaX, top: drag.top + deltaY }, false);
    event.preventDefault();
  }

  function onPointerUp(event: PointerEvent): void {
    finishDrag(event.pointerId);
  }

  function onPointerCancel(event: PointerEvent): void {
    finishDrag(event.pointerId);
  }

  function onFocusIn(event: FocusEvent): void {
    if (isTypingElement(event.target as Element | null)) setTyping(true);
  }

  function onFocusOut(event: FocusEvent): void {
    if (!isTypingElement(event.target as Element | null)) return;
    window.setTimeout(() => {
      setTyping(isTypingElement(document.activeElement));
    }, 0);
  }

  function onDocumentPointerDown(event: PointerEvent): void {
    if (menu.hidden) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (!menu.contains(target) && !button.contains(target)) closeMenu(false);
  }

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !menu.hidden) {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (menu.hidden || !menu.contains(document.activeElement)) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button'));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    items[(index + delta + items.length) % items.length]?.focus();
  }

  function onButtonKeyDown(event: KeyboardEvent): void {
    if (focusMode) return;
    const step = event.shiftKey ? 48 : 16;
    const movement: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = movement[event.key];
    if (!delta) return;
    event.preventDefault();
    const rect = mount.getBoundingClientRect();
    applyPosition({ left: rect.left + delta[0], top: rect.top + delta[1] }, true);
  }

  function onImageError(): void {
    mount.dataset.asset = 'placeholder';
  }

  function onImageLoad(): void {
    delete mount.dataset.asset;
  }

  function onMenuClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest<HTMLButtonElement>('button');
    if (!item) return;

    const petRoute = item.dataset.petRoute;
    if (petRoute === 'capture' || petRoute === 'review') {
      closeMenu(false);
      options.onNavigate(petRoute);
    } else if (item.hasAttribute('data-pet-reset')) {
      resetPosition();
      options.onNotice?.('灵狐已回到默认位置');
    } else if (item.hasAttribute('data-pet-hide')) {
      setEnabled(false);
      options.onNotice?.('已收起灵狐，可在设置里重新打开');
    }
  }

  button.addEventListener('pointerdown', onPointerDown);
  button.addEventListener('keydown', onButtonKeyDown);
  button.addEventListener('click', (event) => {
    if (suppressClick && event.detail > 0) {
      event.preventDefault();
      return;
    }
    toggleMenu();
  });
  image.addEventListener('error', onImageError);
  image.addEventListener('load', onImageLoad);
  menu.addEventListener('click', onMenuClick);
  bubbleGo.addEventListener('click', () => {
    hideBubble(true);
    options.onNavigate('review');
  });
  bubbleDismiss.addEventListener('click', () => hideBubble(true));
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', onPointerCancel);
  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeyDown);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  window.addEventListener('resize', restorePosition);

  const onMotionPreferenceChange = () => {
    mount.dataset.motion = reducedMotion.matches ? 'reduce' : 'full';
  };
  reducedMotion.addEventListener?.('change', onMotionPreferenceChange);

  updateFrame();
  restorePosition();

  return {
    refresh,
    celebrate,
    setEnabled,
    isEnabled: () => enabled,
    resetPosition,
    destroy() {
      window.clearTimeout(hintTimer);
      window.clearTimeout(celebrateTimer);
      reducedMotion.removeEventListener?.('change', onMotionPreferenceChange);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      document.removeEventListener('keydown', onDocumentKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('resize', restorePosition);
      mount.remove();
    },
  };
}
