# Unified Windows agent and install acceptance

Initial branch: `integration/m1-agent-enrollment-install`. Merge revision: `e7e867f` (parents `165d40a` INSTALL-01 and `8692867` ENROLL-01). Owner: member 1. Reviewers: member 2 for Windows agent and member 3 for plan workflow. Final integration branch: `integration/m1-install-acceptance`, based on main `f453956`, combining the Security Analyst Patch gate and Admin-owned Plan API with the existing Windows install UI.

## What the combined flow does

1. Admin creates a batch under **Devices → Pending requests** and downloads `agent-enrollment.env`.
2. Package the Windows portable agent with that file. On a disposable Windows VM, run `setup-agent.cmd` as Administrator and explicitly enable real installation. Scan-only enrollment can still run without elevation.
3. Setup saves the local installation identity, submits an enrollment request, and starts the agent. Admin approves or links the request to the intended Device. The same running agent then sends heartbeat and a read-only Windows Update scan.
4. Admin creates and submits a `WINDOWS_INSTALL` Deployment Plan, mapping the selected Device and catalog Patch to one exact update ID from its recent successful scan. Manager reviews and approves the mapping. Helpdesk dispatches the approved plan.
5. The agent polls using its device credential, opens a separate local console, and asks the Windows user to accept or decline. Only acceptance starts the fixed Windows Update download/install adapter. The agent reports the result and performs another read-only scan. It never restarts Windows. This flow installs Windows Update content, not arbitrary third-party software.

## Batch expiry and reuse

The 24-hour batch code is needed when a new installation first submits a request. It is not the agent's long-lived device credential. An already pending request can continue status polling after batch expiry. Once approved, the agent can restart and heartbeat/scan/poll using its saved identity even when the batch has expired, provided the device credential remains active. Running setup again and choosing **Reuse** preserves that identity. **New enrollment** first submits its request to the API while retaining the old local files. An expired batch or failed request leaves `.env` and `enrollment.json` untouched; after acceptance, setup saves the new identity and archives the old one. Revoking the device credential invalidates the old identity for agent APIs.

## Checks completed on the integrated revision

- `npm run build` and `npm run lint`: passed across shared, API, web and agent.
- `npm run test --workspace=@patch-management/agent`: 19 passed; includes enrollment/reuse, consent outcomes and durable install-result replay.
- `npx tsx --test test/*.spec.ts` from `apps/api`: 59 passed; the database-backed enrollment HTTP suite was skipped because its isolated test URL variables were not set.
- `npm run package:windows --workspace=@patch-management/agent -- <fixture-node-dir> <fixture-enrollment-env>`: passed. The bundle contains `node.exe`, both launchers, compiled agent, shared package, `.env`, `app/install-consent.ps1` and `app/windows-update-install.ps1`.
- Configured Supabase test database: `npm run db:migrate:deploy` applied only `20261202000000_user_approved_windows_install`; `prisma migrate status` now reports all 11 migrations applied. No reseed or reset ran.
- Production API smoke on port 4100: `/api/health` and `/api/docs-json` returned 200; Swagger contains enrollment and install claim/result routes. The process was stopped after the check.
- UI contract review: the shared shell was not edited; merged Devices and Deployment Plans retain their existing module panels and English copy. Web build and lint passed. The current combined route was not walked through in a live browser at desktop/mobile sizes; do that before merging.

2026-12-04 consent-launch follow-up on `fix/m1-admin-plan-ownership`: after the API timeout fix, two fresh Windows VM requests were claimed and then reported `CANCELLED` within three seconds. The agent's PowerShell child used ignored stdin, so the interactive `Read-Host` prompt could not wait for input. A fixed launcher now opens a separate visible PowerShell console and waits up to two minutes; the parent agent does not pass its credential to the child. Linux agent tests passed 20/20, workspace lint passed, and a fixture portable bundle contained the new `app/launch-install-consent.ps1` alongside the consent and installer scripts. A Windows VM run that visibly prompts and records A/D remains unverified.

2026-12-04 lost-claim diagnosis: the Windows log showed `install poll error: The operation was aborted due to timeout` after a Helpdesk retry. A read-only database check found the same request in `AWAITING_USER`, claimed at 17:39 UTC, with no event reported; heartbeat and scan after the earlier attempt showed Windows-to-API connectivity. The install client's previous 15-second deadline was shorter than the API's possible 10-second queue wait plus 30-second claim transaction, so the API could commit a claim after the agent abandoned its response. The follow-up adds operation/stage timing, a 60-second client deadline and safe re-delivery of a stale pre-download claim after three minutes. The owner subsequently observed a visible popup on the VM; the full consent-to-install result remains unverified. The standalone `test-install-consent.ps1` exercises only window launch and never contacts the API or Windows Update.

A later read-only check found that request `0214ab83-3b18-4417-a420-ae06a403625c` had advanced to `FAILED / ACCEPTANCE_ACK_FAILED` with summary `fetch failed` at 18:18 UTC. This state is written only after local acceptance when the `DOWNLOADING` event is not acknowledged; Windows Update installation was not called. The API was being edited during the VM test, so a development-server restart is a possible cause of the transient fetch failure, not a confirmed diagnosis. The retry route now permits this exact pre-download result after fresh-scan validation; a stable-process Windows rerun is still required.

