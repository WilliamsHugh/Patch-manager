# Patch Management System

A monorepo for an enterprise patch management system. The frontend follows the existing Azure Update Manager-inspired interface, while the backend is organized by domain so the team can work in parallel.

## Architecture

```text
patch-management-system/
├── apps/
│   ├── web/                 # Next.js App Router + TypeScript
│   └── api/                 # NestJS + Prisma REST API
├── packages/
│   └── shared/              # Shared enums and interfaces
├── package.json             # npm workspaces and monorepo scripts
└── README.md
```

The backend uses PostgreSQL through Prisma. The Next.js server proxies `/api/*` requests to NestJS using the server-only `API_URL`. Browser JavaScript never receives access or refresh tokens; they are held in HttpOnly, SameSite cookies on the web origin. Data-backed screens read from the API and Supabase rather than embedded demo arrays.

## UI design contract

All contributors and coding agents changing the frontend must follow the [UI Design Contract](docs/UI_DESIGN_CONTRACT.md). The root [AGENTS.md](AGENTS.md) makes this requirement explicit for agent-assisted work.

## Requirements

- Node.js 20 or later
- npm 10 or later
- PostgreSQL 15 or later

## Installation

Run from the repository root:

```bash
npm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

Set `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET` in `apps/api/.env`. Never commit real environment files. For local PostgreSQL, both database URLs may be identical. With Supabase, use the transaction pooler on port `6543` for `DATABASE_URL` and a direct/session connection on port `5432` for Prisma Migrate through `DIRECT_URL`.

Set `API_URL=http://localhost:4000/api` in `apps/web/.env.local` (or `apps/web/.env`). Existing `NEXT_PUBLIC_API_URL` configurations remain a temporary server-side fallback, but new setups should use `API_URL`. The web app no longer uses `localStorage` for authentication. Previously stored browser tokens are ignored; clear site data once when validating the migration.

Refresh tokens are now stored as full-token SHA-256 hashes instead of bcrypt hashes; existing sessions must sign in again after this change. This fixes replay of the previous token after rotation.

## Database setup

Create a PostgreSQL database named `patch_management`, then run:

```bash
npm run db:generate
npm run db:migrate -- --name init
npm run db:seed
```

For Supabase or an environment that already has repository migrations, run `npm run db:migrate:deploy` instead of `db:migrate -- --name init`, then run `npm run db:seed`. Do not seed before migrations have created the tables. The API Prisma Client and seed script automatically add `sslmode=require`, `connect_timeout=30`, and a five-connection limit for the Supabase transaction pooler when those parameters are absent. Prisma Migrate reads `DIRECT_URL` directly; if the direct connection is slow, add `sslmode=require&connect_timeout=30` to `DIRECT_URL`. Never commit a URL containing a password.

The seed creates five accounts. All use the password `password123`:

| Email | Role |
|---|---|
| `admin@example.com` | `ADMIN` |
| `manager@example.com` | `MANAGER` |
| `helpdesk@example.com` | `IT_HELPDESK` |
| `security@example.com` | `SECURITY_ANALYST` |
| `user@example.com` | `USER` |

The seed also creates sample software, patches, devices, a pending deployment plan, a ticket, and a policy. Use these credentials only in development environments.

## Roles and permissions

The system uses a simple role enum rather than a dynamic RBAC schema, which is appropriate for the current project scope:

| Role | Primary responsibilities |
|---|---|
| `ADMIN` | Manage accounts, catalog and policies; create, edit and submit deployment plans |
| `MANAGER` | View reports and monitor or review deployment plans |
| `IT_HELPDESK` | Support users, monitor devices and dispatch approved Windows install plans through the agent |
| `SECURITY_ANALYST` | Assess Patch severity, write security reviews, and record manual VM/staging test results; read risk and audit data |
| `USER` | Monitor assigned devices, notifications, and tickets |

