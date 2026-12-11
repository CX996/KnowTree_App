import { describe, expect, it } from 'vitest';
import { compareVersions, normalizeWebUrl, parseUpdateManifest } from './update-client';

function manifest(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: '0.2.0',
    url: 'http://10.0.0.8/knowtree/KnowTree-0.2.0-win-x64.zip',
    notes: '修复离线预览',
    ...overrides,
  });
}

describe('compareVersions', () => {
  it('compares numeric segments', () => {
    expect(compareVersions('0.2.0', '0.1.0')).toBe(1);
    expect(compareVersions('0.1.0', '0.2.0')).toBe(-1);
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
  });

  it('accepts a leading v and prerelease suffix', () => {
    expect(compareVersions('v0.1.1', '0.1.0')).toBe(1);
    expect(compareVersions('0.1.0-beta', '0.1.0')).toBe(0);
  });

  it('rejects malformed versions', () => {
    expect(() => compareVersions('latest', '0.1.0')).toThrow('版本号格式不正确');
    expect(() => compareVersions('0.1.x', '0.1.0')).toThrow('版本号格式不正确');
  });
});

describe('normalizeWebUrl', () => {
  it('trims and normalizes http urls', () => {
    expect(normalizeWebUrl(' http://10.0.0.8/latest.json ', '更新清单地址')).toBe(
      'http://10.0.0.8/latest.json',
    );
  });

  it('rejects other schemes and credentials', () => {
    expect(() => normalizeWebUrl('ftp://10.0.0.8/latest.json', '更新清单地址')).toThrow(
      '必须以 http:// 或 https:// 开头',
    );
    expect(() => normalizeWebUrl('http://user:pass@10.0.0.8/latest.json', '更新清单地址')).toThrow(
      '不能包含用户名或密码',
    );
  });
});

describe('parseUpdateManifest', () => {
  it('reports a newer version with notes and download url', () => {
    const result = parseUpdateManifest(manifest(), '0.1.0');
    expect(result).toMatchObject({
      status: 'update',
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      notes: '修复离线预览',
      downloadUrl: 'http://10.0.0.8/knowtree/KnowTree-0.2.0-win-x64.zip',
      sha256: null,
    });
  });

  it('treats the same or an older version as latest', () => {
    expect(parseUpdateManifest(manifest({ version: '0.1.0' }), '0.1.0').status).toBe('latest');
    expect(parseUpdateManifest(manifest({ version: '0.0.9' }), '0.1.0').status).toBe('latest');
  });

  it('normalizes v prefixes and hash casing', () => {
    const hash = 'A'.repeat(64);
    const result = parseUpdateManifest(
      manifest({ version: 'v0.2.0', sha256: hash }),
      'v0.1.0',
    );
    expect(result.latestVersion).toBe('0.2.0');
    expect(result.currentVersion).toBe('0.1.0');
    expect(result.sha256).toBe('a'.repeat(64));
  });

  it('tolerates a BOM and drops blank optional fields', () => {
    const text = `﻿${manifest({ notes: '  ', sha256: '' })}`;
    const result = parseUpdateManifest(text, '0.1.0');
    expect(result.notes).toBeNull();
    expect(result.sha256).toBeNull();
  });

  it('rejects malformed manifests', () => {
    expect(() => parseUpdateManifest('not json', '0.1.0')).toThrow('不是有效的 JSON');
    expect(() => parseUpdateManifest('[]', '0.1.0')).toThrow('必须是一个 JSON 对象');
    expect(() => parseUpdateManifest(manifest({ version: undefined }), '0.1.0')).toThrow(
      '缺少 version 字段',
    );
    expect(() => parseUpdateManifest(manifest({ version: 'latest' }), '0.1.0')).toThrow(
      '版本号格式不正确',
    );
    expect(() => parseUpdateManifest(manifest({ url: undefined }), '0.1.0')).toThrow(
      '缺少下载地址',
    );
    expect(() => parseUpdateManifest(manifest({ url: 'ftp://10.0.0.8/a.zip' }), '0.1.0')).toThrow(
      '必须以 http:// 或 https:// 开头',
    );
    expect(() => parseUpdateManifest(manifest({ sha256: 'abc' }), '0.1.0')).toThrow(
      'sha256 必须是 64 位十六进制',
    );
  });
});
