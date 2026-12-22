import { t } from "./language.js";
export type EmailTransportKind = "SMTP" | "JMAP" | "HTTP_API";
export type EmailFormFieldKey = "enabled" | "host" | "port" | "tlsMode" | "rejectUnauthorized" | "allowPrivateNetwork" | "authType" | "username" | "password" | "clientId" | "clientSecret" | "refreshToken" | "accessToken" | "fromName" | "fromEmail" | "replyTo" | "clientHostname" | "customCa" | "clientCertificate" | "clientPrivateKey" | "pool" | "maxConnections" | "maxMessagesPerConnection" | "connectionTimeoutMs";
export interface EmailFormField { key: EmailFormFieldKey; label: string; type: "text" | "email" | "password" | "number" | "boolean" | "select" | "textarea"; required?: boolean; readOnly?: boolean; secret?: boolean; placeholder?: string; help?: string; options?: Array<{ value: string; label: string }>; }
export interface EmailFormSection { id: string; label: string; description?: string; advanced?: boolean; fields: EmailFormField[]; }
export interface EmailProviderForm { sections: EmailFormSection[]; }

export interface EmailProviderMode {
  id: string;
  label: string;
  transport: EmailTransportKind;
  recommended?: boolean;
  implemented: boolean;
  authTypes: Array<"NONE" | "PLAIN" | "LOGIN" | "OAUTH2">;
  defaults?: { host?: string; port?: number; tlsMode?: "IMPLICIT" | "STARTTLS" | "OPPORTUNISTIC"; usernameHint?: string };
  credentialLabel?: string;
  help?: string;
  form: EmailProviderForm;
}

export interface EmailProviderDefinition {
  id: string;
  label: string;
  category: "MAILBOX" | "TRANSACTIONAL" | "CLOUD" | "SELF_HOSTED" | "CUSTOM";
  aliases: string[];
  domains?: string[];
  selectionBehavior: "DIRECT" | "MODE_PICKER";
  modes: EmailProviderMode[];
}

const smtp = (
  id: string,
  label: string,
  host: string,
  port = 587,
  tlsMode: "IMPLICIT" | "STARTTLS" = "STARTTLS",
  credentialLabel = t("Secret SMTP"),
  authTypes: EmailProviderMode["authTypes"] = ["PLAIN", "LOGIN"],
): EmailProviderMode => ({ id, label, transport: "SMTP", implemented: true, authTypes, defaults: { host, port, tlsMode }, credentialLabel, form: smtpForm({ host, credentialLabel, authTypes }) });

/** Services with one server per region: the address is typed in, copied from the provider's console. */
const regionalSmtp = (id: string, label: string, placeholder: string, credentialLabel: string, hostHelp: string, senderHelp: string): EmailProviderMode => {
  const mode = smtp(id, label, "", 587, "STARTTLS", credentialLabel);
  const hidden: EmailFormFieldKey[] = ["allowPrivateNetwork", "clientHostname", "customCa", "clientCertificate", "clientPrivateKey"];
  return {
    ...mode,
    recommended: true,
    form: { sections: mode.form.sections.map((section) => ({
      ...section,
      ...(section.id === "connection" ? { description: t("Le serveur dépend de votre région. Le port 587 avec STARTTLS est déjà réglé.") } : {}),
      fields: section.fields.filter((field) => !hidden.includes(field.key)).map((field) =>
        field.key === "host" ? { ...field, placeholder, help: hostHelp }
          : field.key === "fromEmail" ? { ...field, help: senderHelp }
          : field.key === "username" ? { ...field, placeholder: t("Identifiant SMTP généré par le service") } : field),
    })) },
  };
};

const selfHostedSmtp = (id: string, label: string, product: string, credentialLabel: string): EmailProviderMode => {
  const mode = smtp(id, label, "", 587, "STARTTLS", credentialLabel);
  return {
    ...mode,
    recommended: true,
    help: t("Connexion rapide à une instance {product} existante.", { product }),
    form: { sections: mode.form.sections.map((section) => section.id === "connection" ? {
      ...section,
      description: t("Renseignez le nom public de votre instance {product}. Le port de soumission 587 avec STARTTLS est proposé par défaut.", { product }),
      fields: section.fields.map((field) => field.key === "host" ? { ...field, label: t("Serveur {product}", { product }), placeholder: "mail.example.com" } : field),
    } : section) },
  };
};

