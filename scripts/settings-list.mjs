/**
 * Writes the full list of settings, in French and English, from the catalogue the application itself uses:
 * `node scripts/settings-list.mjs` (after building packages/contracts). Same choice of settings as the search of the administration.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { SETTINGS_CATALOG } from "../packages/contracts/dist/index.js";

const flat = (value, into = {}) => { for (const [key, item] of Object.entries(value)) typeof item === "object" ? flat(item, into) : (into[key] = item); return into; };
const english = ["app", "admin"].reduce((all, name) => flat(JSON.parse(readFileSync(`apps/web/src/locales/en/${name}.json`, "utf8")), all), {});
const missing = new Set();
const say = { fr: (value) => value, en: (value) => english[value] ?? (missing.add(value), value) };

const SECTIONS = { identity: "identity", communications: "email", storage: "limits", billing: "pricing", security: "signin", operations: "operations", retention: "cleanup" };
const PATHS = [[/^pwa(\.|$)/u, "pwa"], [/^retention\./u, "cleanup"], [/^operations\./u, "operations"], [/^security\.(guestClaim|maxConcurrentDownloads|uploadSession|publicMutation|downloadStart)/u, "operations"], [/^featureFlags\.(?!passwordManagement)/u, "operations"]];
/** Order of the page, and the way there. */
const PLACES = [
  ["profile.limits", "Personnes, Profils de comptes, Limites", "People, Account profiles, Limits"],
  ["profile.uploads", "Personnes, Profils de comptes, Dépôt", "People, Account profiles, Upload"],
  ["profile.sharing", "Personnes, Profils de comptes, Partage", "People, Account profiles, Share"],
  ["profile.credits", "Personnes, Profils de comptes, Crédits et quotas", "People, Account profiles, Credits and quotas"],
  ["profile.interface", "Personnes, Profils de comptes, Interface", "People, Account profiles, Interface"],
  ["profile.customization", "Personnes, Profils de comptes, Compte et notifications", "People, Account profiles, Account and notifications"],
  ["signin", "Personnes, Connexion et mots de passe", "People, Sign-in and passwords"],
  ["limits", "Stockage, Limites", "Storage, Limits"],
  ["cleanup", "Stockage, Nettoyage", "Storage, Cleanup"],
  ["pricing", "Service, Tarification", "Service, Pricing"],
  ["email", "Service, E-mails", "Service, Emails"],
  ["operations", "Service, Exploitation", "Service, Operations"],
  ["pwa", "Service, Application installée", "Service, Installed app"],
  ["identity", "Public, Identité", "Public, Identity"],
  ["user", "Paramètres (chacun pour soi)", "Settings (each person for themselves)"],
];

const { groups, parameters } = SETTINGS_CATALOG;
const profilePaths = new Set(parameters.filter((param) => param.scope === "profile").map((param) => param.path));
const placed = new Map(PLACES.map(([id]) => [id, []]));
for (const param of parameters) {
  if (param.type === "object" || param.type === "limits") continue;
  if (param.scope === "admin" && (param.path.startsWith("globalLimitCeilings.") || profilePaths.has(param.path.replace(/^customization\./u, "userCustomization.")))) continue;
  const place = param.scope === "user" ? "user" : param.scope === "profile" ? groups.find((group) => group.id === param.groupId).tabId : PATHS.find(([path]) => path.test(param.path))?.[1] ?? SECTIONS[param.section];
  if (place) placed.get(place).push(param.text.fr);
}
const count = [...placed.values()].reduce((sum, list) => sum + list.length, 0);
const cell = (value) => value.replace(/\s*\n\s*/gu, " ").replaceAll("|", "\\|");

const PAGE = {
  fr: { title: "Tous les réglages", intro: `**${count} réglages**, écrits depuis le catalogue de l'application : rien n'est ajouté à la main. S'y ajoutent les règles que vous composez : [automatisations](automations.md), [répartition](storage.md#plusieurs-stockages), [domaines et connexion d'entreprise](accounts.md).`, tip: "Dans l'application, `Ctrl K` ouvre directement un réglage par son nom.", head: "| Réglage | À quoi il sert |", next: "[Documentation](README.md) · **Suite :** [Réglages](settings.md) · [Automatisations](automations.md)" },
  en: { title: "All settings", intro: `**${count} settings**, written from the application's own catalogue: nothing is added by hand. On top of them come the rules you build: [automations](automations.md), [distribution](storage.md#several-storages), [domains and company sign-in](accounts.md).`, tip: "In the application, `Ctrl K` opens a setting directly by its name.", head: "| Setting | What it is for |", next: "[Documentation](README.md) · **Next:** [Settings](settings.md) · [Automations](automations.md)" },
};
for (const [index, code] of ["fr", "en"].entries()) {
  const page = PAGE[code];
  const parts = PLACES.filter(([id]) => placed.get(id).length).map((place) => {
    const rows = placed.get(place[0]).map((text) => `| **${cell(say[code](text.title))}** | ${cell(text.description ? say[code](text.description) : "")} |`);
    return `## ${place[index + 1]}\n\n${page.head}\n| --- | --- |\n${rows.join("\n")}\n`;
  });
  writeFileSync(`docs/${code}/all-settings.md`, `# ${page.title}\n\n${page.intro}\n\n${page.tip}\n\n${parts.join("\n")}\n---\n\n${page.next}\n`);
}
console.log(`${count} settings, ${missing.size} without an English text`);
for (const value of missing) console.log(`  ${value}`);
