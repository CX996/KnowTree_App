import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { makeEntry, makeReview, makeSettings } from '../test/factories';
import { SqliteRepository, type SqlDatabase } from './sqlite';

/** 用 Node 自带的 SQLite 跑真实的 SQL，验证仓库实现。 */
class NodeSqlDatabase implements SqlDatabase {
  private readonly db = new DatabaseSync(':memory:');

  async execute(sql: string, params: unknown[] = []): Promise<void> {
    this.db.prepare(sql).run(...(params as string[]));
  }

  async select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.db.prepare(sql).all(...(params as string[])) as T[];
  }
}

/** FTS5 不可用的环境：涉及 fts5 的 SQL 一律报错，其余正常执行。 */
class NoFtsSqlDatabase extends NodeSqlDatabase {
  override async execute(sql: string, params: unknown[] = []): Promise<void> {
    if (sql.toLowerCase().includes('fts5')) {
      throw new Error('no such module: fts5');
    }
    await super.execute(sql, params);
  }
}

async function createRepository(): Promise<SqliteRepository> {
  const repo = new SqliteRepository(new NodeSqlDatabase());
  await repo.initialize();
  return repo;
}

describe('SqliteRepository', () => {
  it('round-trips entries with nullable fields', async () => {
    const repo = await createRepository();
    const entry = makeEntry({
      title: '本地条目',
      content: '第一行\n第二行',
      sourceUrl: 'https://example.com/a?b=1',
      sourceType: 'link',
      previewHtml: '<!doctype html><html><body><p>页面快照</p></body></html>',
      lastServedAt: '2026-11-02T08:00:00.000Z',
      lastCompletedAt: null,
      reviewCount: 4,
      weight: 0.5,
      archivedAt: '2026-11-03T09:00:00.000Z',
    });

    await repo.putEntry(entry);

    expect(await repo.getEntry(entry.id)).toEqual(entry);
    expect(await repo.listEntries()).toEqual([entry]);
    expect(await repo.getEntry('missing')).toBeNull();
  });

  it('updates an entry when put twice', async () => {
    const repo = await createRepository();
    const entry = makeEntry({ title: '旧标题' });
    await repo.putEntry(entry);

    await repo.putEntry({ ...entry, title: '新标题', reviewCount: 1 });

    expect(await repo.listEntries()).toHaveLength(1);
    expect(await repo.getEntry(entry.id)).toEqual({
      ...entry,
      title: '新标题',
      reviewCount: 1,
    });
  });

  it('deletes an entry and its reviews without touching other entries', async () => {
    const repo = await createRepository();
    await repo.putEntry(makeEntry({ id: 'entry-delete' }));
    await repo.putEntry(makeEntry({ id: 'entry-keep' }));
    await repo.putReview(makeReview({ id: 'review-delete', entryId: 'entry-delete' }));

    await repo.deleteEntry('entry-delete');

    expect(await repo.getEntry('entry-delete')).toBeNull();
    expect(await repo.listReviews('2026-11-18')).toEqual([]);
    expect(await repo.getEntry('entry-keep')).not.toBeNull();
  });

  it('stores reviews and lists them by date', async () => {
    const repo = await createRepository();
    const today = makeReview({ id: 'r-1', reviewDate: '2026-11-11', status: 'done' });
    const tomorrow = makeReview({ id: 'r-2', reviewDate: '2026-11-12' });

    await repo.putReview(today);
    await repo.putReview(tomorrow);

    expect(await repo.getReview('r-1')).toEqual(today);
    expect(await repo.listReviews('2026-11-11')).toEqual([today]);
    expect(await repo.listReviews('2026-11-13')).toEqual([]);
  });

  it('round-trips settings and reports missing settings as null', async () => {
    const repo = await createRepository();
    expect(await repo.getSettings()).toBeNull();

    const settings = makeSettings({ dailyCount: 1, notificationTime: '07:30' });
    await repo.putSettings(settings);
    expect(await repo.getSettings()).toEqual(settings);
  });

  it('adds the preview column to an existing database', async () => {
    const db = new NodeSqlDatabase();
    await db.execute(`CREATE TABLE entries (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      source_url TEXT,
      source_type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_served_at TEXT,
      last_completed_at TEXT,
      review_count INTEGER NOT NULL DEFAULT 0,
      weight REAL NOT NULL DEFAULT 1,
      archived_at TEXT
    )`);
    await db.execute(
      `INSERT INTO entries (id, title, content, source_type, created_at, updated_at)
       VALUES ('old', '旧条目', '旧内容', 'file', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    );

    const repo = new SqliteRepository(db);
    const entry = await repo.getEntry('old');
    expect(entry?.previewHtml).toBeNull();

    await repo.putEntry({ ...entry!, previewHtml: '<p>页面快照</p>' });
    expect((await repo.getEntry('old'))?.previewHtml).toBe('<p>页面快照</p>');
  });

  it('keeps data when initialized twice', async () => {
    const repo = await createRepository();
    const entry = makeEntry({ title: '保留' });
    await repo.putEntry(entry);

    await repo.initialize();

    expect(await repo.getEntry(entry.id)).toEqual(entry);
  });

  it('migrates a v1 table and preserves old archive semantics', async () => {
    const db = new NodeSqlDatabase();
    await db.execute(`CREATE TABLE entries (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL, preview_html TEXT,
      source_url TEXT, source_type TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      last_served_at TEXT, last_completed_at TEXT, review_count INTEGER NOT NULL DEFAULT 0,
      weight REAL NOT NULL DEFAULT 1, archived_at TEXT
    )`);
    await db.execute(
      `INSERT INTO entries (id, title, content, preview_html, source_url, source_type, created_at, updated_at, review_count, weight, archived_at)
       VALUES (?, ?, ?, NULL, ?, 'link', ?, ?, 0, 1, ?)`,
      [
        'legacy',
        '旧版归档',
        '旧正文',
        'https://example.com/old',
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
        '2026-01-02T00:00:00.000Z',
      ],
    );

    const repo = new SqliteRepository(db);
    const entry = await repo.getEntry('legacy');

    expect(entry?.status).toBe('archived');
    expect(entry?.reviewExcluded).toBe(true);
    expect(entry?.captureType).toBe('link');
    expect(entry?.savedAt).toBe('2026-01-02T00:00:00.000Z');
    expect(entry?.rawContent).toBe('旧正文');
    expect(entry?.aiTags).toEqual([]);
  });

  it('filters by status and searches Chinese substrings with FTS5 trigram', async () => {
    const repo = await createRepository();
    await repo.putEntry(
      makeEntry({
        id: 'a',
        status: 'archived',
        title: '个人知识收件箱',
        content: '解决收不过来、筛不出来、以后找不到的问题',
        aiTags: ['移动端'],
      }),
    );
    await repo.putEntry(makeEntry({ id: 'b', status: 'inbox', title: '草稿', content: '无关' }));
    await repo.putEntry(
      makeEntry({ id: 'c', status: 'archived', title: '工具', content: 'AI 工具实测' }),
    );

    expect(
      (await repo.listEntries({ statuses: ['archived'], text: '知识' })).map((entry) => entry.id),
    ).toEqual(['a']);
    expect((await repo.listEntries({ text: '移动端' })).map((entry) => entry.id)).toEqual(['a']);
    expect((await repo.listEntries({ text: '知识' })).map((entry) => entry.id)).toEqual(['a']);
    // 每个 token 都短于 3 个码点时必须回退 LIKE；若误走 trigram FTS 会得到空结果
    expect((await repo.listEntries({ text: 'AI 工具' })).map((entry) => entry.id)).toEqual(['c']);
  });

  it('keeps the FTS index in sync when an entry changes or is deleted', async () => {
    const repo = await createRepository();
    await repo.putEntry(
      makeEntry({ id: 'a', status: 'archived', title: '旧标题', content: '旧内容' }),
    );
    await repo.putEntry({
      ...makeEntry({ id: 'a', status: 'archived' }),
      title: '新标题',
      content: '新内容',
    });

    expect((await repo.listEntries({ text: '旧内容' })).map((entry) => entry.id)).toEqual([]);
    expect((await repo.listEntries({ text: '新内容' })).map((entry) => entry.id)).toEqual(['a']);

    await repo.deleteEntry('a');
    expect(await repo.listEntries({ text: '新内容' })).toEqual([]);
  });

  it('completes backfill after a half-migrated database is reopened', async () => {
    const db = new NodeSqlDatabase();
    await db.execute(`CREATE TABLE entries (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL, preview_html TEXT,
      source_url TEXT, source_type TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      last_served_at TEXT, last_completed_at TEXT, review_count INTEGER NOT NULL DEFAULT 0,
      weight REAL NOT NULL DEFAULT 1, archived_at TEXT
    )`);
    await db.execute(
      `INSERT INTO entries (id, title, content, source_url, source_type, created_at, updated_at, archived_at)
       VALUES ('legacy', '旧版归档', '旧正文', 'https://example.com/old', 'link',
         '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
    );
    // 模拟"ADD COLUMN status 之后、回填之前崩溃"留下的半迁移库。
    await db.execute("ALTER TABLE entries ADD COLUMN status TEXT NOT NULL DEFAULT 'archived'");

    const repo = new SqliteRepository(db);
    const entry = await repo.getEntry('legacy');

    expect(entry?.status).toBe('archived');
    expect(entry?.captureType).toBe('link');
    expect(entry?.reviewExcluded).toBe(true);
    expect(entry?.rawContent).toBe('旧正文');
    expect(entry?.savedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('rebuilds the FTS index when rows went missing', async () => {
    const db = new NodeSqlDatabase();
    const repo = new SqliteRepository(db);
    await repo.initialize();
    await repo.putEntry(makeEntry({ id: 'x', title: '个人知识收件箱', content: '正文' }));
    // 模拟"写 entries 之后、同步 FTS 之前崩溃"造成的漏索引。
    await db.execute('DELETE FROM entries_fts');

    const reopened = new SqliteRepository(db);
    expect((await reopened.listEntries({ text: '收件箱' })).map((entry) => entry.id)).toEqual([
      'x',
    ]);
  });

  it('rebuilds an FTS table that lacks the canonical_url column', async () => {
    const db = new NodeSqlDatabase();
    await db.execute(
      `CREATE VIRTUAL TABLE entries_fts USING fts5(title, content, tokenize='trigram')`,
    );

    const repo = new SqliteRepository(db);
    await repo.putEntry(
      makeEntry({
        id: 'u',
        title: '标题',
        content: '正文',
        canonicalUrl: 'https://example.com/unique-path',
      }),
    );

    expect((await repo.listEntries({ text: 'unique-path' })).map((entry) => entry.id)).toEqual([
      'u',
    ]);
  });

  it('searches canonical_url through FTS and LIKE', async () => {
    const repo = await createRepository();
    await repo.putEntry(
      makeEntry({
        id: 'u',
        title: '标题',
        content: '正文',
        canonicalUrl: 'https://example.com/unique-path',
      }),
    );
    await repo.putEntry(
      makeEntry({
        id: 'v',
        title: '标题',
        content: '正文',
        canonicalUrl: 'https://example.com/short',
      }),
    );

    // 长 token 走 FTS；短 token 回退 LIKE，两条路径都要能命中 canonical_url。
    expect((await repo.listEntries({ text: 'unique-path' })).map((entry) => entry.id)).toEqual([
      'u',
    ]);
    expect((await repo.listEntries({ text: 'rt' })).map((entry) => entry.id)).toEqual(['v']);
  });

  it('matches multi-token queries via FTS AND that LIKE would miss', async () => {
    const repo = await createRepository();
    await repo.putEntry(
      makeEntry({ id: 'f', status: 'archived', title: '标题', content: '工具库用于实测器场景' }),
    );
    await repo.putEntry(
      makeEntry({
        id: 'g',
        status: 'archived',
        title: '标题',
        content: '工具库 用于 实测器 场景',
      }),
    );
    await repo.putEntry(makeEntry({ id: 'h', status: 'inbox', title: '无关', content: '无关' }));

    const query = { text: '工具库 实测器' };
    expect((await repo.listEntries(query)).map((entry) => entry.id)).toEqual(['g', 'f']);
    expect((await repo.listEntries({ ...query, statuses: ['archived'] })).map((entry) => entry.id)).toEqual(['g', 'f']);
    expect((await repo.listEntries({ ...query, statuses: ['inbox'] })).map((entry) => entry.id)).toEqual([]);
    expect(await repo.listEntries({ ...query, limit: 1 })).toHaveLength(1);
  });

  it('falls back to LIKE when FTS5 is unavailable', async () => {
    const repo = new SqliteRepository(new NoFtsSqlDatabase());
    await repo.putEntry(makeEntry({ id: 'x', title: '个人知识收件箱', content: '正文' }));

    expect((await repo.listEntries({ text: '收件箱' })).map((entry) => entry.id)).toEqual(['x']);
  });

  it('returns null for corrupt settings JSON', async () => {
    const db = new NodeSqlDatabase();
    const repo = new SqliteRepository(db);
    await repo.initialize();
    await db.execute("INSERT INTO settings (key, value) VALUES ('current', '{bad')");

    expect(await repo.getSettings()).toBeNull();
  });
});
