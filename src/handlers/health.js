const STARTED_AT = Date.now();

export function makeHealthHandler() {
  return (req, res) => {
    res.status(200).json({
      ok: true,
      uptimeMs: Date.now() - STARTED_AT,
      version: '0.1.0',
    });
  };
}

export function makeStatusHandler(store) {
  return (req, res) => {
    const workspaces = store.listWorkspaces();
    res.status(200).json({
      workspaces: workspaces.length,
      processes: 0,
      peers: 0,
      resourceUse: { cpuPct: 0, memMb: 0, diskMb: 0 },
    });
  };
}