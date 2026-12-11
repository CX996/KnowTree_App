import { DOCUMENT_FILE_ACCEPT, DOCUMENT_FILE_HINT } from '../documents/file-import';

export function captureFormHtml(): string {
  return `<form class="capture-form" data-form="capture">
    <label class="field">
      <span>内容</span>
      <textarea name="content" rows="6" autofocus placeholder="粘贴一段文字或链接…"></textarea>
    </label>
    <div class="capture-dropzone" data-file-dropzone>
      <p class="dropzone-title">拖入文档，或</p>
      <button class="btn btn-ghost" data-action="pick-file" type="button">选择文件</button>
      <input type="file" accept="${DOCUMENT_FILE_ACCEPT}" data-file-input hidden>
      <p class="form-hint">${DOCUMENT_FILE_HINT}</p>
    </div>
    <label class="field">
      <span>标题（可选）</span>
      <input name="title" type="text" maxlength="200" placeholder="留空就取第一行或域名">
    </label>
    <label class="field">
      <span>来源链接（可选）</span>
      <input name="sourceUrl" type="url" inputmode="url" placeholder="https://…">
    </label>
    <p class="form-hint">链接会自动尝试抓取正文；抓不到也会保留地址。AI 整理只在你点击时发生。</p>
    <div class="form-actions">
      <button class="btn btn-ghost" data-action="close-capture" type="button">取消</button>
      <button class="btn btn-primary" type="submit">收进收件箱</button>
    </div>
  </form>`;
}
