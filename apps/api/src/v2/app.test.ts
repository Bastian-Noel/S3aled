import { hashOpaqueToken } from "@s3aled/auth";
import { describe, expect, it, vi } from "vitest";
import { loadServerConfig } from "@s3aled/config";
import { InMemoryV2Repository } from "@s3aled/db";
import type {
  CreditHoldV2,
  ObjectMetadata,
  ObjectStoragePort,
  PresignedUrl,
  StoredFileV2,
  StoredObject,
  UserV2,
} from "@s3aled/domain";
import { buildV2App } from "./app.js";
import { startFakeOidc } from "./fake-oidc.js";
import { totpCode } from "./two-factor.js";
import { SETTINGS_CATALOG } from "@s3aled/contracts";
import { runOrphanCleanup } from "./maintenance.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

describe("v2 backend", () => {
  it("keeps files it does not know while the installation is not finished", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness, false);
    const maintenance = { config: harness.config, repository: harness.repository, storage: harness.storage, now: () => new Date() };
    harness.storage.objects.set("v2/usr_other/fil_1/file", { sizeBytes: 10, lastModified: "2020-01-01T00:00:00.000Z" });
    const pending = async () => (await harness.app.inject({ method: "GET", url: "/v2/admin/settings", headers: authHeaders(auth) })).json().setupPending;
    const unknown = async () => (await harness.app.inject({ method: "POST", url: "/v2/admin/storage/test", headers: authHeaders(auth) })).json().unknownFiles;
    expect([await pending(), await unknown()]).toEqual([true, 1]);
    vi.spyOn(harness.storage, "listObjects").mockRejectedValueOnce(Object.assign(new Error("key AKIA refused"), { $metadata: { httpStatusCode: 403 } }));
    const refused = await harness.app.inject({ method: "POST", url: "/v2/admin/storage/test", headers: authHeaders(auth) });
    expect([refused.statusCode, refused.json().error.code, refused.body.includes("AKIA")]).toEqual([400, "STORAGE_ACCESS_DENIED", false]);
    expect(await runOrphanCleanup(maintenance)).toMatchObject({ enabled: false, orphanObjectsRemoved: 0 });
    expect((await harness.app.inject({ method: "POST", url: "/v2/admin/setup/complete", headers: authHeaders(auth) })).statusCode).toBe(200);
    expect([await pending(), await unknown()]).toEqual([false, 0]);
    expect(await runOrphanCleanup(maintenance)).toMatchObject({ enabled: true, orphanObjectsRemoved: 1 });
  });

  it("warns administrators once, at the chosen addresses, and keeps a read mark for each", async () => {
    const harness = await createHarness({ S3_ENDPOINT: "https://s3.test", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "a", S3_SECRET_ACCESS_KEY: "s", SMTP_HOST: "mail.test", SMTP_USER: "u", SMTP_PASS: "p", SMTP_EMAIL: "service@acme.test" });
    const auth = await bootstrapAndLogin(harness);
    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown) => harness.app.inject({ method, url, headers: authHeaders(auth), ...(payload ? { payload: payload as never } : {}) });
    const mails = async () => (await harness.repository.listRecords<{ kind: string; recipient: string; payload: { subject: string } }>("notification")).map(({ data }) => `${data.recipient}: ${data.payload.subject}`);
    const { settings } = (await call("GET", "/v2/admin/alerts")).json();
    const kinds = { ...settings.kinds, REPORT: { enabled: true, email: false, recipients: [] }, LIMIT_REQUEST: { enabled: true, email: true, recipients: ["quota@acme.test"] } };
    expect((await call("PUT", "/v2/admin/alerts/settings", { ...settings, recipients: ["pas une adresse"], kinds })).statusCode).toBe(400);
    expect((await call("PUT", "/v2/admin/alerts/settings", { ...settings, recipients: ["ops@acme.test"], kinds })).statusCode).toBe(200);

    const asked = await call("POST", "/v2/me/limit-requests", { kind: "STORAGE_QUOTA", requestedValue: 9 * 1024 ** 4, reason: "Un gros projet" });
    expect(asked.statusCode, asked.body).toBe(201);
    expect(await mails()).toEqual(["quota@acme.test: Admin demande une limite plus haute"]);
    expect((await call("GET", "/v2/admin/attention")).json()).toEqual({ unread: 1, sections: { requests: 1 } });
    expect((await call("POST", "/v2/admin/alerts/read", { section: "requests" })).json()).toMatchObject({ unread: 0, items: [{ kind: "LIMIT_REQUEST", read: true }] });
    // Answering closes it.
    await call("POST", `/v2/admin/limit-requests/${asked.json().request.id}/review`, { decision: "REJECTED", note: "Non" });
    expect((await call("GET", "/v2/admin/alerts")).json().items[0].resolvedAt).toBeTruthy();

    // A storage that stays full is one alert, mailed once within the interval, closed when there is room again.
    const routed = await call("PUT", "/v2/admin/storage-routing", { spread: "ORDER", order: ["main"], capacities: { main: 100 } });
    expect(routed.statusCode, routed.body).toBe(200);
    await harness.repository.putRecord("file", "fil_full_0001", { id: "fil_full_0001", ownerId: auth.userId, uploadId: "u", objectKey: "v2/x/fil_full_0001/a", name: "a", mimeType: "x/y", sourceSizeBytes: 90, storedSizeBytes: 90, encrypted: false, integrityMode: "none", status: "AVAILABLE", sourceKind: "ACCOUNT", createdAt: new Date().toISOString() }, { ownerId: auth.userId, status: "AVAILABLE" });
    for (let index = 0; index < 2; index += 1) { const done = await call("POST", "/v2/admin/alerts/check"); expect(done.statusCode, done.body).toBe(200); }
    const open = async () => (await call("GET", "/v2/admin/alerts")).json().items.filter((item: { resolvedAt?: string; event: boolean }) => !item.resolvedAt && !item.event).map((item: { kind: string }) => item.kind);
    expect(await open()).toEqual(["STORAGE_FILLING"]);
    expect((await mails()).filter((item) => item.includes("se remplit"))).toHaveLength(1);
    await call("PUT", "/v2/admin/storage-routing", { spread: "ORDER", order: ["main"], capacities: { main: 90 } });
    await call("POST", "/v2/admin/alerts/check");
    expect(await open()).toEqual(["STORAGE_FULL"]);
    await call("PUT", "/v2/admin/storage-routing", { spread: "ORDER", order: ["main"] });
    vi.spyOn(harness.storage, "listObjects").mockRejectedValueOnce(new Error("down"));
    await call("POST", "/v2/admin/alerts/check");
    expect(await open()).toEqual(["STORAGE_DOWN"]);
    await call("POST", "/v2/admin/alerts/check");
    expect(await open()).toEqual([]);
    expect((await call("GET", "/v2/admin/tracking")).json()).toMatchObject({ storages: [{ id: "main", usedBytes: 90, percent: null }], mail: { ready: true }, accounts: { active: 1, connected: 1 } });
    expect((await harness.app.inject({ method: "GET", url: "/v2/admin/tracking" })).statusCode).toBe(401);
    await harness.app.close();
  });

  it("locks what the server environment decides, until an own value is chosen", async () => {
    const harness = await createHarness({ APP_NAME: "Envois Acme", S3ALED__SECURITY__SESSION_TTL_HOURS: "12", S3ALED__security__maxLoginAttempts: "beaucoup", S3ALED__rien: "1", SMTP_HOST: "smtp.acme.test", SMTP_PORT: "465", SMTP_USER: "robot", SMTP_PASS: "secret-du-serveur", SMTP_EMAIL: "robot@acme.test", ALERT_EMAILS: "ops@acme.test; it@acme.test" });
    const auth = await bootstrapAndLogin(harness);
    const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown) => harness.app.inject({ method, url, headers: authHeaders(auth), ...(payload ? { payload: payload as never } : {}) });
    const settings = async () => (await call("GET", "/v2/admin/settings")).json().settings;
    const first = await settings();
    expect([first.branding.appName, first.security.sessionTtlHours]).toEqual(["Envois Acme", 12]);
    expect(first.smtp).toMatchObject({ enabled: true, host: "smtp.acme.test", tlsMode: "IMPLICIT", username: "robot", passwordConfigured: true });
    const view = await call("GET", "/v2/admin/environment");
    expect(view.body).not.toContain("secret-du-serveur");
    expect(view.body).not.toContain(harness.config.sessionSecret);
    expect(view.json().problems).toEqual(expect.arrayContaining([{ variable: "S3ALED__rien", reason: "UNKNOWN" }, { variable: "S3ALED__security__maxLoginAttempts", reason: "INVALID" }]));
    expect((await call("GET", "/v2/admin/alerts")).json().settings.recipients).toEqual(["ops@acme.test", "it@acme.test"]);

    // Saving the section changes the rest, not the locked value, and copies nothing of the server into the database.
    const renamed = await call("PUT", "/v2/admin/settings/branding", { ...first.branding, appName: "Autre" });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect((await settings()).branding.appName).toBe("Envois Acme");
    const stored = JSON.stringify(await harness.repository.getSetting("app"));
    expect(stored).not.toContain("Envois Acme");
    expect(stored).not.toContain("smtp.acme.test");
    const smtp = Object.fromEntries(Object.entries(first.smtp).filter(([key]) => !/Configured$|^secure$/u.test(key)));
    expect((await call("PUT", "/v2/admin/settings/smtp", smtp)).json().error.code).toBe("SETTING_FROM_ENVIRONMENT");

    expect((await call("PUT", "/v2/admin/environment/own", { lock: "inconnu", own: true })).statusCode).toBe(404);
    await call("PUT", "/v2/admin/environment/own", { lock: "branding.appName", own: true });
    await call("PUT", "/v2/admin/settings/branding", { ...first.branding, appName: "Mon nom" });
    expect((await settings()).branding.appName).toBe("Mon nom");
    expect((await call("PUT", "/v2/admin/environment/own", { lock: "branding.appName", own: false })).json().settings.branding.appName).toBe("Envois Acme");
    expect((await call("PUT", "/v2/admin/environment/own", { lock: "smtp", own: true })).json().settings.smtp).toMatchObject({ enabled: false, passwordConfigured: false });
    await harness.app.close();
  });

  it("exports the configuration as YAML and takes it back, secrets sealed", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "s3aled-config-"));
    const from = await createHarness({ LOCAL_STORAGE_ROOT: root });
    const auth = await bootstrapAndLogin(from);
    const post = (harness: typeof from, who: typeof auth, url: string, payload: unknown, method: "POST" | "PUT" = "POST") => harness.app.inject({ method, url, headers: authHeaders(who), payload: payload as never });
    const read = async (harness: typeof from, who: typeof auth) => (await harness.app.inject({ method: "GET", url: "/v2/admin/settings", headers: authHeaders(who) })).json().settings;
    const settings = await read(from, auth);
    expect((await post(from, auth, "/v2/admin/settings/branding", { ...settings.branding, appName: "Atelier: \"été\" #1" }, "PUT")).statusCode).toBe(200);
    const smtp = Object.fromEntries(Object.entries(settings.smtp).filter(([key]) => !/Configured$|^secure$/u.test(key)));
    const mail = await post(from, auth, "/v2/admin/settings/smtp", { ...smtp, enabled: true, host: "smtp.acme.test", username: "robot", authType: "PLAIN", fromEmail: "robot@acme.test", password: "mot-de-passe-smtp" }, "PUT");
    expect(mail.statusCode, mail.body).toBe(200);
    expect((await post(from, auth, "/v2/admin/storages/disque", { kind: "LOCAL", label: "Disque", folders: "PROFILE" }, "PUT")).statusCode).toBe(200);
    const sections = ["identity", "rules", "profiles", "pricing", "email", "storages", "access", "legal", "alerts"];
    const bare = (await post(from, auth, "/v2/admin/config/export", { sections })).json().content as string;
    const sealed = (await post(from, auth, "/v2/admin/config/export", { sections, password: "une phrase pour le fichier" })).json().content as string;
    expect(bare).toContain("Atelier");
    for (const text of [bare, sealed]) expect(text).not.toContain("mot-de-passe-smtp");
    expect((await post(from, auth, "/v2/admin/config/preview", { content: bare })).json().sections.map((item: { changes: number }) => item.changes)).toEqual(sections.map(() => 0));

    const other = await mkdtemp(path.join(tmpdir(), "s3aled-config-"));
    const to = await createHarness({ LOCAL_STORAGE_ROOT: other });
    const owner = await bootstrapAndLogin(to);
    expect((await post(to, owner, "/v2/admin/config/preview", { content: "s3aled: 1\nsections:\n  a: [" })).json().error.code).toBe("CONFIG_FILE_UNREADABLE");
    expect((await post(to, owner, "/v2/admin/config/preview", { content: "bonjour: 1" })).json().error.code).toBe("CONFIG_FILE_UNKNOWN");
    expect((await post(to, owner, "/v2/admin/config/import", { content: sealed, password: "une mauvaise phrase" })).json().error.code).toBe("CONFIG_PASSWORD_INVALID");
    expect((await post(to, owner, "/v2/admin/config/preview", { content: sealed })).json().sections.find((item: { id: string }) => item.id === "identity")).toMatchObject({ names: expect.arrayContaining(["branding.appName"]) });
    // One section alone, then everything.
    expect((await post(to, owner, "/v2/admin/config/import", { content: bare, sections: ["identity"] })).json()).toMatchObject({ applied: 4, problems: [] });
    expect((await read(to, owner)).smtp.enabled).toBe(false);
    const all = (await post(to, owner, "/v2/admin/config/import", { content: sealed, password: "une phrase pour le fichier" })).json();
    expect(all.problems).toEqual([]);
    const result = await read(to, owner);
    expect([result.branding.appName, result.smtp.host, result.smtp.passwordConfigured]).toEqual(["Atelier: \"été\" #1", "smtp.acme.test", true]);
    expect((await harnessStorages(to, owner)).storages.map((item: { id: string; folders?: string }) => [item.id, item.folders])).toContainEqual(["disque", "PROFILE"]);
    await Promise.all([from.app.close(), to.app.close()]);
  }, 20_000);

  it("sorts a server disk as asked, inside the allowed places, without naming the account in the address", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "s3aled-place-"));
    const harness = await createHarness({ LOCAL_STORAGE_ROOT: path.join(root, "base"), LOCAL_STORAGE_LOCATIONS: `nas=${path.join(root, "nas")}`, BACKUP_DIR: path.join(root, "nas", "copies"), S3_ENDPOINT: "https://s3.test", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "a", S3_SECRET_ACCESS_KEY: "s", API_ORIGIN: "http://api.test" });
    const owner = await bootstrapAndLogin(harness);
    const save = async (id: string, body: object) => { const answer = await harness.app.inject({ method: "PUT", url: `/v2/admin/storages/${id}`, headers: authHeaders(owner), payload: { kind: "LOCAL", label: id, ...body } }); return answer.statusCode === 200 ? "ok" : answer.json().error.code; };
    for (const folder of ["../ailleurs", "/etc", "a/../../b", "C:\\x", "."]) expect(await save("disk", { folder }), folder).toBe("VALIDATION_ERROR");
    expect(await save("disk", { location: "partout" })).toBe("STORAGE_LOCATION_UNKNOWN");
    expect(await save("disk", { location: "nas", folder: "copies" })).toBe("STORAGE_FOLDER_TAKEN");
    expect(await save("disk", { location: "nas", folder: "envois", folders: "PROFILE" })).toBe("ok");
    expect(await save("autre", { location: "nas", folder: "envois/dedans" })).toBe("STORAGE_FOLDER_TAKEN");
    await harness.app.inject({ method: "PUT", url: "/v2/admin/storage-routing", headers: authHeaders(owner), payload: { spread: "ORDER", order: ["disk", "main"] } });
    const upload = async (name: string) => {
      const quote = (await harness.app.inject({ method: "POST", url: "/v2/costs/estimate", headers: authHeaders(owner), payload: { files: [{ name, sizeBytes: 5, mimeType: "text/plain" }], expiryDays: 7, maxDownloads: 10 } })).json().estimate;
      return harness.app.inject({ method: "POST", url: "/v2/uploads", headers: authHeaders(owner), payload: { fileName: name, sizeBytes: 5, mimeType: "text/plain", integrityMode: "sha256", costEstimateId: quote.id, source: { kind: "ACCOUNT" } } });
    };
    const created = await upload("a.txt");
    expect(created.statusCode, created.body).toBe(201);
    const url = new URL(created.json().upload.uploadUrl ?? created.json().upload.url ?? created.body.match(/http:\/\/api\.test[^"]+/u)![0]);
    expect(Buffer.from(url.searchParams.get("k")!, "base64url").toString("latin1")).not.toContain("admin");
    expect((await harness.app.inject({ method: "PUT", url: `${url.pathname}${url.search}`, headers: { "content-type": "text/plain" }, payload: "hello" })).statusCode).toBe(200);
    const { readdir } = await import("node:fs/promises");
    expect((await readdir(path.join(root, "nas", "envois"), { recursive: true })).some((name) => /^v2[\\/][\w-]+[\\/]admin[\\/]fil_[^\\/]+[\\/]a\.txt$/u.test(name))).toBe(true);
    // The disk must keep more room than it has: this storage is passed over, then nothing is left.
    expect(await save("disk", { location: "nas", folder: "envois", folders: "PROFILE", keepFreeBytes: Number.MAX_SAFE_INTEGER })).toBe("ok");
    expect((await upload("b.txt")).statusCode).toBe(201);
    expect(harness.storage.lastPutObjectKey).toContain("b.txt");
    await harness.app.inject({ method: "PUT", url: "/v2/admin/storage-routing", headers: authHeaders(owner), payload: { spread: "ORDER", order: ["disk", "main"], disabled: ["main"] } });
    expect([(await upload("c.txt")).json().error.code, (await harness.app.inject({ method: "GET", url: "/v2/admin/attention", headers: authHeaders(owner) })).json().unread]).toEqual(["STORAGE_FULL", 1]);
    await harness.app.close();
  });

  it("tells administrators about accounts, rights and refused sign-ins, and puts news away", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) => harness.app.inject({ method, url, headers: authHeaders(auth), ...(payload ? { payload: payload as never } : {}) });
    type Item = { id: string; kind: string; title: string; message: string; read: boolean; event: boolean; resolvedAt?: string };
    const open = async () => ((await call("GET", "/v2/admin/alerts")).json().items as Item[]).filter((item) => !item.resolvedAt);
    // Nothing about the installation's own account.
    expect((await open()).map((item) => item.kind)).toEqual([]);
    const types = (await call("GET", "/v2/admin/account-types")).json().items as Array<{ id: string }>;
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const created = await call("POST", "/v2/admin/users", { username: "claire", displayName: "Claire Petit", email: "claire@acme.test", role: "USER", password: "Un-Mot-De-Passe-Long-42!", accountTypeId: types[0]!.id, initialCreditMicros: 0, accountExpiresAt: soon });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().user?.id ?? created.json().id;
    // The person who did it already knows.
    expect(await open()).toMatchObject([{ kind: "ACCOUNT_CREATED", title: "Nouveau compte : Claire Petit", read: true, event: true }]);
    expect((await call("PATCH", `/v2/admin/users/${id}`, { displayName: "Claire P." })).statusCode).toBe(200);
    expect(await open()).toHaveLength(1);
    const raised = await call("PATCH", `/v2/admin/users/${id}`, { role: "ADMIN" });
    expect(raised.statusCode, raised.body).toBe(200);
    await call("POST", "/v2/admin/alerts/check");
    expect((await open()).map((item) => item.kind).sort()).toEqual(["ACCOUNT_CREATED", "ACCOUNT_EXPIRING", "ADMIN_RIGHTS"]);

    const { settings } = (await call("GET", "/v2/admin/alerts")).json();
    // A file written before these alerts existed is still accepted, and changes none of them.
    const { ACCOUNT_CREATED: _created, LOGIN_BLOCKED: _blocked, ...older } = settings.kinds;
    const { expiringDays: _days, largeFileBytes: _bytes, ...rest } = settings;
    expect((await call("PUT", "/v2/admin/alerts/settings", { ...settings, expiringDays: 3 })).statusCode).toBe(200);
    const kept = await call("PUT", "/v2/admin/alerts/settings", { ...rest, kinds: older });
    expect([kept.statusCode, kept.json().settings.expiringDays, kept.json().settings.kinds.LOGIN_BLOCKED.enabled]).toEqual([200, 3, true]);
    await call("POST", "/v2/admin/alerts/check");
    expect((await open()).map((item) => item.kind)).not.toContain("ACCOUNT_EXPIRING");

    const attempts = (await call("GET", "/v2/admin/settings")).json().settings?.security?.maxLoginAttempts ?? 5;
    for (let index = 0; index < attempts; index += 1) await harness.app.inject({ method: "POST", url: "/v2/auth/login", payload: { username: "claire", password: "mauvais-mot-de-passe" } });
    const blocked = (await open()).find((item) => item.kind === "LOGIN_BLOCKED")!;
    expect(blocked).toMatchObject({ read: false, title: expect.stringContaining("Claire P.") });

    // News are put away; a problem that lasts is not.
    await call("PUT", "/v2/admin/alerts/settings", { ...settings, expiringDays: 14 });
    await call("POST", "/v2/admin/alerts/check");
    const now = await open();
    const closed = await call("POST", "/v2/admin/alerts/close", { ids: now.map((item) => item.id) });
    expect(closed.statusCode).toBe(200);
    expect((await open()).map((item) => item.kind)).toEqual(["ACCOUNT_EXPIRING"]);
    expect((await harness.app.inject({ method: "POST", url: "/v2/admin/alerts/close", payload: { ids: ["x"] } })).statusCode).toBe(401);
    await harness.app.close();
  });

  it("counts a period on the reader's own days, with the time just before", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const read = async (query: string) => harness.app.inject({ method: "GET", url: `/v2/admin/statistics${query}`, headers: authHeaders(auth) });
    const file = (id: string, daysAgo: number, bytes: number, extra = {}) => harness.repository.putRecord("file", id, { id, ownerId: auth.userId, uploadId: "u", objectKey: `v2/x/${id}/a`, name: "a.pdf", mimeType: "application/pdf", sourceSizeBytes: bytes, storedSizeBytes: bytes, encrypted: false, integrityMode: "none", status: "AVAILABLE", sourceKind: "ACCOUNT", createdAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), ...extra }, { ownerId: auth.userId, status: "AVAILABLE" });
    await file("fil_stat_1", 0, 100); await file("fil_stat_2", 3, 50, { mimeType: "image/png", name: "b.png", encrypted: true, sourceKind: "FILE_REQUEST" });
    await file("fil_stat_3", 9, 30); await file("fil_stat_4", 0, 999, { status: "PENDING" });
    const week = (await read("?days=7&offset=-120")).json();
    expect(week.measures.bytes).toMatchObject({ total: 150, previous: 30 });
    expect([week.starts.length, week.measures.bytes.values.at(-1), week.unit]).toEqual([7, 100, "day"]);
    expect(week.files.families).toEqual([{ label: "Documents", count: 1, bytes: 100 }, { label: "Images", count: 1, bytes: 50 }]);
    expect(week.files).toMatchObject({ encrypted: 1, storages: [{ count: 3, bytes: 180 }] });
    expect([week.hours.reduce((sum: number, value: number) => sum + value, 0), week.receiving.bytes, week.accounts.senders]).toEqual([2, 50, 1]);
    expect(JSON.stringify(week)).not.toContain("a.pdf");
    expect([(await read("?days=90")).json().starts.length, (await read("?days=365")).json().starts.length, (await read("")).json().starts.length]).toEqual([13, 12, 30]);
    expect((await read("?days=12")).statusCode).toBe(400);
    expect((await harness.app.inject({ method: "GET", url: "/v2/admin/statistics" })).statusCode).toBe(401);
    await harness.app.close();
  });

  it("publishes legal pages, blocks a reported link for good and never sees its key", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown, signed = true) =>
      harness.app.inject({ method, url, ...(signed ? { headers: authHeaders(auth) } : {}), ...(payload ? { payload: payload as never } : {}) });
    const legal = { publisher: "Acme", contactEmail: "contact@acme.test", contactText: "", reportsEnabled: true, privacyRequestsEnabled: true, pages: { notice: { published: true, text: "Acme SAS" }, privacy: { published: false, text: "BROUILLON" }, terms: { published: false, text: "" } } };
    expect((await call("PUT", "/v2/admin/legal", legal, false)).statusCode).toBe(401);
    expect((await call("PUT", "/v2/admin/legal", { ...legal, pages: { ...legal.pages, terms: { published: true, text: " " } } })).statusCode).toBe(400);
    expect((await call("PUT", "/v2/admin/legal", legal)).statusCode).toBe(200);
    const shown = await call("GET", "/v2/public/legal", undefined, false);
    expect([shown.json().pages, shown.body.includes("BROUILLON")]).toEqual([{ notice: "Acme SAS" }, false]);
    expect((await call("GET", "/v2/public/config", undefined, false)).json().legal).toEqual({ pages: ["notice"], contact: true, reports: true, privacyRequests: true });

    // Older bodies name no country: what is set stays. Live values are filled when the page is read.
    const placed = await call("PUT", "/v2/admin/legal", { ...legal, country: "BR", regions: ["BR", "EU", "BR"], answerDays: 15, pages: { ...legal.pages, notice: { published: true, text: "{{service}}, {{responsable}}, {{duree-journal}}, {{delai-reponse}}, {{sauvegardes}}, {{autre}}", model: "modèle interne" } } });
    expect([placed.statusCode, placed.json().regions]).toEqual([200, ["BR", "EU"]]);
    expect((await call("PUT", "/v2/admin/legal", { ...legal, regions: ["MARS"] })).statusCode).toBe(400);
    const facts = (await call("GET", "/v2/admin/legal/facts")).json();
    const filled = (await call("GET", "/v2/public/legal", undefined, false)).json();
    expect(filled.pages.notice).toBe(`${facts.values.service}, Acme, ${facts.values["duree-journal"]}, 15 jours, aucune sauvegarde automatique, {{autre}}`);
    expect(JSON.stringify(filled)).not.toContain("modèle interne");
    const exported = (await call("POST", "/v2/admin/config/export", { sections: ["legal"] })).json().content as string;
    expect(exported).toContain("country: BR"); expect(exported).toContain("answerDays: 15"); expect(exported).not.toContain("modèle interne");
    // A downloaded document remembers what it said, so that a later change can be told.
    expect((await call("POST", "/v2/admin/legal/documents", { id: "contract", region: "BR" }, false)).statusCode).toBe(401);
    expect((await call("GET", "/v2/admin/legal/facts", undefined, false)).statusCode).toBe(401);
    expect((await call("POST", "/v2/admin/legal/documents", { id: "contract", region: "BR" })).json().documents.contract).toMatchObject({ region: "BR", values: { responsable: "Acme" } });
    expect((await call("PUT", "/v2/admin/legal", { ...legal, publisher: "Acme et fils" })).json()).toMatchObject({ country: "BR", regions: ["BR", "EU"], answerDays: 15, pages: { notice: { model: "modèle interne" } } });
    const later = (await call("GET", "/v2/admin/legal/facts")).json();
    expect([later.documents.contract.values.responsable, later.values.responsable]).toEqual(["Acme", "Acme et fils"]);
    expect((await call("POST", "/v2/admin/config/import", { content: exported })).statusCode).toBe(200);
    expect((await call("GET", "/v2/admin/legal")).json()).toMatchObject({ publisher: "Acme", country: "BR", answerDays: 15 });

    const now = new Date().toISOString();
    const token = "lien-de-test-signale";
    const index = { ownerId: auth.userId, tokenHash: hashOpaqueToken(token, harness.config.tokenPepper), status: "ACTIVE", createdAt: now, updatedAt: now };
    await harness.repository.putRecord("file", "fil_blocked_1", { id: "fil_blocked_1", ownerId: auth.userId, uploadId: "u", objectKey: "users/bad", name: "bad.exe", mimeType: "x/y", sourceSizeBytes: 5, storedSizeBytes: 5, encrypted: false, integrityMode: "none", status: "AVAILABLE", sourceKind: "ACCOUNT", createdAt: now }, { ownerId: auth.userId, status: "AVAILABLE" });
    await harness.repository.putRecord("transfer", "trn_blocked_1", { id: "trn_blocked_1", ownerId: auth.userId, tokenHash: index.tokenHash, fileIds: ["fil_blocked_1"], label: "Titre privé", status: "ACTIVE", expiresAt: futureDate(5), maxDownloads: 5, downloadCount: 0, createdByGuest: false, deleteFilesOnDownloadLimit: true, deleteFilesOnExpiry: true, createdAt: now, updatedAt: now }, index);
    const report = { kind: "transfer", token, reason: "MALWARE", details: "Virus", shareLink: true };
    expect((await call("POST", "/v2/public/reports", { ...report, token: "inconnu" }, false)).statusCode).toBe(404);
    expect((await call("POST", "/v2/public/reports", report, false)).statusCode).toBe(201);
    expect((await call("POST", "/v2/public/reports", { ...report, shareLink: false }, false)).statusCode).toBe(201);
    expect(JSON.stringify(await harness.repository.listRecords("report"))).not.toContain(token);
    expect((await call("GET", "/v2/admin/reports", undefined, false)).statusCode).toBe(401);
    const listed = await call("GET", "/v2/admin/reports");
    expect(listed.body).not.toContain("Titre privé");
    const first = listed.json().items.find((item: { path?: string }) => item.path);
    expect([listed.json().items.length, first.path, first.link.files]).toEqual([2, `/${token}`, 1]);
    const decide = (decision: string) => call("POST", `/v2/admin/reports/${first.id}/decision`, { decision });
    const blocked = (await decide("BLOCK")).json().items;
    expect(blocked.map((item: { status: string; path?: string }) => [item.status, item.path])).toEqual([["BLOCKED", undefined], ["BLOCKED", undefined]]);
    const open = await call("GET", `/v2/public/transfers/${token}`, undefined, false);
    expect([open.statusCode, open.json().error.code]).toEqual([410, "LINK_BLOCKED"]);
    const again = await call("POST", "/v2/transfers", { fileIds: ["fil_blocked_1"], expiresAt: futureDate(3), maxDownloads: 1, security: {} });
    expect(again.json().error.code).toBe("LINK_BLOCKED");
    await decide("UNBLOCK");
    expect((await call("GET", `/v2/public/transfers/${token}`, undefined, false)).statusCode).toBe(200);
    await decide("DELETE_FILES");
    expect((await harness.repository.getRecord<StoredFileV2>("file", "fil_blocked_1"))?.data.status).toBe("DELETED");
    await harness.app.close();
  });

  it("answers the rights over personal data, with and without an account", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = authHeaders(auth)) =>
      harness.app.inject({ method, url, headers, ...(payload ? { payload: payload as never } : {}) });
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });
    const created = await call("POST", "/v2/admin/users", { username: "lea", displayName: "Léa Dupont", email: "lea@acme.test", password: "correct horse battery staple", forcePasswordChange: false });
    expect(created.statusCode, created.body).toBe(201);
    const userId = created.json().user.id as string;
    const login = await harness.app.inject({ method: "POST", url: "/v2/auth/login", payload: { username: "lea", password: "correct horse battery staple" } });
    const lea = authHeaders({ cookie: login.headers["set-cookie"] as string, csrf: login.json().csrfToken as string });

    const copy = await call("GET", "/v2/me/data-export", undefined, lea);
    expect([copy.statusCode, copy.json().account.email, copy.json().devices.length]).toEqual([200, "lea@acme.test", 1]);
    expect(copy.body).not.toMatch(/passwordHash|tokenHash|csrf/iu);
    const asked = await call("POST", "/v2/me/privacy-requests", { message: "Je pars" }, lea);
    expect([asked.statusCode, (await call("POST", "/v2/me/privacy-requests", {}, lea)).json().error.code]).toEqual([201, "PRIVACY_REQUEST_OPEN"]);
    const waiting = asked.json().items[0];
    expect(new Date(waiting.dueAt).getTime() - Date.now()).toBeLessThanOrEqual(30 * 86_400_000);
    expect((await call("POST", `/v2/admin/privacy-requests/${waiting.id}/decision`, { decision: "ACCEPT" }, lea)).statusCode).toBe(403);
    expect((await call("DELETE", `/v2/me/privacy-requests/${waiting.id}`)).statusCode).toBe(404);
    expect((await call("POST", `/v2/admin/privacy-requests/${waiting.id}/decision`, { decision: "REFUSE" })).json().error.code).toBe("PRIVACY_REASON_REQUIRED");
    const accepted = await call("POST", `/v2/admin/privacy-requests/${waiting.id}/decision`, { decision: "ACCEPT" });
    expect(accepted.statusCode, accepted.body).toBe(200);
    const left = JSON.stringify((await harness.repository.getRecord("user", userId))?.data);
    expect(left).not.toMatch(/lea@acme\.test|Dupont/u);
    expect((await call("GET", "/v2/auth/me", undefined, lea)).statusCode).toBe(401);

    const now = new Date().toISOString();
    const deposit = { id: "sub_1", requestId: "req_1", ownerId: auth.userId, tokenHash: "h", submitterName: "Paul Martin", submitterEmail: "Paul@Dehors.test", fileCount: 1, totalSizeBytes: 1, fileIds: ["fil_x"], state: "COMPLETED", createdAt: now, updatedAt: now, expiresAt: now };
    await harness.repository.putRecord("file_request_submission", "sub_1", deposit, { ownerId: auth.userId, status: "COMPLETED" });
    const anonymous = (url: string, payload: unknown) => call("POST", url, payload, {});
    const code = async () => {
      expect((await anonymous("/v2/public/privacy/code", { email: "paul@dehors.test" })).statusCode).toBe(202);
      const mails = await harness.repository.listRecords<{ recipient: string; payload: { accessCode?: string } }>("notification");
      return mails.find((mail) => mail.data.recipient === "paul@dehors.test" && mail.data.payload.accessCode)!.data.payload.accessCode!;
    };
    const first = await code();
    const wrong = first === "000000" ? "111111" : "000000";
    const ask = (kind: string, value: string) => anonymous("/v2/public/privacy/requests", { email: "paul@dehors.test", code: value, kind, message: "" });
    expect((await ask("ACCESS", wrong)).json().error.code).toBe("PRIVACY_CODE_INVALID");
    const seen = await ask("ACCESS", first);
    expect([seen.json().answered, seen.json().hasAccount, seen.json().found[0]]).toMatchObject([true, false, { kind: "DEPOSIT", name: "Paul Martin", with: "Admin" }]);
    expect((await ask("ACCESS", first)).statusCode).toBe(403);
    await harness.repository.deleteRecord("notification", (await harness.repository.listRecords("notification")).find((mail) => JSON.stringify(mail.data).includes(first))!.id);
    expect((await ask("ERASE", await code())).json().answered).toBe(false);
    const erase = (await call("GET", "/v2/admin/privacy-requests")).json().items.find((item: { kind: string }) => item.kind === "ERASE");
    expect(erase.found.length).toBeGreaterThan(0);
    await call("POST", `/v2/admin/privacy-requests/${erase.id}/decision`, { decision: "ACCEPT" });
    const after = (await harness.repository.getRecord("file_request_submission", "sub_1"))?.data;
    expect([JSON.stringify(after).includes("Paul"), (after as { fileIds: string[] }).fileIds]).toEqual([false, ["fil_x"]]);
    expect(JSON.stringify((await harness.repository.getRecord("privacy_request", erase.id))?.data)).not.toContain("dehors");
    await harness.app.close();
  });

  it("refuses a common rule that moves money and keeps the others", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const save = (payload: unknown[]) => harness.app.inject({ method: "PUT", url: "/v2/admin/settings/default-automations", headers: authHeaders(auth), payload: payload as never });
    const common = { id: "r1", label: "Règle", enabled: true, logic: "AND", conditions: [{ id: "c", type: "EVENT", event: "USER_CREATED" }], actions: [{ id: "a", type: "SEND_EMAIL", subject: "Bonjour", message: "Bienvenue" }] };
    const saved = await save([common]);
    expect([saved.statusCode, saved.json().settings.defaultAutomationRules]).toMatchObject([200, [{ id: "r1" }]]);
    for (const type of ["GRANT_WALLET_FUNDS", "SET_BUDGET_LIMIT"]) {
      const refused = await save([{ ...common, actions: [{ id: "a", type, valueMicros: 1_000_000 }] }]);
      expect([refused.statusCode, refused.json().error.code]).toEqual([400, "COMMON_RULE_MONEY_FORBIDDEN"]);
    }
    expect((await save([common, common])).statusCode).toBe(400);
  });

  it("creates the first account only with the code shown in the console, once", async () => {
    const harness = await createHarness();
    const create = (payload: Record<string, string>, remoteAddress = "10.0.0.1") =>
      harness.app.inject({ method: "POST", url: "/v2/auth/bootstrap", remoteAddress, payload: { username: "admin", displayName: "Admin", password: "correct horse battery staple", ...payload } });
    expect(harness.installCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/u);
    expect((await create({})).statusCode).toBe(400);
    const wrong = await create({ installCode: "AAAA-AAAA-AAAA" });
    expect([wrong.statusCode, wrong.json().error.code]).toEqual([403, "INSTALL_CODE_INVALID"]);
    // Guessing is slowed down per address; it does not lock the owner out.
    let last = wrong;
    for (let index = 0; index < 20 && last.statusCode === 403; index += 1) last = await create({ installCode: "AAAA-AAAA-AAAA" });
    expect(last.statusCode).toBe(429);
    // A refused password does not burn the code.
    expect((await create({ installCode: harness.installCode, password: "short" }, "10.0.0.2")).statusCode).toBe(400);
    expect((await create({ installCode: harness.installCode.toLowerCase().replaceAll("-", " ") }, "10.0.0.2")).statusCode).toBe(201);
    expect((await create({ installCode: harness.installCode, username: "second" }, "10.0.0.2")).statusCode).toBe(409);
    await harness.app.close();
  });

  it("lets the administrator type the regional server of OCI Email Delivery", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const { items } = (await harness.app.inject({ method: "GET", url: "/v2/admin/email/providers", headers: authHeaders(auth) })).json();
    const mode = items.find((item: { id: string }) => item.id === "oracle-oci").modes.find((item: { id: string }) => item.id === "smtp");
    const fields = mode.form.sections.flatMap((section: { fields: Array<{ key: string; readOnly?: boolean }> }) => section.fields);
    expect(fields.find((field: { key: string }) => field.key === "host").readOnly).toBeFalsy();
    expect(mode.defaults).toMatchObject({ host: "", port: 587, tlsMode: "STARTTLS" });
    const { settings } = (await harness.app.inject({ method: "GET", url: "/v2/admin/settings", headers: authHeaders(auth) })).json();
    const saved = await harness.app.inject({
      method: "PUT", url: "/v2/admin/settings/smtp", headers: authHeaders(auth),
      payload: { ...settings.smtp, providerId: "oracle-oci", modeId: "smtp", authType: "PLAIN", host: "smtp.email.eu-marseille-1.oci.oraclecloud.com", port: 587, tlsMode: "STARTTLS", secure: false, requireTls: true, username: `ocid1.user.oc1..${"a".repeat(60)}@ocid1.tenancy.oc1..${"b".repeat(60)}.xy.com`, fromEmail: "envoi@example.com" },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().settings.smtp.host).toBe("smtp.email.eu-marseille-1.oci.oraclecloud.com");
    await harness.app.close();
  });

  it("keeps development quick access disabled unless DEV_MODE is enabled", async () => {
    const harness = await createHarness();
    const publicConfig = await harness.app.inject({
      method: "GET",
      url: "/v2/public/config",
    });
    expect(publicConfig.statusCode).toBe(200);
    expect(publicConfig.headers["content-security-policy"]).toContain(
      "frame-ancestors 'none'",
    );
    expect(publicConfig.headers["x-content-type-options"]).toBe("nosniff");
    expect(publicConfig.headers["cache-control"]).toBe("no-store");
    expect(publicConfig.json().developmentAccess).toEqual({ enabled: false });
    expect(
      (
        await harness.app.inject({
          method: "POST",
          url: "/v2/auth/dev-login",
          payload: { role: "SUPERADMIN" },
        })
      ).statusCode,
    ).toBe(404);
    await harness.app.close();
  });

  it("uses classic login accounts for configurable development quick access", async () => {
    const initialUserPassword = "Initial local user password 2026!";
    const changedUserPassword = "Changed local user password 2026!";
    const harness = await createHarness({
      DEV_MODE: "true",
      DEV_SUPERADMIN_USERNAME: "local-root",
      DEV_SUPERADMIN_PASSWORD: "Initial local root password 2026!",
      DEV_USER_USERNAME: "local-user",
      DEV_USER_PASSWORD: initialUserPassword,
    });
    const publicConfig = await harness.app.inject({
      method: "GET",
      url: "/v2/public/config",
    });
    expect(publicConfig.statusCode).toBe(200);
    expect(publicConfig.json().bootstrapRequired).toBe(false);
    expect(publicConfig.json().developmentAccess).toMatchObject({
      enabled: true,
      warning: expect.any(String),
      accounts: {
        superadmin: { username: "local-root" },
        user: { username: "local-user", password: initialUserPassword },
      },
    });

    const rootLogin = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "local-root",
        password: "Initial local root password 2026!",
      },
    });
    expect(rootLogin.statusCode, rootLogin.body).toBe(200);
    expect(rootLogin.json().user.role).toBe("SUPERADMIN");
    expect(rootLogin.json().user).not.toHaveProperty("developmentPassword");

    const userLogin = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: { username: "local-user", password: initialUserPassword },
    });
    expect(userLogin.statusCode, userLogin.body).toBe(200);
    expect(userLogin.json().user.role).toBe("USER");
    expect(userLogin.json().user).not.toHaveProperty("developmentPassword");
    const changed = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/change-password",
      headers: authHeaders({
        cookie: userLogin.headers["set-cookie"] as string,
        csrf: userLogin.json().csrfToken as string,
      }),
      payload: {
        currentPassword: initialUserPassword,
        newPassword: changedUserPassword,
      },
    });
    expect(changed.statusCode, changed.body).toBe(204);

    const refreshedConfig = await harness.app.inject({
      method: "GET",
      url: "/v2/public/config",
    });
    expect(
      refreshedConfig.json().developmentAccess.accounts.user.password,
    ).toBe(changedUserPassword);
    expect(
      (
        await harness.app.inject({
          method: "POST",
          url: "/v2/auth/login",
          payload: { username: "local-user", password: initialUserPassword },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await harness.app.inject({
          method: "POST",
          url: "/v2/auth/login",
          payload: { username: "local-user", password: changedUserPassword },
        })
      ).statusCode,
    ).toBe(200);
    await harness.app.close();
  });

  it("persists PWA, branding media and SMTP secrets without exposing the secret", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const pwa = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/pwa",
      headers: authHeaders(auth),
      payload: {
        enabled: true,
        appName: "S3aled installé",
        shortName: "S3aled Test",
        description: "Installable transfer app",
        display: "standalone",
        orientation: "any",
        backgroundColor: "#112233",
        themeColor: "#334455",
        iconSource: "LOGO",
        iconUrl: null,
        installPromptEnabled: true,
        offlineShellEnabled: true,
      },
    });
    expect(pwa.statusCode, pwa.body).toBe(200);
    expect(pwa.json().settings.pwa.enabled).toBe(true);
    const manifest = await harness.app.inject({
      method: "GET",
      url: "/v2/public/pwa/manifest.webmanifest?appOrigin=https%3A%2F%2Ffiles.example.test",
    });
    expect(manifest.statusCode).toBe(200);
    expect(manifest.json().short_name).toBe("S3aled Test");
    expect(manifest.json().name).toBe("S3aled installé");
    expect(manifest.json().background_color).toBe("#112233");
    expect(manifest.json().theme_color).toBe("#334455");
    expect(manifest.json().start_url).toBe("https://files.example.test/");

    const webp = "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
    const asset = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/branding/assets/logo",
      headers: authHeaders(auth),
      payload: { mime: "image/webp", data: webp },
    });
    expect(asset.statusCode, asset.body).toBe(200);
    const publicAsset = await harness.app.inject({
      method: "GET",
      url: "/v2/public/branding/assets/logo",
    });
    expect(publicAsset.statusCode).toBe(200);
    expect(publicAsset.headers["content-type"]).toContain("image/webp");
    const rejectedSvg = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/branding/assets/logo",
      headers: authHeaders(auth),
      payload: {
        mime: "image/svg+xml",
        data: Buffer.from("<svg/>").toString("base64"),
      },
    });
    expect(rejectedSvg.statusCode).toBe(400);

    const smtp = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/smtp",
      headers: authHeaders(auth),
      payload: {
        enabled: false,
        host: "smtp.example.test",
        port: 587,
        secure: false,
        username: "mailer",
        password: "smtp-secret-value",
        fromName: "S3aled",
        fromEmail: "sender@example.test",
        pool: true,
        maxConnections: 3,
        connectionTimeoutMs: 8000,
      },
    });
    expect(smtp.statusCode, smtp.body).toBe(200);
    expect(smtp.json().settings.smtp.passwordConfigured).toBe(true);
    expect(JSON.stringify(smtp.json())).not.toContain("smtp-secret-value");
    const secret = await harness.repository.getSetting<{ encrypted: string }>(
      "connector:smtp:secret",
    );
    expect(secret?.encrypted).toBeTruthy();
    expect(secret?.encrypted).not.toContain("smtp-secret-value");
    const providers = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/email/providers",
      headers: authHeaders(auth),
    });
    expect(providers.statusCode, providers.body).toBe(200);
    const manual = providers
      .json()
      .items.find((provider: { id: string }) => provider.id === "custom-smtp");
    expect(manual.label).toBe("Serveur SMTP manuel");
    expect(
      manual.modes[0].form.sections.some(
        (section: { id: string }) => section.id === "connection",
      ),
    ).toBe(true);
    const stalwart = providers
      .json()
      .items.find((provider: { id: string }) => provider.id === "stalwart");
    expect(
      stalwart.modes.find((mode: { id: string }) => mode.id === "jmap"),
    ).toMatchObject({
      implemented: true,
      transport: "JMAP",
      recommended: true,
    });
    expect(
      providers
        .json()
        .items.find((provider: { id: string }) => provider.id === "mailu")
        .modes[0].label,
    ).toBe("Configuration rapide SMTP");
    expect(
      providers
        .json()
        .items.find((provider: { id: string }) => provider.id === "mailcow")
        .modes[0].label,
    ).toBe("Configuration rapide SMTP");
    expect(providers.json().items.length).toBeGreaterThan(20);
    const jmap = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/smtp",
      headers: authHeaders(auth),
      payload: {
        enabled: false,
        providerId: "stalwart",
        modeId: "jmap",
        transport: "JMAP",
        host: "https://mail.example.test",
        port: 443,
        secure: true,
        tlsMode: "IMPLICIT",
        requireTls: true,
        rejectUnauthorized: true,
        allowPrivateNetwork: false,
        authType: "PLAIN",
        username: "mailer@example.test",
        fromName: "S3aled",
        fromEmail: "mailer@example.test",
        replyTo: "",
        clientHostname: "",
        pool: false,
        maxConnections: 1,
        maxMessagesPerConnection: 100,
        connectionTimeoutMs: 8000,
      },
    });
    expect(jmap.statusCode, jmap.body).toBe(200);
    expect(jmap.json().settings.smtp).toMatchObject({
      providerId: "stalwart",
      modeId: "jmap",
      transport: "JMAP",
    });
    await harness.app.close();
  });

  it("rotates the session CSRF token after a client reload", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const rotated = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/csrf",
      headers: { cookie: auth.cookie },
    });
    expect(rotated.statusCode, rotated.body).toBe(200);
    const csrf = rotated.json().csrfToken as string;
    expect(csrf).not.toBe(auth.csrf);

    const staleMutation = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/logout",
      headers: authHeaders(auth),
    });
    expect(staleMutation.statusCode).toBe(403);
    expect(staleMutation.json().error.code).toBe("CSRF_INVALID");

    const freshMutation = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/logout",
      headers: { cookie: auth.cookie, "x-csrf-token": csrf },
    });
    expect(freshMutation.statusCode).toBe(204);
    await harness.app.close();
  });

  it("lets an authenticated user update a display name and optional email", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const updated = await harness.app.inject({
      method: "PUT",
      url: "/v2/me/profile",
      headers: authHeaders(auth),
      payload: {
        displayName: "Responsable transferts",
        email: "ops@example.test",
      },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json().user.displayName).toBe("Responsable transferts");
    expect(updated.json().user.email).toBe("ops@example.test");

    const cleared = await harness.app.inject({
      method: "PUT",
      url: "/v2/me/profile",
      headers: authHeaders(auth),
      payload: { displayName: "Responsable transferts", email: null },
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json().user.email).toBeUndefined();
    await harness.app.close();
  });

  it("lets a superadmin add and clear per-user limit overrides", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const overridden = await harness.app.inject({
      method: "PATCH",
      url: `/v2/admin/users/${auth.userId}`,
      headers: authHeaders(auth),
      payload: { limits: { storageQuotaBytes: 2 * 1024 ** 3 } },
    });
    expect(overridden.statusCode, overridden.body).toBe(200);
    expect(overridden.json().user.limits.storageQuotaBytes).toBe(2 * 1024 ** 3);

    const cleared = await harness.app.inject({
      method: "PATCH",
      url: `/v2/admin/users/${auth.userId}`,
      headers: authHeaders(auth),
      payload: { clearLimitOverrides: ["storageQuotaBytes"] },
    });
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json().user.limits.storageQuotaBytes).toBe(1_024 * 1024 ** 3);
    await harness.app.close();
  });

  it("separates superadmin configuration from delegated admin monitoring", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "operator",
        displayName: "Operator",
        role: "ADMIN",
        password: "correct horse battery staple",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().user.role).toBe("ADMIN");
    const login = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "operator",
        password: "correct horse battery staple",
      },
    });
    const operator = {
      cookie: login.headers["set-cookie"] as string,
      csrf: login.json().csrfToken as string,
    };
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/v2/admin/dashboard",
          headers: authHeaders(operator),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/v2/admin/settings",
          headers: authHeaders(operator),
        })
      ).statusCode,
    ).toBe(403);
    await harness.app.close();
  });

  it("exposes effective UI decisions and still enforces the same global block on the route", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const before = await harness.app.inject({
      method: "GET",
      url: "/v2/me/interface-config",
      headers: authHeaders(auth),
    });
    expect(before.statusCode).toBe(200);
    expect(before.json().capabilities.upload.allowed).toBe(true);

    const current = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(auth),
      })
    ).json().settings;
    const disabled = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/features",
      headers: authHeaders(auth),
      payload: { ...current.featureFlags, uploadsEnabled: false },
    });
    expect(disabled.statusCode, disabled.body).toBe(200);
    const effective = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/me/interface-config",
        headers: authHeaders(auth),
      })
    ).json();
    expect(effective.capabilities.upload).toEqual({
      allowed: false,
      reasonCode: "FEATURE_DISABLED",
      source: "GLOBAL",
    });
    const blocked = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "safe.txt",
        sizeBytes: 1,
        mimeType: "text/plain",
        integrityMode: "sha256",
        source: { kind: "ACCOUNT" },
      },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("FEATURE_DISABLED");
    await harness.app.close();
  });

  it("routes each upload to one storage and keeps every later operation on it", async () => {
    const second = new FakeStorage();
    const harness = await createHarness({}, new Map([["second", second]]));
    await harness.repository.putSetting("connector:storage:config", { provider: "CUSTOM", endpoint: "https://main.example", bucket: "main", region: "auto", forcePathStyle: true, updatedAt: "" });
    await harness.repository.putSetting("connector:storage:connectors", [
      { id: "second", label: "Second", kind: "S3", endpoint: "https://second.example", bucket: "b", createdAt: futureDate(0), updatedAt: futureDate(0) },
    ]);
    const owner = await bootstrapAndLogin(harness);
    const routing = (body: object) => harness.app.inject({ method: "PUT", url: "/v2/admin/storage-routing", headers: authHeaders(owner), payload: { spread: "ORDER", order: ["main"], ...body } });
    const rule = (field: string, value: string, target: string) => ({ id: `${field}-${target}`, label: field, enabled: true, match: "ALL", conditions: [{ field, values: [value] }], targets: [target], spread: "ORDER", fallback: "REFUSE" });
    const upload = async (name: string) => {
      const quote = (await harness.app.inject({ method: "POST", url: "/v2/costs/estimate", headers: authHeaders(owner), payload: { files: [{ name, sizeBytes: 50, mimeType: "application/octet-stream" }], expiryDays: 7, maxDownloads: 10 } })).json().estimate;
      return harness.app.inject({ method: "POST", url: "/v2/uploads", headers: authHeaders(owner), payload: { fileName: name, sizeBytes: 50, mimeType: "application/octet-stream", integrityMode: "sha256", costEstimateId: quote.id, source: { kind: "ACCOUNT" } } });
    };

    // Policy: preference for "second".
    expect((await routing({ order: ["second", "main"] })).statusCode).toBe(200);
    const onSecond = await upload("b.bin");
    expect(onSecond.statusCode, onSecond.body).toBe(201);
    expect(second.lastPutObjectKey).toContain("b.bin");
    expect(harness.storage.lastPutObjectKey).toBe("");
    second.objects.set(second.lastPutObjectKey!, { sizeBytes: 50 });
    const completed = await harness.app.inject({ method: "POST", url: `/v2/uploads/${onSecond.json().upload.id}/complete`, headers: authHeaders(owner), payload: { integrity: { sha256: "d".repeat(64) } } });
    expect(completed.statusCode, completed.body).toBe(200);
    const fileId = completed.json().file.id as string;
    expect((await harness.repository.getRecord<{ storageId?: string }>("file", fileId))?.data.storageId).toBe("second");

    // A storage that still holds files cannot be removed.
    const refused = await harness.app.inject({ method: "DELETE", url: "/v2/admin/storages/second", headers: authHeaders(owner) });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe("STORAGE_IN_USE");

    // The first true rule wins, then the general order.
    const me = (await harness.repository.listRecords<{ id: string; username: string; accountTypeId: string }>("user")).find((record) => record.data.username === "admin")!.data;
    expect((await routing({ order: ["second", "main"], rules: [rule("ACCOUNT", me.id, "main"), rule("PROFILE", me.accountTypeId, "second")] })).statusCode).toBe(200);
    await upload("a.bin");
    expect(harness.storage.lastPutObjectKey).toContain("a.bin");

    // A forced storage that is disabled is an explicit error, never a silent fallback.
    expect((await routing({ order: ["main", "second"], disabled: ["second"], rules: [rule("ACCOUNT", me.id, "second")] })).statusCode).toBe(200);
    const blocked = await upload("c.bin");
    expect(blocked.statusCode).toBe(503);
    expect(blocked.json().error.code).toBe("STORAGE_UNAVAILABLE");

    // Deleting the file removes the object from "second" only.
    const removed = await harness.app.inject({ method: "DELETE", url: `/v2/files/${fileId}`, headers: authHeaders(owner) });
    expect(removed.statusCode).toBeLessThan(300);
    expect(second.objects.size).toBe(0);
    await harness.app.close();
  });

  it("spreads uploads by rules, keeps one storage at least and lets the principal move", async () => {
    const harness = await createHarness({}, new Map([["second", new FakeStorage()], ["third", new FakeStorage()]]));
    await harness.repository.putSetting("connector:storage:config", { provider: "CUSTOM", endpoint: "https://main.example", bucket: "main", region: "auto", forcePathStyle: true, updatedAt: "" });
    const s3 = (id: string) => ({ id, label: id, kind: "S3", endpoint: `https://${id}.example`, bucket: id, createdAt: "", updatedAt: "" });
    await harness.repository.putSetting("connector:storage:connectors", [s3("second"), s3("third")]);
    // Assignments saved by a former version still apply, as rules.
    const owner = await bootstrapAndLogin(harness);
    await harness.repository.putSetting("connector:storage:routing", { mode: "PREFERENCE", order: ["main", "second", "third"], disabled: [], profiles: {}, users: { [owner.userId]: "third" } });
    const api = async (method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) => {
      const response = await harness.app.inject({ method, url, headers: authHeaders(owner), ...(payload ? { payload } : {}) });
      return { status: response.statusCode, body: response.json() };
    };
    const goes = async (file: object = {}) => {
      const { status, body } = await api("POST", "/v2/admin/storage-routing/test", { userId: owner.userId, sizeBytes: 100, fileName: "a.txt", mimeType: "text/plain", ...file });
      return status === 200 ? body.storageId : body.error.code;
    };
    const route = async (body: object) => expect((await api("PUT", "/v2/admin/storage-routing", { spread: "ORDER", order: ["main", "second", "third"], ...body })).status).toBe(200);
    const rule = (conditions: object[], extra: object = {}) => ({ id: "r", label: "Règle", enabled: true, match: "ALL", conditions, targets: ["second"], spread: "ORDER", fallback: "NEXT", ...extra });
    expect(await goes()).toBe("third");

    // Each kind of condition, alone, together, or reversed.
    await route({ rules: [rule([{ field: "SIZE", compare: "MIN", bytes: 1_000 }, { field: "FILE_TYPE", values: ["video", ".zip"] }])] });
    expect([await goes(), await goes({ sizeBytes: 5_000 }), await goes({ sizeBytes: 5_000, mimeType: "video/mp4" }), await goes({ sizeBytes: 5_000, fileName: "x.ZIP" })]).toEqual(["main", "main", "second", "second"]);
    await route({ rules: [rule([{ field: "ENCRYPTED" }, { field: "SOURCE", values: ["GUEST_PASS"] }], { match: "ANY" })] });
    expect([await goes(), await goes({ encrypted: true }), await goes({ source: "GUEST_PASS" })]).toEqual(["main", "second", "second"]);
    await route({ rules: [rule([{ field: "ACCOUNT", values: [owner.userId], not: true }])] });
    expect(await goes()).toBe("main");
    await route({ rules: [rule([], { enabled: false }), rule([], { targets: ["third"] })] });
    expect(await goes()).toBe("third");

    // A paused target: carry on, or refuse, as the rule says.
    await route({ disabled: ["second"], rules: [rule([])] });
    expect(await goes()).toBe("main");
    await route({ disabled: ["second"], rules: [rule([], { fallback: "REFUSE" })] });
    expect(await goes()).toBe("STORAGE_UNAVAILABLE");

    // Room left: a full storage is passed over, a full service refuses.
    const now = futureDate(0);
    await harness.repository.putRecord("file", "fil_big", { id: "fil_big", ownerId: owner.userId, status: "READY", storedSizeBytes: 900, sourceSizeBytes: 900, objectKey: "k" }, { ownerId: owner.userId, status: "READY", createdAt: now, updatedAt: now });
    await route({ capacities: { main: 950 } });
    expect([await goes({ sizeBytes: 50 }), await goes({ sizeBytes: 51 })]).toEqual(["main", "second"]);
    await route({ totalCapacityBytes: 950 });
    expect(await goes({ sizeBytes: 51 })).toBe("STORAGE_FULL");
    await route({ spread: "LEAST_FILLED" });
    expect(await goes()).toBe("second");
    await harness.repository.putRecord("file", "fil_two", { id: "fil_two", ownerId: owner.userId, status: "READY", storageId: "second", storedSizeBytes: 200, sourceSizeBytes: 200, objectKey: "k2" }, { ownerId: owner.userId, status: "READY", createdAt: now, updatedAt: now });
    await route({ spread: "PROPORTIONAL", disabled: ["third"], weights: { main: 9, second: 1 } });
    expect(await goes()).toBe("main");
    expect((await api("PUT", "/v2/admin/storage-routing", { spread: "ORDER", order: ["main"], rules: [rule([], { targets: ["nowhere"] })] })).body.error.code).toBe("STORAGE_UNKNOWN");

    // Uploads opened together are placed one after the other: each sees the room the others have taken.
    await route({ spread: "LEAST_FILLED", capacities: { main: 1_100, second: 400, third: 200 } });
    const names = Array.from({ length: 12 }, (_, index) => `t${index}.txt`);
    const quotes = await Promise.all(names.map(async (name) => (await api("POST", "/v2/costs/estimate", { files: [{ name, sizeBytes: 90, mimeType: "text/plain" }], expiryDays: 7, maxDownloads: 10 })).body.estimate.id));
    const together = await Promise.all(names.map((fileName, index) => api("POST", "/v2/uploads", { fileName, sizeBytes: 90, mimeType: "text/plain", integrityMode: "sha256", costEstimateId: quotes[index], source: { kind: "ACCOUNT" } })));
    const placed = (await harness.repository.listRecords<{ storageId?: string }>("upload")).map(({ data }) => data.storageId ?? "main");
    expect([together.filter(({ status }) => status < 300).length, ...["main", "second", "third"].map((id) => placed.filter((item) => item === id).length)]).toEqual([6, 2, 2, 2]);
    for (const { id } of await harness.repository.listRecords("upload")) await harness.repository.deleteRecord("upload", id);

    // Removal: never the principal, never one a rule or a file needs, never the last.
    const remove = async (id: string) => { const { status, body } = await api("DELETE", `/v2/admin/storages/${id}`); return status === 200 ? "ok" : body.error.code; };
    await route({ order: ["third", "main", "second"], rules: [rule([], { targets: ["main"] })] });
    expect([await remove("third"), await remove("main"), await remove("second")]).toEqual(["STORAGE_PRIMARY", "STORAGE_IN_USE", "STORAGE_IN_USE"]);
    for (const id of ["fil_big", "fil_two"]) await harness.repository.deleteRecord("file", id);
    expect(await remove("main")).toBe("STORAGE_ASSIGNED");
    await harness.app.close();
  });

  it("starts from the server disk alone, as the principal storage", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "s3aled-first-"));
    const harness = await createHarness({ LOCAL_STORAGE_ROOT: root }, new Map());
    const owner = await bootstrapAndLogin(harness);
    const put = async (id: string, payload: object) => (await harness.app.inject({ method: "PUT", url: `/v2/admin/storages/${id}`, headers: authHeaders(owner), payload })).json();
    const saved = await put("main", { kind: "LOCAL", label: "Disque" });
    expect(saved.storages).toMatchObject([{ id: "main", kind: "LOCAL", label: "Disque", connected: true }]);
    const last = await harness.app.inject({ method: "DELETE", url: "/v2/admin/storages/main", headers: authHeaders(owner) });
    expect(last.json().error.code).toBe("STORAGE_LAST");
    // Once another one is the principal, the first can go and stays gone.
    await put("disk-2", { kind: "LOCAL", label: "Disque 2" });
    await harness.app.inject({ method: "PUT", url: "/v2/admin/storage-routing", headers: authHeaders(owner), payload: { spread: "ORDER", order: ["disk-2", "main"] } });
    const removed = await harness.app.inject({ method: "DELETE", url: "/v2/admin/storages/main", headers: authHeaders(owner) });
    expect(removed.json().storages.map((item: { id: string }) => item.id)).toEqual(["disk-2"]);
    await harness.app.close();
    await rm(root, { recursive: true, force: true });
  });

  it("stores, resumes and serves files on a local storage through signed URLs", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "s3aled-local-"));
    const harness = await createHarness({ LOCAL_STORAGE_ROOT: root, API_ORIGIN: "http://api.test" });
    try {
      const owner = await bootstrapAndLogin(harness);
      const created = await harness.app.inject({ method: "PUT", url: "/v2/admin/storages/disk", headers: authHeaders(owner), payload: { kind: "LOCAL", label: "Disque" } });
      expect(created.statusCode, created.body).toBe(200);
      expect((await harness.app.inject({ method: "PUT", url: "/v2/admin/storage-routing", headers: authHeaders(owner), payload: { spread: "ORDER", order: ["disk", "main"] } })).statusCode).toBe(200);
      const quote = (await harness.app.inject({ method: "POST", url: "/v2/costs/estimate", headers: authHeaders(owner), payload: { files: [{ name: "note.txt", sizeBytes: 50, mimeType: "text/plain" }], expiryDays: 7, maxDownloads: 10 } })).json().estimate;
      const upload = await harness.app.inject({ method: "POST", url: "/v2/uploads", headers: authHeaders(owner), payload: { fileName: "note.txt", sizeBytes: 50, mimeType: "text/plain", integrityMode: "sha256", costEstimateId: quote.id, source: { kind: "ACCOUNT" } } });
      expect(upload.statusCode, upload.body).toBe(201);
      const signed = new URL(upload.json().directUpload.url as string);
      expect(signed.origin).toBe("http://api.test");
      const body = Buffer.from("x".repeat(50));
      // Wrong length and tampered signature are refused.
      expect((await harness.app.inject({ method: "PUT", url: signed.pathname + signed.search, headers: { "content-type": "text/plain" }, payload: Buffer.from("short") })).statusCode).toBe(400);
      const tampered = signed.search.replace(/sig=[^&]+/u, "sig=AAAA");
      expect((await harness.app.inject({ method: "PUT", url: signed.pathname + tampered, headers: { "content-type": "text/plain" }, payload: body })).statusCode).toBe(403);
      const put = await harness.app.inject({ method: "PUT", url: signed.pathname + signed.search, headers: { "content-type": "text/plain" }, payload: body });
      expect(put.statusCode, put.body).toBe(200);
      expect(put.headers.etag).toMatch(/^"[a-f0-9]{32}"$/u);
      const completed = await harness.app.inject({ method: "POST", url: `/v2/uploads/${upload.json().upload.id}/complete`, headers: authHeaders(owner), payload: { integrity: { sha256: "d".repeat(64) } } });
      expect(completed.statusCode, completed.body).toBe(200);
      const transfer = await harness.app.inject({ method: "POST", url: "/v2/transfers", headers: authHeaders(owner), payload: { fileIds: [completed.json().file.id], expiresAt: futureDate(7), maxDownloads: 10, costEstimateId: quote.id } });
      expect(transfer.statusCode, transfer.body).toBe(201);
      // The pages must not claim that files avoid the server.
      expect((await harness.app.inject({ method: "GET", url: `/v2/public/transfers/${transfer.json().token}` })).json().direct).toBe(false);
      expect((await harness.app.inject({ method: "GET", url: "/v2/me/interface-config", headers: authHeaders(owner) })).json().directStorage).toBe(false);
      const started = await harness.app.inject({ method: "POST", url: `/v2/public/transfers/${transfer.json().token}/downloads`, payload: { fileId: completed.json().file.id } });
      expect(started.statusCode, started.body).toBe(201);
      const download = new URL((started.json().downloads?.[0]?.directDownload ?? started.json().directDownload).url as string);
      const ranged = await harness.app.inject({ method: "GET", url: download.pathname + download.search, headers: { range: "bytes=10-19" } });
      expect(ranged.statusCode).toBe(206);
      expect(ranged.headers["content-range"]).toBe("bytes 10-19/50");
      expect(ranged.headers["content-disposition"]).toContain("attachment");
      expect(ranged.body).toBe("x".repeat(10));
    } finally {
      await harness.app.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  it("creates, assigns and deletes a custom account profile; built-in profiles stay protected", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const empty = { featureFlags: {}, uploadPolicy: {}, sharingPolicy: {}, interfacePolicy: {}, userCustomization: {}, creditAutomation: {} };
    const createdProfile = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/account-types/EQUIPE",
      headers: authHeaders(owner),
      payload: { id: "EQUIPE", label: "Équipe", description: "", role: "USER", enabled: true, limits: { maxActiveTransfers: 7 }, policies: empty, automationRules: [] },
    });
    expect(createdProfile.statusCode, createdProfile.body).toBe(200);
    const user = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: { username: "team-member", displayName: "Team Member", password: "correct horse battery staple", accountTypeId: "EQUIPE" },
    });
    expect(user.statusCode, user.body).toBe(201);
    // Startup normalisation used to delete custom profiles: rebuild the app on the same repository.
    await harness.app.close();
    const restarted = await buildV2App({ config: harness.config, repository: harness.repository, storage: harness.storage });
    harness.app = restarted;
    const listed = (await restarted.inject({ method: "GET", url: "/v2/admin/account-types", headers: authHeaders(owner) })).json().items as Array<{ id: string }>;
    expect(listed.map((item) => item.id)).toContain("EQUIPE");
    const member = (await harness.repository.listRecords<{ username: string; accountTypeId: string }>("user")).find((record) => record.data.username === "team-member");
    expect(member?.data.accountTypeId).toBe("EQUIPE");
    const inUse = await harness.app.inject({ method: "DELETE", url: "/v2/admin/account-types/EQUIPE", headers: authHeaders(owner) });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json().error.code).toBe("ACCOUNT_TYPE_IN_USE");
    for (const id of ["STANDARD", "ADMIN"]) {
      const builtIn = await harness.app.inject({ method: "DELETE", url: `/v2/admin/account-types/${id}`, headers: authHeaders(owner) });
      expect(builtIn.statusCode).toBe(409);
      expect(builtIn.json().error.code).toBe("ACCOUNT_TYPE_PROTECTED");
    }
    await harness.app.close();
  });

  it("applies global restrictions to every profile in both UI decisions and backend authorization", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(owner),
      })
    ).json().settings;
    expect((await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/upload-policy",
      headers: authHeaders(owner),
      payload: {
        ...settings.uploadPolicy,
        encryptionPolicy: "FORBIDDEN",
        allowRelativePaths: false,
      },
    })).statusCode).toBe(200);
    expect((await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/interface",
      headers: authHeaders(owner),
      payload: {
        ...settings.interfacePolicy,
        allowDragAndDrop: false,
        allowClipboardPaste: false,
      },
    })).statusCode).toBe(200);

    const profiles = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/account-types",
      headers: authHeaders(owner),
    });
    const standard = profiles
      .json()
      .items.find((item: { id: string }) => item.id === "STANDARD");
    const profileUpdate = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/account-types/STANDARD",
      headers: authHeaders(owner),
      payload: {
        ...standard,
        policies: {
          ...standard.policies,
          uploadPolicy: {
            ...standard.policies?.uploadPolicy,
            encryptionPolicy: "ALLOWED",
            allowRelativePaths: true,
          },
          interfacePolicy: {
            ...standard.policies?.interfacePolicy,
            allowDragAndDrop: true,
          },
        },
      },
    });
    expect(profileUpdate.statusCode, profileUpdate.body).toBe(200);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "restricted-member",
        displayName: "Restricted Member",
        password: "correct horse battery staple",
        accountTypeId: "STANDARD",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const login = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "restricted-member",
        password: "correct horse battery staple",
      },
    });
    const member = {
      cookie: login.headers["set-cookie"] as string,
      csrf: login.json().csrfToken as string,
    };
    const effective = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/me/interface-config",
        headers: authHeaders(member),
      })
    ).json();
    expect(effective.constraints.upload.encryptionPolicy).toBe("FORBIDDEN");
    expect(effective.constraints.upload.allowRelativePaths).toBe(false);
    expect(effective.capabilities.useEncryption.allowed).toBe(false);
    expect(effective.presentation.allowDragAndDrop).toBe(false);

    const bypass = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(member),
      payload: {
        fileName: "secret.bin",
        sizeBytes: 12,
        storedSizeBytes: 28,
        mimeType: "application/octet-stream",
        encrypted: true,
        integrityMode: "crc32c",
        source: { kind: "ACCOUNT" },
      },
    });
    expect(bypass.statusCode).toBe(403);
    expect(bypass.json().error.code).toBe("GLOBAL_ENCRYPTION_POLICY");
    await harness.app.close();
  });

  it("applies delegated administrator permissions independently per admin surface", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "auditor",
        displayName: "Auditor",
        role: "ADMIN",
        password: "correct horse battery staple",
        adminPermissions: ["AUDIT_VIEW"],
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const login = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "auditor",
        password: "correct horse battery staple",
      },
    });
    const auditor = {
      cookie: login.headers["set-cookie"] as string,
      csrf: login.json().csrfToken as string,
    };
    const audit = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/audit",
      headers: authHeaders(auditor),
    });
    expect(audit.statusCode).toBe(200);
    expect(audit.json().items[0].actor.displayName).toBeTruthy();
    expect(audit.json().items[0].actionLabel).not.toContain(".");
    const dashboard = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/dashboard",
      headers: authHeaders(auditor),
    });
    expect(dashboard.statusCode).toBe(403);
    expect(dashboard.json().error.code).toBe("ADMIN_PERMISSION_REQUIRED");
    const config = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/me/interface-config",
        headers: authHeaders(auditor),
      })
    ).json();
    expect(config.capabilities.admin.audit.allowed).toBe(true);
    expect(config.capabilities.admin.dashboard.allowed).toBe(false);
    await harness.app.close();
  });

  it("blocks normal routes until a forced password change is completed", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "temporary",
        displayName: "Temporary",
        password: "correct horse battery staple",
      },
    });
    const userId = created.json().user.id as string;
    await harness.app.inject({
      method: "PATCH",
      url: `/v2/admin/users/${userId}`,
      headers: authHeaders(owner),
      payload: { forcePasswordChange: true },
    });
    const login = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "temporary",
        password: "correct horse battery staple",
      },
    });
    const temporary = {
      cookie: login.headers["set-cookie"] as string,
      csrf: login.json().csrfToken as string,
    };
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/v2/me/interface-config",
          headers: authHeaders(temporary),
        })
      ).statusCode,
    ).toBe(200);
    // The browser reads the owner's encrypted keys to change the password, but may not replace them.
    expect((await harness.app.inject({ method: "GET", url: "/v2/me/key-vault", headers: authHeaders(temporary) })).statusCode).toBe(200);
    expect((await harness.app.inject({ method: "PUT", url: "/v2/me/key-vault", headers: authHeaders(temporary), payload: {} })).statusCode).toBe(403);
    const blocked = await harness.app.inject({
      method: "GET",
      url: "/v2/credits/status",
      headers: authHeaders(temporary),
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    const changed = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/change-password",
      headers: authHeaders(temporary),
      payload: {
        currentPassword: "correct horse battery staple",
        newPassword: "a newly secured passphrase",
      },
    });
    expect(changed.statusCode, changed.body).toBe(204);
    await harness.app.close();
  });

  it("enforces the configured per-user session ceiling on the server", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(owner),
      })
    ).json().settings;
    const updated = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/security",
      headers: authHeaders(owner),
      payload: {
        ...settings.security,
        maxActiveSessionsPerUser: 1,
        sessionLimitMode: "REJECT_NEW",
      },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "singledevice",
        displayName: "Single device",
        password: "correct horse battery staple",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const first = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "singledevice",
        password: "correct horse battery staple",
      },
    });
    expect(first.statusCode).toBe(200);
    const second = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: {
        username: "singledevice",
        password: "correct horse battery staple",
      },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("SESSION_LIMIT_REACHED");
    await harness.app.close();
  });

  it("keeps classic password and passphrase constraints independent", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(owner),
      })
    ).json().settings;
    const base = {
      ...settings.security,
      minAccountPasswordLength: 12,
      maxAccountPasswordLength: 64,
      requirePasswordUppercase: true,
      requirePasswordLowercase: true,
      requirePasswordNumber: true,
      requirePasswordSymbol: true,
      passphraseMinimumLength: 20,
      passphraseMaximumLength: 200,
      passphraseMinimumWords: 4,
      passphraseMaximumWords: 8,
      passphraseDefaultWords: 5,
    };
    const phrasePolicy = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/security",
      headers: authHeaders(owner),
      payload: { ...base, passwordMode: "PASSPHRASE" },
    });
    expect(phrasePolicy.statusCode, phrasePolicy.body).toBe(200);
    const phrase = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "phraseonly",
        displayName: "Phrase",
        password: "alpha beta gamma delta",
      },
    });
    expect(phrase.statusCode, phrase.body).toBe(201);

    const classicPolicy = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/security",
      headers: authHeaders(owner),
      payload: { ...base, passwordMode: "CLASSIC" },
    });
    expect(classicPolicy.statusCode, classicPolicy.body).toBe(200);
    const rejectedPhrase = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "wrongclassic",
        displayName: "Wrong",
        password: "alpha beta gamma delta",
      },
    });
    expect(rejectedPhrase.statusCode).toBe(400);
    expect(rejectedPhrase.json().error.code).toBe("PASSWORD_POLICY_UPPERCASE");
    const classic = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "classicok",
        displayName: "Classic",
        password: "StrongClassic9!",
      },
    });
    expect(classic.statusCode, classic.body).toBe(201);

    const bothPolicy = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/security",
      headers: authHeaders(owner),
      payload: { ...base, passwordMode: "BOTH" },
    });
    expect(bothPolicy.statusCode, bothPolicy.body).toBe(200);
    const bothPhrase = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "bothphrase",
        displayName: "Both",
        password: "orange river meadow lantern",
      },
    });
    expect(bothPhrase.statusCode, bothPhrase.body).toBe(201);
    await harness.app.close();
  });

  it("locks worst-case credits for public links and releases them on revocation", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const before = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/credits/status",
        headers: authHeaders(auth),
      })
    ).json();
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/guest-passes",
      headers: authHeaders(auth),
      payload: {
        label: "Large one-time upload",
        expiresAt: futureDate(5),
        maxUploadBytes: 500 * 1024 ** 2,
        maxFiles: 5,
        encryptionPolicy: "ALLOWED",
        integrityPolicy: "REQUIRED",
        transferExpiryDays: 30,
        transferMaxDownloads: 20,
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const during = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/credits/status",
        headers: authHeaders(auth),
      })
    ).json();
    expect(during.reservedDisplayMicros).toBeGreaterThan(
      before.reservedDisplayMicros,
    );
    const revoked = await harness.app.inject({
      method: "DELETE",
      url: `/v2/guest-passes/${created.json().pass.id}`,
      headers: authHeaders(auth),
    });
    expect(revoked.statusCode).toBe(204);
    const after = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/credits/status",
        headers: authHeaders(auth),
      })
    ).json();
    expect(after.reservedDisplayMicros).toBe(before.reservedDisplayMicros);
    await harness.app.close();
  });

  it("requires an atomically re-encrypted local key vault before password rotation", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const vault = {
      version: 1,
      publicKeySpki: "A".repeat(300),
      encryptedPrivateKey: "B".repeat(500),
      salt: "C".repeat(32),
      iv: "D".repeat(16),
      kdf: "PBKDF2-SHA256",
      iterations: 600_000,
      cipher: "AES-GCM",
    };
    expect(
      (
        await harness.app.inject({
          method: "PUT",
          url: "/v2/me/key-vault",
          headers: authHeaders(auth),
          payload: vault,
        })
      ).statusCode,
    ).toBe(204);
    const unsafe = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/change-password",
      headers: authHeaders(auth),
      payload: {
        currentPassword: "correct horse battery staple",
        newPassword: "another correct horse battery",
      },
    });
    expect(unsafe.statusCode).toBe(409);
    expect(unsafe.json().error.code).toBe("KEY_VAULT_REENCRYPTION_REQUIRED");
    const safe = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/change-password",
      headers: authHeaders(auth),
      payload: {
        currentPassword: "correct horse battery staple",
        newPassword: "another correct horse battery",
        reencryptedKeyVault: {
          ...vault,
          encryptedPrivateKey: "E".repeat(500),
          salt: "F".repeat(32),
          iv: "G".repeat(16),
        },
      },
    });
    expect(safe.statusCode).toBe(204);
    await harness.app.close();
  });

  it("handles user limit requests and idempotent profile automations", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "member",
        displayName: "Member",
        password: "correct horse battery staple",
      },
    });
    const memberId = created.json().user.id as string;
    const login = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: { username: "member", password: "correct horse battery staple" },
    });
    const member = {
      cookie: login.headers["set-cookie"] as string,
      csrf: login.json().csrfToken as string,
    };
    const requested = await harness.app.inject({
      method: "POST",
      url: "/v2/me/limit-requests",
      headers: authHeaders(member),
      payload: {
        kind: "CREDIT_BALANCE",
        requestedValue: 200_000,
        reason: "Besoin pour un grand transfert",
      },
    });
    expect(requested.statusCode).toBe(201);
    const reviewed = await harness.app.inject({
      method: "POST",
      url: `/v2/admin/limit-requests/${requested.json().request.id}/review`,
      headers: authHeaders(owner),
      payload: {
        decision: "APPROVED",
        grantedValue: 200_000,
        note: "Approved for project",
      },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().request.status).toBe("APPROVED");

    const profiles = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/account-types",
      headers: authHeaders(owner),
    });
    const standard = profiles
      .json()
      .items.find((item: { id: string }) => item.id === "STANDARD");
    const configured = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/account-types/STANDARD",
      headers: authHeaders(owner),
      payload: {
        ...standard,
        automationRules: [
          {
            id: "daily-grant",
            label: "Daily grant",
            enabled: true,
            logic: "AND",
            conditions: [{ id: "daily", type: "RECURRENCE", cadence: "DAILY" }],
            actions: [
              { id: "grant", type: "GRANT_WALLET_FUNDS", valueMicros: 50_000 },
            ],
          },
        ],
      },
    });
    expect(configured.statusCode).toBe(200);
    const firstRun = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/maintenance/run",
      headers: authHeaders(owner),
    });
    const secondRun = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/maintenance/run",
      headers: authHeaders(owner),
    });
    expect(firstRun.json().profileAutomations.executed).toBe(1);
    expect(secondRun.json().profileAutomations.executed).toBe(0);
    const users = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
    });
    expect(
      users.json().items.find((user: { id: string }) => user.id === memberId)
        .creditBalanceMicros,
    ).toBeGreaterThan(0);
    await harness.app.close();
  });

  it("keeps the settings catalog and the server in step", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const settings = (await harness.app.inject({ method: "GET", url: "/v2/admin/settings", headers: authHeaders(owner) })).json().settings as Record<string, unknown>;
    const stored: Record<string, string> = { customization: "userCustomization" };
    const valueAt = (path: string) => {
      const [head, ...rest] = path.split(".");
      return [stored[head!] ?? head!, ...rest].reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), settings);
    };
    // Every admin parameter shown by the editor is a value the server really holds.
    const missing = SETTINGS_CATALOG.parameters
      .filter((parameter) => parameter.scope === "admin" && parameter.type !== "secret")
      .filter((parameter) => valueAt(parameter.path) === undefined)
      .map((parameter) => parameter.id);
    expect(missing).toEqual([]);
    // Every section saved unchanged is accepted: the defaults satisfy the server's own validation.
    const sections: Array<[string, string]> = [
      ["branding", "branding"], ["pwa", "pwa"], ["credits", "creditCatalog"], ["global-limit-ceilings", "globalLimitCeilings"],
      ["features", "featureFlags"], ["upload-policy", "uploadPolicy"], ["sharing-policy", "sharingPolicy"], ["customization", "userCustomization"],
      ["interface", "interfacePolicy"], ["operations", "operations"], ["security", "security"], ["retention", "retention"],
      ["default-financial-profile", "defaultFinancialProfile"], ["credit-automation", "creditAutomation"],
    ];
    for (const [endpoint, property] of sections) {
      const saved = await harness.app.inject({ method: "PUT", url: `/v2/admin/settings/${endpoint}`, headers: authHeaders(owner), payload: settings[property] as Record<string, unknown> });
      expect(saved.statusCode, `${endpoint}: ${saved.body}`).toBe(200);
    }
    // And a value outside its bounds is refused, never silently stored.
    const refused = await harness.app.inject({ method: "PUT", url: "/v2/admin/settings/security", headers: authHeaders(owner), payload: { ...(settings.security as Record<string, unknown>), sessionTtlHours: -1 } });
    expect(refused.statusCode).toBe(400);
    await harness.app.close();
  });

  it("evaluates the active-link and in-flight upload measures in automations", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: { username: "linker", displayName: "Linker", password: "correct horse battery staple", accountTypeId: "STANDARD" },
    });
    const profiles = await harness.app.inject({ method: "GET", url: "/v2/admin/account-types", headers: authHeaders(owner) });
    const standard = profiles.json().items.find((item: { id: string }) => item.id === "STANDARD");
    const grant = (id: string) => [{ id: `${id}-grant`, type: "GRANT_WALLET_FUNDS", valueMicros: 1_000 }];
    const configured = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/account-types/STANDARD",
      headers: authHeaders(owner),
      payload: {
        ...standard,
        automationRules: [
          // Matches: the new account has no active link and nothing uploading.
          { id: "no-links", label: "No links", enabled: true, logic: "AND", conditions: [{ id: "c1", type: "METRIC", metric: "ACTIVE_TRANSFERS", operator: "EQ", value: 0 }, { id: "c2", type: "METRIC", metric: "STORAGE_RESERVED_BYTES", operator: "LTE", value: 0 }], actions: grant("a") },
          // Does not match.
          { id: "many-links", label: "Many links", enabled: true, logic: "AND", conditions: [{ id: "c3", type: "METRIC", metric: "ACTIVE_TRANSFERS", operator: "GT", value: 0 }], actions: grant("b") },
        ],
      },
    });
    expect(configured.statusCode, configured.body).toBe(200);
    const run = await harness.app.inject({ method: "POST", url: "/v2/admin/maintenance/run", headers: authHeaders(owner) });
    expect(run.json().profileAutomations.executed).toBe(1);
    await harness.app.close();
  });

  it("blocks an empty prepaid wallet but never an unmetered (track-only) admin", async () => {
    const harness = await createHarness();
    const owner = await bootstrapAndLogin(harness);
    const uploadPayload = (estimateId: string) => ({
      fileName: "priced.bin",
      sizeBytes: 50,
      mimeType: "application/octet-stream",
      integrityMode: "sha256",
      costEstimateId: estimateId,
      source: { kind: "ACCOUNT" },
    });
    const quoteFor = async (auth: { cookie: string; csrf: string }) =>
      (
        await harness.app.inject({
          method: "POST",
          url: "/v2/costs/estimate",
          headers: authHeaders(auth),
          payload: {
            files: [{ name: "priced.bin", sizeBytes: 50, mimeType: "application/octet-stream" }],
            expiryDays: 7,
            maxDownloads: 10,
          },
        })
      ).json().estimate;
    // The bootstrap superadmin uses the ADMIN profile (TRACK_ONLY, no enforcement) and has no credit.
    const adminQuote = await quoteFor(owner);
    expect(adminQuote.maximumLifecycleMicros).toBeGreaterThan(0);
    const adminUpload = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(owner),
      payload: uploadPayload(adminQuote.id),
    });
    expect(adminUpload.statusCode, adminUpload.body).toBe(201);

    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(owner),
      payload: {
        username: "empty-wallet",
        displayName: "Empty Wallet",
        password: "correct horse battery staple",
        accountTypeId: "STANDARD",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const login = await harness.app.inject({
      method: "POST",
      url: "/v2/auth/login",
      payload: { username: "empty-wallet", password: "correct horse battery staple" },
    });
    const member = { cookie: login.headers["set-cookie"] as string, csrf: login.json().csrfToken as string };
    const memberQuote = await quoteFor(member);
    const memberUpload = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(member),
      payload: uploadPayload(memberQuote.id),
    });
    expect(memberUpload.statusCode).toBe(402);
    await harness.app.close();
  });

  it("refunds unused prepaid storage after auto-delete at the download limit", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const current = await harness.app.inject({
      method: "GET",
      url: "/v2/admin/settings",
      headers: authHeaders(auth),
    });
    const catalog = current.json().settings.creditCatalog;
    const updated = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/credits",
      headers: authHeaders(auth),
      payload: {
        ...catalog,
        storageGiBMonthMicros: 1_000_000_000_000,
        downloadGiBMicros: 0,
      },
    });
    expect(updated.statusCode).toBe(200);
    const quote = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: {
        files: [
          {
            name: "ephemeral.bin",
            sizeBytes: 50,
            mimeType: "application/octet-stream",
          },
        ],
        expiryDays: 30,
        maxDownloads: 1,
      },
    });
    const uploadResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "ephemeral.bin",
        sizeBytes: 50,
        mimeType: "application/octet-stream",
        integrityMode: "sha256",
        costEstimateId: quote.json().estimate.id,
        source: { kind: "ACCOUNT" },
      },
    });
    harness.storage.objects.set(harness.storage.lastPutObjectKey, {
      sizeBytes: 50,
    });
    const completed = await harness.app.inject({
      method: "POST",
      url: `/v2/uploads/${uploadResponse.json().upload.id}/complete`,
      headers: authHeaders(auth),
      payload: { integrity: { sha256: "d".repeat(64) } },
    });
    const transfer = await harness.app.inject({
      method: "POST",
      url: "/v2/transfers",
      headers: authHeaders(auth),
      payload: {
        fileIds: [completed.json().file.id],
        expiresAt: futureDate(30),
        maxDownloads: 1,
        costEstimateId: quote.json().estimate.id,
        deleteFilesOnDownloadLimit: false,
        deleteFilesOnExpiry: false,
        security: { password: "legacy-password-must-be-ignored" },
      },
    });
    expect(transfer.json().transfer.deleteFilesOnDownloadLimit).toBe(true);
    expect(transfer.json().transfer.deleteFilesOnExpiry).toBe(true);
    expect(transfer.json().transfer.passwordProtected).toBeUndefined();
    const preview = await harness.app.inject({
      method: "GET",
      url: `/v2/public/transfers/${transfer.json().token}`,
    });
    expect(preview.json().passwordRequired).toBeUndefined();
    expect(preview.json().direct).toBe(true);
    const started = await harness.app.inject({
      method: "POST",
      url: `/v2/public/transfers/${transfer.json().token}/downloads`,
      payload: { fileId: completed.json().file.id },
    });
    expect(started.statusCode).toBe(201);
    expect(
      (
        await harness.app.inject({
          method: "POST",
          url: `/v2/public/transfers/${transfer.json().token}/downloads/${started.json().session.id}/complete`,
        })
      ).statusCode,
    ).toBe(204);
    const files = await harness.app.inject({
      method: "GET",
      url: "/v2/files",
      headers: authHeaders(auth),
    });
    expect(
      files
        .json()
        .items.some(
          (file: { id: string }) => file.id === completed.json().file.id,
        ),
    ).toBe(false);
    const ledger = await harness.app.inject({
      method: "GET",
      url: "/v2/credits/ledger",
      headers: authHeaders(auth),
    });
    expect(
      ledger
        .json()
        .items.some(
          (entry: { kind: string; amountMicros: number }) =>
            entry.kind === "REFUND" && entry.amountMicros > 0,
        ),
    ).toBe(true);
    await harness.app.close();
  });

  it("protects mutations with a session and CSRF token", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);

    const rejected = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: { cookie: auth.cookie },
      payload: estimatePayload(),
    });
    expect(rejected.statusCode).toBe(403);
    expect(rejected.json().error.code).toBe("CSRF_INVALID");

    const accepted = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: estimatePayload(),
    });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().estimate.maximumLifecycleMicros).toBeGreaterThan(0);
    await harness.app.close();
  });

  it("uploads directly, verifies integrity, creates a transfer and downloads directly", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);

    const quote = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: {
        files: [
          { name: "rapport.pdf", sizeBytes: 12, mimeType: "application/pdf" },
        ],
        expiryDays: 7,
        maxDownloads: 2,
      },
    });

    const uploadResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "rapport.pdf",
        sizeBytes: 12,
        mimeType: "application/pdf",
        integrityMode: "sha256",
        costEstimateId: quote.json().estimate.id,
        source: { kind: "ACCOUNT" },
      },
    });
    expect(uploadResponse.statusCode).toBe(201);
    const upload = uploadResponse.json();
    expect(upload.directUpload.url).toContain("put.example");
    expect(upload.directUpload.constraints).toEqual({
      contentType: "application/pdf",
      contentLength: 12,
    });
    expect(harness.storage.lastPresignedPut).toMatchObject({
      contentType: "application/pdf",
      contentLength: 12,
    });
    expect(upload.uploadToken).toHaveLength(43);
    harness.storage.objects.set(harness.storage.lastPutObjectKey, {
      sizeBytes: 12,
      etag: "etag-1",
    });

    const completion = await harness.app.inject({
      method: "POST",
      url: `/v2/uploads/${upload.upload.id}/complete`,
      headers: authHeaders(auth),
      payload: { integrity: { sha256: "a".repeat(64) } },
    });
    expect(completion.statusCode).toBe(200);
    const fileId = completion.json().file.id as string;

    const transferResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/transfers",
      headers: authHeaders(auth),
      payload: {
        fileIds: [fileId],
        label: "Rapport",
        expiresAt: futureDate(7),
        maxDownloads: 2,
        costEstimateId: quote.json().estimate.id,
        security: { ownerWrappedShareSecret: "S".repeat(500) },
      },
    });
    expect(transferResponse.statusCode).toBe(201);
    const transfer = transferResponse.json();
    expect(transfer.token.split("-")).toHaveLength(5);
    expect(transfer.transfer.linkLocale).toBe("fr");

    const linkEnvelope = await harness.app.inject({
      method: "PUT",
      url: `/v2/transfers/${transfer.transfer.id}/link-envelope`,
      headers: authHeaders(auth),
      payload: { ownerWrappedToken: "T".repeat(500) },
    });
    expect(linkEnvelope.statusCode).toBe(200);
    expect(linkEnvelope.json().transfer.ownerWrappedToken).toBe("T".repeat(500));
    const ownedShares = await harness.app.inject({
      method: "GET",
      url: "/v2/transfers?limit=20",
      headers: authHeaders(auth),
    });
    expect(ownedShares.statusCode).toBe(200);
    const ownedShare = ownedShares.json().items.find((item: { id: string }) => item.id === transfer.transfer.id);
    expect(ownedShare.creditCycle).toEqual(expect.objectContaining({
      consumedDisplayMicros: expect.any(Number),
      reservedDisplayMicros: expect.any(Number),
      maximumDisplayMicros: expect.any(Number),
      remainingForecastDisplayMicros: expect.any(Number),
      unlimitedDownloads: false,
      unlimitedEstimateCount: null,
    }));

    const preview = await harness.app.inject({
      method: "GET",
      url: `/v2/public/transfers/${transfer.token}`,
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().files[0].name).toBe("rapport.pdf");
    expect(preview.json().ownerWrappedToken).toBeUndefined();
    expect(preview.json().ownerWrappedShareSecret).toBeUndefined();

    const download = await harness.app.inject({
      method: "POST",
      url: `/v2/public/transfers/${transfer.token}/downloads`,
      payload: { fileId },
    });
    expect(download.statusCode).toBe(201);
    expect(download.json().directDownload.url).toContain("get.example");
    const countedAtSigning = await harness.app.inject({
      method: "GET",
      url: `/v2/public/transfers/${transfer.token}`,
    });
    expect(countedAtSigning.json().downloadCount).toBe(1);
    const downloadId = download.json().session.id as string;
    // Resuming after the signature expired re-signs inside the counted session: no second download is consumed.
    const resigned = await harness.app.inject({
      method: "POST",
      url: `/v2/public/transfers/${transfer.token}/downloads/${downloadId}/urls`,
    });
    expect(resigned.statusCode, resigned.body).toBe(200);
    expect(resigned.json().downloads[0].file.id).toBe(fileId);
    expect(resigned.json().downloads[0].directDownload.url).toContain("get.example");
    expect((await harness.app.inject({ method: "GET", url: `/v2/public/transfers/${transfer.token}` })).json().downloadCount).toBe(1);
    // Re-signing is capped (1 already used above): the session cannot be replayed indefinitely.
    for (let index = 1; index < 8; index += 1) {
      expect((await harness.app.inject({ method: "POST", url: `/v2/public/transfers/${transfer.token}/downloads/${downloadId}/urls` })).statusCode).toBe(200);
    }
    const overCap = await harness.app.inject({ method: "POST", url: `/v2/public/transfers/${transfer.token}/downloads/${downloadId}/urls` });
    expect(overCap.statusCode).toBe(429);
    expect(overCap.json().error.code).toBe("DOWNLOAD_REFRESH_LIMIT");
    const completeDownload = await harness.app.inject({
      method: "POST",
      url: `/v2/public/transfers/${transfer.token}/downloads/${downloadId}/complete`,
    });
    expect(completeDownload.statusCode).toBe(204);
    const afterCompletion = await harness.app.inject({
      method: "GET",
      url: `/v2/public/transfers/${transfer.token}`,
    });
    expect(afterCompletion.json().downloadCount).toBe(1);

    // Native delivery: forced attachment, a URL valid for the whole session (the browser cannot re-sign),
    // and no deletion before the session expires even though this second download reaches maxDownloads.
    const native = await harness.app.inject({
      method: "POST",
      url: `/v2/public/transfers/${transfer.token}/downloads`,
      payload: { fileId, delivery: "native" },
    });
    expect(native.statusCode, native.body).toBe(201);
    const nativeSignature = harness.storage.getSignatures.at(-1)!;
    expect(nativeSignature.responseContentDisposition).toBe(`attachment; filename="rapport.pdf"; filename*=UTF-8''rapport.pdf`);
    expect(nativeSignature.expiresInSeconds).toBe(60 * 60);
    const nativeId = native.json().session.id as string;
    const objectKeys = [...harness.storage.objects.keys()];
    const maintenance = () => harness.app.inject({ method: "POST", url: "/v2/admin/maintenance/run", headers: authHeaders(auth) });
    expect((await maintenance()).statusCode).toBe(200);
    expect([...harness.storage.objects.keys()]).toEqual(objectKeys);
    const stored = (await harness.repository.getRecord<{ expiresAt: string }>("download", nativeId))!;
    await harness.repository.putRecord("download", nativeId, { ...stored.data, expiresAt: new Date(Date.now() - 1000).toISOString() }, stored.index);
    expect((await maintenance()).statusCode).toBe(200);
    expect((await harness.repository.getRecord<{ state: string }>("download", nativeId))!.data.state).toBe("COMPLETED");
    expect((await harness.repository.getRecord<{ status: string }>("transfer", transfer.transfer.id))!.data.status).toBe("EXPIRED");
    // An expired native session whose transfer is already purged must neither break maintenance nor stay ACTIVE.
    const past = new Date(Date.now() - 1000).toISOString();
    await harness.repository.putRecord("download", "dwl_orphan01", {
      ...stored.data, id: "dwl_orphan01", transferId: "trf_missing01", state: "ACTIVE", delivery: "native", expiresAt: past,
    }, { ...stored.index, status: "ACTIVE" });
    expect((await maintenance()).statusCode).toBe(200);
    expect((await harness.repository.getRecord<{ state: string }>("download", "dwl_orphan01"))!.data.state).toBe("FAILED");
    await harness.app.close();
  });

  it("signs encrypted uploads with exact ciphertext size while filtering the original MIME type", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const quote = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: {
        files: [{ name: "source.pdf", sizeBytes: 12, mimeType: "application/pdf" }],
        expiryDays: 7,
        maxDownloads: 2,
        encrypted: true,
      },
    });
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "source.pdf",
        sizeBytes: 12,
        storedSizeBytes: 28,
        mimeType: "application/pdf",
        encrypted: true,
        integrityMode: "crc32c",
        costEstimateId: quote.json().estimate.id,
        source: { kind: "ACCOUNT" },
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().upload.mimeType).toBe("application/pdf");
    expect(created.json().directUpload.headers).toEqual({
      "content-type": "application/octet-stream",
    });
    expect(created.json().directUpload.constraints).toEqual({
      contentType: "application/octet-stream",
      contentLength: 28,
    });
    expect(harness.storage.lastPresignedPut).toMatchObject({
      contentType: "application/octet-stream",
      contentLength: 28,
    });

    const wrongSize = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "source.pdf",
        sizeBytes: 12,
        storedSizeBytes: 29,
        mimeType: "application/pdf",
        encrypted: true,
        integrityMode: "crc32c",
        source: { kind: "ACCOUNT" },
      },
    });
    expect(wrongSize.statusCode).toBe(400);
    expect(wrongSize.json().error.code).toBe("STORED_SIZE_MISMATCH");
    await harness.app.close();
  });

  it("signs multipart parts without proxying file bytes through the API", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const partSize = 5 * 1024 ** 2;
    const totalSize = partSize + 10;
    const quote = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: {
        files: [
          {
            name: "archive.zip",
            sizeBytes: totalSize,
            mimeType: "application/zip",
          },
        ],
        expiryDays: 7,
        maxDownloads: 10,
      },
    });
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "archive.zip",
        sizeBytes: totalSize,
        mimeType: "application/zip",
        integrityMode: "crc32c",
        costEstimateId: quote.json().estimate.id,
        source: { kind: "ACCOUNT" },
      },
    });
    expect(created.statusCode).toBe(201);
    const upload = created.json();
    expect(upload.upload.mode).toBe("multipart");
    expect(upload.upload.partSizeBytes).toBe(partSize);
    expect(upload.directUpload).toBeUndefined();

    const signed = await harness.app.inject({
      method: "POST",
      url: `/v2/uploads/${upload.upload.id}/parts`,
      headers: authHeaders(auth),
      payload: {
        parts: [
          { partNumber: 1, sizeBytes: partSize },
          { partNumber: 2, sizeBytes: 10 },
        ],
      },
    });
    expect(signed.statusCode).toBe(200);
    expect(signed.json().parts).toHaveLength(2);
    expect(signed.json().parts.map((part: { constraints: unknown }) => part.constraints)).toEqual([
      { contentLength: partSize },
      { contentLength: 10 },
    ]);
    expect(harness.storage.presignedParts.map((part) => ({
      partNumber: part.partNumber,
      contentLength: part.contentLength,
    }))).toEqual([
      { partNumber: 1, contentLength: partSize },
      { partNumber: 2, contentLength: 10 },
    ]);
    for (const part of [
      { partNumber: 1, sizeBytes: partSize },
      { partNumber: 2, sizeBytes: 10 },
    ]) {
      const confirmed = await harness.app.inject({
        method: "PUT",
        url: `/v2/uploads/${upload.upload.id}/parts/${part.partNumber}`,
        headers: authHeaders(auth),
        payload: { etag: `etag-${part.partNumber}`, sizeBytes: part.sizeBytes },
      });
      expect(confirmed.statusCode).toBe(200);
    }
    harness.storage.objects.set(harness.storage.lastPutObjectKey, {
      sizeBytes: totalSize,
      etag: "multipart-etag",
    });
    const completed = await harness.app.inject({
      method: "POST",
      url: `/v2/uploads/${upload.upload.id}/complete`,
      headers: authHeaders(auth),
      payload: {
        parts: [
          { partNumber: 1, etag: "etag-1" },
          { partNumber: 2, etag: "etag-2" },
        ],
        integrity: { crc32c: "abcdef12" },
      },
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json().file.storedSizeBytes).toBe(totalSize);
    await harness.app.close();
  });

  it("accepts a reusable file request on the owner's quota", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);

    const requestResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/file-requests",
      headers: authHeaders(auth),
      payload: {
        label: "Documents client",
        expiresAt: futureDate(7),
        maxSubmissionBytes: 1_000,
        maxFilesPerSubmission: 3,
        maxSubmissions: 10,
        encryptionPolicy: "ALLOWED",
        integrityPolicy: "REQUIRED",
        requireSubmitterName: true,
        requireSubmitterEmail: false,
      },
    });
    expect(requestResponse.statusCode, requestResponse.body).toBe(201);
    const fileRequest = requestResponse.json();

    const submissionResponse = await harness.app.inject({
      method: "POST",
      url: `/v2/public/file-requests/${fileRequest.token}/submissions`,
      payload: { submitterName: "Alice", fileCount: 1, totalSizeBytes: 20 },
    });
    expect(submissionResponse.statusCode).toBe(201);
    const submission = submissionResponse.json();

    const uploadResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      payload: {
        fileName: "piece.txt",
        sizeBytes: 20,
        mimeType: "text/plain",
        integrityMode: "sha256",
        source: {
          kind: "FILE_REQUEST",
          token: fileRequest.token,
          submissionId: submission.submission.id,
          submissionToken: submission.submissionToken,
        },
      },
    });
    expect(uploadResponse.statusCode).toBe(201);
    const upload = uploadResponse.json();
    harness.storage.objects.set(harness.storage.lastPutObjectKey, {
      sizeBytes: 20,
    });
    const completedUpload = await harness.app.inject({
      method: "POST",
      url: `/v2/uploads/${upload.upload.id}/complete`,
      // Sent from the owner's own signed-in browser: the upload token is enough, no CSRF token is required.
      headers: { "x-upload-token": upload.uploadToken, cookie: auth.cookie },
      payload: { integrity: { sha256: "b".repeat(64) } },
    });
    expect(completedUpload.statusCode).toBe(200);

    const completedSubmission = await harness.app.inject({
      method: "POST",
      url: `/v2/public/file-requests/${fileRequest.token}/submissions/${submission.submission.id}/complete`,
      headers: { "x-submission-token": submission.submissionToken },
      payload: { fileIds: [completedUpload.json().file.id] },
    });
    expect(completedSubmission.statusCode).toBe(200);
    expect(completedSubmission.json().submission.state).toBe("COMPLETED");

    // The owner sees the submission and fetches its file directly; a visitor cannot.
    const submissions = await harness.app.inject({ method: "GET", url: `/v2/file-requests/${fileRequest.request.id}/submissions`, headers: authHeaders(auth) });
    expect(submissions.json().items[0]).toMatchObject({ submitterName: "Alice", state: "COMPLETED", fileIds: [completedUpload.json().file.id] });
    const fileUrl = await harness.app.inject({ method: "GET", url: `/v2/files/${completedUpload.json().file.id}/download-url`, headers: authHeaders(auth) });
    expect(fileUrl.statusCode, fileUrl.body).toBe(200);
    expect(fileUrl.json()).toMatchObject({ file: { name: "piece.txt", sizeBytes: 20 } });
    expect(fileUrl.json().url).toEqual(expect.any(String));
    const anonymous = await harness.app.inject({ method: "GET", url: `/v2/files/${completedUpload.json().file.id}/download-url` });
    expect(anonymous.statusCode).toBe(401);
    expect(submissions.json().items[0].files).toEqual([expect.objectContaining({ name: "piece.txt", sourceSizeBytes: 20 })]);

    // Deleting the request removes what it received: nothing is left unreachable on the owner's quota.
    const deleted = await harness.app.inject({ method: "DELETE", url: `/v2/file-requests/${fileRequest.request.id}`, headers: authHeaders(auth) });
    expect(deleted.statusCode).toBe(204);
    const afterDelete = await harness.app.inject({ method: "GET", url: `/v2/files/${completedUpload.json().file.id}/download-url`, headers: authHeaders(auth) });
    expect(afterDelete.statusCode).toBe(404);
    await harness.app.close();
  });

  it("receives encrypted files only their owner can open, and frees the place of an abandoned deposit", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, headers: Record<string, string> = {}) =>
      harness.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    const owner = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => call(method, url, payload, authHeaders(auth));
    const request = (encryptionPolicy: string) => owner("POST", "/v2/file-requests", {
      label: "Contrats", expiresAt: futureDate(3), maxSubmissionBytes: 1_000, maxFilesPerSubmission: 1, maxSubmissions: 1,
      encryptionPolicy, integrityPolicy: "ALLOWED", requireSubmitterName: false, requireSubmitterEmail: false,
    });

    // No key yet: nothing could be encrypted for this account.
    expect((await request("REQUIRED")).json().error.code).toBe("OWNER_KEY_UNAVAILABLE");
    const free = await request("ALLOWED");
    expect((await call("GET", `/v2/public/file-requests/${free.json().token}`)).json().encryptionPolicy).toBe("FORBIDDEN");
    const publicKeySpki = "A".repeat(300);
    expect((await owner("PUT", "/v2/me/key-vault", {
      version: 1, publicKeySpki, encryptedPrivateKey: "B".repeat(500), salt: "C".repeat(32), iv: "D".repeat(16),
      kdf: "PBKDF2-SHA256", iterations: 600_000, cipher: "AES-GCM",
    })).statusCode).toBe(204);
    expect((await call("GET", `/v2/public/file-requests/${free.json().token}`)).json().encryptionPolicy).toBe("ALLOWED");

    const created = await request("REQUIRED");
    expect(created.statusCode, created.body).toBe(201);
    const publicUrl = `/v2/public/file-requests/${created.json().token}`;
    expect((await call("GET", publicUrl)).json()).toMatchObject({ encryptionPolicy: "REQUIRED", ownerPublicKeySpki: publicKeySpki });
    const start = async () => {
      const response = await call("POST", `${publicUrl}/submissions`, { fileCount: 1, totalSizeBytes: 20 });
      return { response, id: response.json().submission?.id as string, token: response.json().submissionToken as string };
    };
    const upload = (deposit: { id: string; token: string }, encrypted: boolean) => call("POST", "/v2/uploads", {
      fileName: "contrat.pdf", sizeBytes: 20, storedSizeBytes: encrypted ? 36 : 20, encrypted, mimeType: "application/pdf", integrityMode: "sha256",
      source: { kind: "FILE_REQUEST", token: created.json().token, submissionId: deposit.id, submissionToken: deposit.token },
    });
    const manifest = (ownerWrappedCek?: string) => ({ integrity: { sha256: "d".repeat(64) }, crypto: {
      manifestVersion: 1, algorithm: "AES-GCM", chunkSizeBytes: 8 * 1024 ** 2, encryptedSizeBytes: 36, originalSizeBytes: 20, ivStrategy: "per-chunk-random",
      chunks: [{ index: 0, iv: "a".repeat(16), plaintextSizeBytes: 20, ciphertextSizeBytes: 36 }], wrapAlgorithm: "RSA-OAEP-3072-SHA256",
      ...(ownerWrappedCek ? { ownerWrappedCek } : {}),
    } });

    // The rule is enforced by the server, and a file nobody could open is refused.
    const abandoned = await start();
    expect(abandoned.response.statusCode, abandoned.response.body).toBe(201);
    expect((await upload(abandoned, false)).json().error.code).toBe("ENCRYPTION_POLICY");
    const lost = await upload(abandoned, true);
    expect(lost.statusCode, lost.body).toBe(201);
    harness.storage.objects.set(harness.storage.lastPutObjectKey, { sizeBytes: 36 });
    const completeUpload = (sent: typeof lost, body: object) => call("POST", `/v2/uploads/${sent.json().upload.id}/complete`, body, { "x-upload-token": sent.json().uploadToken });
    expect((await completeUpload(lost, manifest())).json().error.code).toBe("OWNER_KEY_REQUIRED");

    // One deposit allowed: abandoning it gives the place back, only to who holds its token.
    expect((await start()).response.json().error.code).toBe("SUBMISSION_LIMIT_REACHED");
    const release = (token: string) => call("DELETE", `${publicUrl}/submissions/${abandoned.id}`, undefined, { "x-submission-token": token });
    expect((await release("wrong-token-wrong-token-wrong-token")).statusCode).toBe(403);
    expect((await release(abandoned.token)).statusCode).toBe(204);
    expect((await release(abandoned.token)).statusCode).toBe(403);

    const deposit = await start();
    expect(deposit.response.statusCode, deposit.response.body).toBe(201);
    const sent = await upload(deposit, true);
    harness.storage.objects.set(harness.storage.lastPutObjectKey, { sizeBytes: 36 });
    const fileId = (await completeUpload(sent, manifest("wrapped-for-owner"))).json().file.id as string;
    expect((await call("POST", `${publicUrl}/submissions/${deposit.id}/complete`, { fileIds: [fileId] }, { "x-submission-token": deposit.token })).statusCode).toBe(200);
    // A finished deposit belongs to the owner: its sender can no longer take it back.
    expect((await call("DELETE", `${publicUrl}/submissions/${deposit.id}`, undefined, { "x-submission-token": deposit.token })).statusCode).toBe(410);

    const opened = await owner("GET", `/v2/files/${fileId}/download-url`);
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.json().file).toMatchObject({ encrypted: true, storedSizeBytes: 36, crypto: { ownerWrappedCek: "wrapped-for-owner" } });
    await harness.app.close();
  });

  it("claims a guest pass once and turns its upload into a transfer", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);

    const passResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/guest-passes",
      headers: authHeaders(auth),
      payload: {
        label: "Envoi unique",
        expiresAt: futureDate(7),
        maxUploadBytes: 1_000,
        maxFiles: 2,
        encryptionPolicy: "ALLOWED",
        integrityPolicy: "REQUIRED",
        transferExpiryDays: 7,
        transferMaxDownloads: 3,
        allowRecipientEmail: true,
      },
    });
    const pass = passResponse.json();
    const claimResponse = await harness.app.inject({
      method: "POST",
      url: `/v2/public/guest-passes/${pass.token}/claim`,
      payload: { fileCount: 1, totalSizeBytes: 30 },
    });
    expect(claimResponse.statusCode, claimResponse.body).toBe(200);
    const claim = claimResponse.json();
    const secondClaim = await harness.app.inject({
      method: "POST",
      url: `/v2/public/guest-passes/${pass.token}/claim`,
      payload: { fileCount: 1, totalSizeBytes: 30 },
    });
    expect(secondClaim.statusCode).toBe(409);

    const uploadResponse = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      payload: {
        fileName: "guest.bin",
        sizeBytes: 30,
        mimeType: "application/octet-stream",
        integrityMode: "sha256",
        source: {
          kind: "GUEST_PASS",
          token: pass.token,
          claimToken: claim.claimToken,
        },
      },
    });
    expect(uploadResponse.statusCode).toBe(201);
    const upload = uploadResponse.json();
    harness.storage.objects.set(harness.storage.lastPutObjectKey, {
      sizeBytes: 30,
    });
    const completed = await harness.app.inject({
      method: "POST",
      url: `/v2/uploads/${upload.upload.id}/complete`,
      headers: { "x-upload-token": upload.uploadToken },
      payload: { integrity: { sha256: "c".repeat(64) } },
    });
    const guestCompletion = await harness.app.inject({
      method: "POST",
      url: `/v2/public/guest-passes/${pass.token}/complete`,
      headers: { "x-claim-token": claim.claimToken },
      payload: { fileIds: [completed.json().file.id], security: {} },
    });
    expect(guestCompletion.statusCode).toBe(200);
    expect(guestCompletion.json().transfer.createdByGuest).toBe(true);
    const after = await harness.app.inject({
      method: "GET",
      url: `/v2/public/guest-passes/${pass.token}`,
    });
    expect(after.json().status).toBe("CONSUMED");
    await harness.app.close();
  });

  it("keeps a guest's sends private to the guest and within the owner's current limits", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const call = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object, headers: Record<string, string> = {}) =>
      harness.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    const owner = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) => call(method, url, payload, authHeaders(auth));
    const setLimits = async (limitOverrides: object) => {
      const record = (await harness.repository.getRecord<UserV2>("user", auth.userId))!;
      await harness.repository.putRecord("user", auth.userId, { ...record.data, limitOverrides }, {
        status: record.data.status, createdAt: record.data.createdAt, updatedAt: record.data.updatedAt,
      });
    };
    const created = await owner("POST", "/v2/guest-passes", {
      label: "Envoi de Claire", expiresAt: futureDate(7), maxUploadBytes: 1_000, maxFiles: 3, transferExpiryDays: 7,
      transferMaxDownloads: 5, maxSends: 2, allowGuestExpiry: true, allowGuestDownloads: true,
    });
    expect(created.statusCode, created.body).toBe(201);
    const publicUrl = `/v2/public/guest-passes/${created.json().token}`;
    const send = async (completion: object) => {
      const claim = await call("POST", `${publicUrl}/claim`, { fileCount: 1, totalSizeBytes: 30 });
      expect(claim.statusCode, claim.body).toBe(200);
      expect(claim.body).not.toContain("tokenHash");
      const claimToken = claim.json().claimToken as string;
      const upload = await call("POST", "/v2/uploads", {
        fileName: "secret-name.bin", sizeBytes: 30, mimeType: "application/octet-stream", integrityMode: "sha256",
        source: { kind: "GUEST_PASS", token: created.json().token, claimToken },
      });
      expect(upload.statusCode, upload.body).toBe(201);
      harness.storage.objects.set(harness.storage.lastPutObjectKey, { sizeBytes: 30 });
      const done = await call("POST", `/v2/uploads/${upload.json().upload.id}/complete`, { integrity: { sha256: "c".repeat(64) } }, { "x-upload-token": upload.json().uploadToken });
      const fileId = done.json().file.id as string;
      const complete = await call("POST", `${publicUrl}/complete`, { fileIds: [fileId], security: {}, ...completion }, { "x-claim-token": claimToken });
      return { complete, fileId, claimToken };
    };

    // The guest picks within the link's bounds; beyond them is refused, and giving up frees the link at once.
    const refused = await send({ maxDownloads: 50 });
    expect(refused.complete.json().code ?? refused.complete.json().error?.code, refused.complete.body).toBe("GUEST_CHOICE_FORBIDDEN");
    expect((await call("DELETE", `${publicUrl}/claim`, undefined, { "x-claim-token": "wrong-token-wrong-token-wrong-token" })).statusCode).toBe(403);
    expect((await call("DELETE", `${publicUrl}/claim`, undefined, { "x-claim-token": refused.claimToken })).statusCode).toBe(204);
    expect((await harness.repository.getRecord<StoredFileV2>("file", refused.fileId))?.data.status).toBe("DELETED");
    const first = await send({ maxDownloads: 2, expiryDays: 1, message: "Message privé" });
    expect(first.complete.statusCode, first.complete.body).toBe(200);
    expect(first.complete.json().transfer.maxDownloads).toBe(2);
    expect((await call("GET", publicUrl)).json()).toMatchObject({ status: "AVAILABLE", sendsLeft: 1 });

    // The owner sees the row, not what is in it, and cannot reach the files.
    const listed = await owner("GET", "/v2/transfers");
    expect(listed.json().items[0]).toMatchObject({ label: "Envoi de Claire", files: [], fileIds: [], guestSizeBytes: 10 * 1024 ** 2 });
    for (const secret of ["secret-name", "Message privé", first.fileId]) expect(listed.body).not.toContain(secret);
    expect((await owner("GET", "/v2/files")).body).not.toContain("secret-name");
    const passes = await owner("GET", "/v2/guest-passes");
    expect(passes.json().items[0].claimedFileCount).toBeUndefined();
    const transferId = first.complete.json().transfer.id as string;
    expect((await owner("GET", `/v2/files/${first.fileId}/download-url`)).statusCode).toBe(404);
    expect((await owner("POST", `/v2/transfers/${transferId}/rotate-token`, { linkLocale: "fr" })).statusCode).toBe(403);
    expect((await owner("POST", "/v2/transfers", { fileIds: [first.fileId], expiresAt: futureDate(1), maxDownloads: 1, security: {} })).statusCode).toBe(404);

    // Lowering the owner's limits applies to the link already handed out.
    await setLimits({ maxTransferBytes: 20, maxFilesPerTransfer: 2, maxShareExpiryDays: 3, maxDownloadsPerTransfer: 4 });
    expect((await call("GET", publicUrl)).json()).toMatchObject({ maxUploadBytes: 20, maxFiles: 2, expiryDays: 3, maxDownloads: 4 });
    expect((await call("POST", `${publicUrl}/claim`, { fileCount: 1, totalSizeBytes: 30 })).statusCode).toBe(413);
    await setLimits({});

    // Editing the share is allowed, and its answer gives nothing away either.
    const edited = await owner("PATCH", `/v2/transfers/${transferId}`, { expiresAt: futureDate(2), maxDownloads: 3 });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json().transfer).toMatchObject({ maxDownloads: 3, fileIds: [] });
    for (const secret of ["secret-name", "Message privé", first.fileId]) expect(edited.body).not.toContain(secret);

    const last = await send({});
    expect(last.complete.statusCode, last.complete.body).toBe(200);
    expect((await call("GET", publicUrl)).json()).toMatchObject({ status: "CONSUMED", sendsLeft: 0 });

    // Revoking stops a send in progress and gives its space back.
    const second = await owner("POST", "/v2/guest-passes", { label: "À révoquer", expiresAt: futureDate(7), maxUploadBytes: 1_000, maxFiles: 1, transferExpiryDays: 1, transferMaxDownloads: 1 });
    await call("POST", `/v2/public/guest-passes/${second.json().token}/claim`, { fileCount: 1, totalSizeBytes: 30 });
    const halfway = await call("POST", `/v2/public/guest-passes/${second.json().token}/claim`, { fileCount: 1, totalSizeBytes: 30 });
    expect(halfway.statusCode).toBe(409);
    expect((await owner("DELETE", `/v2/guest-passes/${second.json().pass.id}`)).statusCode).toBe(204);
    const holds = await harness.repository.listRecords<CreditHoldV2>("credit_hold", {});
    const revokedHold = second.json().pass.creditHoldId as string;
    expect(holds.find((hold) => hold.data.id === revokedHold)?.data.state).toBe("RELEASED");

    // "Follow my limits": raising the owner's limits raises the link's, even past what it was created with.
    await setLimits({ maxTransferBytes: 500, maxFileSizeBytes: 300, maxFilesPerTransfer: 2 });
    const follow = await owner("POST", "/v2/guest-passes", { label: "Suivi", expiresAt: futureDate(7), maxUploadBytes: 500, maxFiles: 2, transferExpiryDays: 1, transferMaxDownloads: 1, maxSends: 3, followOwnerLimits: true });
    expect(follow.statusCode, follow.body).toBe(201);
    const followUrl = `/v2/public/guest-passes/${follow.json().token}`;
    expect((await call("GET", followUrl)).json()).toMatchObject({ maxUploadBytes: 500, maxFiles: 2 });
    await setLimits({ maxTransferBytes: 5_000, maxFileSizeBytes: 5_000, maxFilesPerTransfer: 9 });
    expect((await call("GET", followUrl)).json()).toMatchObject({ maxUploadBytes: 5_000, maxFiles: 9 });
    const bigger = await call("POST", `${followUrl}/claim`, { fileCount: 1, totalSizeBytes: 4_000 });
    expect(bigger.statusCode, bigger.body).toBe(200);
    // Nobody signed in as the owner can read the guest's upload without its own token.
    const upload = await call("POST", "/v2/uploads", {
      fileName: "secret-name.bin", sizeBytes: 4_000, mimeType: "application/octet-stream", integrityMode: "sha256",
      source: { kind: "GUEST_PASS", token: follow.json().token, claimToken: bigger.json().claimToken },
    });
    expect(upload.statusCode, upload.body).toBe(201);
    const peek = await owner("GET", `/v2/uploads/${upload.json().upload.id}`);
    expect(peek.statusCode).toBeGreaterThanOrEqual(400);
    expect(peek.body).not.toContain("secret-name");
    await harness.app.close();
  });

  it("follows the account limit by limit and imposes the link's file check on the guest", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const setLimits = async (limitOverrides: object) => {
      const record = (await harness.repository.getRecord<UserV2>("user", auth.userId))!;
      await harness.repository.putRecord("user", auth.userId, { ...record.data, limitOverrides }, {
        status: record.data.status, createdAt: record.data.createdAt, updatedAt: record.data.updatedAt,
      });
    };
    const call = (method: "GET" | "POST", url: string, payload?: object, headers: Record<string, string> = {}) =>
      harness.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    await setLimits({ maxTransferBytes: 1_000, maxFileSizeBytes: 1_000, maxFilesPerTransfer: 5, maxShareExpiryDays: 10, maxDownloadsPerTransfer: 4, canUseUnlimitedDownloads: false });
    const created = await call("POST", "/v2/guest-passes", {
      label: "Lien", expiresAt: futureDate(5), maxUploadBytes: 1_000, maxFiles: 2, transferExpiryDays: 10, transferMaxDownloads: 4,
      followLimits: ["SIZE", "EXPIRY", "DOWNLOADS"], integrityPolicy: "REQUIRED", requiredIntegrityMode: "crc32c",
    }, authHeaders(auth));
    expect(created.statusCode, created.body).toBe(201);
    const url = `/v2/public/guest-passes/${created.json().token}`;
    await setLimits({ maxTransferBytes: 3_000, maxFileSizeBytes: 3_000, maxFilesPerTransfer: 9, maxShareExpiryDays: 20, maxDownloadsPerTransfer: 8, canUseUnlimitedDownloads: false });
    // Everything follows, except the file count set for this link.
    expect((await call("GET", url)).json()).toMatchObject({ maxUploadBytes: 3_000, maxFiles: 2, expiryDays: 20, maxDownloads: 8, requiredIntegrityMode: "crc32c" });
    const claim = await call("POST", `${url}/claim`, { fileCount: 1, totalSizeBytes: 2_000 });
    expect(claim.statusCode, claim.body).toBe(200);
    const upload = (integrityMode: string) => call("POST", "/v2/uploads", {
      fileName: "a.bin", sizeBytes: 2_000, mimeType: "application/octet-stream", integrityMode,
      source: { kind: "GUEST_PASS", token: created.json().token, claimToken: claim.json().claimToken },
    });
    const wrong = await upload("sha256");
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error.code).toBe("INTEGRITY_MODE_REQUIRED");
    const right = await upload("crc32c");
    expect(right.statusCode, right.body).toBe(201);
    await harness.app.close();
  });

  it("applies the owner's current limits and the imposed file check to a file request", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const setLimits = async (limitOverrides: object) => {
      const record = (await harness.repository.getRecord<UserV2>("user", auth.userId))!;
      await harness.repository.putRecord("user", auth.userId, { ...record.data, limitOverrides }, {
        status: record.data.status, createdAt: record.data.createdAt, updatedAt: record.data.updatedAt,
      });
    };
    const call = (method: "GET" | "POST", url: string, payload?: object, headers: Record<string, string> = {}) =>
      harness.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    await setLimits({ maxTransferBytes: 1_000, maxFileSizeBytes: 1_000, maxFilesPerTransfer: 5 });
    const created = await call("POST", "/v2/file-requests", {
      label: "Demande", expiresAt: futureDate(5), maxSubmissionBytes: 1_000, maxFilesPerSubmission: 2, maxSubmissions: 3,
      followLimits: ["SIZE"], integrityPolicy: "REQUIRED", requiredIntegrityMode: "sha256",
    }, authHeaders(auth));
    expect(created.statusCode, created.body).toBe(201);
    const url = `/v2/public/file-requests/${created.json().token}`;
    await setLimits({ maxTransferBytes: 3_000, maxFileSizeBytes: 3_000, maxFilesPerTransfer: 9 });
    expect((await call("GET", url)).json()).toMatchObject({ maxSubmissionBytes: 3_000, maxFilesPerSubmission: 2, requiredIntegrityMode: "sha256" });
    const started = await call("POST", `${url}/submissions`, { fileCount: 1, totalSizeBytes: 2_000 });
    expect(started.statusCode, started.body).toBe(201);
    const upload = (integrityMode: string) => call("POST", "/v2/uploads", {
      fileName: "a.bin", sizeBytes: 2_000, mimeType: "application/octet-stream", integrityMode,
      source: { kind: "FILE_REQUEST", token: created.json().token, submissionId: started.json().submission.id, submissionToken: started.json().submissionToken },
    });
    expect((await upload("crc32c")).json().error.code).toBe("INTEGRITY_MODE_REQUIRED");
    const accepted = await upload("sha256");
    expect(accepted.statusCode, accepted.body).toBe(201);
    // Lowered limits apply to a request already handed out.
    await setLimits({ maxTransferBytes: 100, maxFileSizeBytes: 100, maxFilesPerTransfer: 1 });
    expect((await call("GET", url)).json()).toMatchObject({ maxSubmissionBytes: 100, maxFilesPerSubmission: 1 });
    expect((await call("POST", `${url}/submissions`, { fileCount: 1, totalSizeBytes: 500 })).statusCode).toBe(413);
    await harness.app.close();
  });

  it("never lets a regular user open a guest link beyond the account limits, at creation or later", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const setLimits = async (limitOverrides: object) => {
      const record = (await harness.repository.getRecord<UserV2>("user", auth.userId))!;
      await harness.repository.putRecord("user", auth.userId, { ...record.data, role: "USER", limitOverrides }, {
        status: record.data.status, createdAt: record.data.createdAt, updatedAt: record.data.updatedAt,
      });
    };
    const owner = (method: "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
      harness.app.inject({ method, url, headers: authHeaders(auth), ...(payload ? { payload } : {}) });
    await setLimits({ maxTransferBytes: 5_000, maxFileSizeBytes: 5_000, maxFilesPerTransfer: 5, maxShareExpiryDays: 10, maxDownloadsPerTransfer: 4, canUseUnlimitedDownloads: false });
    const valid = { label: "Lien", expiresAt: futureDate(5), maxUploadBytes: 5_000, maxFiles: 5, transferExpiryDays: 10, transferMaxDownloads: 4 };
    const beyond = [{ maxUploadBytes: 5_001 }, { maxFiles: 6 }, { transferExpiryDays: 11 }, { transferMaxDownloads: 5 }, { transferMaxDownloads: null }, { expiresAt: futureDate(12) }];
    for (const excess of beyond)
      for (const followOwnerLimits of [false, true])
        expect((await owner("POST", "/v2/guest-passes", { ...valid, ...excess, followOwnerLimits })).statusCode, JSON.stringify(excess)).toBe(400);
    const created = await owner("POST", "/v2/guest-passes", valid);
    expect(created.statusCode, created.body).toBe(201);
    const url = `/v2/guest-passes/${created.json().pass.id}`;
    for (const excess of beyond) expect((await owner("PATCH", url, excess)).statusCode, JSON.stringify(excess)).toBe(400);

    // Limits lowered afterwards: the link shrinks with them, and its owner can still close it.
    const request = await owner("POST", "/v2/file-requests", { label: "Demande", expiresAt: futureDate(5), maxSubmissionBytes: 5_000, maxFilesPerSubmission: 5, maxSubmissions: 1 });
    expect(request.statusCode, request.body).toBe(201);
    await setLimits({ maxTransferBytes: 100, maxFileSizeBytes: 100, maxFilesPerTransfer: 1, maxShareExpiryDays: 10, maxDownloadsPerTransfer: 4, canUseUnlimitedDownloads: false });
    const seen = await harness.app.inject({ method: "GET", url: `/v2/public/guest-passes/${created.json().token}` });
    expect(seen.json()).toMatchObject({ maxUploadBytes: 100, maxFiles: 1 });
    expect((await owner("DELETE", url)).statusCode).toBe(204);
    expect((await owner("DELETE", `/v2/file-requests/${request.json().request.id}`)).statusCode).toBe(204);
    await harness.app.close();
  });

  it("enforces maintenance mode while keeping superadmin recovery routes available", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(auth),
      })
    ).json().settings;
    const enabled = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/operations",
      headers: authHeaders(auth),
      payload: {
        ...settings.operations,
        maintenanceMode: true,
        maintenanceMessage: "Upgrade",
      },
    });
    expect(enabled.statusCode).toBe(200);
    const blocked = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: estimatePayload(),
    });
    expect(blocked.statusCode).toBe(503);
    expect(blocked.json().error.code).toBe("MAINTENANCE_MODE");
    expect(
      (
        await harness.app.inject({
          method: "GET",
          url: "/v2/admin/settings",
          headers: authHeaders(auth),
        })
      ).statusCode,
    ).toBe(200);
    await harness.app.close();
  });

  it("blocks forbidden file metadata before reserving storage or credits", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const response = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "payload.exe",
        sizeBytes: 100,
        mimeType: "application/x-msdownload",
        integrityMode: "sha256",
        source: { kind: "ACCOUNT" },
      },
    });
    expect(response.statusCode).toBe(415);
    expect(["FILE_EXTENSION_BLOCKED", "MIME_TYPE_BLOCKED"]).toContain(
      response.json().error.code,
    );
    const user = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/auth/me",
        headers: authHeaders(auth),
      })
    ).json().user;
    expect(user.storageReservedBytes).toBe(0);
    expect(user.creditReservedMicros).toBe(0);
    await harness.app.close();
  });

  it("does not expose real pricing when cost display is hidden", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(auth),
      })
    ).json().settings;
    const changed = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/credits",
      headers: authHeaders(auth),
      payload: { ...settings.creditCatalog, displayMode: "HIDDEN" },
    });
    expect(changed.statusCode, changed.body).toBe(200);
    const publicConfig = (
      await harness.app.inject({ method: "GET", url: "/v2/public/config" })
    ).json();
    expect(publicConfig.credits.pricing).toBeUndefined();
    const status = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/credits/status",
        headers: authHeaders(auth),
      })
    ).json();
    expect(status.balanceDisplayMicros).toBe(0);
    const dashboard = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/dashboard",
        headers: authHeaders(auth),
      })
    ).json();
    expect(dashboard.credits.netDisplayMicros).toBe(0);
    expect(dashboard.topUsers[0].chargedDisplayMicros).toBe(0);
    await harness.app.close();
  });

  it("rejects contradictory settings atomically", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(auth),
      })
    ).json().settings;
    const rejected = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/upload-policy",
      headers: authHeaders(auth),
      payload: { ...settings.uploadPolicy, allowedExtensions: [".exe"] },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error.code).toBe("UPLOAD_POLICY_CONFLICT");
    const after = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(auth),
      })
    ).json().settings;
    expect(after.uploadPolicy.allowedExtensions).toEqual([]);
    await harness.app.close();
  });

  it("keeps themes centrally managed and transfer defaults immutable for users", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const settings = (
      await harness.app.inject({
        method: "GET",
        url: "/v2/admin/settings",
        headers: authHeaders(auth),
      })
    ).json().settings;

    const branded = await harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/branding",
      headers: authHeaders(auth),
      payload: { ...settings.branding, defaultTheme: "lilas" },
    });
    expect(branded.statusCode, branded.body).toBe(200);
    expect(branded.json().settings.defaultPreferences.theme).toBe("lilas");
    expect(branded.json().settings.userCustomization.allowedThemes).toContain(
      "lilas",
    );

    const me = await harness.app.inject({
      method: "GET",
      url: "/v2/auth/me",
      headers: { cookie: auth.cookie },
    });
    const preferences = me.json().user.preferences;
    expect(preferences.theme).toBe("herbier");
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(auth),
      payload: {
        username: "new-themed-user",
        displayName: "New themed user",
        role: "USER",
        password: "another correct horse battery staple",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().user.preferences.theme).toBe("lilas");
    const forbidden = await harness.app.inject({
      method: "PUT",
      url: "/v2/me/preferences",
      headers: authHeaders(auth),
      payload: {
        ...preferences,
        transferDefaults: {
          ...preferences.transferDefaults,
          expiryDays: preferences.transferDefaults.expiryDays + 1,
        },
      },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error.code).toBe("TRANSFER_DEFAULTS_FORBIDDEN");
    await harness.app.close();
  });

  it("keeps every multipart confirmation under concurrent callbacks", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const size = 10 * 1024 ** 2;
    const quote = await harness.app.inject({
      method: "POST",
      url: "/v2/costs/estimate",
      headers: authHeaders(auth),
      payload: {
        files: [
          {
            name: "parallel.bin",
            sizeBytes: size,
            mimeType: "application/octet-stream",
          },
        ],
        expiryDays: 7,
        maxDownloads: 10,
      },
    });
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/uploads",
      headers: authHeaders(auth),
      payload: {
        fileName: "parallel.bin",
        sizeBytes: size,
        mimeType: "application/octet-stream",
        integrityMode: "sha256",
        costEstimateId: quote.json().estimate.id,
        source: { kind: "ACCOUNT" },
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const upload = created.json();
    const headers = { "x-upload-token": upload.uploadToken };
    const confirmations = await Promise.all(
      [1, 2].map((partNumber) =>
        harness.app.inject({
          method: "PUT",
          url: `/v2/uploads/${upload.upload.id}/parts/${partNumber}`,
          headers,
          payload: { etag: `etag-${partNumber}`, sizeBytes: 5 * 1024 ** 2 },
        }),
      ),
    );
    expect(confirmations.every((response) => response.statusCode === 200)).toBe(
      true,
    );
    const state = (
      await harness.app.inject({
        method: "GET",
        url: `/v2/uploads/${upload.upload.id}`,
        headers,
      })
    ).json().upload;
    expect(
      state.parts.map((part: { partNumber: number }) => part.partNumber),
    ).toEqual([1, 2]);
    await harness.app.close();
  });

  it("deletes every transfer and file when an administrator deletes a user", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const created = await harness.app.inject({
      method: "POST",
      url: "/v2/admin/users",
      headers: authHeaders(auth),
      payload: {
        username: "cascade-user",
        displayName: "Cascade User",
        password: "correct horse battery staple",
      },
    });
    const userId = created.json().user.id as string;
    const createdAt = new Date().toISOString();
    harness.storage.objects.set("users/cascade/file", {
      sizeBytes: 42,
      lastModified: createdAt,
    });
    await harness.repository.putRecord("file", "fil_cascade", {
      id: "fil_cascade",
      ownerId: userId,
      uploadId: "upl_cascade",
      objectKey: "users/cascade/file",
      name: "cascade.txt",
      mimeType: "text/plain",
      sourceSizeBytes: 42,
      storedSizeBytes: 42,
      encrypted: false,
      integrityMode: "sha256",
      status: "AVAILABLE",
      sourceKind: "ACCOUNT",
      createdAt,
      availableAt: createdAt,
    }, { ownerId: userId, status: "AVAILABLE", createdAt, updatedAt: createdAt });
    await harness.repository.putRecord("transfer", "trn_cascade", {
      id: "trn_cascade",
      ownerId: userId,
      tokenHash: "cascade-token",
      fileIds: ["fil_cascade"],
      status: "ACTIVE",
      expiresAt: futureDate(7),
      maxDownloads: 2,
      downloadCount: 0,
      createdByGuest: false,
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      createdAt,
      updatedAt: createdAt,
    }, { ownerId: userId, tokenHash: "cascade-token", status: "ACTIVE", createdAt, updatedAt: createdAt });

    const deleted = await harness.app.inject({
      method: "DELETE",
      url: `/v2/admin/users/${userId}`,
      headers: authHeaders(auth),
    });
    expect(deleted.statusCode, deleted.body).toBe(204);
    expect((await harness.repository.getRecord<{ status: string }>("user", userId))?.data.status).toBe("DELETED");
    expect(await harness.repository.getRecord("transfer", "trn_cascade")).toBeUndefined();
    expect(await harness.repository.getRecord("file", "fil_cascade")).toBeUndefined();
    expect(harness.storage.objects.has("users/cascade/file")).toBe(false);
    await harness.app.close();
  });

  it("repairs orphan transfers, files and storage objects without erasing retained terminal details", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const old = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const putFile = async (id: string, status: "AVAILABLE" | "DELETED", objectKey: string) => {
      await harness.repository.putRecord("file", id, {
        id,
        ownerId: auth.userId,
        uploadId: `upl_${id}`,
        objectKey,
        name: `${id}.txt`,
        mimeType: "text/plain",
        sourceSizeBytes: 12,
        storedSizeBytes: 12,
        encrypted: false,
        integrityMode: "sha256",
        status,
        sourceKind: "ACCOUNT",
        createdAt: old,
        availableAt: old,
        ...(status === "DELETED" ? { deletedAt: old } : {}),
      }, { ownerId: auth.userId, status, createdAt: old, updatedAt: old });
    };
    await putFile("fil_orphan", "AVAILABLE", "users/admin/orphan");
    await putFile("fil_retained", "DELETED", "users/admin/retained");
    harness.storage.objects.set("users/admin/orphan", { sizeBytes: 12, lastModified: old });
    // An S3aled-shaped key nobody references is an orphan; anything else in the bucket is foreign and kept.
    harness.storage.objects.set("v2/usr_gone/fil_gone/raw.bin", { sizeBytes: 7, lastModified: old });
    harness.storage.objects.set("raw/foreign-backup.tar", { sizeBytes: 9, lastModified: old });
    await harness.repository.putRecord("transfer", "trn_broken", {
      id: "trn_broken",
      ownerId: auth.userId,
      tokenHash: "broken-token",
      fileIds: ["fil_missing"],
      status: "ACTIVE",
      expiresAt: futureDate(7),
      maxDownloads: 1,
      downloadCount: 0,
      createdByGuest: false,
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      createdAt: old,
      updatedAt: old,
    }, { ownerId: auth.userId, tokenHash: "broken-token", status: "ACTIVE", createdAt: old, updatedAt: old });
    await harness.repository.putRecord("transfer", "trn_retained", {
      id: "trn_retained",
      ownerId: auth.userId,
      tokenHash: "retained-token",
      fileIds: ["fil_retained"],
      status: "REVOKED",
      expiresAt: old,
      maxDownloads: 1,
      downloadCount: 0,
      createdByGuest: false,
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      terminalAt: new Date().toISOString(),
      createdAt: old,
      updatedAt: old,
    }, { ownerId: auth.userId, tokenHash: "retained-token", status: "REVOKED", createdAt: old, updatedAt: old });
    await harness.repository.putRecord("transfer", "trn_owner_missing", {
      id: "trn_owner_missing",
      ownerId: "usr_missing",
      tokenHash: "missing-owner-token",
      fileIds: [],
      status: "ACTIVE",
      expiresAt: futureDate(7),
      maxDownloads: 1,
      downloadCount: 0,
      createdByGuest: false,
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      createdAt: old,
      updatedAt: old,
    }, { ownerId: "usr_missing", tokenHash: "missing-owner-token", status: "ACTIVE", createdAt: old, updatedAt: old });

    const result = await runOrphanCleanup({
      config: harness.config,
      repository: harness.repository,
      storage: harness.storage,
      now: () => new Date(),
    });
    expect(result).toMatchObject({
      enabled: true,
      orphanTransfersRemoved: 1,
      brokenTransfersRevoked: 1,
      orphanFilesRemoved: 1,
      orphanObjectsRemoved: 1,
    });
    expect((await harness.repository.getRecord<{ status: string }>("transfer", "trn_broken"))?.data.status).toBe("REVOKED");
    expect(await harness.repository.getRecord("transfer", "trn_owner_missing")).toBeUndefined();
    expect(await harness.repository.getRecord("file", "fil_orphan")).toBeUndefined();
    expect(await harness.repository.getRecord("file", "fil_retained")).toBeDefined();
    expect(harness.storage.objects.has("v2/usr_gone/fil_gone/raw.bin")).toBe(false);
    expect(harness.storage.objects.has("raw/foreign-backup.tar")).toBe(true);
    await harness.app.close();
  });

  it("keeps the files of a file request and of a send in progress, and cleans them once the request is over", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const index = (status: string, at: string) => ({ ownerId: auth.userId, status, createdAt: at, updatedAt: at });
    const putFile = async (id: string, at: string) => {
      const objectKey = `v2/${auth.userId}/${id}/raw.bin`;
      harness.storage.objects.set(objectKey, { sizeBytes: 12 });
      await harness.repository.putRecord("file", id, {
        id, ownerId: auth.userId, uploadId: `upl_${id}`, name: "a.txt", mimeType: "text/plain", sourceSizeBytes: 12, storedSizeBytes: 12,
        objectKey, status: "AVAILABLE", encrypted: false, sourceKind: "FILE_REQUEST", createdAt: at, availableAt: at,
      }, index("AVAILABLE", at));
    };
    const putRequest = async (id: string, status: string, expiresAt: string, filesDeleteAt: string, fileId: string) => {
      await putFile(fileId, ago(72));
      await harness.repository.putRecord("file_request", id, { id, ownerId: auth.userId, tokenHash: id, label: id, status, expiresAt, filesDeleteAt, submissionCount: 1, createdAt: ago(100), updatedAt: ago(1) }, { ...index(status, ago(100)), tokenHash: id });
      await harness.repository.putRecord("file_request_submission", `sub_${id}`, { id: `sub_${id}`, requestId: id, ownerId: auth.userId, tokenHash: `sub_${id}`, fileIds: [fileId], state: "COMPLETED", createdAt: ago(72), updatedAt: ago(72), expiresAt }, { ...index("COMPLETED", ago(72)), tokenHash: `sub_${id}` });
    };
    await putRequest("req_active", "ACTIVE", futureDate(3), futureDate(10), "fil_active");
    await putRequest("req_grace", "EXPIRED", ago(5), futureDate(3), "fil_grace");
    await putRequest("req_over", "EXPIRED", ago(50), ago(2), "fil_over");
    await putRequest("req_deleted", "DELETED", futureDate(3), futureDate(3), "fil_deleted");
    // Finished two hours ago, in a send still running: no share or deposit names it yet.
    await putFile("fil_running", ago(2));
    await runOrphanCleanup({ config: harness.config, repository: harness.repository, storage: harness.storage, now: () => new Date() });
    for (const id of ["fil_active", "fil_grace", "fil_running"]) {
      expect(await harness.repository.getRecord("file", id), id).toBeDefined();
      expect(harness.storage.objects.has(`v2/${auth.userId}/${id}/raw.bin`), id).toBe(true);
    }
    for (const id of ["fil_over", "fil_deleted"]) expect(await harness.repository.getRecord("file", id), id).toBeUndefined();
    await harness.app.close();
  });

  it("reserves a file request to its recipients, checked with a code sent by e-mail", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const headers = authHeaders(auth);
    const create = (extra: object) => harness.app.inject({
      method: "POST", url: "/v2/file-requests", headers,
      payload: { label: "Contrats", expiresAt: futureDate(3), maxSubmissionBytes: 1_000_000, maxFilesPerSubmission: 3, maxSubmissions: 2, encryptionPolicy: "ALLOWED", integrityPolicy: "ALLOWED", requireSubmitterName: false, requireSubmitterEmail: false, linkLocale: "fr", ...extra },
    });
    const reserved = { recipientEmails: ["Alice@Example.com"], restrictToRecipients: true, emailRecipients: true };
    expect((await create(reserved)).json().error?.code).toBe("LINK_EMAIL_UNAVAILABLE");
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    // A mail server nobody answers: messages stay in the queue, where the test reads them.
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });
    expect((await create({ ...reserved, recipientEmails: [] })).json().error?.code).toBe("LINK_RECIPIENTS_REQUIRED");
    const created = await create(reserved);
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().emailed).toBe(1);
    const token = created.json().token as string;
    const base = `/v2/public/file-requests/${encodeURIComponent(token)}`;
    const jobs = async (kind: string) => (await harness.repository.listRecords<{ kind: string; recipient: string; payload: Record<string, string> }>("notification")).map((r) => r.data).filter((job) => job.kind === kind);
    expect((await jobs("LINK_INVITATION"))[0]).toMatchObject({ recipient: "alice@example.com", payload: { linkUrl: `${harness.config.appOrigin}/demande/${encodeURIComponent(token)}` } });
    // Nothing is said of the link before the code, and a send is refused.
    expect((await harness.app.inject({ url: base })).json()).toEqual({ locked: true, codeAvailable: true });
    const start = (access?: string) => harness.app.inject({ method: "POST", url: `${base}/submissions`, headers: access ? { "x-link-access": access } : {}, payload: { submitterEmail: "someone@else.test", fileCount: 1, totalSizeBytes: 10 } });
    expect((await start()).json().error?.code).toBe("LINK_ACCESS_REQUIRED");
    const ask = (email: string) => harness.app.inject({ method: "POST", url: `${base}/access-code`, payload: { email } });
    const verify = (email: string, code: string) => harness.app.inject({ method: "POST", url: `${base}/access`, payload: { email, code } });
    const [known, unknown] = [await ask("alice@example.com"), await ask("mallory@example.com")];
    expect([known.statusCode, known.body]).toEqual([unknown.statusCode, unknown.body]);
    await vi.waitFor(async () => expect(await jobs("LINK_CODE")).toHaveLength(1));
    const [mail] = await jobs("LINK_CODE");
    expect(mail!.recipient).toBe("alice@example.com");
    const code = mail!.payload.accessCode!;
    expect((await verify("alice@example.com", code === "000000" ? "111111" : "000000")).json().error?.code).toBe("LINK_CODE_INVALID");
    const access = (await verify("alice@example.com", code)).json().accessToken as string;
    expect((await verify("alice@example.com", code)).statusCode).toBe(403);
    expect((await harness.app.inject({ url: base, headers: { "x-link-access": access } })).json()).toMatchObject({ label: "Contrats", verifiedEmail: "alice@example.com" });
    const started = await start(access);
    expect(started.statusCode, started.body).toBe(201);
    expect((await harness.repository.listRecords<{ submitterEmail: string }>("file_request_submission"))[0]!.data).toMatchObject({ submitterEmail: "alice@example.com", submitterEmailVerified: true });
    // Taking the address off the list closes the link to it at once.
    const patched = await harness.app.inject({ method: "PATCH", url: `/v2/file-requests/${created.json().request.id}`, headers, payload: { recipientEmails: ["bob@example.com"] } });
    expect(patched.statusCode, patched.body).toBe(200);
    expect((await start(access)).json().error?.code).toBe("LINK_ACCESS_REQUIRED");
    // Five wrong tries burn the code, even for the right one afterwards.
    await ask("bob@example.com");
    await vi.waitFor(async () => expect(await jobs("LINK_CODE")).toHaveLength(2));
    const bobCode = (await jobs("LINK_CODE")).find((job) => job.recipient === "bob@example.com")!.payload.accessCode!;
    for (let i = 0; i < 5; i += 1) await verify("bob@example.com", bobCode === "000000" ? "111111" : "000000");
    expect((await verify("bob@example.com", bobCode)).statusCode).toBe(403);
    await harness.app.close();
  });

  it("e-mails a share and reports its downloads as two separate choices, for the owner and for a guest", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const free = (await harness.repository.getSetting<Record<string, unknown>>("app"))!;
    await harness.repository.putSetting("app", { ...free, creditCatalog: { ...(free.creditCatalog as object), enabled: false } });
    type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    const call = async (method: Method, url: string, payload?: object, headers: Record<string, string> = {}) => {
      const response = await harness.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
      return { status: response.statusCode, text: response.body, body: response.body ? response.json() : null };
    };
    const own = (method: Method, url: string, payload?: object) => call(method, url, payload, authHeaders(auth));
    const jobs = async (kind: string) => (await harness.repository.listRecords<{ kind: string; recipient: string; payload: Record<string, string> }>("notification")).map((r) => r.data).filter((job) => job.kind === kind);
    const upload = async (source: object, headers: Record<string, string> = {}) => {
      const started = await call("POST", "/v2/uploads", { fileName: "a.bin", sizeBytes: 30, mimeType: "application/octet-stream", integrityMode: "sha256", source }, headers);
      expect(started.status, started.text).toBe(201);
      harness.storage.objects.set(harness.storage.lastPutObjectKey, { sizeBytes: 30 });
      const done = await call("POST", `/v2/uploads/${started.body.upload.id}/complete`, { integrity: { sha256: "c".repeat(64) } }, { ...headers, ...(started.body.uploadToken ? { "x-upload-token": started.body.uploadToken } : {}) });
      expect(done.status, done.text).toBe(200);
      return done.body.file.id as string;
    };
    const share = (fileId: string, extra: object = {}) => own("POST", "/v2/transfers", { fileIds: [fileId], expiresAt: futureDate(7), maxDownloads: 3, security: {}, message: "Voici le devis", ...extra });
    const files = [await upload({ kind: "ACCOUNT" }, authHeaders(auth)), await upload({ kind: "ACCOUNT" }, authHeaders(auth))];

    // Without a mail service, neither choice exists.
    const plain = await share(files[0]!);
    expect(plain.status, plain.text).toBe(201);
    const mailUrl = `/v2/transfers/${plain.body.transfer.id}/email`;
    expect((await own("POST", mailUrl, { token: plain.body.token, emails: ["paul@x.test"] })).body.error.code).toBe("LINK_EMAIL_UNAVAILABLE");
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });
    expect((await share(files[1]!, { receipt: true })).body.error.code).toBe("RECEIPT_EMAIL_REQUIRED");

    // One message per address, never the others' addresses; the link must be the real one.
    expect((await own("POST", mailUrl, { token: "not-the-token", emails: ["paul@x.test"] })).status).toBe(404);
    expect((await own("POST", mailUrl, { token: plain.body.token, emails: ["paul@x.test", "PAUL@x.test", "zoe@x.test"], subject: "Le devis" })).body).toEqual({ sent: 2 });
    const mails = await jobs("TRANSFER_READY");
    expect(mails.map((job) => job.recipient).sort()).toEqual(["paul@x.test", "zoe@x.test"]);
    expect(mails[0]!.payload).toMatchObject({ subject: "Le devis", message: "Voici le devis" });
    expect(JSON.stringify(mails[0]!.payload)).not.toContain("zoe@x.test");
    expect((await call("POST", mailUrl, { token: plain.body.token, emails: ["paul@x.test"] })).status).toBe(401);

    // The receipt works for a link copied by hand, and can be switched on after sending.
    await own("PUT", "/v2/me/profile", { displayName: "Admin", email: "admin@x.test" });
    const receiptUrl = `/v2/transfers/${plain.body.transfer.id}/receipt`;
    const download = async (token: string, fileId: string) => {
      const started = await call("POST", `/v2/public/transfers/${token}/downloads`, { fileId });
      expect(started.status, started.text).toBeLessThan(300);
      const id = (started.body.session ?? started.body.download).id as string;
      const ended = await call("POST", `/v2/public/transfers/${token}/downloads/${id}/complete`, { downloadedBytes: 30, verified: true });
      expect(ended.status, ended.text).toBeLessThan(300);
    };
    expect((await own("PUT", receiptUrl, { enabled: false })).body).toEqual({ receipt: false });
    await download(plain.body.token, files[0]!);
    expect(await jobs("DOWNLOAD_COMPLETED")).toHaveLength(0);
    expect((await own("PUT", receiptUrl, { enabled: true })).body).toEqual({ receipt: true });
    await download(plain.body.token, files[0]!);
    expect((await jobs("DOWNLOAD_COMPLETED")).map((job) => job.recipient)).toEqual(["admin@x.test"]);

    // A guest gets each right separately; a receipt needs a proven address.
    const pass = { label: "Claire", expiresAt: futureDate(7), maxUploadBytes: 1_000, maxFiles: 3, transferExpiryDays: 7, transferMaxDownloads: 5 };
    expect((await own("POST", "/v2/guest-passes", { ...pass, allowGuestReceipt: true })).body.error.code).toBe("GUEST_RECEIPT_REQUIRES_RESERVED");
    const link = await own("POST", "/v2/guest-passes", { ...pass, guestEmailLimit: 1, allowGuestReceipt: true, restrictToRecipients: true, recipientEmails: ["claire@x.test"] });
    expect(link.status, link.text).toBe(201);
    const publicUrl = `/v2/public/guest-passes/${link.body.token}`;
    await call("POST", `${publicUrl}/access-code`, { email: "claire@x.test" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const code = (await jobs("LINK_CODE")).at(-1)!.payload.accessCode;
    const { accessToken } = (await call("POST", `${publicUrl}/access`, { email: "claire@x.test", code })).body;
    expect((await call("GET", publicUrl, undefined, { "x-link-access": accessToken })).body).toMatchObject({ guestEmailLimit: 1, allowGuestReceipt: true });
    const { claimToken } = (await call("POST", `${publicUrl}/claim`, { fileCount: 1, totalSizeBytes: 30 }, { "x-link-access": accessToken })).body;
    const guestFile = await upload({ kind: "GUEST_PASS", token: link.body.token, claimToken });
    const sent = await call("POST", `${publicUrl}/complete`, { fileIds: [guestFile], security: {}, receipt: true }, { "x-claim-token": claimToken });
    expect(sent.status, sent.text).toBe(200);
    const guestMail = (emails: string[], proof: string) => call("POST", `/v2/public/transfers/${sent.body.transfer.id}/email`, { token: sent.body.token, emails }, { "x-mail-token": proof });
    expect((await guestMail(["leo@x.test"], "wrong-token-wrong-token-wrong-token")).status).toBe(404);
    expect((await guestMail(["leo@x.test", "mia@x.test"], sent.body.mailToken)).body.error.code).toBe("GUEST_EMAIL_LIMIT");
    expect((await guestMail(["leo@x.test"], sent.body.mailToken)).body).toEqual({ sent: 1 });
    expect((await guestMail(["mia@x.test"], sent.body.mailToken)).body.error.code).toBe("GUEST_EMAIL_LIMIT");
    await download(sent.body.token, guestFile);
    expect((await jobs("DOWNLOAD_COMPLETED")).map((job) => job.recipient).sort()).toEqual(["admin@x.test", "claire@x.test"]);
    // The link owner sees neither the addresses nor the proof.
    const listed = (await own("GET", "/v2/transfers")).body.items.find((item: { id: string }) => item.id === sent.body.transfer.id);
    expect(JSON.stringify(listed)).not.toMatch(/claire@|guestMailTokenHash|emailedCount/u);
    await harness.app.close();
  });

  it("opens accounts by e-mail domain, only once the domain and the address are proven", async () => {
    const dns = new Map<string, string>();
    const harness = await createHarness({}, undefined, async (name) => (dns.has(name) ? [[dns.get(name)!]] : []));
    const headers = authHeaders(await bootstrapAndLogin(harness));
    const call = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, extra: object = headers) => {
      const response = await harness.app.inject({ method, url, headers: extra as Record<string, string>, ...(payload ? { payload } : {}) });
      return { status: response.statusCode, body: response.body ? response.json() : null };
    };
    const visitor = (url: string, payload: object) => call("POST", url, payload, {});
    const password = "correct horse battery staple";
    const profile = async (id: string) => expect((await call("PUT", `/v2/admin/account-types/${id}`, { id, label: id, description: "", role: "USER", enabled: true, limits: {}, policies: {} })).status).toBeLessThan(300);
    await profile("TEAM"); await profile("VIP");
    const codes = async (email: string) => (await harness.repository.listRecords<{ kind: string; recipient: string; payload: { accessCode: string } }>("notification")).map((r) => r.data).filter((job) => job.kind === "LINK_CODE" && job.recipient === email).map((job) => job.payload.accessCode);
    const signup = async (email: string) => {
      const before = await codes(email);
      const asked = await visitor("/v2/auth/signup/request", { email });
      expect(asked.status, JSON.stringify(asked.body)).toBe(202);
      const code = (await codes(email)).find((item) => !before.includes(item));
      return visitor("/v2/auth/signup/complete", { email, code, displayName: "Claire", password });
    };

    expect((await visitor("/v2/auth/signup/request", { email: "claire@acme.test" })).body.error.code).toBe("SIGNUP_UNAVAILABLE");
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });

    // A new domain opens nothing by itself, and neither does an automatic rule before the DNS proof.
    expect((await call("POST", "/v2/admin/domains", { domain: "Acme.test" })).status).toBe(201);
    expect((await call("POST", "/v2/admin/domains", { domain: "acme.test" })).status).toBe(409);
    expect((await call("PUT", "/v2/admin/domains/acme.test", { signup: "AUTO", accountTypeId: "ADMIN", profileSync: "ALWAYS" })).body.error.code).toBe("DOMAIN_PROFILE_FORBIDDEN");
    expect((await call("PUT", "/v2/admin/domains/acme.test", { signup: "AUTO", accountTypeId: "TEAM", profileSync: "ALWAYS" })).status).toBe(200);
    expect((await visitor("/v2/auth/signup/request", { email: "claire@acme.test" })).body).toEqual({ outcome: "INVITE" });
    expect(await codes("claire@acme.test")).toEqual([]);
    expect((await call("POST", "/v2/admin/domains/acme.test/verify")).body.verified).toBe(false);
    const card = (await call("GET", "/v2/admin/domains")).body.items[0];
    dns.set(card.dnsRecord.name, card.dnsRecord.value);
    expect((await call("POST", "/v2/admin/domains/acme.test/verify")).body.verified).toBe(true);
    expect((await call("GET", "/v2/public/config", undefined, {})).body.signupOpen).toBe(true);

    // The code proves the address; the account opens with the domain's profile and signs in by e-mail.
    await visitor("/v2/auth/signup/request", { email: "claire@acme.test" });
    const [code] = await codes("claire@acme.test");
    expect((await visitor("/v2/auth/signup/complete", { email: "claire@acme.test", code: code === "000000" ? "111111" : "000000", displayName: "Claire", password })).body.error.code).toBe("SIGNUP_CODE_INVALID");
    expect((await visitor("/v2/auth/signup/complete", { email: "claire@acme.test", code, displayName: "Claire", password })).body).toEqual({ outcome: "CREATED", username: "claire" });
    const login = await harness.app.inject({ method: "POST", url: "/v2/auth/login", payload: { username: "claire@acme.test", password } });
    expect(login.statusCode, login.body).toBe(200);
    expect(login.json().user).toMatchObject({ username: "claire", accountTypeId: "TEAM", role: "USER" });
    expect((await signup("claire@acme.test")).body.error.code).toBe("SIGNUP_ACCOUNT_EXISTS");
    const claire = login.json().user.id as string;
    const own = { cookie: String(login.headers["set-cookie"]).split(";")[0]!, "x-csrf-token": login.json().csrfToken as string };
    expect((await call("PUT", "/v2/me/profile", { displayName: "Claire", email: "claire@other.test" }, own)).body.error.code).toBe("EMAIL_MANAGED_BY_DOMAIN");

    // The profile follows the domain, until an administrator chooses one by hand.
    const typeOf = async () => (await harness.repository.getRecord<UserV2>("user", claire))!.data.accountTypeId;
    const rule = (accountTypeId: string, signupRule = "AUTO") => call("PUT", "/v2/admin/domains/acme.test", { signup: signupRule, accountTypeId, profileSync: "ALWAYS" });
    expect((await rule("VIP")).body.moved).toBe(1);
    expect(await typeOf()).toBe("VIP");
    await call("PATCH", `/v2/admin/users/${claire}`, { accountTypeId: "STANDARD" });
    expect((await rule("TEAM")).body.moved).toBe(0);
    expect(await typeOf()).toBe("STANDARD");
    expect((await call("POST", `/v2/admin/users/${claire}/follow-domain`)).body.user).toMatchObject({ accountTypeId: "TEAM", profileSource: "DOMAIN" });
    expect((await call("DELETE", "/v2/admin/account-types/TEAM")).body.error.code).toBe("ACCOUNT_TYPE_IN_USE");

    // On approval, nothing opens before an administrator says so.
    await rule("TEAM", "APPROVAL");
    expect((await signup("paul@acme.test")).body).toEqual({ outcome: "PENDING" });
    expect((await call("POST", "/v2/admin/domains/test", { email: "a@sub.acme.test" })).body).toMatchObject({ domainId: "*", outcome: "INVITE" });
    // Without its card, the domain's accounts stay with the profile they have.
    expect((await call("DELETE", "/v2/admin/domains/acme.test")).status).toBe(200);
    expect(await typeOf()).toBe("TEAM");
    expect((await harness.repository.getRecord<UserV2>("user", claire))!.data.domainId).toBeUndefined();
    await harness.app.close();
  });

  it("signs in through an identity provider, with exceptions by group and no way to be locked out", async () => {
    const client = { id: "s3aled", secret: "client-secret" };
    const provider = await startFakeOidc(client);
    const dns = new Map<string, string>();
    const harness = await createHarness({}, undefined, async (name) => (dns.has(name) ? [[dns.get(name)!]] : []));
    try {
      const admin = await bootstrapAndLogin(harness);
      const headers = authHeaders(admin);
      const call = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, extra: object = headers) => {
        const response = await harness.app.inject({ method, url, headers: extra as Record<string, string>, ...(payload ? { payload } : {}) });
        return { status: response.statusCode, body: response.body ? response.json() : null };
      };
      const password = "correct horse battery staple";
      const cookiesOf = (response: { headers: Record<string, unknown> }) => ([] as string[]).concat((response.headers["set-cookie"] as string | string[] | undefined) ?? []).map((item) => item.split(";")[0]!);
      /** The whole trip of a browser: our page, the provider, and back. */
      const trip = async (options: { test?: boolean; dropCookie?: boolean; state?: string } = {}) => {
        const start = await harness.app.inject({ method: "GET", url: `/v2/auth/oidc/corp/start${options.test ? "?test=1" : ""}`, ...(options.test ? { headers: { cookie: admin.cookie } } : {}) });
        expect(start.statusCode, start.body).toBe(303);
        const there = await fetch(String(start.headers.location), { redirect: "manual" });
        const back = new URL(there.headers.get("location")!);
        if (options.state) back.searchParams.set("state", options.state);
        const end = await harness.app.inject({ method: "GET", url: back.pathname + back.search, headers: { cookie: options.dropCookie ? "" : cookiesOf(start).join("; ") } });
        const cookies = cookiesOf(end);
        return { result: new URL(String(end.headers.location)).searchParams.get("sso"), session: cookies.find((item) => item.startsWith("s3aled_session=")), link: cookies.find((item) => item.startsWith("s3aled_oidc=") && item.length > 20) };
      };
      const me = async (session?: string) => (await call("GET", "/v2/auth/me", undefined, { cookie: session ?? "" })).body.user;
      for (const id of ["TEAM", "VIP"]) await call("PUT", `/v2/admin/account-types/${id}`, { id, label: id, description: "", role: "USER", enabled: true, limits: {}, policies: {} });
      const connector = { label: "Corp", preset: "OTHER", issuer: provider.issuer, clientId: client.id, clientSecret: client.secret, scopes: "openid email profile", enabled: true, fields: { email: "email", name: "name", groups: "groups" }, groupNames: {} };
      const saved = await call("PUT", "/v2/admin/oidc/corp", connector);
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(JSON.stringify(saved.body)).not.toContain(client.secret);
      expect(JSON.stringify(await harness.repository.getSetting("connector:oidc:secret:corp"))).not.toContain(client.secret);
      expect((await call("PUT", "/v2/admin/oidc/bad", { ...connector, issuer: "http://example.com" })).body.error.code).toBe("OIDC_ADDRESS_INVALID");

      const base = { signup: "AUTO", accountTypeId: "TEAM", profileSync: "ALWAYS", signIn: "OIDC_OPTIONAL", connectorId: "corp" };
      const exceptions = [
        { id: "vip", label: "Direction", enabled: true, match: "ALL", conditions: [{ field: "GROUP", values: ["bosses"] }], actions: { accountTypeId: "VIP", expiresInDays: 30 } },
        { id: "ext", label: "Externes", enabled: true, match: "ALL", conditions: [{ field: "ADDRESS", values: ["ext-*"] }], actions: { signIn: "PASSWORD", signup: "REFUSED" } },
      ];
      const rule = (change: object = {}) => call("PUT", "/v2/admin/domains/acme.test", { ...base, exceptions, ...change });
      await call("POST", "/v2/admin/domains", { domain: "acme.test" });
      expect((await rule()).status).toBe(200);

      // Before the DNS proof the domain grants nothing, the provider's word included.
      provider.person = { sub: "u-1", email: "Claire@acme.test", name: "Claire", groups: ["staff"] };
      expect((await trip()).result).toBe("OIDC_DOMAIN_NOT_ALLOWED");
      // Group exceptions come after the sign-in: they cannot choose it.
      expect((await rule({ exceptions: [{ ...exceptions[0], actions: { signIn: "PASSWORD" } }] })).status).toBe(400);
      expect((await rule({ signIn: "OIDC_REQUIRED" })).body.error.code).toBe("DOMAIN_NOT_VERIFIED");
      const { name, value } = (await call("GET", "/v2/admin/domains")).body.items[0].dnsRecord;
      dns.set(name, value);
      await call("POST", "/v2/admin/domains/acme.test/verify");
      expect((await call("GET", "/v2/public/config", undefined, {})).body.sso).toEqual([{ id: "corp", label: "Corp" }]);

      // A new person: account opened with the domain's profile, without a password.
      const first = await trip();
      expect(first.result).toBe("OK");
      const claire = await me(first.session);
      expect(claire).toMatchObject({ username: "claire", displayName: "Claire", email: "claire@acme.test", accountTypeId: "TEAM", role: "USER", passwordless: true });
      expect((await call("POST", `/v2/admin/users/${claire.id}/reset-password`, { newPassword: password })).body.error.code).toBe("PASSWORDLESS_ACCOUNT");
      // Same identifier, new address and new group: same account, and the profile follows the group.
      provider.person = { sub: "u-1", email: "claire.new@acme.test", name: "Claire", groups: ["staff", "bosses"] };
      expect(await me((await trip()).session)).toMatchObject({ id: claire.id, accountTypeId: "VIP" });
      // Groups missing: the exception is skipped, noted, and the rule of the domain applies.
      provider.person = { sub: "u-1", email: "claire@acme.test" };
      expect(await me((await trip()).session)).toMatchObject({ accountTypeId: "TEAM" });
      const audit = async (action: string) => (await harness.repository.listRecords<{ action: string; metadata: unknown }>("audit")).map((item) => item.data).filter((item) => item.action === action);
      expect(JSON.stringify(await audit("domain.exception_skipped"))).toContain("Direction");
      // Saving the card again keeps what a group decided until the next sign-in.
      provider.person = { sub: "u-1", email: "claire@acme.test", groups: ["bosses"] };
      await trip();
      expect((await rule()).body.moved).toBe(0);
      expect((await call("POST", "/v2/admin/domains/test", { email: "new@acme.test", groups: ["bosses"] })).body).toMatchObject({ accountTypeId: "VIP", exceptionLabel: "Direction", signIn: "OIDC_OPTIONAL" });
      expect((await call("POST", "/v2/admin/domains/test", { email: "ext-1@acme.test" })).body).toMatchObject({ outcome: "REFUSED", signIn: "PASSWORD" });
      expect((await call("POST", "/v2/admin/domains/test", { email: "a@lab.acme.test" })).body.domainId).toBe("*");

      // A known address is never enough: the password of the existing account is asked once.
      const paul = (await call("POST", "/v2/admin/users", { username: "paul", displayName: "Paul", email: "paul@acme.test", role: "USER", password, accountTypeId: "STANDARD", initialCreditMicros: 0, accountExpiresAt: null, forcePasswordChange: false })).body.user;
      provider.person = { sub: "u-2", email: "paul@acme.test", name: "Paul" };
      const linking = await trip();
      expect(linking).toMatchObject({ result: "LINK", session: undefined });
      expect((await call("POST", "/v2/auth/oidc/link", { password: "wrong password" }, { cookie: linking.link })).status).toBe(401);
      expect((await call("POST", "/v2/auth/oidc/link", { password }, {})).body.error.code).toBe("OIDC_FLOW_EXPIRED");
      expect((await call("POST", "/v2/auth/oidc/link", { password }, { cookie: linking.link })).body.user.id).toBe(paul.id);
      const paulAgain = await trip();
      expect((await me(paulAgain.session)).id).toBe(paul.id);

      // Forged or replayed answers are refused.
      expect((await trip({ dropCookie: true })).result).toBe("OIDC_FLOW_EXPIRED");
      expect((await trip({ state: "other" })).result).toBe("OIDC_FLOW_EXPIRED");
      for (const tamper of [
        () => ({ breakSignature: true }),
        () => ({ header: { alg: "none" } }),
        () => ({ header: { alg: "HS256" } }),
        (claims: Record<string, unknown>) => ({ claims: { ...claims, aud: "another" } }),
        (claims: Record<string, unknown>) => ({ claims: { ...claims, iss: "https://evil.test" } }),
        (claims: Record<string, unknown>) => ({ claims: { ...claims, exp: 1 } }),
        (claims: Record<string, unknown>) => ({ claims: { ...claims, nonce: "other" } }),
      ]) {
        provider.tamper = tamper;
        expect(await trip()).toMatchObject({ result: "OIDC_PROVIDER_FAILED", session: undefined });
      }
      provider.tamper = undefined;
      provider.person = { sub: "u-9", email: "nina@acme.test", email_verified: false };
      expect((await trip()).result).toBe("OIDC_EMAIL_UNVERIFIED");
      provider.person = { sub: "u-9", email: "nina@other.test", email_verified: true };
      expect((await trip()).result).toBe("OIDC_DOMAIN_NOT_ALLOWED");

      // Mandatory: only once a complete sign-in worked and a rescue account exists.
      expect((await rule({ signIn: "OIDC_REQUIRED" })).body.error.code).toBe("RESCUE_ACCOUNT_REQUIRED");
      expect((await call("PUT", "/v2/admin/rescue-account", { userId: paul.id })).body.error.code).toBe("RESCUE_ACCOUNT_INVALID");
      expect((await call("PUT", "/v2/admin/rescue-account", { userId: admin.userId })).body.rescueAccountId).toBe(admin.userId);
      await call("PATCH", `/v2/admin/users/${admin.userId}`, { email: "admin@acme.test" });
      expect((await rule({ signIn: "OIDC_REQUIRED" })).status).toBe(200);
      const signIn = (username: string) => call("POST", "/v2/auth/login", { username, password }, {});
      expect((await signIn("paul")).body.error.code).toBe("OIDC_REQUIRED");
      expect((await signIn("admin")).status).toBe(200);
      const paulSession = { cookie: paulAgain.session, "x-csrf-token": (await call("POST", "/v2/auth/csrf", undefined, { cookie: paulAgain.session })).body.csrfToken };
      expect((await call("PUT", "/v2/me/profile", { displayName: "Paul", email: "paul@gmail.test" }, paulSession)).body.error.code).toBe("EMAIL_MANAGED_BY_DOMAIN");
      expect((await call("PUT", "/v2/admin/rescue-account", { userId: null })).body.error.code).toBe("RESCUE_ACCOUNT_REQUIRED");
      expect((await call("DELETE", `/v2/admin/users/${admin.userId}`)).status).toBe(409);
      expect((await call("DELETE", "/v2/admin/oidc/corp")).body.error.code).toBe("OIDC_IN_USE");
      expect((await call("PUT", "/v2/admin/oidc/corp", { ...connector, clientSecret: undefined, enabled: false })).body.error.code).toBe("OIDC_IN_USE");
      expect((await call("PUT", "/v2/admin/oidc/corp", { ...connector, issuer: "https://another.test" })).body.error.code).toBe("OIDC_ISSUER_LOCKED");

      // On approval the provider's identity waits with the request; a test never opens an account.
      expect((await rule({ signup: "APPROVAL" })).status).toBe(200);
      provider.person = { sub: "u-3", email: "zoe@acme.test", name: "Zoé" };
      expect((await trip({ test: true })).result).toBe("TEST_OK");
      expect((await trip()).result).toBe("PENDING");
      const [pending] = (await call("GET", "/v2/admin/domains")).body.signups;
      expect(Object.keys(pending)).not.toContain("external");
      await call("POST", `/v2/admin/signups/${pending.id}/approve`);
      const zoe = await trip();
      expect(await me(zoe.session)).toMatchObject({ email: "zoe@acme.test", passwordless: true });
      await call("PATCH", `/v2/admin/users/${(await me(zoe.session)).id}`, { status: "DISABLED" });
      expect((await trip()).result).toBe("OIDC_ACCOUNT_CLOSED");
    } finally { await harness.app.close(); await provider.close(); }
  });

  it("asks a second-step code once, and each code only once", async () => {
    const harness = await createHarness();
    const headers = authHeaders(await bootstrapAndLogin(harness));
    const post = (url: string, payload?: object, extra: Record<string, string> = headers) => harness.app.inject({ method: "POST", url, headers: extra, ...(payload ? { payload } : {}) });
    const { secret } = (await post("/v2/me/two-factor")).json() as { secret: string };
    const bits = [...secret].map((letter) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0")).join("");
    const key = Buffer.from(bits.match(/.{8}/gu)!.map((byte) => Number.parseInt(byte, 2)));
    // RFC 6238, appendix B.
    expect(totpCode(Buffer.from("12345678901234567890"), Math.floor(1111111109 / 30))).toBe("081804");
    const step = Math.floor(Date.now() / 30_000);
    const enabled = await post("/v2/me/two-factor/confirm", { code: totpCode(key, step - 1) });
    expect(enabled.statusCode, enabled.body).toBe(200);
    const { recoveryCodes } = enabled.json() as { recoveryCodes: string[] };
    const login = async (code?: string) => { const response = await post("/v2/auth/login", { username: "admin", password: "correct horse battery staple", ...(code ? { code } : {}) }, {}); return response.statusCode === 200 ? "OK" : response.json().error.code; };
    expect(await login()).toBe("TWO_FACTOR_REQUIRED");
    expect(await login(totpCode(key, step - 1))).toBe("TWO_FACTOR_INVALID");
    expect(await login(totpCode(key, step))).toBe("OK");
    expect(await login(totpCode(key, step))).toBe("TWO_FACTOR_INVALID");
    expect(await login(recoveryCodes[0]!.toLowerCase())).toBe("OK");
    expect(await login(recoveryCodes[0])).toBe("TWO_FACTOR_INVALID");
    expect((await harness.app.inject({ method: "GET", url: "/v2/admin/users", headers })).body).not.toMatch(/recoveryHashes|twoFactorPending|lastStep/u);
    expect((await post("/v2/me/two-factor/disable", { code: recoveryCodes[1]! })).statusCode).toBe(204);
    expect(await login()).toBe("OK");
    await harness.app.close();
  });

  it("asks an administrator before opening accounts of other domains", async () => {
    const harness = await createHarness();
    const headers = authHeaders(await bootstrapAndLogin(harness));
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });
    const admin = (method: "GET" | "POST" | "PUT", url: string, payload?: object) => harness.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    // Even set to automatic, "all other domains" can never be proven: each account is validated.
    expect((await admin("PUT", "/v2/admin/domains/*", { signup: "AUTO", accountTypeId: "STANDARD", profileSync: "ALWAYS" })).statusCode).toBe(200);
    const email = "leo@gmail.test", password = "correct horse battery staple";
    const request = async () => {
      await harness.app.inject({ method: "POST", url: "/v2/auth/signup/request", payload: { email } });
      const code = (await harness.repository.listRecords<{ kind: string; createdAt: string; payload: { accessCode: string } }>("notification")).map((r) => r.data).filter((job) => job.kind === "LINK_CODE").at(-1)!.payload.accessCode;
      return harness.app.inject({ method: "POST", url: "/v2/auth/signup/complete", payload: { email, code, displayName: "Léo", password } });
    };
    expect((await request()).json()).toEqual({ outcome: "PENDING" });
    const signIn = () => harness.app.inject({ method: "POST", url: "/v2/auth/login", payload: { username: email, password } });
    expect((await signIn()).statusCode).toBe(401);
    const listed = await admin("GET", "/v2/admin/domains");
    expect(listed.body).not.toContain("passwordHash");
    const [pending] = listed.json().signups;
    expect(pending).toMatchObject({ email, displayName: "Léo", domainId: "*" });
    expect((await admin("POST", `/v2/admin/signups/${pending.id}/approve`)).json()).toEqual({ username: "leo" });
    expect((await signIn()).statusCode).toBe(200);
    expect((await admin("GET", "/v2/admin/domains")).json().signups).toEqual([]);
    expect((await admin("PUT", "/v2/admin/domains/*", { signup: "REFUSED", accountTypeId: "STANDARD", profileSync: "ALWAYS" })).statusCode).toBe(200);
    expect((await admin("POST", "/v2/admin/users", { username: "zoe", displayName: "Zoé", email: "zoe@gmail.test", role: "USER", password, accountTypeId: "STANDARD", initialCreditMicros: 0, accountExpiresAt: null })).json().error.code).toBe("DOMAIN_REFUSED");
    await harness.app.close();
  });

  it("closes receiving links when the profile forbids them, and tells the owner about a deposit", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    await fundAdmin(harness, auth);
    const headers = authHeaders(auth);
    const patchUser = async (change: object) => {
      const record = (await harness.repository.getRecord<UserV2>("user", auth.userId))!;
      await harness.repository.putRecord("user", auth.userId, { ...record.data, ...change }, {
        status: record.data.status, createdAt: record.data.createdAt, updatedAt: record.data.updatedAt,
      });
    };
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });
    await patchUser({ email: "owner@example.com" });
    const create = () => harness.app.inject({
      method: "POST", url: "/v2/file-requests", headers,
      payload: { label: "Contrats", expiresAt: futureDate(3), maxSubmissionBytes: 1_000, maxFilesPerSubmission: 3, maxSubmissions: 5, encryptionPolicy: "ALLOWED", integrityPolicy: "ALLOWED", requireSubmitterName: false, requireSubmitterEmail: false },
    });
    const created = await create();
    expect(created.statusCode, created.body).toBe(201);
    const base = `/v2/public/file-requests/${encodeURIComponent(created.json().token)}`;
    const start = () => harness.app.inject({ method: "POST", url: `${base}/submissions`, payload: { submitterName: "Alice", fileCount: 1, totalSizeBytes: 20 } });

    const started = (await start()).json();
    const upload = (await harness.app.inject({
      method: "POST", url: "/v2/uploads",
      payload: { fileName: "piece.txt", sizeBytes: 20, mimeType: "text/plain", integrityMode: "sha256", source: { kind: "FILE_REQUEST", token: created.json().token, submissionId: started.submission.id, submissionToken: started.submissionToken } },
    })).json();
    harness.storage.objects.set(harness.storage.lastPutObjectKey, { sizeBytes: 20 });
    const file = await harness.app.inject({ method: "POST", url: `/v2/uploads/${upload.upload.id}/complete`, headers: { "x-upload-token": upload.uploadToken }, payload: { integrity: { sha256: "b".repeat(64) } } });
    expect(file.statusCode, file.body).toBe(200);
    const done = await harness.app.inject({ method: "POST", url: `${base}/submissions/${started.submission.id}/complete`, headers: { "x-submission-token": started.submissionToken }, payload: { fileIds: [file.json().file.id] } });
    expect(done.statusCode, done.body).toBe(200);
    const jobs = (await harness.repository.listRecords<{ kind: string; recipient: string; payload: object }>("notification")).map((record) => record.data);
    expect(jobs.filter((job) => job.kind === "FILE_RECEIVED")).toEqual([expect.objectContaining({ recipient: "owner@example.com", payload: { submitterName: "Alice", fileCount: 1, requestLabel: "Contrats" } })]);

    await patchUser({ limitOverrides: { canCreateFileRequests: false, canCreateGuestPasses: false } });
    expect((await create()).json().error?.code).toBe("FILE_REQUESTS_FORBIDDEN");
    expect((await start()).json().error?.code).toBe("FILE_REQUEST_UNAVAILABLE");
    expect((await harness.app.inject({ url: base })).statusCode).toBe(410);
    await harness.app.close();
  });

  it("reserves a guest link to its recipients, one link at a time", async () => {
    const harness = await createHarness();
    const headers = authHeaders(await bootstrapAndLogin(harness));
    const app = await harness.repository.getSetting<Record<string, unknown>>("app");
    await harness.repository.putSetting("app", { ...app, smtp: { ...(app!.smtp as object), enabled: true, host: "127.0.0.1", port: 1, fromEmail: "a@b.test" } });
    const post = (url: string, payload: object, extra: Record<string, string> = {}) => harness.app.inject({ method: "POST", url, headers: extra, payload });
    const links: Array<{ url: string; access: string }> = [];
    for (const email of ["alice@example.com", "bob@example.com"]) {
      const created = await post("/v2/guest-passes", {
        label: "Envoi réservé", expiresAt: futureDate(7), maxUploadBytes: 1_000, maxFiles: 1, transferExpiryDays: 1, transferMaxDownloads: 1,
        recipientEmails: [email], restrictToRecipients: true,
      }, headers);
      expect(created.statusCode, created.body).toBe(201);
      const url = `/v2/public/guest-passes/${encodeURIComponent(created.json().token)}`;
      expect((await post(`${url}/access-code`, { email })).statusCode).toBe(202);
      const code = await vi.waitFor(async () => {
        const mail = (await harness.repository.listRecords<{ kind: string; recipient: string; payload: Record<string, string> }>("notification")).find(({ data }) => data.kind === "LINK_CODE" && data.recipient === email);
        expect(mail).toBeDefined();
        return mail!.data.payload.accessCode!;
      });
      links.push({ url, access: (await post(`${url}/access`, { email, code })).json().accessToken });
    }
    const [alice, bob] = links as [typeof links[0], typeof links[0]];
    const claim = (access?: string) => post(`${alice.url}/claim`, { fileCount: 1, totalSizeBytes: 30 }, access ? { "x-link-access": access } : {});
    for (const wrong of [undefined, bob.access, "invented-token"]) {
      const read = await harness.app.inject({ url: alice.url, headers: wrong ? { "x-link-access": wrong } : {} });
      expect(read.json()).toEqual({ locked: true, codeAvailable: true });
      expect((await claim(wrong)).json().error?.code).toBe("LINK_ACCESS_REQUIRED");
    }
    // Finishing a send needs the claim, which only a verified guest obtains.
    expect((await post(`${alice.url}/complete`, { fileIds: ["fil_x"] }, { "x-link-access": alice.access })).statusCode).toBeGreaterThanOrEqual(400);
    expect((await harness.app.inject({ url: alice.url, headers: { "x-link-access": alice.access } })).json()).toMatchObject({ label: "Envoi réservé" });
    const claimed = await claim(alice.access);
    expect(claimed.statusCode, claimed.body).toBe(200);
    expect(claimed.json().claimToken).toEqual(expect.any(String));
    await harness.app.close();
  });

  it("closes and then forgets receiving links and technical records", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const put = (type: string, id: string, data: object, status: string, when: string) =>
      harness.repository.putRecord(type, id, { id, ownerId: auth.userId, createdAt: when, updatedAt: when, ...data }, { ownerId: auth.userId, status, createdAt: when, updatedAt: when });
    const exists = async (type: string, id: string) => Boolean(await harness.repository.getRecord(type, id));
    await put("file_request", "req_recent", { tokenHash: "a", status: "ACTIVE", expiresAt: at(-1), filesDeleteAt: at(6) }, "ACTIVE", at(-10));
    await put("file_request", "req_old", { tokenHash: "b", status: "EXPIRED", expiresAt: at(-40), filesDeleteAt: at(-33) }, "EXPIRED", at(-50));
    await put("file_request", "req_gone", { tokenHash: "c", status: "DELETED", expiresAt: at(5) }, "DELETED", at(-1));
    await put("file_request_submission", "sub_old", { requestId: "req_old", fileIds: [], state: "COMPLETED", submitterEmail: "x@y.test", expiresAt: at(-40) }, "COMPLETED", at(-45));
    await put("guest_pass", "gps_used", { status: "CONSUMED", consumedAt: at(-31), expiresAt: at(5) }, "CONSUMED", at(-31));
    await put("guest_pass", "gps_new", { status: "CONSUMED", consumedAt: at(-2), expiresAt: at(5) }, "CONSUMED", at(-2));
    await put("transfer", "trn_1", { fileIds: [], status: "ACTIVE", costEstimateId: "est_used", expiresAt: at(5) }, "ACTIVE", at(-40));
    await put("cost_estimate", "est_used", {}, "ACTIVE", at(-40));
    await put("cost_estimate", "est_old", {}, "ACTIVE", at(-40));
    await put("session", "ses_old", { userId: auth.userId }, "REVOKED", at(-40));
    await put("notification", "ntf_retry", { state: "FAILED", attempts: 2 }, "FAILED", at(-40));
    const run = await harness.app.inject({ method: "POST", url: "/v2/admin/maintenance/run", headers: authHeaders(auth) });
    expect(run.statusCode, run.body).toBe(200);
    expect(run.json().purged ?? run.json().maintenance?.purged).toMatchObject({ failedSteps: [] });
    for (const [type, id, kept] of [
      ["file_request", "req_recent", true], ["file_request", "req_old", false], ["file_request", "req_gone", false], ["file_request_submission", "sub_old", false],
      ["guest_pass", "gps_used", false], ["guest_pass", "gps_new", true], ["cost_estimate", "est_used", true], ["cost_estimate", "est_old", false],
      ["session", "ses_old", false], ["notification", "ntf_retry", true],
    ] as const) expect(await exists(type, id), id).toBe(kept);
    const request = (await harness.app.inject({ url: "/v2/file-requests", headers: authHeaders(auth) })).json().items[0];
    expect(request).toMatchObject({ id: "req_recent", status: "EXPIRED" });
    expect(new Date(request.removedAt).getTime()).toBeGreaterThan(Date.now() + 28 * 86_400_000);
    await harness.app.close();
  });

  it("names what the journal shows, without the titles other accounts gave", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const headers = authHeaders(auth);
    const at = new Date().toISOString();
    for (const [id, ownerId] of [["req_mine", auth.userId], ["req_other", "usr_other"]] as const) {
      await harness.repository.putRecord("file_request", id, { id, ownerId, tokenHash: id, label: `Titre ${id}`, status: "ACTIVE", expiresAt: futureDate(2) }, { ownerId, tokenHash: id, status: "ACTIVE", createdAt: at, updatedAt: at });
      await harness.repository.putRecord("audit", `aud_${id}`, { id: `aud_${id}`, actorUserId: ownerId, action: "file_request.create", targetType: "file_request", targetId: id, metadata: {}, createdAt: at }, { status: "file_request.create", createdAt: at, updatedAt: at });
    }
    await harness.app.inject({ method: "POST", url: "/v2/auth/login", payload: { username: "MonMotDePasse", password: "wrong-password-value" } });
    const body = (await harness.app.inject({ url: "/v2/admin/audit?category=RECEIVING", headers })).json();
    expect(body.items).toHaveLength(2);
    expect(body.items.find((item: { targetId: string }) => item.targetId === "req_mine")).toMatchObject({ targetName: "Titre req_mine", actionLabel: "Demande de fichiers créée", category: "RECEIVING" });
    expect(JSON.stringify(body)).not.toContain("Titre req_other");
    const access = await harness.app.inject({ url: "/v2/admin/audit?category=ACCESS", headers });
    expect(access.json().items.map((item: { action: string }) => item.action)).toEqual(expect.arrayContaining(["auth.login", "auth.login_failed"]));
    expect(access.body).not.toContain("MonMotDePasse");
    expect(access.json().facets.actions.length).toBeGreaterThan(2);
    await harness.app.close();
  });

  it("forgets terminal transfer details before deleting its history", async () => {
    const harness = await createHarness();
    const auth = await bootstrapAndLogin(harness);
    const terminalAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await harness.repository.putRecord("transfer", "trn_retention", {
      id: "trn_retention",
      ownerId: auth.userId,
      tokenHash: "retention-token-hash",
      fileIds: ["fil_private"],
      label: "Historique conservé",
      message: "Message à oublier",
      status: "REVOKED",
      expiresAt: terminalAt,
      maxDownloads: 4,
      downloadCount: 2,
      ownerWrappedToken: "private-token-envelope",
      ownerWrappedShareSecret: "private-key-envelope",
      createdByGuest: false,
      deleteFilesOnDownloadLimit: true,
      deleteFilesOnExpiry: true,
      terminalAt,
      createdAt: terminalAt,
      updatedAt: terminalAt,
    }, { ownerId: auth.userId, tokenHash: "retention-token-hash", status: "REVOKED", createdAt: terminalAt, updatedAt: terminalAt });
    const retention = async (historyDays: number) => harness.app.inject({
      method: "PUT",
      url: "/v2/admin/settings/retention",
      headers: authHeaders(auth),
      payload: {
        orphanCleanupEnabled: true,
        orphanScanIntervalMinutes: 60,
        transferFullDetailRetentionDays: 0,
        transferCostHistoryRetentionDays: historyDays,
      },
    });
    expect((await retention(3650)).statusCode).toBe(200);
    const forgotten = await harness.app.inject({ method: "POST", url: "/v2/admin/maintenance/run", headers: authHeaders(auth) });
    expect(forgotten.json().forgottenTransferDetails).toBe(1);
    const history = (await harness.repository.getRecord<Record<string, unknown>>("transfer", "trn_retention"))?.data;
    expect(history).toMatchObject({ fileIds: [], historicalCostMicros: expect.any(Number) });
    expect(history).not.toHaveProperty("message");
    expect(history).not.toHaveProperty("ownerWrappedToken");
    await harness.repository.putRecord("transfer", "trn_retention", { ...history, detailsForgottenAt: terminalAt, updatedAt: terminalAt }, { ownerId: auth.userId, tokenHash: String(history?.tokenHash), status: "REVOKED", createdAt: terminalAt, updatedAt: terminalAt });
    expect((await retention(1)).statusCode).toBe(200);
    const purged = await harness.app.inject({ method: "POST", url: "/v2/admin/maintenance/run", headers: authHeaders(auth) });
    expect(purged.json().purgedTransferHistory).toBe(1);
    expect(await harness.repository.getRecord("transfer", "trn_retention")).toBeUndefined();
    await harness.app.close();
  });
});

