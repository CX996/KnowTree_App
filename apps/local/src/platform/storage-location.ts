import { invoke } from '@tauri-apps/api/core';

export interface StorageLocation {
  defaultDir: string;
  currentDir: string;
  custom: boolean;
  databaseFile: string;
}

export async function getStorageLocation(): Promise<StorageLocation> {
  return invoke<StorageLocation>('storage_location');
}

/** 先把数据库连接关掉再调用；迁移成功后需要重新加载页面。 */
export async function setStorageDir(dir: string | null): Promise<StorageLocation> {
  return invoke<StorageLocation>('set_storage_dir', { dir, moveData: true });
}

export async function pickDirectory(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    directory: true,
    multiple: false,
    title: '选择知树数据目录',
  });
  return typeof selected === 'string' ? selected : null;
}
