export interface RuntimePagePermissionGrant {
  roleId: string;
  pageId: string;
  canView: boolean;
}

export function allowedRuntimePageIds(roleIds: readonly string[], permissions: readonly RuntimePagePermissionGrant[]): Set<string> {
  const assignedRoleIds = new Set(roleIds);
  return new Set(permissions
    .filter((permission) => permission.canView && assignedRoleIds.has(permission.roleId))
    .map((permission) => permission.pageId));
}
