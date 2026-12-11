import type { Entry, Node, Review, ReviewStatus, Settings } from '../core/types';

export function makeEntry(overrides: Partial<Entry> = {}): Entry {
  const createdAt = overrides.createdAt ?? '2026-11-18T08:00:00.000Z';
  return {
    id: 'entry-1',
    title: '测试条目',
    content: '测试正文',
    previewHtml: null,
    sourceUrl: null,
    sourceType: 'text',
    status: 'inbox',
    captureType: 'text',
    savedAt: createdAt,
    discardedAt: null,
    reviewExcluded: false,
    sourceApp: null,
    rawContent: '测试正文',
    fileName: null,
    mimeType: null,
    contentHash: null,
    canonicalUrl: null,
    duplicateOf: null,
    fetchStatus: 'none',
    fetchError: null,
    aiStatus: 'none',
    aiSummary: null,
    aiTags: [],
    aiScore: null,
    aiSuggestion: null,
    aiReason: null,
    aiModel: null,
    aiUpdatedAt: null,
    aiDuplicateHint: null,
    nodeId: null,
    aiNodeSuggestion: null,
    manualEditedAt: null,
    createdAt,
    updatedAt: createdAt,
    lastServedAt: null,
    lastCompletedAt: null,
    reviewCount: 0,
    weight: 1,
    archivedAt: null,
    ...overrides,
  };
}

export function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: 'review-1',
    entryId: 'entry-1',
    reviewDate: '2026-11-18',
    status: 'pending' as ReviewStatus,
    createdAt: '2026-11-18T08:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

export function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    dailyCount: 3,
    notificationTime: '20:00',
    notificationsEnabled: false,
    lastGeneratedDate: null,
    aiEnabled: true,
    aiConsentAt: null,
    aiLastError: null,
    updateUrl: '',
    ...overrides,
  };
}

export function makeNode(overrides: Partial<Node> = {}): Node {
  const createdAt = overrides.createdAt ?? '2026-11-18T08:00:00.000Z';
  return {
    id: 'node-1',
    parentId: null,
    name: '测试节点',
    sortOrder: 0,
    origin: 'manual',
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}
