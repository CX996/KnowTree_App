import type {
  AiEnrichInputDTO,
  AiEnrichmentDTO,
  AiStatusDTO,
  EntryDTO,
  EntryFilterDTO,
  EntrySummaryDTO,
  NodeDTO,
  NodeListDTO,
} from './types.js';

export interface KnowTreeApi {
  nodes: {
    list(): Promise<NodeListDTO>;
    create(input: { name: string; parentId: string | null }): Promise<NodeDTO>;
    rename(id: string, name: string): Promise<NodeDTO>;
    move(id: string, parentId: string | null): Promise<NodeDTO>;
    remove(id: string, options?: { moveEntriesTo?: string | null }): Promise<void>;
  };
  entries: {
    list(filter: EntryFilterDTO): Promise<EntrySummaryDTO[]>;
    get(id: string): Promise<EntryDTO>;
    assignNode(id: string, nodeId: string | null): Promise<EntryDTO>;
  };
  ai: {
    status(): Promise<AiStatusDTO>;
    enrich(input: AiEnrichInputDTO): Promise<AiEnrichmentDTO>;
  };
}
