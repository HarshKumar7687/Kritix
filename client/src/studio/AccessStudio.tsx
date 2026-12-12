import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { AppPage, AppPagePermissionDefinition, AppRoleDefinition, EndUserAccountDefinition } from "@kritix/shared";
import { apiRequest } from "../api/client.js";
import { DataPermissionPanel } from "./DataPermissionPanel.js";
import { PasswordVisibilityInput } from "../PasswordVisibilityInput.js";

type AccessSubTab = "roles" | "data" | "users";

export function AccessStudio({ appId, appSlug, isPublished, pages, token }: { appId: string; appSlug: string; isPublished: boolean; pages: AppPage[]; token: string }) {
  const [subTab, setSubTab] = useState<AccessSubTab>("roles");
  const [roles, setRoles] = useState<AppRoleDefinition[]>([]);
  const [accounts, setAccounts] = useState<EndUserAccountDefinition[]>([]);
  const [permissions, setPermissions] = useState<AppPagePermissionDefinition[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [accountRoleDrafts, setAccountRoleDrafts] = useState<Record<string, string[]>>({});
  const [roleName, setRoleName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [userName, setUserName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userPassword, setUserPassword] = useState("");
  const [userRoleDraft, setUserRoleDraft] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("");
  const [userPage, setUserPage] = useState(1);
  const usersPerPage = 12;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (): Promise<void> => {
    const [roleResult, accountResult, permissionResult] = await Promise.all([
      apiRequest<{ roles: AppRoleDefinition[] }>(`/api/apps/${appId}/roles`, {}, token),
      apiRequest<{ accounts: EndUserAccountDefinition[] }>(`/api/apps/${appId}/end-users`, {}, token),
      apiRequest<{ permissions: AppPagePermissionDefinition[] }>(`/api/apps/${appId}/page-permissions`, {}, token),
    ]);
    setRoles(roleResult.roles);
    setAccounts(accountResult.accounts);
    setPermissions(permissionResult.permissions);
    setSelectedRoleId((current) => roleResult.roles.some((role) => role.id === current) ? current : roleResult.roles[0]?.id ?? "");
    setAccountRoleDrafts(Object.fromEntries(accountResult.accounts.map((account) => [account.id, [...account.roleIds]])));
  }, [appId, token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void refresh()
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Access settings could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const withBusy = async (operation: () => Promise<void>, successMessage: string): Promise<void> => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
      await refresh();
      setNotice(successMessage);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The access setting could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const createRole = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await withBusy(async () => {
      await apiRequest<{ role: AppRoleDefinition }>(`/api/apps/${appId}/roles`, {
        method: "POST", body: JSON.stringify({ name: roleName.trim(), description: roleDescription.trim() || undefined }),
      }, token);
      setRoleName("");
      setRoleDescription("");
    }, "Role created.");
  };

  const updateRole = async (role: AppRoleDefinition, name: string, description: string): Promise<void> => {
    await withBusy(async () => {
      await apiRequest<{ role: AppRoleDefinition }>(`/api/apps/${appId}/roles/${role.id}`, {
        method: "PATCH", body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      }, token);
    }, "Role updated.");
  };

  const deleteRole = async (role: AppRoleDefinition): Promise<void> => {
    if (!window.confirm(`Delete the ${role.name} role? Accounts will lose this role and its page/data access.`)) return;
    await withBusy(async () => {
      await apiRequest<void>(`/api/apps/${appId}/roles/${role.id}`, { method: "DELETE" }, token);
    }, "Role deleted.");
  };

  const createAccount = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await withBusy(async () => {
      await apiRequest<{ account: EndUserAccountDefinition }>(`/api/apps/${appId}/end-users`, {
        method: "POST",
        body: JSON.stringify({ name: userName.trim(), email: userEmail.trim(), password: userPassword, roleIds: userRoleDraft }),
      }, token);
      setUserName("");
      setUserEmail("");
      setUserPassword("");
      setUserRoleDraft([]);
    }, "End-user account created.");
  };

  const saveAccountRoles = async (account: EndUserAccountDefinition): Promise<void> => {
    await withBusy(async () => {
      await apiRequest<{ account: EndUserAccountDefinition }>(`/api/apps/${appId}/end-users/${account.id}`, {
        method: "PATCH", body: JSON.stringify({ roleIds: accountRoleDrafts[account.id] ?? [] }),
      }, token);
    }, `Roles saved for ${account.name}.`);
  };

  const setAccountActive = async (account: EndUserAccountDefinition, isActive: boolean): Promise<void> => {
    await withBusy(async () => {
      await apiRequest<{ account: EndUserAccountDefinition }>(`/api/apps/${appId}/end-users/${account.id}`, {
        method: "PATCH", body: JSON.stringify({ isActive }),
      }, token);
    }, `${account.name} ${isActive ? "activated" : "deactivated"}.`);
  };

  const deleteAccount = async (account: EndUserAccountDefinition): Promise<void> => {
    if (!window.confirm(`Delete the end-user account for ${account.email}?`)) return;
    await withBusy(async () => {
      await apiRequest<void>(`/api/apps/${appId}/end-users/${account.id}`, { method: "DELETE" }, token);
    }, "End-user account deleted.");
  };

  const selectedRole = roles.find((role) => role.id === selectedRoleId);
  const selectedRolePermissions = useMemo(() => permissions.filter((permission) => permission.roleId === selectedRoleId), [permissions, selectedRoleId]);
  const hasPageAccess = (pageId: string): boolean => selectedRolePermissions.some((permission) => permission.pageId === pageId && permission.canView);

  const setPageAccess = async (page: AppPage, canView: boolean): Promise<void> => {
    if (!selectedRole) return;
    const existing = selectedRolePermissions.find((permission) => permission.pageId === page.id);
    if (!canView && !existing) return;
    await withBusy(async () => {
      if (!canView) {
        if (existing) await apiRequest<void>(`/api/apps/${appId}/page-permissions/${existing.id}`, { method: "DELETE" }, token);
      } else {
        await apiRequest<{ permission: AppPagePermissionDefinition }>(`/api/apps/${appId}/page-permissions`, {
          method: "PUT", body: JSON.stringify({ roleId: selectedRole.id, pageId: page.id, canView }),
        }, token);
      }
    }, `${page.name} access ${canView ? "granted" : "removed"} for ${selectedRole.name}.`);
  };

  const filteredAccounts = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    return accounts.filter((account) => {
      if (userRoleFilter && !account.roleIds.includes(userRoleFilter)) return false;
      if (!query) return true;
      return account.name.toLowerCase().includes(query) || account.email.toLowerCase().includes(query);
    });
  }, [accounts, userRoleFilter, userSearch]);

  const totalUserPages = Math.max(1, Math.ceil(filteredAccounts.length / usersPerPage));
  const pagedAccounts = filteredAccounts.slice((userPage - 1) * usersPerPage, userPage * usersPerPage);

  const roleCheckboxes = (value: string[], onChange: (next: string[]) => void, prefix: string) => (
    <div className="access-role-choices">{roles.length ? roles.map((role) => <label key={`${prefix}-${role.id}`}><input type="checkbox" checked={value.includes(role.id)} disabled={busy} onChange={(event) => onChange(event.currentTarget.checked ? [...value, role.id] : value.filter((id) => id !== role.id))} /><span>{role.name}</span></label>) : <small>Create a role before assigning one.</small>}</div>
  );

  return (
    <section className="access-studio">
      <div className="backend-section-heading">
        <div>
          <p className="backend-eyebrow">APP ACCESS & RBAC</p>
          <h2>Roles, permissions &amp; app users</h2>
          <p>Define roles, restrict entity/row-level data access, and manage application user accounts.</p>
        </div>
        <div className="access-subtabs" role="tablist" aria-label="Access sections">
          <button type="button" role="tab" aria-selected={subTab === "roles"} className={subTab === "roles" ? "is-active" : ""} onClick={() => setSubTab("roles")}>
            Roles &amp; Pages <i>{roles.length}</i>
          </button>
          <button type="button" role="tab" aria-selected={subTab === "data"} className={subTab === "data" ? "is-active" : ""} onClick={() => setSubTab("data")}>
            Data Permissions
          </button>
          <button type="button" role="tab" aria-selected={subTab === "users"} className={subTab === "users" ? "is-active" : ""} onClick={() => setSubTab("users")}>
            App Users <i>{accounts.length}</i>
          </button>
        </div>
      </div>

      {error && <div className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></div>}
      {notice && <div className="backend-notice" role="status">✓ {notice}</div>}

      {loading ? (
        <div className="backend-loading"><span className="workspace-spinner" /><p>Loading access settings…</p></div>
      ) : subTab === "roles" ? (
        <div className="access-columns">
          <section className="access-panel">
            <div className="access-panel-heading"><div><h3>Roles</h3><p>Roles belong to this app.</p></div><span>{roles.length}</span></div>
            <form className="access-create-role" onSubmit={(event) => void createRole(event)}>
              <label>Role name<input required maxLength={80} value={roleName} onChange={(event) => setRoleName(event.currentTarget.value)} placeholder="e.g. Employee" /></label>
              <label>Description<input maxLength={500} value={roleDescription} onChange={(event) => setRoleDescription(event.currentTarget.value)} placeholder="Optional" /></label>
              <button className="backend-button primary" type="submit" disabled={busy || !roleName.trim()}>＋ Create role</button>
            </form>
            <div className="access-role-list">
              {roles.map((role) => (
                <RoleEditor key={role.id} role={role} disabled={busy} onSave={updateRole} onDelete={deleteRole} onSelect={() => setSelectedRoleId(role.id)} selected={role.id === selectedRoleId} />
              ))}
              {roles.length === 0 && <p className="access-empty">Create roles such as Employee, HR, or Manager.</p>}
            </div>
          </section>
          <section className="access-panel">
            <div className="access-panel-heading"><div><h3>Page access</h3><p>Each role can view selected pages. Users with multiple roles receive their combined page access.</p></div></div>
            {roles.length ? (
              <>
                <label className="access-role-select">
                  Role
                  <select value={selectedRoleId} onChange={(event) => setSelectedRoleId(event.currentTarget.value)}>
                    {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                  </select>
                </label>
                <div className="access-page-list">
                  {pages.map((page) => (
                    <label key={page.id} className="access-page-row">
                      <span><strong>{page.name}</strong><small>/{page.slug}</small></span>
                      <input type="checkbox" checked={hasPageAccess(page.id)} disabled={busy} onChange={(event) => void setPageAccess(page, event.currentTarget.checked)} aria-label={`${hasPageAccess(page.id) ? "Remove" : "Grant"} ${page.name} access for ${selectedRole?.name ?? "role"}`} />
                    </label>
                  ))}
                </div>
                <p className="access-help">Once any page permissions are configured, runtime users can only open pages granted to one of their roles.</p>
              </>
            ) : <p className="access-empty">Create at least one role to assign page access.</p>}
          </section>
        </div>
      ) : subTab === "data" ? (
        <DataPermissionPanel appId={appId} roles={roles} token={token} />
      ) : (
        <section className="access-panel access-users-panel">
          <div className="access-panel-heading">
            <div>
              <h3>Application user accounts</h3>
              <p>Create sign-in accounts for the published app. Application users cannot edit or create apps—they only access permitted pages and data.</p>
            </div>
            <div className="access-user-panel-actions">
              {isPublished ? <a className="backend-button secondary" href={`/live/${encodeURIComponent(appSlug)}`} target="_blank" rel="noopener noreferrer">↗ Open app sign-in</a> : <span className="access-publish-hint">Publish the app to enable sign-in</span>}
              <span>{accounts.length} total</span>
            </div>
          </div>
          <form className="access-create-user" onSubmit={(event) => void createAccount(event)}>
            <label>Name<input required maxLength={120} value={userName} onChange={(event) => setUserName(event.currentTarget.value)} placeholder="Full name" /></label>
            <label>Email<input required type="email" maxLength={254} value={userEmail} onChange={(event) => setUserEmail(event.currentTarget.value)} placeholder="employee@company.com" /></label>
            <label>Password<PasswordVisibilityInput required minLength={5} maxLength={128} value={userPassword} onChange={(event) => setUserPassword(event.currentTarget.value)} placeholder="At least 5 characters" /></label>
            <div className="access-user-role-field"><span>Assign at least one role</span>{roleCheckboxes(userRoleDraft, setUserRoleDraft, "new-user")}</div>
            <button className="backend-button primary" type="submit" disabled={busy || !userName.trim() || !userEmail.trim() || userPassword.length < 5 || userRoleDraft.length === 0}>＋ Create account</button>
          </form>

          {accounts.length > 0 && (
            <div className="access-user-toolbar">
              <label>
                Search users
                <input value={userSearch} placeholder="Search name or email…" onChange={(event) => { setUserSearch(event.currentTarget.value); setUserPage(1); }} />
              </label>
              <label>
                Filter by role
                <select value={userRoleFilter} onChange={(event) => { setUserRoleFilter(event.currentTarget.value); setUserPage(1); }}>
                  <option value="">All roles</option>
                  {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                </select>
              </label>
            </div>
          )}

          <div className="access-account-list">
            {pagedAccounts.map((account) => (
              <article className="access-account-card" key={account.id}>
                <div className="access-account-heading">
                  <div><strong>{account.name}</strong><small>{account.email}</small></div>
                  <span className={`access-account-status${account.isActive ? " is-active" : ""}`}>{account.isActive ? account.mustChangePassword ? "Change password on sign-in" : "Active" : "Disabled"}</span>
                </div>
                <div className="access-account-roles">
                  <span>Roles</span>
                  {roleCheckboxes(accountRoleDrafts[account.id] ?? account.roleIds, (next) => setAccountRoleDrafts((current) => ({ ...current, [account.id]: next })), account.id)}
                </div>
                <div className="access-account-actions">
                  <button type="button" className="backend-button secondary" disabled={busy || JSON.stringify(accountRoleDrafts[account.id] ?? account.roleIds) === JSON.stringify(account.roleIds)} onClick={() => void saveAccountRoles(account)}>Save roles</button>
                  <button type="button" className="backend-button secondary" disabled={busy} onClick={() => void setAccountActive(account, !account.isActive)}>{account.isActive ? "Disable account" : "Activate account"}</button>
                  <button type="button" className="backend-button danger" disabled={busy} onClick={() => void deleteAccount(account)}>Delete</button>
                </div>
              </article>
            ))}
            {filteredAccounts.length === 0 && <p className="access-empty">{accounts.length ? "No accounts match that search or role filter." : "No end-user accounts yet."}</p>}
          </div>

          {filteredAccounts.length > usersPerPage && (
            <div className="backend-pagination">
              <span>Showing {(userPage - 1) * usersPerPage + 1}–{Math.min(userPage * usersPerPage, filteredAccounts.length)} of {filteredAccounts.length}</span>
              <div>
                <button type="button" className="backend-button secondary" disabled={userPage <= 1} onClick={() => setUserPage((p) => p - 1)}>← Previous</button>
                <span>Page {userPage} of {totalUserPages}</span>
                <button type="button" className="backend-button secondary" disabled={userPage >= totalUserPages} onClick={() => setUserPage((p) => p + 1)}>Next →</button>
              </div>
            </div>
          )}
        </section>
      )}
    </section>
  );
}

function RoleEditor({ role, selected, disabled, onSave, onDelete, onSelect }: {
  role: AppRoleDefinition;
  selected: boolean;
  disabled: boolean;
  onSave: (role: AppRoleDefinition, name: string, description: string) => Promise<void>;
  onDelete: (role: AppRoleDefinition) => Promise<void>;
  onSelect: () => void;
}) {
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? "");
  useEffect(() => { setName(role.name); setDescription(role.description ?? ""); }, [role.name, role.description]);
  const dirty = name.trim() !== role.name || description.trim() !== (role.description ?? "");
  return (
    <article className={`access-role-card${selected ? " is-selected" : ""}`}>
      <button className="access-role-title" type="button" onClick={onSelect} aria-pressed={selected}><strong>{role.name}</strong><small>{role.slug}</small></button>
      <div className="access-role-edit-fields"><label>Name<input maxLength={80} value={name} onChange={(event) => setName(event.currentTarget.value)} /></label><label>Description<input maxLength={500} value={description} onChange={(event) => setDescription(event.currentTarget.value)} /></label></div>
      <div className="access-account-actions"><button type="button" className="backend-button secondary" disabled={disabled || !dirty || !name.trim()} onClick={() => void onSave(role, name, description)}>Save role</button><button type="button" className="backend-button danger" disabled={disabled} onClick={() => void onDelete(role)}>Delete role</button></div>
    </article>
  );
}
