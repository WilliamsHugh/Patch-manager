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
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [showBatchForm, setShowBatchForm] = useState(false);
  const [createdBatch, setCreatedBatch] = useState<{
    name: string; expiresAt: string; configuration: string;
  } | null>(null);

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    setBatchError("");
    apiClient<AgentEnrollmentBatchInfo[]>(`${root}/batches`, { signal: controller.signal })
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
    apiClient<AgentEnrollmentQueue>(`${root}/requests?${query}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(Math.ceil(data.pendingCount / data.pageSize), 1);
        if (page > lastPage) {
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
    setSelected([]);
    setPage(1);
    setBatchId(id);
  }

  function selectPage(next: number) {
    setSelected([]);
    setPage(next);
  }

  function changeSelection(id: string, checked: boolean) {
    setSelected((current) => checked ? [...current, id] : current.filter((item) => item !== id));
  }

  async function review(requests: PendingAgentEnrollment[], decision: "approve" | "reject", existingDeviceId?: string) {
    setWorking(true);
    setNotice("");
    setDecisionError("");
    const errors: string[] = [];
    const succeeded: string[] = [];
    for (const request of requests) {
      try {
        await apiClient(`${root}/requests/${request.installationId}/${decision}`, {
          method: "POST",
          ...(decision === "approve" ? { body: JSON.stringify({ existingDeviceId }) } : {}),
        });
        succeeded.push(request.installationId);
      } catch (error) {
        errors.push(`${request.hostname} — ${error instanceof ApiError ? error.message : "Could not save the decision."}`);
      }
    }
    if (succeeded.length) {
      setSelected((current) => current.filter((id) => !succeeded.includes(id)));
      setNotice(`${succeeded.length} ${succeeded.length === 1 ? "request" : "requests"} ${decision === "approve" ? "approved" : "rejected"}.`);
    }
    if (errors.length) setDecisionError(errors.length === 1 ? errors[0] : `${errors.length} decisions could not be saved. ${errors[0]}`);
    setLoading(true);
    setWorking(false);
    setRefresh((current) => current + 1);
  }

  const ready = !loading && !loadError && queue;
  const selectable = ready ? queue.requests.filter((row) => row.hostnameMatch === null) : [];
  const selectedRequests = selectable.filter((row) => selected.includes(row.installationId));
  const lastPage = Math.max(1, Math.ceil((queue?.pendingCount ?? 0) / (queue?.pageSize ?? 25)));

  return (
    <section className="dataPanel" aria-labelledby="pending-requests-heading">
      <div className={`dataHead ${styles.enrollmentHead}`}>
        <div>
          <h2 id="pending-requests-heading" ref={heading} tabIndex={-1}>Pending requests</h2>
          <p>Compare the reported hardware with your rollout list before approving.</p>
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
            setRefresh((current) => current + 1);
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
        <DashboardActionButton disabled={working || loading} onClick={() => setRefresh((current) => current + 1)}>Refresh</DashboardActionButton>
        <button
          type="button" className="primary" disabled={working || selectedRequests.length === 0}
          onClick={() => void review(selectedRequests, "approve")}
        >
          {working ? "Saving..." : selectedRequests.length ? `Approve selected (${selectedRequests.length})` : "Approve selected"}
        </button>
      </div>
      {batchError && <p className={styles.error} role="alert">{batchError}</p>}
      {notice && <p className={styles.enrollmentSummary} role="status">{notice}</p>}
      {decisionError && <p className={styles.error} role="alert">{decisionError}</p>}
      {ready && (
        <p className={styles.enrollmentSummary} aria-live="polite">
          <strong>{queue.pendingCount}</strong> pending {queue.pendingCount === 1 ? "installation" : "installations"}
          {" · "}{queue.pendingSubmissionCount} {queue.pendingSubmissionCount === 1 ? "submission" : "submissions"} from pending installations
        </p>
      )}

      <div className="tableWrap" role="region" aria-label="Enrollment requests table" tabIndex={0} aria-busy={loading}>
        <table className={styles.enrollmentTable}>
          <thead>
            <tr>
              <th scope="col">
                <input
                  type="checkbox" aria-label="Select all new devices on this page"
                  disabled={working || selectable.length === 0}
                  checked={selectable.length > 0 && selectedRequests.length === selectable.length}
                  ref={(checkbox) => {
                    if (checkbox) checkbox.indeterminate = selectedRequests.length > 0 && selectedRequests.length < selectable.length;
                  }}
                  onChange={(event) => setSelected(event.target.checked ? selectable.map((row) => row.installationId) : [])}
                />
              </th>
              <th scope="col">Hostname</th>
              <th scope="col">Hardware</th>
              <th scope="col">Windows</th>
              <th scope="col">Batch</th>
              <th scope="col">Last received</th>
              <th scope="col">Submissions</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          {ready && (
            <tbody>
              {queue.requests.map((row) => (
                <EnrollmentRow
                  key={row.installationId}
                  row={row}
                  checked={selected.includes(row.installationId)}
                  disabled={working}
                  onSelect={(checked) => changeSelection(row.installationId, checked)}
                  onLink={(id) => void review([row], "approve", id)}
                  onReject={() => void review([row], "reject")}
                />
              ))}
            </tbody>
          )}
        </table>
        {loading && <p className="panelMessage" role="status">Loading pending requests...</p>}
        {loadError && <p className="panelMessage" role="alert">{loadError}</p>}
        {ready && queue.requests.length === 0 && (
          <p className="panelMessage">{batchId ? "No installations are waiting for review in this batch." : "No pending requests. Create a batch to enroll new devices."}</p>
        )}
      </div>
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

function EnrollmentRow({ row, checked, disabled, onSelect, onLink, onReject }: {
  row: PendingAgentEnrollment;
  checked: boolean;
  disabled: boolean;
  onSelect: (checked: boolean) => void;
  onLink: (existingDeviceId: string) => void;
  onReject: () => void;
}) {
  const match = row.hostnameMatch;
  const hardware = [row.manufacturer, row.model].filter(Boolean).join(" ") || "Hardware unavailable";
  return (
    <tr>
      <td>
        {match === null && (
          <input type="checkbox" checked={checked} disabled={disabled} aria-label={`Select ${row.hostname}`} onChange={(event) => onSelect(event.target.checked)} />
        )}
      </td>
      <td><b>{row.hostname}</b><small>{row.installationId}</small></td>
      <td>
        {hardware}
        <small>{row.serialNumber ? `Serial ${row.serialNumber}` : "Serial unavailable"}</small>
      </td>
      <td>{row.operatingSystem}<small>{row.agentVersion}</small></td>
      <td>{row.batch.name}</td>
      <td><time dateTime={row.lastReceivedAt}>{formatTime(row.lastReceivedAt)}</time></td>
      <td>{row.submissionCount}</td>
      <td>
        {match === "AMBIGUOUS" && <small>Resolve duplicate hostnames in Device inventory.</small>}
        {match && match !== "AMBIGUOUS" && (
          <button
            type="button" className={styles.actionButton} disabled={disabled}
            onClick={() => {
              if (window.confirm(`Link this agent to ${match.hostname} and replace its active agent credential?`)) onLink(match.id);
            }}
          >
            Link to {match.hostname}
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
      </td>
    </tr>
  );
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
