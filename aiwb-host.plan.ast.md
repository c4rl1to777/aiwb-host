# AIWB-HOST {aiwb-host-0001}
> description: Local-first, AI-assisted workbench host service.
> type: project
> status: v1.0
> tags: [workspace, deepseek, worker, ai, local-first]
> format: ast-md/v2
> work_root: /mnt/mesh_shared/HAUKI/aiwb-host
> alt_work_root_win: %LOCALAPPDATA%\aiwb-host
> base_dir_unix: /var/lib/aiwb-host
> base_dir_win: %LOCALAPPDATA%\aiwb-host
> default_port: 7777
> bot_contract: |
  This AST-MD is machine-consumable by hauki.
  Contract:
  1. Find # AIWB-HOST {aiwb-host-0001}; read work_root.
  2. Read state-global-0001: current_phase, ai_focus, iteration_goal,
     iteration_instructions, context_files[].
  3. For each file-node id in context_files[], read its `path` prop,
     resolve against work_root, and load contents per `include` prop.
  4. Build a DeepSeek brief (system prompt + scope files + iteration goal).
  5. Parse response for fenced blocks: patch: / file: / ast-md: / instruction:.
  6. Dry-run → human review → apply.
  7. `ast-md` blocks UPDATE or INSERT nodes back into this file.
  8. Update last_build_id / last_build_status in state-global-0001.
  
  Round-trip check: `hauki round-trip aiwb.plan.ast.md` must be a no-op.

## GOAL {aiwb-host-goal-0001}
> description: Why this project exists and what "shipped" looks like.
> type: goal
> problem: |
  Users with local folders of unstructured content (sales call recordings,
  notes, CSVs, PDFs) must either upload everything to cloud services
  (privacy loss) or chain together CLI tools (friction, no AI help).
  Non-technical users have no path; technical users burn hours on glue.
  There is no "chat drives my local filesystem safely, in the browser,
  with durable background work" experience.
> solution: |
  A parallel project ai-workbench is a browser SPA where the user chats with
  DeepSeek. The AI discovers the local environment (OPFS VFS, mounted folders,
  sandbox registry) via a typed tool interface, authors missing capabilities
  as isolated sandbox workers, registers them, and enqueues durable tasks
  against real files. A minimal Task Manager and File Explorer give the user
  visibility without forcing them into an IDE. Everything that touches file
  bytes stays on the device; only tool-call metadata and prompts reach the API.
  
  This project (aiwb-host) is the parallel Node daemon the workbench reaches
  for compute that doesn't belong in a browser tab: real shell exec, real
  filesystem, long-running servers, and peer collaboration.
> host_compute: |
  This project allows the human to manage workspaces and connect this service
  to the AI workbench, collaborate with peers, and drive everything from the
  separate AI workbench browser app. It is a Node.js daemon the user runs on a
  machine they own (laptop, home server, VM), providing isolated workspaces
  with exec, filesystem, and long-running servers, plus one-directional peer
  federation with other hosts.
  
  The AI's four compute locations:
  - Sandbox — browser ESM worker, inside the workbench
  - Host    — this service, a machine the user controls
  - Peer    — someone else's Host
  - External API — registered OpenAPI service (third-party infra)
  
  Service is the umbrella — Host, Peer, and External share one permission
  class: net:service:<id>.
