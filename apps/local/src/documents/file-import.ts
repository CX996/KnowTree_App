import {
  DocumentImportError,
  MAX_DOCUMENT_FILE_BYTES,
  parseDocument,
  type ParsedDocument,
} from './parse';

/** 文件选择器与拖入提示共用同一份格式清单。 */
export const DOCUMENT_FILE_ACCEPT = '.md,.markdown,.txt,.html,.htm,.docx,.pdf';
export const DOCUMENT_FILE_HINT = 'Markdown、TXT、HTML、DOCX、文本型 PDF，最大 10 MB';

/** 读取拖入或选择的文件，在本机解析成 Markdown；不经过网络。 */
export async function readDocumentFile(file: File): Promise<ParsedDocument> {
  if (file.size > MAX_DOCUMENT_FILE_BYTES) {
    throw new DocumentImportError('FILE_TOO_LARGE', '文件超过 10 MB 限制');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return parseDocument({ fileName: file.name, mime: file.type, bytes });
}
