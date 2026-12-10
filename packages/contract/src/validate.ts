import { KnowTreeError } from './errors.js';

export const NODE_NAME_MAX = 20;
export const NODE_PATH_MAX = 3;

export function normalizeNodeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** 用户输入的节点名：1–20 个字符，不能包含路径分隔符。 */
export function assertNodeName(value: string): string {
  const name = normalizeNodeName(value);
  const length = Array.from(name).length;
  if (length < 1 || length > NODE_NAME_MAX || name.includes('/')) {
    throw new KnowTreeError(
      'VALIDATION_FAILED',
      `节点名称需要 1–${NODE_NAME_MAX} 个字符，且不能包含“/”`,
      { fields: { name: `请输入 1–${NODE_NAME_MAX} 个字符，不能包含“/”` } },
    );
  }
  return name;
}

/** AI 返回的路径：任何不合法都视为整条 AI 响应无效。 */
export function assertNodePath(path: readonly string[]): string[] {
  if (path.length < 1 || path.length > NODE_PATH_MAX) {
    throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
  }
  return path.map((segment) => {
    try {
      return assertNodeName(segment);
    } catch {
      throw new KnowTreeError('AI_INVALID_RESPONSE', 'AI 返回的节点路径无效');
    }
  });
}
