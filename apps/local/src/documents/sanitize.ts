export const HTML_PREVIEW_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:";
export const HTML_PREVIEW_STYLE =
  'a { pointer-events: none; cursor: default; } img { max-width: 100%; height: auto; }';

export const HTML_REMOVED_TAGS = new Set([
  'script',
  'noscript',
  'template',
  'iframe',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'option',
  'svg',
  'math',
  'video',
  'audio',
  'canvas',
  'source',
  'track',
]);

export type HtmlDocumentParser = (html: string) => Document;

export function defaultHtmlParser(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/**
 * 保留原网页结构供沙箱 iframe 预览：
 * 脚本、事件、表单、外链资源全部去掉，并用 CSP 禁止任何网络请求。
 */
export function sanitizeHtmlPreview(
  source: string,
  parse: HtmlDocumentParser = defaultHtmlParser,
): string {
  if (!source.trim()) return '';

  let parsed: Document;
  try {
    parsed = parse(source);
  } catch {
    return '';
  }
  if (!parsed.documentElement) return '';

  for (const element of Array.from(parsed.querySelectorAll('*'))) {
    const tag = element.tagName.toLowerCase();
    if (HTML_REMOVED_TAGS.has(tag)) {
      element.remove();
      continue;
    }

    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();

      if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset') {
        element.removeAttribute(attribute.name);
        continue;
      }

      if (name === 'href' || name === 'xlink:href') {
        if (tag === 'a' && name === 'href' && value.startsWith('#')) continue;
        element.removeAttribute(attribute.name);
        continue;
      }

      if (name === 'src' || name === 'poster' || name === 'background') {
        if (!value.toLowerCase().startsWith('data:')) {
          element.removeAttribute(attribute.name);
        }
        continue;
      }

      if (name === 'target' || name === 'action' || name === 'formaction') {
        element.removeAttribute(attribute.name);
      }
    }

    if (tag === 'img' && !element.hasAttribute('src')) element.remove();
  }

  const head = parsed.head ?? parsed.documentElement.insertBefore(
    parsed.createElement('head'),
    parsed.documentElement.firstChild,
  );

  const charset = parsed.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const csp = parsed.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', HTML_PREVIEW_CSP);
  const style = parsed.createElement('style');
  style.textContent = HTML_PREVIEW_STYLE;

  head.prepend(style);
  head.prepend(csp);
  head.prepend(charset);

  return `<!doctype html>\n${parsed.documentElement.outerHTML}`;
}
