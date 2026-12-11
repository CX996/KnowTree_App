import { describe, expect, it } from 'vitest';
import { makeEntry } from '../test/factories';
import { fetchLabel, sourceLabel } from './entry-text';

describe('sourceLabel', () => {
  it('shows the imported file format instead of a generic document label', () => {
    expect(
      sourceLabel(makeEntry({ sourceType: 'file', captureType: 'pdf', fileName: '报告.pdf' })),
    ).toBe('PDF');
    expect(
      sourceLabel(makeEntry({ sourceType: 'file', captureType: 'docx', fileName: '方案.docx' })),
    ).toBe('DOCX');
    expect(
      sourceLabel(makeEntry({ sourceType: 'file', captureType: 'docx', fileName: '笔记.md' })),
    ).toBe('Markdown');
    expect(
      sourceLabel(makeEntry({ sourceType: 'file', captureType: 'docx', fileName: '说明.txt' })),
    ).toBe('TXT');
    expect(
      sourceLabel(makeEntry({ sourceType: 'file', captureType: 'docx', fileName: '页面.html' })),
    ).toBe('HTML');
  });

  it('falls back to the existing labels for unknown files, links and notes', () => {
    expect(
      sourceLabel(makeEntry({ sourceType: 'file', captureType: 'docx', fileName: '未知.bin' })),
    ).toBe('文档');
    expect(sourceLabel(makeEntry({ sourceType: 'link', captureType: 'link' }))).toBe('链接');
    expect(sourceLabel(makeEntry({ sourceType: 'text', captureType: 'text' }))).toBe('笔记');
  });
});

describe('fetchLabel', () => {
  it('explains that the packaged desktop has no fetch proxy', () => {
    const entry = makeEntry({ sourceType: 'link', captureType: 'link', fetchStatus: 'none' });
    expect(fetchLabel(entry, false)).toBe('桌面版暂不支持抓取正文');
    expect(fetchLabel(entry)).toBe('还没抓取正文');
    expect(fetchLabel(makeEntry({
      sourceType: 'link',
      captureType: 'link',
      fetchStatus: 'pending',
    }), false)).toBe('桌面版暂不支持抓取正文');
  });
});
