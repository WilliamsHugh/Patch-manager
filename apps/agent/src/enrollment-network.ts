import { createConnection, isIPv4, type Socket, type TcpNetConnectOpts } from "node:net";

export async function resolveEnrollmentIpv4(
  apiUrl: string,
  connect: (options: TcpNetConnectOpts) => Socket = createConnection,
): Promise<string | undefined> {
  const url = new URL(apiUrl);
  if (url.hostname.startsWith("[")) return undefined;

  return new Promise((resolve) => {
    const socket = connect({
      host: url.hostname,
      port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
      family: 4,
    });
    // The OS selects the source address for this route. No HTTP data is sent by the probe.
    const timer = setTimeout(() => finish(), 2_000);

    function finish(ipAddress?: string) {
      clearTimeout(timer);
      socket.destroy();
      resolve(ipAddress);
    }

    socket.once("connect", () => {
      const address = socket.localAddress;
      finish(address && isIPv4(address) && !address.startsWith("127.") && address !== "0.0.0.0" ? address : undefined);
    });
    socket.once("error", () => finish());
  });
}
