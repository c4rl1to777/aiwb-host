# Console UI (`/admin`)

The console is the human control plane for an AI Workbench Host. It is a
server-rendered HTML UI served by the same Express app as the `/v1` API,
mounted under `/admin`. It is **not** part of `openapi.yaml` — the console
uses session cookies, while `/v1` uses bearer tokens.

## Authentication

The console has a single admin password, stored as a scrypt hash in
`config.json`:

```json
{
  "passwordHash": { "algo": "scrypt", "salt": "<hex>", "hash": "<hex>" }
}