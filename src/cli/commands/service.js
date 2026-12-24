import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

function hostDir() {
  return process.env.AIWB_HOST_DIR || path.join(os.homedir(), '.aiwb-host');
}

function workRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

function systemdUnitPath() {
  return path.join(os.homedir(), '.config', 'systemd', 'user', 'aiwb-host.service');
}

function launchdPlistPath() {
  return path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.aiwb.host.plist');
}

function systemdUnitContent() {
  const node = process.execPath;
  const entry = path.join(workRoot(), 'src', 'index.js');
  return [
    '[Unit]',
    'Description=AI Workbench Host',
    'After=network.target',
    '',
    '[Service]',
    'Type=simple',
    `ExecStart=${node} ${entry}`,
    'Restart=on-failure',
    `Environment=AIWB_HOST_DIR=${hostDir()}`,
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

function launchdPlistContent() {
  const node = process.execPath;
  const entry = path.join(workRoot(), 'src', 'index.js');
  const logDir = hostDir();
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.aiwb.host</string>
  <key>ProgramArguments</key>
  <array>
    <string>${node}</string>
    <string>${entry}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>AIWB_HOST_DIR</key>
    <string>${logDir}</string>
  </dict>
  <key>KeepAlive</key>
  <true/>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${path.join(logDir, 'aiwb-host.out.log')}</string>
  <key>StandardErrorPath</key>
  <string>${path.join(logDir, 'aiwb-host.err.log')}</string>
</dict>
</plist>
`;
}

export async function run(argv) {
  const sub = argv[0];
  if (sub === 'install-service') return install();
  if (sub === 'uninstall-service') return uninstall();
  process.stderr.write('Usage: aiwb-host <install-service|uninstall-service>\n');
  return 1;
}

async function install() {
  if (process.platform === 'win32') {
    process.stdout.write(
      'install-service not supported on Windows in v1; run `aiwb-host start` manually or use Task Scheduler\n',
    );
    return 0;
  }
  if (process.platform === 'darwin') {
    const file = launchdPlistPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, launchdPlistContent(), 'utf8');
    process.stdout.write(`Wrote ${file}\n\nNext steps:\n`);
    process.stdout.write(`  launchctl load ${file}\n`);
    return 0;
  }
  const file = systemdUnitPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, systemdUnitContent(), 'utf8');
  process.stdout.write(`Wrote ${file}\n\nNext steps:\n`);
  process.stdout.write('  systemctl --user daemon-reload\n');
  process.stdout.write('  systemctl --user enable --now aiwb-host\n');
  return 0;
}

async function uninstall() {
  if (process.platform === 'win32') {
    process.stdout.write('uninstall-service not supported on Windows in v1\n');
    return 0;
  }
  if (process.platform === 'darwin') {
    const file = launchdPlistPath();
    try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
    process.stdout.write(`Removed ${file}\n\nNext steps:\n`);
    process.stdout.write(`  launchctl unload ${file}\n`);
    return 0;
  }
  const file = systemdUnitPath();
  try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
  process.stdout.write(`Removed ${file}\n\nNext steps:\n`);
  process.stdout.write('  systemctl --user disable --now aiwb-host\n');
  process.stdout.write('  systemctl --user daemon-reload\n');
  return 0;
}