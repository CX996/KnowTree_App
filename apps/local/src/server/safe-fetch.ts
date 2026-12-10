// 安全抓取：只允许访问公网 HTTP(S)，并在每次 DNS 解析与重定向时重新校验目标地址。

import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';

const MAX_REDIRECTS = 5;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) KnowTree/0.1 Safari/537.36';

const INTERNAL_SUFFIXES = [
  '.local',
  '.internal',
  '.home.arpa',
  '.lan',
  '.intranet',
  '.corp',
  '.private',
  '.test',
  '.invalid',
  '.example',
];

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

export type LookupAll = (hostname: string) => Promise<dns.LookupAddress[]>;

export interface RawResponse {
  status: number;
  location?: string;
  contentEncoding?: string;
  contentType?: string;
  body?: Buffer;
}

export interface SafeFetchResult {
  text: string;
  contentType: string | null;
  finalUrl: string;
}

export interface SafeFetchDeps {
  lookup?: LookupAll;
  requestOnce?: (url: URL) => Promise<RawResponse>;
}

const defaultLookup: LookupAll = (hostname) =>
  new Promise((resolve, reject) => {
    dns.lookup(hostname, { all: true }, (error, addresses) => {
      if (error) reject(error);
      else resolve(addresses);
    });
  });

export function assertPublicUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new UnsafeUrlError('地址格式无效');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeUrlError('仅支持 http/https 地址');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('地址不能包含账号密码');
  }
  const host = stripBrackets(url.hostname).replace(/\.$/, '');
  if (!host) throw new UnsafeUrlError('地址格式无效');
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new UnsafeUrlError('地址指向本机或内网');
    return url;
  }
  if (isInternalHostname(host)) throw new UnsafeUrlError('地址指向本机或内网');
  return url;
}

export async function resolvePublicHost(
  hostname: string,
  lookup: LookupAll = defaultLookup,
): Promise<void> {
  const host = stripBrackets(hostname).replace(/\.$/, '');
  if (!host) throw new UnsafeUrlError('地址格式无效');
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new UnsafeUrlError('地址指向本机或内网');
    return;
  }
  if (isInternalHostname(host)) throw new UnsafeUrlError('地址指向本机或内网');

  let addresses: dns.LookupAddress[];
  try {
    addresses = await lookup(host);
  } catch (error) {
    throw new Error('域名解析失败', { cause: error });
  }
  assertPublicAddresses(addresses);
}

