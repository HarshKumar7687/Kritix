import { randomUUID } from "node:crypto";

type GeneratedPageIdentity = {
  id: string;
  name: string;
  slug: string;
};

type BbpRoleAccess = Map<string, { name: string; pageNames: string[] }>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizedPageIdentity(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function resolvePageAlias(reference: string, pages: GeneratedPageIdentity[]): string {
  if (pages.some((page) => page.slug === reference)) return reference;

  const alias = normalizedPageIdentity(reference).replace(/-\d+$/, "");
  if (!alias) return reference;

  const matches = pages.filter((page) =>
    [page.name, page.slug, page.id].some((identity) => normalizedPageIdentity(identity) === alias),
  );
  return matches.length === 1 ? matches[0]!.slug : reference;
}

function requestedPageSlug(value: string): string {
  return normalizedPageIdentity(value);
}

export function preserveRequestedPages(value: unknown, requirements?: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.pages) || !isRecord(requirements)) return value;
  const requestedPages = Array.isArray(requirements.requestedPages)
    ? requirements.requestedPages
    : Array.isArray(requirements.pages) ? requirements.pages : [];
  if (requestedPages.length === 0) return value;

  const pages = [...value.pages];
  let roles: unknown = value.roles;
  for (const requested of requestedPages) {
    if (typeof requested !== "string") continue;
    const name = requested.trim();
    const slug = requestedPageSlug(name);
    if (!name || !slug) continue;

    const matches = pages.filter((page) =>
      isRecord(page) &&
      [page.name, page.slug, page.id].some((identity) =>
        typeof identity === "string" && normalizedPageIdentity(identity) === slug,
      ),
    );
    if (matches.length > 1) continue;
    if (matches.length === 1) {
      const page = matches[0];
      if (!isRecord(page)) continue;
      const conflictingSlug = pages.some((candidate) =>
        candidate !== page && isRecord(candidate) && candidate.slug === slug,
      );
      if (conflictingSlug) continue;
      const previousSlug = page.slug;
      pages[pages.indexOf(page)] = { ...page, name, slug };
      if (typeof previousSlug === "string" && previousSlug !== slug &&
          pages.filter((candidate) => isRecord(candidate) && candidate.slug === previousSlug).length === 0 &&
          Array.isArray(roles)) {
        roles = roles.map((role) => {
          if (!isRecord(role) || !Array.isArray(role.pages)) return role;
          return { ...role, pages: role.pages.map((grant) => grant === previousSlug ? slug : grant) };
        });
      }
      continue;
    }

    pages.push({
      id: randomUUID(),
      name,
      slug,
      ast: {
        schemaVersion: 1,
        root: [
          { id: randomUUID(), type: "Heading", props: { text: name } },
          { id: randomUUID(), type: "Text", props: { text: `Use this page to manage ${name.toLowerCase()}.` } },
        ],
      },
    });
  }
  return { ...value, pages, ...(roles === value.roles ? {} : { roles }) };
}

export function pagesGrantedToGeneratedRole<T extends { slug: string }>(rolePageSlugs: string[], pages: T[]): T[] {
  const grantedSlugs = new Set(rolePageSlugs);
  return pages.filter((page) => grantedSlugs.has(page.slug));
}

export function resolveGeneratedRolePageAliases(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.pages) || !Array.isArray(value.roles)) return value;
  const pages = value.pages.filter((page): page is GeneratedPageIdentity =>
    isRecord(page) &&
    typeof page.id === "string" &&
    typeof page.name === "string" &&
    typeof page.slug === "string",
  );

  return {
    ...value,
    roles: value.roles.map((role) => {
      if (!isRecord(role) || !Array.isArray(role.pages)) return role;
      return {
        ...role,
        pages: role.pages.map((reference) =>
          typeof reference === "string" ? resolvePageAlias(reference, pages) : reference,
        ),
      };
    }),
  };
}

function markdownCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function getBbpRoleAccess(requirements: unknown): BbpRoleAccess | undefined {
  if (!isRecord(requirements) || typeof requirements.description !== "string") return undefined;
  const lines = requirements.description.split(/\r?\n/);
  const headings = lines
    .map((line, index) => ({ line, index, match: /^(#{1,6})\s*(?:\d+(?:\.\d+)*\.?\s*)?Roles and Page Access\b.*$/i.exec(line) }))
    .filter((entry) => entry.match);
  if (headings.length !== 1) return undefined;

  const heading = headings[0]!;
  const sectionEnd = lines.findIndex((line, index) => {
    const nextHeading = /^(#{1,6})\s/.exec(line);
    return index > heading.index && nextHeading !== null && nextHeading[1]!.length <= heading.match![1]!.length;
  });
  const sectionLines = lines.slice(heading.index + 1, sectionEnd < 0 ? undefined : sectionEnd);
  const tables: string[][][] = [];
  for (let index = 0; index < sectionLines.length - 1; index += 1) {
    if (!sectionLines[index]!.includes("|") || !sectionLines[index + 1]!.includes("|")) continue;
    const header = markdownCells(sectionLines[index]!);
    const separator = markdownCells(sectionLines[index + 1]!);
    if (header.length !== separator.length || !separator.every((cell) => /^:?-{3,}:?$/.test(cell))) continue;
    const isPageAccessTable =
      header.some((cell) => cell.toLowerCase() === "page") &&
      header.some((cell) => cell.toLowerCase() === "role access");
    const isRoleGrantsTable =
      header.some((cell) => cell.toLowerCase() === "role") &&
      header.some((cell) => cell.toLowerCase().startsWith("page grants"));
    if (!isPageAccessTable && !isRoleGrantsTable) continue;

    const rows: string[][] = [];
    for (index += 2; index < sectionLines.length && sectionLines[index]!.includes("|"); index += 1) {
      rows.push(markdownCells(sectionLines[index]!));
    }
    tables.push([header, ...rows]);
  }
  if (tables.length !== 1) return undefined;

  const [header, ...rows] = tables[0]!;
  if (rows.length === 0 || rows.some((row) => row.length !== header!.length)) return undefined;

  const roleColumn = header!.findIndex((cell) => cell.toLowerCase() === "role");
  const grantsColumn = header!.findIndex((cell) => cell.toLowerCase().startsWith("page grants"));
  if (roleColumn >= 0 && grantsColumn >= 0) {
    const roleAccess: BbpRoleAccess = new Map();
    for (const row of rows) {
      const roleName = row[roleColumn]?.trim();
      const grants = row[grantsColumn]?.trim();
      if (!roleName || !grants) return undefined;
      if (/^(?:-|—|none|no access)$/i.test(grants)) continue;
      const pageNames = grants
        .split(/,|;|<br\s*\/?>/i)
        .map((entry) => entry.replace(/\s*\(\s*`?[a-z0-9-]+`?\s*\)\s*$/i, "").trim())
        .filter(Boolean);
      if (pageNames.length === 0) continue;
      roleAccess.set(roleName.toLowerCase(), { name: roleName, pageNames });
    }
    return roleAccess.size > 0 ? roleAccess : undefined;
  }

  const pageColumn = header!.findIndex((cell) => cell.toLowerCase() === "page");
  const accessColumn = header!.findIndex((cell) => cell.toLowerCase() === "role access");

  const roleAccess: BbpRoleAccess = new Map();
  const seenPages = new Set<string>();
  for (const row of rows) {
    const pageName = row[pageColumn]?.trim();
    const access = row[accessColumn]?.trim();
    if (!pageName || !access) return undefined;
    const pageKey = normalizedPageIdentity(pageName);
    if (!pageKey || seenPages.has(pageKey)) return undefined;
    seenPages.add(pageKey);

    if (/^(?:-|—|none|no access)$/i.test(access)) continue;
    const roleNames = access.split(/,|;|<br\s*\/?>/i).map((name) => name.trim()).filter(Boolean);
    if (roleNames.length === 0) return undefined;
    for (const name of roleNames) {
      const key = name.toLowerCase();
      const existing = roleAccess.get(key);
      if (existing) {
        existing.pageNames.push(pageName);
      } else {
        roleAccess.set(key, { name, pageNames: [pageName] });
      }
    }
  }
  return roleAccess.size > 0 ? roleAccess : undefined;
}

export function normalizeGeneratedRoleNames(
  originalValue: unknown,
  repairedValue: unknown,
  requirements: unknown,
): unknown {
  if (!isRecord(originalValue) || !Array.isArray(originalValue.roles) ||
    !isRecord(repairedValue) || !Array.isArray(repairedValue.roles)) return repairedValue;

  const canonicalNames = new Map<string, string>();
  for (const role of originalValue.roles) {
    if (isRecord(role) && typeof role.name === "string") {
      const key = role.name.trim().toLowerCase();
      if (!canonicalNames.has(key)) canonicalNames.set(key, role.name.trim());
    }
  }
  const bbpRoleAccess = getBbpRoleAccess(requirements);
  for (const [key, role] of bbpRoleAccess ?? []) canonicalNames.set(key, role.name);

  return {
    ...repairedValue,
    roles: repairedValue.roles.map((role) => {
      if (!isRecord(role) || typeof role.name !== "string") return role;
      const canonicalName = canonicalNames.get(role.name.trim().toLowerCase());
      return canonicalName ? { ...role, name: canonicalName } : role;
    }),
  };
}

function resolveBbpPageGrant(pageName: string, pages: unknown[]): string | undefined | null {
  const identity = normalizedPageIdentity(pageName);
  if (!identity) return null;
  const matches = pages.filter((page): page is GeneratedPageIdentity =>
    isRecord(page) &&
    typeof page.id === "string" &&
    typeof page.name === "string" &&
    typeof page.slug === "string" &&
    [page.name, page.slug, page.id].some((value) => normalizedPageIdentity(value) === identity),
  );
  const slugs = [...new Set(matches.map((page) => page.slug))];
  if (slugs.length > 1) return null;
  return slugs[0];
}

export function restoreBbpDeclaredRolePages(
  originalValue: unknown,
  value: unknown,
  requirements: unknown,
): unknown {
  if (!isRecord(originalValue) || !Array.isArray(originalValue.roles) ||
    !isRecord(value) || !Array.isArray(value.pages) || !Array.isArray(value.roles)) return value;
  const bbpRoleAccess = getBbpRoleAccess(requirements);
  if (!bbpRoleAccess) return value;

  const pages = [...value.pages];
  const addedPages = new Set<string>();
  for (const role of value.roles) {
    if (!isRecord(role) || typeof role.name !== "string" || !Array.isArray(role.pages)) continue;
    const declaredRole = bbpRoleAccess.get(role.name.trim().toLowerCase());
    if (!declaredRole) continue;

    for (const grant of role.pages) {
      if (typeof grant !== "string" || pages.some((page) => isRecord(page) && page.slug === grant)) continue;
      const matchingNames = declaredRole.pageNames.filter((pageName) => normalizedPageIdentity(pageName) === grant);
      if (matchingNames.length !== 1 || addedPages.has(grant)) continue;
      const pageName = matchingNames[0]!;
      const allGrantingRolesAreDeclared = value.roles
        .filter((candidate): candidate is Record<string, unknown> =>
          isRecord(candidate) && Array.isArray(candidate.pages) && candidate.pages.includes(grant),
        )
        .every((candidate) => {
          if (typeof candidate.name !== "string") return false;
          const access = bbpRoleAccess.get(candidate.name.trim().toLowerCase());
          return access?.pageNames.some((name) => normalizedPageIdentity(name) === grant) === true;
        });
      if (!allGrantingRolesAreDeclared) continue;
      if (pages.some((page) => isRecord(page) &&
        [page.name, page.id, page.slug].some((identity) =>
          typeof identity === "string" && normalizedPageIdentity(identity) === grant,
        ))) continue;

      pages.push({
        id: grant,
        name: pageName,
        slug: grant,
        ast: {
          schemaVersion: 1,
          root: [{ id: randomUUID(), type: "Heading", props: { text: pageName } }],
        },
      });
      addedPages.add(grant);
    }
  }
  return pages.length === value.pages.length ? value : { ...value, pages };
}

export function getRoleGrantRepairIssues(
  originalValue: unknown,
  repairedValue: unknown,
  requirements?: unknown,
): string[] {
  if (!isRecord(originalValue) || !Array.isArray(originalValue.roles)) return ["The original role list is invalid."];
  if (!isRecord(repairedValue) || !Array.isArray(repairedValue.roles)) return ["The repaired role list is missing."];

  const resolvedRepaired = resolveGeneratedRolePageAliases(repairedValue);
  const resolvedOriginal = resolveGeneratedRolePageAliases({
    ...originalValue,
    pages: isRecord(repairedValue) ? repairedValue.pages : undefined,
  });
  if (!isRecord(resolvedOriginal) || !Array.isArray(resolvedOriginal.roles) ||
    !isRecord(resolvedRepaired) || !Array.isArray(resolvedRepaired.roles)) {
    return ["The role list could not be checked safely."];
  }

  const roleKey = (role: unknown): string | undefined =>
    isRecord(role) && typeof role.name === "string" ? role.name.trim().toLowerCase() : undefined;
  const originalRoles = new Map<string, Record<string, unknown>>();
  const repairedRoles = new Map<string, Record<string, unknown>>();
  const bbpRoleAccess = getBbpRoleAccess(requirements);
  const issues: string[] = [];
  for (const role of resolvedOriginal.roles) {
    const key = roleKey(role);
    if (!key || !isRecord(role) || !Array.isArray(role.pages) || !role.pages.every((page) => typeof page === "string")) {
      issues.push("The original role or its page grants are malformed and cannot be preserved safely.");
      continue;
    }
    if (originalRoles.has(key)) {
      issues.push(`The original role name "${role.name}" is ambiguous and cannot be preserved safely.`);
      continue;
    }
    originalRoles.set(key, role);
  }
  for (const role of resolvedRepaired.roles) {
    const key = roleKey(role);
    if (!key || !isRecord(role)) continue;
    if (repairedRoles.has(key)) {
      issues.push(`The repair returned duplicate role "${role.name}".`);
      continue;
    }
    repairedRoles.set(key, role);
  }

  for (const [name, role] of originalRoles) {
    const repaired = repairedRoles.get(name);
    if (!repaired) {
      issues.push(`The repair removed role "${String(role.name)}".`);
      continue;
    }

    const requiredGrants = Array.isArray(role.pages) ? role.pages : [];
    const actualGrants = Array.isArray(repaired.pages) ? repaired.pages : [];
    for (const grant of requiredGrants) {
      if (typeof grant === "string" && !actualGrants.includes(grant)) {
        issues.push(`The repair removed the "${String(role.name)}" page grant "${grant}".`);
      }
    }
    for (const grant of actualGrants) {
      if (typeof grant === "string" && !requiredGrants.includes(grant)) {
        issues.push(`The repair added an unrequested "${String(role.name)}" page grant "${grant}".`);
      }
    }
  }
  for (const name of repairedRoles.keys()) {
    if (originalRoles.has(name)) continue;
    const role = repairedRoles.get(name)!;
    const requestedRole = bbpRoleAccess?.get(name);
    if (!requestedRole) {
      issues.push(`The repair added an unrequested role "${String(role.name)}".`);
      continue;
    }
    const expectedGrants = new Set<string>();
    let ambiguousPage = false;
    for (const pageName of requestedRole.pageNames) {
      const slug = resolveBbpPageGrant(pageName, isRecord(repairedValue) && Array.isArray(repairedValue.pages)
        ? repairedValue.pages
        : []);
      if (slug === null) ambiguousPage = true;
      else if (slug) expectedGrants.add(slug);
    }
    if (ambiguousPage) {
      issues.push(`The BBP page access for role "${requestedRole.name}" is ambiguous and cannot be repaired safely.`);
      continue;
    }
    const actualGrants = Array.isArray(role.pages) ? role.pages : [];
    if (!actualGrants.every((grant) => typeof grant === "string") || expectedGrants.size === 0) {
      issues.push(`The BBP does not specify a safe, non-empty page grant set for role "${requestedRole.name}".`);
      continue;
    }
    const actualSet = new Set(actualGrants as string[]);
    if (actualSet.size !== actualGrants.length ||
      actualSet.size !== expectedGrants.size ||
      [...actualSet].some((grant) => !expectedGrants.has(grant))) {
      issues.push(`The repair grants role "${requestedRole.name}" page access that does not exactly match the unambiguous BBP page access.`);
    }
  }
  return issues;
}

