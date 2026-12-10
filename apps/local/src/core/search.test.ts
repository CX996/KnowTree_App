import { describe, expect, it } from 'vitest';
import { makeEntry } from '../test/factories';
import { filterEntries, ftsEligible, likePattern, toFtsQuery } from './search';

const entries = [
  makeEntry({
    id: 'a',
    title: '个人知识收件箱',
    content: '解决收不过来、筛不出来、以后找不到的问题',
    status: 'archived',
    aiSummary: '手机优先的捕获流程',
    aiTags: ['产品', '移动端'],
    sourceApp: '微信',
    sourceUrl: 'https://example.com/knowledge',
  }),
  makeEntry({
    id: 'b',
    title: '另一条',
    content: '完全无关的内容',
    status: 'inbox',
  }),
  makeEntry({
    id: 'c',
    title: '已丢弃',
    content: '个人知识',
    status: 'discarded',
  }),
];

describe('filterEntries', () => {
  it('按状态过滤', () => {
    expect(filterEntries(entries, { statuses: ['archived'] }).map((entry) => entry.id)).toEqual([
      'a',
    ]);
  });

  it('搜索标题、正文、AI 摘要、标签、来源 App 和 URL', () => {
    expect(filterEntries(entries, { text: '知识' }).map((entry) => entry.id)).toEqual(['a', 'c']);
    expect(filterEntries(entries, { text: '筛不出来' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: '移动端' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: '微信' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: 'example.com' }).map((entry) => entry.id)).toEqual(['a']);
  });

  it('搜索不区分大小写，空查询返回全部', () => {
    expect(filterEntries(entries, { text: 'EXAMPLE.COM' }).map((entry) => entry.id)).toEqual(['a']);
    expect(filterEntries(entries, { text: '   ' })).toHaveLength(3);
  });

  it('同时应用状态和 limit', () => {
    expect(filterEntries(entries, { statuses: ['inbox', 'archived'], limit: 1 })).toHaveLength(1);
  });
});

describe('likePattern', () => {
  it('转义 LIKE 通配符并首尾加 %', () => {
    expect(likePattern(' 100%_done! ')).toBe('%100!%!_done!!%');
  });
});

describe('toFtsQuery', () => {
  it('生成 FTS5 短语查询，空白分隔、引号转义，空输入返回 null', () => {
    expect(toFtsQuery('知识  收件箱')).toBe('"知识" AND "收件箱"');
    expect(toFtsQuery('a"b')).toBe('"a""b"');
    expect(toFtsQuery('   ')).toBeNull();
  });
});

describe('ftsEligible', () => {
  it('按码点计数，少于 3 个字符不启用 FTS', () => {
    expect(ftsEligible('知识')).toBe(false);
    expect(ftsEligible('知识库')).toBe(true);
    expect(ftsEligible('😀😀')).toBe(false);
    expect(ftsEligible('😀😀😀')).toBe(true);
    expect(ftsEligible('知识 工具')).toBe(false);
    expect(ftsEligible('知识库 工具库')).toBe(true);
  });
});
