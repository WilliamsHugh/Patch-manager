# Patch Management System — Team Task and Branch Plan

Updated: **2026-12-02** for INSTALL-01. Earlier sections preserve their historical status until separately reverified. Repository source: `docs/TEAM_TASK_PLAN.md`; the file in Downloads is an export, not a separate task tracker. All paths below are relative to the repository root.

Read `docs/CODEBASE_AUDIT_2026-10-03.md` for implementation evidence and `docs/TASK_EXECUTION_CONTRACT.md` for mandatory contributor/AI rules. The old Sheet ownership is preserved: **member 1 = platform/admin/security; member 2 = inventory/agent/risk data; member 3 = operations/tickets/reports**. Old task IDs are carried forward from the local plan; this revision does not update or claim to freshly verify the Google Sheet.

## 1. Scope and completion rules

- Target: Windows user workstations, Linux-hosted API, PostgreSQL/Supabase, Next.js web. The endpoint agent really checks for available Windows updates and reports results. Existing plans/tasks are simulated. INSTALL-01 adds a separate, locally confirmed real Windows Update install path; restart and rollback remain excluded.
- Work is owned by domain; acceptance follows complete cross-role workflows. Do not build a separate application or duplicate modules for each role.
- Status vocabulary: `OPEN`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED_PENDING_MERGE`, `DONE`, `DEFERRED`. `DONE` needs an integrated commit plus acceptance evidence. A working API is not a completed UI workflow.
- `[x]` means that specific item has evidence. An unchecked item remains outstanding even when part of its old task already exists. Proposed feature branch names below have **not** been created by this planning pass.
- Preserve five static roles. Admin manages accounts/catalog/devices/policies and creates/submits Deployment Plans; Manager reviews Patches and Plans; Helpdesk supports users and dispatches approved real Windows install plans through the agent; Security Analyst records Patch security assessments and manual VM/staging test evidence and reads risk/audit data; User reads own device/ticket/notification data. PATCH-TEST-01 gates Patch and Plan approval. PLAN-ROLE-01 supersedes historical Helpdesk plan-creation assignments below. API ownership checks remain required even when a menu is hidden.

## 2. Work already present — do not rebuild

| Old work | Evidence / current status | Remaining assignment |
|---|---|---|
| ADM-01 refresh replay fix | Implemented in `9b36c96`, included in `da81ba4`; pending merge | BASE-01 integrates; M1-04 retests |
| Login/logout, five-role guards, account CRUD, software/patch/device CRUD | Present in main `bbfff3e`; see audit for gaps | Extend existing code, not replacement scaffolds |
| Cookie session / live data / loading / shared search and actions | Implemented in `26ac1b4` through `da81ba4`; pending merge | BASE-01; do not assign the conversion again |
| ADM-04/05/06 policy/audit reads | API in main; live read pages on pending branch | M1-03 adds editing/filtering; M2-01 adds patch audit coverage |
| INV-03/04/05/07 device details/compliance | Partial implementation in main | M2-01 correctness; M2-03 real scan presentation |
| INV-06 heartbeat/scan | Heartbeat/time tracking only; not Windows update discovery | M1-02 identity/contract; M2-02 collector; M2-03 persistence |
| SEC-02 risk inventory | Basic list/summary in main | M2-04 correctness and integration evidence |
| OPS-01/03 plans/review | Draft CRUD and review API exist; submission/state checks/review UI incomplete | M3-01 |
| OPS-04 tasks | Tasks created/listed, deploy changes status only | M3-02 |
| OPS-02/05/06/08 support | Basic ticket/notification APIs only | M3-03/M3-04 |
| OPS-07/SEC-03 dashboard/reports | Live data conversion on pending branch; basic overview API | M3-05 completes metrics after upstream work |
| ADM-03/08 schema/release; SEC-04 matrix | Schema/tests exist, release evidence incomplete | M1-02 shared contract, M1-04 final integration |

Audit checks on main-based application code: 30 API tests passed; full build and all-workspace lint passed after refreshing stale Next cache. Supabase and Windows integration were not rerun. See audit for revisions and limits.

## 3. Baseline gate — do this before feature branches

### PLAN-01 — this documentation revision

Owner: member 1. Branch: `docs/windows-agent-scan-contract` (existing, based on `main` at `bbfff3e`). Status: `IMPLEMENTED_PENDING_MERGE`; team review/integration remains pending. Allowed files: task/audit/rule documents, root/scoped `AGENTS.md`, README documentation links, PR template, and the requested Downloads export. No application changes.

- [x] Audit local main `bbfff3e` and pending frontend `da81ba4` separately.
- [x] Preserve Windows scan-only scope and the three member ownership boundaries.
- [x] Validate task IDs, unique branch names, acyclic dependencies, local documentation links and preservation of the pending UI contract.
- [x] Prepare the replacement plan/rules and matching Downloads export; verify exact content equality at handoff.
- [ ] Team review and integrate this documentation revision after the BASE-01 hold is released.

### BASE-01 — integrate the agreed baseline

Owner: member 1; reviewers: members 2 and 3. Status: `BLOCKED` pending the team's existing feature decisions. Integration target: `main`; review the existing `fix/dashboard-loading-controls` and `docs/windows-agent-scan-contract` branches. No automatic merge is authorized by this plan.

- [ ] Team explicitly releases the merge hold; compare with current remote main before integration.
- [ ] Integrate `fix/dashboard-loading-controls` including its auth/migration/live-data fixes. Its ancestor branches do not need separate feature merges.
- [ ] Integrate this documentation branch. Both branches add root `AGENTS.md`: preserve the UI rules **and** the new task/agent rules when resolving the expected add/add conflict. Preserve the latest UI contract requirements.
- [ ] Validate migration `20260930235500_add_plan_review_stages` on the test DB; do not create a duplicate migration for those existing fields.
- [ ] Run build/lint/API tests and five-role login/route smoke checks on the integrated commit; record the new base SHA here: `PENDING`.
- [ ] All members create branches from that updated, clean main. Until then: inspect/design/prepare Windows test access, but do not fork competing UI implementations or merge stale branches.

## 4. Branch overview and order

P0 closes access-control gaps; P1 completes the demonstration; P2 hardens remaining accuracy/coverage. Dependencies are per task, not a rule that all members must wait for a whole wave. No task is marked complete merely because its branch is proposed here.

| Task | Member | Priority | Proposed branch | Start after | Status |
|---|---|---|---|---|---|
| M1-01 Route and API permission alignment | 1 | P0 | `fix/m1-route-rbac-guards` | BASE-01 | OPEN |
| M1-02 Agent identity and shared scan contract | 1 | P1 | `feat/m1-agent-device-credentials` | BASE-01 | OPEN |
| M1-03 Policies and audit administration | 1 | P1 | `feat/m1-policy-audit-workflow` | M1-01 | OPEN |
| M1-04 Integrated role/release acceptance | 1 | P1 | `test/m1-release-rbac-acceptance` | All other P1 features; final pass after M2-04 | OPEN |
| M2-01 Inventory/compliance correctness | 2 | P1 | `fix/m2-inventory-compliance` | BASE-01 | OPEN |
| M2-02 Windows update scan adapter | 2 | P1 | `feat/m2-windows-update-scanner` | M1-02 contract merged | OPEN |
| M2-03 Scan ingestion and device results | 2 | P1 | `feat/m2-agent-scan-results` | M1-02, M2-01, M2-02 | OPEN |
| M2-04 Risk accuracy and cross-flow tests | 2 | P2 | `test/m2-risk-inventory-integration` | M2-03, M3-02 | OPEN |
| M3-01 Plan submission/review workflow | 3 | P1 | `feat/m3-plan-submit-review` | BASE-01 | OPEN |
| M3-02 Deployment task simulation | 3 | P1 | `feat/m3-plan-task-simulation` | M3-01, M2-01 selection contract | OPEN |
| M3-03 Ticket lifecycle | 3 | P1 | `feat/m3-ticket-lifecycle` | M3-02 (same owner), M1-01 | OPEN |
| M3-04 Notifications/read state | 3 | P1 | `feat/m3-notification-workflow` | M3-03 | OPEN |
| M3-05 Operational and scan reporting | 3 | P1 | `feat/m3-live-scan-reports` | M2-03, M3-02, M3-04 | OPEN |
| PATCH-TEST-01 Security assessment and manual test gate | 1 | P1 | `feat/m1-patch-test-gate` | Patch review API/migration on main `f453956` | IMPLEMENTED_PENDING_MERGE |
| INSTALL-01 User-approved Windows Update installation | 1 | P1 | `feat/m1-user-approved-windows-install` | Main `f453956` scan/agent identity; enrollment branch required for final portable-bundle acceptance | IMPLEMENTED_PENDING_MERGE |
| PLAN-ROLE-01 Admin plan ownership and Helpdesk real dispatch | 1 | P1 | `fix/m1-admin-plan-ownership` | `integration/m1-agent-enrollment-install` at `e4bdbe7`; PATCH-TEST-01 integration still pending | IMPLEMENTED_PENDING_MERGE |
| INSTALL-RETRY-01 Re-prompt a cancelled approved install | 1 | P1 | `fix/m1-admin-plan-ownership` | INSTALL-01 and PLAN-ROLE-01 on this branch at `644d350` | IMPLEMENTED_PENDING_MERGE |

### PATCH-TEST-01 — require reviewed and tested Patches before approval

The project owner assigned this task to **member 1** on 2026-12-03, approved manual VM/staging result entry by Security Analyst, and required both Patch and Deployment Plan approval gates. Branch `feat/m1-patch-test-gate` starts at main `f453956`; the separate agent/install integration branch is not a prerequisite. The [rendered flow](PATCH-TEST-01_FLOW.html) was approved. Detailed behavior is in [PATCH-TEST-01_SPEC.md](PATCH-TEST-01_SPEC.md). Reviewer: member 2 for Patch/schema changes, member 3 for plan transitions. This task supersedes the old deferred Patch approval entry, but does not add automated staging installation or CVSS calculations.

Allowed: `apps/api/src/modules/patches` and tests, `apps/api/src/modules/deployment-plans/deployment-plans.service.ts` and its tests, minimal `apps/api/prisma/schema.prisma` plus one additive migration and seed preservation of reviewed Patches, `apps/web/src/components/patches` and the Patches page, README and this task's documents. Schema/migration/seed reservation: **PATCH-TEST-01, member 1 only**, reviewer member 2. No other task edits these files concurrently. The root untracked report/export files are user work and must remain untouched.

- [x] Analyst confirms severity and writes a security assessment; only Analyst can record a VM/staging test with outcome, environment and observations. Failed tests may be repeated before Manager decision. Verified by API role, DTO and transition tests.
- [x] Manager cannot approve a Patch without a deploy recommendation, assessment and passing test. Manager can reject an assessed Patch. Admin edits reset approvals and test evidence. Verified by API transition tests.
- [x] Admin cannot submit a plan containing an unapproved/untested Patch; Manager cannot approve such a plan; Helpdesk cannot dispatch it. Recheck at each transition, including after a Patch edit. Verified by service tests and conditional transition queries; live DB verification remains open.
- [ ] UI follows the approved drawer flow, remains English/responsive/keyboard accessible, and the shared dashboard shell is unchanged. Approved desktop/mobile flow preview, unchanged shell and web build verified; authenticated browser interaction remains open.
- [x] API role/transition tests, Prisma validate/generate, API/web lint/build and diff checks pass. DB migration and browser/manual acceptance remain separately recorded until actually run.

Verification at base `f453956` plus this branch's working changes (2026-12-03): `npx tsx --test test/*.spec.ts` in `apps/api` (57/57 passed); `npm run lint` and `npm run build` at root (passed); `npx prisma validate` in `apps/api` (passed); `git diff --check` (passed). The additive SQL was compared with `prisma migrate diff` for the schema change. Migration/seed were not applied to the shared Supabase database. The authenticated browser flow and Windows VM test evidence were not run in this branch.
### INSTALL-RETRY-01 — retry local consent without creating a new plan

The project owner assigned this follow-up to member 1 on 2026-12-04 for terminal-driven Windows acceptance. Only IT Helpdesk may retry a previously Manager-approved `WINDOWS_INSTALL` plan whose tasks were all cancelled before download. The endpoint rechecks exact update IDs against a recent successful scan, then atomically requeues the existing device-bound requests and restores the plan to `DEPLOYING`. A later INSTALL-01 acceptance failure safely extends the retryable set to `FAILED` with the exact `ACCEPTANCE_ACK_FAILED` code: the agent did not call Windows Update without an acknowledged `DOWNLOADING` event. It cannot retry a user `DECLINED` response, a successful or ambiguous installation result, an unreviewed plan, a simulation or an active plan. The agent still asks the local user; this endpoint cannot start a download on its own.

Branch: `fix/m1-admin-plan-ownership`, base `644d350`. Allowed paths: Deployment Plans controller/service and related API tests, this task plan, INSTALL-01 acceptance/spec documentation and README. No schema, shared type, web or agent runtime changes. Reviewers: member 3 for Plan state and member 2 for agent handoff. Verify role guards, accepted/rejected states, scan revalidation, atomic reset, API suite, lint/build and `git diff --check`. Use the configured database only for read-only inspection; the owner will invoke the retry command on the Windows VM acceptance setup.

- [x] The Helpdesk-only `POST /api/deployment-plans/:id/retry` route requeues the existing cancelled request and returns the Plan to `DEPLOYING`; the API unit test verifies the same request is updated, not recreated. Windows VM prompt delivery remains unchecked below.
- [x] Five-role RBAC metadata and service tests reject unreviewed/non-real/active Plans, `DECLINED` and installed requests without writes.
- [x] The service revalidates each original update ID against a fresh successful scan before one conditional nested Plan/Task/Request update. Unit tests verify scan failure blocks writes and inspect Plan/request status guards; a live concurrent retry test remains pending.
- [x] On 2026-12-04, focused API tests (16 passed), full API tests (65 passed, 1 enrollment HTTP test skipped), API lint/build, Swagger route inspection and `git diff --check` passed. README contains a terminal command; no live install request was sent by this verification.
- [ ] Windows VM receives the retried request, shows the A/D console, and records the chosen outcome.

### PLAN-ROLE-01 — align Plan permissions with the accepted operating flow

The project owner assigned this correction to **member 1** on 2026-12-03: Admin creates/edits/deletes/submits plans; Manager reviews them; Helpdesk supports users and sends approved real Windows install requests to the agent. The owner approved the [rendered role flow](PLAN-ROLE-01_FLOW.html). [Detailed spec](PLAN-ROLE-01_SPEC.md). Branch `fix/m1-admin-plan-ownership` starts from `integration/m1-agent-enrollment-install` at `e4bdbe7`; reviewer: member 3 for Plan state/ownership and member 2 for real-install handoff. PATCH-TEST-01 is a separate pending branch; its Patch and Plan test gate must survive later integration.

Allowed: `apps/api/src/modules/deployment-plans` controller/service and related tests, `apps/web/src/app/(dashboard)/deployment-plans` and scoped Devices page, README, this plan, the new spec/flow and minimal INSTALL-01 spec/acceptance notes. No schema, seed, shared type, agent runtime or shared shell edits. Existing Helpdesk-created records remain historical data.

- [x] API role metadata tests cover Admin create/edit/delete/submit, Manager review and Helpdesk dispatch; service tests cover creator ownership, approved status and rejection of simulation dispatch. Live HTTP role-matrix verification remains for a disposable test database.
- [x] Admin-only Plan form and Device proposal entry, Helpdesk-only approved Windows dispatch action, and approved simulation explanation are implemented. The approved rendered role-flow preview was checked at desktop and mobile widths; live role sessions remain for browser acceptance.
- [x] The Admin form defaults to `WINDOWS_INSTALL`, keeps an explicit simulation choice and requires exact scan update mapping for real plans. Existing Helpdesk drafts remain read-only; no creator IDs were rewritten.
- [x] On 2026-12-03, `npm run build`, `npm run lint`, `npx tsx --test test/*.spec.ts` in `apps/api` (62 passed, 1 enrollment integration skipped), and `git diff --check` passed on `fix/m1-admin-plan-ownership`. The browser preview was checked at desktop/mobile widths; a live database, all-role browser session and Windows install were not used for automated verification.

### INSTALL-01 — approved plan to locally confirmed Windows installation

The project team approved this scope on 2026-12-02. The project owner assigned **all implementation to member 1** and chose **Manager-approved Deployment Plans** as the only source of real install requests. Branch `feat/m1-user-approved-windows-install`, base `f453956d0badb6eb2b7e8af1945c2848825d3fa6`; reviewer: member 2 for Windows behavior and member 3 for plan workflow. The `feat/agent-enrollment` branch is pending and remains a final portable-bundle acceptance dependency; this branch starts from integrated main and must reconcile enrollment changes without dropping either side. Status: `IMPLEMENTED_PENDING_MERGE`; Windows VM, disposable PostgreSQL and live-browser acceptance remain open. Evidence is in [INSTALL-01_TEST_RECORD.md](INSTALL-01_TEST_RECORD.md).

The project owner reviewed and approved the [rendered flow](INSTALL-01_FLOW.html) and chose an interactive, Administrator-run portable agent on a disposable Windows VM for this milestone. The detailed [implementation spec](INSTALL-01_SPEC.md) follows that decision. Real installation stays off unless explicitly enabled in the agent configuration. No Windows service or elevation bypass is part of this task.

The project owner requested one combined test branch. `integration/m1-agent-enrollment-install` merges the committed ENROLL-01 head `8692867` into INSTALL-01 head `165d40a` and connects setup, Admin approval, device scan, approved-plan dispatch and local installation polling. Enrollment's uncommitted emergency recovery work remains in its original worktree and is not part of this combined acceptance path. The integrated portable setup asks for explicit real-install opt-in and requires an Administrator session only for that option; scan-only enrollment remains unprivileged. The one-pass [acceptance record](UNIFIED_AGENT_INSTALL_ACCEPTANCE.md) distinguishes completed checks from Windows/browser work still open.

Allowed: `apps/agent`, agent and deployment-plan/task API modules and tests, scoped Devices/Deployment Plans web modules after rendered UI review, minimal Prisma schema/migration and `packages/shared` types reserved exclusively by INSTALL-01 with member 1 review, root/scoped rule files, README and workflow documents. Do not edit unrelated shell, catalog, ticket or notification modules. If a shared UI or schema overlap appears on another active branch, resolve it through review before editing.

2026-12-03 INSTALL-01 timeout follow-up, requested by the project owner during Windows VM acceptance: member 1 extends the interactive transaction window for agent install claim and event reporting on `fix/m1-admin-plan-ownership` (base `6e5d8bd`, which contains the integrated INSTALL-01 flow). Additional allowed paths for this follow-up are `apps/api/src/modules/agent/agent-install.service.ts` and `apps/api/test/agent-install.spec.ts`; no schema, agent runtime or UI changes. The observed API error was Prisma `P2028` after 5,709 ms against a 5,000 ms transaction timeout. The new bounds are `maxWait: 10,000 ms` and `timeout: 30,000 ms` for both operations. On this branch, the focused tests, API suite (62 passed, 1 integration skipped), workspace lint, API build and diff check passed. Windows VM retry remains required; this does not mark INSTALL-01 `DONE`.

2026-12-04 INSTALL-01 consent follow-up, requested by the project owner after the timeout retry: member 1 repairs the Windows console launch on `fix/m1-admin-plan-ownership` (base `8b82af4`). Two new install requests were claimed by the VM agent and reported `CANCELLED` within three seconds; the existing child process ignored stdin while `Read-Host` required interactive input. Allowed paths are `apps/agent/src/install-client.ts`, a fixed consent launcher in `apps/agent/src`, `apps/agent/scripts/package-windows.mjs`, related agent tests and this acceptance documentation. The replacement opens a separate PowerShell console and waits for a bounded decision; no additional privilege escalation, schema or web changes are included. Agent tests, TypeScript lint and portable-bundle fixture packaging passed. A Windows VM A/D test is still required before marking the prompt criterion complete.

2026-12-04 INSTALL-01 lost-claim diagnostic follow-up, requested by the project owner after a VM retry: member 1 works on `fix/m1-admin-plan-ownership` from `d945676`. The agent logged a claim timeout while the API held the same request in `AWAITING_USER`; a later VM run showed the consent popup, but the complete A/D result is not yet recorded. Allowed paths: `apps/agent/src`, `apps/agent/scripts`, agent env example, `apps/api/src/modules/agent/agent-install.service.ts` and its tests, README and INSTALL-01 evidence documents. The change adds bounded stage logging without credentials, a local popup diagnostic, a 60-second install API client deadline, and re-delivery of an `AWAITING_USER` claim only after the old 130-second prompt window plus a margin. It does not retry after download or start an update without API acknowledgement. Verify agent/API tests, lint/build, bundle contents and `git diff --check`; record Windows A/D evidence separately.

2026-12-04 INSTALL-RETRY-01 acknowledgement follow-up, requested by the owner's same-Plan acceptance workflow: read-only inspection after the popup showed `FAILED / ACCEPTANCE_ACK_FAILED` with `fetch failed`; no `DOWNLOADING` acknowledgement reached the agent, so its installer did not run. Member 1 extends the existing Helpdesk retry route on `fix/m1-admin-plan-ownership`, base `d945676`, only for this exact pre-download code. Allowed paths: Deployment Plans controller/service and tests, README and acceptance/task documents. Keep `DECLINED`, `INSTALL_RESULT_UNKNOWN`, installed and active requests excluded. A live Windows rerun remains pending.

- [ ] Mark plans explicitly as simulated or Windows install; old plans stay simulated. For a real plan, Admin selects each device's actual scan update ID and catalog patch association before submission. Manager reviews exact device/update mappings; approval cannot silently switch to a different update. No title/KB-only match.
- [ ] Only Helpdesk starts an approved real plan. API creates device-bound, expiring install requests; agent polls with its own credential and can claim only its own request. Human roles cannot impersonate agent results. Wrong-role, wrong-device, stale scan, duplicate and reordered requests are rejected or idempotent as appropriate.
- [ ] Agent running in an interactive Windows user session opens a new local console with update title, publisher/source, target device and clear Accept/Decline choices. No prompt response, close, denial or timeout installs anything. No arbitrary server text is executed; update IDs are revalidated against Windows Update before action.
- [ ] After acceptance, download and install via fixed Windows Update Agent APIs with bounded time/output and normal Windows elevation. Report decline, timeout, unavailable update, elevation denial, download/install result and reboot-required separately. Never restart, roll back, bypass UAC, run arbitrary commands or update observed inventory from a simulated task.
- [ ] Persist a durable result with request ID, timestamps and idempotency. Show real versus simulated progress clearly. Verify API permission/ownership, agent transport/state and PowerShell adapter with Linux fixtures; run a real install only on a disposable Windows VM with explicit update choice and record post-install rescan evidence.

### ACCEPT-01 — user device scan and patch proposal flow

Owner: member 1 as integration owner. Branch: `feat/user-agent-patch-proposal-flow`. Status: `IN_PROGRESS` by direct project-owner instruction on 2026-11-25. This is the acceptance-first vertical slice that joins the prerequisites of M1-02, M2-02, M2-03, and the proposal/review portion of M3-01. It does not mark those broader tasks DONE and does not include simulated installation, task execution, ticketing, or reports.

Allowed paths: `apps/agent`, `apps/api/src/modules/agent`, `apps/api/src/modules/devices`, `apps/api/src/modules/deployment-plans`, their DTOs/tests, the minimal reserved Prisma/shared contract files, `apps/web/src/app/(dashboard)/devices`, `apps/web/src/app/(dashboard)/deployment-plans`, required scoped documentation, and this task record. Schema reservation: ACCEPT-01; reviewer: member 2 for Windows scan/data handling and member 3 for plan workflow.

- [ ] Admin creates or rotates one credential bound to one device; the plaintext credential is returned once only. A revoked or mismatched credential cannot heartbeat or submit a scan for another device.
- [ ] A Windows agent runs a fixed, read-only Windows Update search with timeout/output bounds and sends a versioned `SUCCESS`, `NO_UPDATES`, or `ERROR` payload. It never accepts a command from API/web or installs, downloads, restarts, uninstalls, hides, or approves updates.
- [ ] API validates, stores and exposes a scan result with scan ID and timestamp; duplicate delivery is harmless and an older result cannot overwrite a newer one. A Linux fixture may test adapter/transport behavior but cannot count as Windows evidence.
- [ ] Device detail distinguishes connection, scan freshness, no updates, available updates and scan error. A User can view only their own device; Helpdesk can use a scanned device as the target for a proposal.
- [ ] Helpdesk creates a proposal for the selected device and catalog patches, submits `DRAFT` or `CHANGES_REQUESTED` plans, and can edit only their own editable plans. Manager can approve, reject, or request changes only while the plan is pending; reject/request-changes requires a reason.
- [ ] The UI explicitly states that Windows findings are observations and a deployment plan is a proposal. Catalog patch selection is not an asserted KB/CVE mapping, and no action updates real endpoint inventory.
- [ ] Tests cover credential binding/revocation, malformed/stale/duplicate scans, creator/reviewer role and state transitions. Lint/build/UI contract checks pass; Windows machine/VM evidence is recorded separately if available.

Current evidence on `feat/user-agent-patch-proposal-flow` (base `24dc575`): API unit coverage for credential issuance/binding/revocation, stored/duplicate/stale/malformed scan handling, and proposal ownership/review transitions; agent parser tests; API and web builds plus agent/web lint. A shared test database, browser walkthrough, and Windows machine/VM have not been run, so the acceptance items above remain unchecked.

First parallel assignments after BASE-01: **M1-01, M2-01, M3-01**. Member 1 then supplies M1-02 while member 3 continues the plan workflow. Member 2 may prepare Windows VM access and fixtures while waiting for M1-02, without implementing a competing wire/schema contract. Branch counts are not equal effort: Windows integration and release/security work are substantial; M3-04/M3-05 are smaller follow-ups. Rebalance via an explicit task-owner update before crossing boundaries.

## 5. Member 1 — platform, access, administration, release

### ENROLL-01 — Windows agent enrollment and batch review

Member 1 owns this work. Member 2 reviews Windows collection, device matching and data handling. The `feat/agent-enrollment` worktree uses base `96187d31bc6b360ed0073919bf06180041138ff3`, as authorized by the project owner. The task is `IMPLEMENTED_PENDING_MERGE`; Windows self-service acceptance and team integration remain pending.

Allowed paths: `apps/agent`, the agent API module and its tests, agent OpenAPI security declarations in `apps/api/src/main.ts`, `apps/web/src/app/(dashboard)/devices`, the batch configuration entry in `.gitignore`, docs and README for this workflow, and this task record. ENROLL-01 reserves the additive enrollment tables/migration and the shared enrollment DTO shapes. Member 1 reviews the schema and shared contracts per section 9 before integration. Consumers are the NestJS API, endpoint agent and Devices admin panel.

- [x] Admin creates a time-limited enrollment batch and downloads a reusable agent configuration. Agent fixtures cover first-launch identity and submission of Windows-shaped metadata.
- [x] Agent fixtures keep the UUID across a restart and retry. The browser queue counts pending installations and successful submissions separately and displays the reported hostname, hardware and OS.
- [x] HTTP tests confirm that only Admin can approve or reject. Duplicate hostnames require explicit linking to an existing inventory record. An approved installation uses a revocable device-bound credential.
- [x] Verify API authorization, duplicate deliveries, competing decisions, and migrations on a disposable database. Verify Devices layout and states on desktop and mobile.
- [ ] Complete Windows launch → review → heartbeat and read-only scan acceptance using the manual test checklist.
- [ ] Package an interactive PowerShell setup with the portable Windows agent. A user can select the downloaded batch configuration, configure the bundle and launch scan-only mode without Bash, npm or elevated rights. INSTALL-01 real-install opt-in requires an Administrator session. Verify the packaged files on Linux and execute both modes on Windows before checking this item.
- [ ] On Windows, verify identity reuse stays on its original API after restart, explicit fresh enrollment for a different API archives the old identity, and new Admin approval follows reset. No secret appears in console output.
- [ ] On the Windows VM, double-click the setup launcher in a source checkout with a previous manual `apps/agent/.env`. Verify valid manual credential reuse without a batch code, the explicit transition to batch enrollment with a private backup, and Admin linking to the existing Device. A manually created Device without a local credential must be reported as having no local identity.

Application revision `7b947a0d6bf1ebd2aecb8f11af998ac8c824f131` passed the checks recorded in the [enrollment runbook](AGENT_ENROLLMENT.md#verification-evidence).

The project owner authorized HTTP on the test LAN. This follow-up uses an explicit opt-in with a private IPv4 API address and stays within the shared enrollment configuration, agent bundle, Devices form and runbook.

The IPv4 follow-up reserves one nullable enrollment field and its shared contract under ENROLL-01 with member 1 schema review. It uses the existing Device inventory IP field for approved devices.

The project owner authorized the interactive Windows setup follow-up on 2026-12-02. It changes only `apps/agent` packaging/setup and the related contract, runbook, README and task evidence; no schema, API, shared type or web change is reserved for this follow-up.

The project owner clarified that the Windows VM may have only a manually provisioned Device, with no enrollment identity. ENROLL-01 now includes a clickable source-checkout launcher and bounded discovery of the old manual `.env` or saved enrollment identity. It must not query the server for a Device based on hostname or invent a missing credential. Windows acceptance remains open.

Legacy discovery implementation revision `1ddd5cd` passed the Linux PowerShell fixtures, portable packaging, 13 agent tests, workspace lint, full build and diff check recorded in the [runbook](AGENT_ENROLLMENT.md#verification-evidence). The source-launcher and manual-to-batch checklist item stays unchecked pending a Windows VM run and Admin link review.

Implementation revision `5f17161` passed the Linux packaging and PowerShell fixture checks listed in the [enrollment runbook](AGENT_ENROLLMENT.md#verification-evidence). The configuration replacement fix at `309b723` passed the repeat PowerShell first-run, reuse and reset fixtures. The Windows path encoding fix at `045ed25` passed PowerShell parsing and a Node env-file path fixture. The two setup acceptance items above remain unchecked until the packaged script is run on Windows and the Admin review/heartbeat path is observed there.

### M1-01 — route and API permission alignment

Old tasks: ADM-02/07, SEC-04. Reviewer: member 3. Allowed: `apps/web/src/lib` authorization helpers, route access boundary, shared layout navigation integration, auth/role guards and access tests. This is a **dedicated shared-shell exception for access control**, not a visual redesign. Preserve existing session/live-data code.

- [ ] Define one reviewed route/role map; use it for sidebar visibility and direct-URL access. Signed-out users reach login; signed-in unauthorized users see a consistent forbidden state/redirect without mounting protected module content.
- [ ] Verify API permissions independently; test all five roles, direct URLs, direct API calls and ownership. Document intentional API-only reads (such as Analyst policy reads) rather than silently changing existing role rights.
- [ ] Verify role changes/deactivation invalidate access as designed; preserve HttpOnly sessions and session-expiry handling; never reintroduce token storage in browser JavaScript.
- [ ] Match page title/description to the allowed route after redirect; shared sidebar remains mounted; desktop/mobile, collapse and rapid-navigation checks pass.
- [ ] Record HTTP/browser evidence for allowed and denied cases and expiry behavior; retain backend authorization as the source of data access control.

### M1-02 — per-device credentials and scan contract

Old tasks: ADM-03/08, INV-06 prerequisite. Reviewer: member 2. Allowed: agent credential guard/enrollment endpoints and their tests, minimal Prisma migration/seed changes, `packages/shared`, agent configuration documentation. **Member 1 exclusively edits the agent authentication/controller boundary during this task; member 2 begins ingestion changes after merge.** No Windows command implementation here.

- [ ] Publish a versioned shared scan payload/result and examples: scan ID, bound device identity, agent/OS version, start/completion timestamps, success/no-updates/error, available update IDs/KBs/titles, optional severity, bounded diagnostics. Agree limits and freshness/idempotency semantics with M2/M3.
- [ ] Add Admin-controlled credential issuance/rotation/revocation, stored as a hash and shown once. A credential for device A cannot submit for B; a revoked credential fails. Never expose it through normal device/status reads or logs.
- [ ] Reject missing/invalid credentials; distinguish machine authentication from human JWT roles. Provide Windows setup instructions that actually load the configured environment; `tsx` alone does not load `.env` automatically.
- [ ] Minimize schema changes; use existing `lastScanResult` where appropriate. Reconcile Prisma/shared PlanStatus without activating unused TESTING/security-review stages or granting Analyst write access.
- [ ] Test issuance/revocation/device binding, payload contracts and migration on a test DB. Merge before dependent schema/agent API work starts; reserve the schema edit slot in the PR.

### M1-03 — policy editing and audit administration

Old tasks: ADM-04/05/06 residual. Reviewer: member 2. Allowed: `policies`, `audit-logs`, related pages/tests; audit infrastructure only when needed. Patch controllers are owned by M2-01; plan/ticket event producers are owned by M3.

- [ ] Extend the existing live Policy table with Admin-only editing, validation, saving/error states and refresh; operational roles retain read-only access.
- [ ] Provide bounded audit filtering/pagination and an accurate empty/error view; only Admin and Security Analyst read logs.
- [ ] Verify policy/account/catalog and later workflow events capture actor/action/entity/time without tokens or request bodies; list any best-effort audit limitation honestly.
- [ ] Coordinate missing producer events via the owning task, rather than editing another member's active module.
- [ ] API permission/validation tests and UI contract checks pass; no schema rewrite for dynamic permissions.

### M1-04 — integrated role and release acceptance

Old tasks: SEC-04, ADM-03/08 and ADM-01 follow-up. Reviewers: members 2 and 3. Allowed: cross-domain integration tests, release/report documentation, manual checklist and necessary reviewed migration/seed corrections. Feature defects go back to their owner.

- [ ] On one integrated SHA, test five-role login/logout/expiry, refresh replay, direct URL/API access and two-user data isolation. Cover new endpoints, not just decorator metadata.
- [ ] Apply all migrations to a fresh test DB, validate Prisma/shared types, seed twice and check duplicates; confirm existing test data survives additive migrations. Do not use production or reset a shared DB.
- [ ] Coordinate actual Windows scan → Linux API → stored results → authorized web view, plus all simulated plan and support flows listed in section 8.
- [ ] Run root lint/build and relevant test suites; require Windows evidence from M2 and browser evidence from each UI owner. Mark unavailable tests BLOCKED, never PASS.
- [ ] Update `docs/MANUAL_TEST_CHECKLIST.md`, README/demo instructions and report evidence with dates, commit, tester and known limits. Preserve historical results and label superseded failures.

## 6. Member 2 — inventory, Windows scan, risk accuracy

### M2-01 — inventory and catalog compliance

Old tasks: INV-03/04/05/07, patch audit residual. Reviewer: member 1. Allowed: `devices`, catalog applicability helpers, `patches` audit decorators/tests, devices page and related tests. No edits to the plan page or agent credential implementation.

- [ ] Preserve device CRUD/search and installed-software views; define missing/unknown/compliant outcomes per patch. Avoid marking every historical patch missing solely because software.currentVersion is newer.
- [ ] Cover equal/newer/older versions, absent target version, unparseable versions, multiple patches, duplicate IDs and uninstalled software. Unknown versions must not silently become compliant.
- [ ] Add bounded device pagination without breaking existing array consumers (dashboard/plan pickers). Agree an additive/opt-in contract and test existing no-query callers; M3 owns any plan-page adaptation.
- [ ] Add audit events for successful patch create/update/delete using the existing interceptor; denied/failed writes do not emit success events.
- [ ] Document catalog estimates separately from Windows-discovered updates; no inference that a catalog CVE code is a Windows Update identifier. API and responsive UI tests pass.

### M2-02 — real Windows discovery adapter

Old tasks: INV-06/04, revised scope. Reviewer: member 1. Allowed: `apps/agent`, fixed Windows scripts/adapters, fixtures/tests and Windows runbook. Follow `docs/AGENT_DESIGN_CONTRACT.md`; use M1-02 shared types unchanged.

- [ ] Run a fixed Windows Update search through the existing TypeScript agent; emit available-update identifiers/titles/KB references with explicit optional metadata. Installed-hotfix history alone does not satisfy this task.
- [ ] Execute no download/install/uninstall/restart/rollback and accept no server-supplied command. Document the queried update source; never change endpoint update policy to make a scan pass.
- [ ] Add timeout/output limits, cancellation, bounded retry/backoff and non-overlapping scans; keep heartbeat operating independently during a slow scan. Load environment settings explicitly; fail clearly on unsupported OS.
- [ ] Send versioned structured results to the API with the device credential; retry a scan delivery with the same scan ID. Linux fixtures cover parser/transport/errors without invoking Windows commands.
- [ ] Run on a Windows machine/VM and capture redacted output: available updates, an error scenario and successful ingestion when M2-03 is ready. A no-updates fixture is acceptable if the real host has updates; label fixture versus Windows evidence. Task cannot be DONE solely from Linux tests.

### M2-03 — persist scans and show device results

Old tasks: INV-04/05/06/07. Reviewer: member 1. Allowed: agent DTO/controller/service (after M1-02), `devices` read projections, devices page/tests, scoped scan storage changes in a reserved schema slot. Do not rewrite credentials or plan/report pages.

- [ ] Bind real DTOs to scan endpoint, enforce payload limits, persist scan data/time atomically and test that a supplied `result` is actually stored.
- [ ] Make duplicate delivery harmless and reject/ignore out-of-order results predictably. Preserve the distinction between last attempt, last successful scan, no updates and errors; timestamps/freshness cannot be forged into a healthy state unchecked.
- [ ] Expose available Windows updates, scan age/error and connection state in device detail; ownership limits apply to User reads. Heartbeat alone must not imply patch compliance; reconcile stale agent/device status consistently.
- [ ] Keep Windows scan results separate from simulated tasks and catalog estimates; do not fabricate `InstalledSoftware` versions or mark updates installed after simulation.
- [ ] API tests cover device impersonation, invalid/oversized payload, duplicate/out-of-order delivery and empty/error results; Windows-to-API-to-web evidence and UI contract checks pass.

### M2-04 — risk accuracy and inventory integration

Old tasks: SEC-02, INV-08. Reviewer: member 3. Allowed: `security-inventory`, related page/tests and cross-domain test files; targeted shared applicability helper changes coordinated with M2-01 consumers.

- [ ] Match catalog risk calculations to the per-patch applicability rules from M2-01; test severity/filter/unique affected-device counts and unknown versions.
- [ ] Label source/freshness of real Windows findings separately from seeded/catalog CVE-lite data; do not manufacture CVSS, CVEs or a universal compliance percentage.
- [ ] Test plan device/patch selection and invalid IDs against the agreed API; a simulated SUCCESS does not change real inventory or resolve a Windows finding.
- [ ] Analyst reads remain read-only; no full vulnerability registry or 24-table migration. Record evidence and remaining accuracy limits.

## 7. Member 3 — plans, simulated deployment, support, reports

### M3-01 — submit and review plans

Old tasks: OPS-01/03. Reviewer: member 1. Allowed: `deployment-plans` API/page/DTO/tests; shared types only by reservation. Keep the existing draft CRUD and device/patch pickers.

- [ ] Add explicit Helpdesk submit/resubmit: `DRAFT → PENDING_APPROVAL`; `CHANGES_REQUESTED → PENDING_APPROVAL` after edits. Manager may then APPROVE, REJECT or REQUEST_CHANGES; invalid source states fail.
- [ ] Enforce creator ownership for Helpdesk edit/delete/submit operations and test a second Helpdesk account. Manager review records actor/time/note; rejection and change requests require a nonblank reason.
- [ ] Build role-aware submit/review actions with validation, pending/error states and refresh. Delete appears only for DRAFT, matching the API. User cannot read plans; Analyst/Admin remain read-only.
- [ ] Use conditional/transactional state updates; duplicate or racing review/submit requests cannot corrupt the transition or approved task membership. Test these at service/API boundaries.
- [ ] Do not activate TESTING or security-review stages simply because they exist in Prisma. Record transition and ownership tests plus desktop/mobile acceptance.

### M3-02 — simulated task progress and results

Old tasks: OPS-04. Reviewer: member 2. Allowed: `deployment-tasks`, plan orchestration/page and tests; minimal attempt/result fields only in a reserved migration. No changes to the real Windows agent.

- [ ] Only Helpdesk starts an APPROVED plan; duplicate start cannot reset or duplicate work. Reject invalid/missing target associations.
- [ ] Implement deterministic, observable simulation progression to SUCCESS/FAILED (and simulated WAITING_RESTART if demonstrated), with per-task timestamps/error detail and aggregate COMPLETED/FAILED plan state.
- [ ] Bound retries and preserve attempt evidence; define restart/recovery behavior so a process restart does not silently lose active tasks. No unmanaged in-memory timer as the sole record of execution.
- [ ] Display simulation labels on actions/progress/results; neither agent nor backend invokes real installation, and simulated success never updates actual scanned inventory.
- [ ] Test happy/failure/retry/racing-start paths and terminal aggregation with controlled fixtures; expose monitor/retry UI by role with truthful API states.

### M3-03 — ticket lifecycle

Old tasks: OPS-02/05/08. Reviewer: member 1. Allowed: tickets API/DTO/service/page/tests. Existing comments/assignee models are the starting point.

- [ ] User creates and tracks their own tickets, reads/adds comments and confirms resolution only for their own resolved ticket. Enforce ownership for every new detail/comment/confirmation endpoint.
- [ ] Helpdesk assigns/processes tickets; document valid status transitions and retain existing Admin/Manager status permissions. Validate assignee is an eligible active Helpdesk account.
- [ ] Build create/detail/comment/assignment/status controls; no User action gains access to other users' tickets by changing an ID.
- [ ] Record actor/event audit and producer hooks needed by M3-04; handle missing IDs, invalid transitions and failed saves clearly.
- [ ] API lifecycle/isolation tests and role-aware browser checks pass.

### M3-04 — notifications and read state

Old tasks: OPS-06/08. Reviewer: member 1. Allowed: notifications API/tests, ticket/plan notification hooks after preceding M3 merges, a notifications page or local module panel. Navigation addition requires coordination with M1-01 and the UI contract.

- [ ] Deliver bounded, recipient-scoped notifications for ticket changes and relevant simulated plan events; identify simulation content explicitly.
- [ ] Add own-notification read/read-all actions with ownership checks and duplicate-event protection; clients cannot supply arbitrary sender or recipient authority.
- [ ] Show unread/read/empty/error states in an accessible UI; another account's notification ID never grants access.
- [ ] Test delivery/read/isolation and failure behavior; no email/SMS integration is required.

### M3-05 — reporting completion

Old tasks: OPS-07, SEC-03. Reviewer: member 2. Allowed: reports API, dashboard/reports pages and tests. Preserve the pending baseline's live-data integration, static frames and shared search/actions.

- [ ] Extend existing metrics with scan freshness/error/available-update information and simulated task outcomes using agreed upstream read contracts.
- [ ] Define each count/denominator and role scope; User sees own device data, operational roles see authorized aggregates. Unknown/unscanned is not compliant, and online is not proof of compliance.
- [ ] Keep real scan observations and simulation outcomes visibly separate. Counts match test fixtures; no embedded demo totals or invented remediation percentage.
- [ ] Validate independent loading/empty/error states, rapid navigation and shared UI patterns; report API/filter/role tests pass.

## 8. Final demonstration checklist

- [ ] Admin configures accounts, catalogs, devices and policies; permitted viewers inspect audit entries. All five roles get appropriate routes and direct API restrictions.
- [ ] Registered Windows agent authenticates to Linux API, sends heartbeat and a real available-update scan; persisted findings appear on the correct device. Revoked/wrong-device credentials fail.
- [ ] Failed/stale scans remain distinguishable from successful scans with no available updates. Existing scan and simulation paths never install or download. INSTALL-01 installation requires Manager-approved mapping and local consent; no path restarts the host.
- [ ] Helpdesk creates/submits a plan; Manager requests changes and then approves a revised submission; Helpdesk starts simulation and observes success plus failure/retry paths.
- [ ] Simulation labels are visible; actual Windows update findings/inventory remain unchanged by simulation.
- [ ] User creates/comments on a ticket; Helpdesk processes it; User confirms resolution and reads only their own notifications.
- [ ] Dashboard/report counts match the integrated test DB. Security Analyst views risk and audit data without write access.
- [ ] Fresh migrations/seed, automated tests, Windows evidence and browser checks are recorded against the same release SHA. Screenshots/logs contain no secrets.

PATCH-TEST-01 covers Security Analyst assessment/manual test evidence and the Patch/Plan approval gates. INSTALL-01 covers locally confirmed Windows Update installation. Automated staging installation, Admin post-deployment signoff, bulk rollback approval, real end-user scheduling/restart control, full CVE/CVSS registry and Linux endpoint scanning remain **deferred scope**. Older simulation acceptance items are not evidence of real installation.

## 9. Ownership, branch and AI-agent rules

| Area | Editor | Coordination |
|---|---|---|
| Auth/users/roles/policies/audit, route guard | Member 1 | Shell changes only M1-01 or an explicitly assigned integration task |
| Software/patches/devices/security inventory, Windows agent | Member 2 | Patch audit decorators explicitly allowed in M2-01; M1 reviews |
| Agent auth and shared scan contract | Member 1 during M1-02 | Member 2 takes ingestion ownership only after M1-02 merges |
| Plans/tasks/tickets/notifications/reports/dashboard | Member 3 | Device/API contract changes agreed with M2; navigation with M1 |
| Prisma/schema/migrations/seed/shared types | One reserved task at a time; M1 final review | Order starts M1-02; later owners reserve and record the slot before editing |
| Global CSS/shared components/layout/rules | Protected | No incidental module-wide restyling; use the assigned task's explicit exception |

An AI agent must read root `AGENTS.md`, applicable scoped instructions, this plan, the exact assigned task and relevant design contracts before editing. Its opening work brief states task ID, member, branch, base SHA, dependencies, allowed files and intended checks. An unspecified task requires clarification before feature implementation; a pending prerequisite permits analysis but not pretending the dependency is complete.

One task = one branch/PR based on updated main after dependencies merge. Additional sessions use distinct worktrees and bounded tasks; do not create every future branch from today's old main. Do not push, merge, delete branches, update the external Sheet or expand scope merely because a task is marked OPEN. The user/team controls those actions.

Use `docs/TASK_EXECUTION_CONTRACT.md` and `.github/pull_request_template.md` for evidence. Tick only executed acceptance criteria; include commit/command/result or Windows/browser evidence. Keep task implementation progress distinct from merged DONE status. The old manual checklist's historical checks must not be copied as new passes.

## 10. Verification commands and handoff

Run from the repository root unless stated otherwise. Only run DB commands against a confirmed test database; do not print connection strings.

```bash
npm run lint
npm run build
# API/domain tests, from apps/api:
npx tsx --test test/*.spec.ts
# Frontend changes also require the UI contract's visual checks:
npm run lint --workspace=@patch-management/web
npm run build:web
# Agent changes:
npm run lint --workspace=@patch-management/agent
# Agent adapter tests must be added by M2-02 with a documented test command.
# Schema changes, from apps/api on a confirmed test DB:
npx prisma validate
npx prisma migrate status
# Apply reviewed migrations / seed only as part of the assigned DB test:
# npm run db:migrate:deploy   (repository root)
# npm run db:seed             (repository root)
git diff --check
```

For a clean checkout, generate/build prerequisites before TypeScript checks when generated types are absent. After switching branches, stale `.next` route types can produce false missing-route failures: regenerate branch-appropriate output and report that distinction. Inspect/revert only unintended generated `apps/web/next-env.d.ts` changes before commit. Build success is not a substitute for live database, Windows, browser or authorization acceptance.

AI session starter (replace bracketed values):

> Implement task [M1-01/M2-01/etc.] as member [number] from docs/TEAM_TASK_PLAN.md on its specified branch, after verifying the integrated baseline and dependencies. Read root and scoped AGENTS.md, docs/TASK_EXECUTION_CONTRACT.md, and applicable UI/agent contracts first. State the task work brief before editing. Stay within assigned files and leave unrelated work intact. Run the task acceptance checks, record evidence and unticked limitations, and hand off a reviewable diff. Do not merge, push, or claim Windows/Supabase/browser tests passed unless performed and authorized as required.
