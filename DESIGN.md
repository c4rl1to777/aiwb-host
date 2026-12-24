Design plan & OpenAPI spec — AI Workbench Host

Below is a plan that stays faithful to your sketch, plus a few extensions that fall out of it (files delete/mkdir, async jobs, token scopes made concrete, peer-registration polling) and a complete OpenAPI 3.1 document.

---

1. Design plan

1.1 Scope and non-goals

The host is a Node.js daemon the user runs on a machine they own. It provides:

· Isolated workspaces — filesystem + process + quota, one per sandbox that uses the host
· Exec — spawn processes inside a workspace, get stdout/stderr/exit
· Files — read/write/list/delete/mkdir with strict path validation
· Serve — long-running processes bound to a port, reverse-proxied by the host
· Peer federation — one-directional pairing with other hosts (bidirectional = two pairings)
· Audit — append-only log of every call, process, and peer event
· Console — browser UI + CLI, the human's control plane

It is not an authoring surface, an AI driver, or a shared state with the workbench. The workbench (in your browser) and the host (Node) share only the JSON-over-HTTP contract. Either can be replaced without the other noticing.

1.2 Runtime model (addressing "threaded")

Exec is out-of-process. child_process.spawn gives you:

· Real isolation — a buggy worker can't crash the host
· Real resource limits — you can SIGKILL a process group
· Real language freedom — any binary, any language, not just JS

Node worker_threads are not used for workspace compute. They exist only as an internal implementation detail if a blocking file operation (large hashing, ffmpeg-style work) needs to happen without stalling the event loop. That's inside the host, invisible to the API.

Serve is also a spawned process, bound to 127.0.0.1:<port> inside the workspace. The host owns the public port and reverse-proxies to it.

The main event loop serves the API and the console. Long-running execs are the child's concern, not the host's.

1.3 Workspace model

On-disk layout under ~/.aiwb-host/:

```
~/.aiwb-host/
  config.json           # bind, port, tls, admin hash, quota defaults
  host.json             # host id, name, owner, keypair (if enabled)
  tokens.json           # hashed token registry
  peers.json            # peer records (both directions)
  audit/
    2025-01-15.jsonl    # append-only, rotated daily
  workspaces/
    <id>/
      meta.json         # quota, labels, createdAt
      root/             # the workspace filesystem
      logs/
        exec.jsonl      # process-level log inside workspace
        serve.jsonl
```

Isolation tiers — be honest with yourself about what each buys:

Tier Enforcement Works on
v1 — soft Path validation + process cwd + ulimit/rlimit + cgroup v2 (Linux only) All OSes
v2 — hard unshare (Linux), sandbox-exec (macOS), or a container runtime Linux/macOS

Ship v1. The API is agnostic — the isolation tier is a host config knob. A token scoped to workspace:abc running under soft isolation is still strongly constrained; a hostile process wanting to escape has to fight the path validator and the rlimit.

1.4 Auth and scopes

