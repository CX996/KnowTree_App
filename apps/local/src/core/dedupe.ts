import type { Entry } from './types';

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'spm',
  'share_token',
]);

export function canonicalizeUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  url.hash = '';
  url.username = '';
  url.password = '';
  url.hostname = url.hostname.toLowerCase();
  if (url.protocol === 'https:' && url.port === '443') url.port = '';
  if (url.protocol === 'http:' && url.port === '80') url.port = '';

  const params = [...url.searchParams.entries()]
    .filter(([key]) => {
      const name = key.toLowerCase();
      return !name.startsWith('utm_') && !TRACKING_PARAMS.has(name);
    })
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));

  url.search = '';
  for (const [key, value] of params) url.searchParams.append(key, value);
  return url.toString();
}

export async function contentHash(text: string): Promise<string> {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export interface DuplicateSignature {
  canonicalUrl: string | null;
  contentHash: string | null;
}

export function findDuplicateId(
  entries: Entry[],
  signature: DuplicateSignature,
  excludeId?: string,
): string | null {
  const eligible = entries.filter(
    (entry) => entry.status !== 'discarded' && entry.id !== excludeId,
  );

  let candidates: Entry[] = [];
  if (signature.canonicalUrl) {
    candidates = eligible.filter((entry) => entry.canonicalUrl === signature.canonicalUrl);
  }
  if (candidates.length === 0 && signature.contentHash) {
    candidates = eligible.filter((entry) => entry.contentHash === signature.contentHash);
  }

  const sorted = [...candidates].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  );
  return sorted[0]?.id ?? null;
}
