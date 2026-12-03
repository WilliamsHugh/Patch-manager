import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import shared from "@patch-management/shared";

const [windowsNodeDirectory, configFile] = process.argv.slice(2);
if (!windowsNodeDirectory || !configFile) {
  throw new Error("Usage: npm run package:windows --workspace=@patch-management/agent -- <extracted Windows Node directory> <downloaded agent-enrollment.env>");
}

const { AGENT_API_URL, AGENT_ENROLLMENT_CODE, AGENT_ALLOW_LAN_HTTP } = parseEnv(await readFile(configFile, "utf8"));
const allowLanHttp = AGENT_ALLOW_LAN_HTTP === "1";
const apiUrl = shared.parseEnrollmentApiUrl(AGENT_API_URL ?? "", allowLanHttp);
if (!apiUrl || !shared.ENROLLMENT_CODE_PATTERN.test(AGENT_ENROLLMENT_CODE ?? "")) {
  throw new Error("Provide a valid batch configuration downloaded from Devices > Pending requests.");
}
const portableNode = resolve(windowsNodeDirectory);
const agentDirectory = fileURLToPath(new URL("../", import.meta.url));
const distribution = join(agentDirectory, "dist");
await mkdir(distribution, { recursive: true });
const bundle = await mkdtemp(join(distribution, "windows-agent-"));
const sharedDirectory = join(bundle, "node_modules", "@patch-management", "shared");
await mkdir(sharedDirectory, { recursive: true });

const sharedSource = fileURLToPath(new URL("../../../packages/shared/", import.meta.url));
await Promise.all([
  copyFile(join(portableNode, "node.exe"), join(bundle, "node.exe")),
  copyFile(join(portableNode, "LICENSE"), join(bundle, "NODE-LICENSE.txt")),
  cp(join(distribution, "runtime"), join(bundle, "app"), { recursive: true }),
  cp(join(sharedSource, "dist"), join(sharedDirectory, "dist"), { recursive: true }),
  copyFile(join(sharedSource, "package.json"), join(sharedDirectory, "package.json")),
  copyFile(join(agentDirectory, "scripts", "start-agent.cmd"), join(bundle, "start-agent.cmd")),
  copyFile(join(agentDirectory, "scripts", "setup-agent.cmd"), join(bundle, "setup-agent.cmd")),
  copyFile(join(agentDirectory, "scripts", "setup-agent.ps1"), join(bundle, "setup-agent.ps1")),
  copyFile(join(agentDirectory, "scripts", "test-install-consent.ps1"), join(bundle, "test-install-consent.ps1")),
]);
await Promise.all([
  copyFile(join(agentDirectory, "src", "install-consent.ps1"), join(bundle, "app", "install-consent.ps1")),
  copyFile(join(agentDirectory, "src", "launch-install-consent.ps1"), join(bundle, "app", "launch-install-consent.ps1")),
  copyFile(join(agentDirectory, "src", "windows-update-install.ps1"), join(bundle, "app", "windows-update-install.ps1")),
]);
await writeFile(join(bundle, ".env"), shared.serializeEnrollmentConfig(apiUrl, AGENT_ENROLLMENT_CODE, allowLanHttp), { mode: 0o600 });
console.log(`Windows agent folder: ${bundle}`);
