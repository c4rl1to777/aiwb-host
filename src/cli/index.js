import { parseArgs } from 'node:util';
import * as startCmd from './commands/start.js';
import * as statusCmd from './commands/status.js';
import * as tokenCmd from './commands/token.js';
import * as workspaceCmd from './commands/workspace.js';
import * as peerCmd from './commands/peer.js';
import * as auditCmd from './commands/audit.js';
import * as configCmd from './commands/config.js';
import * as serviceCmd from './commands/service.js';

const USAGE = `aiwb-host — AI Workbench Host CLI

Usage:
  aiwb-host start
  aiwb-host status [--json]
  aiwb-host token create --scopes <s,s> [--name <name>] [--workspace <id>] [--json]
  aiwb-host token list [--json]
  aiwb-host token revoke <id>
  aiwb-host workspace create --id <id> [--cpu <n>] [--memMb <n>] [--diskMb <n>] [--json]
  aiwb-host workspace list [--json]
  aiwb-host peer invite [--name <name>] [--caps <c,c>] [--ttl <sec>] [--json]
  aiwb-host peer list [--json]
  aiwb-host audit tail [-f] [-n <N>] [--json] [-v] [--op <op>] [--workspace <id>] [--status <ok|error>]
  aiwb-host config get [<key>]
  aiwb-host config set <key> <value>
  aiwb-host install-service
  aiwb-host uninstall-service
  aiwb-host --help
`;

const COMMANDS = {
  start: startCmd,
  status: statusCmd,
  token: tokenCmd,
  workspace: workspaceCmd,
  peer: peerCmd,
  audit: auditCmd,
  config: configCmd,
  'install-service': serviceCmd,
  'uninstall-service': serviceCmd,
};

export async function main(argv) {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(USAGE);
    return argv.length === 0 ? 1 : 0;
  }
  const name = argv[0];
  const handler = COMMANDS[name];
  if (!handler) {
    process.stderr.write(`Unknown command: ${name}\n\n${USAGE}`);
    process.exitCode = 1;
    return 1;
  }
  try {
    const rest = name === 'install-service' || name === 'uninstall-service'
      ? [name, ...argv.slice(1)]
      : argv.slice(1);
    const code = await handler.run(rest);
    if (typeof code === 'number') process.exitCode = code;
    return code ?? 0;
  } catch (err) {
    process.stderr.write(`${err?.message || err}\n`);
    process.exitCode = 1;
    return 1;
  }
}

export { parseArgs };