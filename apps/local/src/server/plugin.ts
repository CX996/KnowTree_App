import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { AiError } from '../core/ai';
import { aiStatus, enrichWithAi, readAiConfig, type AiFetch } from './ai';
import { extractLink } from './fetch';
import { UnsafeUrlError } from './safe-fetch';

const MAX_BODY_BYTES = 256 * 1024;

export interface ApiEnv {
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  [key: string]: string | undefined;
}

export interface ApiDeps {
  env: ApiEnv;
  fetchImpl?: AiFetch;
}

export interface ApiResponse {
  status: number;
  json: unknown;
}

function error(status: number, code: string, message: string): ApiResponse {
  return { status, json: { error: { code, message } } };
}

export async function handleApiRequest(
  method: string,
  pathname: string,
  body: unknown,
  deps: ApiDeps,
): Promise<ApiResponse> {
  if (pathname === '/api/ai/status') {
    if (method !== 'GET') return error(405, 'METHOD_NOT_ALLOWED', '只支持 GET');
    return { status: 200, json: aiStatus(readAiConfig(deps.env as NodeJS.ProcessEnv)) };
  }

  if (pathname === '/api/ai/enrich') {
    if (method !== 'POST') return error(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
    try {
      const result = await enrichWithAi(
        body,
        readAiConfig(deps.env as NodeJS.ProcessEnv),
        deps.fetchImpl,
      );
      return { status: 200, json: result };
    } catch (caught) {
      if (caught instanceof AiError) {
        return error(caught.status || 502, caught.code, caught.message);
      }
      return error(502, 'AI_REQUEST_FAILED', 'AI 请求失败');
    }
  }

  if (pathname === '/api/fetch') {
    if (method !== 'POST') return error(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
    const url = typeof body === 'object' && body !== null
      ? (body as Record<string, unknown>).url
      : null;
    if (typeof url !== 'string' || !url.trim() || url.length > 2048) {
      return error(400, 'FETCH_INVALID_URL', '地址格式不正确');
    }
    try {
      const result = await extractLink(url.trim());
      return { status: 200, json: result };
    } catch (caught) {
      if (caught instanceof UnsafeUrlError) {
        return error(400, 'FETCH_UNSAFE_URL', caught.message);
      }
      return error(502, 'FETCH_FAILED', caught instanceof Error ? caught.message : '抓取失败');
    }
  }

  return error(404, 'NOT_FOUND', '接口不存在');
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error('请求体过大');
    chunks.push(buffer);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new Error('请求体不是 JSON');
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function handleMiddlewareFailure(res: ServerResponse, caught: unknown): void {
  if (res.headersSent || res.writableEnded) {
    res.destroy();
    return;
  }
  try {
    sendJson(res, 400, {
      error: {
        code: 'BAD_REQUEST',
        message: caught instanceof Error ? caught.message : '请求无效',
      },
    });
  } catch {
    res.destroy();
  }
}

export function createApiMiddleware(deps: ApiDeps) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!url.pathname.startsWith('/api/')) {
        next();
        return;
      }

      const body = req.method === 'POST' ? await readJson(req) : null;
      const result = await handleApiRequest(req.method ?? 'GET', url.pathname, body, deps);
      sendJson(res, result.status, result.json);
    } catch (caught) {
      handleMiddlewareFailure(res, caught);
    }
  };
}

export function localApiPlugin(env: ApiEnv, fetchImpl?: AiFetch): Plugin {
  const deps: ApiDeps = { env, fetchImpl };
  const handler = createApiMiddleware(deps);
  return {
    name: 'knowtree-local-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handler(req, res, next).catch((error: unknown) => {
          handleMiddlewareFailure(res, error);
        });
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void handler(req, res, next).catch((error: unknown) => {
          handleMiddlewareFailure(res, error);
        });
      });
    },
  };
}
