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

function rowOf(e) {
  return [
    e.ts || '',
    e.op || '',
    e.workspaceId || '',
    e.status || '',
    e.durationMs ?? '',
    e.argsSummary || e.resultSummary || '',
  ];
}

const HEADERS = ['TS', 'OP', 'WS', 'STATUS', 'DURATION', 'SUMMARY'];

export async function run(argv) {
  const sub = argv[0];
  if (sub === 'tail') return tail(argv.slice(1));
  process.stderr.write('Usage: aiwb-host audit tail [-f] [-n N]\n');
  return 1;
}

async function tail(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      follow: { type: 'boolean', short: 'f', default: false },
      n: { type: 'string', default: '20' },
      json: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const limit = Math.max(1, Number(values.n) || 20);

  const fetchEntries = async () => {
    const data = await request('GET', `/v1/audit?limit=${limit}`);
    return Array.isArray(data?.entries) ? data.entries : [];
  };

  const entries = await fetchEntries();
  if (values.json) {
    process.stdout.write(JSON.stringify(entries, null, 2) + '\n');
  } else {
    process.stdout.write(table(entries.map(rowOf), HEADERS));
  }

  if (!values.follow) return 0;

  let lastTs = entries.length > 0 ? entries[0].ts : new Date(0).toISOString();
  let timer = null;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
  };

  process.once('SIGINT', () => { stop(); process.exit(0); });
  process.once('SIGTERM', () => { stop(); process.exit(0); });

  await new Promise((resolve) => {
    timer = setInterval(async () => {
      if (stopped) return;
      try {
        const fresh = await fetchEntries();
        const newer = fresh.filter((e) => new Date(e.ts).getTime() > new Date(lastTs).getTime());
        if (newer.length > 0) {
          lastTs = newer[0].ts;
          if (values.json) {
            process.stdout.write(JSON.stringify(newer, null, 2) + '\n');
          } else {
            process.stdout.write(table(newer.map(rowOf), HEADERS));
          }
        }
      } catch (err) {
        process.stderr.write(`${err?.message || err}\n`);
      }
    }, 2000);
    // Resolve only when stopped via signal; the interval keeps the process alive.
    const check = setInterval(() => {
      if (stopped) { clearInterval(check); resolve(); }
    }, 100);
  });
  return 0;
}