const planned = (id: string, label: string, transport: "JMAP" | "HTTP_API", recommended = true): EmailProviderMode => ({
  id, label, transport, recommended, implemented: false, authTypes: ["OAUTH2"],
  help: t("Connecteur répertorié mais non activé : utilisez le mode SMTP proposé pour un envoi réellement opérationnel."),
  form: { sections: [] },
});

const jmap = (id: string, label: string, help: string): EmailProviderMode => ({
  id,
  label,
  transport: "JMAP",
  recommended: true,
  implemented: true,
  authTypes: ["PLAIN", "OAUTH2"],
  defaults: { host: "", port: 443, tlsMode: "IMPLICIT" },
  credentialLabel: t("Mot de passe du compte ou mot de passe d’application"),
  help,
  form: jmapForm(help),
});

function jmapForm(help: string): EmailProviderForm {
  return { sections: [
    { id: "connection", label: t("Découverte JMAP"), description: help, fields: [
      { key: "enabled", label: t("Activer l’envoi d’e-mails"), type: "boolean" },
      { key: "host", label: t("Adresse du serveur JMAP"), type: "text", required: true, placeholder: "https://mail.example.com", help: t("Une URL de base ou l’URL complète de session JMAP. L’application essaie automatiquement /.well-known/jmap.") },
      { key: "allowPrivateNetwork", label: t("Autoriser un serveur sur le réseau privé"), type: "boolean", help: t("À activer uniquement pour une instance interne maîtrisée.") },
    ] },
    { id: "authentication", label: t("Authentification"), fields: [
      { key: "authType", label: t("Méthode d’authentification"), type: "select", required: true, options: [{ value: "PLAIN", label: t("Compte + mot de passe d’application") }, { value: "OAUTH2", label: t("Jeton Bearer / OAuth2") }] },
      { key: "username", label: t("Compte ou adresse e-mail"), type: "text", required: true, placeholder: "service@example.com" },
      { key: "password", label: t("Mot de passe d’application"), type: "password", required: true, secret: true, help: t("Recommandé à la place du mot de passe principal. Laissez vide pour conserver le secret enregistré.") },
      { key: "accessToken", label: t("Jeton Bearer"), type: "password", required: true, secret: true, help: t("Jeton donnant accès au JMAP Mail du compte, et non une clé d’administration du serveur.") },
    ] },
    { id: "sender", label: t("Expéditeur"), fields: [
      { key: "fromName", label: t("Nom affiché"), type: "text", required: true }, { key: "fromEmail", label: t("Adresse d’expéditeur"), type: "email", required: true }, { key: "replyTo", label: t("Adresse de réponse"), type: "email" },
    ] },
    { id: "security", label: t("Sécurité avancée"), advanced: true, fields: [{ key: "rejectUnauthorized", label: t("Vérifier le certificat HTTPS"), type: "boolean" }, { key: "connectionTimeoutMs", label: t("Délai de connexion (ms)"), type: "number" }] },
  ] };
}

