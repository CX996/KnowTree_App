export type EntryStatusDTO = 'inbox' | 'archived' | 'discarded';
export type EntrySourceTypeDTO = 'text' | 'link' | 'file';
export type CaptureTypeDTO = 'text' | 'link' | 'image' | 'pdf' | 'docx';
export type AiStatusValueDTO = 'none' | 'pending' | 'done' | 'error' | 'mock';
export type AiSuggestionDTO = 'archive' | 'review' | 'discard' | 'unsure';
export type NodeOriginDTO = 'manual' | 'ai';

export interface NodeDTO {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  origin: NodeOriginDTO;
  entryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NodeListDTO {
  nodes: NodeDTO[];
  unclassifiedCount: number;
}

export interface AiNodeSuggestionDTO {
  path: string[];
  confidence: number;
  reason: string;
}

export interface EntrySummaryDTO {
  id: string;
  title: string;
  summary: string | null;
  tags: string[];
  status: EntryStatusDTO;
  nodeId: string | null;
  sourceUrl: string | null;
  sourceType: EntrySourceTypeDTO;
  savedAt: string;
  updatedAt: string;
}

export interface EntryDTO extends EntrySummaryDTO {
  content: string;
  previewHtml: string | null;
  captureType: CaptureTypeDTO;
  aiStatus: AiStatusValueDTO;
  aiScore: number | null;
  aiSuggestion: AiSuggestionDTO | null;
  aiReason: string | null;
  aiNodeSuggestion: AiNodeSuggestionDTO | null;
  archivedAt: string | null;
  reviewExcluded: boolean;
}

export interface EntryFilterDTO {
  status?: EntryStatusDTO;
  /** 省略 = 全部；null = 未归类；字符串 = 指定节点。 */
  nodeId?: string | null;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface AiStatusDTO {
  configured: boolean;
  model: string;
  baseUrl: string;
  mode: 'real' | 'mock';
}

export interface AiEnrichInputDTO {
  title: string;
  text: string;
  sourceType: EntrySourceTypeDTO;
  tree: string[];
}

export interface AiEnrichmentDTO {
  summary: string;
  tags: string[];
  valueScore: number;
  suggestedAction: AiSuggestionDTO;
  reason: string;
  duplicateHint: string | null;
  node: AiNodeSuggestionDTO | null;
}
