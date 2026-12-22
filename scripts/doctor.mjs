import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const checks = [];

function commandVersion(commands, args = ["--version"]) {
  for (const command of commands) {
    try {
      return execFileSync(command, args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
        .trim()
        .split(/\r?\n/)[0];
    } catch {
      // Keep trying platform-specific command names.
    }
  }
  return null;
}

function shellCommandVersion(command) {
  try {
    const shell = process.platform === "win32" ? "powershell" : "sh";
    const args =
      process.platform === "win32"
        ? ["-NoProfile", "-Command", `${command} --version`]
        : ["-lc", `${command} --version`];
    return execFileSync(shell, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
      .trim()
      .split(/\r?\n/)[0];
  } catch {
    return null;
  }
}

function addCheck(label, ok, detail) {
  checks.push({ label, ok, detail });
}

const nodeVersion = commandVersion(["node"]);
const pnpmVersion =
  commandVersion(
    process.platform === "win32" ? ["pnpm.cmd", "pnpm.exe", "pnpm"] : ["pnpm"],
  ) ??
  shellCommandVersion("pnpm") ??
  process.env.npm_config_user_agent?.match(/pnpm\/([^\s]+)/)?.[1];

addCheck("Node.js", Boolean(nodeVersion), nodeVersion ?? "missing");
addCheck(
  "pnpm",
  Boolean(pnpmVersion),
  pnpmVersion ?? "missing; run: corepack enable",
);
addCheck(
  ".env",
  existsSync(resolve(".env")),
  existsSync(resolve(".env")) ? "present" : "missing; run: pnpm setup:local",
);
addCheck(
  ".env.example",
  existsSync(resolve(".env.example")),
  existsSync(resolve(".env.example")) ? "present" : "missing",
);
addCheck(
  "pnpm-lock.yaml",
  existsSync(resolve("pnpm-lock.yaml")),
  existsSync(resolve("pnpm-lock.yaml")) ? "present" : "missing",
);

let failed = false;
for (const check of checks) {
  console.info(`${check.ok ? "OK" : "FAIL"}  ${check.label}: ${check.detail}`);
  failed ||= !check.ok;
}

console.info("");
console.info("Recommended verification:");
console.info("  pnpm typecheck");
console.info("  pnpm test");
console.info("  pnpm build");

if (failed) process.exitCode = 1;
