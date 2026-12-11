import type { AiNodeSuggestionDTO } from '@knowtree/contract';

export type EntrySourceType = 'text' | 'link' | 'file';
export type EntryStatus = 'inbox' | 'archived' | 'discarded';
export type CaptureType = 'text' | 'link' | 'image' | 'pdf' | 'docx';
export type FetchStatus = 'none' | 'pending' | 'done' | 'error';
export type AiStatus = 'none' | 'pending' | 'done' | 'error' | 'mock';
export type AiSuggestion = 'archive' | 'review' | 'discard' | 'unsure';
export type ReviewStatus = 'pending' | 'done' | 'skipped';

export type AiNodeSuggestion = AiNodeSuggestionDTO;

export interface Node {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  origin: 'manual' | 'ai';
  createdAt: string;
  updatedAt: string;
}

export interface Entry {
  id: string;
  title: string;
  content: string;
  previewHtml: string | null;
  sourceUrl: string | null;
  sourceType: EntrySourceType;
  status: EntryStatus;
  captureType: CaptureType;
  savedAt: string;
  discardedAt: string | null;
  reviewExcluded: boolean;
  sourceApp: string | null;
  rawContent: string | null;
  fileName: string | null;
  mimeType: string | null;
  contentHash: string | null;
  canonicalUrl: string | null;
  duplicateOf: string | null;
  fetchStatus: FetchStatus;
  fetchError: string | null;
  aiStatus: AiStatus;
  aiSummary: string | null;
  aiTags: string[];
  aiScore: number | null;
  aiSuggestion: AiSuggestion | null;
  aiReason: string | null;
  aiModel: string | null;
  aiUpdatedAt: string | null;
  aiDuplicateHint: string | null;
  nodeId: string | null;
  aiNodeSuggestion: AiNodeSuggestion | null;
  manualEditedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastServedAt: string | null;
  lastCompletedAt: string | null;
  reviewCount: number;
  weight: number;
  archivedAt: string | null;
}

export interface Review {
  id: string;
  entryId: string;
  reviewDate: string;
  status: ReviewStatus;
  createdAt: string;
  completedAt: string | null;
}

export interface Settings {
  dailyCount: number;
  notificationTime: string;
  notificationsEnabled: boolean;
  lastGeneratedDate: string | null;
  aiEnabled: boolean;
  aiConsentAt: string | null;
  aiLastError: string | null;
  /** 内网升级清单地址；留空表示不检查更新。 */
  updateUrl: string;
}

export interface CaptureInput {
  title?: string;
  content: string;
  sourceUrl?: string | null;
  sourceType?: EntrySourceType;
  sourceApp?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  /** HTML 文件导入时保留原始页面，用于详情页快照。 */
  previewHtml?: string | null;
}

export interface ReviewView {
  review: Review;
  entry: Entry;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  total: number;
  nodesImported: number;
  nodesSkipped: number;
}

export interface Stats {
  total: number;
  inbox: number;
  archived: number;
  discarded: number;
  reviewedToday: number;
  dueToday: number;
}
