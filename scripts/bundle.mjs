/**
 * Builds release/: the whole application in one folder that only needs Node.js to run, with nothing to install.
 *   node scripts/bundle.mjs   (after « pnpm build »)
 */
import { createRequire } from "node:module";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "release");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
// esbuild comes with Vite: no dependency of our own for one command.
const { build } = createRequire(createRequire(join(root, "apps/web/package.json")).resolve("vite"))("esbuild");

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
const { metafile } = await build({
  entryPoints: [join(root, "apps/api/src/server.ts")],
  outfile: join(out, "server.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  metafile: true,
  legalComments: "none",
  // Optional speed-up of the PostgreSQL client, never installed here.
  external: ["pg-native"],
  define: { "process.env.S3ALED_BUILD": JSON.stringify(version) },
  banner: { js: 'import { createRequire as nodeRequire } from "node:module";\nconst require = nodeRequire(import.meta.url);' },
});

cpSync(join(root, "apps/web/dist"), join(out, "web"), { recursive: true });
compress(join(out, "web"));
copyFileSync(join(root, "scripts/restore-backup.mjs"), join(out, "restore-backup.mjs"));
for (const file of ["LICENSE.md", "LICENSE-EXCEPTIONS.md"]) copyFileSync(join(root, file), join(out, file));
for (const file of readdirSync(join(root, "install/portable"))) copyFileSync(join(root, "install/portable", file), join(out, file));
writeFileSync(join(out, "THIRD-PARTY.txt"), licences(Object.keys(metafile.inputs)));
writeFileSync(join(out, "VERSION"), `${version}\n`);
console.log(`release/ is ready: S3aled ${version}, program ${Math.round(statSync(join(out, "server.mjs")).size / 1024)} KiB.`);

/** Compressed once here, so the server never spends time on it. */
function compress(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) compress(path);
    else if ([".js", ".css", ".svg", ".html"].includes(extname(entry.name))) {
      const source = readFileSync(path);
      const small = brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
      if (small.length < source.length * 0.9) writeFileSync(`${path}.br`, small);
    }
  }
}

/** The libraries inside the program and the site, with the licence each one asks to keep. */
function licences(inputs) {
  const folders = new Set(inputs.map((input) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(input)?.[1]).filter(Boolean).map((folder) => resolve(folder)));
  const web = createRequire(join(root, "apps/web/package.json"));
  for (const name of ["react", "react-dom", "qrcode.react"]) {
    let folder = dirname(web.resolve(name));
    while (!existsSync(join(folder, "package.json")) || !JSON.parse(readFileSync(join(folder, "package.json"), "utf8")).version) folder = dirname(folder);
    folders.add(folder);
  }
  return [...folders].map((folder) => {
    const about = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const file = readdirSync(folder).find((name) => /^licen[cs]e/iu.test(name));
    return { title: `${about.name} ${about.version} (${about.license ?? "see text"})`, text: file ? readFileSync(join(folder, file), "utf8").trim() : "" };
  }).sort((left, right) => left.title.localeCompare(right.title)).map(({ title, text }) => `${title}\n${"-".repeat(title.length)}\n${text}\n`).join("\n");
}
