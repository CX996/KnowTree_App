import assert from 'node:assert/strict';
import test from 'node:test';
import { CATEGORY_MAX_DEPTH, parentChainProblem } from '../src/services/categories.js';

test('三级分类允许，第四级拒绝', () => {
  assert.equal(CATEGORY_MAX_DEPTH, 3);
  assert.equal(parentChainProblem(0, false), 'missing');
  assert.equal(parentChainProblem(1, false), null);
  assert.equal(parentChainProblem(2, false), null);
  assert.equal(parentChainProblem(3, false), 'depth');
  assert.equal(parentChainProblem(4, false), 'depth');
});

test('父链包含自身时优先返回循环错误', () => {
  assert.equal(parentChainProblem(2, true), 'cycle');
  assert.equal(parentChainProblem(0, true), 'missing');
});
