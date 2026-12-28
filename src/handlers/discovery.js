export function makeDiscoveryHandler(store) {
  return (req, res) => {
    const host = store.getHost();
    res.status(200).json({
      version: '1.0.0',
      protocolVersion: 'v1',
      id: host.id,
      name: host.name,
      owner: host.owner,
      capabilities: ['workspaces.list', ...host.capabilities],
    });
  };
}
