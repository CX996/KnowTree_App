import { describe, expect, it } from 'vitest';
import { toSqliteConnectionString } from './sqlite-path';
import type { StorageLocation } from './storage-location';

function makeLocation(overrides: Partial<StorageLocation> = {}): StorageLocation {
  return {
    defaultDir: 'C:\\Users\\me\\AppData\\Roaming\\com.knowtree.local',
    currentDir: 'C:\\Users\\me\\AppData\\Roaming\\com.knowtree.local',
    custom: false,
    databaseFile: 'knowtree.sqlite3',
    ...overrides,
  };
}

describe('toSqliteConnectionString', () => {
  it('turns a Windows path into a sqlite URL with forward slashes', () => {
    expect(
      toSqliteConnectionString(
        makeLocation({ currentDir: 'E:\\DevTools\\knowtree data' }),
      ),
    ).toBe('sqlite:E:/DevTools/knowtree data/knowtree.sqlite3');
  });

  it('drops trailing separators from the directory', () => {
    expect(
      toSqliteConnectionString(makeLocation({ currentDir: 'E:\\data\\' })),
    ).toBe('sqlite:E:/data/knowtree.sqlite3');
    expect(
      toSqliteConnectionString(makeLocation({ currentDir: 'E:\\data/' })),
    ).toBe('sqlite:E:/data/knowtree.sqlite3');
  });
});
