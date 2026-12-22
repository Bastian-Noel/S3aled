/**
 * Serves the built site next to the API, so one program is enough: no separate web server to install or configure.
 * The list of files is read once at start; a path that is not in it can therefore never reach the disk.
 */
import { createReadStream, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};

interface WebFile { path: string; type: string; size: number; compressed?: { path: string; size: number } }

function readFiles(root: string, folder = ""): Map<string, WebFile> {
  const files = new Map<string, WebFile>();
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    const name = `${folder}/${entry.name}`;
    if (entry.isDirectory()) for (const [key, file] of readFiles(root, name)) files.set(key, file);
    else if (!entry.name.endsWith(".br")) files.set(name, { path: join(root, name), type: TYPES[extname(entry.name)] ?? "application/octet-stream", size: statSync(join(root, name)).size });
  }
  for (const [name, file] of files) {
    const path = `${join(root, name)}.br`;
    try { file.compressed ??= { path, size: statSync(path).size }; } catch { /* Not worth compressing. */ }
  }
  return files;
}

export function registerWebFiles(app: FastifyInstance, folder: string): void {
  const root = resolve(folder);
  const files = readFiles(root);
  if (!files.has("/index.html")) throw new Error(`WEB_ROOT has no index.html: ${root}`);
  const page = readFileSync(files.get("/index.html")!.path);

  const answer = (request: FastifyRequest, reply: FastifyReply) => {
    const path = decodePath(request.url);
    // Same-origin requests need a real Origin header, which « no-referrer » would replace with « null ».
    reply.header("referrer-policy", "strict-origin").header("x-frame-options", "DENY");
    const file = path === "/index.html" ? undefined : files.get(path);
    if (!file) {
      // A missing built file is an error; any other address is a page of the application.
      if (path.startsWith("/assets/")) return reply.code(404).type("text/plain").send("Not found");
      return reply.type("text/html; charset=utf-8").header("cache-control", "no-cache").send(page);
    }
    const compressed = file.compressed && /\bbr\b/u.test(String(request.headers["accept-encoding"] ?? "")) ? file.compressed : undefined;
    const served = compressed ?? file;
    if (compressed) reply.header("content-encoding", "br");
    // Built files carry a hash in their name: they never change. The others are checked at each visit.
    reply.type(file.type).header("vary", "accept-encoding").header("content-length", served.size)
      .header("cache-control", path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
    return request.method === "HEAD" ? reply.send() : reply.send(createReadStream(served.path));
  };
  app.get("/", answer);
  app.get("/*", (request, reply) => (/^\/v2(?:\/|$)/u.test(request.url) ? reply.callNotFound() : answer(request, reply)));
}

function decodePath(url: string): string {
  try { return decodeURIComponent(url.split(/[?#]/u)[0]!); } catch { return "/"; }
}
