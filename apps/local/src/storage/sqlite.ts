import { parseNodeSuggestion } from '@knowtree/contract';
import type { EntryFilter, Repository } from '../core/repository';
import { ftsEligible, likePattern, toFtsQuery } from '../core/search';
import type {
  AiStatus,
  AiSuggestion,
  CaptureType,
  Entry,
  FetchStatus,
  Node,
  Review,
  ReviewStatus,
  Settings,
} from '../core/types';

export interface SqlDatabase {
  execute(sql: string, params?: unknown[]): Promise<void>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

interface EntryRow {
  id: string;
  title: string;
  content: string;
  preview_html: string | null;
  source_url: string | null;
  source_type: string;
  created_at: string;
  updated_at: string;
  last_served_at: string | null;
  last_completed_at: string | null;
  review_count: number;
  weight: number;
  archived_at: string | null;
  status: string;
  capture_type: string;
  saved_at: string | null;
  discarded_at: string | null;
  review_excluded: number;
  source_app: string | null;
  raw_content: string | null;
  file_name: string | null;
  mime_type: string | null;
  content_hash: string | null;
  canonical_url: string | null;
  duplicate_of: string | null;
  fetch_status: string;
  fetch_error: string | null;
  ai_status: string;
  ai_summary: string | null;
  ai_tags: string;
  ai_score: number | null;
  ai_suggestion: string | null;
  ai_reason: string | null;
  ai_model: string | null;
  ai_updated_at: string | null;
  ai_duplicate_hint: string | null;
  node_id: string | null;
  ai_node_json: string | null;
  manual_edited_at: string | null;
}

interface NodeRow {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  origin: string;
  created_at: string;
  updated_at: string;
}

interface ReviewRow {
  id: string;
  entry_id: string;
  review_date: string;
  status: string;
  created_at: string;
  completed_at: string | null;
}

interface SettingsRow {
  value: string;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    preview_html TEXT,
    source_url TEXT,
    source_type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_served_at TEXT,
    last_completed_at TEXT,
    review_count INTEGER NOT NULL DEFAULT 0,
    weight REAL NOT NULL DEFAULT 1,
    archived_at TEXT,
    status TEXT NOT NULL DEFAULT 'archived',
    capture_type TEXT NOT NULL DEFAULT 'text',
    saved_at TEXT,
    discarded_at TEXT,
    review_excluded INTEGER NOT NULL DEFAULT 0,
    source_app TEXT,
    raw_content TEXT,
    file_name TEXT,
    mime_type TEXT,
    content_hash TEXT,
    canonical_url TEXT,
    duplicate_of TEXT,
    fetch_status TEXT NOT NULL DEFAULT 'none',
    fetch_error TEXT,
    ai_status TEXT NOT NULL DEFAULT 'none',
    ai_summary TEXT,
    ai_tags TEXT NOT NULL DEFAULT '[]',
    ai_score REAL,
    ai_suggestion TEXT,
    ai_reason TEXT,
    ai_model TEXT,
    ai_updated_at TEXT,
    ai_duplicate_hint TEXT,
    manual_edited_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS nodes (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES nodes(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS nodes_sibling_name
    ON nodes (IFNULL(parent_id, ''), name COLLATE NOCASE)`,
  'CREATE INDEX IF NOT EXISTS nodes_by_parent ON nodes (parent_id, sort_order)',
  `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL,
    review_date TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS reviews_by_date ON reviews (review_date)',
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
];

const ENTRY_MIGRATIONS: Array<[string, string]> = [
  ['preview_html', 'TEXT'],
  ['status', "TEXT NOT NULL DEFAULT 'archived'"],
  ['capture_type', "TEXT NOT NULL DEFAULT 'text'"],
  ['saved_at', 'TEXT'],
  ['discarded_at', 'TEXT'],
  ['review_excluded', 'INTEGER NOT NULL DEFAULT 0'],
  ['source_app', 'TEXT'],
  ['raw_content', 'TEXT'],
  ['file_name', 'TEXT'],
  ['mime_type', 'TEXT'],
  ['content_hash', 'TEXT'],
  ['canonical_url', 'TEXT'],
  ['duplicate_of', 'TEXT'],
  ['fetch_status', "TEXT NOT NULL DEFAULT 'none'"],
  ['fetch_error', 'TEXT'],
  ['ai_status', "TEXT NOT NULL DEFAULT 'none'"],
  ['ai_summary', 'TEXT'],
  ['ai_tags', "TEXT NOT NULL DEFAULT '[]'"],
  ['ai_score', 'REAL'],
  ['ai_suggestion', 'TEXT'],
  ['ai_reason', 'TEXT'],
  ['ai_model', 'TEXT'],
  ['ai_updated_at', 'TEXT'],
  ['ai_duplicate_hint', 'TEXT'],
  ['node_id', 'TEXT'],
  ['ai_node_json', 'TEXT'],
  ['manual_edited_at', 'TEXT'],
];

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS entries_by_status ON entries (status)',
  'CREATE INDEX IF NOT EXISTS entries_by_saved ON entries (saved_at)',
  'CREATE INDEX IF NOT EXISTS entries_by_canonical ON entries (canonical_url)',
  'CREATE INDEX IF NOT EXISTS entries_by_hash ON entries (content_hash)',
];

const ENTRY_COLUMNS = [
  'id',
  'title',
  'content',
  'preview_html',
  'source_url',
  'source_type',
  'created_at',
  'updated_at',
  'last_served_at',
  'last_completed_at',
  'review_count',
  'weight',
  'archived_at',
  'status',
  'capture_type',
  'saved_at',
  'discarded_at',
  'review_excluded',
  'source_app',
  'raw_content',
  'file_name',
  'mime_type',
  'content_hash',
  'canonical_url',
  'duplicate_of',
  'fetch_status',
  'fetch_error',
  'ai_status',
  'ai_summary',
  'ai_tags',
  'ai_score',
  'ai_suggestion',
  'ai_reason',
  'ai_model',
  'ai_updated_at',
  'ai_duplicate_hint',
  'node_id',
  'ai_node_json',
  'manual_edited_at',
] as const;

const SETTINGS_KEY = 'current';
/**
 * 桌面端 SQLite 搜索默认按 created_at 倒序最多返回 200 条；
 * Web/IDB 无此上限，翻页留待后续版本。
 */
const DEFAULT_SEARCH_LIMIT = 200;

function parseTags(value: unknown): string[] {
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((tag): tag is string => typeof tag === 'string')
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 8);
  } catch {
    return [];
  }
}

