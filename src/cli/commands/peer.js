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
  if (sub === 'invite') return invite(argv.slice(1));
  if (sub === 'list') return list(argv.slice(1));
  process.stderr.write('Usage: aiwb-host peer <invite|list>\n');
  return 1;
}

async function invite(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      name: { type: 'string' },
      caps: { type: 'string' },
      ttl: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const body = {};
  if (values.name) body.displayName = values.name;
  if (values.caps) {
    body.offeredCapabilities = values.caps.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (values.ttl !== undefined) body.ttlSec = Number(values.ttl);
  const data = await request('POST', '/v1/peers/invitations', body);
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  process.stdout.write(`url: ${data.url}\n`);
  process.stdout.write(`secret: ${data.secret}\n`);
  process.stdout.write(`expiresAt: ${data.expiresAt}\n`);
  process.stderr.write(`Share this secret out-of-band (shown once): ${data.secret}\n`);
  return 0;
}

async function list(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { json: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const data = await request('GET', '/v1/peers');
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  const rows = (data.peers || []).map((p) => [
    p.id,
    p.direction,
    p.status,
    p.displayName || '',
  ]);
  process.stdout.write(table(rows, ['ID', 'DIRECTION', 'STATUS', 'NAME']));
  return 0;
}