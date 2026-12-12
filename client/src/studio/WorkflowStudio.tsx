import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  appWorkflowInputSchema,
  type AppRoleDefinition,
  type AppWorkflowActionDefinition,
  type AppWorkflowDefinition,
  type EntityDefinition,
  type NotificationKind,
  type WorkflowNotificationRecipientMode,
} from "@kritix/shared";
import { apiRequest } from "../api/client.js";

type NotificationActionDraft = {
  id: string;
  type: "inAppNotification";
  recipientMode: WorkflowNotificationRecipientMode;
  roleId: string;
  title: string;
  message: string;
  kind: NotificationKind;
};

type LegacyRestActionDraft = Extract<AppWorkflowActionDefinition, { type: "restRequest" }>;
type ActionDraft = NotificationActionDraft | LegacyRestActionDraft;

type WorkflowDraft = {
  name: string;
  enabled: boolean;
  entityId: string;
  event: "created" | "updated" | "deleted";
  actions: ActionDraft[];
};

const makeActionId = (): string => (
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
);

const makeNotificationAction = (): NotificationActionDraft => ({
  id: makeActionId(),
  type: "inAppNotification",
  recipientMode: "actorAndOwner",
  roleId: "",
  title: "Record {{event}}",
  message: "{{actor.name}} {{event}} a record ({{recordId}}).",
  kind: "info",
});

export const blankWorkflow = (entityId = ""): WorkflowDraft => ({
  name: "",
  enabled: true,
  entityId,
  event: "updated",
  actions: [makeNotificationAction()],
});

export function buildWorkflowInput(draft: WorkflowDraft) {
  const actions: AppWorkflowActionDefinition[] = draft.actions.map((action) => {
    if (action.type === "restRequest") {
      return {
        id: action.id || makeActionId(),
        type: "restRequest",
        integrationId: action.integrationId,
        method: action.method,
        path: action.path.trim(),
        ...(action.body !== undefined ? { body: action.body } : {}),
      };
    }
    return {
      id: action.id || makeActionId(),
      type: "inAppNotification",
      recipientMode: action.recipientMode,
      ...(action.recipientMode === "role" && action.roleId ? { roleId: action.roleId } : {}),
      title: action.title.trim(),
      message: action.message.trim(),
      kind: action.kind,
    };
  });
  return appWorkflowInputSchema.safeParse({
    name: draft.name.trim(),
    enabled: draft.enabled,
    trigger: { entityId: draft.entityId, event: draft.event },
    actions,
  });
}

const recipientModeLabels: Record<WorkflowNotificationRecipientMode, string> = {
  actorAndOwner: "Acting user & record owner",
  actor: "Acting user only",
  recordOwner: "Record owner only",
  role: "All users in a specific role",
  allUsers: "All active app users",
};

