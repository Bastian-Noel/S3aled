import type { DownloadEnvironment, DownloadSink } from "@s3aled/download-client";

const WORKER_SCRIPT = "/download-sw.js";
/** main.tsx keeps registrations with this scope when it unregisters the PWA shell worker. */
const WORKER_SCOPE = "/__dl/";
const HANDSHAKE_TIMEOUT_MS = 10_000;
const KEEPALIVE_MS = 10_000;

function isWebKitOnly(): boolean {
  const agent = navigator.userAgent;
  const iOS = /iP(hone|ad|od)/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return iOS || (/Safari\//.test(agent) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|Edg\/|Firefox\//.test(agent));
}

export function detectDownloadEnvironment(): DownloadEnvironment {
  const agent = navigator.userAgent;
  const isIOS = /iP(hone|ad|od)/.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return {
    hasFilePicker: typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === "function",
    // Safari/iOS do not reliably save Service Worker streamed attachments: they keep the in-memory path.
    serviceWorkerStreaming: "serviceWorker" in navigator && window.isSecureContext && typeof MessageChannel !== "undefined"
      && typeof ReadableStream !== "undefined" && !isWebKitOnly(),
    isIOS,
  };
}

let registration: Promise<ServiceWorkerRegistration | null> | null = null;

async function activeWorker(): Promise<ServiceWorker> {
  // Registration fails in Firefox private browsing or when the file is not served: the caller falls back.
  registration ??= navigator.serviceWorker.register(WORKER_SCRIPT, { scope: WORKER_SCOPE }).catch(() => null);
  const current = await registration;
  const worker = current?.active ?? current?.waiting ?? current?.installing;
  if (!worker) throw new Error("STREAM_WORKER_UNAVAILABLE");
  if (worker.state === "activated") return worker;
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("STREAM_WORKER_UNAVAILABLE")), HANDSHAKE_TIMEOUT_MS);
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") { window.clearTimeout(timer); resolve(); }
      if (worker.state === "redundant") { window.clearTimeout(timer); reject(new Error("STREAM_WORKER_UNAVAILABLE")); }
    });
  });
  return worker;
}

/**
 * Opens a browser download fed chunk by chunk (constant memory). Resolves only once the worker answered the
 * download navigation, so a caller can fall back to the in-memory path BEFORE opening a counted download session.
 */
export async function createServiceWorkerDownloadSink(file: { fileName: string; mimeType: string; sizeBytes: number }): Promise<DownloadSink> {
  const worker = await activeWorker();
  const id = crypto.randomUUID();
  const channel = new MessageChannel();
  const port = channel.port1;
  const acks: Array<{ resolve(): void; reject(error: unknown): void }> = [];
  let cancelled: DOMException | null = null;
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => { started = resolve; });
  port.onmessage = ({ data }: MessageEvent<{ type: string }>) => {
    if (data.type === "started") started();
    else if (data.type === "ack") acks.shift()?.resolve();
    else if (data.type === "cancel") {
      cancelled = new DOMException("Download cancelled in the browser", "AbortError");
      for (const pending of acks.splice(0)) pending.reject(cancelled);
    }
  };
  worker.postMessage({ type: "register", id, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes }, [channel.port2]);

  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.setAttribute("aria-hidden", "true");
  frame.src = `${WORKER_SCOPE}${encodeURIComponent(id)}`;
  document.body.append(frame);
  const keepAlive = window.setInterval(() => worker.postMessage({ type: "ping" }), KEEPALIVE_MS);
  const cleanup = (delayMs: number) => {
    window.clearInterval(keepAlive);
    window.setTimeout(() => { frame.remove(); port.close(); }, delayMs);
  };

  let timer = 0;
  try {
    await Promise.race([
      startedPromise,
      new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error("STREAM_WORKER_UNAVAILABLE")), HANDSHAKE_TIMEOUT_MS); }),
    ]);
  } catch (error) {
    cleanup(0);
    throw error;
  } finally {
    window.clearTimeout(timer);
  }

  return {
    write(chunk) {
      if (cancelled) return Promise.reject(cancelled);
      // Copy: callers may reuse the underlying buffer, and the copy is transferred (not cloned) to the worker.
      const copy = chunk.slice();
      return new Promise<void>((resolve, reject) => {
        acks.push({ resolve, reject });
        port.postMessage({ type: "chunk", chunk: copy.buffer }, [copy.buffer]);
      });
    },
    close() {
      port.postMessage({ type: "close" });
      cleanup(30_000);
    },
    abort(reason) {
      // Erroring the response makes the browser mark the download as failed instead of saving a partial file.
      port.postMessage({ type: "abort", reason: reason instanceof Error ? reason.message : String(reason) });
      cleanup(1_000);
    },
  };
}