async function harnessStorages(harness: { app: Awaited<ReturnType<typeof createHarness>>["app"] }, who: Parameters<typeof authHeaders>[0]) {
  return (await harness.app.inject({ method: "GET", url: "/v2/admin/storages", headers: authHeaders(who) })).json();
}

async function createHarness(environment: Record<string, string> = {}, storages?: Map<string, FakeStorage>, resolveTxt?: (name: string) => Promise<string[][]>) {
  const storage = new FakeStorage();
  const repository = new InMemoryV2Repository();
  const config = loadServerConfig({
    NODE_ENV: "test",
    SESSION_SECRET: "test-session-secret-long-enough",
    TOKEN_PEPPER: "test-token-pepper-long-enough",
    SQLITE_PATH: ":memory:",
    UPLOAD_SINGLE_THRESHOLD_BYTES: "100",
    UPLOAD_DEFAULT_PART_SIZE_BYTES: String(5 * 1024 ** 2),
    UPLOAD_MAX_FILE_SIZE_BYTES: String(1024 ** 3),
    UPLOAD_USER_QUOTA_BYTES: String(1024 ** 3),
    ...environment,
  });
  let installCode = "";
  const app = await buildV2App({
    config,
    repository,
    storage,
    onInstallCode: (code) => { installCode = code; },
    ...(storages ? { storages } : {}),
    ...(resolveTxt ? { resolveTxt } : {}),
  });
  // The assertions read the source texts: this service and its visitors speak French.
  const settings = (await repository.getSetting<{ defaultPreferences: object }>("app"))!;
  await repository.putSetting("app", { ...settings, defaultPreferences: { ...settings.defaultPreferences, locale: "fr" } });
  const inject = app.inject.bind(app) as (options: { headers?: object }) => unknown;
  app.inject = ((options: { headers?: object }) => inject({ ...options, headers: { "accept-language": "fr", ...options.headers } })) as typeof app.inject;
  return { app, storage, repository, config, installCode };
}

