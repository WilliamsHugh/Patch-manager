# INSTALL-01: locally approved Windows Update installation

Status: implementation design, approved flow. Owner: member 1. Base: `f453956`. [Rendered flow](INSTALL-01_FLOW.html).

Role correction (PLAN-ROLE-01, 2026-12-03): Admin now creates, edits and submits Deployment Plans. Manager still reviews; Helpdesk dispatches only an approved `WINDOWS_INSTALL` plan. This supersedes the earlier Helpdesk plan-authoring references below and does not change agent local consent or exact update mapping.

Consent retry (INSTALL-RETRY-01, 2026-12-04): Helpdesk may requeue the same device-bound request on a previously Manager-approved real Plan only when every task ended `CANCELLED` before download. The API checks a fresh scan for each original exact update ID and atomically returns the Plan to `DEPLOYING`; the agent asks the local user again. A `DECLINED` decision, successful install or ambiguous failure cannot be retried through this endpoint. No new Plan or install-request row is created.

## Boundary

The approved Deployment Plan is the only source of an installation request. Existing plans remain `SIMULATION` by default. A `WINDOWS_INSTALL` plan stores each `(deviceId, patchId)` task's exact Windows Update ID, title and source scan ID before Manager approval. The catalog Patch is a review association, never an executable or an inferred KB mapping. Only fresh `AgentScanResult` version 1 with `SUCCESS` and a matching update ID can supply the mapping. A stale/failed scan blocks submission and dispatch. The agent re-searches Windows Update and selects the same update ID before download; if it is absent, it reports unavailable.

The API authenticates the Helpdesk starter with JWT and the polling/reporting agent with its device-bound credential. The agent initiates every connection; the server stores requests for its next poll. One request is created per real plan task, with an idempotent unique task ID. A second deploy cannot create duplicate work. The agent claims at most one pending request for its own Device; other devices cannot claim or report it. Only a real plan can create requests; simulation remains a separate path.

## Installation state

`QUEUED → AWAITING_USER → DOWNLOADING → INSTALLING → INSTALLED | RESTART_REQUIRED | FAILED`.

`AWAITING_USER → DECLINED | CANCELLED | TIMED_OUT | FAILED`.

Terminal states never auto-retry installation. A repeated identical result acknowledgement is idempotent; a conflicting or reordered result is rejected. If the agent dies after accepting, the server leaves the request visible as incomplete/unknown for diagnosis rather than silently starting another install. The agent persists an unsent terminal report locally and retries delivery without rerunning Windows Update. Audit records actors and IDs, never credentials or raw shell output.

## Local decision and Windows execution

The portable agent is run interactively **as Administrator on a disposable Windows VM** for this acceptance milestone. Real install is disabled by default and needs `AGENT_ENABLE_REAL_INSTALL=1` in addition to the approved plan and the local consent. The agent launches a separate Windows console with the plan/device/update title, the configured Windows Update source, potential restart warning, and A/D choices. Any close, unrecognized response or timeout stops before download. The prompt text is untrusted display data, never executed as a command. If no interactive desktop or administrator rights are available, report failure; do not self-elevate a user-writable script or bypass UAC.

After acceptance, the agent invokes a fixed local Windows Update adapter with an exact, validated update ID. The adapter re-searches the update, uses the Windows Update downloader/installer, bounds output/time, reports HRESULT/result and `RebootRequired`, then triggers a read-only scan. It never accepts remote PowerShell, URLs, file paths or arbitrary command arguments, and it never restarts or rolls back Windows. A successful installer call and a post-install scan are separate observations.

## Verification

- API tests: role denial, wrong-device machine token, stale/missing update mapping, unapproved plan, duplicate deploy/claim, valid/invalid state transitions, idempotent report and simulation isolation.
- Agent fixtures on Linux: no install without opt-in or consent, declined/closed/timed-out prompt, fixed update ID, malformed server response, result spool and retry. Linux fixtures cannot prove Windows behavior.
- Windows VM: run the agent elevated; choose one update intentionally; test decline first and confirm no download, then accept and record Windows Update result and post-install scan. Do not run an actual install as part of automated local tests or on the Linux host.
- Database: Prisma validate/generate/migrate/seed on a disposable database; do not mutate the configured shared Supabase database for verification.
- Web: approved rendered flow, `docs/UI_DESIGN_CONTRACT.md` checks, desktop/mobile, role visibility, route switching, lint and build.

Microsoft references: [WUA API](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/portal-client), [WUA permissions](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/secured-methods-and-properties-in-the-wua-api), [WUA download](https://learn.microsoft.com/en-us/windows/win32/api/wuapi/nf-wuapi-iupdatedownloader-download), [installation result](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/iupdateinstallationresult-properties).
