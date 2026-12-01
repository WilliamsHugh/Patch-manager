"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  parseEnrollmentApiUrl, serializeEnrollmentConfig,
  type AgentEnrollmentBatchInfo, type AgentEnrollmentQueue, type CreatedAgentEnrollmentBatch,
  type PendingAgentEnrollment,
} from "@patch-management/shared";
import { DashboardActionButton } from "@/components/ui/dashboard-action-button";
import { ApiError, apiClient } from "@/lib/api";
import styles from "./devices.module.css";

const root = "/agent/enrollment";
const timeFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
type Decision = "approve" | "reject";
type ReviewProgress = { decision: Decision; index: number; total: number; request: PendingAgentEnrollment };

export function AgentEnrollmentPanel({ onBack }: { onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [batches, setBatches] = useState<AgentEnrollmentBatchInfo[]>([]);
  const [batchError, setBatchError] = useState("");
  const [batchId, setBatchId] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [queue, setQueue] = useState<AgentEnrollmentQueue | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [progress, setProgress] = useState<ReviewProgress | null>(null);
  const [notice, setNotice] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [showBatchForm, setShowBatchForm] = useState(false);
  const [createdBatch, setCreatedBatch] = useState<{
    name: string; expiresAt: string; configuration: string;
  } | null>(null);
  const working = progress !== null;

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    setBatchError("");
    apiClient<AgentEnrollmentBatchInfo[]>(`${root}/batches`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then((data) => { if (!controller.signal.aborted) setBatches(data); })
      .catch(() => { if (!controller.signal.aborted) setBatchError("Could not load enrollment batches. Use Refresh to retry."); });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    if (batchId) query.set("batchId", batchId);
    setLoading(true);
    setLoadError("");
    apiClient<AgentEnrollmentQueue>(`${root}/requests?${query}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then((data) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(Math.ceil(data.pendingCount / data.pageSize), 1);
        if (page > lastPage) {
          setQueue(null);
          setPage(lastPage);
          return;
        }
        setQueue(data);
        setSelected((current) => current.filter((id) => data.requests.some((request) => request.installationId === id && request.hostnameMatch === null)));
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLoadError("Could not load pending requests. Use Refresh to retry.");
        setLoading(false);
      });
    return () => controller.abort();
  }, [batchId, page, refresh]);

  function selectBatch(id: string) {
    if (id === batchId && page === 1) return;
    setQueue(null);
    setLoading(true);
    setSelected([]);
    setPage(1);
    setBatchId(id);
  }

  function selectPage(next: number) {
    setQueue(null);
    setLoading(true);
    setSelected([]);
    setPage(next);
  }

  function changeSelection(id: string, checked: boolean) {
    setSelected((current) => checked ? [...current, id] : current.filter((item) => item !== id));
  }

  function refreshQueue() {
    setLoading(true);
    setRefresh((current) => current + 1);
  }

  async function review(requests: PendingAgentEnrollment[], decision: Decision, existingDeviceId?: string) {
    setNotice("");
    setDecisionError("");
    const errors: string[] = [];
    const succeeded: string[] = [];
    for (const [index, request] of requests.entries()) {
      setProgress({ decision, index: index + 1, total: requests.length, request });
      try {
        await saveDecision(request.installationId, decision, existingDeviceId);
        succeeded.push(request.installationId);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status >= 500) {
          errors.push(`Could not confirm the decision for ${request.hostname}. Check the refreshed queue before retrying.`);
          break;
        }
        errors.push(`${request.hostname} — ${error.message}`);
      }
    }
    if (succeeded.length) {
      setSelected((current) => current.filter((id) => !succeeded.includes(id)));
      setNotice(`${succeeded.length} ${succeeded.length === 1 ? "request" : "requests"} ${decision === "approve" ? "approved" : "rejected"}.`);
    }
    const lastError = errors.at(-1);
    if (lastError) setDecisionError(errors.length > 1 ? `${errors.length} decisions need attention. ${lastError}` : lastError);
    setProgress(null);
    refreshQueue();
  }

  const ready = !loading && !loadError && queue;
  const selectable = ready ? queue.requests.filter((row) => row.hostnameMatch === null) : [];
  const selectedRequests = selectable.filter((row) => selected.includes(row.installationId));
  const lastPage = queue ? Math.max(1, Math.ceil(queue.pendingCount / queue.pageSize)) : 1;
  const decisionLabel = progress?.decision === "reject" ? "Rejecting" : "Approving";

  return (
    <section className="dataPanel" aria-labelledby="pending-requests-heading">
      <div className={`dataHead ${styles.enrollmentHead}`}>
        <div>
          <h2 id="pending-requests-heading" ref={heading} tabIndex={-1}>Pending requests</h2>
          <p>Verify the device against your rollout list, then approve it to connect.</p>
        </div>
        <div className={styles.headActions}>
          <button className={styles.actionButton} type="button" onClick={onBack} disabled={working}>Device inventory</button>
          <button className="primary" type="button" disabled={working || showBatchForm || Boolean(createdBatch)} onClick={() => setShowBatchForm(true)}>
            Create batch
          </button>
        </div>
      </div>

      {showBatchForm && (
        <EnrollmentBatchForm
          onCancel={() => setShowBatchForm(false)}
          onCreated={(batch, apiUrl, allowLanHttp) => {
            const { code, ...info } = batch;
            setCreatedBatch({ name: batch.name, expiresAt: batch.expiresAt, configuration: serializeEnrollmentConfig(apiUrl, code, allowLanHttp) });
            setBatches((previous) => [info, ...previous]);
            setShowBatchForm(false);
            selectBatch(batch.id);
            refreshQueue();
          }}
        />
      )}
      {createdBatch && (
        <div className={styles.batchForm}>
          <p role="status"><b>{createdBatch.name}</b> accepts new requests until {formatTime(createdBatch.expiresAt)}.</p>
          <div className={styles.headActions}>
            <button type="button" className="primary" onClick={() => downloadConfiguration(createdBatch.configuration)}>
              Download agent configuration
            </button>
            <button type="button" className={styles.actionButton} onClick={() => setCreatedBatch(null)}>Done</button>
          </div>
        </div>
      )}

      <div className={`tableTools ${styles.enrollmentTools}`}>
        <label className={styles.batchFilter}>
          <span>Batch</span>
          <select value={batchId} disabled={working} onChange={(event) => selectBatch(event.target.value)}>
            <option value="">All batches</option>
            {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name} ({formatTime(batch.createdAt)})</option>)}
            {batchId && !batches.some((batch) => batch.id === batchId) && <option value={batchId}>Selected batch</option>}
          </select>
        </label>
        <DashboardActionButton disabled={working || loading} onClick={refreshQueue}>{loading ? "Refreshing…" : "Refresh"}</DashboardActionButton>
      </div>
      {batchError && <p className={styles.error} role="alert">{batchError}</p>}
      {loadError && <p className={styles.error} role="alert">{loadError}{queue ? " Showing the last loaded requests." : ""}</p>}
      <div className={styles.reviewFeedback} aria-live="polite">
        {progress && <p className={styles.reviewProgress}>{decisionLabel} {progress.request.hostname}{progress.total > 1 ? ` (${progress.index} of ${progress.total})` : ""}…</p>}
        {notice && <p className={styles.reviewSuccess}>{notice}</p>}
      </div>
      {decisionError && <p className={styles.error} role="alert">{decisionError}</p>}

      <div className={styles.queueSummary}>
        <p className={styles.enrollmentSummary}>
          {queue
            ? <><strong>{queue.pendingCount} pending {queue.pendingCount === 1 ? "installation" : "installations"}</strong><span>{queue.pendingSubmissionCount} {queue.pendingSubmissionCount === 1 ? "submission" : "submissions"} from pending installations</span></>
            : <strong>Enrollment queue</strong>}
        </p>
        {queue && queue.requests.length > 0 && (
          <div className={styles.headActions}>
            {selectable.length > 0 && (
              <label className={styles.selectPage}>
                <input type="checkbox" disabled={working}
                  checked={selectedRequests.length === selectable.length}
                  ref={(checkbox) => {
                    if (checkbox) checkbox.indeterminate = selectedRequests.length > 0 && selectedRequests.length < selectable.length;
                  }}
                  onChange={(event) => setSelected(event.target.checked ? selectable.map((row) => row.installationId) : [])}
                />
                Select page
              </label>
            )}
            {selectedRequests.length > 0 && (
              <button type="button" className="primary" disabled={working} onClick={() => void review(selectedRequests, "approve")}>
                Approve selected ({selectedRequests.length})
              </button>
            )}
          </div>
        )}
      </div>
      {loading && <p className="panelMessage" role="status">{queue ? "Updating pending requests…" : "Loading pending requests…"}</p>}
      {queue && queue.requests.length > 0 && (
        <ul className={styles.enrollmentList} role="list" aria-label="Pending installations" aria-busy={loading}>
          {queue.requests.map((row) => (
            <EnrollmentRow
              key={row.installationId} row={row} checked={selected.includes(row.installationId)}
              disabled={working || !ready}
              active={progress?.request.installationId === row.installationId}
              onSelect={(checked) => changeSelection(row.installationId, checked)}
              onApprove={() => void review([row], "approve")}
              onLink={(id) => void review([row], "approve", id)}
              onReject={() => void review([row], "reject")}
            />
          ))}
        </ul>
      )}
      {ready && queue.requests.length === 0 && (
        <div className={`panelMessage ${styles.queueEmpty}`}>
          <strong>No requests awaiting review</strong>
          <p>{batchId ? "Start the agent with this batch’s configuration, then refresh." : "Create a batch to enroll new devices, or refresh to check for new requests."}</p>
        </div>
      )}
      {ready && lastPage > 1 && (
        <div className={`tableTools ${styles.enrollmentPagination}`}>
          <button type="button" disabled={working || page <= 1} onClick={() => selectPage(page - 1)}>Previous</button>
          <span>Page {page} of {lastPage}</span>
          <button type="button" disabled={working || page >= lastPage} onClick={() => selectPage(page + 1)}>Next</button>
        </div>
      )}
    </section>
  );
}

function EnrollmentRow({ row, checked, disabled, active, onSelect, onApprove, onLink, onReject }: {
  row: PendingAgentEnrollment;
  checked: boolean;
  disabled: boolean;
  active: boolean;
  onSelect: (checked: boolean) => void;
  onApprove: () => void;
  onLink: (existingDeviceId: string) => void;
  onReject: () => void;
}) {
  const match = row.hostnameMatch;
  const hardware = [row.manufacturer, row.model].filter(Boolean).join(" ") || "Hardware unavailable";
  return (
    <li className={styles.enrollmentRow} data-selected={checked} data-reviewing={active}>
      <div className={styles.requestSelection}>
        {match === null && (
          <input type="checkbox" checked={checked} disabled={disabled} aria-label={`Select ${row.hostname}`} onChange={(event) => onSelect(event.target.checked)} />
        )}
      </div>
      <div className={styles.requestIdentity}>
        <h3>{row.hostname}</h3>
        <p>{hardware}</p>
        <details className={styles.requestDetails}>
          <summary>Device identifiers</summary>
          <dl>
            <dt>Serial number</dt><dd>{row.serialNumber ?? "Unavailable"}</dd>
            <dt>Installation ID</dt><dd><code>{row.installationId}</code></dd>
          </dl>
        </details>
      </div>
      <dl className={styles.requestEnvironment}>
        <dt>Windows and agent</dt>
        <dd>{row.operatingSystem}<small>{row.agentVersion}</small></dd>
        <dt className={styles.receivedLabel}>Reported IPv4</dt>
        <dd>{row.ipAddress ? <code>{row.ipAddress}</code> : "Unavailable"}</dd>
      </dl>
      <dl className={styles.requestBatch}>
        <dt>Batch</dt>
        <dd>{row.batch.name}</dd>
        <dt className={styles.receivedLabel}>Last received</dt>
        <dd><time dateTime={row.lastReceivedAt}>{formatTime(row.lastReceivedAt)}</time><small>{row.submissionCount} {row.submissionCount === 1 ? "submission" : "submissions"}</small></dd>
      </dl>
      <div className={styles.requestActions}>
        {match === "AMBIGUOUS" && <p>Resolve duplicate hostnames in Device inventory.</p>}
        {match === null && (
          <button type="button" className="primary" disabled={disabled} aria-label={`Approve ${row.hostname}`} onClick={onApprove}>
            Approve
          </button>
        )}
        {match && match !== "AMBIGUOUS" && (
          <button
            type="button" className="primary" disabled={disabled} aria-label={`Link to ${match.hostname}`}
            onClick={() => {
              if (window.confirm(`Link this agent to ${match.hostname} and replace its active agent credential?`)) onLink(match.id);
            }}
          >
            Link to existing
          </button>
        )}
        <button
          type="button" className={styles.dangerButton} disabled={disabled}
          aria-label={`Reject ${row.hostname}`}
          onClick={() => {
            if (window.confirm(`Reject the request from ${row.hostname}?`)) onReject();
          }}
        >
          Reject
        </button>
        {match && match !== "AMBIGUOUS" && <p>Matches {match.hostname}</p>}
      </div>
    </li>
  );
}

async function saveDecision(installationId: string, decision: Decision, existingDeviceId?: string) {
  const controller = new AbortController();
  let timeoutId: number | undefined;
  try {
    await Promise.race([
      apiClient(`${root}/requests/${installationId}/${decision}`, {
        method: "POST", signal: controller.signal,
        ...(decision === "approve" ? { body: JSON.stringify({ existingDeviceId }) } : {}),
      }),
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error("Enrollment decision timed out"));
          controller.abort();
        }, 20_000);
      }),
    ]);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function EnrollmentBatchForm({ onCancel, onCreated }: {
  onCancel: () => void;
  onCreated: (batch: CreatedAgentEnrollmentBatch, apiUrl: string, allowLanHttp: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [allowLanHttp, setAllowLanHttp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldError, setFieldError] = useState<"name" | "address" | null>(null);
  const lanHttpAddress = !parseEnrollmentApiUrl(address) && Boolean(parseEnrollmentApiUrl(address, true));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const useLanHttp = lanHttpAddress && allowLanHttp;
    const apiUrl = parseEnrollmentApiUrl(address, useLanHttp);
    setFieldError(null);
    setFormError("");
    if (!name.trim() || !apiUrl) {
      setFieldError(!name.trim() ? "name" : "address");
      return;
    }

    setSaving(true);
    try {
      const batch = await apiClient<CreatedAgentEnrollmentBatch>(`${root}/batches`, {
        method: "POST", body: JSON.stringify({ name: name.trim() }),
      });
      onCreated(batch, apiUrl, useLanHttp);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Could not create the enrollment batch.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={`${styles.deviceForm} ${styles.batchForm}`} onSubmit={submit} aria-label="Create enrollment batch">
      <label>
        Batch name
        <input value={name} maxLength={80} required autoFocus disabled={saving} aria-invalid={fieldError === "name"} onChange={(event) => setName(event.target.value)} />
        {fieldError === "name" && <small role="alert">Enter a batch name.</small>}
      </label>
      <label>
        Agent API URL
        <input type="url" value={address} required placeholder="https://patch.office.example/api" disabled={saving} aria-invalid={fieldError === "address"} onChange={(event) => {
          setAddress(event.target.value);
          setAllowLanHttp(false);
          setFieldError(null);
        }} />
        {fieldError === "address" && <small role="alert">{lanHttpAddress
          ? "Enable LAN HTTP to use this address for testing."
          : "Enter an HTTPS API address ending in /api, or use HTTP with a loopback or private IPv4 address for testing."}</small>}
      </label>
      {lanHttpAddress && (
        <div className={styles.lanHttpOption}>
          <label>
            <input type="checkbox" checked={allowLanHttp} disabled={saving} aria-describedby="lan-http-hint" onChange={(event) => {
              setAllowLanHttp(event.target.checked);
              setFieldError(null);
            }} />
            Allow HTTP for LAN testing
          </label>
          <p id="lan-http-hint">HTTP sends credentials without encryption. Use a trusted test network.</p>
        </div>
      )}
      <p className={styles.batchHint}>New devices can submit requests for 24 hours after you create the batch.</p>
      {formError && <p className={styles.error} role="alert">{formError}</p>}
      <div className={styles.headActions}>
        <button type="submit" className="primary" disabled={saving}>{saving ? "Creating..." : "Create enrollment batch"}</button>
        <button type="button" className={styles.actionButton} disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function formatTime(value: string) {
  return timeFormat.format(new Date(value));
}

function downloadConfiguration(configuration: string) {
  const file = new Blob([configuration], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "agent-enrollment.env";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