async function bootstrapAndLogin(
  harness: Awaited<ReturnType<typeof createHarness>>,
  finishSetup = true,
) {
  const bootstrap = await harness.app.inject({
    method: "POST",
    url: "/v2/auth/bootstrap",
    payload: {
      installCode: harness.installCode,
      username: "admin",
      displayName: "Admin",
      password: "correct horse battery staple",
    },
  });
  expect(bootstrap.statusCode).toBe(201);
  const login = await harness.app.inject({
    method: "POST",
    url: "/v2/auth/login",
    payload: { username: "admin", password: "correct horse battery staple" },
  });
  expect(login.statusCode).toBe(200);
  if (finishSetup) await harness.repository.putSetting("install:setup-pending", false);
  return {
    cookie: login.headers["set-cookie"] as string,
    csrf: login.json().csrfToken as string,
    userId: login.json().user.id as string,
  };
}

async function fundAdmin(
  harness: Awaited<ReturnType<typeof createHarness>>,
  auth: Awaited<ReturnType<typeof bootstrapAndLogin>>,
) {
  const response = await harness.app.inject({
    method: "POST",
    url: `/v2/admin/users/${auth.userId}/credits`,
    headers: authHeaders(auth),
    payload: {
      amountMicros: 100_000_000,
      reason: "Test allocation",
      idempotencyKey: `test-allocation-${auth.userId}`,
    },
  });
  expect(response.statusCode).toBe(200);
}

