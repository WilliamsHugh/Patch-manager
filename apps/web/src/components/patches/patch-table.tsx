"use client";

import { PatchSeverity } from "@patch-management/shared";

export interface PatchSoftware {
  id: string;
  name: string;
  vendor: string;
  currentVersion: string | null;
}

export interface PatchItem {
  id: string;
  code: string;
  title: string;
  description: string | null;
  version: string | null;
  severity: PatchSeverity;
  releasedAt: string;
  requiresRestart: boolean;
  softwareId: string;
  createdAt: string;
  software: PatchSoftware;
  patchStatus?: "PENDING_REVIEW" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "SKIPPED";
  securityNote?: string | null;
  securityDecision?: "DEPLOY" | "SKIP" | null;
  securityReviewedAt?: string | null;
  securityReviewedById?: string | null;
  testResult?: "NOT_TESTED" | "PASSED" | "FAILED";
  testEnvironment?: string | null;
  testNote?: string | null;
  testedAt?: string | null;
  testedById?: string | null;
  managerDecision?: "APPROVED" | "REJECTED" | null;
}

interface PatchTableProps {
  patches: PatchItem[];
  canManage: boolean;
  onEdit: (patch: PatchItem) => void;
  onView: (patch: PatchItem) => void;
  onDelete: (patch: PatchItem) => void;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-US");
}

function severityLabel(severity: PatchSeverity) {
  switch (severity) {
    case PatchSeverity.CRITICAL:
      return "Critical";
    case PatchSeverity.HIGH:
      return "High";
    case PatchSeverity.MEDIUM:
      return "Medium";
    case PatchSeverity.LOW:
      return "Low";
    default:
      return severity;
  }
}

export function PatchTable({
  patches,
  canManage,
  onEdit,
  onView,
  onDelete,
}: PatchTableProps) {
  return (
    <>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>PATCH CODE</th>
              <th>TITLE</th>
              <th>SOFTWARE</th>
              <th>SEVERITY</th>
              <th>REVIEW</th>
              <th>VERSION</th>
              <th>RELEASE DATE</th>
              <th>RESTART</th>
              <th>ACTIONS</th>
            </tr>
          </thead>

          <tbody>
            {patches.map((patch) => (
              <tr key={patch.id}>
                <td>
                  <button
                    className="machineName"
                    type="button"
                    onClick={() => onView(patch)}
                  >
                    {patch.code}
                  </button>
                </td>

                <td>{patch.title}</td>

                <td>
                  <b>{patch.software.name}</b>
                  <div>
                    <small>{patch.software.vendor}</small>
                  </div>
                </td>

                <td>{severityLabel(patch.severity)}</td>
                <td>{(patch.patchStatus ?? "PENDING_REVIEW").replaceAll("_", " ")}</td>

                <td>{patch.version ?? "—"}</td>

                <td>{formatDate(patch.releasedAt)}</td>

                <td>
                  {patch.requiresRestart ? "Yes" : "No"}
                </td>

                <td>
                  <div
                    style={{
                      display: "flex",
                      gap: 10,
                      alignItems: "center",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onView(patch)}
                      style={{
                        border: 0,
                        background: "none",
                        color: "var(--accent-text)",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      View
                    </button>

                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(patch)}
                          style={{
                            border: 0,
                            background: "none",
                            color: "var(--accent-text)",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => onDelete(patch)}
                          style={{
                            border: 0,
                            background: "none",
                            color: "var(--danger-text)",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="tableFoot">
        <span>
          Total: <strong>{patches.length}</strong> patches
        </span>
      </div>
    </>
  );
}
