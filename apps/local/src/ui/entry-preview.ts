import type { Entry } from '../core/types';
import { renderHtmlPreviewFrame } from '../documents/preview';

export function entryPreviewFrame(entry: Entry): string {
  if (!entry.previewHtml) return '';
  return renderHtmlPreviewFrame(entry.previewHtml, {
    title: `${entry.title} · 离线快照`,
    note: '离线净化快照：脚本、表单和外链资源已移除。',
  });
}