function smtpForm(input: { host: string; credentialLabel: string; authTypes: EmailProviderMode["authTypes"] }): EmailProviderForm {
  const manual = input.host === "";
  const authFields: EmailFormField[] = [];
  if (input.authTypes.length > 1) authFields.push({ key: "authType", label: t("Méthode d’authentification"), type: "select", required: true, options: input.authTypes.map((value) => ({ value, label: value === "NONE" ? t("Sans authentification") : value === "OAUTH2" ? t("OAuth 2.0") : value })) });
  if (input.authTypes.some((value) => value !== "NONE")) authFields.push({ key: "username", label: input.authTypes.includes("OAUTH2") ? t("Compte ou adresse e-mail") : t("Identifiant SMTP"), type: "text", required: true, placeholder: t("nom@domaine.fr") });
  if (input.authTypes.some((value) => value === "PLAIN" || value === "LOGIN")) authFields.push({ key: "password", label: input.credentialLabel, type: "password", required: true, secret: true, help: t("Laissez vide pour conserver le secret déjà enregistré.") });
  if (input.authTypes.includes("OAUTH2")) authFields.push(
    { key: "clientId", label: t("Client ID"), type: "text", required: true, secret: true }, { key: "clientSecret", label: t("Client Secret"), type: "password", required: true, secret: true },
    { key: "refreshToken", label: t("Refresh Token"), type: "password", required: true, secret: true }, { key: "accessToken", label: t("Access Token actuel"), type: "password", secret: true, help: t("Facultatif si le Refresh Token est disponible.") },
  );
  return { sections: [
    { id: "connection", label: t("Connexion"), description: manual ? t("Renseignez les paramètres fournis par votre serveur SMTP.") : t("Les paramètres recommandés sont déjà appliqués."), fields: [
      { key: "enabled", label: t("Activer l’envoi d’e-mails"), type: "boolean" }, { key: "host", label: t("Serveur SMTP"), type: "text", required: true, readOnly: !manual },
      { key: "port", label: t("Port"), type: "number", required: true, readOnly: !manual }, { key: "tlsMode", label: t("Sécurité TLS"), type: "select", required: true, readOnly: !manual, options: [{ value: "STARTTLS", label: "STARTTLS" }, { value: "IMPLICIT", label: "TLS direct" }, { value: "OPPORTUNISTIC", label: "TLS opportuniste" }] },
    ] },
    ...(authFields.length ? [{ id: "authentication", label: t("Authentification"), fields: authFields }] : []),
    { id: "sender", label: t("Expéditeur"), fields: [{ key: "fromName", label: t("Nom affiché"), type: "text", required: true }, { key: "fromEmail", label: t("Adresse d’expéditeur"), type: "email", required: true }, { key: "replyTo", label: t("Adresse de réponse"), type: "email" }] },
    { id: "security", label: t("Sécurité avancée"), advanced: true, fields: [{ key: "rejectUnauthorized", label: t("Vérifier le certificat serveur"), type: "boolean" }, ...(manual ? [{ key: "allowPrivateNetwork", label: t("Autoriser un serveur sur le réseau privé"), type: "boolean" } as EmailFormField, { key: "clientHostname", label: t("Nom EHLO"), type: "text" } as EmailFormField, { key: "customCa", label: t("Autorité personnalisée (PEM)"), type: "textarea", secret: true } as EmailFormField, { key: "clientCertificate", label: t("Certificat client (PEM)"), type: "textarea", secret: true } as EmailFormField, { key: "clientPrivateKey", label: t("Clé privée client (PEM)"), type: "textarea", secret: true } as EmailFormField] : [])] },
    { id: "performance", label: t("Performance"), advanced: true, fields: [{ key: "pool", label: t("Réutiliser les connexions"), type: "boolean" }, { key: "maxConnections", label: t("Connexions maximum"), type: "number" }, { key: "maxMessagesPerConnection", label: t("Messages par connexion"), type: "number" }, { key: "connectionTimeoutMs", label: t("Délai de connexion (ms)"), type: "number" }] },
  ] };
}

