# AI Workbench Host

> The Node.js daemon that gives [**AI Workbench**](https://github.com/c4rl1to777/ai-workbench) a real machine to run on.

[AI Workbench](https://github.com/c4rl1to777/ai-workbench) is a local-first, browser-based AI workbench: you chat with DeepSeek, it authors sandboxes, and everything runs in your tab. That is perfect for pure-browser compute, but a tab cannot run `gcc`, hold a long-lived port, or keep a gigabyte of working memory.

`aiwb-host` is the companion service for those jobs. It is a small Node.js daemon you run on a machine you own — laptop, home server, VM — and it exposes workspaces, `exec`, files, long-running servers, and peer federation to the workbench.

---

## Where it sits — the four compute locations

Everything the AI is allowed to run lands in one of four places:

| Location | What it is | Runs on |
|---|---|---|
| **Sandbox** | Browser ESM module in the executor Worker | your browser tab (ai-workbench) |
| **Host** | **this daemon** | a machine you control |
| **Peer** | someone else's Host | their machine |
| **External API** | registered OpenAPI service | third-party infrastructure |

In the workbench, Host, Peer, and External API are all subtypes of one object — **Service** — and every remote call is gated by one permission class, `net:service:<id>`. The host is the "run it on a real machine" end of that model; the service registry and `listServices` / `getService` / `callService` / `installService` tools are specified in [`DESIGN.md`](DESIGN.md) §2 and §6 and live in the [ai-workbench](https://github.com/c4rl1to777/ai-workbench) repo.

**Status:** v1.0.0 — feature-complete. 136 tests across 20 files.

---

## What it does

- **Workspaces** — isolated filesystem + process + quota (`cpu`, `memMb`, `diskMb`) allocations, one per sandbox that uses the host
- **Exec** — spawn a real process inside a workspace, get stdout / stderr / exit code / duration; timeout kills the whole process group
- **Files** — read, write, list, delete, mkdir, with symlink-aware path validation that refuses anything outside the workspace root
- **Serve** — long-running servers bound to `127.0.0.1`, reachable only through the host's reverse proxy (`/proxy/{workspaceId}/{serveId}/*`)
- **Peers** — one-directional, mutual-consent federation with other hosts (invitation → register → accept → poll → token)
- **Audit** — append-only JSONL log of every state-changing operation, filterable by time, workspace, op, token, source
- **Console** — a browser UI at `/admin`; the human's control plane
- **CLI** — `aiwb-host`, talking to the daemon over a `0600` Unix socket

It deliberately does **not** do authoring, AI, or hold shared state with the workbench. The only shared surface is JSON-over-HTTP — either side can be replaced without the other noticing.

---

## Requirements

- Node.js 18 or newer (uses `node:util` `parseArgs`, Express 5)
- Linux or macOS for the full feature set (Unix socket CLI). On Windows the HTTP API works; the socket does not.
- No database, no native build step, no system dependencies for the core.

---

## Install

```sh
git clone git@github.com:c4rl1to777/aiwb-host.git
cd aiwb-host
npm install
npm link          # puts `aiwb-host` on your PATH
```

`npm install -g .` also works if you prefer a global install over a dev symlink.

---

## Quickstart

Start the daemon:

```sh
aiwb-host start
```

On first run it bootstraps itself and prints an admin token **once**:

```
ADMIN TOKEN (shown once — store it): aiwb_...
CLI socket: /home/you/.aiwb-host/admin.sock
aiwb-host listening on http://127.0.0.1:7777
```

In another terminal (the CLI authenticates by socket mode — no token needed):

```sh
aiwb-host status
aiwb-host workspace create --id ws1 --cpu 1 --memMb 512 --diskMb 1024

# a scoped token for a sandbox or for the workbench
aiwb-host token create --scopes exec,fs:read,fs:write,fs:list,serve,workspace-create --name workbench
```

Or drive it over HTTP with that token:

```sh
TOKEN=aiwb_...

curl -s http://127.0.0.1:7777/.well-known/workbench-host        # public identity

curl -s -X POST http://127.0.0.1:7777/v1/workspaces/ws1/exec \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"command":"echo","args":["hello from the host"]}'
```

Open `http://127.0.0.1:7777/admin` in a browser. First visit goes to `/admin/setup` to set the console password; after that it is `/admin/login`. The console covers home, workspaces, tokens, audit, peers, and settings.

---

## Connecting from AI Workbench

1. Mint a token on the host:

   ```sh
   aiwb-host token create --scopes exec,fs:read,fs:write,fs:list,serve,workspace-create --name aiworkbench
   ```

2. In AI Workbench, register a **Host** service with `baseUrl` `http://127.0.0.1:7777` and that token.

3. The workbench discovers what the host offers from `GET /.well-known/workbench-host` (`version`, `protocolVersion`, `id`, `name`, `owner`, `capabilities`). That response is the ceiling of what any peer or sandbox will ever see — the owner narrows it per invitation. The advertised `capabilities` include `workspaces.list`, which the workbench maps to `GET /v1/workspaces` (any valid token may call it; no extra scope required).

4. A sandbox that uses the host declares `net:service:<service-id>` in its manifest. Install dialog once, run gate once — then the sandbox can call the host many times.

A token scoped `workspace:<id>` is confined to that workspace: out-of-scope reads and deletes return `404`, not `403`, so existence is not leaked.

---

## CLI reference

```
aiwb-host start                                       start the daemon (foreground)

aiwb-host status [--json]

aiwb-host token create --scopes <s,s> [--name <name>] [--workspace <id>] [--json]
aiwb-host token list [--json]
aiwb-host token revoke <id>

aiwb-host workspace create --id <id> [--cpu <n>] [--memMb <n>] [--diskMb <n>] [--json]
aiwb-host workspace list [--json]

aiwb-host peer invite [--name <name>] [--caps <c,c>] [--ttl <sec>] [--json]
aiwb-host peer list [--json]

aiwb-host audit tail [-f] [-n N]                      recent audit entries; -f follows
aiwb-host config get <key>
aiwb-host config set <key> <value>

aiwb-host install-service                             write a systemd (Linux) or launchd (macOS) unit
aiwb-host uninstall-service

aiwb-host --help
```

**Scopes:** `exec`, `fs:read`, `fs:write`, `fs:list`, `serve`, `workspace-create`, `admin`, and `workspace:<id>` to narrow any of them. A token with `exec` + `workspace:abc` means "exec in `abc` only".

`config` keys use dot-paths: `bind`, `port`, `logLevel`, `allowOrigins`, `quotaDefaults.cpu`, `quotaDefaults.memMb`, `quotaDefaults.diskMb`. The CLI edits `config.json` directly, so the daemon needs a restart to pick up changes.

`install-service` **writes** the unit file and prints the commands to enable it — it does not enable or start anything on your behalf.

---

## HTTP API

The contract is [`openapi.yaml`](openapi.yaml) (OpenAPI 3.1, lints clean). Quick map:

| Area | Endpoints |
|---|---|
| Discovery | `GET /.well-known/workbench-host` *(public)* |
| Health | `GET /v1/health` *(public)*, `GET /v1/status` |
| Workspaces | `POST`/`GET /v1/workspaces`, `GET`/`DELETE /v1/workspaces/{id}` |
| Exec | `POST /v1/workspaces/{id}/exec` |
| Files | `GET`/`POST`/`DELETE /v1/workspaces/{id}/files`, `POST .../files/list`, `POST .../files/mkdir` |
| Serve | `POST`/`GET`/`DELETE /v1/workspaces/{id}/serve`, `DELETE .../serve/{serveId}` |
| Proxy | `GET`/`POST`/`PUT`/`DELETE`/`PATCH /proxy/{workspaceId}/{serveId}/*` |
| Peers | `POST /v1/peers/invitations`, `POST /v1/peers/register` *(public)*, `GET /v1/peer-registrations/{peerId}` *(public)*, `POST /v1/peers/{peerId}/accept`, `POST /v1/peers/{peerId}/reject`, `DELETE /v1/peers/{peerId}`, `GET /v1/peers` |
| Audit | `GET /v1/audit` |
| Tokens | `GET`/`POST /v1/tokens`, `DELETE /v1/tokens/{tokenId}` |

Everything under `/v1` requires a bearer token **except** the three routes marked *public*: `/.well-known/workbench-host`, `/v1/health`, `POST /v1/peers/register`, and `GET /v1/peer-registrations/{peerId}` — the last two use an invitation secret as their credential.

`POST /v1/workspaces/{id}/jobs` exists in the spec but is not implemented in v1.0 (see *Known limitations*).

---

## Peer federation

A **peer** is always "someone who can call me". If both sides want to call each other, both sides run the flow once — that is two peer records, one per direction.

```sh
# on your host — creates a one-time invitation, prints url + secret + expiry
aiwb-host peer invite --name "for Bob" --caps exec,fs:read --ttl 300
```

```text
url:       http://127.0.0.1:7777/v1/peers/register
secret:    <shown once>
expiresAt: 2026-12-24T18:11:08.340Z
```

Share the URL and secret out-of-band (Signal, in person). The peer:

1. `POST /v1/peers/register` with `{ invitationId, secret, displayName, url, capabilitiesRequested }` — no bearer token; the secret is the credential
2. Polls `GET /v1/peer-registrations/{peerId}?invitationId=…&secret=…` → `{"status":"pending"}`
3. You accept at the console (or `POST /v1/peers/{peerId}/accept`) → a token is minted, scoped to the accepted capabilities
4. The peer's next poll returns `{"status":"accepted","token":"aiwb_…"}` — exactly once. The poll after that returns `{"status":"accepted"}` with no token.

`DELETE /v1/peers/{peerId}` revokes the token immediately — the peer's next call is a `401`.

Invitations are one-time (`consumedBy` is set on first registration), expire after `ttlSec` (default 900), and the secret is stored only as a SHA-256 hash.

---

## Security model

- **Tokens** are `aiwb_<base64url(24 random bytes)>`, persisted only as SHA-256 hashes. Plaintext is shown once and never retrievable. Revocation is immediate.
- **Scopes** are compositional: `exec` + `workspace:abc` confines the token to one workspace; `admin` unlocks token management, peer management, and host config.
- **Path validation** resolves symlinks (`fs.realpath`) and then requires the result to stay under the workspace root. Escapes are `403`, and the error never echoes the resolved host path. One implementation, `src/util/path.js`, used by every file route and by `exec`'s `cwd`.
- **Exec** is out-of-process: `spawn(command, args)` with `shell: false`, `detached: true`. On timeout the **process group** is `SIGKILL`ed (`process.kill(-pid, 'SIGKILL')`) — grandchildren die too. `PATH`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, and `NODE_OPTIONS` are always set by the host, after merging caller `env`.
- **Serve** processes must bind `127.0.0.1`. `/proxy/*` is the only ingress: it checks the bearer/session and a `serve` (or `fs:read` for GET) scope, and applies CORS only for origins in `allowOrigins`.
- **Quota** is per workspace (`cpu`, `memMb`, `diskMb`). Disk is checked before writes; on Linux, cgroups are used where available and degradation is logged, not silent.
- **Console** uses an `HttpOnly`, `SameSite=Strict` session cookie; the password is hashed with scrypt; sessions are in-memory and expire after 24 h.
- **Audit** is append-only JSONL — no write API, no delete API. The console's audit view is read-only. `argsSummary` never contains file contents, token plaintext, or `exec` env values.
- **CLI** authenticates by the Unix socket alone: the socket is `chmod 0600`, and the kernel enforces owner-only connect. Every CLI call is an admin call — that is why the socket is the credential.

---

## State directory

Everything lives under `~/.aiwb-host/` (or `$AIWB_HOST_DIR`):

```
config.json               bind, port, logLevel, allowOrigins, quotaDefaults,
                          servePolicy, peerPolicy, console password hash
host.json                 host id, name, owner, advertised capabilities
tokens.json               token hashes + scopes (never plaintext)
workspaces.json           workspace records
peers.json                invitations + peer records (never plaintext tokens)
audit/
  YYYY-MM-DD.jsonl        append-only, rotated daily
workspaces/
  <id>/root/              the workspace filesystem
admin.sock                CLI socket, mode 0600   (Linux/macOS only)
```

Delete `tokens.json` and the next start bootstraps a fresh admin token. Delete `config.json` and the console returns to `/admin/setup`.

---

## Environment variables

| Variable | Read by | Effect |
|---|---|---|
| `AIWB_HOST_DIR` | host **and** CLI | overrides the state directory (default `~/.aiwb-host`) |
| `AIWB_HOST_SOCKET` | CLI only | points directly at a socket path, bypassing `AIWB_HOST_DIR` |

Useful for running a throwaway host:

```sh
AIWB_HOST_DIR=/tmp/aiwb-dev aiwb-host start      # terminal 1
AIWB_HOST_DIR=/tmp/aiwb-dev aiwb-host status     # terminal 2 — same dir, same socket
```

---

## Development

```sh
npm test            # vitest — 136 tests, 20 files
npm start           # same as `aiwb-host start`
```

Layout:

```
src/                daemon (handlers, auth, store, audit, console, cli)
bin/aiwb-host.js    CLI entry point
test/               vitest suites, supertest-based
openapi.yaml        the contract — spec changes start here, not in code
DESIGN.md           design sketch: four compute locations, service model, build order
docs/console.md     the /admin console
aiwb-host.plan.ast.md   plan-of-record (phases, decisions, changelog)
```

The reference implementation follows `openapi.yaml`, not the other way around. If you change an endpoint, change the spec first.

Test isolation: each suite gets its own temp state dir via `makeTestApp()` / `makeTestSocketApp()`; serve tests spawn real child processes and clean up in `afterEach`.

---

## Running the workbench against a local host

The workbench (ai-workbench) must be running on **localhost** (e.g.
`http://localhost:5173`) when talking to a host on `127.0.0.1:7777`.
HTTPS tunnel for workbench↔DeepSeek is fine, but the browser blocks
HTTPS→HTTP-to-127.0.0.1, so host calls need to be same-machine.

    aiwb-host config set allowOrigins http://localhost:5173,http://127.0.0.1:5173
    # restart the daemon

---

## Known limitations (v1.0)

- **Jobs are not implemented.** `POST /v1/workspaces/{id}/jobs` and `GET …/jobs/{jobId}` are in `openapi.yaml` but deferred to v2. Use `exec` (synchronous, bounded by `timeoutMs`) or `serve` (long-running) for now.
- **Unix socket is Linux/macOS only.** On Windows, use the HTTP API with a bearer token; the CLI's socket path is unavailable.
- **No WebSocket upgrades through `/proxy/*`.** Plain HTTP/1.1 proxy only.
- **No per-workspace egress filtering.** Isolation is filesystem + process + quota, not network.
- **The serve registry is in-memory.** Restarting the host kills running servers — which matches OS semantics, but means there is nothing to "resume".
- **Console sessions are in-memory.** A restart logs everyone out (bearer tokens are unaffected).
- **Console Settings covers a subset of config.** `bind`, `port`, `logLevel`, `allowOrigins` are editable there; `quotaDefaults`, `servePolicy`, `peerPolicy` are `config.json`-only for now.
- **Peer token delivery is once.** If the host restarts between `accept` and the peer's first poll, the plaintext is lost and the peer must re-pair.
- **No PKI pairing.** Invitations are shared secrets (24 random bytes), rotatable by revoking and re-inviting.
- **Secrets are printed twice on the CLI** (`token create`, `peer invite` print to stdout and again as a "shown once" reminder) — cosmetic.

## Roadmap (v2)

- Async jobs (`/jobs`)
- WebSocket upgrade through the proxy
- Per-workspace egress policy
- PKI / web-of-trust pairing
- Windows socket support and a Windows service installer
- Hard isolation tier (namespaces / `sandbox-exec` / container runtime) behind the same API
- Full config parity in the console settings page

---

## See also

- [**ai-workbench**](https://github.com/c4rl1to777/ai-workbench) — the browser workbench this host serves
- [`DESIGN.md`](DESIGN.md) — the design sketch: the four compute locations, the `Service` model, peer federation, and the build order
- [`openapi.yaml`](openapi.yaml) — the authoritative contract (OpenAPI 3.1)
- [`docs/console.md`](docs/console.md) — console pages, session auth, bootstrap flow
- [`aiwb-host.plan.ast.md`](aiwb-host.plan.ast.md) — plan-of-record: phases, decisions, changelog

## License

MIT.

