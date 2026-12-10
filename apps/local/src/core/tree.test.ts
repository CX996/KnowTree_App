import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../storage/memory';
import { makeEntry } from '../test/factories';
import { TreeService } from './tree';

function setup(): { repo: MemoryRepository; tree: TreeService } {
  const repo = new MemoryRepository();
  let sequence = 0;
  const tree = new TreeService(
    repo,
    () => new Date('2026-12-10T00:00:00.000Z'),
    () => `node-${++sequence}`,
  );
  return { repo, tree };
}

describe('TreeService', () => {
  it('创建最多 3 级节点，拒绝第 4 级和同级重名', async () => {
    const { tree } = setup();
    const tech = await tree.create({ name: ' 技术 ', parentId: null });
    expect(tech.name).toBe('技术');
    expect(tech.origin).toBe('manual');

    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const control = await tree.create({ name: '控制', parentId: robot.id });
    expect((await tree.listNodes()).map((node) => node.name)).toEqual(['技术', '机器人', '控制']);

    await expect(
      tree.create({ name: '第四级', parentId: control.id }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      tree.create({ name: '技术', parentId: null }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      tree.create({ name: 'AI', parentId: null }),
    ).resolves.toMatchObject({ name: 'AI' });
    await expect(
      tree.create({ name: 'ai', parentId: null }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('重命名与移动，禁止移到自身或后代，禁止超过 3 级', async () => {
    const { tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    const reading = await tree.create({ name: '阅读', parentId: null });
    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const control = await tree.create({ name: '控制', parentId: robot.id });

    const renamed = await tree.rename(robot.id, '智能机器人');
    expect(renamed.name).toBe('智能机器人');

    await expect(tree.move(tech.id, control.id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(tree.move(tech.id, reading.id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(tree.move(robot.id, robot.id)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(tree.move(robot.id, reading.id)).resolves.toMatchObject({
      parentId: reading.id,
    });
    await expect(tree.move('missing', null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('删除节点：有子节点先拦下；有条目时移到父节点或未归类', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const fallback = await tree.create({ name: '待整理', parentId: null });

    await expect(tree.remove(tech.id)).rejects.toMatchObject({ code: 'CONFLICT' });

    await repo.putEntry(makeEntry({ id: 'a', status: 'archived', nodeId: robot.id }));
    await repo.putEntry(makeEntry({ id: 'b', status: 'archived', nodeId: robot.id }));
    await tree.remove(robot.id, { moveEntriesTo: null });
    expect((await repo.getEntry('a'))?.nodeId).toBeNull();
    expect((await repo.getEntry('b'))?.nodeId).toBeNull();
    expect(await repo.getNode(robot.id)).toBeNull();

    const other = await tree.create({ name: '控制', parentId: tech.id });
    await repo.putEntry(makeEntry({ id: 'c', status: 'archived', nodeId: other.id }));
    await tree.remove(other.id, { moveEntriesTo: fallback.id });
    expect((await repo.getEntry('c'))?.nodeId).toBe(fallback.id);
  });

  it('ensurePath 复用已有节点，缺失时以 AI 来源创建', async () => {
    const { tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    await tree.create({ name: '机器人', parentId: tech.id });

    const control = await tree.ensurePath(['技术', '机器人', '控制']);
    expect(control.name).toBe('控制');
    expect(control.origin).toBe('ai');

    const again = await tree.ensurePath(['技术', '机器人', '控制']);
    expect(again.id).toBe(control.id);
    expect(await tree.listNodes()).toHaveLength(3);
    expect(await tree.pathOf(control.id)).toEqual(['技术', '机器人', '控制']);
  });

  it('条目归类只接受已存档条目，重复归类是幂等的', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    await repo.putEntry(makeEntry({ id: 'inbox' }));
    await repo.putEntry(makeEntry({ id: 'archived', status: 'archived' }));

    await expect(tree.assignEntry('inbox', tech.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(tree.assignEntry('archived', 'missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const first = await tree.assignEntry('archived', tech.id);
    expect(first.nodeId).toBe(tech.id);
    const second = await tree.assignEntry('archived', tech.id);
    expect(second.updatedAt).toBe(first.updatedAt);
    expect((await tree.assignEntry('archived', null)).nodeId).toBeNull();
  });

  it('统计节点条目、未归类和待确认建议，并给出合法移动目标', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    const robot = await tree.create({ name: '机器人', parentId: tech.id });
    const control = await tree.create({ name: '控制', parentId: robot.id });
    const reading = await tree.create({ name: '阅读', parentId: null });

    await repo.putEntry(makeEntry({ id: 'a', status: 'archived', nodeId: robot.id }));
    await repo.putEntry(makeEntry({ id: 'b', status: 'archived', nodeId: null }));
    await repo.putEntry(
      makeEntry({
        id: 'c',
        status: 'archived',
        nodeId: null,
        aiNodeSuggestion: { path: ['技术'], confidence: 0.8, reason: '同主题' },
      }),
    );
    await repo.putEntry(makeEntry({ id: 'd', status: 'inbox', nodeId: robot.id }));

    const listing = await tree.list();
    expect(listing.entryCounts.get(robot.id)).toBe(1);
    expect(listing.unclassifiedCount).toBe(2);
    expect(listing.pendingCount).toBe(1);

    expect((await tree.moveTargets(tech.id)).map((node) => node.id)).toEqual([reading.id]);
    expect(await tree.listPaths()).toEqual(
      expect.arrayContaining(['技术', '技术 / 机器人', '技术 / 机器人 / 控制', '阅读']),
    );
    expect(await tree.listEntries(robot.id)).toHaveLength(1);
    expect(control.id).not.toBe(robot.id);
  });

  it('删除节点时清理非归档条目的节点引用', async () => {
    const { repo, tree } = setup();
    const tech = await tree.create({ name: '技术', parentId: null });
    await repo.putEntry(makeEntry({ id: 'draft', status: 'inbox', nodeId: tech.id }));

    await tree.remove(tech.id, { moveEntriesTo: null });

    expect((await repo.getEntry('draft'))?.nodeId).toBeNull();
    expect(await repo.getNode(tech.id)).toBeNull();
  });
});