`SECURITY_ANALYST` can write only a Patch security assessment and its manual test record. The role remains read-only for administrative and deployment data; it cannot create, edit, or delete catalog items, modify policies, review plans, or deploy plans. Admin enters the initial Patch severity; the Analyst confirms or changes it during security review. Advanced CVE/CVSS scoring is reserved for a later phase and does not require migration to a dynamic RBAC schema.

### Patch review and test gate

1. Admin adds a Patch. It starts at `PENDING_REVIEW` and `NOT_TESTED`.
2. Security Analyst opens the Patch and records the assessed severity, written security assessment, and `DEPLOY` or `SKIP` recommendation. A `DEPLOY` recommendation moves it to `UNDER_REVIEW`.
3. After testing the Patch manually on a VM/staging machine, Security Analyst records `PASSED` or `FAILED`, the environment and observations. A failed test can be repeated before Manager decision. This form records evidence; it does not install the Patch or verify the test automatically.
4. Manager may approve a Patch only after a `DEPLOY` assessment and a **passed** recorded test. Manager may reject an assessed Patch without a passing test. Admin cannot submit a Deployment Plan containing an unapproved or untested Patch, Manager cannot approve that plan, and Helpdesk cannot dispatch it. The API rechecks the patches at each transition.

Admin edits reset Patch review and test evidence. Existing Patch records are not marked as tested by the additive migration; any older approval without a passed test is blocked from new plan submissions and deployments. Repeat seeding preserves existing Patch assessments instead of overwriting them. See [PATCH-TEST-01 spec](docs/PATCH-TEST-01_SPEC.md).

## Local development

```bash
# Run both applications
npm run dev

# Or run each application separately
npm run dev:web
npm run dev:api
```

- Frontend: `http://localhost:3000`
- Login: `http://localhost:3000/login`
- Backend API: `http://localhost:4000/api`
- Browser API proxy: `http://localhost:3000/api` (forwards to NestJS)
- Health check: `GET http://localhost:4000/api/health`

### Swagger API reference

