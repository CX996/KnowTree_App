import type { ReviewView } from '../core/types';
import { emptyState, escapeHtml, formatDateTime, formatLongDate } from '../ui/format';
import { excerpt, sourceLabel, sourceSigil } from '../ui/entry-text';

export interface ReviewViewInput {
  date: string;
  reviews: ReviewView[];
  total: number;
  done: number;
  activeCard: number;
  archivedCount: number;
}

export function cardSlot(index: number, active: number, total: number): string {
  let delta = index - active;
  if (total > 1) {
    if (delta > total / 2) delta -= total;
    if (delta < -total / 2) delta += total;
  }
  if (delta === 0) return 'slot-0';
  if (delta === -1) return 'slot--1';
  if (delta === 1) return 'slot-1';
  return 'slot-far';
}

function oracleCard(view: ReviewView, index: number, total: number, activeCard: number): string {
  const { review, entry } = view;
  const active = index === activeCard;
  const status = review.status;
  const actions =
    status === 'pending'
      ? `<div class="oracle-actions" ${active ? '' : 'hidden'}>
           <button class="oracle-read" data-action="open-detail" data-id="${escapeHtml(entry.id)}" type="button">翻开细读</button>
           <div class="oracle-decisions">
             <button class="oracle-done" data-action="done" data-id="${escapeHtml(review.id)}" type="button">记住了</button>
             <button class="oracle-skip" data-action="skip" data-id="${escapeHtml(review.id)}" type="button">跳过</button>
           </div>
         </div>`
      : `<p class="oracle-result ${status === 'done' ? 'is-done' : 'is-skip'}">${
          status === 'done' ? '✦ 已记住' : '已跳过，改日再会'
        }</p>`;
  const stamp =
    status === 'done'
      ? '<span class="oracle-stamp is-done" aria-hidden="true">已记住</span>'
      : status === 'skipped'
        ? '<span class="oracle-stamp is-skip" aria-hidden="true">已跳过</span>'
        : '';

  return `<article class="oracle-card ${cardSlot(index, activeCard, total)} ${status}${active ? ' is-active' : ''}" data-card-index="${index}" data-entry-id="${escapeHtml(entry.id)}" role="listitem">
    <div class="oracle-card__frame">
      <span class="oracle-corner tl" aria-hidden="true"></span>
      <span class="oracle-corner tr" aria-hidden="true"></span>
      <span class="oracle-corner bl" aria-hidden="true"></span>
      <span class="oracle-corner br" aria-hidden="true"></span>
      <div class="oracle-card__aurora" aria-hidden="true"></div>
      <header class="oracle-card__top">
        <span class="oracle-rank">✦ ${String(index + 1).padStart(2, '0')}</span>
        <span class="oracle-type">${sourceLabel(entry)}</span>
      </header>
      <button class="oracle-card__cover" data-action="select-card" data-index="${index}" type="button" aria-label="查看卡牌：${escapeHtml(entry.title)}">
        <span class="oracle-sigil" aria-hidden="true"><span>${sourceSigil(entry)}</span></span>
        <span class="oracle-kicker">${formatLongDate(review.reviewDate)} · 今日回顾</span>
        <span class="oracle-title">${escapeHtml(entry.title)}</span>
        <span class="oracle-excerpt">${escapeHtml(excerpt(entry, 96))}</span>
        <span class="oracle-stars" aria-hidden="true">✦ ✦ ✦</span>
      </button>
      <footer class="oracle-card__meta">
        <span>${formatDateTime(entry.savedAt)} 收录</span>
        <span>${status === 'done' ? '已回顾' : status === 'skipped' ? '已跳过' : '待翻开'}</span>
      </footer>
      ${stamp}
      ${actions}
    </div>
  </article>`;
}

export function reviewView(input: ReviewViewInput): string {
  // 防御性夹取：外部状态可能落后或脏，避免出现「4 / 3」、负进度等坏文案。
  const total = Math.max(input.total, 0);
  const done = Math.min(Math.max(input.done, 0), total);
  const activeCard = total === 0 ? 0 : Math.min(Math.max(input.activeCard, 0), total - 1);
  const progress = total === 0 ? 0 : Math.round((done / total) * 100);
  const header = `<header class="page-head today-head">
    <div class="today-head__copy">
      <p class="eyebrow">今日回顾 · 灵狐牌阵</p>
      <h1>${formatLongDate(input.date)}</h1>
      <p class="sub">${
        total === 0
          ? '今天没有安排'
          : done === total
            ? '今天的牌阵已经全部翻开'
            : `${done} / ${total} 已完成 · ${total - done} 张牌仍扣在桌上`
      }</p>
    </div>
    <div class="today-head__marks" aria-hidden="true">
      <span class="today-mark">${String(done).padStart(2, '0')}</span>
      <span class="today-mark__line"></span>
      <span class="today-mark">${String(total).padStart(2, '0')}</span>
    </div>
    ${total > 0 ? `<div class="progress" aria-hidden="true"><span style="width:${progress}%"></span></div>` : ''}
  </header>`;

  if (total === 0) {
    return `<section class="view view--review">${header}${emptyState(
      '今天没有回顾',
      input.archivedCount > 0
        ? '去收件箱把几条内容存档，它们就会进入回顾池。'
        : '先收几条内容，存档后才会进入回顾。',
      { label: '去收件箱', action: 'go-inbox' },
    )}</section>`;
  }

  const cards = input.reviews.map((view, index) =>
    oracleCard(view, index, total, activeCard),
  );
  const dots = input.reviews
    .map(
      (_, index) =>
        `<button class="orbit-dot${index === activeCard ? ' is-active' : ''}" data-action="orbit-dot" data-index="${index}" type="button" aria-label="第 ${index + 1} 张" aria-pressed="${index === activeCard}"></button>`,
    )
    .join('');

  return `<section class="view view--review">
    ${header}
    <div class="orbit-stage">
      <div class="orbit-deck" id="orbitDeck" role="list">${cards.join('')}</div>
    </div>
    <div class="orbit-controls">
      <button class="orbit-arrow" data-action="orbit-prev" type="button" aria-label="上一张">‹</button>
      <div class="orbit-dots">${dots}</div>
      <span class="orbit-counter" id="orbitCounter">${activeCard + 1} / ${total}</span>
      <button class="orbit-arrow" data-action="orbit-next" type="button" aria-label="下一张">›</button>
    </div>
    <p class="review-hint">用 ← → 翻牌 · 点卡面翻开细读 · 决定权在你</p>
  </section>`;
}
