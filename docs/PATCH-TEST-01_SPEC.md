# PATCH-TEST-01 — assessed severity and manual patch test gate

Status: **implemented, pending merge and live acceptance** on 2026-12-03. Owner: member 1. Branch: `feat/m1-patch-test-gate`, base `f453956`. Reviewer: member 2 for patch/schema behavior and member 3 for Deployment Plan behavior. The project owner approved the [rendered flow](PATCH-TEST-01_FLOW.html).

## Decision and limits

Security Analyst records a written security assessment and confirms the patch severity. The same role records a manual test performed on a disposable VM or staging system: environment, `PASSED` or `FAILED`, observations, actor and server timestamp. The application records this evidence; it does not execute a staging install or claim that the test result was independently verified. A failed result may be replaced by a later retest before Manager decision.

Manager may reject a reviewed patch without a passing test, but may approve it only after a `DEPLOY` recommendation, nonblank security assessment and a passing test with environment and observations. Helpdesk may draft a plan while patch review is in progress; submitting, approving and deploying a plan requires every referenced patch to remain approved and tested. This is checked again at each transition so an Admin edit invalidates a stale plan. Admin patch edits reset review/test/Manager decision, but preserve any existing Deployment Plan records.

## API and data

- Extend `Patch` additively with `PatchTestResult` (`NOT_TESTED`, `PASSED`, `FAILED`), `testEnvironment`, `testNote`, `testedAt`, `testedById` and a relation to `User`. Existing records default to `NOT_TESTED`; migration does not fabricate passing evidence or erase previous review data.
- `POST /api/patches/:id/security-review` remains Security Analyst only. Require assessed `severity`, `securityNote` (10–4000 characters after trimming) and `securityDecision` (`DEPLOY`/`SKIP`). Save severity and assessment together. `SKIP` remains unavailable for Manager approval.
- `POST /api/patches/:id/test-result` is Security Analyst only. Require `result` (`PASSED`/`FAILED`), `environment` (4–300 characters) and `testNote` (10–4000 characters), all trimmed. Permit an initial test or retest while patch is `UNDER_REVIEW` after a `DEPLOY` assessment. Record server time and Analyst ID. Existing patch review fields are not overwritten by a test.
- `POST /api/patches/:id/manager-decision` remains Manager only. `APPROVED` requires valid assessment and passed test at the moment of the conditional write; `REJECTED` remains available for `UNDER_REVIEW` patches. An unreviewed, failed or changed patch cannot be approved.
- Deployment Plan `submit`, Manager `review(APPROVED)` and Helpdesk `deploy` reject plans with zero tasks or any referenced patch lacking `APPROVED` status and a passing test with written assessment. Reject/change request actions remain available without this gate. The API checks again when it writes the transition to avoid accepting a stale preflight result.
- Keep authorization in NestJS roles guards, with the Analyst write scope limited to review/test endpoints. Record successful test submissions through the existing audit interceptor. Do not expose a new role or arbitrary agent command.

## UI and interaction

Extend the existing Patch detail drawer only. Show the current severity, assessment, test state/environment/observations and Manager decision. Analyst gets an assessment form while pending and a manual test/retest form after recommending deployment. Manager sees why Approve is disabled until a passing test is stored, while Reject remains available. All copy is English. Existing drawer styling, dashboard shell and API error handling remain in use.

Review/test/decision saves are **pessimistic**: keep the current state visible and disable the submitted action until the API responds. A false success could incorrectly signal permission to deploy, while the expected local API latency is short. No decorative motion is added. Keyboard users reach each labeled form control and button in DOM order; errors are announced in the drawer, and focus moves to the error on failure or the updated review heading on success.

## Verification and acceptance

- API tests cover role denial, malformed/blank inputs, assessed severity, initial test, failed test/retest, duplicate/stale review/decision, and the Patch and Plan approval gates. Existing approved patches without new test evidence must be blocked; no migration backfill claims they passed.
- Prisma validation/client generation and API lint/build pass. Apply migration and seed only to a confirmed disposable/test database; production/shared database mutation is outside incidental verification.
- Web lint/build and desktop/mobile review of the drawer pass. Check no duplicate shell, English copy, disabled Manager Approve, responsive form controls, loading/error states and keyboard focus.
- Browser/manual acceptance: Analyst reviews and tests a patch, Manager approves it, Helpdesk submits/gets approval/deploys a plan; repeat with missing/failed test, then Admin edit and confirm plan deploy is blocked until re-review.
