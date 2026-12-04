import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignWorkerTarget } from '../src/modules/communications/worker-configuration.js';

const target = {
  COMMUNICATIONS_WORKER_DATABASE_URL: 'postgresql://worker@localhost/test',
  COMMUNICATIONS_WORKER_DATABASE_NAME: 'test',
  BECOMUNA_COMMUNICATIONS_WORKER_ENABLED: '1',
};

void test('communications dispatch requires explicit activation and target', () => {
  assert.throws(() => campaignWorkerTarget({}));
  assert.throws(() =>
    campaignWorkerTarget({
      ...target,
      BECOMUNA_COMMUNICATIONS_WORKER_ENABLED: '0',
    }),
  );
  assert.throws(() =>
    campaignWorkerTarget({
      ...target,
      COMMUNICATIONS_WORKER_DATABASE_NAME: '',
    }),
  );
  const configuration = campaignWorkerTarget(target);
  assert.equal(configuration.limit, 20);
  assert.equal(
    configuration.database.runtimeRole,
    'becomuna_communications_worker_runtime',
  );
  assert.equal(
    configuration.database.appRole,
    'becomuna_communications_worker',
  );
  for (const limit of ['0', '101', '1.5', 'NaN']) {
    assert.throws(() =>
      campaignWorkerTarget({
        ...target,
        COMMUNICATIONS_WORKER_BATCH_SIZE: limit,
      }),
    );
  }
});