export async function safeFetchPage(
  rawUrl: string,
  deps: SafeFetchDeps = {},
): Promise<SafeFetchResult> {
  const lookup = deps.lookup ?? defaultLookup;
  const request = deps.requestOnce ?? ((url: URL) => requestOnce(url, lookup));
  let current = assertPublicUrl(rawUrl);

  for (let redirects = 0; ; redirects += 1) {
    await resolvePublicHost(current.hostname, lookup);
    const response = await request(current);

    if (response.status >= 300 && response.status < 400) {
      if (redirects >= MAX_REDIRECTS) throw new Error('重定向次数过多');
      if (!response.location) throw new Error('重定向缺少目标地址');
      current = assertPublicUrl(new URL(response.location, current).toString());
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}`);
    }

    const body = response.body ?? Buffer.alloc(0);
    if (body.length > MAX_RESPONSE_BYTES) throw new Error('响应内容过大');
    return {
      text: decodeBody(body, response.contentEncoding),
      contentType: response.contentType ?? null,
      finalUrl: current.toString(),
    };
  }
}

export function isPublicAddress(address: string): boolean {
  const value = stripBrackets(address.trim()).split('%')[0] ?? '';
  if (net.isIPv4(value)) return isPublicIPv4(value);
  if (net.isIPv6(value)) return isPublicIPv6(value);
  return false;
}

function assertPublicAddresses(addresses: dns.LookupAddress[]): void {
  if (addresses.length === 0) throw new Error('域名未解析到地址');
  for (const address of addresses) {
    if (!isPublicAddress(address.address)) {
      throw new UnsafeUrlError('地址解析到非公网地址');
    }
  }
}

function isInternalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (!host.includes('.')) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  return INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function isPublicIPv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4) return false;
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a = 0, b = 0, c = 0] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false;
  return true;
}

function isPublicIPv6(address: string): boolean {
  const groups = parseIPv6(address);
  if (!groups) return false;
  const g0 = groups[0] ?? 0;
  const g1 = groups[1] ?? 0;
  const g2 = groups[2] ?? 0;
  const g5 = groups[5] ?? 0;
  const g6 = groups[6] ?? 0;
  const g7 = groups[7] ?? 0;
  const embedded = `${g6 >> 8}.${g6 & 0xff}.${g7 >> 8}.${g7 & 0xff}`;

  // ::ffff:0:0/96 IPv4 映射地址
  if (groups.slice(0, 5).every((group) => group === 0) && g5 === 0xffff) {
    return isPublicIPv4(embedded);
  }
  // ::/96 已废弃的 IPv4 兼容地址
  if (groups.slice(0, 6).every((group) => group === 0)) return false;
  // 64:ff9b::/96 与 64:ff9b:1::/48 NAT64
  if (g0 === 0x64 && g1 === 0xff9b) {
    if (g2 === 0x1) return false;
    if (groups.slice(2, 6).every((group) => group === 0)) {
      return isPublicIPv4(embedded);
    }
    return false;
  }
  // 只允许 2000::/3 全球单播
  if ((g0 & 0xe000) !== 0x2000) return false;
  if (g0 === 0x2001) {
    const second = g1;
    if (second === 0x0db8) return false;
    if (second === 0x0000) return false;
    if ((second & 0xfff0) === 0x0010) return false;
    if (second === 0x0002) return false;
    if ((second & 0xfff0) === 0x0020) return false;
  }
  if (g0 === 0x2002) return false;
  if (g0 === 0x3fff && (g1 & 0xf000) === 0) return false;
  return true;
}

function parseIPv6(address: string): number[] | null {
  let value = address.toLowerCase().split('%')[0] ?? '';
  if (!net.isIPv6(value)) return null;

  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    const v4 = value.slice(lastColon + 1).split('.').map(Number);
    if (v4.length !== 4) return null;
    if (v4.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
      return null;
    }
    const [o0 = 0, o1 = 0, o2 = 0, o3 = 0] = v4;
    const high = ((o0 << 8) | o1).toString(16);
    const low = ((o2 << 8) | o3).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = value.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 2) {
    if (8 - head.length - tail.length < 1) return null;
  } else if (head.length !== 8) {
    return null;
  }
  const missing = 8 - head.length - tail.length;
  const groups = halves.length === 2
    ? [...head, ...Array<string>(missing).fill('0'), ...tail]
    : head;
  if (groups.length !== 8) return null;

  const numbers = groups.map((group) =>
    /^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : Number.NaN,
  );
  return numbers.some(Number.isNaN) ? null : numbers;
}

function stripBrackets(hostname: string): string {
  return hostname.replace(/^\[/, '').replace(/\]$/, '');
}

function requestOnce(url: URL, lookup: LookupAll): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.request(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Encoding': 'identity',
        },
        lookup: createSafeLookup(lookup),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          response.resume();
          resolve({
            status,
            location: headerValue(response.headers.location),
          });
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            response.destroy(new Error('响应内容过大'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          resolve({
            status,
            contentEncoding: headerValue(response.headers['content-encoding']),
            contentType: headerValue(response.headers['content-type']),
            body: Buffer.concat(chunks),
          });
        });
        response.on('error', reject);
      },
    );
    request.on('error', (error) => {
      reject(error.name === 'AbortError' ? new Error('请求超时') : error);
    });
    request.end();
  });
}

export function createSafeLookup(lookup: LookupAll): net.LookupFunction {
  return (hostname, options, callback) => {
    lookup(hostname).then(
      (addresses) => {
        try {
          assertPublicAddresses(addresses);
        } catch (error) {
          callback(asError(error), '', 0);
          return;
        }
        if (options.all) {
          callback(null, addresses);
        } else {
          const first = addresses[0];
          if (!first) {
            callback(new Error('域名未解析到地址'), '', 0);
            return;
          }
          callback(null, first.address, first.family);
        }
      },
      (error: unknown) => callback(asError(error), '', 0),
    );
  };
}

function decodeBody(body: Buffer, encoding: string | undefined): string {
  const value = (encoding ?? '').trim().toLowerCase();
  if (!value || value === 'identity') return body.toString('utf8');

  const options = { maxOutputLength: MAX_RESPONSE_BYTES };
  try {
    if (value === 'gzip' || value === 'x-gzip') {
      return zlib.gunzipSync(body, options).toString('utf8');
    }
    if (value === 'deflate') {
      try {
        return zlib.inflateSync(body, options).toString('utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'Z_DATA_ERROR') throw error;
        return zlib.inflateRawSync(body, options).toString('utf8');
      }
    }
    if (value === 'br') {
      return zlib.brotliDecompressSync(body, options).toString('utf8');
    }
  } catch {
    throw new Error('响应解压失败');
  }
  throw new Error(`不支持的响应压缩格式: ${value}`);
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value.join(',') : value;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
