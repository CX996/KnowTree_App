import { KnowTreeError, isKnowTreeError, toKnowTreeError } from '@knowtree/contract';
import type {
  AiEnrichInputDTO,
  AiEnrichmentDTO,
  AiStatusDTO,
  EntryDTO,
  EntryFilterDTO,
  EntrySummaryDTO,
  KnowTreeApi,
  KnowTreeErrorCode,
  NodeDTO,
} from '@knowtree/contract';
import type { KnowTreeService } from '../core/service';
import type { TreeService } from '../core/tree';
import type { Entry, Node } from '../core/types';

export interface LocalAiPort {
  status(): Promise<AiStatusDTO>;
  enrich(input: AiEnrichInputDTO): Promise<AiEnrichmentDTO>;
}

export interface LocalApiDeps {
  service: Pick<KnowTreeService, 'getEntry' | 'queryEntries'>;
  tree: Pick<
    TreeService,
    'list' | 'create' | 'rename' | 'move' | 'remove' | 'assignEntry'
  >;
  ai: LocalAiPort;
}

function toNode(node: Node, entryCount: number): NodeDTO {
  return {
    id: node.id,
    parentId: node.parentId,
    name: node.name,
    sortOrder: node.sortOrder,
    origin: node.origin,
    entryCount,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
  };
}

function toSummary(entry: Entry): EntrySummaryDTO {
  return {
    id: entry.id,
    title: entry.title,
    summary: entry.aiSummary,
    tags: [...entry.aiTags],
    status: entry.status,
    nodeId: entry.nodeId,
    sourceUrl: entry.sourceUrl,
    sourceType: entry.sourceType,
    savedAt: entry.savedAt,
    updatedAt: entry.updatedAt,
  };
}

function toEntry(entry: Entry): EntryDTO {
  return {
    ...toSummary(entry),
    content: entry.content,
    previewHtml: entry.previewHtml,
    captureType: entry.captureType,
    aiStatus: entry.aiStatus,
    aiScore: entry.aiScore,
    aiSuggestion: entry.aiSuggestion,
    aiReason: entry.aiReason,
    aiNodeSuggestion: entry.aiNodeSuggestion,
    archivedAt: entry.archivedAt,
    reviewExcluded: entry.reviewExcluded,
  };
}

const AI_ERROR_CODES: readonly KnowTreeErrorCode[] = [
  'AI_NOT_CONFIGURED',
  'AI_TIMEOUT',
  'AI_INVALID_RESPONSE',
  'AI_REQUEST_FAILED',
];

async function callAi<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (isKnowTreeError(error)) throw error;
    const record = error as { code?: unknown; message?: unknown };
    if (
      typeof record?.code === 'string' &&
      AI_ERROR_CODES.includes(record.code as KnowTreeErrorCode)
    ) {
      throw new KnowTreeError(
        record.code as KnowTreeErrorCode,
        typeof record.message === 'string' ? record.message : 'AI 服务暂时不可用',
      );
    }
    throw toKnowTreeError(error);
  }
}

export function createLocalApi(deps: LocalApiDeps): KnowTreeApi {
  async function withCount(node: Node): Promise<NodeDTO> {
    const listing = await deps.tree.list();
    return toNode(node, listing.entryCounts.get(node.id) ?? 0);
  }

  return {
    nodes: {
      async list() {
        const listing = await deps.tree.list();
        return {
          nodes: listing.nodes.map((node) =>
            toNode(node, listing.entryCounts.get(node.id) ?? 0),
          ),
          unclassifiedCount: listing.unclassifiedCount,
        };
      },
      async create(input) {
        return withCount(await deps.tree.create(input));
      },
      async rename(id, name) {
        return withCount(await deps.tree.rename(id, name));
      },
      async move(id, parentId) {
        return withCount(await deps.tree.move(id, parentId));
      },
      async remove(id, options) {
        await deps.tree.remove(id, options);
      },
    },
    entries: {
      async list(filter: EntryFilterDTO) {
        return (await deps.service.queryEntries(filter)).map(toSummary);
      },
      async get(id) {
        const entry = await deps.service.getEntry(id);
        if (!entry) throw new KnowTreeError('NOT_FOUND', '条目不存在');
        return toEntry(entry);
      },
      async assignNode(id, nodeId) {
        return toEntry(await deps.tree.assignEntry(id, nodeId));
      },
    },
    ai: {
      status() {
        return callAi(() => deps.ai.status());
      },
      enrich(input) {
        return callAi(() => deps.ai.enrich(input));
      },
    },
  };
}
