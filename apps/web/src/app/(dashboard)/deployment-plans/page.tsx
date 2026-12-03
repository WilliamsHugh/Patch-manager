"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AgentInstallStatus, AgentScanOutcome, DeploymentMode, PlanStatus, Role, TaskStatus, type AgentScanResult, type Patch, type User, type WindowsInstallMapping } from "@patch-management/shared";
import { useSearchParams } from "next/navigation";
import { apiClient, getCachedApiData } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { DashboardActionButton } from "@/components/ui/dashboard-action-button";
import { ModuleSearchField } from "@/components/ui/module-search-field";
import styles from "./deployment-plans.module.css";

type Device = {
  id: string;
  hostname: string;
  operatingSystem: string;
  department?: string | null;
  agentStatus?: { lastScanResult?: AgentScanResult | null } | null;
};

type DeploymentTask = {
  id: string;
  patchId: string;
  deviceId: string;
  patch: Patch & { software?: { name: string; vendor: string } };
  device: Device;
  status: TaskStatus;
  errorCode?: string | null;
  errorLog?: string | null;
  windowsUpdateId?: string | null;
  windowsUpdateTitle?: string | null;
  installRequest?: { status: AgentInstallStatus; errorCode?: string | null; errorSummary?: string | null; rebootRequired?: boolean | null } | null;
};

type DeploymentPlan = {
  id: string;
  name: string;
  description?: string | null;
  status: PlanStatus;
  mode?: DeploymentMode;
  scheduledAt?: string | null;
  createdAt: string;
  createdBy: User;
  devices: { deviceId: string; device: Device }[];
  tasks: DeploymentTask[];
  reviewNote?: string | null;
  reviewedBy?: User | null;
};

type PlanPayload = {
  name: string;
  description?: string;
  scheduledAt?: string;
  deviceIds: string[];
  patchIds: string[];
  mode: DeploymentMode;
  windowsUpdateMappings?: WindowsInstallMapping[];
};

const editableStatuses = new Set<PlanStatus>([PlanStatus.DRAFT, PlanStatus.CHANGES_REQUESTED]);
const statusOptions = ["ALL", ...Object.values(PlanStatus)] as const;

const emptyForm = {
  name: "",
  description: "",
  scheduledAt: "",
  deviceIds: [] as string[],
  patchIds: [] as string[],
  mode: DeploymentMode.WINDOWS_INSTALL,
  updateSelections: {} as Record<string, string>,
};

