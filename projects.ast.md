# AIWB_HOST_MANIFEST {aiwb-host-manifest-0001}
> description: manifest wrapping aiwb-host.plan.ast.md as a single project-ref.
> type: manifest
> note: |
  Exists only because world.js requires manifest children to be
  type: project-ref. The ai-workbench project itself lives entirely inside
  aiwb-host.plan.ast.md (self-contained: no separate .state.ast.md).

## AI-workbench host {proj-ref-aiwb-host}
> type: project-ref
> plan: aiwb-host.plan.ast.md
> name: aiwb-host
> description: Local AI Workbench host workspace service.

