import type { FetchedContent } from '../core/service';
import { isDesktopShell } from './notifications';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * 打包后的 Tauri 壳没有 Vite 的 /api 代理；tauri dev 加载 Vite 开发服务器时仍可用。
 * Windows 打包版使用 http(s)://tauri.localhost，macOS/Linux 使用 tauri://localhost。
 */
export function isLocalApiAvailableAt(
  desktop: boolean,
  location: Pick<Location, 'protocol' | 'hostname'>,
): boolean {
  if (!desktop) return true;
  return location.protocol !== 'tauri:' && location.hostname !== 'tauri.localhost';
}

export function contentFetchSupported(): boolean {
  return isLocalApiAvailableAt(isDesktopShell(), window.location);
}

export class ContentFetchError extends Error {
  constructor(
    message: string,
    readonly code = 'FETCH_FAILED',
  ) {
    super(message);
    this.name = 'ContentFetchError';
  }
}

export async function fetchLinkContent(
  url: string,
  fetchImpl: FetchLike = fetch,
): Promise<FetchedContent> {
  let response: Response;
  try {
    response = await fetchImpl('/api/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      // 服务端单跳 15s 超时、最多 5 次重定向，再加 JSDOM 提取；25s 是客户端总上限，
      // v0.1 接受：宁可如实报超时也不让 UI 长期无响应。
      signal: AbortSignal.timeout(25_000),
    });
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new ContentFetchError('抓取超时，已保留链接', 'FETCH_TIMEOUT');
    }
    throw new ContentFetchError('抓取失败，已保留链接');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (caught) {
    if (caught instanceof Error && (caught.name === 'TimeoutError' || caught.name === 'AbortError')) {
      throw new ContentFetchError('抓取超时，已保留链接', 'FETCH_TIMEOUT');
    }
    throw new ContentFetchError('抓取返回格式不正确');
  }
  if (!response.ok) {
    const record = payload as { error?: { code?: unknown; message?: unknown } };
    throw new ContentFetchError(
      typeof record.error?.message === 'string' ? record.error.message : '抓取失败',
      typeof record.error?.code === 'string' ? record.error.code : 'FETCH_FAILED',
    );
  }

  const record = payload as Partial<FetchedContent>;
  if (typeof record.textContent !== 'string') {
    throw new ContentFetchError('抓取返回缺少正文');
  }
  return {
    title: typeof record.title === 'string' ? record.title : '',
    textContent: record.textContent,
    snapshotHtml: typeof record.snapshotHtml === 'string' ? record.snapshotHtml : null,
    canonicalUrl: typeof record.canonicalUrl === 'string' ? record.canonicalUrl : null,
  };
}