Linux verification of `def0ee4` and `00a119b`: `npm run build:api` passed; the full API suite had 68 passes and one disposable-database test skipped; agent tests passed 20/20; agent and API TypeScript lint passed; `git diff --check` passed. `npm run package:windows` with a fake local Node fixture produced a bundle containing `test-install-consent.ps1`, `app/install-consent.ps1` and `app/launch-install-consent.ps1`; its compiled install client uses the 60-second deadline. The fixture proves packaging, not Windows PowerShell 5.1 execution or a successful installation. The owner observed a popup on the VM, while the full A/D-to-install result is still pending.

At 18:26 UTC, a read-only database check still showed the test Plan as `FAILED`, with the last device scan `SUCCESS`; no live retry was sent as part of this verification. An unauthenticated request to the retry route returned HTTP 401. The Helpdesk must invoke the retry explicitly after the updated API is running, and the Windows agent must run from the updated revision for the next attempt.

The re-enrollment preservation follow-up passed `npm run test --workspace=@patch-management/agent` (20 tests), `npm run lint`, `npm run build`, `git diff --check`, and PowerShell parser validation. A disposable PowerShell container fixture confirmed that an API rejection leaves both `.env` and `enrollment.json` byte-for-byte unchanged. A successful mocked acceptance produced a new identity, archived the old one, and wrote a restart configuration without the batch code. The fixture does not replace a Windows PowerShell 5.1 run against the live API; verify both expired-batch rejection and approved identity reuse on the VM before marking acceptance complete.

## One-pass Windows VM test

Use one disposable Windows VM with a signed-in Administrator account, one intentionally selected Windows Update, the integrated API/web build, and the same API address reachable from the VM. Never copy enrollment or device credentials into screenshots or shared logs.

1. As Admin, create a batch and download `agent-enrollment.env`. Package or copy the integrated portable bundle. Right-click `setup-agent.cmd` → **Run as administrator**. Choose the downloaded configuration and **Yes** for real installation. Wait for the pending request.
2. Approve or link the request as Admin. Confirm one Device UUID, heartbeat, a recent successful scan and the exact available update ID in Devices. Leave the agent running.
3. As Admin, create a real Deployment Plan mapping that Device and a catalog Patch to the scanned update ID, then submit it. As Manager, inspect the Device/update ID and approve. As Helpdesk, send the install request.
4. In the new Windows console, press **D**. Confirm the request ends `DECLINED`, no download/install starts, and the plan shows failure. The selected update should remain available.
5. Create and approve a **new** plan for that same still-available update. Dispatch it. In the agent console press **A**. Confirm `DOWNLOADING`, `INSTALLING`, then `INSTALLED`, `RESTART_REQUIRED`, or a specific Windows Update error. Check the post-install scan separately; do not equate a successful installer call with a completed restart.
6. Restart the agent using setup **Reuse** after batch expiry and confirm heartbeat/scan without a new enrollment request. For a separate recovery test, revoke its credential and verify heartbeat fails until a fresh batch and Admin approval are used.

The real VM run, current browser route walk-through and database-backed HTTP test must be recorded before marking either task `DONE`. The uncommitted emergency recovery changes in the separate `feat/agent-enrollment` worktree are outside this combined branch.

## Final integration evidence, 2026-12-04

The owner supplied a Windows agent/UI observation for the `TEST 8 success` Plan: the agent reported `INSTALLED`, and the Plan page showed `COMPLETED`. A read-only database check of Plan `508a821e-af84-49ed-9a03-aeb3bd40b9af` confirmed `mode=WINDOWS_INSTALL`, `status=COMPLETED`, one `SUCCESS` task, and an `INSTALLED` AgentInstallRequest completed at `2026-12-03T18:37:27.285Z` with no error code or restart requirement. This verifies the selected Windows Update install result and server status propagation. A subsequent post-install scan was not independently verified.

On `integration/m1-install-acceptance`, `npm run lint` passed, the API and shared builds passed, and `npm run build --workspace=@patch-management/web -- --webpack` passed. The default Next.js Turbopack build could not follow this worktree's local `node_modules` symlink outside its filesystem root; that is an isolated worktree setup issue. `npx tsx --test test/*.spec.ts` from `apps/api` passed 73 tests with one disposable-database test skipped; `npm run test --workspace=@patch-management/agent` passed 20 tests. The integration retains the approved `agent-install` visual layout and applies the Admin/Manager/Helpdesk action permissions from `plan-role-admin`. It also rejects dispatch/retry if any linked Patch no longer has a passing Security Analyst test and Manager approval.

Read-only `npx prisma migrate status` reports that `20261203010000_add_patch_manual_test_gate` is still unapplied on the configured Supabase database. Apply this migration as a separate database release step before running the integrated API against that database. No schema mutation was performed during integration verification.
