import { describe, expect, it } from 'vitest';
import { KnowTreeError, runContractSuite } from '@knowtree/contract';
import type { AiEnrichmentDTO, AiStatusDTO } from '@knowtree/contract';
import { AiError } from '../core/ai';
import { KnowTreeService } from '../core/service';
import { TreeService } from '../core/tree';
import { MemoryRepository } from '../storage/memory';
import { createLocalApi, type LocalAiPort } from './local-api';

async function createHarness(aiOverride?: LocalAiPort) {
  const repo = new MemoryRepository();
  let tick = 0;
  const clock = () =>
    new Date(Date.parse('2026-12-10T00:00:00.000Z') + tick++ * 1_000);
  const service = new KnowTreeService(repo, clock, () => 0.5, () => crypto.randomUUID());
  const tree = new TreeService(repo, clock, () => crypto.randomUUID());
  const enrichment: AiEnrichmentDTO = {
    summary: '摘要',
    tags: ['测试'],
    valueScore: 0.5,
    suggestedAction: 'review',
    reason: '契约测试',
    duplicateHint: null,
    node: null,
  };
  const status: AiStatusDTO = {
    configured: false,
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
    mode: 'mock',
  };
  const ai: LocalAiPort = aiOverride ?? {
    async status() {
      return status;
    },
    async enrich() {
      return enrichment;
    },
  };
  const api = createLocalApi({ service, tree, ai });

  return {
    api,
    async seedEntry(input: {
      title: string;
      status: 'inbox' | 'archived' | 'discarded';
      nodeId?: string | null;
    }): Promise<string> {
      const entry = await service.capture({
        title: input.title,
        content: `${input.title} 的正文`,
      });
      if (input.status === 'archived') {
        await service.archiveEntry(entry.id);
        if (input.nodeId !== undefined) {
          await tree.assignEntry(entry.id, input.nodeId);
        }
      } else if (input.status === 'discarded') {
        await service.discardEntry(entry.id);
      }
      return entry.id;
    },
  };
}

describe('KnowTreeApi 本地适配器契约', () => {
  runContractSuite(createHarness, (name, run) => {
    it(name, run);
  });
});

describe('本地 AI 端口错误映射', () => {
  it('把 AiError 转换为可重试的 KnowTreeError', async () => {
    const ai: LocalAiPort = {
      async status() {
        throw new AiError('AI_TIMEOUT', 'AI 请求超时', 504);
      },
      async enrich() {
        throw new AiError('AI_TIMEOUT', 'AI 请求超时', 504);
      },
    };
    const { api } = await createHarness(ai);

    await expect(api.ai.status()).rejects.toBeInstanceOf(KnowTreeError);
    await expect(api.ai.status()).rejects.toMatchObject({
      code: 'AI_TIMEOUT',
      retryable: true,
    });
  });
});