export function WorkflowStudio({ appId, token }: { appId: string; token: string }) {
  const [entities, setEntities] = useState<EntityDefinition[]>([]);
  const [roles, setRoles] = useState<AppRoleDefinition[]>([]);
  const [workflows, setWorkflows] = useState<AppWorkflowDefinition[]>([]);
  const [draft, setDraft] = useState<WorkflowDraft>(blankWorkflow());
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async (): Promise<void> => {
    if (!token) return;
    const [entityResult, roleResult, workflowResult] = await Promise.all([
      apiRequest<{ entities: EntityDefinition[] }>(`/api/apps/${appId}/entities`, {}, token),
      apiRequest<{ roles: AppRoleDefinition[] }>(`/api/apps/${appId}/roles`, {}, token),
      apiRequest<{ workflows: AppWorkflowDefinition[] }>(`/api/apps/${appId}/workflows`, {}, token),
    ]);
    setEntities(entityResult.entities);
    setRoles(roleResult.roles);
    setWorkflows(workflowResult.workflows);
    setDraft((current) => (
      current.entityId && entityResult.entities.some((entity) => entity.id === current.entityId)
        ? current
        : { ...current, entityId: entityResult.entities[0]?.id ?? "" }
    ));
  }, [appId, token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void refresh()
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Workflows could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  const reset = (): void => {
    setEditingId("");
    setDraft(blankWorkflow(entities[0]?.id ?? ""));
    setError("");
    setNotice("");
  };

  const edit = (workflow: AppWorkflowDefinition): void => {
    setEditingId(workflow.id);
    const rawActions = Array.isArray(workflow.actions) ? workflow.actions : [];
    setDraft({
      name: workflow.name ?? "",
      enabled: Boolean(workflow.enabled),
      entityId: workflow.trigger?.entityId ?? entities[0]?.id ?? "",
      event: workflow.trigger?.event ?? "updated",
      actions: rawActions.length > 0
        ? rawActions.map((action) =>
          action.type === "inAppNotification"
            ? {
              id: action.id || makeActionId(),
              type: "inAppNotification",
              recipientMode: action.recipientMode ?? "actorAndOwner",
              roleId: action.roleId ?? "",
              title: action.title ?? "",
              message: action.message ?? "",
              kind: action.kind ?? "info",
            }
            : action)
        : [makeNotificationAction()],
    });
    setError("");
    setNotice("");
  };

  const save = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const input = buildWorkflowInput(draft);
    if (!input.success) {
      const issue = input.error.issues[0];
      const message = issue?.path[0] === "name"
        ? "Enter a workflow name."
        : issue?.path[0] === "trigger"
          ? "Choose a trigger entity and event."
          : issue?.message ?? "Check the workflow configuration.";
      setError(message);
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest<{ workflow: AppWorkflowDefinition }>(`/api/apps/${appId}/workflows${editingId ? `/${editingId}` : ""}`, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(input.data),
      }, token);
      await refresh();
      setNotice(editingId ? "Workflow updated." : "Workflow created.");
      setEditingId("");
      setDraft(blankWorkflow(entities[0]?.id ?? ""));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The workflow could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (workflow: AppWorkflowDefinition): Promise<void> => {
    if (!window.confirm(`Delete the “${workflow.name}” workflow?`)) return;
    try {
      await apiRequest<void>(`/api/apps/${appId}/workflows/${workflow.id}`, { method: "DELETE" }, token);
      await refresh();
      if (editingId === workflow.id) reset();
      setNotice("Workflow deleted.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The workflow could not be deleted.");
    }
  };

  const addAction = (): void => setDraft((current) => ({ ...current, actions: [...current.actions, makeNotificationAction()] }));
  const updateNotificationAction = (id: string, update: Partial<NotificationActionDraft>): void => {
    setDraft((current) => ({
      ...current,
      actions: current.actions.map((action) => action.id === id && action.type === "inAppNotification" ? { ...action, ...update } : action),
    }));
  };

  return (
    <section className="backend-section-panel automation-studio">
      <div className="backend-section-heading">
        <div>
          <p className="backend-eyebrow">AUTOMATION & NOTIFICATIONS</p>
          <h2>Workflow builder</h2>
          <p>Automatically send custom in-app notifications to users or roles when records are created, updated, or deleted.</p>
        </div>
        <span className="backend-app-pill">{workflows.filter((workflow) => workflow.enabled).length} active</span>
      </div>
      {error && <div className="backend-alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError("")}>Dismiss</button></div>}
      {notice && <div className="backend-notice" role="status">✓ {notice}</div>}
      {loading ? (
        <div className="backend-loading"><span className="workspace-spinner" /><p>Loading workflows…</p></div>
      ) : (
        <div className="automation-columns workflow-columns">
          <form className="access-panel automation-form workflow-form" onSubmit={(event) => void save(event)}>
            <div className="access-panel-heading">
              <div>
                <h3>{editingId ? "Edit workflow" : "Build a notification workflow"}</h3>
                <p>Note: Application users also receive automatic activity notifications when they update their own data.</p>
              </div>
            </div>
            <label>
              Workflow name
              <input
                required
                maxLength={100}
                value={draft.name}
                onChange={(event) => {
                  const name = event.currentTarget.value;
                  setDraft((current) => ({ ...current, name }));
                }}
                placeholder="Notify HR when employee profile updates"
              />
            </label>
            <div className="backend-form-grid">
              <label>
                Trigger entity
                <select
                  required
                  value={draft.entityId}
                  onChange={(event) => {
                    const entityId = event.currentTarget.value;
                    setDraft((current) => ({ ...current, entityId }));
                  }}
                >
                  <option value="">Choose entity</option>
                  {entities.map((entity) => <option value={entity.id} key={entity.id}>{entity.name}</option>)}
                </select>
              </label>
              <label>
                When
                <select
                  value={draft.event}
                  onChange={(event) => {
                    const triggerEvent = event.currentTarget.value as WorkflowDraft["event"];
                    setDraft((current) => ({ ...current, event: triggerEvent }));
                  }}
                >
                  <option value="created">Record is created</option>
                  <option value="updated">Record is updated</option>
                  <option value="deleted">Record is deleted</option>
                </select>
              </label>
            </div>
            <label className="backend-check-field">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  setDraft((current) => ({ ...current, enabled }));
                }}
              />
              <span>Workflow is active</span>
            </label>
            <div className="workflow-actions-heading">
              <div>
                <strong>Notification actions</strong>
                <small>Add one or more in-app notifications triggered by this event.</small>
              </div>
              <button className="backend-button secondary" type="button" disabled={draft.actions.length >= 20} onClick={addAction}>＋ Add notification</button>
            </div>
            {draft.actions.map((action, index) => (
              action.type === "inAppNotification" ? (
                <article className="workflow-action-card" key={action.id}>
                  <div className="workflow-action-title">
                    <strong>In-app notification {index + 1}</strong>
                    {draft.actions.length > 1 && (
                      <button type="button" className="backend-button danger" aria-label={`Remove action ${index + 1}`} onClick={() => setDraft((current) => ({ ...current, actions: current.actions.filter((item) => item.id !== action.id) }))}>
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="backend-form-grid">
                    <label>
                      Send to
                      <select value={action.recipientMode} onChange={(event) => updateNotificationAction(action.id, { recipientMode: event.currentTarget.value as WorkflowNotificationRecipientMode })}>
                        {(Object.entries(recipientModeLabels) as Array<[WorkflowNotificationRecipientMode, string]>).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Style
                      <select value={action.kind} onChange={(event) => updateNotificationAction(action.id, { kind: event.currentTarget.value as NotificationKind })}>
                        <option value="info">Info</option>
                        <option value="success">Success</option>
                        <option value="warning">Warning / Alert</option>
                      </select>
                    </label>
                  </div>
                  {action.recipientMode === "role" && (
                    <label>
                      Target role
                      <select required value={action.roleId} onChange={(event) => updateNotificationAction(action.id, { roleId: event.currentTarget.value })}>
                        <option value="">Choose a role</option>
                        {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
                      </select>
                      {roles.length === 0 && <small>No roles exist yet. Create a role in Roles &amp; access first.</small>}
                    </label>
                  )}
                  <label>
                    Notification title
                    <input required maxLength={120} value={action.title} onChange={(event) => updateNotificationAction(action.id, { title: event.currentTarget.value })} placeholder="Profile updated" />
                  </label>
                  <label>
                    Message
                    <textarea required maxLength={500} rows={3} value={action.message} onChange={(event) => updateNotificationAction(action.id, { message: event.currentTarget.value })} placeholder="{{actor.name}} updated {{record.name}}." />
                  </label>
                </article>
              ) : (
                <article className="workflow-action-card" key={action.id}>
                  <div className="workflow-action-title">
                    <strong>Legacy REST action {index + 1}</strong>
                    {draft.actions.length > 1 && (
                      <button type="button" className="backend-button danger" onClick={() => setDraft((current) => ({ ...current, actions: current.actions.filter((item) => item.id !== action.id) }))}>
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="workflow-template-help">{action.method} <code>{action.path}</code></p>
                </article>
              )
            ))}
            <p className="workflow-template-help">
              Use placeholders like <code>{"{{record.name}}"}</code>, <code>{"{{actor.name}}"}</code>, <code>{"{{recordId}}"}</code>, and <code>{"{{event}}"}</code>.
            </p>
            {entities.length === 0 && (
              <p className="workflow-template-help">Create at least one entity in the Entities tab before creating a workflow.</p>
            )}
            <div className="access-account-actions">
              <button className="backend-button primary" type="submit" disabled={saving || !entities.length}>
                {saving ? "Saving…" : editingId ? "Save workflow" : "＋ Create workflow"}
              </button>
              {editingId && <button className="backend-button secondary" type="button" onClick={reset}>New workflow</button>}
            </div>
          </form>
          <div className="workflow-list">
            <div className="access-panel-heading">
              <div>
                <h3>Saved workflows</h3>
                <p>Automations run whenever records are created, updated, or deleted.</p>
              </div>
            </div>
            {workflows.length ? workflows.map((workflow) => (
              <article className={`workflow-card${workflow.enabled ? " is-enabled" : ""}`} key={workflow.id}>
                <div className="workflow-card-heading">
                  <span className="workflow-state-mark" aria-hidden="true">{workflow.enabled ? "✓" : "Ⅱ"}</span>
                  <div>
                    <strong>{workflow.name}</strong>
                    <small>{workflow.enabled ? "Active" : "Paused"}</small>
                  </div>
                  <span className="backend-type-pill">{workflow.trigger.event}</span>
                </div>
                <p>
                  When <strong>{entities.find((entity) => entity.id === workflow.trigger.entityId)?.name ?? "Deleted entity"}</strong> is {workflow.trigger.event} · {workflow.actions.length} {workflow.actions.length === 1 ? "action" : "actions"}
                </p>
                <div className="access-account-actions">
                  <button className="backend-button secondary" type="button" onClick={() => edit(workflow)}>Edit</button>
                  <button className="backend-button danger" type="button" onClick={() => void remove(workflow)}>Delete</button>
                </div>
              </article>
            )) : (
              <div className="backend-empty-state compact">
                <span>⟳</span>
                <h3>No custom workflows yet</h3>
                <p>Build a workflow to notify specific roles or customize messages when records change.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
