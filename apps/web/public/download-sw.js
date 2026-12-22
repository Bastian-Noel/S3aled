/*
 * Streaming download worker (scope /__dl/). The page decrypts and verifies the file, then pushes plaintext
 * chunks through a MessagePort; this worker answers the navigation to /__dl/<id> with a streamed attachment,
 * so the browser writes to disk with constant memory instead of buffering a Blob.
 *
 * Backpressure: every chunk is acknowledged only once the response stream has room (pull), so the page
 * never runs ahead of the disk. Separate from sw.js on purpose: the PWA toggle unregisters that one.
 */
const PREFIX = "/__dl/";
const HIGH_WATER_BYTES = 8 * 1024 * 1024;
const pending = new Map();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  const data = event.data;
  // "ping" only exists to keep this worker alive while a long download waits (offline, resume back-off).
  if (!data || data.type !== "register" || !event.ports[0]) return;
  pending.set(String(data.id), {
    port: event.ports[0],
    fileName: String(data.fileName || "download"),
    mimeType: String(data.mimeType || "application/octet-stream"),
    sizeBytes: Number.isSafeInteger(data.sizeBytes) ? data.sizeBytes : undefined,
    registeredAt: Date.now(),
  });
  for (const [id, entry] of pending) if (Date.now() - entry.registeredAt > 60_000) pending.delete(id);
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(PREFIX)) return;
  const id = decodeURIComponent(url.pathname.slice(PREFIX.length));
  const entry = pending.get(id);
  if (!entry) {
    event.respondWith(new Response("Download link expired", { status: 404, headers: { "Content-Type": "text/plain" } }));
    return;
  }
  pending.delete(id);
  const { port } = entry;
  let ackOwed = false;
  const stream = new ReadableStream({
    start(controller) {
      port.onmessage = ({ data }) => {
        if (data.type === "chunk") {
          controller.enqueue(new Uint8Array(data.chunk));
          if (controller.desiredSize > 0) port.postMessage({ type: "ack" });
          else ackOwed = true;
        } else if (data.type === "close") {
          controller.close();
          port.close();
        } else if (data.type === "abort") {
          controller.error(new Error(String(data.reason || "Download aborted")));
          port.close();
        }
      };
    },
    pull() {
      if (ackOwed) {
        ackOwed = false;
        port.postMessage({ type: "ack" });
      }
    },
    cancel() {
      // The user cancelled the download in the browser UI.
      port.postMessage({ type: "cancel" });
    },
  }, new ByteLengthQueuingStrategy({ highWaterMark: HIGH_WATER_BYTES }));

  const headers = new Headers({
    "Content-Type": entry.mimeType,
    "Content-Disposition": attachment(entry.fileName),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  if (entry.sizeBytes !== undefined) headers.set("Content-Length", String(entry.sizeBytes));
  port.postMessage({ type: "started" });
  event.respondWith(new Response(stream, { headers }));
});

function attachment(name) {
  const clean = name.replace(/[\u0000-\u001f\u007f"\\]/g, "").trim() || "download";
  const ascii = clean.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\x20-\x7e]/g, "_");
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
