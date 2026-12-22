import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const run = (script: string) => execFileSync(process.execPath, [resolve(import.meta.dirname, "../../../scripts", script)], { cwd: resolve(import.meta.dirname, "../../.."), encoding: "utf8" });

it("has every text in every language", () => expect(run("i18n.mjs")).toContain("0 problems"), 60_000);
it("has no broken link in the documentation", () => expect(run("check-docs.mjs")).toContain("0 broken"), 60_000);
