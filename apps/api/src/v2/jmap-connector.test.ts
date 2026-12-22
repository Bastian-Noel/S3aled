import { afterEach, describe, expect, it, vi } from "vitest";
import { encryptServerSecret } from "@s3aled/auth";
import type { AppSettingsV2 } from "@s3aled/domain";
import type { V2Context } from "./core.js";
import { jmapTransport } from "./jmap-connector.js";
import { EMAIL_SECRET_KEY } from "./smtp-connector.js";

describe("JMAP email connector", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("discovers a Stalwart session and submits an email with EmailSubmission/set", async () => {
    const session = { apiUrl: "http://127.0.0.1:8080/jmap", capabilities: { "urn:ietf:params:jmap:core": {}, "urn:ietf:params:jmap:mail": {} }, primaryAccounts: { "urn:ietf:params:jmap:mail": "account-1" } };
    const responses = [
      session,
      { methodResponses: [["Identity/get", { list: [{ id: "identity-1", email: "sender@example.test" }] }, "identities"], ["Mailbox/get", { list: [{ id: "drafts-1", role: "drafts" }] }, "mailboxes"]] },
      { methodResponses: [["Email/set", { created: { message: { id: "email-1" } } }, "create-email"], ["EmailSubmission/set", { created: { submission: { id: "submission-1" } } }, "submit-email"]] },
    ];
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(responses.shift()), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const sessionSecret = "test-session-secret-with-enough-entropy";
    const context = {
      config: { sessionSecret, settingsVariables: {} },
      repository: { getSetting: vi.fn(async (key: string) => key === EMAIL_SECRET_KEY ? { encrypted: encryptServerSecret(JSON.stringify({ password: "app-password" }), sessionSecret), updatedAt: new Date().toISOString() } : undefined) },
    } as unknown as V2Context;
    const settings = {
      transport: "JMAP", host: "http://127.0.0.1:8080", allowPrivateNetwork: true, connectionTimeoutMs: 5_000,
      authType: "PLAIN", username: "sender@example.test", fromEmail: "sender@example.test", fromName: "S3aled", replyTo: "",
    } as AppSettingsV2["smtp"];

    const transport = await jmapTransport(context, settings);
    await expect(transport.verify()).resolves.toBe(true);
    await expect(transport.sendMail({ from: { name: "S3aled", address: "sender@example.test" }, to: "recipient@example.test", subject: "Test", text: "Hello", html: "<p>Hello</p>" })).resolves.toMatchObject({ messageId: "submission-1", accepted: ["recipient@example.test"] });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]![0].toString()).toBe("http://127.0.0.1:8080/.well-known/jmap");
    const submissionBody = JSON.parse(String(fetchMock.mock.calls[2]![1]?.body));
    expect(submissionBody.methodCalls[0][0]).toBe("Email/set");
    expect(submissionBody.methodCalls[1][0]).toBe("EmailSubmission/set");
    expect(submissionBody.methodCalls[1][1].create.submission).toMatchObject({ emailId: "#message", identityId: "identity-1" });
  });
});
