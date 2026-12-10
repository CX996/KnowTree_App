import { describe, it } from 'vitest';
import { createHttpApi, runContractSuite } from '@knowtree/contract';
import { createFakeApi } from './fake-http-api';

describe('KnowTreeApi HTTP 适配器契约', () => {
  runContractSuite(async () => {
    const fake = createFakeApi();
    return {
      api: createHttpApi({
        baseUrl: 'https://api.test/api/v1',
        session: 'test-session',
        fetchImpl: fake.fetchImpl,
      }),
      seedEntry: fake.seedEntry,
    };
  }, (name, run) => {
    it(name, run);
  });
});
