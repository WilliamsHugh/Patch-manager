# INSTALL-01 verification record

Branch: `feat/m1-user-approved-windows-install` from `f453956d0badb6eb2b7e8af1945c2848825d3fa6`. Code revision verified through `eb41fffd6902a24b8b9c198454563ef7520c9a77`. Owner: member 1. Reviewers: member 2 (Windows agent) and member 3 (plan workflow). Status: `IMPLEMENTED_PENDING_MERGE`; **Windows and database acceptance are still open**.

## Verified locally on Linux

- `npm run build` (shared, Prisma generation, API and web): passed.
- `npm run lint --workspace=@patch-management/api`, `npm run lint --workspace=@patch-management/agent`, `npm run lint --workspace=@patch-management/web`: passed.
- `npm run test --workspace=@patch-management/agent`: passed. Fixtures cover decline, accepted update, lost terminal delivery with spool replay, cross-device payload rejection and lost acceptance acknowledgement; no Windows Update install ran.
- `npx tsx --test test/agent-install.spec.ts test/windows-install-plan.spec.ts test/deployment-plan-workflow.spec.ts test/deployment-simulation.spec.ts test/agent-token-guard.spec.ts` from `apps/api`: passed. Tests cover approved plan mapping, stale/missing/duplicate scan mapping, request dispatch, claim, wrong-device report, ordering/idempotency, expiry, role separation from existing RBAC coverage and simulation isolation.
- `npm run test:rbac --workspace=@patch-management/api`: passed, including Helpdesk-only dispatch and Manager-only review metadata.
- Prisma schema generation/validation passed. `prisma migrate diff` from base schema to current schema matches the additive migration in `apps/api/prisma/migrations/20261202000000_user_approved_windows_install/`.
- The approved flow preview rendered in Chromium at desktop width and was inspected. The shared dashboard shell was not edited. New plan UI uses existing panel, action, search and status patterns, English labels, immediate static structure and responsive mapping rows.

## Pending acceptance

- Apply migration and seed on a **disposable PostgreSQL database**, then perform the complete API flow with five test accounts. No migration was run against the configured shared Supabase database during this task. A local disposable database was unavailable because PostgreSQL tools are absent and the Docker Desktop daemon is not running.
- Open `/deployment-plans` in the real browser at desktop and mobile widths; test Helpdesk create/edit/submit, Manager review, Helpdesk dispatch and status updates. Inspect role visibility and route switching. The local preview does not substitute for this route check.
- On the selected disposable Windows VM, run the portable agent interactively as Administrator. Test decline and prompt close/timeout first, then accept one explicitly selected update. Verify Windows Update downloader/installer result, `RebootRequired`, and the subsequent read-only scan. Linux fixtures do not prove Windows execution.
- Reconcile the pending `feat/agent-enrollment` portable bundle before final release; that branch was not merged here. Preserve both implementations and rerun the Windows test from the combined revision.

Do not mark INSTALL-01 `DONE` until the integrated revision and the Windows/database/browser evidence are recorded. The exact commit SHA should be added to the PR handoff after commits are created.
