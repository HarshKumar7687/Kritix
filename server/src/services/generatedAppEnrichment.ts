import type {
  ComponentNode,
  GeneratedAppDataPermission,
  GeneratedAppEntity,
  GeneratedAppPage,
  GeneratedAppPlan,
  GeneratedAppRole,
  GeneratedAppUser,
  GeneratedAppWorkflow,
} from "@kritix/shared";

export const DEFAULT_GENERATED_APP_USER_PASSWORD = "12345";

function isAdminLikeRole(roleName: string): boolean {
  return /\b(?:admin|administrator|owner|super|manager|director|lead|hr|coordinator|supervisor)\b/i.test(roleName);
}

function isReadOnlyRole(roleName: string): boolean {
  return /\b(?:viewer|guest|read-?only|auditor|observer)\b/i.test(roleName);
}

function slugPart(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function collectPageEntityActions(
  nodes: ComponentNode[],
  actionsByEntity: Map<string, Set<"create" | "update" | "delete">>,
): void {
  for (const node of nodes) {
    if (node.dataAction) {
      const key = node.dataAction.entityName.toLowerCase();
      const set = actionsByEntity.get(key) ?? new Set<"create" | "update" | "delete">();
      set.add(node.dataAction.action);
      actionsByEntity.set(key, set);
    }
    if (node.children) collectPageEntityActions(node.children, actionsByEntity);
  }
}

function entityFieldNames(entity: GeneratedAppEntity): {
  all: string[];
  writable: string[];
  ownerEmailField?: string;
} {
  const all = [entity.primaryKey.name, ...entity.fields.map((field) => field.name)];
  const writable = [
    entity.primaryKey.name,
    ...entity.fields.filter((field) => !field.autoNumber).map((field) => field.name),
  ];
  const emailField = entity.fields.find((field) =>
    field.type === "Email" || /^(?:email|user_email|employee_email|work_email|account_email|owner_email)$/i.test(field.name),
  );
  return {
    all,
    writable,
    ...(emailField ? { ownerEmailField: emailField.name } : {}),
  };
}

function defaultRolesForPlan(pages: GeneratedAppPage[], requestedRoles: string[]): GeneratedAppRole[] {
  const allSlugs = pages.map((page) => page.slug);
  const nonAdminSlugs = pages
    .filter((page) => !/\b(?:admin|settings|audit|manage-users|roles)\b/i.test(`${page.name} ${page.slug}`))
    .map((page) => page.slug);
  const memberSlugs = nonAdminSlugs.length > 0 ? nonAdminSlugs : allSlugs;

  if (requestedRoles.length > 0) {
    return requestedRoles.map((name) => ({
      name,
      description: isAdminLikeRole(name)
        ? `Full management access for ${name}.`
        : isReadOnlyRole(name)
          ? `Read-only access for ${name}.`
          : `Standard workspace access for ${name}.`,
      pages: isAdminLikeRole(name) ? allSlugs : memberSlugs,
    }));
  }

  return [
    {
      name: "Administrator",
      description: "Full administrative access across all pages, records, and workflows.",
      pages: allSlugs,
    },
    {
      name: "Member",
      description: "Standard user access to browse and submit records.",
      pages: memberSlugs,
    },
  ];
}

function defaultDataPermissions(
  plan: Pick<GeneratedAppPlan, "entities" | "pages" | "roles" | "dataPermissions">,
): GeneratedAppDataPermission[] {
  const existing = [...(plan.dataPermissions ?? [])];
  const declaredKeys = new Set(
    existing.map((permission) => `${permission.roleName.toLowerCase()}::${permission.entityName.toLowerCase()}`),
  );

  const pagesBySlug = new Map(plan.pages.map((page) => [page.slug, page]));

  for (const role of plan.roles) {
    const grantedPages = role.pages
      .map((slug) => pagesBySlug.get(slug))
      .filter((page): page is GeneratedAppPage => Boolean(page));
    const actionsByEntity = new Map<string, Set<"create" | "update" | "delete">>();
    for (const page of grantedPages) {
      collectPageEntityActions(page.ast.root, actionsByEntity);
    }

    const adminLike = isAdminLikeRole(role.name);
    const readOnly = isReadOnlyRole(role.name);

    for (const entity of plan.entities) {
      const pairKey = `${role.name.toLowerCase()}::${entity.name.toLowerCase()}`;
      if (declaredKeys.has(pairKey)) continue;
      declaredKeys.add(pairKey);

      const fields = entityFieldNames(entity);
      const pageActions = actionsByEntity.get(entity.name.toLowerCase()) ?? new Set<"create" | "update" | "delete">();
      const canCreate = !readOnly && (adminLike || pageActions.has("create") || !adminLike && plan.roles.length === 1);
      const canUpdate = !readOnly && (adminLike || pageActions.has("update"));
      const canDelete = !readOnly && (adminLike || pageActions.has("delete"));
      const ownRecordsOnly = !adminLike && !readOnly && Boolean(fields.ownerEmailField) && (canCreate || canUpdate);

      existing.push({
        roleName: role.name,
        entityName: entity.name,
        canRead: true,
        canCreate,
        canUpdate,
        canDelete,
        ownRecordsOnly,
        ...(ownRecordsOnly && fields.ownerEmailField ? { ownerField: fields.ownerEmailField } : {}),
        readFields: fields.all,
        writeFields: canCreate || canUpdate ? fields.writable : [],
      });
    }
  }

  return existing.slice(0, 100);
}

function defaultWorkflows(plan: Pick<GeneratedAppPlan, "entities" | "roles" | "workflows">): GeneratedAppWorkflow[] {
  const existing = [...(plan.workflows ?? [])];
  const covered = new Set(
    existing.map((workflow) => `${workflow.entityName.toLowerCase()}::${workflow.event}`),
  );
  const adminRole = plan.roles.find((role) => isAdminLikeRole(role.name)) ?? plan.roles[0];

  for (const entity of plan.entities) {
    if (existing.length >= 40) break;

    const createdKey = `${entity.name.toLowerCase()}::created`;
    if (!covered.has(createdKey) && existing.length < 40) {
      covered.add(createdKey);
      existing.push({
        name: `Notify on new ${entity.name}`,
        enabled: true,
        entityName: entity.name,
        event: "created",
        actions: [
          adminRole
            ? {
              recipientMode: "role",
              roleName: adminRole.name,
              title: `New ${entity.name} created`,
              message: `{{actor.name}} created a new ${entity.name} record ({{recordId}}).`,
              kind: "success",
            }
            : {
              recipientMode: "allUsers",
              title: `New ${entity.name} created`,
              message: `{{actor.name}} created a new ${entity.name} record ({{recordId}}).`,
              kind: "success",
            },
        ],
      });
    }

    const updatedKey = `${entity.name.toLowerCase()}::updated`;
    if (!covered.has(updatedKey) && existing.length < 40) {
      covered.add(updatedKey);
      existing.push({
        name: `Notify on ${entity.name} update`,
        enabled: true,
        entityName: entity.name,
        event: "updated",
        actions: [
          {
            recipientMode: "actorAndOwner",
            title: `${entity.name} updated`,
            message: `{{actor.name}} updated ${entity.name} ({{recordId}}).`,
            kind: "info",
          },
        ],
      });
    }

    const deletedKey = `${entity.name.toLowerCase()}::deleted`;
    if (adminRole && !covered.has(deletedKey) && existing.length < 40) {
      covered.add(deletedKey);
      existing.push({
        name: `Alert on ${entity.name} deletion`,
        enabled: true,
        entityName: entity.name,
        event: "deleted",
        actions: [
          {
            recipientMode: "role",
            roleName: adminRole.name,
            title: `${entity.name} deleted`,
            message: `{{actor.name}} deleted a ${entity.name} record ({{recordId}}).`,
            kind: "warning",
          },
        ],
      });
    }
  }

  return existing.slice(0, 40);
}

function defaultUsers(
  appName: string,
  roles: GeneratedAppRole[],
  existingUsers: GeneratedAppUser[] = [],
): GeneratedAppUser[] {
  const domain = `${slugPart(appName) || "kritix"}.app`;
  const users: GeneratedAppUser[] = [];
  const usedEmails = new Set<string>();

  for (const user of existingUsers) {
    const email = user.email.trim().toLowerCase();
    if (!email || usedEmails.has(email)) continue;
    usedEmails.add(email);
    users.push({
      name: user.name.trim(),
      email,
      roleNames: user.roleNames.length > 0 ? user.roleNames : (roles[0] ? [roles[0].name] : []),
    });
  }

  const coveredRoles = new Set(users.flatMap((user) => user.roleNames.map((role) => role.toLowerCase())));

  for (const role of roles) {
    if (users.length >= 30) break;
    if (coveredRoles.has(role.name.toLowerCase())) continue;

    const baseLocal = slugPart(role.name) || "user";
    let candidateEmail = `${baseLocal}@${domain}`;
    let counter = 2;
    while (usedEmails.has(candidateEmail)) {
      candidateEmail = `${baseLocal}${counter}@${domain}`;
      counter += 1;
    }
    usedEmails.add(candidateEmail);
    users.push({
      name: `${role.name} User`,
      email: candidateEmail,
      roleNames: [role.name],
    });
  }

  if (users.length === 0) {
    users.push({
      name: "App Administrator",
      email: `admin@${domain}`,
      roleNames: roles[0] ? [roles[0].name] : [],
    });
  }

  return users.slice(0, 30);
}

export interface EnrichedGeneratedAppPlan extends GeneratedAppPlan {
  workflows: GeneratedAppWorkflow[];
  dataPermissions: GeneratedAppDataPermission[];
  users: GeneratedAppUser[];
}

export function enrichGeneratedAppPlanResources(
  plan: GeneratedAppPlan,
  options: { appName?: string | undefined; requestedRoles?: string[] | undefined } = {},
): EnrichedGeneratedAppPlan {
  const roles = plan.roles.length > 0
    ? plan.roles
    : defaultRolesForPlan(plan.pages, options.requestedRoles ?? []);

  const withRoles = { ...plan, roles };
  const dataPermissions = defaultDataPermissions(withRoles);
  const workflows = defaultWorkflows(withRoles);
  const users = defaultUsers(options.appName || "kritix", roles, plan.users ?? []);

  return {
    ...withRoles,
    workflows,
    dataPermissions,
    users,
  };
}