function rowToEntry(row: EntryRow): Entry {
  return {
    id: String(row.id),
    title: String(row.title),
    content: String(row.content),
    previewHtml: row.preview_html === null ? null : String(row.preview_html),
    sourceUrl: row.source_url === null ? null : String(row.source_url),
    sourceType: row.source_type as Entry['sourceType'],
    status: row.status as Entry['status'],
    captureType: row.capture_type as CaptureType,
    savedAt: row.saved_at === null ? String(row.created_at) : String(row.saved_at),
    discardedAt: row.discarded_at === null ? null : String(row.discarded_at),
    reviewExcluded: Number(row.review_excluded) === 1,
    sourceApp: row.source_app === null ? null : String(row.source_app),
    rawContent: row.raw_content === null ? null : String(row.raw_content),
    fileName: row.file_name === null ? null : String(row.file_name),
    mimeType: row.mime_type === null ? null : String(row.mime_type),
    contentHash: row.content_hash === null ? null : String(row.content_hash),
    canonicalUrl: row.canonical_url === null ? null : String(row.canonical_url),
    duplicateOf: row.duplicate_of === null ? null : String(row.duplicate_of),
    fetchStatus: row.fetch_status as FetchStatus,
    fetchError: row.fetch_error === null ? null : String(row.fetch_error),
    aiStatus: row.ai_status as AiStatus,
    aiSummary: row.ai_summary === null ? null : String(row.ai_summary),
    aiTags: parseTags(row.ai_tags),
    aiScore: row.ai_score === null ? null : Number(row.ai_score),
    aiSuggestion: row.ai_suggestion as AiSuggestion | null,
    aiReason: row.ai_reason === null ? null : String(row.ai_reason),
    aiModel: row.ai_model === null ? null : String(row.ai_model),
    aiUpdatedAt: row.ai_updated_at === null ? null : String(row.ai_updated_at),
    aiDuplicateHint: row.ai_duplicate_hint === null ? null : String(row.ai_duplicate_hint),
    nodeId: row.node_id === null ? null : String(row.node_id),
    aiNodeSuggestion: parseAiNodeSuggestion(row.ai_node_json),
    manualEditedAt: row.manual_edited_at === null ? null : String(row.manual_edited_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastServedAt: row.last_served_at === null ? null : String(row.last_served_at),
    lastCompletedAt: row.last_completed_at === null ? null : String(row.last_completed_at),
    reviewCount: Number(row.review_count),
    weight: Number(row.weight),
    archivedAt: row.archived_at === null ? null : String(row.archived_at),
  };
}

function rowToNode(row: NodeRow): Node {
  return {
    id: String(row.id),
    parentId: row.parent_id === null ? null : String(row.parent_id),
    name: String(row.name),
    sortOrder: Number(row.sort_order),
    origin: row.origin === 'ai' ? 'ai' : 'manual',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function parseAiNodeSuggestion(value: unknown): Entry['aiNodeSuggestion'] {
  if (typeof value !== 'string' || !value) return null;
  try {
    return parseNodeSuggestion(JSON.parse(value));
  } catch {
    return null;
  }
}

function rowToReview(row: ReviewRow): Review {
  return {
    id: String(row.id),
    entryId: String(row.entry_id),
    reviewDate: String(row.review_date),
    status: row.status as ReviewStatus,
    createdAt: String(row.created_at),
    completedAt: row.completed_at === null ? null : String(row.completed_at),
  };
}

function entryValues(entry: Entry): unknown[] {
  return [
    entry.id,
    entry.title,
    entry.content,
    entry.previewHtml,
    entry.sourceUrl,
    entry.sourceType,
    entry.createdAt,
    entry.updatedAt,
    entry.lastServedAt,
    entry.lastCompletedAt,
    entry.reviewCount,
    entry.weight,
    entry.archivedAt,
    entry.status,
    entry.captureType,
    entry.savedAt,
    entry.discardedAt,
    entry.reviewExcluded ? 1 : 0,
    entry.sourceApp,
    entry.rawContent,
    entry.fileName,
    entry.mimeType,
    entry.contentHash,
    entry.canonicalUrl,
    entry.duplicateOf,
    entry.fetchStatus,
    entry.fetchError,
    entry.aiStatus,
    entry.aiSummary,
    JSON.stringify(entry.aiTags),
    entry.aiScore,
    entry.aiSuggestion,
    entry.aiReason,
    entry.aiModel,
    entry.aiUpdatedAt,
    entry.aiDuplicateHint,
    entry.nodeId,
    entry.aiNodeSuggestion ? JSON.stringify(entry.aiNodeSuggestion) : null,
    entry.manualEditedAt,
  ];
}

/**
 * SQLite 版的 Repository。
 * 桌面端由 Tauri SQL 提供连接，测试由 Node 自带 SQLite 提供连接。
 * FTS5 只做索引，不挂触发器；写入和删除时手动同步，缺 FTS5 时自动回退 LIKE。
 */
export class SqliteRepository implements Repository {
  private ready: Promise<void> | null = null;
  private ftsAvailable = false;

  constructor(private readonly db: SqlDatabase) {}

  initialize(): Promise<void> {
    this.ready ??= this.createSchema().catch((error: unknown) => {
      // 初始化失败时清掉单飞 promise，允许下次调用重试。
      this.ready = null;
      throw error;
    });
    return this.ready;
  }

  private async createSchema(): Promise<void> {
    for (const statement of SCHEMA) await this.db.execute(statement);

    const columns = await this.db.select<{ name: string }>('PRAGMA table_info(entries)');
    const names = new Set(columns.map((column) => column.name));
    for (const [name, definition] of ENTRY_MIGRATIONS) {
      if (!names.has(name)) {
        await this.db.execute(`ALTER TABLE entries ADD COLUMN ${name} ${definition}`);
        names.add(name);
      }
    }

    // 每次初始化都执行回填；每条 UPDATE 都按行幂等，
    // 崩溃在半迁移状态时，重启后仍能补齐旧数据。
    await this.db.execute(
      "UPDATE entries SET capture_type = CASE source_type WHEN 'link' THEN 'link' WHEN 'file' THEN 'docx' ELSE 'text' END WHERE capture_type = 'text' AND source_type IN ('link', 'file')",
    );
    await this.db.execute(
      'UPDATE entries SET saved_at = COALESCE(saved_at, archived_at, created_at)',
    );
    // raw_content 为 NULL 是"尚未回填"的可靠标记；先据此恢复旧归档条目的回顾排除，
    // 再填 raw_content，保证后续初始化不会重复覆盖用户手动切换的 review_excluded。
    await this.db.execute(
      'UPDATE entries SET review_excluded = 1 WHERE raw_content IS NULL AND archived_at IS NOT NULL',
    );
    await this.db.execute('UPDATE entries SET raw_content = content WHERE raw_content IS NULL');

    for (const statement of INDEXES) await this.db.execute(statement);
    await this.setupFts();
  }

  private async setupFts(): Promise<void> {
    try {
      let tables = await this.db.select<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'entries_fts'",
      );
      if (tables.length) {
        const columns = await this.db.select<{ name: string }>('PRAGMA table_info(entries_fts)');
        if (!columns.some((column) => column.name === 'canonical_url')) {
          // 老开发库建的 FTS 表缺 canonical_url 列，整表重建。
          await this.db.execute('DROP TABLE entries_fts');
          tables = [];
        }
      }
      if (!tables.length) {
        await this.db.execute(
          `CREATE VIRTUAL TABLE entries_fts USING fts5(
            title, content, ai_summary, ai_tags, source_app, source_url, canonical_url, tokenize='trigram'
          )`,
        );
      }
      const counts = await this.db.select<{ entry_count: number; fts_count: number }>(
        'SELECT (SELECT COUNT(*) FROM entries) AS entry_count, (SELECT COUNT(*) FROM entries_fts) AS fts_count',
      );
      if (Number(counts[0]?.entry_count ?? 0) !== Number(counts[0]?.fts_count ?? 0)) {
        // 写入与同步索引之间崩溃会漏行，行数不一致时整表重建自愈。
        await this.rebuildFts();
      }
      this.ftsAvailable = true;
    } catch {
      this.ftsAvailable = false;
    }
  }

  private async rebuildFts(): Promise<void> {
    await this.db.execute('DELETE FROM entries_fts');
    await this.db.execute(
      `INSERT INTO entries_fts (rowid, title, content, ai_summary, ai_tags, source_app, source_url, canonical_url)
       SELECT rowid, title, content, COALESCE(ai_summary, ''), COALESCE(ai_tags, '[]'),
         COALESCE(source_app, ''), COALESCE(source_url, ''), COALESCE(canonical_url, '')
       FROM entries`,
    );
  }

  private async syncFts(entry: Entry): Promise<void> {
    if (!this.ftsAvailable) return;
    try {
      const rows = await this.db.select<{ rowid: number }>(
        'SELECT rowid FROM entries WHERE id = ? LIMIT 1',
        [entry.id],
      );
      const rowid = rows[0]?.rowid;
      if (rowid === undefined) return;
      await this.db.execute('DELETE FROM entries_fts WHERE rowid = ?', [rowid]);
      await this.db.execute(
        `INSERT INTO entries_fts (rowid, title, content, ai_summary, ai_tags, source_app, source_url, canonical_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rowid,
          entry.title,
          entry.content,
          entry.aiSummary ?? '',
          JSON.stringify(entry.aiTags),
          entry.sourceApp ?? '',
          entry.sourceUrl ?? '',
          entry.canonicalUrl ?? '',
        ],
      );
    } catch {
      // 索引同步失败不能让写入跟着失败：本次会话回退 LIKE。
      this.ftsAvailable = false;
    }
  }

  async listEntries(filter: EntryFilter = {}): Promise<Entry[]> {
    await this.initialize();
    if (filter.text?.trim()) return this.searchEntries(filter);
    return (await this.selectRows(filter)).map(rowToEntry);
  }

  private async selectRows(filter: EntryFilter): Promise<EntryRow[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
      params.push(...filter.statuses);
    }
    const limit = filter.limit && filter.limit > 0 ? filter.limit : null;
    const sql = `SELECT * FROM entries${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
      ORDER BY created_at DESC, id DESC${limit ? ' LIMIT ?' : ''}`;
    return this.db.select<EntryRow>(sql, limit ? [...params, limit] : params);
  }

  private async searchEntries(filter: EntryFilter): Promise<Entry[]> {
    const text = filter.text?.trim() ?? '';
    const limit = filter.limit && filter.limit > 0 ? filter.limit : DEFAULT_SEARCH_LIMIT;
    if (this.ftsAvailable && ftsEligible(text)) {
      const query = toFtsQuery(text);
      if (query) {
        try {
          const where = ['entries_fts MATCH ?'];
          const params: unknown[] = [query];
          if (filter.statuses?.length) {
            where.push(`e.status IN (${filter.statuses.map(() => '?').join(', ')})`);
            params.push(...filter.statuses);
          }
          params.push(limit);
          const rows = await this.db.select<EntryRow>(
            `SELECT e.* FROM entries e
             JOIN entries_fts ON entries_fts.rowid = e.rowid
             WHERE ${where.join(' AND ')}
             ORDER BY e.created_at DESC, e.id DESC LIMIT ?`,
            params,
          );
          return rows.map(rowToEntry);
        } catch {
          // FTS5 查询语法或分词失败时回退到 LIKE，不把搜索变成不可用。
        }
      }
    }

    const pattern = likePattern(text);
    const where = [
      `(title LIKE ? ESCAPE '!' OR content LIKE ? ESCAPE '!' OR COALESCE(ai_summary, '') LIKE ? ESCAPE '!'
        OR ai_tags LIKE ? ESCAPE '!' OR COALESCE(source_app, '') LIKE ? ESCAPE '!'
        OR COALESCE(source_url, '') LIKE ? ESCAPE '!' OR COALESCE(canonical_url, '') LIKE ? ESCAPE '!')`,
    ];
    const params: unknown[] = [pattern, pattern, pattern, pattern, pattern, pattern, pattern];
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => '?').join(', ')})`);
      params.push(...filter.statuses);
    }
    params.push(limit);
    const rows = await this.db.select<EntryRow>(
      `SELECT * FROM entries WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
      params,
    );
    return rows.map(rowToEntry);
  }

  async getEntry(id: string): Promise<Entry | null> {
    await this.initialize();
    const rows = await this.db.select<EntryRow>('SELECT * FROM entries WHERE id = ? LIMIT 1', [id]);
    return rows.length ? rowToEntry(rows[0]!) : null;
  }

  async putEntry(entry: Entry): Promise<void> {
    await this.initialize();
    const updates = ENTRY_COLUMNS.filter((column) => column !== 'id')
      .map((column) => `${column} = excluded.${column}`)
      .join(', ');
    await this.db.execute(
      `INSERT INTO entries (${ENTRY_COLUMNS.join(', ')})
       VALUES (${ENTRY_COLUMNS.map(() => '?').join(', ')})
       ON CONFLICT(id) DO UPDATE SET ${updates}`,
      entryValues(entry),
    );
    await this.syncFts(entry);
  }

  async deleteEntry(id: string): Promise<void> {
    await this.initialize();
    if (this.ftsAvailable) {
      try {
        await this.db.execute(
          'DELETE FROM entries_fts WHERE rowid IN (SELECT rowid FROM entries WHERE id = ?)',
          [id],
        );
      } catch {
        // 索引清理失败不能挡住删除：本次会话回退 LIKE。
        this.ftsAvailable = false;
      }
    }
    await this.db.execute('DELETE FROM reviews WHERE entry_id = ?', [id]);
    await this.db.execute('DELETE FROM entries WHERE id = ?', [id]);
  }

  async listNodes(): Promise<Node[]> {
    await this.initialize();
    const rows = await this.db.select<NodeRow>(
      'SELECT * FROM nodes ORDER BY sort_order ASC, created_at ASC, id ASC',
    );
    return rows.map(rowToNode);
  }

  async getNode(id: string): Promise<Node | null> {
    await this.initialize();
    const rows = await this.db.select<NodeRow>('SELECT * FROM nodes WHERE id = ? LIMIT 1', [id]);
    return rows.length ? rowToNode(rows[0]!) : null;
  }

  async putNode(node: Node): Promise<void> {
    await this.initialize();
    await this.db.execute(
      `INSERT INTO nodes (id, parent_id, name, sort_order, origin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         parent_id = excluded.parent_id,
         name = excluded.name,
         sort_order = excluded.sort_order,
         origin = excluded.origin,
         updated_at = excluded.updated_at`,
      [
        node.id,
        node.parentId,
        node.name,
        node.sortOrder,
        node.origin,
        node.createdAt,
        node.updatedAt,
      ],
    );
  }

  async deleteNode(id: string): Promise<void> {
    await this.initialize();
    await this.db.execute('DELETE FROM nodes WHERE id = ?', [id]);
  }

  // 知识树只展示档案：只统计/返回 status === 'archived' 的条目。
  async countEntriesByNode(): Promise<Map<string, number>> {
    await this.initialize();
    const rows = await this.db.select<{ node_id: string; count: number }>(
      `SELECT node_id, COUNT(*) AS count FROM entries
       WHERE status = 'archived' AND node_id IS NOT NULL GROUP BY node_id`,
    );
    return new Map(rows.map((row) => [String(row.node_id), Number(row.count)]));
  }

  // 知识树只展示档案：只统计/返回 status === 'archived' 的条目。
  async listEntriesByNode(nodeId: string | null): Promise<Entry[]> {
    await this.initialize();
    const rows =
      nodeId === null
        ? await this.db.select<EntryRow>(
            `SELECT * FROM entries WHERE status = 'archived' AND node_id IS NULL
             ORDER BY saved_at DESC, id DESC`,
          )
        : await this.db.select<EntryRow>(
            `SELECT * FROM entries WHERE status = 'archived' AND node_id = ?
             ORDER BY saved_at DESC, id DESC`,
            [nodeId],
          );
    return rows.map(rowToEntry);
  }

  async listReviews(date: string): Promise<Review[]> {
    await this.initialize();
    const rows = await this.db.select<ReviewRow>('SELECT * FROM reviews WHERE review_date = ?', [
      date,
    ]);
    return rows.map(rowToReview);
  }

  async getReview(id: string): Promise<Review | null> {
    await this.initialize();
    const rows = await this.db.select<ReviewRow>('SELECT * FROM reviews WHERE id = ? LIMIT 1', [
      id,
    ]);
    return rows.length ? rowToReview(rows[0]!) : null;
  }

  async putReview(review: Review): Promise<void> {
    await this.initialize();
    await this.db.execute(
      `INSERT INTO reviews (id, entry_id, review_date, status, created_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         entry_id = excluded.entry_id,
         review_date = excluded.review_date,
         status = excluded.status,
         created_at = excluded.created_at,
         completed_at = excluded.completed_at`,
      [
        review.id,
        review.entryId,
        review.reviewDate,
        review.status,
        review.createdAt,
        review.completedAt,
      ],
    );
  }

  async getSettings(): Promise<Settings | null> {
    await this.initialize();
    const rows = await this.db.select<SettingsRow>(
      'SELECT value FROM settings WHERE key = ? LIMIT 1',
      [SETTINGS_KEY],
    );
    if (!rows.length) return null;
    try {
      return JSON.parse(String(rows[0]!.value)) as Settings;
    } catch {
      return null;
    }
  }

  async putSettings(settings: Settings): Promise<void> {
    await this.initialize();
    await this.db.execute(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [SETTINGS_KEY, JSON.stringify(settings)],
    );
  }
}
