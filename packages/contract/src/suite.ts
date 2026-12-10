import type { KnowTreeApi } from './api.js';
import { KnowTreeError, type KnowTreeErrorCode } from './errors.js';
import type {
  AiEnrichmentDTO,
  EntryDTO,
  EntrySummaryDTO,
} from './types.js';

export interface ContractSeedEntry {
  title: string;
  status: 'inbox' | 'archived' | 'discarded';
  nodeId?: string | null;
}

export interface ContractHarness {
  api: KnowTreeApi;
  /** 契约没有 capture/archive 写接口，用例通过宿主自己的入口造数据。 */
  seedEntry(input: ContractSeedEntry): Promise<string>;
}

export interface ContractCase {
  name: string;
  run(harness: ContractHarness): Promise<void>;
}

function fail(message: string): never {
  throw new Error(message);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) fail(message);
}

function equal(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${label}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

async function expectCode(
  run: () => Promise<unknown>,
  code: KnowTreeErrorCode,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof KnowTreeError) {
      assert(error.code === code, `期望 ${code}，实际 ${error.code}`);
      return;
    }
    const record = error as { code?: unknown };
    assert(record?.code === code, `期望 ${code}，实际 ${JSON.stringify(error)}`);
    return;
  }
  fail(`期望抛出 ${code}，实际成功`);
}

function ids(entries: EntrySummaryDTO[]): string[] {
  return entries.map((entry) => entry.id);
}

