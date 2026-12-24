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
  process.stderr.write('Usage: aiwb-host workspace <create|list>\n');
  return 1;
}

async function create(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      id: { type: 'string' },
      cpu: { type: 'string' },
      memMb: { type: 'string' },
      diskMb: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const body = {};
  if (values.id) body.id = values.id;
  const quota = {};
  if (values.cpu !== undefined) quota.cpu = Number(values.cpu);
  if (values.memMb !== undefined) quota.memMb = Number(values.memMb);
  if (values.diskMb !== undefined) quota.diskMb = Number(values.diskMb);
  if (Object.keys(quota).length > 0) body.quota = quota;
  const data = await request('POST', '/v1/workspaces', body);
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(`id: ${data.id}\n`);
  return 0;
}

async function list(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { json: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const data = await request('GET', '/v1/workspaces');
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  const rows = (data.workspaces || []).map((w) => [
    w.id,
    w.quota?.cpu ?? '',
    w.quota?.memMb ?? '',
    w.quota?.diskMb ?? '',
  ]);
  process.stdout.write(table(rows, ['ID', 'CPU', 'MEM_MB', 'DISK_MB']));
  return 0;
}