Every /v1/* route requires a bearer token (except /.well-known, /v1/health, and the peer registration endpoints that use the invitation secret as their credential).

Token format: aiwb_<base64url(24 random bytes)>. Stored hashed (SHA-256) in tokens.json.

Scopes are strings. Matching rules:

· exec — may call /exec (and /jobs) on any workspace
· fs:read, fs:write, fs:list — file ops
· serve — start/stop servers
· workspace:<id> — narrows the above to a specific workspace. exec + workspace:abc means "exec in abc only"
· admin — token management, peer invitations, host config
· workspace-create — may create new workspaces

The console is not in the OpenAPI v1 surface. It's a separate HTML UI served at /admin. It authenticates with a session cookie (issued at login), and that session is equivalent to an admin-scoped token internally. The console's own endpoints use /v1/* under the hood, so there's one code path.

Peer pairing issues peer tokens automatically — one for the caller to use against the host, stored on both sides. They're just tokens with peer-specific scopes; they show up in the token list and can be revoked from the console.

1.5 Serve proxy

POST /v1/workspaces/{id}/serve returns:

```json
{
  "serveId": "sv_…",
  "port": 53421,
  "proxyUrl": "https://host.example.com/proxy/ws_abc/sv_…",
  "pid": 44213
}
```

The host owns the proxy route at /proxy/{workspaceId}/{serveId}/*. That route:

· Validates the bearer token and its serve (or fs:read for GET) scope
· Confirms the serve is still running
· Forwards the request to http://127.0.0.1:{port}/{rest}
· Returns the upstream response verbatim

The workbench's Service Worker fetches proxyUrl on the sandbox's behalf (the sandbox has no direct network access in v1). CORS headers on /proxy/* are controlled by allowOrigins in the host config.

1.6 Peer federation

Pairing is one-directional: Carlos pairs to call Bob's host. If Bob also wants to call Carlos, Bob runs the flow from his side. This keeps the mental model simple — a "peer" is always "someone who can call me."

Flow (one direction):

```
Bob's console   → POST /v1/peers/invitations { offeredCapabilities: ["exec","fs:read"] }
                ← { id, secret, url, expiresAt }
Bob shares url + secret with Carlos out-of-band

Carlos          → GET bob-host/.well-known/workbench-host   (unauthenticated)
                ← { capabilities, id, owner }
Carlos's workbench confirms and calls:
                → POST bob-host/v1/peers/register
                  { invitationId, secret, displayName, url, capabilitiesRequested }
                ← { peerId, status: "pending" }

Bob's console   → sees pending → POST /v1/peers/{peerId}/accept
                  { acceptedCapabilities: ["exec"] }
                ← { ok, tokenForPeer: "aiwb_…" }

Carlos polls    → GET bob-host/v1/peer-registrations/{peerId}?invitationId=…&secret=…
                ← { status: "accepted", token: "aiwb_…" }
Carlos stores the token as the credential for service `bob-host`
```

Revocation: DELETE /v1/peers/{peerId} on Bob's host revokes the token. Carlos's workbench sees 401 on the next call.

Capability advertisement is owner-controlled. Bob's offeredCapabilities on the invitation is what Carlos's workbench will show. Bob can narrow it on accept (e.g., offer exec on the invite but only accept fs:read). The AI never sees capabilities the owner didn't advertise.

1.7 Console and CLI

Web console at http://localhost:{port}/admin. Pages:

· Home — status, live workspaces + resource use, running processes, peer connections
· Workspaces — list, inspect, kill, delete, edit quotas
· Peers — paired, pending, invitations, revoke, rotate secret
· Tokens — list, create, revoke, show scopes, last-used
· Audit — searchable log, filter by op/workspace/token/time
· Settings — bind, port, TLS cert, quota defaults, allowOrigins, peer policy

CLI (aiwb-host binary, or npx aiwb-host):

```
aiwb-host start                     # foreground daemon
aiwb-host install-service           # systemd/launchd/Windows svc
aiwb-host status                    # hit /v1/status
aiwb-host token create --scopes exec,fs:read --workspace *
aiwb-host token list
aiwb-host token revoke <id>
aiwb-host workspace create --id ws1 --quota mem=1024,disk=10240
aiwb-host workspace list
aiwb-host peer invite --caps exec,fs:read
aiwb-host peer list
aiwb-host audit tail -f
aiwb-host config set bind 127.0.0.1
```

The CLI talks to the daemon via a Unix socket (or named pipe on Windows) authenticated by a mode-0600 local admin token — so it works even when the HTTP port is bound to 127.0.0.1 only and no token has been issued yet.

1.8 Resource limits & isolation (v1 vs v2)

Concern v1 mechanism v2 mechanism
CPU cgroup v2 cpu.max on Linux, ulimit -u otherwise cgroup, nice, taskset
Memory cgroup v2 on Linux, RSS poll + kill fallback same
Disk Per-workspace dir size check before writes filesystem project quotas
Egress Not enforced in v1 nftables/DNS block per-workspace
Filesystem isolation Path validation — resolve, verify under root/ unshare --root, chroot
Process isolation Process group kill on timeout same + PID namespace

The API is agnostic. A host that has cgroups enforces them; one that doesn't degrades gracefully and logs a warning at startup. The response bodies don't change.

1.9 Config

~/.aiwb-host/config.json:

```json
{
  "bind": "127.0.0.1",
  "port": 7777,
  "tls": { "certPath": null, "keyPath": null },
  "adminPasswordHash": null,
  "quotaDefaults": { "cpu": 1, "memMb": 512, "diskMb": 1024 },
  "servePolicy": { "requireConfirmation": false, "bindHost": "127.0.0.1" },
  "peerPolicy": { "autoAccept": false, "allowList": [] },
  "allowOrigins": ["http://localhost:5173"],
  "logLevel": "info"
}
```

1.10 Repo layout

```
aiwb-host/
  package.json
  README.md
  openapi.yaml                      # this spec
  config/
    default.json
  src/
    index.js                        # entry — parses flags, starts daemon
    server.js                       # express/fastify wiring
    router.js                       # route table
    auth.js                         # token verify, scope check
    tokens.js                       # issue/revoke/list, hashing
    workspaces.js                   # CRUD, quotas, path validation
    exec.js                         # child_process spawn, timeout, rlimit
    jobs.js                         # async wrapper over exec.js
    files.js                        # read/write/list/delete/mkdir
    serve.js                        # spawn + proxy
    peers.js                        # invitations, registration, accept/reject
    audit.js                        # append-only JSONL, query
    console/
      index.html
      app.js
      styles.css
    cli.js                          # commander-based
  test/
    *.test.js
```

1.11 Phases

# Milestone Deliverable
1 Core workspaces, exec, files, tokens, health, audit. ~1,500 LOC.
2 Console web UI HTML pages over the same API, admin session.
3 Serve + proxy start/stop servers, /proxy/* route with CORS.
4 Peer federation invitations, registration, accept/reject, peer tokens.
5 CLI + daemon aiwb-host binary, systemd/launchd unit, Unix socket auth.
6 Jobs async exec wrapper + polling, cancel. Extension beyond v1 core.

Phases 1–2 give you a working single-machine host. 3 unlocks sandboxes-as-servers. 4 unlocks the "play pong with Bob" story. 5 makes it installable. 6 is quality-of-life for compute-heavy tasks.

---

2. OpenAPI 3.1 spec

Saved as openapi.yaml in the host repo root.

---

3. Notes on what the spec doesn't cover

Console UI (/admin/*). Session-cookie authenticated, HTML-rendered. The console's own operations are thin views over /v1/* with an admin session internally. Documenting them in OpenAPI would conflate two auth models; keep them in a docs/console.md next to the reference implementation.

Unix socket (CLI). ~/.aiwb-host/admin.sock, mode 0600. Authenticated by peer-UID check (SO_PEERCRED on Linux, LOCAL_PEERCRED on macOS). Uses the same JSON contract as /v1/* — the CLI is just a local client. No OpenAPI entry needed.

Audit log subscription. A GET /v1/audit/tail SSE stream for the console's live view is a nice extension but not in the core contract. Add it in phase 5 if the console's polling is too noisy.

Workspace sharing (peer reads your CSV). This is composed from the primitives already in the spec: create a workspace, upload CSV via /files, issue a scoped token (fs:read + workspace:<id>) to the peer via the peer-accept flow. No new endpoint needed — the peer uses the exact same /v1/workspaces/{id}/files route with their own bearer token. That's the payoff of the unified Service model.

---

What you can build immediately

1. The spec is the first commit. Save it as openapi.yaml. Nothing else needs to exist.
2. Reference host — Node + express/fastify, ~1,000 LOC for phase 1. Start with workspaces.js, exec.js, files.js, auth.js. health and audit at the end.
3. Workbench integration — a Service registry entry in IDB ({id, url, token, capabilities}), plus listServices/getService/callService tools that map 1:1 to the endpoints above.

The invariant to protect as the surface grows: every remote call goes through a gate — the AI is not more trusted than a sandbox. The spec reflects that: no endpoint is privileged by "who's calling" — only by what scopes the token carries. That means peer-token-based calls and admin-token-based calls hit the same code paths, and the only difference is the token's scope list. If that holds, the trust model holds.
