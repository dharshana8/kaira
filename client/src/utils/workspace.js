export const DEFAULT_WORKSPACE_ID = 'kottravai-default'

export function getWorkspaceClusterParams(activeWorkspace) {
  if (!activeWorkspace?.id || activeWorkspace.id === DEFAULT_WORKSPACE_ID) return {}
  return { cluster: activeWorkspace.id }
}
