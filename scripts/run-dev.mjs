import net from "node:net";
import { spawn } from "node:child_process";

const apiUrl = "http://127.0.0.1:3000/health";
const webUrl = "http://127.0.0.1:5173/";

async function responds(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

function portIsOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(1200);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

const [apiHealthy, webHealthy, apiOpen, webOpen] = await Promise.all([
  responds(apiUrl),
  responds(webUrl),
  portIsOpen(3000),
  portIsOpen(5173),
]);
if (apiHealthy && webHealthy) {
  console.log("[S3aled] L’application est déjà démarrée sur http://localhost:5173.");
  process.exit(0);
}

if (apiOpen || webOpen) {
  const occupied = [apiOpen ? "3000 (API)" : null, webOpen ? "5173 (web)" : null]
    .filter(Boolean)
    .join(", ");
  console.error(`[S3aled] Démarrage refusé : port déjà occupé (${occupied}).`);
  console.error("[S3aled] Arrêtez l’ancienne instance avant de relancer pnpm dev.");
  process.exit(1);
}

const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const child = spawn(command, ["exec", "turbo", "run", "dev"], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit",
  shell: process.platform === "win32",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.once("error", (error) => {
  console.error("[S3aled] Impossible de lancer le mode développement.", error);
  process.exit(1);
});
child.once("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});