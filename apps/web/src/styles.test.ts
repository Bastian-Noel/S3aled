import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const files = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" }).filter((name) => /\.(?:css|tsx?)$/u.test(name) && !name.includes(".test."));
const text = (kind: RegExp) => files.filter((name) => kind.test(name)).map((name) => readFileSync(join(import.meta.dirname, name), "utf8")).join("\n");

/** A browser drops the whole rule: the text silently takes the size and colour of its parent. */
it("uses no style variable that nothing defines", () => {
  const css = text(/\.css$/u);
  const code = text(/\.tsx?$/u);
  const used = new Set([...css.matchAll(/var\((--[\w-]+)\s*\)/gu)].map((match) => match[1]!));
  expect([...used].filter((name) => !new RegExp(`(?:^|[^\\w-])${name}\\s*:`, "u").test(css) && !code.includes(name))).toEqual([]);
});