/** Built for each reading: its texts are in the language of the reader. */
export const publicEmailProviderCatalog = (): EmailProviderDefinition[] => [
  {
    id: "google", label: t("Google Gmail / Workspace"), category: "MAILBOX", aliases: ["gmail", "google mail", "workspace"], domains: ["gmail.com", "googlemail.com"], selectionBehavior: "MODE_PICKER",
    modes: [planned("gmail-api", "Gmail API + OAuth", "HTTP_API"), { ...smtp("smtp-oauth", t("SMTP + OAuth2"), "smtp.gmail.com", 587, "STARTTLS", t("Jeton OAuth2"), ["OAUTH2"]), recommended: true }, smtp("smtp-app-password", t("SMTP avec mot de passe d’application"), "smtp.gmail.com", 465, "IMPLICIT", t("App Password"))],
  },
  {
    id: "microsoft", label: t("Microsoft 365 / Outlook"), category: "MAILBOX", aliases: ["office 365", "outlook", "hotmail", "live", "exchange online"], domains: ["outlook.com", "hotmail.com", "live.com"], selectionBehavior: "MODE_PICKER",
    modes: [planned("graph", "Microsoft Graph + OAuth", "HTTP_API"), { ...smtp("smtp-oauth", t("SMTP + OAuth2"), "smtp.office365.com", 587, "STARTTLS", t("Jeton OAuth2"), ["OAUTH2"]), recommended: true }, smtp("smtp", t("SMTP avec secret"), "smtp.office365.com")],
  },
  {
    id: "fastmail", label: t("Fastmail"), category: "MAILBOX", aliases: ["fast mail", "jmap"], domains: ["fastmail.com", "fastmail.fm"], selectionBehavior: "MODE_PICKER",
    modes: [planned("jmap", "JMAP EmailSubmission", "JMAP"), { ...smtp("smtp-app-password", t("SMTP avec App Password"), "smtp.fastmail.com", 465, "IMPLICIT", t("App Password")), recommended: true }],
  },
  { id: "zoho", label: t("Zoho Mail"), category: "MAILBOX", aliases: ["zoho.eu", "zohomail"], domains: ["zoho.com", "zohomail.com"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Zoho Mail API + OAuth", "HTTP_API"), { ...smtp("smtp", "SMTP", "smtp.zoho.com"), recommended: true }] },
  { id: "proton", label: t("Proton Mail"), category: "MAILBOX", aliases: ["protonmail", "proton smtp token"], domains: ["proton.me", "protonmail.com"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp-token", "SMTP Submission", "smtp.protonmail.ch", 587, "STARTTLS", t("SMTP Token")), recommended: true }] },
  { id: "icloud", label: t("Apple iCloud Mail"), category: "MAILBOX", aliases: ["apple mail", "me.com", "mac.com"], domains: ["icloud.com", "me.com", "mac.com"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp-app-password", t("SMTP avec mot de passe d’application"), "smtp.mail.me.com", 587, "STARTTLS", t("App Password")), recommended: true }] },
  { id: "yahoo", label: t("Yahoo Mail"), category: "MAILBOX", aliases: ["ymail"], domains: ["yahoo.com", "yahoo.fr", "ymail.com"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp-app-password", t("SMTP avec mot de passe d’application"), "smtp.mail.yahoo.com", 465, "IMPLICIT", t("App Password")), recommended: true }] },
  { id: "infomaniak", label: t("Infomaniak Mail"), category: "MAILBOX", aliases: [t("ik mail")], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "mail.infomaniak.com"), recommended: true }] },
  { id: "ovh", label: "OVHcloud MX Plan", category: "MAILBOX", aliases: ["ovh mail", "ssl0.ovh.net"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "ssl0.ovh.net", 465, "IMPLICIT"), recommended: true }] },
  { id: "ionos", label: "IONOS", category: "MAILBOX", aliases: ["1and1", "1&1"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "smtp.ionos.com", 465, "IMPLICIT"), recommended: true }] },
  { id: "amazon-ses", label: t("Amazon SES"), category: "CLOUD", aliases: ["aws ses", "simple email service"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "AWS SES API", "HTTP_API"), regionalSmtp("smtp", t("SMTP avec identifiants SES"), "email-smtp.eu-west-1.amazonaws.com", t("Mot de passe SMTP SES"), t("Dans la console SES : SMTP settings, SMTP endpoint."), t("L’adresse ou son domaine doit être vérifié dans SES."))] },
  { id: "oracle-oci", label: t("Oracle OCI Email Delivery"), category: "CLOUD", aliases: ["oracle email", "oci", "oraclecloud", "oracle cloud"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "OCI HTTPS Email Submission", "HTTP_API"), regionalSmtp("smtp", t("SMTP avec identifiants OCI"), "smtp.email.eu-paris-1.oci.oraclecloud.com", t("Mot de passe SMTP OCI"), t("Dans la console OCI : Email Delivery, Configuration, Public endpoint."), t("L’adresse doit figurer dans les Approved Senders d’OCI, sinon les messages sont refusés."))] },
  { id: "azure-acs", label: t("Azure Communication Services"), category: "CLOUD", aliases: ["acs email", "azure email"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Azure Email API", "HTTP_API"), { ...smtp("smtp-oauth", t("SMTP + OAuth2"), "smtp.azurecomm.net", 587, "STARTTLS", t("Jeton OAuth2"), ["OAUTH2"]), recommended: true }] },
  { id: "resend", label: t("Resend"), category: "TRANSACTIONAL", aliases: ["resend.com"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Resend API", "HTTP_API"), { ...smtp("smtp", "SMTP", "smtp.resend.com", 465, "IMPLICIT", t("API Key utilisée comme secret SMTP")), recommended: true }] },
  { id: "brevo", label: t("Brevo"), category: "TRANSACTIONAL", aliases: ["sendinblue"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Brevo API", "HTTP_API"), { ...smtp("smtp", "SMTP relay", "smtp-relay.brevo.com", 587, "STARTTLS", t("Clé SMTP")), recommended: true }] },
  { id: "sendgrid", label: t("Twilio SendGrid"), category: "TRANSACTIONAL", aliases: ["send grid", "twilio email"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "SendGrid Web API", "HTTP_API"), { ...smtp("smtp", "SMTP", "smtp.sendgrid.net", 587, "STARTTLS", t("API Key utilisée comme secret SMTP")), recommended: true }] },
  { id: "mailgun", label: t("Mailgun"), category: "TRANSACTIONAL", aliases: ["mail gun"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Mailgun HTTP API", "HTTP_API"), { ...smtp("smtp", "SMTP", "smtp.mailgun.org", 587), recommended: true }] },
  { id: "postmark", label: t("Postmark"), category: "TRANSACTIONAL", aliases: ["activecampaign postmark"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Postmark API", "HTTP_API"), { ...smtp("smtp", "SMTP", "smtp.postmarkapp.com", 587, "STARTTLS", "Server API Token"), recommended: true }] },
  { id: "mailjet", label: t("Mailjet"), category: "TRANSACTIONAL", aliases: ["mail jet"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "in-v3.mailjet.com", 587, "STARTTLS", t("Secret Key")), recommended: true }] },
  { id: "mailersend", label: "MailerSend", category: "TRANSACTIONAL", aliases: ["mailer send"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "smtp.mailersend.net", 587), recommended: true }] },
  { id: "smtp2go", label: "SMTP2GO", category: "TRANSACTIONAL", aliases: [t("smtp 2 go")], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "mail.smtp2go.com", 587), recommended: true }] },
  { id: "socketlabs", label: "SocketLabs", category: "TRANSACTIONAL", aliases: ["socket labs"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "smtp.socketlabs.com", 587), recommended: true }] },
  { id: "elastic-email", label: t("Elastic Email"), category: "TRANSACTIONAL", aliases: ["elasticemail"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "SMTP", "smtp.elasticemail.com", 587, "STARTTLS", t("API Key utilisée comme secret SMTP")), recommended: true }] },
  { id: "scaleway", label: t("Scaleway Transactional Email"), category: "CLOUD", aliases: ["tem scaleway"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Scaleway API", "HTTP_API"), { ...smtp("smtp", "SMTP", "smtp.tem.scw.cloud", 587), recommended: true }] },
  { id: "stalwart", label: t("Stalwart Mail Server"), category: "SELF_HOSTED", aliases: ["stalwart", t("stalwart jmap"), t("stalwart smtp"), "jmap", t("jmap mail"), ".well-known/jmap"], selectionBehavior: "MODE_PICKER", modes: [jmap("jmap", "JMAP EmailSubmission", t("Connexion HTTPS moderne avec autodécouverte Stalwart. Utilisez un mot de passe d’application ou un jeton OAuth du compte mail.")), selfHostedSmtp("smtp", "SMTP Submission", t("Stalwart"), t("Mot de passe d’application"))] },
  { id: "mailu", label: t("Mailu"), category: "SELF_HOSTED", aliases: ["mailu", "mailu docker", t("mailu smtp")], selectionBehavior: "DIRECT", modes: [selfHostedSmtp("smtp", t("Configuration rapide SMTP"), t("Mailu"), t("Mot de passe du compte Mailu"))] },
  { id: "mailcow", label: "mailcow: dockerized", category: "SELF_HOSTED", aliases: ["mailcow", "mail cow", "mailcow docker", t("mailcow smtp")], selectionBehavior: "DIRECT", modes: [selfHostedSmtp("smtp", t("Configuration rapide SMTP"), "mailcow", t("Mot de passe de la boîte mailcow"))] },
  { id: "postal", label: t("Postal"), category: "SELF_HOSTED", aliases: ["postal server"], selectionBehavior: "MODE_PICKER", modes: [planned("api", "Postal HTTP API", "HTTP_API"), { ...smtp("smtp", "SMTP", "", 587), recommended: true }] },
  { id: "postfix", label: t("Postfix / Exim / OpenSMTPD / Haraka / maddy"), category: "SELF_HOSTED", aliases: ["postfix", "exim", "opensmtpd", "haraka", "maddy"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", t("SMTP personnalisé"), "", 587), recommended: true }] },
  { id: "custom-smtp", label: t("Serveur SMTP manuel"), category: "CUSTOM", aliases: ["smtp", "smtp simple", "manuel", t("serveur mail"), "relay"], selectionBehavior: "DIRECT", modes: [{ ...smtp("smtp", "Configuration manuelle", "", 587, "STARTTLS", t("Mot de passe ou secret SMTP"), ["NONE", "PLAIN", "LOGIN", "OAUTH2"]), recommended: true }] },
];

export function findEmailProviderMode(providerId: string, modeId: string) {
  const provider = publicEmailProviderCatalog().find((item) => item.id === providerId);
  const mode = provider?.modes.find((item) => item.id === modeId);
  return provider && mode ? { provider, mode } : undefined;
}