export function contractCases(): ContractCase[] {
  return [
    {
      name: '空树与空条目',
      async run({ api }) {
        equal(await api.nodes.list(), { nodes: [], unclassifiedCount: 0 }, '空节点列表');
        equal(await api.entries.list({ status: 'archived' }), [], '空档案列表');
      },
    },
    {
      name: '节点 CRUD、同级重名与 3 级限制',
      async run({ api }) {
        const tech = await api.nodes.create({ name: '技术', parentId: null });
        const robot = await api.nodes.create({ name: '机器人', parentId: tech.id });
        const control = await api.nodes.create({ name: '控制', parentId: robot.id });

        const listed = await api.nodes.list();
        equal(listed.nodes.map((node) => node.name), ['技术', '机器人', '控制'], '节点顺序');
        equal(
          listed.nodes.map((node) => node.entryCount),
          [0, 0, 0],
          '空节点计数',
        );
        equal(listed.unclassifiedCount, 0, '未归类计数');

        await expectCode(
          () => api.nodes.create({ name: '第四级', parentId: control.id }),
          'VALIDATION_FAILED',
        );
        await expectCode(
          () => api.nodes.create({ name: '技术', parentId: null }),
          'CONFLICT',
        );
        await expectCode(
          () => api.nodes.create({ name: '   ', parentId: null }),
          'VALIDATION_FAILED',
        );

        const renamed = await api.nodes.rename(robot.id, '智能机器人');
        assert(renamed.name === '智能机器人', '重命名没有生效');

        const moved = await api.nodes.move(control.id, null);
        assert(moved.parentId === null, '移动没有生效');
        await expectCode(() => api.nodes.move(tech.id, robot.id), 'VALIDATION_FAILED');
        await api.nodes.remove(control.id);
        equal(
          (await api.nodes.list()).nodes.map((node) => node.name),
          ['技术', '智能机器人'],
          '删除叶子节点',
        );
      },
    },
    {
      name: '删除节点前先处理子节点，条目按选择迁移',
      async run({ api, seedEntry }) {
        const root = await api.nodes.create({ name: '技术', parentId: null });
        const child = await api.nodes.create({ name: '机器人', parentId: root.id });
        const entryId = await seedEntry({
          title: '焊接机器人',
          status: 'archived',
          nodeId: child.id,
        });

        const listing = await api.nodes.list();
        equal(
          listing.nodes.find((node) => node.id === child.id)?.entryCount,
          1,
          '节点直接条目计数',
        );

        await expectCode(() => api.nodes.remove(root.id), 'CONFLICT');
        await api.nodes.remove(child.id, { moveEntriesTo: null });
        const entry = await api.entries.get(entryId);
        assert(entry.nodeId === null, '删除节点后条目应回到未归类');
      },
    },
    {
      name: '条目筛选、分页与归档状态',
      async run({ api, seedEntry }) {
        const tech = await api.nodes.create({ name: '技术', parentId: null });
        const child = await api.nodes.create({ name: '机器人', parentId: tech.id });
        const robotId = await seedEntry({
          title: '焊接机器人方案',
          status: 'archived',
          nodeId: tech.id,
        });
        const controlId = await seedEntry({
          title: '控制手册',
          status: 'archived',
          nodeId: child.id,
        });
        const looseId = await seedEntry({
          title: '随手记',
          status: 'archived',
          nodeId: null,
        });
        const inboxId = await seedEntry({
          title: '收件箱草稿',
          status: 'inbox',
          nodeId: null,
        });

        equal(ids(await api.entries.list({ status: 'archived' })).sort(), [
          robotId,
          controlId,
          looseId,
        ].sort(), '全部档案');
        equal(
          ids(await api.entries.list({ status: 'archived', nodeId: tech.id })),
          [robotId],
          '按节点过滤',
        );
        equal(
          ids(await api.entries.list({ status: 'archived', nodeId: null })),
          [looseId],
          '未归类过滤',
        );
        equal(
          ids(await api.entries.list({ status: 'archived', nodeId: undefined })).sort(),
          [robotId, controlId, looseId].sort(),
          'nodeId 为 undefined 时不按节点过滤',
        );
        equal(
          ids(await api.entries.list({ status: 'archived', query: '焊接' })),
          [robotId],
          '关键字过滤',
        );
        equal(ids(await api.entries.list({ status: 'inbox' })), [inboxId], '状态过滤');

        const first = await api.entries.list({ status: 'archived', limit: 1, offset: 0 });
        const second = await api.entries.list({ status: 'archived', limit: 1, offset: 1 });
        equal(first.length, 1, 'limit 生效');
        equal(second.length, 1, 'offset 生效');
        assert(first[0]?.id !== second[0]?.id, '分页不应重复同一条');

        const listing = await api.nodes.list();
        equal(listing.unclassifiedCount, 1, '未归类计数');
        equal(
          listing.nodes.find((node) => node.id === tech.id)?.entryCount,
          1,
          '技术节点直接计数',
        );
      },
    },
    {
      name: '条目归类：只接受已归档，缺失资源返回 NOT_FOUND',
      async run({ api, seedEntry }) {
        const node = await api.nodes.create({ name: '技术', parentId: null });
        const entryId = await seedEntry({
          title: '已归档',
          status: 'archived',
          nodeId: null,
        });

        const assigned = await api.entries.assignNode(entryId, node.id);
        assert(assigned.nodeId === node.id, '归类没有返回 nodeId');
        assert((await api.entries.get(entryId)).nodeId === node.id, '归类没有持久化');

        await expectCode(() => api.entries.assignNode(entryId, 'missing'), 'NOT_FOUND');
        const inboxId = await seedEntry({ title: '未归档', status: 'inbox' });
        await expectCode(() => api.entries.assignNode(inboxId, node.id), 'CONFLICT');
        await expectCode(() => api.entries.assignNode('missing', node.id), 'NOT_FOUND');

        const cleared = await api.entries.assignNode(entryId, null);
        assert(cleared.nodeId === null, '取消归类没有生效');

        await expectCode(() => api.entries.get('missing'), 'NOT_FOUND');
        await expectCode(() => api.nodes.rename('missing', 'x'), 'NOT_FOUND');
        await expectCode(() => api.nodes.move('missing', null), 'NOT_FOUND');
        await expectCode(() => api.nodes.remove('missing'), 'NOT_FOUND');
      },
    },
    {
      name: 'AI 状态与建议结构，建议不自动落树',
      async run({ api, seedEntry }) {
        const status = await api.ai.status();
        assert(typeof status.configured === 'boolean', 'configured 应为布尔值');
        assert(typeof status.model === 'string' && status.model.length > 0, 'model 不能为空');
        assert(typeof status.baseUrl === 'string', 'baseUrl 应为字符串');
        assert(status.mode === 'real' || status.mode === 'mock', 'mode 无效');

        const entryId = await seedEntry({
          title: 'AI 整理目标',
          status: 'archived',
          nodeId: null,
        });
        const result: AiEnrichmentDTO = await api.ai.enrich({
          title: 'AI 整理目标',
          text: '正文',
          sourceType: 'text',
          tree: ['技术'],
        });
        assert(typeof result.summary === 'string', 'summary 应为字符串');
        assert(Array.isArray(result.tags), 'tags 应为数组');
        assert(
          result.valueScore >= 0 && result.valueScore <= 1,
          'valueScore 应在 0–1',
        );
        assert(
          ['archive', 'review', 'discard', 'unsure'].includes(result.suggestedAction),
          'suggestedAction 无效',
        );
        assert(typeof result.reason === 'string', 'reason 应为字符串');
        if (result.node) {
          assert(result.node.path.length >= 1 && result.node.path.length <= 3, '节点路径应为 1–3 段');
        }
        const stored: EntryDTO = await api.entries.get(entryId);
        assert(stored.nodeId === null, 'AI 建议不能自动写入 nodeId');
      },
    },
  ];
}

/** 让 Vitest / node:test 共用同一套用例，宿主只负责注册。 */
export function runContractSuite(
  createHarness: () => Promise<ContractHarness>,
  register: (name: string, run: () => Promise<void>) => void,
): void {
  for (const testCase of contractCases()) {
    register(testCase.name, async () => {
      await testCase.run(await createHarness());
    });
  }
}
