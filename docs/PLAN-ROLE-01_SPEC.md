# PLAN-ROLE-01 — Admin owns plans; Helpdesk dispatches real installation

Status: approved for implementation on 2026-12-03. Owner: member 1. Branch: `fix/m1-admin-plan-ownership`, base `e4bdbe7` (`integration/m1-agent-enrollment-install`). Reviewer: member 3 for Plan workflow and member 2 for the agent-install handoff. The project owner approved the [rendered role flow](PLAN-ROLE-01_FLOW.html).

## Role and state policy

| Action | Admin | Manager | IT Helpdesk | Security Analyst | User |
| --- | --- | --- | --- | --- | --- |
| Read plans | Yes | Yes | Yes | Yes | No |
| Create, edit, delete, submit draft/change-requested plan | Yes, creator-owned | No | No | No | No |
| Approve, reject, request changes on pending plan | No | Yes | No | No | No |
| Send install requests from approved `WINDOWS_INSTALL` plan | No | No | Yes | No | No |
| Start a `SIMULATION` plan | No | No | No | No | No |

Admin creates a plan and selects a Device, catalog Patch and (for real installation) an exact Windows Update from a recent agent scan. Admin submits it for Manager approval. Manager reviews the plan. Helpdesk then dispatches only an approved `WINDOWS_INSTALL` plan. The agent polls, asks the local user, and performs the fixed Windows Update action only after local acceptance and configured opt-in. The web never installs a patch itself.

The plan creator ID is immutable history. Existing Helpdesk-created plans stay attributed to Helpdesk; approved real plans can still be dispatched, while legacy Helpdesk drafts remain read-only and cannot be submitted under the new role policy. There is no migration or bulk rewrite of creator IDs.

## API and UI changes

- Change `POST /deployment-plans`, `PATCH /deployment-plans/:id`, `DELETE /deployment-plans/:id` and `POST /deployment-plans/:id/submit` to `ADMIN` only. Keep creator ownership and existing state checks in the service.
- Keep `PATCH /deployment-plans/:id/review` Manager only. Keep `POST /deployment-plans/:id/deploy` Helpdesk only, and reject a non-`WINDOWS_INSTALL` plan server-side. Preserve approved-status, exact update mapping, fresh-scan, idempotency and agent credential checks.
- In the Plan page, make Admin the plan editor/submitter and Helpdesk the real-install dispatcher. Admin's new form starts with `WINDOWS_INSTALL` selected so the approved real path is discoverable; the explicit `SIMULATION` option stays available for historical/test data, with no Helpdesk deployment action. Show a plain explanation when Helpdesk views an approved simulation plan.
- In Device details, show **Create proposal for this device** to Admin only. Keep the Helpdesk's device lookup, agent status and support workflows intact.
- Update the current README and task plan. Historical INSTALL-01 and M3-01 text describing Helpdesk plan creation is superseded by this assigned role correction; do not relabel historical evidence as newly verified.

## Interaction and verification

Create/submit/review/dispatch stay pessimistic: the current state remains until the API confirms. This avoids a false signal that a privileged install request was accepted. The local agent confirmation remains mandatory. Buttons remain reachable by keyboard; the existing inline error region reports failures and the user can retry. No new motion is added.

Test all five roles against direct API calls, creator ownership and state transitions. Verify that an approved simulation cannot create install requests, and an approved real plan can dispatch only once. Run API tests, workspace lint/build, and desktop/mobile route review. Database and Windows VM acceptance require the intended test environment and are recorded separately; no shared database or real workstation is modified by this task's automated checks.
