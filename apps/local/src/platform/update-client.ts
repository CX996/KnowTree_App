import { invoke } from '@tauri-apps/api/core';
import { isDesktopShell } from './notifications';

/**
 * 内网升级清单。放在任意静态文件服务器上，内容示例：
 * {
 *   "version": "0.2.0",
 *   "url": "http://intranet.example/knowtree/KnowTree-0.2.0-win-x64.zip",
 *   "notes": "更新说明（可选）",
 *   "sha256": "下载包的 SHA-256（可选）"
 * }
 */
export interface UpdateManifest {
  version: string;
  url: string;
  notes: string | null;
  sha256: string | null;
}

export type UpdateStatus = 'update' | 'latest';

export interface UpdateCheckResult {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string;
  notes: string | null;
  downloadUrl: string | null;
  sha256: string | null;
}

const VERSION_PATTERN = /^v?(\d{1,4}(?:\.\d{1,4}){0,3})(?:[-+][0-9A-Za-z.-]+)?$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;
const MAX_NOTES = 2000;
const FETCH_TIMEOUT_MS = 12_000;

function versionParts(value: string): number[] {
  const match = VERSION_PATTERN.exec(value.trim());
  if (!match) throw new Error(`版本号格式不正确：${value}`);
  return (match[1] ?? '').split('.').map((part) => Number(part));
}

/** 只比较 x.y.z 数字段；预发布后缀（-beta）按同一核心版本处理。 */
export function compareVersions(left: string, right: string): number {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function normalizeWebUrl(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`请填写${label}`);
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label}格式不正确，必须以 http:// 或 https:// 开头`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label}必须以 http:// 或 https:// 开头`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label}不能包含用户名或密码`);
  }
  return parsed.href;
}

function optionalString(raw: Record<string, unknown>, key: string): string | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new Error(`更新清单的 ${key} 必须是字符串`);
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, MAX_NOTES) : null;
}

/** 校验并解释一份升级清单；不依赖 Tauri，方便单元测试。 */
export function parseUpdateManifest(text: string, currentVersion: string): UpdateCheckResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('更新清单不是有效的 JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('更新清单必须是一个 JSON 对象');
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.version !== 'string') {
    throw new Error('更新清单缺少 version 字段');
  }
  const latestVersion = record.version.trim().replace(/^v/i, '');
  versionParts(latestVersion);
  if (typeof record.url !== 'string') {
    throw new Error('更新清单缺少下载地址');
  }
  const downloadUrl = normalizeWebUrl(record.url, '下载地址');
  const notes = optionalString(record, 'notes');
  const sha256Raw = optionalString(record, 'sha256');
  if (sha256Raw !== null && !SHA256_PATTERN.test(sha256Raw)) {
    throw new Error('更新清单的 sha256 必须是 64 位十六进制');
  }

  const status = compareVersions(latestVersion, currentVersion) > 0 ? 'update' : 'latest';
  return {
    status,
    currentVersion: currentVersion.trim().replace(/^v/i, ''),
    latestVersion,
    notes,
    downloadUrl,
    sha256: sha256Raw?.toLowerCase() ?? null,
  };
}

async function fetchManifestText(manifestUrl: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(manifestUrl, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`更新服务器返回 HTTP ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function invokeErrorMessage(error: unknown): string {
  if (typeof error === 'string' && error.trim()) return error.trim();
  if (error instanceof Error && error.message) return error.message;
  return '检查更新失败，请检查内网地址或网络';
}

/**
 * 桌面版通过 Rust 直连清单地址，绕过 WebView 的跨域限制；
 * 网页版退回普通 fetch。只读取清单，不会自动下载或安装。
 */
export async function checkForUpdate(
  manifestUrl: string,
  currentVersion: string,
): Promise<UpdateCheckResult> {
  const url = normalizeWebUrl(manifestUrl, '更新清单地址');
  if (isDesktopShell()) {
    try {
      const text = await invoke<string>('update_check', { manifestUrl: url });
      return parseUpdateManifest(text, currentVersion);
    } catch (error) {
      throw new Error(invokeErrorMessage(error));
    }
  }

  let text: string;
  try {
    text = await fetchManifestText(url);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('检查更新超时，请检查内网地址或网络');
    }
    if (error instanceof Error && error.message.startsWith('更新服务器返回')) {
      throw error;
    }
    throw new Error('无法连接更新服务器，请检查内网地址或网络');
  }
  return parseUpdateManifest(text, currentVersion);
}

/** 用系统默认浏览器打开下载地址；只允许 http/https。 */
export async function openUpdateLink(url: string): Promise<void> {
  const target = normalizeWebUrl(url, '下载地址');
  if (isDesktopShell()) {
    await invoke('open_external', { url: target });
    return;
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}
