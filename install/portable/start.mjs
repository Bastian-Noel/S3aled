// Starts S3aled with settings that suit one computer. Any value can be written in a .env file beside this one.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`S3aled needs Node.js 22.13 or newer. This one is ${process.versions.node}: https://nodejs.org`);
  process.exit(1);
}
const here = dirname(fileURLToPath(import.meta.url));
process.chdir(here);
const written = existsSync(".env") ? Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/u).filter((line) => /^\s*\w+=/u.test(line)).map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()])) : {};
const defaults = { NODE_ENV: "production", PORT: "8080", HOST: "127.0.0.1", DATA_DIR: join(here, "data"), WEB_ROOT: join(here, "web"), LOG_LEVEL: "warn" };
for (const [name, value] of Object.entries({ ...defaults, ...written })) process.env[name] ??= value;
process.env.PUBLIC_URL ??= `http://localhost:${process.env.PORT}`;
await import("./server.mjs");
