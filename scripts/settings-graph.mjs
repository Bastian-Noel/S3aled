// Draws every setting, the screen that edits it, the server rule it feeds and the pages where it shows.
// Run from the repository root: node scripts/settings-graph.mjs
// Writes docs/project/settings-graph.html (interactive) and docs/project/settings-graph.md (problems).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const read = (file) => readFileSync(file, "utf8");
const catalog = JSON.parse(read("packages/contracts/src/settings-catalog.json"));
const defaults = JSON.parse(read("packages/contracts/src/settings-defaults.json"));
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? (/node_modules|dist/.test(entry.name) ? [] : sources(`${dir}/${entry.name}`)) : /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [`${dir}/${entry.name}`] : []);
// Files that only store, copy or default a value do not prove that it does something.
const STORES_ONLY = /\/(defaults|settings|parameter-resolver)\.ts$|domain\/src\/v2\.ts$/;
const EDITORS_ONLY = /\/(admin-[\w-]+|catalog-ui-helpers|control-api|upload-api)\.tsx?$/;
const load = (files) => files.map((file) => ({ file, text: read(file) }));
const server = load([...sources("apps/api/src"), ...sources("packages/domain/src")].filter((file) => !STORES_ONLY.test(file)));
const web = load(sources("apps/web/src").filter((file) => !EDITORS_ONLY.test(file)));
const uses = (files, key) => files.filter(({ text }) => new RegExp(`\\b${key}\\b`).test(text)).map(({ file }) => file.replace(/^(apps|packages)\//, ""));
const last = (path) => path.split(".").at(-1);

/** One setting has several stored places (common value, ceiling, profile, account): a single name for all. */
const canonical = (path) => path
  .replace(/^(globalLimitCeilings|defaultTransferLimits)\./, "limits.")
  .replace(/^customization\./, "userCustomization.")
  .replace(/^defaultPreferences\./, "preferences.");

// ─── Settings ────────────────────────────────────────────────────────────────
const settings = new Map();
for (const parameter of catalog.parameters) {
  if (parameter.type === "object" || parameter.type === "limits") continue;
  const path = canonical(parameter.path);
  const group = catalog.groups.find((item) => item.id === parameter.groupId);
  const known = settings.get(path) ?? { path, title: parameter.text.fr.title, help: parameter.text.fr.description, levels: [], scopes: {} };
  known.scopes[parameter.scope] = group;
  // The name a person reads is the profile's: that is where shared settings are edited.
  if (parameter.scope === "profile") Object.assign(known, { title: parameter.text.fr.title, help: parameter.text.fr.description });
  settings.set(path, known);
}
const tabLabel = (group) => catalog.tabs.find((tab) => tab.id === group.tabId)?.label.fr;
const ADMIN_PAGE = [
  [/^featureFlags\./, "Exploitation · Fonctions"],
  [/^security\.(guestClaim|maxConcurrentDownloads|uploadSession|publicMutation|downloadStart)/, "Exploitation · Limites techniques"],
  [/^operations\./, "Exploitation · Maintenance"], [/^retention\./, "Nettoyage"], [/^security\.passphrase/, "Connexion · Phrases secrètes"],
  [/^security\.(session|idle|maxActive|login|maxLogin)/, "Connexion · Connexion"], [/^security\./, "Connexion · Mots de passe"],
  [/^creditCatalog\./, "Tarification"], [/^smtp\./, "E-mails"], [/^pwa\./, "Application installée"], [/^branding\./, "Identité"],
];
/** Kept apart from the catalog, with a screen of their own: legal pages (legal.ts) and alerts (admin-alerts.ts). */
const LEGAL = "Pages légales · Contact et pays";
/** The same two choices are offered on both pages. */
const PLACE = "Pages légales · Contact et pays ; Données personnelles · Pays et modèles";
for (const [path, title, screen, help = ""] of [
  ["legal.publisher", "Responsable du service", LEGAL], ["legal.contactEmail", "E-mail de contact", LEGAL], ["legal.contactText", "Autres informations de contact", LEGAL],
  ["legal.country", "Votre pays", PLACE, "Mentions légales, autorité compétente et droit applicable."], ["legal.regions", "Pays de vos utilisateurs", PLACE, "Lignes ajoutées à la confidentialité et à la procédure en cas de fuite."],
  ["legal.answerDays", "Délai de réponse aux demandes", PLACE], ["legal.reportsEnabled", "Signaler un lien", LEGAL], ["legal.privacyRequestsEnabled", "Demandes sur les données", LEGAL], ["legal.pages", "Textes et publication", "Pages légales · Textes"],
  ["alerts.emailEnabled", "Alertes par e-mail", "Alertes · Réglages"], ["alerts.recipients", "Destinataires des alertes", "Alertes · Réglages"], ["alerts.storagePercent", "Stockage presque plein", "Alertes · Réglages"], ["alerts.accountPercent", "Compte presque plein", "Alertes · Réglages"],
  ["alerts.expiringDays", "Compte bientôt expiré", "Alertes · Réglages"], ["alerts.largeFileBytes", "Gros fichier reçu", "Alertes · Réglages"], ["alerts.repeatHours", "Rappel d’un problème qui dure", "Alertes · Réglages"], ["alerts.tellRequester", "Prévenir la personne de la réponse", "Alertes · Réglages"], ["alerts.kinds", "Alertes suivies", "Alertes · Réglages"],
]) settings.set(path, { path, title, help, levels: [], scopes: {}, screen });
for (const setting of settings.values()) {
  if (setting.screen) { setting.levels = ["Tout le service"]; continue; }
  if (setting.scopes.profile) {
    setting.screen = `Profils · ${tabLabel(setting.scopes.profile)}`;
    setting.levels = ["Valeur commune", "Profil", "Exception d’un compte"];
  } else if (setting.scopes.user) {
    setting.screen = `Mon compte · ${tabLabel(setting.scopes.user)}`;
    setting.levels = ["Choix de la personne"];
  } else {
    setting.screen = ADMIN_PAGE.find(([test]) => test.test(setting.path))?.[1];
    setting.levels = ["Tout le service"];
  }
}

// ─── Server rules: which settings decide, which pages show the result ────────
const SEND = "Envoyer", SHARES = "Mes partages", RECEIVE = "Recevoir", ACCOUNT = "Mon compte", DOWNLOAD = "Page de téléchargement", DEPOSIT = "Page de dépôt", GUEST = "Page du lien invité", LOGIN = "Connexion", ADMIN = "Administration", EVERY = "Toutes les pages", LEGAL_PAGES = "Pages légales", PRIVACY = "Vos données", MAIL = "E-mails envoyés";
const SIZE = ["limits.maxFileSizeBytes", "limits.maxTransferBytes", "limits.maxFilesPerTransfer", "limits.storageQuotaBytes"];
const FILES = [/^uploadPolicy\.(fileFilter|allowed|blocked|allowRelative|maxFileName|maxRelative)/];
const RULES = [
  { id: "upload", label: "Envoyer des fichiers", pages: [SEND, DEPOSIT, GUEST], from: ["featureFlags.uploadsEnabled", "operations.maintenanceMode", "limits.maxActiveUploads", "security.uploadSessionTtlHours", ...SIZE, ...FILES] },
  { id: "transfer", label: "Créer un partage", pages: [SEND, SHARES], from: ["featureFlags.transfersEnabled", "operations.maintenanceMode", "limits.maxActiveTransfers", "limits.maxShareExpiryDays", "limits.maxDownloadsPerTransfer", "sharingPolicy.publicLinkFormat", ...SIZE] },
  { id: "download", label: "Télécharger par un lien", pages: [DOWNLOAD], from: ["featureFlags.publicDownloadsEnabled", "sharingPolicy.downloadSessionTtlMinutes", "security.maxConcurrentDownloadsPerTransfer", "security.downloadStartLimitPerMinute"] },
  { id: "unlimited", label: "Téléchargements illimités", pages: [SEND, SHARES, RECEIVE], from: ["sharingPolicy.allowUnlimitedDownloads", "limits.maxDownloadsPerTransfer"] },
  { id: "request", label: "Créer une demande de fichiers", pages: [RECEIVE], from: ["featureFlags.fileRequestsEnabled", "operations.maintenanceMode", "limits.canCreateFileRequests", "limits.maxActiveFileRequests", "limits.maxShareExpiryDays", "sharingPolicy.publicLinkFormat"] },
  { id: "deposit", label: "Déposer dans une demande", pages: [DEPOSIT], from: ["featureFlags.publicFileRequestSubmissionsEnabled", "featureFlags.uploadsEnabled", "limits.canCreateFileRequests", "security.publicMutationLimitPerMinute", ...SIZE] },
  { id: "pass", label: "Créer un lien invité", pages: [RECEIVE], from: ["featureFlags.guestPassesEnabled", "operations.maintenanceMode", "limits.canCreateGuestPasses", "limits.maxActiveGuestPasses", "limits.maxShareExpiryDays", "sharingPolicy.publicLinkFormat"] },
  { id: "claim", label: "Envoyer par un lien invité", pages: [GUEST], from: ["featureFlags.publicGuestPassClaimsEnabled", "featureFlags.uploadsEnabled", "limits.canCreateGuestPasses", "security.guestClaimTtlMinutes", "security.publicMutationLimitPerMinute", ...SIZE] },
  { id: "encrypt", label: "Chiffrer de bout en bout", pages: [SEND, RECEIVE, DEPOSIT, GUEST], from: ["uploadPolicy.encryptionPolicy"] },
  { id: "integrity", label: "Contrôler les fichiers", pages: [SEND, RECEIVE, DEPOSIT, GUEST], from: ["uploadPolicy.integrityPolicy", "uploadPolicy.requiredIntegrityMode", "limits.canDisableIntegrity"] },
  { id: "zip", label: "Regrouper en ZIP", pages: [SEND, DEPOSIT, GUEST], from: ["uploadPolicy.zipEnabled", "uploadPolicy.maxZipSourceFiles"] },
  { id: "mailaccess", label: "Réserver un lien à des adresses", pages: [RECEIVE, DEPOSIT, GUEST], from: ["sharingPolicy.allowEmailVerification", "smtp.enabled"] },
  { id: "maillink", label: "Envoyer un lien par e-mail", pages: [RECEIVE, MAIL], from: ["sharingPolicy.allowLinkEmails", "smtp.enabled"] },
  { id: "rotate", label: "Renouveler un lien", pages: [SHARES, RECEIVE], from: ["limits.canRotateShareTokens"] },
  { id: "increase", label: "Demander plus de limite", pages: [ACCOUNT, ADMIN], from: ["creditAutomation.allowLimitRequests", "limits.canRequestLimitIncrease"] },
  { id: "cost", label: "Calculer et retenir un coût", pages: [SEND, ACCOUNT], from: [/^creditCatalog\./, "defaultFinancialProfile.fundingMode", "limits.monthlyCreditLimitMicros", "limits.maxCreditHoldMicros"] },
  { id: "alert", label: "Prévenir avant la limite", pages: [MAIL], from: [/^creditAutomation\.alert/, "smtp.enabled"] },
  { id: "notify", label: "Prévenir d’un dépôt ou d’un téléchargement", pages: [MAIL], from: ["preferences.notifyOnUpload", "preferences.notifyOnDownload", "userCustomization.allowNotificationPreferences", "email", "smtp.enabled"] },
  { id: "mail", label: "Envoyer un e-mail", pages: [MAIL], from: [/^smtp\./, "operations.notificationBatchSize"] },
  { id: "signin", label: "Ouvrir et garder une session", pages: [LOGIN, ACCOUNT], from: [/^security\.(session|idle|maxActive|login|maxLogin)/] },
  { id: "password", label: "Choisir un mot de passe", pages: [LOGIN, ACCOUNT], from: ["featureFlags.passwordManagementEnabled", "password", /^security\.(password|passphrase|require|forbid|force|min|maxAccount)/] },
  { id: "prefs", label: "Personnaliser son espace", pages: [ACCOUNT, EVERY], from: [/^userCustomization\./, "displayName", "preferences.locale", "preferences.theme", "preferences.timezone"] },
  { id: "layout", label: "Menu et gestes", pages: [EVERY, SEND], from: [/^interfacePolicy\./] },
  { id: "brand", label: "Nom et apparence", pages: [EVERY, MAIL], from: [/^branding\./] },
  { id: "pwa", label: "Installer l’application", pages: [EVERY], from: [/^pwa\./] },
  { id: "clean", label: "Effacer ce qui est périmé", pages: [SHARES, RECEIVE, ADMIN], from: [/^retention\./, "operations.maintenanceIntervalMinutes", "operations.auditRetentionDays"] },
  { id: "legal", label: "Remplir les pages légales", pages: [LEGAL_PAGES], from: ["legal.publisher", "legal.contactEmail", "legal.contactText", "legal.pages", "legal.answerDays", "branding.appName", "retention.receivedFilesGraceDays", "retention.transferFullDetailRetentionDays", "retention.closedLinkRetentionDays", "retention.technicalRecordRetentionDays", "operations.auditRetentionDays"] },
  { id: "legalmodel", label: "Proposer les modèles légaux", pages: [ADMIN], from: ["legal.country", "legal.regions"] },
  { id: "privacy", label: "Répondre sur les données", pages: [PRIVACY, ACCOUNT, ADMIN], from: ["legal.privacyRequestsEnabled", "legal.answerDays", "smtp.enabled"] },
  { id: "report", label: "Signaler un lien", pages: [DOWNLOAD, DEPOSIT, GUEST], from: ["legal.reportsEnabled"] },
  { id: "warn", label: "Prévenir l’administration", pages: [ADMIN, MAIL], from: [/^alerts\./, "legal.contactEmail", "smtp.enabled"] },
  { id: "pause", label: "Mettre le service en pause", pages: [EVERY], from: ["operations.maintenanceMode", "operations.maintenanceMessage"] },
];
/** Links between two settings: the first one limits, hides or empties the second. */
const CONSTRAINTS = [
  ["limits.storageQuotaBytes", "limits.maxTransferBytes", "plafonne"], ["limits.maxTransferBytes", "limits.maxFileSizeBytes", "plafonne"],
  ["limits.canCreateFileRequests", "limits.maxActiveFileRequests", "affiche"], ["limits.canCreateGuestPasses", "limits.maxActiveGuestPasses", "affiche"],
  ["uploadPolicy.fileFilterMode", "uploadPolicy.allowedExtensions", "affiche"], ["uploadPolicy.fileFilterMode", "uploadPolicy.blockedExtensions", "affiche"],
  ["uploadPolicy.fileFilterMode", "uploadPolicy.allowedMimeTypes", "affiche"], ["uploadPolicy.fileFilterMode", "uploadPolicy.blockedMimeTypes", "affiche"],
  ["uploadPolicy.integrityPolicy", "limits.canDisableIntegrity", "annule si obligatoire"], ["uploadPolicy.integrityPolicy", "uploadPolicy.requiredIntegrityMode", "affiche"],
  ["uploadPolicy.zipEnabled", "uploadPolicy.maxZipSourceFiles", "affiche"], ["sharingPolicy.allowUnlimitedDownloads", "limits.maxDownloadsPerTransfer", "affiche"],
  ["userCustomization.allowNotificationPreferences", "preferences.notifyOnUpload", "autorise"], ["userCustomization.allowNotificationPreferences", "preferences.notifyOnDownload", "autorise"],
  ["userCustomization.allowedThemes", "preferences.theme", "autorise"], ["userCustomization.allowTimezoneChange", "preferences.timezone", "autorise"],
  ["smtp.enabled", "sharingPolicy.allowEmailVerification", "nécessaire à"], ["smtp.enabled", "sharingPolicy.allowLinkEmails", "nécessaire à"],
  ["smtp.enabled", "creditAutomation.alertEnabled", "nécessaire à"], ["creditAutomation.alertEnabled", "creditAutomation.alertThresholdsPercent", "affiche"],
  ["creditAutomation.allowLimitRequests", "limits.canRequestLimitIncrease", "nécessaire à"], ["featureFlags.fileRequestsEnabled", "limits.canCreateFileRequests", "plafonne"],
  ["featureFlags.guestPassesEnabled", "limits.canCreateGuestPasses", "plafonne"], ["creditCatalog.displayMode", "creditCatalog.tokenName", "affiche"],
  ["creditCatalog.displayMode", "creditCatalog.tokenSymbol", "affiche"], ["creditCatalog.displayMode", "creditCatalog.microsPerToken", "affiche"],
  ["security.passwordMode", "security.passphraseMinimumWords", "affiche"], ["pwa.iconSource", "pwa.iconUrl", "affiche"],
  ["legal.country", "legal.pages", "propose une mise à jour de"], ["legal.regions", "legal.pages", "propose une mise à jour de"], ["legal.regions", "legal.answerDays", "avertit si trop long"], ["smtp.enabled", "legal.privacyRequestsEnabled", "nécessaire à"],
  ["legal.contactEmail", "alerts.recipients", "remplace si vide"], ["smtp.enabled", "alerts.emailEnabled", "nécessaire à"],
];

// ─── Links and problems ──────────────────────────────────────────────────────
const matches = (test, path) => (typeof test === "string" ? test === path : test.test(path));
const nodes = [], links = [], problems = [];
const node = (id, column, label, extra = {}) => { if (!nodes.some((item) => item.id === id)) nodes.push({ id, column, label, ...extra }); return id; };
for (const setting of settings.values()) {
  const id = node(`s:${setting.path}`, 1, setting.title, { path: setting.path, help: setting.help, levels: setting.levels, server: uses(server, last(setting.path)), web: uses(web, last(setting.path)) });
  if (setting.screen) links.push([node(`e:${setting.screen}`, 0, setting.screen), id, "règle"]);
  else problems.push(["Réglage sans écran", setting.title, setting.path]);
  const own = nodes.at(-1).id === id ? nodes.at(-1) : nodes.find((item) => item.id === id);
  if (!own.server.length && !own.web.length) problems.push(["Réglage sans effet", setting.title, setting.path]);
  const fed = RULES.filter((rule) => rule.from.some((test) => matches(test, setting.path)));
  if (!fed.length) problems.push(["Réglage relié à aucune règle", setting.title, setting.path]);
  for (const rule of fed) links.push([id, node(`r:${rule.id}`, 2, rule.label), "décide"]);
}
for (const rule of RULES) {
  for (const test of rule.from) if (typeof test === "string" && !settings.has(test)) problems.push(["Lien vers un réglage inconnu", rule.label, test]);
  for (const page of rule.pages) links.push([`r:${rule.id}`, node(`p:${page}`, 3, page), "visible sur"]);
}
for (const [from, to, label] of CONSTRAINTS) {
  if (!settings.has(from) || !settings.has(to)) { problems.push(["Contrainte vers un réglage inconnu", from, to]); continue; }
  links.push([`s:${from}`, `s:${to}`, label]);
}

/** Stored values without a screen of their own, each with the reason. Anything new shows up as a problem. */
const EXPLAINED = [
  [/^userCustomization\.allowedLocales$/, "Toutes les langues sont proposées. Une liste plus courte s’écrit dans le fichier de configuration."],
  [/^(schemaVersion|brandingAssets\..*|branding\.(logoUrl|faviconUrl))$/, null],
  [/^smtp\./, null], [/^preferences\.transferDefaults\./, null], [/^interfacePolicy\.defaultAuthenticatedPage$/, null], [/^creditCatalog\.(enabled|version|updatedAt)$/, null],
  [/^security\.customPassphraseWords$/, null],
  [/^limits\.canUseEncryption$/, "Fait double emploi avec « Politique de chiffrement local » (Interdit). Toujours à Oui."],
  [/^limits\.canUseUnlimitedDownloads$/, "Fait double emploi avec « Téléchargements illimités ». Toujours à Oui."],
  [/^limits\.canChangePassword$/, "Fait double emploi avec « Gestion du mot de passe ». Toujours à Oui."],
  [/^uploadPolicy\.requireCostEstimateForAccountUploads$/, "Protection interne : un envoi payant passe toujours par un devis."],
  [/(compactTables|allowCompactTables|allowUserTableDensityChoice)$/i, "Affichage compact retiré de l’interface. Valeurs gardées pour les bases existantes."],
  [/^featureFlags\.financialSystemV2Enforcement$/, "Bloque l’envoi d’un compte prépayé à zéro. À décider avec les modèles de tarification."],
  [/^defaultFinancialProfile\./, "Fixé par le mode de financement. À décider avec les modèles de tarification."],
];
const leaves = (value, base = "") => Object.entries(value).flatMap(([key, item]) => {
  const path = base ? `${base}.${key}` : key;
  return item && typeof item === "object" && !Array.isArray(item) ? leaves(item, path) : [path];
});
const kept = [];
for (const path of new Set(leaves(defaults).map(canonical))) {
  if (settings.has(path)) continue;
  const reason = EXPLAINED.find(([test]) => test.test(path));
  if (!reason) problems.push(["Valeur du serveur sans écran", last(path), path]);
  else if (reason[1]) kept.push([path, reason[1]]);
}
// A server right that no page reads would let someone click a button the server then refuses.
const decisions = [...read("apps/api/src/v2/interface-config.ts").split("capabilities: {")[1].split("admin: {")[0].matchAll(/^ {6}(\w+)(?::|,)/gm)].map((match) => match[1]);
const allWeb = load(sources("apps/web/src")).filter(({ file }) => !file.endsWith("upload-api.ts")).map(({ text }) => text).join("\n");
for (const decision of decisions) if (!new RegExp(`\\b${decision}\\b`).test(allWeb)) problems.push(["Droit du serveur qu’aucune page ne lit", decision, `capabilities.${decision}`]);

// ─── Output ──────────────────────────────────────────────────────────────────
// Each column follows the order of the one on its left, so that links cross as little as possible.
nodes.sort((left, right) => left.column - right.column || (left.column === 0 ? left.label.localeCompare(right.label, "fr") : 0));
for (const column of [1, 2, 3]) {
  const place = new Map(nodes.filter((item) => item.column === column - 1).map((item, index) => [item.id, index]));
  const rank = new Map(nodes.filter((item) => item.column === column).map((item) => {
    const from = links.filter(([source, target]) => target === item.id && place.has(source)).map(([source]) => place.get(source));
    return [item.id, from.length ? from.reduce((sum, value) => sum + value, 0) / from.length : 0];
  }));
  nodes.sort((left, right) => left.column - right.column || (left.column === column ? rank.get(left.id) - rank.get(right.id) : 0));
}
const count = (column) => nodes.filter((item) => item.column === column).length;
const data = JSON.stringify({ nodes, links, problems, kept }).replaceAll("<", "\\u003c");
writeFileSync("docs/project/settings-graph.html", read("scripts/settings-graph.template.html").replace("/*DATA*/null", () => data));
const table = (rows) => rows.map((row) => `| ${row.map((cell, index) => (index === row.length - 1 && /^[\w.]+$/.test(cell) ? `\`${cell}\`` : cell)).join(" | ")} |`).join("\n");
writeFileSync("docs/project/settings-graph.md", `# Graphe des paramètres

Généré par \`node scripts/settings-graph.mjs\` : ne pas modifier à la main. Le graphe à explorer est dans [settings-graph.html](settings-graph.html), à ouvrir dans un navigateur.

Il relie ${count(0)} écrans de réglage, ${count(1)} réglages, ${count(2)} règles du serveur et ${count(3)} pages, par ${links.length} liens.

## Problèmes trouvés (${problems.length})

${problems.length ? `| Problème | Élément | Où |\n|---|---|---|\n${table(problems)}` : "Aucun : chaque réglage a un écran, un effet et une règle."}

## Valeurs sans écran, gardées volontairement (${kept.length})

| Valeur | Raison |
|---|---|
${kept.map(([path, reason]) => `| \`${path}\` | ${reason} |`).join("\n")}

## Contraintes entre réglages (${CONSTRAINTS.length})

| Ce réglage | agit ainsi | sur celui-ci |
|---|---|---|
${CONSTRAINTS.map(([from, to, label]) => `| ${settings.get(from)?.title} | ${label} | ${settings.get(to)?.title} |`).join("\n")}
`);
console.log(`${nodes.length} éléments, ${links.length} liens, ${problems.length} problème(s).`);
for (const problem of problems) console.log(problem.join(" | "));
