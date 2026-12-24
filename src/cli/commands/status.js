import { parseArgs } from 'node:util';
import { request } from '../client.js';

export async function run(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { json: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const data = await request('GET', '/v1/status');
  if (values.json) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
    return 0;
  }
  const rows = [
    ['workspaces', data.workspaces ?? 0],
    ['processes', data.processes ?? 0],
    ['peers', data.peers ?? 0],
  ];
  for (const [k, v] of rows) {
    process.stdout.write(`${String(k).padEnd(12)} ${v}\n`);
  }
  return 0;
}