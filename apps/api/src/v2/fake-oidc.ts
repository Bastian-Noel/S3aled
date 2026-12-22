/** A minimal identity provider on this machine, for the tests and the demo. Never started by the service itself. */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeOidc {
  issuer: string;
  /** What the next sign-in says about the person. */
  person: Record<string, unknown>;
  /** Changes the token before it is signed, or its signature, to check that a wrong one is refused. */
  tamper?: ((claims: Record<string, unknown>) => { claims?: Record<string, unknown>; header?: Record<string, unknown>; breakSignature?: boolean }) | undefined;
  rotateKey(): void;
  close(): Promise<void>;
}

export async function startFakeOidc(client: { id: string; secret: string }, port = 0): Promise<FakeOidc> {
  const newKey = () => ({ kid: randomBytes(6).toString("hex"), ...generateKeyPairSync("rsa", { modulusLength: 2048 }) });
  let key = newKey();
  const codes = new Map<string, { nonce: string; challenge: string; redirectUri: string; person: Record<string, unknown> }>();
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", fake.issuer);
    const json = (status: number, value: object) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)); };
    if (url.pathname === "/.well-known/openid-configuration")
      return json(200, { issuer: fake.issuer, authorization_endpoint: `${fake.issuer}/authorize`, token_endpoint: `${fake.issuer}/token`, jwks_uri: `${fake.issuer}/keys` });
    if (url.pathname === "/keys") return json(200, { keys: [{ ...key.publicKey.export({ format: "jwk" }), kid: key.kid, use: "sig" }] });
    if (url.pathname === "/authorize") {
      const code = randomBytes(16).toString("hex");
      const redirectUri = url.searchParams.get("redirect_uri") ?? "";
      codes.set(code, { nonce: url.searchParams.get("nonce") ?? "", challenge: url.searchParams.get("code_challenge") ?? "", redirectUri, person: { ...fake.person } });
      response.writeHead(303, { location: `${redirectUri}?code=${code}&state=${encodeURIComponent(url.searchParams.get("state") ?? "")}` });
      return response.end();
    }
    if (url.pathname !== "/token") return json(404, {});
    let body = "";
    request.on("data", (chunk) => { body += String(chunk); });
    request.on("end", () => {
      const form = new URLSearchParams(body);
      const granted = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");
      if (request.headers.authorization !== `Basic ${Buffer.from(`${client.id}:${client.secret}`).toString("base64")}`) return json(401, { error: "invalid_client" });
      if (!granted || granted.redirectUri !== form.get("redirect_uri") || createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") !== granted.challenge) return json(400, { error: "invalid_grant" });
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: fake.issuer, aud: client.id, iat: now, exp: now + 300, nonce: granted.nonce, ...granted.person };
      const change = fake.tamper?.(claims) ?? {};
      const signed = `${encode({ alg: "RS256", kid: key.kid, ...change.header })}.${encode(change.claims ?? claims)}`;
      const signature = sign("sha256", Buffer.from(signed), key.privateKey);
      if (change.breakSignature) signature[0]! ^= 1;
      return json(200, { access_token: "unused", token_type: "Bearer", id_token: `${signed}.${signature.toString("base64url")}` });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const fake: FakeOidc = {
    issuer: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    person: {},
    rotateKey: () => { key = newKey(); },
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
  return fake;
}
