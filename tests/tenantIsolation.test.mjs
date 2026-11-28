import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canAdministerOrganization, canInsertOrgCommand, canManageClientWorkspace, canSelectClientWorkspace, canSelectOwnedOrOrg,
} from '../supabase/functions/_shared/tenantPolicy.ts';

const memberships = [
  { organizationId: 'org-a', userId: 'owner-a', role: 'owner' },
  { organizationId: 'org-a', userId: 'viewer-a', role: 'viewer' },
  { organizationId: 'org-a', userId: 'operator-a', role: 'operator' },
  { organizationId: 'org-b', userId: 'owner-b', role: 'owner' },
];

test('organization membership does not cross tenants, and viewers cannot create assignments', () => {
  const command = { userId: 'owner-a', organizationId: 'org-a' };
  assert.equal(canSelectOwnedOrOrg({ userId: 'owner-a' }, command, memberships), true);
  assert.equal(canSelectOwnedOrOrg({ userId: 'viewer-a' }, command, memberships), true);
  assert.equal(canSelectOwnedOrOrg({ userId: 'owner-b' }, command, memberships), false);
  assert.equal(canSelectOwnedOrOrg({ userId: 'viewer-a' }, { userId: 'owner-a', organizationId: null }, memberships), false);
  assert.equal(canInsertOrgCommand({ userId: 'operator-a' }, { userId: 'operator-a', organizationId: 'org-a' }, memberships), true);
  assert.equal(canInsertOrgCommand({ userId: 'viewer-a' }, { userId: 'viewer-a', organizationId: 'org-a' }, memberships), false);
  assert.equal(canInsertOrgCommand({ userId: 'operator-a' }, { userId: 'owner-a', organizationId: 'org-a' }, memberships), false);
  assert.equal(canInsertOrgCommand({ userId: 'owner-b' }, { userId: 'owner-b', organizationId: 'org-a' }, memberships), false);
  assert.equal(canSelectClientWorkspace({ userId: 'viewer-a' }, 'org-a', memberships), true);
  assert.equal(canSelectClientWorkspace({ userId: 'owner-b' }, 'org-a', memberships), false);
  assert.equal(canManageClientWorkspace({ userId: 'viewer-a' }, 'org-a', memberships), false);
  assert.equal(canManageClientWorkspace({ userId: 'owner-a' }, 'org-a', memberships), true);
  assert.equal(canAdministerOrganization({ userId: 'operator-a' }, 'org-a', memberships), false);
  assert.equal(canAdministerOrganization({ userId: 'owner-a' }, 'org-a', memberships), true);
  assert.equal(canSelectOwnedOrOrg({ userId: null }, command, memberships), false);
});

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function postgresBinDir() {
  if (process.env.AGENTS_PG_BIN) return process.env.AGENTS_PG_BIN;
  const found = spawnSync('which', ['initdb'], { encoding: 'utf8' });
  if (found.status === 0 && found.stdout.trim()) return dirname(found.stdout.trim());
  return null;
}

function sqlFiles() {
  const migrations = readdirSync(join(repoRoot, 'supabase', 'migrations'))
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(name => join(repoRoot, 'supabase', 'migrations', name));
  return [
    join(repoRoot, 'tests', 'pg', 'bootstrap.sql'),
    ...migrations,
    join(repoRoot, 'tests', 'pg', 'grants.sql'),
    join(repoRoot, 'tests', 'pg', 'assertions.sql'),
  ];
}

function runFiles(psql, files) {
  for (const file of files) {
    const ran = spawnSync(psql[0], [...psql.slice(1), '-v', 'ON_ERROR_STOP=1', '-f', file], { encoding: 'utf8' });
    if (ran.status !== 0) {
      throw new Error(`${file}\n${ran.stderr || ran.stdout}`);
    }
    if (file.endsWith('assertions.sql')) return ran;
  }
  throw new Error('assertions.sql did not run');
}

