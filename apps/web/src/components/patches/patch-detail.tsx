"use client";

import { PatchItem } from "./patch-table";
import { useEffect, useRef, useState } from "react";
import { PatchSeverity, Role } from "@patch-management/shared";
import { CloseIcon } from "@/components/ui/icons";
import styles from "./patch-review.module.css";

interface PatchDetailProps {
  patch: PatchItem;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (patch: PatchItem) => void;
  reviewRole: Role | null;
  onSecurityReview: (note: string, decision: "DEPLOY" | "SKIP", severity: PatchSeverity) => Promise<void>;
  onRecordTest: (result: "PASSED" | "FAILED", environment: string, note: string) => Promise<void>;
  onManagerDecision: (decision: "APPROVED" | "REJECTED") => Promise<void>;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-US");
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function severityLabel(
  severity: PatchItem["severity"],
) {
  switch (severity) {
    case "CRITICAL":
      return "Critical";

    case "HIGH":
      return "High";

    case "MEDIUM":
      return "Medium";

    case "LOW":
      return "Low";

    default:
      return severity;
  }
}

export function PatchDetail({
  patch,
  canEdit,
  onClose,
  onEdit,
  reviewRole,
  onSecurityReview,
  onRecordTest,
  onManagerDecision,
}: PatchDetailProps) {
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<"DEPLOY" | "SKIP">("DEPLOY");
  const [assessedSeverity, setAssessedSeverity] = useState<PatchSeverity>(patch.severity);
  const [testResult, setTestResult] = useState<"PASSED" | "FAILED">("PASSED");
  const [environment, setEnvironment] = useState("");
  const [testNote, setTestNote] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const reviewState = `${patch.id}:${patch.patchStatus}:${patch.testResult}:${patch.managerDecision}`;
  const previousReviewState = useRef(reviewState);
  const manualTest = patch.testResult ?? "NOT_TESTED";
  const approvalReady = patch.securityDecision === "DEPLOY" && !!patch.securityNote?.trim() &&
    !!patch.securityReviewedAt && !!patch.securityReviewedById && manualTest === "PASSED" &&
    !!patch.testEnvironment?.trim() && !!patch.testNote?.trim() && !!patch.testedAt && !!patch.testedById;

  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => { trigger?.focus(); };
  }, []);

  useEffect(() => {
    setNote("");
    setDecision("DEPLOY");
    setAssessedSeverity(patch.severity);
    setTestResult("PASSED");
    setEnvironment("");
    setTestNote("");
    setReviewError("");
  }, [patch.id]);

  useEffect(() => {
    if (previousReviewState.current !== reviewState && previousReviewState.current.startsWith(`${patch.id}:`)) {
      reviewHeadingRef.current?.focus();
    }
    previousReviewState.current = reviewState;
  }, [patch.id, reviewState]);

  useEffect(() => { if (reviewError) errorRef.current?.focus(); }, [reviewError]);

  async function runReview(action: () => Promise<void>) {
    setReviewBusy(true);
    setReviewError("");
    try { await action(); }
    catch (error) {
      const reason = (error instanceof Error ? error.message : "The request failed").replace(/[.!?]+$/, "");
      setReviewError(`${reason}. Check the review fields and try again.`);
    }
    finally { setReviewBusy(false); }
  }
  return (
    <div
      className="drawerBackdrop"
      onClick={() => { if (!reviewBusy) onClose(); }}
    >
      <div
        className="drawer"
        onClick={(event) =>
          event.stopPropagation()
        }
      >
        <div className="drawerHead">
          <div>
            <small>PATCH DETAIL</small>

            <h2>{patch.code}</h2>
          </div>

          <button
            type="button"
            ref={closeButtonRef}
            onClick={onClose}
            disabled={reviewBusy}
            aria-label="Close patch details"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div style={{ marginTop: 24 }}>
          <p>
            <b>Title:</b>
            <br />
            {patch.title}
          </p>

          <p style={{ marginTop: 16 }}>
            <b>Software:</b>
            <br />
            {patch.software.name} —{" "}
            {patch.software.vendor}
          </p>

          <p style={{ marginTop: 16 }}>
            <b>Severity:</b>
            <br />
            {severityLabel(
              patch.severity,
            )}
          </p>

          <p style={{ marginTop: 16 }}>
            <b>Version:</b>
            <br />
            {patch.version ?? "—"}
          </p>

          <p style={{ marginTop: 16 }}>
            <b>Release date:</b>
            <br />
            {formatDate(
              patch.releasedAt,
            )}
          </p>

          <p style={{ marginTop: 16 }}>
            <b>Restart required:</b>
            <br />
            {patch.requiresRestart
              ? "Yes"
              : "No"}
          </p>

          <p style={{ marginTop: 16 }}>
            <b>Description:</b>
            <br />
            {patch.description ||
              "No description available."}
          </p>

          <section className={styles.review} aria-label="Patch review">
            <h3 ref={reviewHeadingRef} tabIndex={-1}>Review and manual test</h3>
            <p><b>Status:</b> {(patch.patchStatus ?? "PENDING_REVIEW").replaceAll("_", " ")}</p>
            {patch.securityNote && <p><b>Security assessment:</b> {patch.securityNote}</p>}
            {patch.securityDecision && <p><b>Security recommendation:</b> {patch.securityDecision}</p>}
            <p><b>Manual test:</b> {manualTest === "NOT_TESTED" ? "Not tested" : manualTest === "PASSED" ? "Passed" : "Failed"}</p>
            {patch.testEnvironment && <p><b>Test environment:</b> {patch.testEnvironment}</p>}
            {patch.testNote && <p><b>Test observations:</b> {patch.testNote}</p>}
            {patch.testedAt && <p><b>Test recorded:</b> {formatDateTime(patch.testedAt)}</p>}
            {patch.managerDecision && <p><b>Manager decision:</b> {patch.managerDecision}</p>}
            {reviewRole === Role.SECURITY_ANALYST && (patch.patchStatus ?? "PENDING_REVIEW") === "PENDING_REVIEW" && (
              <form onSubmit={(event) => { event.preventDefault(); void runReview(() => onSecurityReview(note, decision, assessedSeverity)); }}>
                <label htmlFor="assessed-severity">Assessed severity</label>
                <select id="assessed-severity" value={assessedSeverity} disabled={reviewBusy} onChange={(event) => setAssessedSeverity(event.target.value as PatchSeverity)}>
                  <option value={PatchSeverity.LOW}>Low</option>
                  <option value={PatchSeverity.MEDIUM}>Medium</option>
                  <option value={PatchSeverity.HIGH}>High</option>
                  <option value={PatchSeverity.CRITICAL}>Critical</option>
                </select>
                <label htmlFor="security-note">Security assessment</label>
                <textarea id="security-note" value={note} disabled={reviewBusy} onChange={(event) => setNote(event.target.value)} minLength={10} maxLength={4000} required />
                <label htmlFor="security-decision">Recommendation</label>
                <select id="security-decision" value={decision} disabled={reviewBusy} onChange={(event) => setDecision(event.target.value as "DEPLOY" | "SKIP")}>
                  <option value="DEPLOY">Recommend deployment</option><option value="SKIP">Skip patch</option>
                </select>
                <button type="submit" className="drawerAction primary" disabled={reviewBusy}>{reviewBusy ? "Saving assessment…" : "Save security assessment"}</button>
              </form>
            )}
            {reviewRole === Role.SECURITY_ANALYST && patch.patchStatus === "UNDER_REVIEW" && patch.securityDecision === "DEPLOY" && (
              <form onSubmit={(event) => { event.preventDefault(); void runReview(() => onRecordTest(testResult, environment, testNote)); }}>
                <h4>{manualTest === "NOT_TESTED" ? "Manual VM/staging test" : "Record a retest"}</h4>
                <p>Record a test performed on a VM or staging system. This form does not run the patch.</p>
                <label htmlFor="test-environment">Test environment</label>
                <textarea id="test-environment" value={environment} disabled={reviewBusy} onChange={(event) => setEnvironment(event.target.value)} minLength={4} maxLength={300} required />
                <label htmlFor="test-result">Result</label>
                <select id="test-result" value={testResult} disabled={reviewBusy} onChange={(event) => setTestResult(event.target.value as "PASSED" | "FAILED")}>
                  <option value="PASSED">Passed</option><option value="FAILED">Failed</option>
                </select>
                <label htmlFor="test-note">Test observations and evidence</label>
                <textarea id="test-note" value={testNote} disabled={reviewBusy} onChange={(event) => setTestNote(event.target.value)} minLength={10} maxLength={4000} required />
                <button type="submit" className="drawerAction primary" disabled={reviewBusy}>{reviewBusy ? "Saving test…" : manualTest === "NOT_TESTED" ? "Record test result" : "Record retest"}</button>
              </form>
            )}
            {reviewRole === Role.MANAGER && patch.patchStatus === "UNDER_REVIEW" && (
              <>
                {!approvalReady && <p>Approval requires a written security assessment and a passed VM/staging test. Ask Security Analyst to complete the review and test.</p>}
                <div className={styles.actions}>
                  <button type="button" className="drawerAction primary" disabled={reviewBusy || !approvalReady} onClick={() => void runReview(() => onManagerDecision("APPROVED"))}>Approve patch</button>
                  <button type="button" className="drawerAction" disabled={reviewBusy} onClick={() => void runReview(() => onManagerDecision("REJECTED"))}>Reject patch</button>
                </div>
              </>
            )}
            {reviewError && <p ref={errorRef} tabIndex={-1} role="alert" className={styles.error}>{reviewError}</p>}
          </section>

          <div style={{ marginTop: 30 }}>
            {canEdit && (
              <button
                type="button"
                className="drawerAction primary"
                onClick={() =>
                  onEdit(patch)
                }
              >
                Edit
              </button>
            )}

            <button
              type="button"
              className="drawerAction"
              onClick={onClose}
              disabled={reviewBusy}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
