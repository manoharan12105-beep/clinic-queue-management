import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const disposable = 'postgres:5432/clinic_verify';
const tls = 'sslmode=verify-full&sslrootcert=/run/clinic-ca/root.crt';
const targetPattern = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*:[1-9][0-9]{0,4}\/[A-Za-z0-9_]+$/;
const requiredBackendSettings = ['CLINIC_DB_URL', 'CLINIC_DB_USER', 'CLINIC_DB_PASSWORD',
  'CLINIC_DISPLAY_DB_URL', 'CLINIC_DISPLAY_DB_PASSWORD', 'CLINIC_JWT_SECRET_BASE64'];

class DatabaseCheckError extends Error {}

function requireCheck(condition, message) {
  if (!condition) throw new DatabaseCheckError(message);
}

function docker(args, failure, env = process.env) {
  const result = spawnSync('docker', args, { cwd: root, env, encoding: 'utf8', windowsHide: true });
  requireCheck(result.status === 0, failure);
  return result.stdout;
}

function requireLocalDocker() {
  let endpoint = !process.env.DOCKER_CONTEXT && process.env.DOCKER_HOST;
  if (!endpoint) {
    const context = docker(['context', 'show'], 'Could not resolve the active Docker context.').trim();
    endpoint = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}', context],
      'Could not inspect the active Docker context.').trim();
  }
  requireCheck(endpoint.startsWith('unix:///') || endpoint.startsWith('npipe:////./pipe/'),
    'Synthetic writes require a local Docker socket or Windows named pipe.');
}

function databaseTarget(url) {
  const [address, options, ...extra] = String(url ?? '').split('?');
  const target = address.slice('jdbc:postgresql://'.length);
  requireCheck(address.startsWith('jdbc:postgresql://') && targetPattern.exec(target)?.[0] === target
    && Number(target.split(/[:/]/)[1]) <= 65535 && !extra.length
    && (options === undefined || options === tls),
  'Unrecognized JDBC target. Use one host, an explicit port and a database name with supported TLS settings.');
  return target;
}

