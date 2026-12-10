import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  assertPublicUrl,
  createSafeLookup,
  isPublicAddress,
  resolvePublicHost,
  safeFetchText,
  UnsafeUrlError,
  type LookupAll,
} from '../src/lib/safe-fetch.js';

const publicLookup: LookupAll = async (hostname) => {
  if (hostname === 'example.com') {
    return [{ address: '93.184.216.34', family: 4 }];
  }
  throw new Error(`unexpected hostname: ${hostname}`);
};

test('assertPublicUrl rejects non-http protocols and credentials', () => {
  for (const raw of [
    'file:///etc/passwd',
    'ftp://example.com/file',
    'data:text/html,hello',
    'javascript:alert(1)',
    'not a url',
  ]) {
    assert.throws(() => assertPublicUrl(raw), UnsafeUrlError, raw);
  }
  assert.throws(
    () => assertPublicUrl('https://user:secret@example.com/'),
    UnsafeUrlError,
  );
});

test('assertPublicUrl rejects localhost, internal suffixes and private literals', () => {
  for (const raw of [
    'http://localhost/',
    'http://app.localhost/',
    'http://printer.local/',
    'http://metadata.google.internal/latest/meta-data/',
    'http://intranet/',
    'http://127.0.0.1/',
    'http://127.0.0.1:3000/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://127.1/',
    'http://[::ffff:127.0.0.1]/',
    'http://localhost./',
    'http://10.0.0.8/',
    'http://172.16.3.4/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fd00::1]/',
  ]) {
    assert.throws(() => assertPublicUrl(raw), UnsafeUrlError, raw);
  }
});

test('assertPublicUrl accepts public http and https urls', () => {
  assert.equal(
    assertPublicUrl('https://example.com/a?b=1').hostname,
    'example.com',
  );
  assert.equal(
    assertPublicUrl('http://93.184.216.34/').hostname,
    '93.184.216.34',
  );
  assert.equal(
    assertPublicUrl('https://[2606:4700:4700::1111]/').protocol,
    'https:',
  );
});

test('isPublicAddress blocks private, loopback, link-local and mapped addresses', () => {
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.8',
    '192.0.2.1',
    '192.168.0.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '64:ff9b::127.0.0.1',
    '64:ff9b::7f00:1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2001::1',
    '2002:7f00:1::1',
    '3fff::1',
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test('isPublicAddress accepts globally routable addresses', () => {
  for (const address of [
    '8.8.8.8',
    '93.184.216.34',
    '1.1.1.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
    '64:ff9b::8.8.8.8',
  ]) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('resolvePublicHost rejects a hostname when any resolved address is private', async () => {
  const mixedLookup: LookupAll = async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '10.0.0.5', family: 4 },
  ];
  await assert.rejects(
    resolvePublicHost('mixed.example', mixedLookup),
    UnsafeUrlError,
  );
});

test('resolvePublicHost rejects a private ip literal without resolving dns', async () => {
  let called = false;
  const lookup: LookupAll = async () => {
    called = true;
    return [{ address: '93.184.216.34', family: 4 }];
  };
  await assert.rejects(resolvePublicHost('127.0.0.1', lookup), UnsafeUrlError);
  assert.equal(called, false);
});

test('resolvePublicHost accepts hostnames with only public addresses', async () => {
  let calls = 0;
  const lookup: LookupAll = async () => {
    calls += 1;
    return [{ address: '93.184.216.34', family: 4 }];
  };
  await resolvePublicHost('example.com', lookup);
  assert.equal(calls, 1);
});

test('createSafeLookup revalidates dns answers at connection time', async () => {
  let calls = 0;
  const lookup: LookupAll = async () => {
    calls += 1;
    return calls === 1
      ? [{ address: '93.184.216.34', family: 4 }]
      : [{ address: '10.0.0.5', family: 4 }];
  };
  const safeLookup = createSafeLookup(lookup);

  const first = await new Promise<unknown>((resolve, reject) => {
    safeLookup('rebind.example.com', { all: true }, (error, addresses) => {
      if (error) reject(error);
      else resolve(addresses);
    });
  });
  assert.deepEqual(first, [{ address: '93.184.216.34', family: 4 }]);

  const error = await new Promise<Error | null>((resolve) => {
    safeLookup('rebind.example.com', { all: true }, (err) => resolve(err));
  });
  assert.ok(error instanceof UnsafeUrlError);
  assert.equal(calls, 2);
});

test('safeFetchText refuses to follow a redirect to a private address', async () => {
  const requested: string[] = [];
  await assert.rejects(
    safeFetchText('https://example.com/start', {
      lookup: publicLookup,
      requestOnce: async (url) => {
        requested.push(url.href);
        return {
          status: 302,
          location: 'http://169.254.169.254/latest/meta-data/',
        };
      },
    }),
    UnsafeUrlError,
  );
  assert.deepEqual(requested, ['https://example.com/start']);
});

test('safeFetchText follows a public redirect and returns the body', async () => {
  const requested: string[] = [];
  const text = await safeFetchText('https://example.com/start', {
    lookup: publicLookup,
    requestOnce: async (url) => {
      requested.push(url.href);
      if (url.pathname === '/start') {
        return { status: 301, location: '/final' };
      }
      return { status: 200, body: Buffer.from('hello') };
    },
  });
  assert.equal(text, 'hello');
  assert.deepEqual(requested, [
    'https://example.com/start',
    'https://example.com/final',
  ]);
});

test('safeFetchText decodes gzip responses', async () => {
  const text = await safeFetchText('https://example.com/gzip', {
    lookup: publicLookup,
    requestOnce: async () => ({
      status: 200,
      contentEncoding: 'gzip',
      body: gzipSync(Buffer.from('压缩正文')),
    }),
  });
  assert.equal(text, '压缩正文');
});

test('safeFetchText rejects non-2xx responses', async () => {
  await assert.rejects(
    safeFetchText('https://example.com/missing', {
      lookup: publicLookup,
      requestOnce: async () => ({ status: 404, body: Buffer.from('nope') }),
    }),
    /HTTP 404/,
  );
});

test('safeFetchText stops after too many redirects', async () => {
  await assert.rejects(
    safeFetchText('https://example.com/loop', {
      lookup: publicLookup,
      requestOnce: async () => ({ status: 302, location: '/loop' }),
    }),
    /重定向次数过多/,
  );
});
