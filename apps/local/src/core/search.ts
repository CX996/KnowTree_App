import type { EntryFilter } from './repository';
import type { Entry } from './types';

export function entrySearchText(entry: Entry): string {
  return [
    entry.title,
    entry.content,
    entry.aiSummary ?? '',
    entry.aiTags.join(' '),
    entry.sourceApp ?? '',
    entry.sourceUrl ?? '',
    entry.canonicalUrl ?? '',
  ]
    .join('\n')
    .toLowerCase();
}

export function filterEntries(entries: Entry[], filter: EntryFilter = {}): Entry[] {
  let result = entries;
  if (filter.statuses?.length) {
    const allowed = new Set(filter.statuses);
    result = result.filter((entry) => allowed.has(entry.status));
  }
  const query = filter.text?.trim().toLowerCase();
  if (query) result = result.filter((entry) => entrySearchText(entry).includes(query));
  if (filter.limit && filter.limit > 0) result = result.slice(0, filter.limit);
  return result;
}

/**
 * 转义 LIKE 通配符（! % _）；调用方必须使用 `LIKE ? ESCAPE '!'` 执行查询。
 */
export function likePattern(text: string): string {
  return `%${text.trim().replace(/[!%_]/g, '!$&')}%`;
}

/**
 * 生成 FTS5 短语查询，各 token 以 AND 连接。
 * 要求 FTS 表使用 tokenize='trigram'，否则连续中文（CJK）文本无法命中。
 */
export function toFtsQuery(text: string): string | null {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(' AND ');
}

export function ftsEligible(text: string): boolean {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => Array.from(token).length >= 3);
}
