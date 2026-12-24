import { startDaemon } from '../../index.js';

export async function run() {
  startDaemon();
  // Keep the process alive; startDaemon installs SIGINT/SIGTERM handlers.
  return new Promise(() => {});
}