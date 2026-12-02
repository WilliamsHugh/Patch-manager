import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

const executeFile = promisify(execFile);
const POWERSHELL_SCRIPT = [
  "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
  "$computer = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction SilentlyContinue",
  "$os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction SilentlyContinue",
  "$bios = Get-CimInstance -ClassName Win32_BIOS -ErrorAction SilentlyContinue",
  "[PSCustomObject]@{ manufacturer = $computer.Manufacturer; model = $computer.Model; serialNumber = $bios.SerialNumber; operatingSystem = $os.Caption } | ConvertTo-Json -Compress",
].join("; ");

export async function collectWindowsMachineMetadata() {
  const hostname = os.hostname();
  const operatingSystem = `Windows ${os.release()}`;
  try {
    const { stdout } = await executeFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", POWERSHELL_SCRIPT], {
      timeout: 10_000,
      maxBuffer: 16 * 1024,
      windowsHide: true,
    });
    const metadata = parseWindowsMachineMetadata(stdout);
    return { ...metadata, hostname, operatingSystem: metadata.operatingSystem ?? operatingSystem };
  } catch {
    console.warn("[agent] Windows hardware details were unavailable.");
    return { hostname, operatingSystem };
  }
}

export function parseWindowsMachineMetadata(output: string) {
  const result = JSON.parse(output.trim()) as Record<string, unknown> | null;
  const serialNumber = readField(result?.serialNumber);
  const placeholderSerial = /^(?:to be filled by o\.?e\.?m\.?|default string|system serial number|none|unknown|0+)$/i;
  return {
    manufacturer: readField(result?.manufacturer),
    model: readField(result?.model),
    serialNumber: serialNumber && !placeholderSerial.test(serialNumber) ? serialNumber : undefined,
    operatingSystem: readField(result?.operatingSystem),
  };
}

function readField(value: unknown) {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\p{C}/gu, "").trim();
  return Array.from(cleaned).slice(0, 120).join("") || undefined;
}
