/** Starts release/ in an empty folder, as a new user would, and checks that the site and its API answer. */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const folder = mkdtempSync(join(tmpdir(), "s3aled-smoke-"));
cpSync("release", folder, { recursive: true });
const port = process.env.SMOKE_PORT ?? "8093";
const site = `http://127.0.0.1:${port}`;
// Nothing of this computer's settings: a storage named in its environment must never be touched.
const env = { PORT: port, ...Object.fromEntries(["PATH", "SystemRoot", "TEMP", "TMPDIR"].filter((name) => process.env[name]).map((name) => [name, process.env[name]])) };
const program = spawn(process.execPath, ["start.mjs"], { cwd: folder, env });
let log = "";
program.stdout.on("data", (text) => { log += text; });
program.stderr.on("data", (text) => { log += text; });
const failures = [];
const check = (name, ok) => { console.log(`${ok ? "ok  " : "FAIL"} ${name}`); if (!ok) failures.push(name); };
try {
  let health;
  for (let tries = 0; !health?.ok && tries < 60; tries += 1) { await wait(250); health = await fetch(`${site}/health`).catch(() => undefined); }
  check("the API answers", health?.ok);
  check("an installation code is shown", /Installation code: [A-Z0-9-]{14}/u.test(log));
  check("secrets are created in the data folder", existsSync(join(folder, "data/secrets.json")));
  const page = await fetch(site);
  const html = await page.text();
  check("the site is served", page.headers.get("content-type")?.startsWith("text/html") && html.includes('id="root"'));
  const script = await fetch(site + /\/assets\/[^"]+\.js/u.exec(html)?.[0], { headers: { "accept-encoding": "br" } });
  check("its files are compressed and kept by browsers", script.headers.get("content-encoding") === "br" && /immutable/u.test(script.headers.get("cache-control") ?? ""));
  check("a share address opens the site", (await (await fetch(`${site}/any-share-name`)).text()) === html);
  check("an unknown API address is an error", (await fetch(`${site}/v2/none`)).status === 404);
  check("nothing outside the site is served", (await (await fetch(`${site}/..%2fdata%2fsecrets.json`)).text()) === html);
} finally {
  program.kill();
  await wait(500);
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (failures.length) { console.error(log); process.exit(1); }
