import type { StorageLocation } from './storage-location';

/**
 * plugin-sql 的 SQLite connection string。
 * 用绝对路径 + 正斜杠，避免 Windows 反斜杠被当成连接参数。
 */
export function toSqliteConnectionString(location: StorageLocation): string {
  const dir = location.currentDir.replace(/[\\/]+$/, '');
  return `sqlite:${dir}/${location.databaseFile}`.replace(/\\/g, '/');
}