function readMigrationSettings(file, staffUrl, integration) {
  let contents;
  try {
    contents = readFileSync(resolve(root, file), 'utf8');
  } catch {
    throw new DatabaseCheckError('The Flyway env file is missing or unreadable.');
  }
  const lines = contents.split(/\r?\n/).filter((line) => line.trim() && !line.trimStart().startsWith('#'));
  requireCheck(lines.length === 3 && ['URL', 'USER', 'PASSWORD'].every((key) =>
    lines.filter((line) => line.startsWith(`FLYWAY_${key}=`) && line.slice(`FLYWAY_${key}=`.length).trim()).length === 1),
  'The Flyway env file must contain one literal assignment each for FLYWAY_URL, FLYWAY_USER and FLYWAY_PASSWORD.');
  const migration = Object.fromEntries(lines.map((line) => {
    const separator = line.indexOf('=');
    return [line.slice(0, separator), line.slice(separator + 1)];
  }));
  requireCheck(!integration || migration.FLYWAY_USER === 'clinic_migrator',
    'The disposable integration workflow requires Flyway to use clinic_migrator.');
  databaseTarget(migration.FLYWAY_URL);
  requireCheck(migration.FLYWAY_URL === staffUrl, 'The Flyway target or TLS settings differ from the staff database settings.');
  return migration;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    project: { type: 'string', default: 'clinic-rehearsal' },
    'env-file': { type: 'string', default: '.env.production-like' },
    'migration-file': { type: 'string' },
    'expected-external': { type: 'string' },
    'tls-override': { type: 'string' },
    'ca-file': { type: 'string' },
  } });
  const [action = 'preflight'] = positionals;
  requireCheck(positionals.length <= 1 && ['preflight', 'start-db', 'start', 'migrate', 'validate', 'confirm-writes'].includes(action),
    'Choose preflight, start-db, start, migrate, validate or confirm-writes.');
  const external = values['expected-external'];
  const integration = external === undefined;
  requireCheck(external === undefined || (targetPattern.exec(external)?.[0] === external
    && !/^(postgres|localhost|127\.[^:]*):/.test(external)), 'Invalid expected external database target.');
  const compose = ['compose', '-p', values.project, '--env-file', values['env-file'], '-f', 'compose.production.yaml'];
  if (integration) compose.push('--profile', 'integration');
  requireCheck(!integration || (!values['tls-override'] && !values['ca-file']),
    'External TLS options are unavailable for the disposable integration database.');
  if (values['tls-override']) compose.push('-f', values['tls-override']);
  const model = JSON.parse(docker([...compose, 'config', '--format', 'json'], 'Compose configuration could not be resolved.'));
  const environment = model.services.backend.environment;
  requireCheck(Object.keys(environment).every((name) => requiredBackendSettings.includes(name) || name === 'LOG_LEVEL'),
  'The backend has unrecognized environment settings. Keep the TLS override limited to the CA mount.');
  requireCheck(requiredBackendSettings.every((name) => typeof environment[name] === 'string' && environment[name].trim()),
    'Required backend database or JWT settings are missing or blank.');
  const staff = databaseTarget(environment.CLINIC_DB_URL);
  const display = databaseTarget(environment.CLINIC_DISPLAY_DB_URL);
  console.log(`Effective staff target: ${staff}`);
  console.log(`Effective display target: ${display}`);
  requireCheck(staff === display && staff === (external ?? disposable), 'Database target mismatch. Check shell overrides and the selected env file.');
  requireCheck(environment.CLINIC_DB_URL === environment.CLINIC_DISPLAY_DB_URL,
    'Staff and display connections must use the same target and TLS settings.');
  if (integration) {
    requireCheck(environment.CLINIC_DB_USER === 'clinic_app',
      'The disposable integration workflow requires the effective staff database user to be clinic_app. Check shell overrides.');
    const postgres = model.services.postgres;
    requireCheck(postgres?.environment.POSTGRES_DB === 'clinic_verify' && postgres.environment.POSTGRES_USER === 'postgres'
      && postgres.environment.POSTGRES_PASSWORD?.trim() && !postgres.ports?.length
      && environment.CLINIC_DB_URL === `jdbc:postgresql://${disposable}`,
    'The disposable integration service must use the documented database, administrator and private port.');
    console.log('Target class: disposable Compose integration database.');
  } else {
    requireCheck(!model.services.postgres, 'Disable the integration profile for an external database.');
    console.log('Target class: explicitly named external database. Synthetic writes are disabled.');
  }

  requireCheck(integration || ['preflight', 'start', 'validate'].includes(action), 'This action requires the disposable integration database.');
  const checkMigration = ['migrate', 'validate'].includes(action) || (action === 'preflight' && values['migration-file'] !== undefined);
  const migration = checkMigration
    ? readMigrationSettings(values['migration-file'] ?? '.env.migration', environment.CLINIC_DB_URL, integration) : null;
  if (action === 'preflight') {
    if (migration) console.log('Flyway role and target passed preflight.');
    return;
  }

  if (action === 'start' || action === 'start-db') {
    const services = action === 'start' ? ['--build', 'backend', 'frontend'] : ['postgres'];
    docker([...compose, 'up', '-d', '--wait', ...services], 'Compose startup failed. Check engine availability and inspect service status.');
    console.log('Compose startup checks passed.');
    return;
  }

  if (action === 'confirm-writes') requireLocalDocker();
  const id = (service) => docker([...compose, 'ps', '--no-trunc', '-q', service], 'Could not inspect running services.').trim();
  const backend = id('backend');
  const network = model.networks.database.name;
  if (integration) {
    const postgres = id('postgres');
    const peers = JSON.parse(docker(['network', 'inspect', '--format', '{{json .Containers}}', network],
      'Could not inspect the integration database network.'));
    requireCheck(postgres && peers?.[postgres] && (!backend || peers[backend])
      && Object.keys(peers).every((peer) => peer === postgres || peer === backend),
      'The database network must contain the running integration PostgreSQL service and only the expected peers.');
  }
  requireCheck(action !== 'validate' || backend, 'Start the checked backend before release validation.');
  if (backend) {
    const settings = ['CLINIC_DB_URL', 'CLINIC_DISPLAY_DB_URL', 'CLINIC_DB_USER'];
    const running = docker([...compose, 'exec', '-T', 'backend', 'printenv', ...settings],
      'Could not read the running backend database settings.').replace(/\r?\n$/, '').split(/\r?\n/);
    requireCheck(running.length === settings.length && settings.every((name, index) => running[index] === environment[name]),
      'The running backend has different database settings. Recreate it using the checked configuration.');
  }

  if (action === 'confirm-writes') {
    if (backend) {
      const binding = docker([...compose, 'port', 'frontend', '8080'], 'Could not resolve the running NGINX binding.').trim();
      requireCheck(/^127\.0\.0\.1:[0-9]+$/.test(binding), 'The running NGINX service must publish a loopback port.');
      console.log(`Synthetic UI rehearsal address: http://${binding}`);
    }
    requireCheck(process.stdin.isTTY, 'Synthetic writes require an interactive terminal.');
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    const confirmation = `write ${model.name}/${staff}`;
    try {
      requireCheck(await prompt.question(`Type '${confirmation}' to confirm synthetic writes: `) === confirmation,
        'Synthetic writes were not confirmed.');
    } finally {
      prompt.close();
    }
    console.log('Confirmed for this disposable project and its current database target.');
    return;
  }

  const migrationUrl = migration.FLYWAY_URL;
  const goal = action === 'migrate' ? 'flyway:migrate' : 'flyway:validate';
  const mounts = [];
  if (migrationUrl.endsWith(`?${tls}`)) {
    requireCheck(values['ca-file'] && !values['ca-file'].includes(','), 'Supply the CA bundle path via --ca-file for Flyway TLS.');
    mounts.push('--mount', `type=bind,source=${resolve(root, values['ca-file'])},target=/run/clinic-ca/root.crt,readonly`);
  }
  const migrationEnvironment = Object.keys(migration).flatMap((name) => ['--env', name]);
  docker(['run', '--rm', '--network', network, ...mounts, ...migrationEnvironment,
    'clinic-migration:local', 'sh', './mvnw', '--batch-mode', goal],
  `Flyway ${action} failed. Check the database, credentials and migration history using private diagnostics.`,
  { ...process.env, ...migration });
  console.log(`Flyway ${action} passed for ${staff}.`);
}

try {
  await main();
} catch (error) {
  // Native errors can include paths, arguments or unresolved secret values.
  console.error(error instanceof DatabaseCheckError ? error.message : 'Database check failed. Check command arguments and local configuration.');
  process.exitCode = 1;
}