With the API running, open [http://localhost:4000/api/docs](http://localhost:4000/api/docs). The OpenAPI document is available at `GET /api/docs-json`.

To test a protected human endpoint, call `POST /api/auth/login`, copy its `accessToken`, then select **Authorize** and paste it in the `access-token` bearer field. Agent heartbeat, scan and install-request endpoints instead require an Admin-issued, device-bound `x-agent-token`; do not paste that token into browser storage or commit it.

### Windows endpoint agent

The endpoint agent is a separate process for a Windows user workstation. By default it only scans for available Windows software updates. INSTALL-01 adds an explicitly enabled installation path for an exact update selected in a Manager-approved Deployment Plan. The agent asks the local user to choose **A** or **D** in a separate PowerShell console before any download. When the agent already runs as Administrator, this is a consent window, not another UAC elevation prompt. The agent console logs when it claims a request and receives the local decision. It never restarts the computer, changes Windows Update policy, or accepts arbitrary commands or scripts from the API.

For a rollout, an Admin can open **Devices → Pending requests**, create a batch and download the agent configuration. Build the portable Windows bundle once per batch. Each workstation extracts the bundle and double-clicks `setup-agent.cmd` to configure and launch it without Bash or npm. Setup can reuse an existing identity or explicitly archive it for a new enrollment; the latter needs Admin approval. Scan-only setup needs no elevation. For the INSTALL-01 Windows VM test, right-click `setup-agent.cmd`, choose **Run as administrator**, and answer **Yes** to the explicit real-install option. The resulting agent keeps polling after approval; every install still asks the local user. See [Windows agent enrollment and acceptance](docs/AGENT_ENROLLMENT.md).

For a Windows VM that already has a repository checkout, double-click `apps/agent/setup-agent.cmd` instead. It finds an existing manual `apps/agent/.env` or enrollment identity, then asks whether to reuse it or enroll again. Source mode needs Node.js/npm; the portable bundle does not. A Device created only in the web inventory has no local credential for setup to recover, so link the new enrollment request to that Device as Admin.

A batch code expires after 24 hours for **first-time enrollment submissions**. An already pending request can still be reviewed, and an approved agent continues using its own device credential after batch expiry. Running setup again with **Reuse** keeps that identity and does not need a new batch. **New enrollment** submits the request to the API before replacing local files; an expired batch or unreachable API leaves the previous `.env` and identity intact. A successful new enrollment still requires Admin approval; a revoked credential cannot be reused.

For manual registration of a device:

1. Create a device as Admin and, in **Devices → Device details**, select **Rotate agent credential**. Copy the displayed credential immediately; it is not stored in the web browser and will not be shown again.
2. On the registered Windows workstation, copy `apps/agent/.env.example` to `apps/agent/.env`, then set `AGENT_API_URL`, the Device inventory UUID as `AGENT_DEVICE_ID`, and the matching one-time `pma_` credential as `AGENT_API_TOKEN`. Do not use a stored token hash. For batch enrollment, replace the file with the downloaded configuration and remove both manual fields.
3. From the repository checkout on that workstation, run `npm run dev:agent`. The agent sends heartbeats and a scan on startup, then uses the configured intervals. Installation remains disabled unless `AGENT_ENABLE_REAL_INSTALL=1` is explicitly set.

For the INSTALL-01 acceptance run, use a **disposable Windows VM** and select one known available update. Run setup in an interactive **Administrator** session and opt in, or set `AGENT_ENABLE_REAL_INSTALL=1` manually before starting an elevated source agent. Set `AGENT_STATE_DIR` to a local writable folder if the default `%LOCALAPPDATA%\PatchManagementAgent` is unsuitable. As Admin, create a new `WINDOWS_INSTALL` plan and map its Device/Patch pair to the exact update ID from a recent scan, then submit it. As Manager, approve the plan. As Helpdesk, open the approved plan and select **Send install requests**; the agent will still ask the Windows user to accept locally. Start with a cancelled request and confirm no installation occurs, then use the Helpdesk retry command below to test the same Plan again. Inspect the request/task result and a fresh read-only scan. The agent writes an unsent final report in `AGENT_STATE_DIR` and retries delivery after reconnecting without repeating installation. Never delete this state folder while an install result is pending. The form defaults to `WINDOWS_INSTALL`; a `SIMULATION` plan cannot send real agent requests. Plans seeded before PLAN-ROLE-01 may still show Helpdesk as their historical creator; create a new plan as Admin for this test.

To repeat a local-consent test without creating another Plan, use a Helpdesk account from a Linux Bash terminal. The Manager-approved Plan must have failed with `CANCELLED`, or with `ACCEPTANCE_ACK_FAILED` before the agent began downloading. The API rechecks each exact update against a recent successful agent scan. It rejects a deliberate `DECLINED` decision and any result that may already have installed an update.

```bash
API_BASE=http://127.0.0.1:4000/api
PLAN_ID='replace-with-failed-plan-id'
read -rsp 'Helpdesk password: ' HELPDESK_PASSWORD
printf '\n'
ACCESS_TOKEN="$(curl --fail-with-body -sS "$API_BASE/auth/login" \
  -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg email 'helpdesk@example.com' --arg password "$HELPDESK_PASSWORD" '{email:$email,password:$password}')" \
  | jq -er '.accessToken')"
unset HELPDESK_PASSWORD
curl --fail-with-body -sS -X POST "$API_BASE/deployment-plans/$PLAN_ID/retry" \
  -H "Authorization: Bearer $ACCESS_TOKEN"
unset ACCESS_TOKEN
```

In fish, set variables with `set` and capture command output with parentheses:

```fish
set API_BASE http://127.0.0.1:4000/api
set PLAN_ID replace-with-failed-plan-id
read --silent --prompt-str 'Helpdesk password: ' HELPDESK_PASSWORD
set ACCESS_TOKEN (curl --fail-with-body -sS "$API_BASE/auth/login" -H 'Content-Type: application/json' --data (jq -nc --arg email 'helpdesk@example.com' --arg password "$HELPDESK_PASSWORD" '{email:$email,password:$password}') | jq -er '.accessToken')
set -e HELPDESK_PASSWORD
if test -n "$ACCESS_TOKEN"
  curl --fail-with-body -sS -X POST "$API_BASE/deployment-plans/$PLAN_ID/retry" -H "Authorization: Bearer $ACCESS_TOKEN"
end
set -e ACCESS_TOKEN
```

The request is queued on the existing Plan. The Windows agent polls it and opens a separate PowerShell A/D prompt; the Linux terminal does not connect directly to the VM. Use a fresh approved Plan only after a `DECLINED`, `INSTALLED`, `RESTART_REQUIRED` or ambiguous failure result. `ACCEPTANCE_ACK_FAILED` is safe to retry because the agent waits for the API to acknowledge `DOWNLOADING` before calling Windows Update.

If the agent logs a claim timeout while the API shows `AWAITING_USER`, keep the agent running. The API can re-deliver the same pre-download request after the two-minute consent window plus a network margin; it cannot re-deliver a request that has started downloading. The agent waits up to 60 seconds for install API calls, longer than the API's 10-second queue wait plus 30-second transaction window. To see the claim, consent-window and event stages on a Windows source checkout, run from `apps/agent` in PowerShell:

```powershell
$env:AGENT_INSTALL_DEBUG = '1'
npm.cmd run start
```

To test only the PowerShell consent window without an API request or update installation, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-install-consent.ps1` from `apps/agent`, or `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\test-install-consent.ps1` from a portable bundle. The diagnostic displays launcher stages and the decision-file result. Use **D** for a refusal test. Do not paste `.env`, enrollment credentials, or the state directory into issue reports.

Apply the new Prisma migration to a disposable or intended project database before testing these API routes: `npm run db:migrate:deploy` and `npm run db:generate`. Do not point the acceptance test at a shared production database. The [INSTALL-01 flow](docs/INSTALL-01_FLOW.html) and [specification](docs/INSTALL-01_SPEC.md) define the approved states and limits. Linux tests cover transport and state handling; Windows Update behavior needs Windows VM evidence.

## Code checks

```bash
npm run lint
npm run build
npm run build:web
npm run build:api
```

## UML diagrams

Editable use case, state, sequence, activity, and class diagrams, with SVG and PNG exports for reports, are available in [docs/uml](docs/uml/README.md).

## API scaffold

Human routes require `Authorization: Bearer <accessToken>` except health, login, and refresh. Machine routes use the agent credentials listed below.

- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `GET /api/users/me`
- `GET|POST /api/users` (`ADMIN` only; responses exclude password and token hashes)
- `GET|PATCH|DELETE /api/users/:id` (`ADMIN` only; `DELETE` deactivates the account without deleting its data)
- `GET /api/software`
- `GET /api/patches`
- `GET /api/devices`
- `GET /api/devices/me` (devices assigned to the current `USER`)
- `GET /api/deployment-plans` (Admin, Manager, Helpdesk, Security Analyst)
- `POST /api/deployment-plans`, `PATCH|DELETE /api/deployment-plans/:id` (`ADMIN` only)
- `PATCH /api/deployment-plans/:id/review` (`MANAGER` only)
- `POST /api/deployment-plans/:id/deploy` (`IT_HELPDESK` only; approved `WINDOWS_INSTALL` plans)
- `GET /api/deployment-tasks`
- `GET|POST /api/tickets`
- `PATCH /api/tickets/:id/status`
- `GET /api/notifications`
- `GET /api/reports/overview`
- `GET /api/audit-logs`
- `GET /api/policies`
- `PATCH /api/policies/:id`
- `GET /api/agent/status`
- `POST /api/agent/devices/:deviceId/credentials` (`ADMIN`; returns a per-device credential once)
- `GET|POST /api/agent/enrollment/batches` (`ADMIN`; creation returns the batch code once)
- `GET /api/agent/enrollment/requests` (`ADMIN`; pending queue and counts)
- `POST /api/agent/enrollment/requests` (agent identity; new installations also need `x-enrollment-code`)
- `GET /api/agent/enrollment/requests/:id` (agent identity; checks the installation's decision)
- `POST /api/agent/enrollment/requests/:id/approve` and `POST /api/agent/enrollment/requests/:id/reject` (`ADMIN`; review one installation)
- `POST /api/agent/:deviceId/heartbeat` (agent credential)
- `POST /api/agent/:deviceId/scan` (agent credential; read-only Windows Update observations)
- `POST /api/agent/:deviceId/install-requests/claim` (agent credential; device-bound approved-plan work)
- `POST /api/agent/:deviceId/install-requests/:requestId/events` (agent credential; ordered install results)
- `POST /api/deployment-plans/:id/submit` (`ADMIN`; proposal submission)

Audit logs record account, software, deployment plan, ticket, policy, and logout changes. They store only the action, actor, entity ID, and route—never request bodies or tokens. Audit recording is best-effort at the scaffold stage: an audit failure produces a server warning but does not fail the original API operation. An outbox or shared transaction can be added later for stronger guarantees.

Example login request:

```bash
curl -X POST http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"helpdesk@example.com","password":"password123"}'
```

## Team task and branch rules

1. **Platform and administration:** `auth`, `users`, `roles`, `policies`, `audit-logs`, migrations, and security.
2. **Assets, patches, and security data:** `software`, `patches`, `devices`, Windows agent collection/scan results, and `security-inventory`.
3. **Operations and support:** `deployment-plans`, simulated `deployment-tasks`, the opt-in INSTALL-01 Windows Update path, `tickets`, `notifications`, `reports`, and dashboard.

Review schema changes as a team. Put shared contracts in `packages/shared` and avoid redeclaring business enums in individual applications.

Use the [current task/branch plan](docs/TEAM_TASK_PLAN.md) for task IDs, dependencies, allowed files and acceptance checklists, and the [2026-10-03 codebase audit](docs/CODEBASE_AUDIT_2026-10-03.md) for completed versus pending-branch work. The plan supersedes the older Downloads copy; future feature branch names are proposals until their prerequisites merge.

All contributors and AI agents must follow [AGENTS.md](AGENTS.md), the [Task Execution Contract](docs/TASK_EXECUTION_CONTRACT.md), and applicable [UI](docs/UI_DESIGN_CONTRACT.md) and [Windows Agent](docs/AGENT_DESIGN_CONTRACT.md) contracts. Windows discovery/reporting is the default agent behavior. INSTALL-01 is the only approved, locally confirmed real Windows Update install path; simulation stays distinct and restart remains excluded. The baseline merge hold in the historical plan must be checked against the current integration state before future branch work.

## Deployment

### Vercel — frontend

- Import the repository and select `apps/web` as the Root Directory.
- Set server-only `API_URL=https://<render-service>/api`.
- Do not expose JWT tokens or database credentials through `NEXT_PUBLIC_*` variables. The browser uses same-origin HttpOnly cookies; the Next.js route handler sends Bearer tokens only on its server-to-server request to Render.
- Use the default Next.js build command.

### Render — backend

- Build command from the repository root: `npm install && npm run db:generate && npm run build:api`.
- Start command: `npm run start:prod --workspace=@patch-management/api`.
- Set `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `FRONTEND_URL`, and `PORT`.
- Attach Render PostgreSQL and run `npm run db:migrate -- --name init` in a preparation environment before release.

Never use seed accounts or example JWT secrets in production.
