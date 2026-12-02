# Windows agent enrollment

**Task ENROLL-01 · `feat/agent-enrollment`**

An Admin prepares one configuration per rollout. Each Windows agent generates and saves an installation UUID and its private credential on first run. The agent sends the hostname, Windows version, agent version and available hardware details, then waits for Admin review. Approval creates a device or links the installation to an existing inventory record.

## Prepare the rollout

1. In the enrollment worktree, configure the API and web as described in the [README](../README.md). Apply the additive migration with `npm run db:migrate:deploy` against the intended test database for acceptance. For a fresh disposable database, run `npm run db:seed` after migrating.
2. Sign in as Admin. For local web development, open `http://localhost:3000`. Go to **Devices → Pending requests → Create batch**. Enter a batch name and the API URL reachable from each agent, such as `https://patch.office.example/api`. Use a certificate trusted by the Windows workstation and valid for that hostname or IP. HTTP is accepted for loopback development where the API runs on the same workstation.
3. Click **Download agent configuration** before closing the batch result. Keep `agent-enrollment.env` in the rollout folder. The code admits new requests for 24 hours. An installation already in the queue can still be reviewed after that window.
4. On the machine preparing the rollout, run `npm ci`. Extract an official Windows Node.js ZIP for the target architecture, with `node.exe` and `LICENSE`. Use a current Node.js 22 LTS patch (22.15 or later) or Node.js 24 LTS. The launcher uses the Windows certificate store. [Node.js downloads](https://nodejs.org/en/download) · [Certificate store option](https://nodejs.org/download/release/latest-jod/docs/api/cli.html#--use-system-ca)

   ```sh
   npm run package:windows --workspace=@patch-management/agent -- "/absolute/path/to/extracted-node" "/absolute/path/to/agent-enrollment.env"
   ```

5. Zip the complete `apps/agent/dist/windows-agent-…` folder printed by the command and share it with the intended workstations. Each user extracts the complete folder and double-clicks **setup-agent.cmd**. The bundle contains the matching Node runtime, application files, batch configuration and PowerShell setup. No Bash, npm or Administrator account is needed on the workstation. Setup opens an agent console; keep it open while the agent is running. For later launches with unchanged configuration, **start-agent.cmd** starts the agent directly.

### Self-service Windows setup

`setup-agent.cmd` runs `setup-agent.ps1` with Windows PowerShell. The script looks for `agent-enrollment*.env` beside the extracted bundle and in the current user's Downloads folder. If it finds several files, it asks which one to use. If none is found, it uses the `.env` embedded in the bundle or opens a file picker. Setup validates any batch code, saved identity or manual credential before use; it never runs commands from a configuration file. Advanced use can pass `-ConfigPath` or `-StateDirectory` to the script, but the normal setup flow needs no PowerShell command.

For a Windows VM with a repository checkout, double-click **`apps/agent/setup-agent.cmd`**. This launcher uses the same PowerShell setup and starts the source agent. Node.js/npm must already be installed for source mode; setup runs `npm ci` from the repository root if dependencies are missing. The portable bundle still needs no Node.js/npm installation on the workstation. Double-clicking a `.ps1` directly is not the supported launch path because Windows may open it in an editor instead of executing it.

Setup checks the current agent `.env`, an `apps/agent/.env` in an ancestor checkout, the state directory recorded in those files, and `%LOCALAPPDATA%\PatchManagementAgent\enrollment.json`. It does not crawl whole drives. If the old `.env` is elsewhere and no identity is found, choose **B** to select it with a file picker. A valid old manual `AGENT_DEVICE_ID` UUID plus matching `pma_` token can be reused without a batch code. Choose **N** to start batch enrollment instead; when replacing a manual `.env` in the same folder, setup saves a private `.env.manual-backup-*` copy. Keep that file private and remove it after the Admin has linked or revoked the old credential. If the manually created Device exists only in the server database, the VM has no local identity to discover. Create a batch, enroll the agent, and have the Admin **Link to** that existing Device during approval.

Setup writes the selected mode to the agent's `.env`: manual Device UUID/token or the path to an enrolled identity. For **New enrollment**, setup first submits a new installation request to the API using the selected batch while leaving the current `.env` and identity untouched. An expired batch, unavailable API or rejected request stops setup before either file changes. Once the API accepts the request, setup saves the new identity, archives the previous identity if present, and writes `.env` without the batch code. The pending installation can then restart after batch expiry and still await Admin approval. The enrollment identity is kept under `%LOCALAPPDATA%\PatchManagementAgent\enrollment.json` for this Windows account unless an existing `.env` specifies `AGENT_STATE_DIR`. `AGENT_STATE_DIR` is a directory path, not the API port; the port comes from `AGENT_API_URL`. Setup writes Windows path separators as `/` in `.env` so Node reads them without escape conversion. Setup sets `AGENT_REQUIRE_EXISTING_IDENTITY=1`, so a missing state file causes a clear startup error instead of creating another installation. Reusing a saved enrollment identity does not require the original batch code to remain valid. Choose **New enrollment** only when deliberately replacing the installation. Stop any already-running agent before setup, and never copy `enrollment.json` to another workstation.

If the Admin revoked or rejected an identity, rerun setup with a fresh batch configuration and choose **New enrollment**. The script cannot infer revocation from the local file alone; the agent checks with the API when it starts. For the same physical workstation, the Admin should link the new request to its existing Device record so approval replaces the old credential; otherwise revoke the old credential explicitly. Setup does not install a Windows service or configure startup at sign-in.

### Test over HTTP on the LAN

In **Create batch**, enter the API server's private IPv4 address, for example `http://192.168.1.15:4000/api`. Select **Allow HTTP for LAN testing** and download the configuration. The downloaded file and portable bundle carry `AGENT_ALLOW_LAN_HTTP=1`. Test on a trusted LAN because HTTP sends credentials without encryption. Use `http://localhost:4000/api` when the API also runs on the Windows workstation.

For a source-based Windows test, double-click `apps/agent/setup-agent.cmd` in the checkout. It finds the local `.env` and installs dependencies with `npm ci` if needed. If no valid local credential exists, download a batch configuration first; setup will find it in Downloads or ask you to select it.

If the console starts with `running for ...` without first waiting for approval, the agent is using a manual credential or a previously approved enrollment identity. A manual setup requires the Device inventory UUID and its one-time `pma_` credential; a 64-character token hash cannot substitute for either. HTTP 401 on heartbeat means the API rejected the credential/device pair; successful TCP connectivity alone does not authenticate the agent. Do not share credentials when reporting the error.

For a Windows guest using default VirtualBox NAT, create the test batch with `http://10.0.2.2:4000/api` and enable **Allow HTTP for LAN testing**. From the guest, run `Invoke-RestMethod http://10.0.2.2:4000/api/health` to check access to the Linux host before starting the agent. [VirtualBox NAT documentation](https://docs.oracle.com/en/virtualization/virtualbox/7.2/user/networkingdetails.html#network_nat)

## Review the batch

- **Pending installations** counts unique requests in the selected batch, or across all batches. **Submissions** counts successful registration POSTs for those same pending installations, including restarts and retries. Status polling leaves the count alone. A successful decision removes the request from the pending totals.
- Compare hostname, manufacturer and model to the rollout list. Expand **Device identifiers** for the serial and installation ID. **Reported IPv4** shows the local address the agent obtains for an IPv4 connection to the API. Click **Approve** for one machine, or select the verified machines and click **Approve selected**.
- Approval copies the reported IPv4 to Device inventory. For a linked or already approved device, the agent can fill a blank inventory IP while an existing value takes priority. Restart an updated agent with the same configuration and local identity to report the IP for a device already approved.
- The agent generates the installation UUID and the server generates the Device ID. Use **Devices → Edit → Owner ID** to assign the optional owner UUID.
- During approval the queue shows the hostname being processed and the position in the selection. If the response times out, the queue refreshes so you can check whether the server saved the decision before you retry.
- A case-insensitive hostname match requires **Link to …** and confirmation. Linking preserves the existing inventory record and replaces its active agent credential. Resolve ambiguous inventory names before linking. Use **Reject** for an unrecognized request.
- The Windows agent checks for approval every 15 seconds. After approval, use **Device inventory** to find the device and its heartbeat and Windows Update observation.

The local identity is kept under `%LOCALAPPDATA%\PatchManagementAgent\enrollment.json` in the Windows user's profile. Keep that file on the original workstation. To run a separate pilot against another API, set a separate `AGENT_STATE_DIR`. For a rejected or revoked installation, use a fresh state directory and a valid batch code only when the Admin wants the agent to enroll again.

The batch code is checked when an installation first submits an enrollment request. Once that request exists, a pending agent can continue checking its status, and an approved agent uses its own device credential for heartbeat, scan and install-request polling. Batch expiry does **not** disconnect an already approved agent. Running setup again with **Reuse** keeps the saved identity and does not require an unexpired batch. Choosing **New enrollment** needs a fresh valid batch; a revoked device credential also requires a new enrollment and Admin approval.

If an older setup revision already replaced `.env` before discovering an expired batch, do not run **New enrollment** again. The old `enrollment.json` may still be present as `enrollment.backup-*.json` in the same `AGENT_STATE_DIR`; preserve that folder and its backup files. Ask the Admin to confirm the previous device credential is still active before restoring the earlier identity. Do not paste either JSON file or the agent token into chat or screenshots. The failed run's `.env` may point to the correct state directory, but its batch code is expired; after restoring the identity, run the updated setup and choose **Reuse**.

For the combined INSTALL-01 acceptance on a disposable Windows VM, right-click `setup-agent.cmd` and choose **Run as administrator**. Select the downloaded batch configuration and answer **Yes** when setup asks whether to enable real installation. Setup writes `AGENT_ENABLE_REAL_INSTALL=1` locally and launches the agent in the same elevated session. After Admin approves the device, it sends heartbeat/scan and polls only for requests from Manager-approved plans; the user still accepts or declines each update in a separate console. The portable bundle includes the fixed consent and Windows Update scripts. Scan-only setup remains available without elevation.

## Manual acceptance on Windows

Record the branch SHA, Windows version and test date. Use an isolated database and redact enrollment codes and serial numbers from shared evidence.

| Action | Expected result |
|---|---|
| Run the same bundle on two Windows workstations or VMs | Two pending installations appear with distinct IDs. The hostname, model and serial, when available, match each endpoint. |
| While waiting for approval, close and relaunch one agent under the same Windows account, then refresh | The installation keeps its ID and row. Its submission count increases by one. Status checks leave the count stable. |
| Select the verified machines and approve them | The queue count drops. Both appear in Device inventory and report a heartbeat. Allow time for the read-only Windows Update search and verify the result or a clear scan error. |
| Start an agent whose hostname already exists in inventory | The row offers a link to the matching device. Confirm the link and check that its original owner and department remain present. |
| Reject another test request and leave the agent running | The request leaves the queue. The agent reports the rejection in its console and stops. |
| Sign in as Manager and open Devices | The inventory remains visible. Pending requests is an Admin action. |
| Extract the portable bundle on a Windows workstation without Node.js, npm or Bash; double-click `setup-agent.cmd` | Setup finds the batch configuration, writes `.env`, launches the agent and shows the request in the Admin queue. No Administrator prompt appears. |
| Run setup again with the same API and choose Reuse | The installation ID is unchanged. An approved device heartbeats again without a new approval. |
| Run setup with an expired batch and choose New enrollment | Setup reports that the batch is expired or invalid before rewriting `.env` or `enrollment.json`. The previous approved agent still starts with its original identity. |
| With a saved identity, download a batch for a different API and deliberately choose New enrollment | The old identity is archived, and a separate installation for the new API waits for Admin approval. Choosing Reuse always keeps the identity's original API. The console never prints the batch code or token. |
| In a source checkout with valid manual `apps/agent/.env`, double-click `apps/agent/setup-agent.cmd` and choose Manual reuse | Setup starts the source agent with the same Device UUID and credential; no enrollment request is created. |
| In that checkout choose New enrollment with a downloaded batch configuration | The old manual `.env` is backed up, the agent submits a new request, and Admin links it to the existing Device before heartbeat/scan acceptance. |

## API and local checks

Enrollment routes live at `/api/agent/enrollment`. Admin actions use the existing session/JWT permissions. A new machine submits its proof as `x-agent-token` and the batch code as `x-enrollment-code`. Status lookup uses the installation ID and the same proof. Activation stores the credential hash against the approved device and uses the existing guarded heartbeat and scan endpoints.

Run these checks from the repository root after generating the client and building shared types:

```sh
npm run lint
npm run build
npm run test --workspace=@patch-management/agent
git diff --check
```

From `apps/api`, run `npx tsx --test test/*.spec.ts`. To include the HTTP enrollment integration test, start the API with a seeded, disposable `enrollment_test` database and set `ENROLLMENT_TEST_API_URL` and `ENROLLMENT_TEST_DATABASE_URL` to the corresponding URLs on `127.0.0.1`.

## Verification evidence

Tested on 2026-12-01 at application revision `7b947a0d6bf1ebd2aecb8f11af998ac8c824f131`. The base is `96187d31bc6b360ed0073919bf06180041138ff3`.

| Check | Result |
|---|---|
| `npm run build`, `npm run lint`, web workspace lint and `git diff --check` | Passed. The generated `next-env.d.ts` was excluded from the changes. |
| `npx tsx --test test/*.spec.ts` from `apps/api` | 58 passing with the HTTP enrollment suite enabled. Covered all five roles, anonymous callers, invalid and expired codes, concurrent duplicate submissions, approval races, linking and credential revocation. |
| `npm run test --workspace=@patch-management/agent` | 7 passing. Used Linux fixtures for metadata parsing, enrollment retries and local state. |
| `npm run package:windows --workspace=@patch-management/agent -- <node-directory> <configuration>` | Assembled a complete folder with a Linux fixture runtime. The packaged JavaScript completed enrollment, approval, heartbeat and restart against the test API. |
| Prisma validate, migration deploy/status, schema diff and two seed runs | Passed on disposable PostgreSQL 16. All eight migrations applied, Prisma reported no schema difference, and both seed runs reported the same record counts. |
| Chromium at 1440px and 390px | Verified the batch form and download, separate request counts, keyboard selection, approve/link/reject, loading/empty/error and retry. The table scrolls within the panel on mobile. Navigation from Devices to Software retained the shared sidebar and a single page title. A Manager could open the inventory. |

The existing local web proxy expects the dashboard origin to use `localhost` with the test server configuration. During verification, opening the dashboard at `127.0.0.1` caused the proxy to reject a browser mutation with 403. The agent connects to a separately configured API URL.

Actual Windows launch, hardware collection and the Windows Update search remain in the manual acceptance checklist above. Reviewer handoff follows the [pull request template](../.github/pull_request_template.md).

The LAN HTTP follow-up passed `npm run build:web`, `npm run lint` and eight agent tests. Chromium at 1440px and 390px verified that the form requires the opt-in for private HTTP, rejects public HTTP and downloads the selected configuration. A Linux fixture verified that packaging preserves the URL and opt-in.

The queue redesign passed `npm run build:web` and web workspace lint. Chromium fixtures at 1440px in dark mode and 390px in light mode covered keyboard disclosure, loading, stale refresh, timeout recovery, bulk progress, existing-device linking, rejection, the empty state and Devices → Software navigation. The browser retained the shared sidebar while the active item changed.

The IPv4 follow-up passed API and web builds, workspace lint, 59 API tests and nine agent tests. Chromium fixtures checked reported and missing values at both viewport widths. The additive migration ran on disposable PostgreSQL and the confirmed Supabase test database. The local-address probe was exercised using a Linux socket fixture.

The self-service setup follow-up at `5f17161` passed `npm run test --workspace=@patch-management/agent` (13 tests), `npm run lint`, `npm run build`, and `git diff --check`. A Linux packaging fixture confirmed that the portable bundle includes `node.exe`, `start-agent.cmd`, `setup-agent.cmd`, `setup-agent.ps1`, the compiled app and `.env`. PowerShell in a Linux container parsed the script and exercised first-run configuration, same-API identity reuse, explicit identity archiving, rejection of other-API reuse without changing files, and reuse of a custom state directory. Revision `309b723` changed existing `.env` replacement to use a temporary backup; repeat PowerShell fixtures passed first-write, replacement, reuse and reset paths without leaving a temporary backup or logging credentials. Revision `045ed25` passed PowerShell parsing and a setup fixture plus a Node `parseEnv`/Windows path fixture confirming that a state directory containing `\n` survives `.env` parsing. These fixtures do not establish Windows launcher behavior or the Admin approval, heartbeat and scan path. Those Windows checks remain open in the manual acceptance table.

Legacy discovery revision `1ddd5cd` passed `npm run test --workspace=@patch-management/agent` (13 tests), workspace lint, full build, `git diff --check`, PowerShell syntax parsing, and a Linux portable-package fixture. PowerShell fixtures exercised a source checkout with and without installed dependencies (the `npm ci` call was mocked), valid manual reuse, explicit manual-to-batch transition with a private backup, detection of a manual `.env` in an ancestor checkout, reuse of an approved identity without a batch code, rejection of an invalid 64-character manual Device ID, and cancellation without modifying `.env`. The fixtures used dummy credentials and mocked agent launch. Double-click behavior, real Windows PowerShell 5.1, Admin linking, heartbeat and scan on the VM remain unverified.
