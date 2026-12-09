// Offline migration-ledger comparison only. Never connects to any database.
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VERSION = /^(?:[0-9]{12}|[0-9]{14})$/;
const FILENAME = /^([0-9]{12}|[0-9]{14})_[a-z0-9_]+\.sql$/;
const migrationDir = new URL('../supabase/migrations/', import.meta.url);

function validatedVersions(versions, label) {
  if (!Array.isArray(versions) || versions.some(v => typeof v !== 'string' || !VERSION.test(v))) {
    throw new Error(label + ' must be an array of 12- or 14-digit version strings.');
  }
  if (new Set(versions).size !== versions.length) {
    throw new Error(label + ' contains duplicate versions.');
  }
  return [...versions].sort();
}

export function versionsFromFilenames(filenames) {
  const sql = filenames.filter(name => /\.sql$/i.test(name));
  const versions = sql.map(name => {
    const match = FILENAME.exec(name);
    if (!match) throw new Error('Invalid migration filename. Expected version_lowercase_name.sql.');
    return match[1];
  });
  if (!versions.length) throw new Error('No repository migrations found.');
  return validatedVersions(versions, 'Repository migrations');
}

export function readMigrationVersions(directory = migrationDir) {
  const entries = readdirSync(directory, { withFileTypes: true });
  if (entries.some(e => /\.sql$/i.test(e.name) && !e.isFile())) {
    throw new Error('Migration SQL entries must be regular files.');
  }
  return versionsFromFilenames(entries.map(e => e.name));
}

export function compareHistory(localVersions, recordedVersions) {
  const local = validatedVersions(localVersions, 'Repository migrations');
  if (!local.length) throw new Error('No repository migrations found.');
  const recorded = validatedVersions(recordedVersions, 'Recorded history');
  const localSet = new Set(local);
  const recordedSet = new Set(recorded);
  const unknown = recorded.filter(v => !localSet.has(v));
  let lastRecordedIndex = -1;
  local.forEach((v, i) => { if (recordedSet.has(v)) lastRecordedIndex = i; });
  const matched = local.filter(v => recordedSet.has(v));
  const missingEarlier = local.filter((v, i) => i <= lastRecordedIndex && !recordedSet.has(v));
  const pending = local.filter((v, i) => i > lastRecordedIndex && !recordedSet.has(v));
  const status = unknown.length || missingEarlier.length ? 'diverged' : pending.length ? 'pending' : 'matched';
  return { status, matched, missingEarlier, pending, unknown };
}

export function printComparison(result, write = console.log) {
  const show = (label, versions) => write(label + ': ' + (versions.join(', ') || 'none'));
  show('Recorded and present in source', result.matched);
  show('Missing earlier ledger entries (review, do not replay blindly)', result.missingEarlier);
  show('Later source versions not recorded', result.pending);
  show('Unknown recorded versions', result.unknown);
  if (result.status === 'diverged') {
    write('BLOCKED: reconcile migration history and inspect actual schema before applying anything.');
  } else if (result.status === 'pending') {
    write('BLOCKED: migration versions are pending; verify and apply only through an approved staging rollout.');
  } else {
    write('Version ledger matches source. This does not verify schema, grants, RLS, Auth, environment identity, or release readiness.');
  }
}

function main(args) {
  if (args.length !== 1 || args[0].startsWith('-')) {
    console.error('Usage: node scripts/check-migration-history.mjs <local-history.json>');
    return 2;
  }
  let recorded;
  try {
    recorded = JSON.parse(readFileSync(args[0], 'utf8'));
  } catch {
    // Never echo file contents or user-supplied paths.
    console.error('Could not read a valid local JSON history file.');
    return 2;
  }
  try {
    const result = compareHistory(readMigrationVersions(), recorded);
    printComparison(result);
    return result.status === 'matched' ? 0 : 1;
  } catch (err) {
    // Validation messages contain no input values. System errors may include paths.
    const safe = err instanceof Error && !('code' in err) ? err.message : 'Could not read repository migrations.';
    console.error(safe);
    return 2;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.exitCode = main(process.argv.slice(2));
}
