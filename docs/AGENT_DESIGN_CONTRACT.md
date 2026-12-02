# Windows Agent Design Contract

Status: **Required** for work on `apps/agent`, `apps/api/src/modules/agent`, and any agent-related API, database, shared type, or UI contract. This document fixes the course-project target; changing it requires an explicit team scope decision.

Work must also follow `docs/TASK_EXECUTION_CONTRACT.md` and the assigned task in `docs/TEAM_TASK_PLAN.md`: M1-02 defines device identity and shared scan contracts, M2-02 implements the Windows adapter, M2-03 persists/exposes observations, and M2-04/M1-04 verify integration. This document describes the target, not completion of those tasks.

## 1. Platform and component boundaries

- The managed endpoint is a **Windows user workstation**. The web application is the management and user interface; the NestJS API and PostgreSQL database run on Linux-hosted infrastructure. A developer's Linux workstation may host the API during development, but it is not the target of the Windows scan.
- The Windows agent is a separate local process. Browser code must not claim to inspect or patch the operating system and must never receive agent credentials.
- Communication is agent-initiated over HTTPS to the NestJS API. The agent must not connect directly to PostgreSQL/Supabase. The API authenticates the agent, validates the payload, binds it to its registered device, and stores the scan result. The web reads that result through role-checked API endpoints.
- For enrollment testing, the project owner allows HTTP on loopback or on a private IPv4 address. Private IPv4 requires the explicit `AGENT_ALLOW_LAN_HTTP=1` option. Use HTTPS for deployment.
- Keep the Windows-specific scan behind an adapter/interface so API contracts and tests can run on Linux with fixtures. Linux/macOS endpoint scanning is out of scope for acceptance unless the team explicitly expands it.

## 2. Non-installing scan scope

- The required agent action is a **read-only check for available Windows updates**, with structured results sent to the server. Use a fixed, reviewed Windows Update Agent search operation (for example, `IUpdateSearcher`) or an equivalent documented read-only Windows mechanism. Do not accept command text, PowerShell scripts, or executable paths from the server or the browser.
- If a subprocess is used to invoke the fixed scan, pass fixed arguments without a shell, enforce a timeout and output-size limit, and report exit/error states. Treat update titles and descriptions as untrusted data. A scan must not download, install, uninstall, hide, approve, or roll back updates, restart the machine, or alter Windows Update policy.
- Distinguish **available/missing updates** from **installed update history**. `Get-HotFix` alone is not a missing-update scan and must not be used to label a workstation compliant.
- Windows Update findings cover the configured Windows update source, not every third-party application. Do not map Windows update GUIDs/KBs to catalog CVEs or infer installed software versions without an explicit, tested mapping. A failed or stale scan is unknown, not proof of compliance.
- The report and UI must label this capability accurately: the system detects and reports available updates; deployment task progress, if demonstrated, is a simulation. Never label a simulated task as an OS update actually installed.

## 3. Scan contract and security

- Preserve heartbeat and add a versioned, validated scan result containing device identity, agent/OS version, scan timestamp, outcome (`SUCCESS`, `NO_UPDATES`, or `ERROR`), available-update identifiers/titles and optional metadata, and a bounded error summary. Store the result and `lastScanAt` together; an empty successful scan differs from a failed or stale scan.
- Make repeated delivery of the same scan idempotent. Never let an older result overwrite a newer scan. Display scan age and errors separately from device connectivity.
- Use a revocable credential per device. Validate the credential against the requested `deviceId` before accepting agent events. Keep tokens, raw command output and sensitive machine data out of logs.
- ENROLL-01 adds a Windows enrollment queue. A valid batch code admits a new installation to the queue. Admin approval binds the installation's credential to an inventory device before agent events are accepted. Treat reported hardware as review data. See the [enrollment runbook](AGENT_ENROLLMENT.md).
- Keep endpoint authorization and payload validation on the server. A web role's visibility does not authorize agent ingestion. Do not add a generic remote-execution endpoint.
- ENROLL-01 permits an interactive, per-user Windows setup using a clickable `.cmd` launcher and PowerShell script. The script may find a downloaded batch configuration, validate its allowed settings, write the agent `.env`, and start the agent. The portable bundle must not require Bash, npm, or an administrator account on the workstation; a source checkout may use already installed Node.js/npm. Setup must not execute configuration text as code or display enrollment secrets.
- The installation identity and private credential live in `enrollment.json`, separate from `.env`. On an existing workstation, setup offers reuse for the same API. A fresh enrollment requires an explicit user choice, archives the old identity, and requires a valid batch code and Admin approval. Never silently replace, share, or copy an identity between workstations; keep `AGENT_STATE_DIR` stable across normal launches.
- A Device entered manually in the web inventory does not itself create a local `enrollment.json`. The previous manual agent mode keeps its Device UUID and one-time `pma_` credential in the workstation's `apps/agent/.env`. Interactive setup may locate and reuse a valid local manual configuration, or start a new batch enrollment after an explicit choice. It must not infer a credential from a Device row, hostname or token hash. Admin links a new request to the existing Device to rotate its credential. Search only known local agent/configuration locations; offer a file picker when an older `.env` is elsewhere.

## 4. Acceptance boundary

The minimum demonstrable path is: register a Windows device, run its agent, observe heartbeat, execute a scan without installing anything, persist the result, show available updates or a clear no-updates/error state on the web, and repeat the scan safely. Demonstrate authentication rejection, malformed input rejection, offline/stale status, and an idempotent repeat using tests or fixtures. Test the Windows scan on a Windows machine/VM; Linux CI may test the adapter and API with fixtures but does not prove Windows integration.

Real update installation, restart control, rollback, unattended agent distribution or service installation, remote shell, WSUS administration, and cross-platform endpoint support are **out of scope**. The interactive portable-bundle setup above is allowed; any unattended rollout needs a separate design, security review, and team decision.

## 5. Current implementation versus target

At the time this contract was added, `apps/agent` sends heartbeat and basic OS metadata but does not query Windows Update. The NestJS scan endpoint records scan time but does not persist the submitted scan result. `AgentStatus.lastScanResult` exists in Prisma, but that field alone does not make scanning complete. Treat the acceptance path above as future work, not an existing feature.

Platform references: [Microsoft Windows Update Agent API](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/portal-client), [IUpdateSearcher](https://learn.microsoft.com/en-us/windows/win32/api/wuapi/nn-wuapi-iupdatesearcher), and [Get-HotFix limitations](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.management/get-hotfix).