> success_criteria: |
  - openapi.yaml is the authoritative contract and round-trips through hauki
  - Reference host implements phases 1-5 endpoints; phase 6 (jobs) optional
  - All /v1/* routes require bearer token + enforce scopes; unauthed → 401
  - Workspaces isolate filesystem + process + quota; path traversal rejected
  - Exec spawns out-of-process via child_process; SIGKILL group on timeout
  - Files enforce path validation (resolve symlinks, then require under root)
  - Serve reverse-proxies via /proxy/{wsId}/{serveId}/* with CORS for allowOrigins
  - Peer pairing is one-directional; revocation is immediate (401 next call)
  - Audit JSONL captures every state-changing op with correlation keys
  - Console UI at /admin covers: home, workspaces, peers, tokens, audit, settings
  - CLI talks via Unix socket (0600) authenticated by SO_PEERCRED
  - Per-workspace quotas enforced (cgroup v2 on Linux; graceful degradation elsewhere)

## ROADMAP {aiwb-host-roadmap-0001}
> description: v1.0 shipped — all phases 0000-0006 complete. v2 items in V2_ROADMAP.
> type: roadmap
> updated_at: 2026-12-24

### NOW {aiwb-host-window-now}
> description: Phase 0 + Phase 1 — plan finalized, contract validated, first host code.
> type: sprint-window
> status: done
> goal: |
  - Validate openapi.yaml with a real OpenAPI 3.1 parser
  - Begin phase 2: reference host scaffold (package.json, server, router)
  - Land workspaces + exec + files endpoints with token + scope checks
> tasks: [aiwb-host-phase-0000, aiwb-host-phase-0001, aiwb-host-phase-0002]
> unblocks: [aiwb-host-phase-0003]
> owner: human+ai

### NEXT {aiwb-host-window-next}
> description: Phase 3 + Phase 4 — console UI and serve proxy.
> type: sprint-window
> status: done
> tasks: [aiwb-host-phase-0003, aiwb-host-phase-0004]
> unblocks: [aiwb-host-phase-0005]
> guardrail: |
  Phase 2 endpoints must pass smoke tests before NEXT opens:
  create workspace, exec `echo`, write + read + list file, issue token,
  revoke token, unauthed call returns 401.
> owner: ai

### LATER {aiwb-host-window-later}
> description: Phase 5 + Phase 6 — peer federation and CLI/daemon.
> type: sprint-window
> status: done
> tasks: [aiwb-host-phase-0005, aiwb-host-phase-0006]
> guardrail: |
  Peer pairing requires phases 3 (console) and 4 (serve) working —
  the accept flow lives in the console, and the pong demo uses the proxy.
> owner: ai

### V2_ROADMAP {aiwb-host-window-v2}
> description: Phase 7 — jobs (async exec extension), PKI pairing, hard isolation.
> type: sprint-window
> status: backlog
> tasks: [aiwb-host-phase-0007]
> guardrail: |
  v1.0 must ship first. Jobs, PKI-based pairing, and namespace isolation
  are all v2 unless design changes force them earlier.
> owner: ai

## STATE {aiwb-host-state-0001}
> description: Iteration focus. hauki reads this node every run.
> type: state

### GLOBAL {state-global-0001}
> current_phase: aiwb-host-phase-0006
> ai_focus: WebSocket transport for the HTTP API (not pub/sub)
> response_guidance: ""
> iteration_goal: "Add /ws WebSocket endpoint that accepts {id, method, path, headers, body} frames, forwards each through the existing Express router via loopback HTTP, and returns {id, status, headers, body}. Bearer in Sec-WebSocket-Protocol subprotocol, close 4401 on invalid. Same auth/scopes as HTTP."
> iteration_instructions: |
  ITERATION: aiwb-host — WebSocket transport for the HTTP API
  
  === CONTEXT ===
  
  The AI Workbench (ai-workbench repo) has a WebSocket transport
  (src/services/wss.ts) that replaces HTTP when a service's baseUrl
  starts with ws:// or wss://. The workbench pools and reuses
  connections, closes idle ones after 60s, and reopens transparently
  on next call.
  
  This iteration adds a matching WebSocket endpoint to aiwb-host so
  containers on a LAN can be reached via ws://host:port/ws.
  
  === THIS IS A TRANSPORT, NOT A PUB/SUB RELAY ===
  
  Explicitly NOT what you are building:
    - NO channels, topics, subscriptions, publish/subscribe
    - NO messaging, chat, presence, or state sync
    - NO new route logic, no new API surface, no new scopes
  
  What it IS:
    - A thin transport wrapper around the EXISTING HTTP API
    - One WS endpoint at /ws
    - Each WS frame is an HTTP request; the response frame is an HTTP
      response
    - Every existing route (GET/POST/PUT/DELETE /v1/*, /.well-known/*,
      /proxy/*) works over WS with identical semantics
    - Auth: bearer token presented at WS-open time via subprotocol; the
      forwarded HTTP request carries the same bearer to the router, which
      does the normal scope check
  
  If you find yourself writing subscribe/publish/channel code, STOP —
  that's the wrong feature.
  
  === CONTRACT (matches ai-workbench's wss.ts — must match exactly) ===
  
  Endpoint:  ws://<host>:<port>/ws
             (single WS endpoint; one connection carries any route)
  
  Auth:      new WebSocket(url, ['bearer', <token>])
             → client sends Sec-WebSocket-Protocol: bearer, <token>
             → server MUST echo back Sec-WebSocket-Protocol: bearer in
               the 101 handshake (the ws library does this automatically
               if handleProtocols isn't overridden to reject 'bearer')
             → server extracts <token>, validates it against store
             → bad token or missing subprotocol → ws.close(4401)
             → valid → associate token with this WS connection
  
             The token is the SAME bearer token the HTTP API accepts —
             no new token format, no new scope.
  
  Frames:    JSON text frames, two shapes:
  
    client → server (request):
      {
        "id": "req-N",            // string, client-generated, echoed
        "method": "GET|POST|PUT|DELETE|PATCH",
        "path": "/v1/audit?limit=10",   // includes query string
        "headers": { ... },       // optional, flat object, may be {}
        "body": "..."             // optional, string (already JSON-
                                  // serialized if JSON)
      }
  
    server → client (unary response, v1):
      {
        "id": "req-N",            // same id, echoed
        "status": 200,
        "headers": {
          "content-type": "application/json; charset=utf-8",
          "content-length": "123"
        },
        "body": "{\"ok\":true,...}"  // string, may be empty
      }
  
    Error cases (bad frame JSON, unknown method, handler throws) →
      still a response frame, not a close:
        { "id": "<whatever-id-if-parseable>",
          "status": 400 or 500,
          "headers": { "content-type": "application/json" },
          "body": "{\"error\":\"bad_request\",\"detail\":\"...\"}" }
  
    Streaming (OPTIONAL for v1, mention as TODO in code comment):
      server → client { id, chunk, final: false } ... { id, final: true }
  
    One bad frame must NOT kill the connection. Response with 400 and
    keep the connection open.
  
  Lifecycle:
    - Client may close at any time (idle timeout after 60s from workbench)
    - Server may close with 1001 (going away) on host shutdown
    - Server closes with 4401 for auth failures at open
    - No server-side state per connection beyond the token
  
  === IMPLEMENTATION ===
  
  Approach (recommended — no handler changes):
  
    1) src/ws.js (new): WebSocketServer attached to the existing http.Server
       - import { WebSocketServer } from 'ws'
       - createWss(httpServer):
           const wss = new WebSocketServer({ noServer: true })
           httpServer.on('upgrade', (req, socket, head) => {
             const url = new URL(req.url, 'http://x')
             if (url.pathname !== '/ws') return;   // don't intercept
                                                    // future /proxy ws
                                                    // upgrades
             wss.handleUpgrade(req, socket, head, ws => {
               wss.emit('connection', ws, req)
             })
           })
           return wss
  
    2) Auth at connection:
       wss.on('connection', (ws, req) => {
         const protos = (req.headers['sec-websocket-protocol'] || '')
                          .split(',').map(s => s.trim())
         if (protos[0] !== 'bearer' || !protos[1]) {
           ws.close(4401, 'missing bearer subprotocol'); return
         }
         const token = protos[1]
         const record = store.verifyToken(token)   // whatever store
                                                    // already exposes
         if (!record) {
           ws.close(4401, 'invalid token'); return
         }
         // frames proceed
       })
  
    3) Forward each frame via loopback HTTP:
       ws.on('message', async (data) => {
         let frame
         try { frame = JSON.parse(data.toString()) }
         catch { return sendError(ws, null, 400, 'invalid json') }
         const result = await forward(frame, token, port)
         ws.send(JSON.stringify({
           id: frame.id, status: result.status,
           headers: result.headers, body: result.body
         }))
       })
  
       forward(frame, token, port):
         - uses node:http.request to 127.0.0.1:<port>
         - headers = { ...frame.headers }
           - set Authorization: Bearer <token> IF frame.headers didn't
             already provide one
           - set content-type: application/json if body is present and
             no content-type set
           - strip hop-by-hop headers: connection, upgrade, transfer-
             encoding, keep-alive, proxy-authorization, proxy-authenticate
         - method = frame.method
         - path = frame.path (includes query)
         - body = frame.body (if present, .write(body) then .end())
         - collect response: status, headers, body (Buffer → utf8 string)
         - return { status, headers, body }
  
       For binary responses (proxy GET of image/octet-stream):
         - detect via response content-type (application/octet-stream,
           image/*, video/*, audio/*, application/pdf, etc.)
         - if binary: base64 the body, add `bodyEncoding: "base64"` to
           the response frame; else bodyEncoding defaults to "utf8"
         - Note: workbench wss.ts may not handle bodyEncoding yet — flag
           as v1 limitation in README
  
    4) Attach in src/index.js:
       After httpServer listen:
         import { createWss } from './ws.js'
         createWss(httpServer)
       Log: `WebSocket: ws://<bind>:<port>/ws`
  
    5) Cleanup on shutdown:
       On SIGINT/SIGTERM: wss.clients.forEach(c => c.close(1001, 'shutdown'))
  
  Why loopback (vs. fake req/res):
    - All auth/middleware/scope checks run unchanged (bearerAuth runs
      on the loopback request because we set Authorization)
    - All handlers unchanged
    - Session-cookie console still doesn't get hit (loopback has no
      cookie; only Authorization)
    - Only downside: one extra localhost hop per request (~1ms)
  
  Alternative (if loopback feels wrong): build a minimal req/res shim
  that satisfies Express. Do NOT do this without a strong reason —
  the loopback is simpler and correct.
  
  === WHAT NOT TO CHANGE ===
  
  - Do NOT change any existing handler (src/handlers/*) — this is a new
    transport, not a refactor
  - Do NOT change openapi.yaml to document /ws in the standard schema
    (OpenAPI 3.1 has no native WS). Optionally add a note under
    `info.description` mentioning ws://host:port/ws is an additional
    transport for the same routes. Do NOT add a new path object.
  - Do NOT add new scopes
  - Do NOT touch src/handlers/proxy.js — the /proxy/* route still
    works over WS via loopback (works for JSON bodies; binary flagged
    as limitation)
  
  === TESTS (test/ws.test.js, ~10 tests) ===
  
  Test setup note: supertest does NOT support WS. Use a real server:
      import http from 'node:http'
      import WebSocket from 'ws'
      const server = http.createServer(app).listen(0)
      const port = server.address().port
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}/ws`, ['bearer', token]
      )
      await once(ws, 'open')
      ws.send(JSON.stringify({ id: 'req-1', method: 'GET',
                               path: '/v1/health' }))
      const msg = await once(ws, 'message')
      expect(JSON.parse(msg).status).toBe(200)
      server.close()
  
  Tests:
    1. Handshake with valid bearer → open. GET /v1/health via frame
       → 200, body matches HTTP
    2. Handshake with invalid token → close 4401
    3. Handshake with no subprotocol → close 4401 (or rejected at 101 —
       either is fine, document which)
    4. Frame for /.well-known/workbench-host (public route) → 200
    5. Frame for /v1/status with exec-scope token (no admin) → 200
       (status requires auth only, not admin)
    6. Frame for /v1/tokens with exec-scope token → 403 (admin required)
    7. Frame for /v1/workspaces/nonexistent → 404
    8. Frame with method=POST, body=JSON → POST /v1/workspaces
       forwards body correctly → 201
    9. Two frames on the same connection (id: "req-1", "req-2")
       → both get responses, ids echoed correctly
    10. Malformed frame (invalid JSON) → response frame with status 400,
        connection stays open; then send another valid frame → works
  
  Two-or-three happy-path + auth cases are the minimum. Do all 10 if
  straightforward; skip #10 if the error path is awkward.
  
  === REPORT ===
  
  Report:
    - files created/modified
    - npm test count (was 136 → expect ~146)
    - confirm the loopback approach worked (or if you chose the shim
      approach and why)
    - anything in the contract that was ambiguous
  
  === RULES ===
  
  DO NOT modify: openapi.yaml (only optionally add a description line,
  no new paths), DESIGN.md, aiwb-host.plan.ast.md.
  DO NOT emit ast-md blocks. Only file: blocks.
> context_files: [aiwb-host-file-0002, aiwb-host-file-0003, aiwb-host-file-0031, aiwb-host-file-0006, aiwb-host-file-0007, aiwb-host-file-0004, aiwb-host-file-0005, aiwb-host-file-0035, aiwb-host-file-0043, aiwb-host-file-0041, aiwb-host-file-0008, aiwb-host-file-0009, aiwb-host-file-0070]
> last_build_id: ""
> last_build_status: ""

## PHASES {aiwb-host--phases-1}

### PHASE_0000_FOUNDATIONS {aiwb-host-phase-0000}
> description: Repo scaffold, populate / elaborate aiwb-host.plan.ast.md (this document)
> type: phase
> status: active
> tags: [foundation]
> acceptance: |
  - This document covers all phases and info from DESIGN.md (aiwb-host-file-0001)
  - openapi.yaml registered as a file node; round-trips through hauki
  - GOAL, ROADMAP, STATE, PHASES 0001-0007, DECISIONS, TESTS, RULES
    and CHANGELOG are all populated
  - `hauki round-trip aiwb-host.plan.ast.md` is a no-op
> depends_on: ""
> unblocks: [aiwb-host-phase-0001]

### PHASE_0001_CONTRACT {aiwb-host-phase-0001}
> description: OpenAPI 3.1 contract — /.well-known/workbench-host + /v1/*
> type: phase
> status: done
> tags: [contract]
> acceptance: |
  - openapi.yaml validates as OpenAPI 3.1 (e.g. @apidevtools/swagger-parser)
  - Every route described in DESIGN.md §3 and §4 is present
  - Every schema has required[]; non-obvious fields carry examples
  - Round-trips cleanly through hauki
> notes: |
  openapi.yaml is drafted (the standalone file). Remaining work:
  validate against a real OpenAPI 3.1 tool, fix schema warnings,
  confirm the round-trip doesn't mangle anchors/enums.
> depends_on: [aiwb-host-phase-0000]
> unblocks: [aiwb-host-phase-0002]

### PHASE_0002_CORE {aiwb-host-phase-0002}
> description: Reference host — workspaces, exec, files, tokens, health, audit
> type: phase
> status: done
> tags: [core]
> acceptance: |
  - Node + express/fastify daemon on port 7777 (default bind 127.0.0.1)
  - GET /.well-known/workbench-host returns identity + capabilities
  - POST/GET/DELETE /v1/workspaces with quota; workspace dir under
    ~/.aiwb-host/workspaces/{id}/root
  - POST /v1/workspaces/{id}/exec spawns child_process; timeout → SIGKILL group
  - GET/POST/DELETE /v1/workspaces/{id}/files with strict path validation
  - POST /v1/workspaces/{id}/files/list and /files/mkdir
  - POST/GET/DELETE /v1/tokens (hashed storage; plaintext shown once on create)
  - GET /v1/health, GET /v1/status
  - GET /v1/audit with filtering (since, until, workspaceId, op, tokenId, source)
  - All /v1/* bearer-authed; 401/403 shapes match Error schema
  - ~1000-1500 LOC; single package.json; no framework beyond express/fastify
> depends_on: [aiwb-host-phase-0001]
> unblocks: [aiwb-host-phase-0003]

### PHASE_0003_CONSOLE {aiwb-host-phase-0003}
> description: Console web UI at /admin — the human control plane
> type: phase
> status: done
> tags: [console]
> acceptance: |
  - HTML served at /admin; admin password set on first visit (no CLI needed)
  - Session-cookie auth; /v1/* also recognizes session cookie (synthetic admin token)
  - Home: status, active workspaces with live resource use, running processes
  - Workspaces: list / inspect / kill / delete / edit quotas
  - Tokens: list, create, revoke, show scopes, last-used
  - Audit: searchable log viewer with filters
  - Settings: bind, port, TLS cert, quota defaults, allowOrigins
  - Peers: stub page referencing phase 0005
  - Not present in openapi.yaml — console has its own docs/console.md
  - All console page tests pass; console internally calls /v1/* with
    synthetic admin token (single code path)
> depends_on: [aiwb-host-phase-0002]
> unblocks: [aiwb-host-phase-0004, aiwb-host-phase-0005]

### PHASE_0004_SERVE {aiwb-host-phase-0004}
> description: Serve proxy — long-running servers with reverse-proxy exposure
> type: phase
> status: done
> tags: [serve]
> acceptance: |
  - POST /v1/workspaces/{id}/serve spawns server, waits for readinessPath
  - Process MUST bind 127.0.0.1:<port>; direct 0.0.0.0 rejected
  - GET /proxy/{wsId}/{serveId}/* reverse-proxies with auth + CORS
  - GET /v1/workspaces/{id}/serve lists running servers
  - DELETE /v1/workspaces/{id}/serve/{serveId} stops one server
  - 504 on readiness timeout; 502 on upstream death
  - CORS allowOrigins from config controls Access-Control-Allow-Origin
  - Response serveId/port/proxyUrl matches ServeResponse schema
> depends_on: [aiwb-host-phase-0002, aiwb-host-phase-0003]
> unblocks: [aiwb-host-phase-0005]

### PHASE_0005_PEERS {aiwb-host-phase-0005}
> description: Peer federation — one-directional pairing with mutual consent
> type: phase
> status: done
> tags: [peers, federation]
> acceptance: |
  - POST /v1/peers/invitations creates one-time invitation (admin scope)
  - POST /v1/peers/register (unauthed; invitation secret is credential)
  - GET /v1/peer-registrations/{peerId}?invitationId=...&secret=... polls outcome
  - POST /v1/peers/{peerId}/accept (owner at console; returns tokenForPeer once)
  - POST /v1/peers/{peerId}/reject
  - DELETE /v1/peers/{peerId} revokes token immediately (401 on next call)
  - Invitation expiry enforced; reuse returns 403
  - Console /admin/peers page functional: paired, pending, invitations,
    revoke, rotate secret
  - End-to-end: two local host instances pair; cross-host exec call works
> depends_on: [aiwb-host-phase-0003, aiwb-host-phase-0004]
> unblocks: [aiwb-host-phase-0006]

### PHASE_0006_CLI {aiwb-host-phase-0006}
> description: CLI + daemon — installable binary, Unix socket, systemd/launchd
> type: phase
> status: done
> tags: [cli]
> acceptance: |
  - `aiwb-host` binary with subcommands: start, install-service, status,
    token (create/list/revoke), workspace (create/list), peer (invite/list),
    audit tail, config set
  - Unix socket at ~/.aiwb-host/admin.sock, mode 0600, SO_PEERCRED auth
  - systemd unit (Linux) and launchd plist (macOS) templates
  - Windows: named pipe or mode-0600 socket; documented in README
  - All CLI ops round-trip through the same /v1/* JSON contract internally
> depends_on: [aiwb-host-phase-0002, aiwb-host-phase-0005]
> unblocks: [aiwb-host-phase-0007]

### PHASE_0007_JOBS {aiwb-host-phase-0007}
> description: Jobs — async exec extension beyond v1 core
> type: phase
> status: pending
> tags: [jobs, v2]
> acceptance: |
  - POST /v1/workspaces/{id}/jobs returns 202 with job id
  - GET /v1/workspaces/{id}/jobs/{jobId} returns status + ExecResponse
  - POST /v1/workspaces/{id}/jobs/{jobId}/cancel kills process group
  - Jobs persisted to workspace logs/exec.jsonl for crash recovery
> depends_on: [aiwb-host-phase-0002]
> unblocks: ""
> notes: |
  Jobs are an extension beyond the minimal v1 surface. Sync /exec is
  always present. Jobs are useful for compute-heavy tasks the workbench
  wants to poll without blocking on a single HTTP request.

## DECISIONS {aiwb-host-decisions}

### DEC_001_EXEC_OUT_OF_PROCESS {aiwb-host-dec-0001}
> description: Exec runs out-of-process via child_process.spawn, not worker_threads
> type: decision
> date: 2026-12-24
> decision: |
  Every workspace command runs via child_process.spawn (detached: true to
  get a process group). No worker_threads for workspace compute.
  worker_threads are used only inside the host itself (hashing, etc.).
> rationale: |
  Out-of-process exec gives four properties that matter:
  - Real isolation — a buggy worker can't crash the host
  - Real resource limits — SIGKILL on the process group
  - Real language freedom — any binary, any language, not just JS
  - Real exit-code semantics — same as the OS reports
  worker_threads would force everything into Node code and lose all four.
> consequences: |
  - Serve is also a spawned process; the host owns the proxy port
  - Process groups tracked in workspace metadata for kill/cancel
  - Serve readiness requires polling the port before returning

### DEC_002_ISOLATION_TIERS {aiwb-host-dec-0002}
> description: Isolation is tiered; API is agnostic; graceful degradation
> type: decision
> date: 2026-12-24
> decision: |
  v1 tier: path validation + process cwd + rlimits + cgroup v2 (Linux only).
  v2 tier: unshare (Linux), sandbox-exec (macOS), container runtime.
  Ship v1. API response shapes are identical across tiers.
> rationale: |
  A "host" running on a user's laptop must work on Windows, macOS, Linux,
  and cannot assume cgroups. The contract must not leak the tier.
  Tokens scoped to workspace:<id> are already strongly constrained; a
  hostile process has to fight the path validator and rlimits to escape.
> consequences: |
  - Host startup logs the tier in use (info level)
  - Unsupported features (e.g. cpu quota without cgroups) log a warning
    but return success — the API shape never changes
  - v2 features land behind a config knob, not a contract change

### DEC_003_SCOPES {aiwb-host-dec-0003}
> description: "Scopes are strings; workspace:<id> narrows other scopes"
> type: decision
> date: 2026-12-24
> decision: |
  Token scopes: exec, fs:read, fs:write, fs:list, serve, workspace-create,
  admin, workspace:<id>. A token "exec + workspace:abc" means exec in abc
  only. workspace:<id> is orthogonal to the capability class.
> rationale: |
  A single global scope per capability makes it impossible to hand a peer
  a narrow token without inventing new roles. Compositional scopes are
  simpler and more expressive.
> consequences: |
  - Scope check is set-membership with a workspace filter
  - admin is a scope, not a role — admin tokens can also exec if they
    carry exec
  - Console session is admin-equivalent internally (no separate role model)

### DEC_004_PEERS_ONE_DIRECTIONAL {aiwb-host-dec-0004}
> description: Peer pairing is one-directional; bidirectional is two pairings
> type: decision
> date: 2026-12-24
> decision: |
  A "peer" record is always "someone who can call me". If Bob also wants
  to call Carlos, Bob runs the flow from his side. Two directions = two
  peer records, one inbound one outbound.
> rationale: |
  One-directional pairing keeps the mental model simple: peer = caller.
  The workbench's "add service" flow calls a peer's host; the peer sees
  a pending registration on their console; acceptance grants one token.
  Bidirectional would need two invitations, two secrets, two acceptances
  in one flow — confusing without solving a real problem.
> consequences: |
  - Peer list shows direction: inbound or outbound
  - Revoking an inbound peer cuts off calls immediately
  - "Play pong with Bob" needs Carlos→Bob and Bob→Carlos — two pairings,
    each confirmed on its owning console

### DEC_005_SERVE_VIA_PROXY {aiwb-host-dec-0005}
> description: Servers bind 127.0.0.1; the host proxy is the public surface
> type: decision
> date: 2026-12-24
> decision: |
  Serve processes MUST bind 127.0.0.1:<port>. Direct 0.0.0.0 binds are
  detected and rejected. All external access goes through
  /proxy/{wsId}/{serveId}/* which enforces auth and CORS.
> rationale: |
  "Port bound only via the host proxy — never directly to the host's
  interfaces" is the serve policy in DESIGN.md §4. The host is the single
  point of ingress so tokens and CORS actually matter. A direct 0.0.0.0
  bind would bypass every check.
> consequences: |
  - Serve response carries proxyUrl, never the raw port
  - servePolicy.bindHost enforced at process launch, not request time
  - Sandboxes in the workbench fetch proxyUrl via the Service Worker (no
    direct network access in v1)

### DEC_006_AUDIT_APPEND_ONLY {aiwb-host-dec-0006}
> description: Audit is append-only JSONL, rotated daily
> type: decision
> date: 2026-12-24
> decision: |
  Every state-changing op appends one JSONL line to audit/YYYY-MM-DD.jsonl.
  No deletes, no edits, no reordering. Rotation daily; older files gzipped
  after 7 days by a background task.
> rationale: |
  Audit is the trust anchor. An operator who can edit the audit log has
  already lost the game. Append-only is the simplest primitive that makes
  tamper-evident claims meaningful. Both sides (workbench + host) log
  their own view; comparing them ("host saw 14 execs, workbench saw 13")
  is a legitimate audit path — DESIGN.md §4 calls this out.
> consequences: |
  - Audit queries scan JSONL file(s) matching the time filter
  - No write API; only reads via /v1/audit
  - Console shows the log read-only (no clear/delete buttons)

## TESTS {aiwb-host-tests}

### TEST_STRATEGY {aiwb-host-test-0001}
> description: Test strategy for the reference host
> type: test-plan
> layers: |
  - Unit (vitest): path validator, scope matcher, token hashing,
    quota computation, exec-timeout logic with mock spawn
  - Integration (vitest + supertest + temp dir): full /v1/* surface
    against a real host on a temp port + temp workdir
  - End-to-end: two host instances pair; cross-host exec works
  - Contract: openapi.yaml validated with @apidevtools/swagger-parser;
    response shapes spot-checked against schemas
> invariants: |
  Each of these is a test:
  - Unauthed /v1/* → 401 (except the documented exceptions)
  - Token with `exec` but not workspace:<id> cannot exec in that workspace
  - Path traversal via ../../etc/passwd → 403, no read
  - Exec timeout → SIGKILL group; response has signal: SIGKILL
  - Serve readiness timeout → 504
  - Peer secret reuse → 403
  - Revoked token → 401 on next call
  - Audit entry written for every mutating op
  - Symlink to /etc inside workspace → denied after symlink resolution
> excluded: |
  - Real cgroup enforcement (Linux CI only; skipped locally)
  - Real network egress (v1 does not enforce egress)
  - TLS cert validation (deploy docs; not unit-tested)

### TEST_ACCEPTANCE_PER_PHASE {aiwb-host-test-0002}
> description: Per-phase acceptance is the phase node's own `acceptance` prop
> type: test-note
> note: |
  Each phase in PHASES carries its own acceptance criteria list. A phase
  is "done" when every listed criterion is either:
  - passing a corresponding test (integration or e2e), or
  - verified manually and noted in the CHANGELOG entry for that phase

## WORK_ROOT {aiwb-host-root-0001}
> description: All file paths in this AST-MD are relative to this root.
> type: root
> path: /mnt/mesh_shared/HAUKI/aiwb-host
> alt_win: %LOCALAPPDATA%\aiwb-host
> overrides: |
  If work_root is not writable, fall back to the folder containing this
  AST-MD file. Use `--root=<path>` to override explicitly.

## SOURCE FILES {aiwb-host-source-files}

### DESIGN {aiwb-host-file-0001}
> description: Source design document — full plan + openapi.yaml split
> type: file
> path: DESIGN.md
> role: target
> include: full
> status: active
> responsibilities: |
  - §1: the four compute locations (Sandbox, Host, Peer, External)
  - §2: service registry unification (Service model, net:service:<id>)
  - §3: the reference host protocol (paths, verbs)
  - §4: host security (tokens, scopes, workspace isolation, serve policy)
  - §5: peer federation (mutual consent, shared secret, revocation)
  - §6: the AI's view (listServices / getService / callService / installService)
  - §7: worked examples (pong with Bob, sharing CSV)
  - §8: separation between workbench and host (no shared state)
  - §9: build order — this plan maps 1:1
  - §10: invariants (the gate-every-remote-call rule)

### OPENAPI {aiwb-host-file-0002}
> description: OpenAPI 3.1 contract — authoritative /v1/* surface
> type: file
> path: openapi.yaml
> role: contract
> include: full
> status: active
> responsibilities: |
  The single source of truth for the host's HTTP contract. Every endpoint
  in /v1/* and /.well-known/* is defined here with request/response
  schemas. The reference host implements this file, not the other way
  around. Changes start here and propagate to code.
  
  Includes:
  - /.well-known/workbench-host (public identity)
  - /v1/health, /v1/status
  - /v1/workspaces (CRUD), /v1/workspaces/{id}/exec, /files (GET/POST/DELETE),
    /files/list, /files/mkdir
  - /v1/workspaces/{id}/serve + /serve/{serveId}, /proxy/{wsId}/{serveId}/*
  - /v1/workspaces/{id}/jobs (extension), /jobs/{jobId}, /jobs/{jobId}/cancel
  - /v1/peers, /peers/invitations, /peers/register, /peer-registrations/{peerId},
    /peers/{peerId}/accept, /peers/{peerId}/reject, /peers/{peerId}
  - /v1/audit
  - /v1/tokens, /tokens/{tokenId}

### aiwb-host-file-0003 {aiwb-host-file-0003}
> type: file
> path: package.json
> role: target
> include: full
> status: active

### aiwb-host-file-0004 {aiwb-host-file-0004}
> type: file
> path: src/auth.js
> role: target
> include: full
> status: active

### aiwb-host-file-0005 {aiwb-host-file-0005}
> type: file
> path: src/store.js
> role: target
> include: full
> status: active

### aiwb-host-file-0006 {aiwb-host-file-0006}
> type: file
> path: src/server.js
> role: target
> include: full
> status: active

### aiwb-host-file-0007 {aiwb-host-file-0007}
> type: file
> path: src/router.js
> role: target
> include: full
> status: active

### aiwb-host-file-0008 {aiwb-host-file-0008}
> type: file
> path: src/handlers/workspaces.js
> role: target
> include: full
> status: active

### aiwb-host-file-0009 {aiwb-host-file-0009}
> type: file
> path: test/helpers.js
> role: target
> include: full
> status: active

### aiwb-host-file-0010 {aiwb-host-file-0010}
> type: file
> path: test/workspaces.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0011 {aiwb-host-file-0011}
> type: file
> path: src/util/path.js
> role: target
> include: full
> status: active

### aiwb-host-file-0012 {aiwb-host-file-0012}
> type: file
> path: src/handlers/exec.js
> role: target
> include: full
> status: active

### aiwb-host-file-0013 {aiwb-host-file-0013}
> type: file
> path: src/handlers/files.js
> role: target
> include: full
> status: active

### aiwb-host-file-0014 {aiwb-host-file-0014}
> type: file
> path: test/exec.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0015 {aiwb-host-file-0015}
> type: file
> path: test/files.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0016 {aiwb-host-file-0016}
> type: file
> path: test/audit.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0017 {aiwb-host-file-0017}
> type: file
> path: src/audit.js
> role: target
> include: full
> status: active

### aiwb-host-file-0018 {aiwb-host-file-0018}
> type: file
> path: src/handlers/audit.js
> role: target
> include: full
> status: active

### aiwb-host-file-0019 {aiwb-host-file-0019}
> type: file
> path: src/handlers/tokens.js
> role: target
> include: full
> status: active

### aiwb-host-file-0020 {aiwb-host-file-0020}
> type: file
> path: src/console/index.js
> role: target
> include: full
> status: active

### aiwb-host-file-0021 {aiwb-host-file-0021}
> type: file
> path: src/console/session.js
> role: target
> include: full
> status: active

### aiwb-host-file-0022 {aiwb-host-file-0022}
> type: file
> path: src/console/layout.js
> role: target
> include: full
> status: active

### aiwb-host-file-0023 {aiwb-host-file-0023}
> type: file
> path: src/console/handlers/auth.js
> role: target
> include: full
> status: active

### aiwb-host-file-0024 {aiwb-host-file-0024}
> type: file
> path: src/console/handlers/home.js
> role: target
> include: full
> status: active

### aiwb-host-file-0025 {aiwb-host-file-0025}
> type: file
> path: src/console/handlers/workspaces.js
> role: target
> include: full
> status: active

### aiwb-host-file-0026 {aiwb-host-file-0026}
> type: file
> path: test/console-auth.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0027 {aiwb-host-file-0027}
> type: file
> path: src/peer-store.js
> role: target
> include: full
> status: active

### aiwb-host-file-0028 {aiwb-host-file-0028}
> type: file
> path: src/handlers/peers.js
> role: target
> include: full
> status: active

### aiwb-host-file-0029 {aiwb-host-file-0029}
> type: file
> path: src/console/handlers/peers.js
> role: target
> include: full
> status: active

### aiwb-host-file-0030 {aiwb-host-file-0030}
> type: file
> path: test/peer-register.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0031 {aiwb-host-file-0031}
> type: file
> path: src/index.js
> role: target
> include: full
> status: active

### aiwb-host-file-0032 {aiwb-host-file-0032}
> type: file
> path: src/cli/client.js
> role: target
> include: full
> status: active

### aiwb-host-file-0033 {aiwb-host-file-0033}
> type: file
> path: src/cli/index.js
> role: target
> include: full
> status: active

### aiwb-host-file-0034 {aiwb-host-file-0034}
> type: file
> path: src/cli/commands/status.js
> role: target
> include: full
> status: active

### aiwb-host-file-0035 {aiwb-host-file-0035}
> type: file
> path: src/socket.js
> role: target
> include: full
> status: active

### aiwb-host-file-0036 {aiwb-host-file-0036}
> type: file
> path: test/cli.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0037 {aiwb-host-file-0037}
> type: file
> path: test/helpers-socket.js
> role: target
> include: full
> status: active

### aiwb-host-file-0038 {aiwb-host-file-0038}
> type: file
> path: src/cli/commands/token.js
> role: target
> include: full
> status: active

### aiwb-host-file-0039 {aiwb-host-file-0039}
> type: file
> path: src/cli/commands/workspace.js
> role: target
> include: full
> status: active

### aiwb-host-file-0040 {aiwb-host-file-0040}
> type: file
> path: src/cli/commands/peer.js
> role: target
> include: full
> status: active

### aiwb-host-file-0041 {aiwb-host-file-0041}
> type: file
> path: src/handlers/discovery.js
> role: target
> include: full
> status: active

### aiwb-host-file-0042 {aiwb-host-file-0042}
> type: file
> path: src/serve-registry.js
> role: target
> include: full
> status: active

### aiwb-host-file-0043 {aiwb-host-file-0043}
> type: file
> path: src/handlers/health.js
> role: target
> include: full
> status: active

### aiwb-host-file-0044 {aiwb-host-file-0044}
> type: file
> path: src/handlers/proxy.js
> role: target
> include: full
> status: active

### aiwb-host-file-0045 {aiwb-host-file-0045}
> type: file
> path: src/handlers/serve.js
> role: target
> include: full
> status: active

### aiwb-host-file-0046 {aiwb-host-file-0046}
> type: file
> path: src/console/config-io.js
> role: target
> include: full
> status: active

### aiwb-host-file-0047 {aiwb-host-file-0047}
> type: file
> path: test/cors.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0048 {aiwb-host-file-0048}
> type: file
> path: src/console/handlers/audit.js
> role: target
> include: full
> status: active

### aiwb-host-file-0049 {aiwb-host-file-0049}
> type: file
> path: src/console/handlers/settings.js
> role: target
> include: full
> status: active

### aiwb-host-file-0050 {aiwb-host-file-0050}
> type: file
> path: src/console/handlers/tokens.js
> role: target
> include: full
> status: active

### aiwb-host-file-0051 {aiwb-host-file-0051}
> type: file
> path: src/cli/commands/audit.js
> role: target
> include: full
> status: active

### aiwb-host-file-0052 {aiwb-host-file-0052}
> type: file
> path: src/cli/commands/config.js
> role: target
> include: full
> status: active

### aiwb-host-file-0053 {aiwb-host-file-0053}
> type: file
> path: src/cli/commands/service.js
> role: target
> include: full
> status: active

### aiwb-host-file-0054 {aiwb-host-file-0054}
> type: file
> path: src/cli/commands/start.js
> role: target
> include: full
> status: active

### aiwb-host-file-0055 {aiwb-host-file-0055}
> type: file
> path: README.md
> role: target
> include: full
> status: active

### aiwb-host-file-0056 {aiwb-host-file-0056}
> type: file
> path: test/auth.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0057 {aiwb-host-file-0057}
> type: file
> path: test/proxy.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0058 {aiwb-host-file-0058}
> type: file
> path: test/serve.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0059 {aiwb-host-file-0059}
> type: file
> path: test/serve.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0060 {aiwb-host-file-0060}
> type: file
> path: test/serve.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0062 {aiwb-host-file-0062}
> type: file
> path: bin/aiwb-host.js
> role: target
> include: full
> status: active

### aiwb-host-file-0063 {aiwb-host-file-0063}
> type: file
> path: src/console/password.js
> role: target
> include: full
> status: active

### aiwb-host-file-0064 {aiwb-host-file-0064}
> type: file
> path: test/console-audit.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0065 {aiwb-host-file-0065}
> type: file
> path: test/console-home.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0066 {aiwb-host-file-0066}
> type: file
> path: test/console-peers.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0067 {aiwb-host-file-0067}
> type: file
> path: test/console-settings.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0068 {aiwb-host-file-0068}
> type: file
> path: test/console-tokens.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0069 {aiwb-host-file-0069}
> type: file
> path: test/console-workspaces.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0070 {aiwb-host-file-0070}
> type: file
> path: test/health.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0071 {aiwb-host-file-0071}
> type: file
> path: test/peer-e2e.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0072 {aiwb-host-file-0072}
> type: file
> path: test/peer-invite.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0073 {aiwb-host-file-0073}
> type: file
> path: test/tokens.test.js
> role: target
> include: full
> status: active

### aiwb-host-file-0074 {aiwb-host-file-0074}
> type: file
> path: src/ws.js
> role: target
> include: full
> status: active

### aiwb-host-file-0075 {aiwb-host-file-0075}
> type: file
> path: test/ws.test.js
> role: target
> include: full
> status: active

## SPEC {aiwb-host-spec-0001}

### PROJECT_RULES {aiwb-host-spec-0001}
> description: Long-lived rules the AI must respect across every phase.
> type: spec
> version: v
> doc: |
  ## Invariants (do not break)
  
  1. **Spec-first.** openapi.yaml is the contract. The reference host
     implements it, not the other way around. Any endpoint change starts
     as a spec edit → schema validation → code change. Never the reverse.
  
  2. **Every remote call goes through a gate.** The AI is not more trusted
     than a sandbox. On the host side, this means: every /v1/* route
     requires a bearer token (with documented exceptions for
     /.well-known, /v1/health, and peer registration), and every token's
     scopes are checked per call. No route is privileged by "who's
     calling." This invariant is what makes the system tractable.
  
  3. **The host and the workbench share only JSON-over-HTTP.** No shared
     code, no shared storage, no shared config, no shared lifecycle.
     Either side can be replaced without the other noticing. The
     separation is what makes the system auditable.
  
  4. **The console is separate from the API surface.** /admin is an HTML
     UI with session-cookie auth, driven by owner action. The AI cannot
     see or alter console policy. The console is not in openapi.yaml —
     its own contract lives in docs/console.md.
  
  5. **Serve is always reverse-proxied.** Processes bound 0.0.0.0 are
     rejected; /proxy/{wsId}/{serveId}/* is the only public ingress.
     Auth + CORS are enforced there.
  
  6. **Audit is append-only.** JSONL, rotated daily, no deletes, no
     edits. Both sides (workbench + host) log their own view; comparing
     the two logs is a legitimate audit path.
  
  7. **Isolation is tiered and degrades gracefully.** v1 soft isolation
     is path validation + rlimits + cgroup-v2-where-available. API
     response shapes do not leak the tier. Unsupported features log a
     warning and return success.
  
  8. **Peer pairing is one-directional.** A "peer" is always "someone
     who can call me." Bidirectional pairing is two pairings, one per
     direction. Revocation is immediate (401 on next call).
  
  ## Naming
  
  - **Sandbox** — browser ESM worker in the workbench (not on the host)
  - **Host** — this service, on a machine the user owns
  - **Peer** — someone else's Host
  - **External API** — registered OpenAPI service (third-party infra)
  - **Service** — umbrella; Host, Peer, and External share the
    `net:service:<id>` permission class
  
  ## Non-goals (do not build)
  
  - No authoring — that's the workbench's job
  - No AI — the workbench drives everything
  - No shared state with the workbench — separate storage, config, lifecycle
  - No auth other than bearer tokens on /v1/* (no OAuth flows, no session
    tokens on /v1/* — session cookies are console-only)
  - No write API for audit
  - No direct 0.0.0.0 binds from serve processes
  
  ## Working in this repo
  
  - work_root is /mnt/mesh_shared/HAUKI/aiwb-host (or alt_win)
  - Round-trip check: `hauki round-trip aiwb-host.plan.ast.md` must be a no-op
  - Context files (STATE.GLOBAL.context_files) drive hauki's brief
  - DESIGN.md is the source design; openapi.yaml is the contract; this
    file (aiwb-host.plan.ast.md) is the plan-of-record
  - Each phase is done when its acceptance criteria pass
  - Node IDs are stable — do not rename; other nodes reference them
  
  ## File conventions
  - All imports use @/* alias (maps to src/*)
  - Components are .tsx with Preact + htm; no JSX pragma comments needed.
  - Tests are colocated as *.test.ts next to source; e2e tests live under
    tests/e2e/.                                                   - Each new file gets an INSERT file node in the same round it is
    created.
    Patches to unregistered files are refused by the harness.
    Next free file id: aiwb-host-file-0003

## CHANGELOG {aiwb-host-changelog-0001}
> description: reverse-chronological.
> format: - YYYY-MM-DD · author · NODE_ID · summary
> entries: |
  2026-12-24 · ai · aiwb-host-0001 · v1.0.0 pushed to GitHub — tag v1.0.0, c4rl1to777/aiwb-host on origin/main
  2026-12-24 · ai · aiwb-host-phase-0006 · complete — CLI + daemon + README; v1.0 feature-complete; 136/136 green
  2026-12-24 · ai · aiwb-host-phase-0005 · complete — console peers page + E2E; 115/115 green; full lifecycle verified via console
  2026-12-24 · ai · aiwb-host-phase-0005 · slice 1 — peer federation API; 110/110 green; token delivery sequence verified (accept→poll-once→cleared); revocation immediate (401)
  2026-12-24 · ai · aiwb-host-phase-0004 · complete — serve + proxy; wildcard fix, body-forwarding fix (skip express.json for /proxy/*); 94/94 green
  2026-12-24 · ai · aiwb-host-phase-0003 · complete — console auth, home, workspaces, tokens, audit, settings, peers stub, docs/console.md; 76/76 green
  2026-12-24 · ai · aiwb-host-phase-0003 · slice 1 — console auth + shell + home + workspaces; 61/61 green; all smoke assertions pass
  2026-12-24 · ai · aiwb-host-phase-0002 · note: audit slice accepted after phase transition; audit.test.js now green (45/45)
  2026-12-24 · ai · aiwb-host-phase-0002 · complete — exec, files, audit all green
  2026-12-24 · ai · aiwb-host-phase-0002 · slice 2 — exec + files; 37/37 green; body limit 1mb→50mb? (verify); workspace-create-only scope test added; exec test strengthened
  2026-12-24 · ai · aiwb-host-phase-0002 · slice 1 — scaffold + tokens + workspaces + health; npm test green; ~27 KB across 15 files
  2026-12-24 · ai · aiwb-host-dec-0004 · disambiguate peer paths — poll → /v1/peer-registrations/{peerId}, accept/reject back to /accept and /reject; lint clean
  - 2026-12-24 · ai · aiwb-host-0001 · initial planl from DESIGN.md:
    phases 0000-0007, decisions DEC_001-006, tests TEST_STRATEGY +
    TEST_ACCEPTANCE_PER_PHASE, PROJECT_RULES doc, openapi.yaml registered
    as aiwb-host-file-0002, ROADMAP.NOW/NEXT/LATER/V2 windows populated,
    STATE.GLOBAL filled (phase → phase-0000, focus/goal/instructions set)