export default function DeploymentPlansPage() {
  const searchParams = useSearchParams();
  const requestedDeviceId = searchParams.get("deviceId");
  const requestedPlanId = searchParams.get("planId");
  const openedDeepLinkId = useRef<string | null>(null);
  const [plans, setPlans] = useState<DeploymentPlan[]>(() => getCachedApiData<DeploymentPlan[]>("/deployment-plans") ?? []);
  const [devices, setDevices] = useState<Device[]>(() => getCachedApiData<Device[]>("/devices") ?? []);
  const [patches, setPatches] = useState<(Patch & { software?: { name: string; vendor: string } })[]>(() => getCachedApiData<(Patch & { software?: { name: string; vendor: string } })[]>("/patches") ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(requestedPlanId);
  const [statusFilter, setStatusFilter] = useState<(typeof statusOptions)[number]>("ALL");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => ["/deployment-plans", "/devices", "/patches"].some((path) => getCachedApiData(path) === undefined));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  const canManage = user?.role === Role.ADMIN;
  const canReview = user?.role === Role.MANAGER;
  const canDeploy = user?.role === Role.IT_HELPDESK;
  const requestedPlanMissing = Boolean(requestedPlanId && !loading && !error && !plans.some((plan) => plan.id === requestedPlanId));
  const selectedPlan = requestedPlanMissing ? null : plans.find((plan) => plan.id === selectedId) ?? plans[0] ?? null;

  useEffect(() => {
    setUser(getCurrentUser());
    void loadData();
  }, []);

  useEffect(() => {
    if (requestedPlanId && openedDeepLinkId.current !== requestedPlanId && plans.some((plan) => plan.id === requestedPlanId)) {
      openedDeepLinkId.current = requestedPlanId;
      setSelectedId(requestedPlanId);
      setQuery("");
      setStatusFilter("ALL");
    }
  }, [requestedPlanId, plans]);

  useEffect(() => {
    if (!selectedPlan || selectedPlan.status !== PlanStatus.DEPLOYING) return;
    let active = true;
    async function refreshTasks() {
      try {
        const snapshot = await apiClient<{ status: PlanStatus; tasks: DeploymentTask[] }>(`/deployment-plans/${selectedPlan!.id}/tasks`);
        if (active) setPlans((current) => current.map((plan) => plan.id === selectedPlan!.id ? { ...plan, status: snapshot.status, tasks: snapshot.tasks } : plan));
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to refresh task progress");
      }
    }
    void refreshTasks();
    const timer = window.setInterval(() => void refreshTasks(), 3_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedPlan?.id, selectedPlan?.status]);

  async function loadData(force = false) {
    setLoading(force || ["/deployment-plans", "/devices", "/patches"].some((path) => getCachedApiData(path) === undefined));
    setError(null);
    try {
      const [planData, deviceData, patchData] = await Promise.all([
        apiClient<DeploymentPlan[]>("/deployment-plans", force ? { cache: "reload" } : {}),
        apiClient<Device[]>("/devices", force ? { cache: "reload" } : {}),
        apiClient<(Patch & { software?: { name: string; vendor: string } })[]>("/patches", force ? { cache: "reload" } : {}),
      ]);
      setPlans(planData);
      setDevices(deviceData);
      setPatches(patchData);
      setSelectedId((current) =>
        requestedPlanId && planData.some((plan) => plan.id === requestedPlanId)
          ? requestedPlanId
          : current ?? planData[0]?.id ?? null,
      );
      if (requestedDeviceId && deviceData.some((device) => device.id === requestedDeviceId)) {
        setForm((current) => current.deviceIds.length ? current : { ...current, deviceIds: [requestedDeviceId] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load deployment plans");
    } finally {
      setLoading(false);
    }
  }

  const filteredPlans = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return plans.filter((plan) => {
      const matchesStatus = statusFilter === "ALL" || plan.status === statusFilter;
      const matchesQuery =
        !normalized ||
        plan.name.toLowerCase().includes(normalized) ||
        plan.createdBy.name.toLowerCase().includes(normalized);
      return matchesStatus && matchesQuery;
    });
  }, [plans, query, statusFilter]);

  const totals = useMemo(
    () => ({
      all: plans.length,
      drafts: plans.filter((plan) => plan.status === PlanStatus.DRAFT).length,
      pending: plans.filter((plan) => plan.status === PlanStatus.PENDING_APPROVAL).length,
    }),
    [plans],
  );

  function startEdit(plan: DeploymentPlan) {
    setEditingId(plan.id);
    setSelectedId(plan.id);
    setForm({
      name: plan.name,
      description: plan.description ?? "",
      scheduledAt: plan.scheduledAt ? plan.scheduledAt.slice(0, 16) : "",
      deviceIds: plan.devices.map((item) => item.deviceId),
      patchIds: [...new Set(plan.tasks.map((task) => task.patchId))],
      mode: plan.mode ?? DeploymentMode.SIMULATION,
      updateSelections: Object.fromEntries(plan.tasks.filter((task) => task.windowsUpdateId).map((task) => [`${task.deviceId}:${task.patchId}`, task.windowsUpdateId!])),
    });
  }

  function resetForm() {
    setEditingId(null);
    setForm(emptyForm);
  }

  async function submitPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    if (!form.deviceIds.length || !form.patchIds.length) {
      setError("Select at least one device and one patch");
      return;
    }

    const payload: PlanPayload = {
      name: form.name,
      description: form.description || undefined,
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : undefined,
      deviceIds: form.deviceIds,
      patchIds: form.patchIds,
      mode: form.mode,
    };
    if (form.mode === DeploymentMode.WINDOWS_INSTALL) {
      const mappings = form.deviceIds.flatMap((deviceId) => form.patchIds.map((patchId) => ({
        deviceId, patchId, updateId: form.updateSelections[`${deviceId}:${patchId}`] ?? "",
      })));
      if (mappings.some((mapping) => !mapping.updateId)) {
        setError("Select a current scanned Windows update for every device and catalog patch pair.");
        return;
      }
      payload.windowsUpdateMappings = mappings;
    }

    setSaving(true);
    setError(null);
    try {
      const saved = editingId
        ? await apiClient<DeploymentPlan>(`/deployment-plans/${editingId}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : await apiClient<DeploymentPlan>("/deployment-plans", {
            method: "POST",
            body: JSON.stringify(payload),
          });

      setPlans((current) => [saved, ...current.filter((plan) => plan.id !== saved.id)]);
      setSelectedId(saved.id);
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the deployment plan");
    } finally {
      setSaving(false);
    }
  }

  async function deletePlan(plan: DeploymentPlan) {
    if (!canManage || !isOwnEditablePlan(plan, user) || plan.status !== PlanStatus.DRAFT) return;
    if (!window.confirm(`Delete plan "${plan.name}"? This action cannot be undone.`)) return;

    setSaving(true);
    setError(null);
    try {
      await apiClient<{ deleted: boolean }>(`/deployment-plans/${plan.id}`, { method: "DELETE" });
      setPlans((current) => current.filter((item) => item.id !== plan.id));
      setSelectedId((current) => (current === plan.id ? null : current));
      if (editingId === plan.id) resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete the deployment plan");
    } finally {
      setSaving(false);
    }
  }

  async function submitForReview(plan: DeploymentPlan) {
    if (!canManage || !isOwnEditablePlan(plan, user)) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await apiClient<DeploymentPlan>(`/deployment-plans/${plan.id}/submit`, { method: "POST" });
      setPlans((current) => current.map((item) => item.id === saved.id ? saved : item));
      setSelectedId(saved.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit the deployment plan");
    } finally {
      setSaving(false);
    }
  }

  async function reviewPlan(status: PlanStatus.APPROVED | PlanStatus.REJECTED | PlanStatus.CHANGES_REQUESTED) {
    if (!selectedPlan || !canReview || selectedPlan.status !== PlanStatus.PENDING_APPROVAL) return;
    if ((status === PlanStatus.REJECTED || status === PlanStatus.CHANGES_REQUESTED) && !reviewNote.trim()) {
      setError("A review reason is required when rejecting or requesting changes.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await apiClient<DeploymentPlan>(`/deployment-plans/${selectedPlan.id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewNote: reviewNote.trim() || undefined }),
      });
      setPlans((current) => current.map((item) => item.id === saved.id ? { ...item, ...saved } : item));
      setReviewNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to review the deployment plan");
    } finally {
      setSaving(false);
    }
  }

  async function startDeployment(plan: DeploymentPlan) {
    if (!canDeploy || plan.status !== PlanStatus.APPROVED || plan.mode !== DeploymentMode.WINDOWS_INSTALL) return;
    if (!window.confirm(`Send ${plan.tasks.length} Windows Update install request(s) from approved plan "${plan.name}"? Each device user must still approve locally.`)) return;
    setSaving(true);
    setError(null);
    try {
      const started = await apiClient<{ status: PlanStatus }>(`/deployment-plans/${plan.id}/deploy`, { method: "POST" });
      setPlans((current) => current.map((item) => item.id === plan.id ? { ...item, status: started.status, tasks: item.tasks.map((task) => ({ ...task, status: TaskStatus.PENDING, errorCode: null, errorLog: null })) } : item));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start the deployment");
    } finally {
      setSaving(false);
    }
  }

  function toggleSelection(field: "deviceIds" | "patchIds", id: string) {
    setForm((current) => ({
      ...current,
      [field]: current[field].includes(id) ? current[field].filter((item) => item !== id) : [...current[field], id],
    }));
  }

  return (
    <div className={styles.page}>
      <section className={styles.metrics} aria-label="Plan overview">
        <div>
          <span>All</span>
          <b>{totals.all}</b>
        </div>
        <div>
          <span>Draft</span>
          <b>{totals.drafts}</b>
        </div>
        <div>
          <span>Pending approval</span>
          <b>{totals.pending}</b>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.toolbar}>
          <ModuleSearchField ariaLabel="Search deployment plans" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Plan name or creator" />
          <label>
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as (typeof statusOptions)[number])}>
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {status === "ALL" ? "All" : status}
                </option>
              ))}
            </select>
          </label>
          <DashboardActionButton onClick={() => { setQuery(""); setStatusFilter("ALL"); void loadData(true); }} disabled={loading}>
            Reset
          </DashboardActionButton>
        </div>

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.contentGrid}>
          <div className={styles.listPane}>
            {loading ? (
              <div className={styles.state}>Loading deployment plans...</div>
            ) : filteredPlans.length === 0 ? (
              <div className={styles.state}>No matching deployment plans found.</div>
            ) : (
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Plan name</th>
                    <th>Created by</th>
                    <th>Devices</th>
                    <th>Task</th>
                    <th>Schedule</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlans.map((plan) => (
                    <tr key={plan.id} className={selectedPlan?.id === plan.id ? styles.selected : ""} onClick={() => setSelectedId(plan.id)}>
                      <td>{plan.name}</td>
                      <td>{plan.createdBy.name}</td>
                      <td>{plan.devices.length}</td>
                      <td>{plan.tasks.length}</td>
                      <td>{formatDate(plan.scheduledAt)}</td>
                      <td>
                        <span className={styles.status}>{plan.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <aside className={styles.detailPane}>
            {selectedPlan ? (
              <>
                <div className={styles.detailHeader}>
                  <div>
                    <span>Details</span>
                    <h2>{selectedPlan.name}</h2>
                  </div>
                  {canManage && isOwnEditablePlan(selectedPlan, user) && (
                    <div className={styles.actions}>
                      {canManage && isOwnEditablePlan(selectedPlan, user) && (
                        <>
                          <button type="button" onClick={() => startEdit(selectedPlan)}>
                            Edit
                          </button>
                          {selectedPlan.status === PlanStatus.DRAFT && (
                            <button type="button" onClick={() => deletePlan(selectedPlan)} disabled={saving}>
                              Delete
                            </button>
                          )}
                          <button type="button" className={styles.primaryAction} onClick={() => void submitForReview(selectedPlan)} disabled={saving}>
                            Submit for approval
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
                <dl className={styles.facts}>
                  <div><dt>Mode</dt><dd>{selectedPlan.mode === DeploymentMode.WINDOWS_INSTALL ? "Windows Update install · local consent required" : "Simulation · no device changes"}</dd></div>
                  <div>
                    <dt>Created by</dt>
                    <dd>{selectedPlan.createdBy.name}</dd>
                  </div>
                  <div>
                    <dt>Schedule</dt>
                    <dd>{formatDate(selectedPlan.scheduledAt)}</dd>
                  </div>
                  <div>
                    <dt>Devices</dt>
                    <dd>{selectedPlan.devices.map((item) => item.device.hostname).join(", ")}</dd>
                  </div>
                  <div>
                    <dt>Patches</dt>
                    <dd>{uniquePatchLabels(selectedPlan.tasks).join(", ")}</dd>
                  </div>
                  {selectedPlan.reviewNote && <div><dt>Review note</dt><dd>{selectedPlan.reviewNote}</dd></div>}
                </dl>
                <p className={styles.observationNote}>{selectedPlan.mode === DeploymentMode.WINDOWS_INSTALL
                  ? "Exact Windows Update IDs are fixed before review. The agent asks the device user before any download; the API cannot bypass that decision."
                  : "This plan simulates task progress. It does not install Windows updates or confirm a catalog-to-KB mapping."}</p>
                {canDeploy && selectedPlan.status === PlanStatus.APPROVED && selectedPlan.mode === DeploymentMode.WINDOWS_INSTALL && (
                  <button type="button" className={styles.primary} onClick={() => void startDeployment(selectedPlan)} disabled={saving}>
                    {saving ? "Sending install requests..." : "Send install requests"}
                  </button>
                )}
                {canDeploy && selectedPlan.status === PlanStatus.APPROVED && selectedPlan.mode !== DeploymentMode.WINDOWS_INSTALL && (
                  <p className={styles.observationNote}>This is a simulation plan. Only an approved Windows Update install plan can send requests to agents.</p>
                )}
                <section className={styles.taskPanel} aria-label="Deployment tasks">
                  <h3>Task progress [{selectedPlan.mode === DeploymentMode.WINDOWS_INSTALL ? "WINDOWS INSTALL" : "SIMULATION"}]</h3>
                  <p>{selectedPlan.mode === DeploymentMode.WINDOWS_INSTALL ? "Agent results are reported by the selected Windows device. Restart is never automatic." : "Progress here is simulated. No update is installed on a device."}</p>
                  {!selectedPlan.tasks.length ? <p>No tasks in this plan.</p> : (
                    <div className={styles.taskList}>
                      {selectedPlan.tasks.map((task) => (
                        <div key={task.id} className={styles.taskRow}>
                          <div><b>{task.device?.hostname ?? task.deviceId}</b><span>{task.patch?.code ?? task.patchId}</span></div>
                          {selectedPlan.mode === DeploymentMode.WINDOWS_INSTALL && <p className={styles.updateIdentity}>{task.windowsUpdateTitle ?? "Update title unavailable"}<br /><small>Update ID: {task.windowsUpdateId ?? "Not mapped"}</small></p>}
                          <span className={styles.status}>{task.installRequest?.status ?? task.status}</span>
                          {(task.installRequest?.errorCode || task.errorCode) && (
                            <details className={styles.taskError}><summary>Result details</summary><p>{task.installRequest?.errorCode ?? task.errorCode}: {task.installRequest?.errorSummary ?? task.errorLog ?? "No further details"}</p></details>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
                {canReview && selectedPlan.status === PlanStatus.PENDING_APPROVAL && (
                  <div className={styles.reviewPanel}>
                    <label>
                      <span>Review note</span>
                      <textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="Required for rejection or change requests" />
                    </label>
                    <div className={styles.actions}>
                      <button type="button" className={styles.primaryAction} onClick={() => void reviewPlan(PlanStatus.APPROVED)} disabled={saving}>Approve</button>
                      <button type="button" onClick={() => void reviewPlan(PlanStatus.CHANGES_REQUESTED)} disabled={saving}>Request changes</button>
                      <button type="button" onClick={() => void reviewPlan(PlanStatus.REJECTED)} disabled={saving}>Reject</button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className={styles.state}>{requestedPlanMissing ? "This plan is no longer available." : "Select a plan to view its details."}</div>
            )}
          </aside>
        </div>
      </section>

      {canManage && (
        <section className={styles.formPanel}>
          <div className={styles.formTitle}>
            <h2>{editingId ? "Edit deployment plan" : "Create deployment plan"}</h2>
            {editingId && (
              <button type="button" onClick={resetForm}>
                Cancel editing
              </button>
            )}
          </div>
          <form onSubmit={submitPlan} className={styles.form}>
            <label>
              <span>Plan name</span>
              <input required minLength={3} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label>
              <span>Deployment schedule</span>
              <input type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })} />
            </label>
            <label className={styles.fullWidth}>
              <span>Description</span>
              <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
            </label>
            <label className={styles.fullWidth}>
              <span>Deployment mode</span>
              <select value={form.mode} onChange={(event) => setForm({ ...form, mode: event.target.value as DeploymentMode, updateSelections: {} })}>
                <option value={DeploymentMode.SIMULATION}>Simulation — no Windows changes</option>
                <option value={DeploymentMode.WINDOWS_INSTALL}>Windows Update install — local user consent required</option>
              </select>
            </label>

            <fieldset>
              <legend>Devices</legend>
              <div className={styles.checkGrid}>
                {devices.map((device) => (
                  <label key={device.id}>
                    <input
                      type="checkbox"
                      checked={form.deviceIds.includes(device.id)}
                      onChange={() => toggleSelection("deviceIds", device.id)}
                    />
                    <span>{device.hostname}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Patches</legend>
              <div className={styles.checkGrid}>
                {patches.map((patch) => (
                  <label key={patch.id}>
                    <input type="checkbox" checked={form.patchIds.includes(patch.id)} onChange={() => toggleSelection("patchIds", patch.id)} />
                    <span>
                      {patch.code} - {patch.title}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {form.mode === DeploymentMode.WINDOWS_INSTALL && (
              <fieldset className={styles.mappingFieldset}>
                <legend>Scanned Windows updates for each task</legend>
                <p>Choose the exact update found on each device. The catalog patch is only a review association.</p>
                {form.deviceIds.length && form.patchIds.length ? form.deviceIds.flatMap((deviceId) => form.patchIds.map((patchId) => {
                  const device = devices.find((item) => item.id === deviceId);
                  const patch = patches.find((item) => item.id === patchId);
                  const scan = freshScan(device);
                  const key = `${deviceId}:${patchId}`;
                  return <label key={key} className={styles.mappingRow}>
                    <span>{device?.hostname ?? deviceId} · {patch?.code ?? patchId}</span>
                    <select required value={form.updateSelections[key] ?? ""} onChange={(event) => setForm((current) => ({ ...current, updateSelections: { ...current.updateSelections, [key]: event.target.value } }))}>
                      <option value="">{scan ? "Select an available Windows update" : "No recent successful scan"}</option>
                      {scan?.updates.map((update) => <option key={update.updateId} value={update.updateId}>{update.title} · {update.updateId}</option>)}
                    </select>
                  </label>;
                })) : <p>Select at least one device and one catalog patch.</p>}
              </fieldset>
            )}

            <button className={styles.primary} type="submit" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Save changes" : "Create draft"}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

function formatDate(value?: string | null) {
  if (!value) return "Not scheduled";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

function uniquePatchLabels(tasks: DeploymentTask[]) {
  const labels = new Map<string, string>();
  tasks.forEach((task) => labels.set(task.patchId, `${task.patch.code} - ${task.patch.title}`));
  return [...labels.values()];
}

function isOwnEditablePlan(plan: DeploymentPlan, user: User | null) {
  return Boolean(user && plan.createdBy.id === user.id && editableStatuses.has(plan.status));
}

function freshScan(device?: Device): AgentScanResult | null {
  const scan = device?.agentStatus?.lastScanResult;
  if (!scan || scan.protocolVersion !== 1 || scan.outcome !== AgentScanOutcome.SUCCESS || !Array.isArray(scan.updates)) return null;
  const completed = Date.parse(scan.completedAt);
  if (!Number.isFinite(completed) || completed > Date.now() + 5 * 60_000 || Date.now() - completed > 24 * 60 * 60_000) return null;
  return scan;
}
