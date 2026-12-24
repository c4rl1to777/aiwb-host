import { parseArgs } from 'node:util';
import { request } from '../client.js';

function table(rows, headers) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)),
  );
  const line = (cells) =>
    cells.map((c, i) => String(c ?? '').padEnd(widths[i])).join('  ');
  return [line(headers), ...rows.map(line)].join('\n') + '\n';
}

export async function run(argv) {
  const sub = argv[0];
  if (sub === 'create') return create(argv.slice(1));
  if (sub === 'list') return list(argv.slice(1));
  if (sub === 'revoke') return revoke(argv.slice(1));
  process.stderr.write('Usage: aiwb-host token <create|list|revoke>\n');
  return 1;
}

async function create(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      scopes: { type: 'string' },
      name: { type: 'string' },
      workspace: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  if (!values.scopes) {
    process.stderr.write('required: --scopes\n');
    return 1;
  }
  const scopes = values.scopes.split(',').map((s) => s.trim()).filter(Boolean);
  if (values.workspace) scopes.push(`workspace:${values.workspace}`);
  const body = { scopes };
  if (values.name) body.name = values.name;
  const data = await request('POST', '/v1/tokens', body);
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(`id: ${data.id}\n`);
  process.stdout.write(`Token shown once. Store it now: ${data.token}\n`);
  process.stderr.write(`Token shown once. Store it now: ${data.token}\n`);
  return 0;
}

async function list(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { json: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const data = await request('GET', '/v1/tokens');
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  const rows = (data.tokens || []).map((t) => [t.id, t.name || '', (t.scopes || []).join(',')]);
  process.stdout.write(table(rows, ['ID', 'NAME', 'SCOPES']));
  return 0;
}

async function revoke(argv) {
  const id = argv[0];
  if (!id) {
    process.stderr.write('Usage: aiwb-host token revoke <id>\n');
    return 1;
  }
  const data = await request('DELETE', `/v1/tokens/${encodeURIComponent(id)}`);
  process.stdout.write(JSON.stringify(data) + '\n');
  return 0;
}