import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { compareHistory, versionsFromFilenames, readMigrationVersions } from './check-migration-history.mjs';

const auth = '202612080001';
const foundation = '20261209002134';
const operations = '20261209072942';
const hardening = '20261209095813';
const source = [auth, foundation, operations, hardening];

test('exact versions match regardless of export order', () => {
  assert.deepEqual(compareHistory(source, [...source].reverse()), {
    status: 'matched', matched: source, missingEarlier: [], pending: [], unknown: [],
  });
});
test('pending suffix and a fresh staging ledger are not current', () => {
  assert.deepEqual(compareHistory(source, [auth, foundation]), {
    status: 'pending', matched: [auth, foundation], missingEarlier: [],
    pending: [operations, hardening], unknown: [],
  });
  assert.deepEqual(compareHistory(source, []).pending, source);
  assert.equal(compareHistory(source, []).status, 'pending');
});
test('manual auth migration gap is distinct from later pending versions', () => {
  assert.deepEqual(compareHistory(source, [foundation, operations]), {
    status: 'diverged', matched: [foundation, operations], missingEarlier: [auth],
    pending: [hardening], unknown: [],
  });
});
test('unknown recorded versions and interior gaps block reconciliation', () => {
  const result = compareHistory(source, [auth, operations, '20261210101010']);
  assert.equal(result.status, 'diverged');
  assert.deepEqual(result.missingEarlier, [foundation]);
  assert.deepEqual(result.unknown, ['20261210101010']);
});
test('malformed history cannot be interpreted as a clean ledger', () => {
  for (const invalid of [null, {}, [202612080001], ['20261208'], ['bad'], [auth, auth]]) {
    assert.throws(() => compareHistory(source, invalid));
  }
  assert.throws(() => compareHistory([], []));
});
test('repository migration names support legacy and current version lengths', () => {
  assert.deepEqual(versionsFromFilenames([
    operations + '_live.sql', 'README.md', auth + '_auth.sql', foundation + '_foundation.sql',
  ]), [auth, foundation, operations]);
  for (const invalid of [['bad.sql'], [auth + '_UPPER.sql'], [auth + '_x.sql', auth + '_y.sql'], []]) {
    assert.throws(() => versionsFromFilenames(invalid));
  }
});
test('actual checked-in migration directory is valid', () => {
  const actual = readMigrationVersions();
  assert.ok(actual.includes(auth));
  assert.ok(actual.includes(operations));
  assert.equal(compareHistory(actual, actual).status, 'matched');
});
test('CLI exits nonzero for pending, divergent, invalid and missing evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'availaroom-migration-check-'));
  const historyPath = join(dir, 'history.json');
  const script = fileURLToPath(new URL('./check-migration-history.mjs', import.meta.url));
  try {
    const run = (history) => {
      writeFileSync(historyPath, JSON.stringify(history));
      return spawnSync(process.execPath, [script, historyPath], { encoding: 'utf8' });
    };
    const exact = run(readMigrationVersions());
    assert.equal(exact.status, 0, exact.stderr);
    assert.match(exact.stdout, /does not verify schema/);
    const pending = run([]);
    assert.equal(pending.status, 1);
    assert.match(pending.stdout, /BLOCKED/);
    const divergent = run([foundation, operations]);
    assert.equal(divergent.status, 1);
    assert.match(divergent.stdout, /Missing earlier ledger entries.*202612080001/);
    assert.equal(run({ versions: [] }).status, 2);
    writeFileSync(historyPath, 'not JSON');
    assert.equal(spawnSync(process.execPath, [script, historyPath]).status, 2);
    assert.equal(spawnSync(process.execPath, [script]).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
