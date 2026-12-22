/**
 * Texts of the application and their translations.
 *   node scripts/i18n.mjs              checks every language file (also run by the tests)
 *   node scripts/i18n.mjs todo <code>  prints what a language still has to translate, as JSON
 *   node scripts/i18n.mjs merge <code> <file.json>  adds translations, sorts them where they belong, drops unused ones
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(import.meta.url)("typescript");
const { LANGUAGES, PLURAL_SEPARATOR, languageChain } = await import(pathToFileURL(join(root, "packages/contracts/dist/messages.js")).href);
const web = join(root, "apps/web/src");
const api = join(root, "apps/api/src");
const catalogue = JSON.parse(readFileSync(join(root, "packages/contracts/src/settings-catalog.json"), "utf8"));

/** Every text given to t(), tn(), mark(), later() or laterCount() in a file. */
function textsOf(path) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const texts = [];
  const imports = [];
  (function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ["t", "tn", "mark", "later", "laterCount"].includes(node.expression.text)) {
      const text = node.arguments[["tn", "laterCount"].includes(node.expression.text) ? 1 : 0];
      // « {name} ({total}) » has nothing to translate.
      if (text && ts.isStringLiteralLike(text) && /[\p{L}«]/u.test(text.text.replace(/\{\w+\}/gu, ""))) texts.push(text.text);
    }
    if (ts.isImportDeclaration(node) && node.moduleSpecifier.text.startsWith(".")) imports.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])) imports.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  })(source);
  return { texts, imports };
}

const listFiles = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? listFiles(join(folder, entry.name)) : /\.tsx?$/u.test(entry.name) && !/\.test\./u.test(entry.name) ? [join(folder, entry.name)] : []);

/** Follows the imports of a page: what a visitor reads is separated from what only the administration shows. */
function reach(start, skip = new Set()) {
  const seen = new Set(skip);
  const texts = new Set();
  const queue = [start];
  while (queue.length) {
    const path = queue.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    const found = textsOf(path);
    for (const text of found.texts) texts.add(text);
    for (const name of found.imports) {
      const target = [".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => resolve(dirname(path), name) + end).find(existsSync);
      if (target) queue.push(target);
    }
  }
  return { texts, seen };
}

const adminPage = join(web, "admin-page.tsx");
const visitor = reach(join(web, "main.tsx"), new Set([adminPage]));
visitor.seen.delete(adminPage);
const admin = reach(adminPage, visitor.seen);
const settingTexts = (scopes) => {
  const groups = catalogue.parameters.filter((parameter) => scopes.includes(parameter.scope));
  const labels = [...catalogue.tabs, ...catalogue.groups].filter((entry) => scopes.includes(entry.scope ?? catalogue.tabs.find((tab) => tab.id === entry.tabId)?.scope));
  return [...labels.flatMap((entry) => [entry.label.fr, entry.description.fr]), ...groups.flatMap((parameter) => [...Object.values(parameter.text.fr), ...(parameter.options ?? []).map((option) => option.label.fr)])].filter(Boolean);
};
for (const text of settingTexts(["user"])) visitor.texts.add(text);
for (const text of settingTexts(["admin", "profile"])) if (!visitor.texts.has(text)) admin.texts.add(text);
for (const text of visitor.texts) admin.texts.delete(text);
const apiTexts = new Set(listFiles(api).flatMap((path) => textsOf(path).texts));

export const PARTS = [
  { name: "app", texts: visitor.texts, file: (code) => join(web, "locales", code, "app.json") },
  { name: "admin", texts: admin.texts, file: (code) => join(web, "locales", code, "admin.json") },
  { name: "api", texts: apiTexts, file: (code) => join(api, "locales", `${code}.json`) },
];
const read = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});
const isRegion = (code) => languageChain(code).length > 1;
const all = [...new Set(PARTS.flatMap((part) => [...part.texts]))];

/** What a translation must keep: the values, the marks, the e-mail variables, and no form without the count it needs. */
export function problemOf(source, translation, code) {
  if (typeof translation !== "string" || !translation.trim()) return "empty";
  const tokens = (text) => [...new Set(text.match(/\{\{[^}]+\}\}|\{\w+\}|<\/?\d>/gu) ?? [])].sort().join(" ");
  const forms = translation.split(PLURAL_SEPARATOR);
  const sources = source.split(PLURAL_SEPARATOR);
  if (sources.length === 1 && forms.length > 1) return "plural forms in a text that has none";
  const categories = new Intl.PluralRules(LANGUAGES.find((language) => language.code === code).intl).resolvedOptions().pluralCategories;
  const most = code.startsWith("ru") ? 3 : categories.length > 1 ? 2 : 1;
  if (sources.length > 1 && forms.length !== most && forms.length !== 1) return `${forms.length} plural forms instead of ${most}`;
  const wanted = tokens(sources.at(-1));
  if (tokens(forms.at(-1)) !== wanted) return `values differ: « ${tokens(forms.at(-1))} » instead of « ${wanted} »`;
  if ((source.match(/\n/gu) ?? []).length !== (translation.match(/\n/gu) ?? []).length && sources.length === 1) return "line breaks differ";
  if (/^ /u.test(source) !== /^ /u.test(translation) && !/^(?:zh|ja)/u.test(code)) return "leading space differs";
  return undefined;
}

export function check() {
  const problems = [];
  for (const { code } of LANGUAGES) {
    if (code === "fr") continue;
    for (const part of PARTS) {
      const translations = read(part.file(code));
      const where = `${code} ${part.name}`;
      for (const [source, translation] of Object.entries(translations)) {
        if (!part.texts.has(source)) problems.push(`${where}: unused « ${source.slice(0, 80)} »`);
        else { const problem = problemOf(source, translation, code); if (problem) problems.push(`${where}: ${problem} « ${source.slice(0, 80)} »`); }
      }
      if (!isRegion(code)) for (const source of part.texts) if (!(source in translations)) problems.push(`${where}: missing « ${source.slice(0, 80)} »`);
    }
  }
  return problems;
}

const [command, code, input] = process.argv.slice(2);
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (command === "todo") {
    const known = Object.assign({}, ...PARTS.map((part) => read(part.file(code))));
    console.log(JSON.stringify(all.filter((source) => !(source in known)), null, 1));
  } else if (command === "merge") {
    const added = read(resolve(input));
    const known = Object.assign({}, ...PARTS.map((part) => read(part.file(code))));
    const refused = [];
    for (const [source, translation] of Object.entries(added)) {
      const problem = problemOf(source, translation, code);
      if (problem) refused.push(`${problem} « ${source.slice(0, 90)} »`); else known[source] = translation;
    }
    for (const part of PARTS) {
      const entries = [...part.texts].filter((source) => source in known).map((source) => [source, known[source]]);
      if (!entries.length) continue;
      mkdirSync(dirname(part.file(code)), { recursive: true });
      writeFileSync(part.file(code), `${JSON.stringify(Object.fromEntries(entries), null, 1)}\n`);
    }
    console.log(`${code}: ${Object.keys(added).length - refused.length} added, ${refused.length} refused, ${all.filter((source) => !(source in known)).length} left`);
    if (refused.length) console.log(refused.join("\n"));
  } else {
    const problems = check();
    console.log(`${all.length} texts (${PARTS.map((part) => `${part.name} ${part.texts.size}`).join(", ")}), ${LANGUAGES.length} languages, ${problems.length} problems`);
    if (problems.length) { console.log(problems.slice(0, 40).join("\n")); process.exitCode = 1; }
  }
}
