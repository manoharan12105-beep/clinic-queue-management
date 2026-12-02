import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtures = mkdtempSync(join(tmpdir(), 'clinic-production-db-'));
after(() => rmSync(fixtures, { recursive: true }));

const project = `clinic-preflight-test-${process.pid}-${Date.now()}`;
const disposable = 'jdbc:postgresql://postgres:5432/clinic_verify';
const external = 'jdbc:postgresql://fixture.example:5432/clinic';
const assignments = {
  CLINIC_DB_URL: disposable,
  CLINIC_DISPLAY_DB_URL: disposable,
  CLINIC_DB_USER: 'clinic_app',
  CLINIC_DB_PASSWORD: 'redacted-staff-fixture',
  CLINIC_DISPLAY_DB_PASSWORD: 'redacted-display-fixture',
  CLINIC_JWT_SECRET_BASE64: 'redacted-jwt-fixture',
  POSTGRES_DB: 'clinic_verify',
  POSTGRES_USER: 'postgres',
  POSTGRES_PASSWORD: 'redacted-postgres-fixture',
};
const envFile = join(fixtures, 'compose.env');
writeFileSync(envFile, Object.entries(assignments).map(([key, value]) => `${key}=${value}`).join('\n'));

const env = { ...process.env };
for (const name of [...Object.keys(assignments), 'COMPOSE_PROFILES', 'CLINIC_HTTP_PORT', 'LOG_LEVEL']) {
  delete env[name];
}

function run(command, args, overrides = {}) {
  const result = spawnSync(command, args, { cwd: root, env: { ...env, ...overrides }, encoding: 'utf8', windowsHide: true });
  assert.ifError(result.error);
  return result;
}

function check(status, match, args = [], overrides = {}) {
  const result = run(process.execPath, ['scripts/production-db.mjs', '--project', project, '--env-file', envFile, ...args], overrides);
  const output = result.stdout + result.stderr;
  assert.equal(result.status, status, output);
  assert.match(output, match);
  assert.doesNotMatch(output, /redacted-|jdbc:postgresql:/);
}

test('reserves the trusted NGINX address outside the backend dynamic pool', () => {
  const result = run('docker', ['compose', '-p', project, '--env-file', envFile, '-f', 'compose.production.yaml',
    '--profile', 'integration', 'config', '--format', 'json']);
  assert.equal(result.status, 0, result.stderr);
  const model = JSON.parse(result.stdout);
  const proxy = model.networks.proxy;
  assert.equal(proxy.internal, true);
  assert.deepEqual(proxy.ipam.config, [{ subnet: '172.30.82.0/29', ip_range: '172.30.82.4/30' }]);
  assert.equal(model.services.frontend.networks.proxy.ipv4_address, '172.30.82.2');
  assert.equal(model.services.backend.networks.proxy?.ipv4_address, undefined);
  assert.ok(Object.hasOwn(model.services.backend.networks, 'proxy'));
  assert.ok(Object.hasOwn(model.services.backend.networks, 'database'));
});

test('accepts the intended staff role and disposable target from the env file', () => {
  check(0, /Target class: disposable Compose integration database/);
});

test('rejects exported alternative or privileged staff roles without printing the value', () => {
  for (const username of ['postgres', 'clinic_migrator', 'display_reader', 'redacted-unknown-role']) {
    check(1, /effective staff database user to be clinic_app/, [], { CLINIC_DB_USER: username });
  }
});

test('rejects overridden or malformed targets and missing credentials without exposing configuration', () => {
  check(1, /Database target mismatch/, [], { CLINIC_DB_URL: external });
  check(1, /Database target mismatch/, [], { CLINIC_DB_URL: external, CLINIC_DISPLAY_DB_URL: external });
  check(1, /Unrecognized JDBC target/, [], { CLINIC_DISPLAY_DB_URL: `${disposable}?password=redacted-url-fixture` });
  check(1, /missing or blank/, [], { CLINIC_DB_PASSWORD: '   ' });
  check(1, /Compose configuration could not be resolved/, [], { CLINIC_DISPLAY_DB_PASSWORD: '' });
});

test('validates Flyway identities and literal assignments before checking the running stack', () => {
  const migrationFile = join(fixtures, 'flyway.env');
  const args = ['migrate', '--migration-file', migrationFile];
  const configure = (username, password = 'redacted-flyway-fixture') => {
    writeFileSync(migrationFile, `FLYWAY_URL=${disposable}\nFLYWAY_USER=${username}\nFLYWAY_PASSWORD=${password}\n`);
  };
  for (const username of ['postgres', 'clinic_app', 'display_reader', 'redacted-unknown-role']) {
    configure(username);
    check(1, /requires Flyway to use clinic_migrator/, args);
  }
  configure('clinic_migrator', '   ');
  check(1, /must contain one literal assignment/, args);
  configure('clinic_migrator');
  check(0, /Flyway role and target passed preflight/, ['preflight', '--migration-file', migrationFile], { FLYWAY_USER: 'postgres' });
  check(1, /env file is missing or unreadable/, ['migrate', '--migration-file', join(fixtures, 'missing.env')]);
});

test('keeps external synthetic-write confirmation and migration disabled', () => {
  const args = ['--expected-external', 'fixture.example:5432/clinic'];
  const overrides = { CLINIC_DB_URL: external, CLINIC_DISPLAY_DB_URL: external };
  check(0, /explicitly named external database/, args, overrides);
  for (const action of ['confirm-writes', 'migrate']) {
    check(1, /This action requires the disposable integration database/, [action, ...args], overrides);
  }
});

test('blocks synthetic-write confirmation on a remote Docker endpoint', () => {
  check(1, /Synthetic writes require a local Docker socket or Windows named pipe/, ['confirm-writes'], {
    DOCKER_CONTEXT: '', DOCKER_HOST: 'ssh://fixture.example',
  });
});