test('database policies reject cross-tenant access on PostgreSQL', { timeout: 180000 }, async t => {
  const files = sqlFiles();
  const binDir = postgresBinDir();
  const docker = spawnSync('docker', ['info'], { encoding: 'utf8' });
  if (!binDir && docker.status !== 0) {
    t.skip('Neither Docker nor initdb is available. Install Docker Desktop, or PostgreSQL 16 so initdb is on PATH (or set AGENTS_PG_BIN to that bin directory). The JavaScript predicate test above still ran. No package was installed by this test.');
    return;
  }

  if (binDir) {
    const dir = mkdtempSync(join(tmpdir(), 'agenthq-pg-'));
    const data = join(dir, 'data');
    const initdb = join(binDir, 'initdb');
    const pgctl = join(binDir, 'pg_ctl');
    const psql = join(binDir, 'psql');
    const postgres = join(binDir, 'postgres');
    const init = spawnSync(initdb, ['-D', data, '-U', 'postgres', '--auth=trust', '--auth-host=trust', '--no-sync'], { encoding: 'utf8' });
    if (init.status !== 0) throw new Error(init.stderr || init.stdout);
    if (existsSync(psql)) {
      const port = await freePort();
      mkdirSync(join(dir, 'run'), { recursive: true });
      const started = spawnSync(pgctl, [
        '-D', data,
        '-l', join(dir, 'server.log'),
        '-w',
        '-t', '60',
        'start',
        '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${join(dir, 'run')} -c fsync=off`,
      ], { encoding: 'utf8' });
      if (started.status !== 0) throw new Error(started.stderr || started.stdout);
      try {
        const ran = runFiles([psql, '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres'], files);
        assert.match(`${ran.stdout}\n${ran.stderr}`, /ISOLATION_OK/);
      } finally {
        spawnSync(pgctl, ['-D', data, '-m', 'immediate', 'stop'], { encoding: 'utf8' });
        rmSync(dir, { recursive: true, force: true });
      }
      return;
    }
    try {
      let last = '';
      for (const file of files) {
        const ran = spawnSync(postgres, ['--single', '-D', data, '-j', 'postgres'], {
          input: readFileSync(file, 'utf8'),
          encoding: 'utf8',
          env: { ...process.env, DYLD_LIBRARY_PATH: join(binDir, '..', 'lib') },
        });
        const output = `${ran.stdout ?? ''}\n${ran.stderr ?? ''}`;
        if (ran.status !== 0 || /^ERROR:/m.test(output) || /^FATAL:/m.test(output)) {
          throw new Error(`${file}\n${output}`);
        }
        last = output;
      }
      assert.match(last, /ISOLATION_OK/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }

  const name = `agenthq-iso-${Date.now()}`;
  const started = spawnSync('docker', ['run', '-d', '--name', name, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'POSTGRES_PASSWORD=postgres', 'postgres:16'], { encoding: 'utf8' });
  if (started.status !== 0) throw new Error(started.stderr || started.stdout);
  try {
    const ready = spawnSync('docker', ['exec', name, 'bash', '-lc', 'for i in $(seq 1 30); do pg_isready -q && exit 0; sleep 1; done; exit 1']);
    if (ready.status !== 0) throw new Error('Postgres did not become ready');
    const remote = '/tmp/agenthq-sql';
    spawnSync('docker', ['exec', name, 'mkdir', '-p', remote]);
    for (const file of files) {
      const copy = spawnSync('docker', ['cp', file, `${name}:${remote}/${file.split('/').pop()}`], { encoding: 'utf8' });
      if (copy.status !== 0) throw new Error(copy.stderr || copy.stdout);
    }
    // Migrations share no duplicate filenames. Bootstrap, grants, and assertions are unique too.
    const ordered = [
      'bootstrap.sql',
      ...readdirSync(join(repoRoot, 'supabase', 'migrations')).filter(item => item.endsWith('.sql')).sort(),
      'grants.sql',
      'assertions.sql',
    ];
    let last = null;
    for (const item of ordered) {
      last = spawnSync('docker', ['exec', '-u', 'postgres', name, 'psql', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres', '-f', `${remote}/${item}`], { encoding: 'utf8' });
      if (last.status !== 0) throw new Error(`${item}\n${last.stderr || last.stdout}`);
    }
    assert.match(`${last.stdout}\n${last.stderr}`, /ISOLATION_OK/);
  } finally {
    spawnSync('docker', ['rm', '-f', name]);
  }
});