function authHeaders(auth: { cookie: string; csrf: string }) {
  return { cookie: auth.cookie, "x-csrf-token": auth.csrf };
}
function futureDate(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}
function estimatePayload() {
  return {
    files: [
      {
        name: "test.bin",
        sizeBytes: 1024,
        mimeType: "application/octet-stream",
      },
    ],
    expiryDays: 7,
    maxDownloads: 2,
  };
}

class FakeStorage implements ObjectStoragePort {
  readonly objects = new Map<string, ObjectMetadata>();
  lastPutObjectKey = "";
  lastPresignedPut?: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  };
  readonly presignedParts: Array<{
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    contentLength: number;
    expiresInSeconds: number;
  }> = [];
  async createPresignedPutUrl(input: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl> {
    this.lastPutObjectKey = input.objectKey;
    this.lastPresignedPut = input;
    return {
      url: `https://put.example/${input.objectKey}`,
      expiresAt: futureDate(1),
    };
  }
  readonly getSignatures: Array<{ objectKey: string; expiresInSeconds: number; responseContentDisposition?: string }> = [];
  async createPresignedGetUrl(input: {
    objectKey: string;
    expiresInSeconds: number;
    responseContentDisposition?: string;
  }): Promise<PresignedUrl> {
    this.getSignatures.push(input);
    return {
      url: `https://get.example/${input.objectKey}`,
      expiresAt: futureDate(1),
    };
  }
  async headObject(input: { objectKey: string }): Promise<ObjectMetadata> {
    const value = this.objects.get(input.objectKey);
    if (!value) throw new Error("Object missing");
    return value;
  }
  async createMultipartUpload(input: {
    objectKey: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }> {
    this.lastPutObjectKey = input.objectKey;
    return { multipartUploadId: `multi-${input.objectKey}` };
  }
  async createPresignedUploadPartUrl(input: {
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl> {
    this.presignedParts.push(input);
    return {
      url: `https://part.example/${input.objectKey}/${input.partNumber}`,
      expiresAt: futureDate(1),
    };
  }
  async completeMultipartUpload(_input: {
    objectKey: string;
    multipartUploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }): Promise<void> {}
  async abortMultipartUpload(_input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void> {}
  async listObjects(input: { prefix?: string } = {}): Promise<StoredObject[]> {
    return [...this.objects.entries()]
      .filter(([objectKey]) => !input.prefix || objectKey.startsWith(input.prefix))
      .map(([objectKey, metadata]) => ({ objectKey, ...metadata }));
  }
  async deleteObject(input: { objectKey: string }): Promise<void> {
    this.objects.delete(input.objectKey);
  }
}
