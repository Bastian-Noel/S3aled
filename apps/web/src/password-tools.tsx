import { currentLanguage, t } from "./i18n";
import { useState } from "react";
import type { PasswordPolicy } from "./upload-api";
import { Icon } from "./components/icon";

export type SecretKind = "CLASSIC" | "PASSPHRASE";

const FRENCH_WORDS = [
  "abricot", "brume", "cascade", "dune", "étoile", "forêt", "galet",
  "horizon", "iris", "jardin", "kiwi", "lumière", "miel", "nuage",
  "océan", "plume", "rivière", "soleil", "tulipe", "vallée", "zéphyr",
];
const ENGLISH_WORDS = [
  "amber", "breeze", "canyon", "dawn", "ember", "forest", "garden",
  "harbor", "island", "jungle", "lantern", "meadow", "night", "ocean",
  "pebble", "river", "silver", "thunder", "violet", "willow",
];

export function SecretGenerator(props: {
  policy: PasswordPolicy;
  username?: string;
  onGenerate(secret: string, kind: SecretKind): void;
}) {
  const [proposal, setProposal] = useState<{
    secret: string;
    kind: SecretKind;
  } | null>(null);
  const kinds: SecretKind[] =
    props.policy.mode === "BOTH"
      ? ["PASSPHRASE", "CLASSIC"]
      : [props.policy.mode];
  const generate = (kind: SecretKind) =>
    setProposal({
      kind,
      secret: generateAccountSecret(props.policy, kind, props.username),
    });
  return (
    <div className="secret-generator-control span-2">
      <span className="secret-generator-heading">
        <b>{t("Génération sécurisée")}</b>
        <small>
          {t("Le résultat reste une proposition jusqu’à votre validation.")}
        </small>
      </span>
      {!proposal ? (
        <div className="secret-generator-start">
          {kinds.map((kind) => (
            <button key={kind} onClick={() => generate(kind)} type="button">
              {kind === "PASSPHRASE"
                ? t("Proposer une phrase secrète")
                : t("Proposer un mot de passe")}
            </button>
          ))}
        </div>
      ) : (
        <div className="secret-proposal" role="status">
          <span className="secret-proposal-label">
            {proposal.kind === "PASSPHRASE"
              ? t("Phrase proposée")
              : t("Mot de passe proposé")}
          </span>
          {proposal.kind === "PASSPHRASE" ? (
            <PassphrasePreview
              secret={proposal.secret}
              separator={props.policy.passphraseSeparator}
            />
          ) : (
            <code className="classic-secret-preview">{proposal.secret}</code>
          )}
          <div className="secret-proposal-actions">
            <button onClick={() => generate(proposal.kind)} type="button">
              <Icon name="refresh" />{" "}{t("Régénérer")}
            </button>
            {kinds.length > 1 && (
              <button
                onClick={() =>
                  generate(
                    proposal.kind === "PASSPHRASE"
                      ? "CLASSIC"
                      : "PASSPHRASE",
                  )
                }
                type="button"
              >
                {t("Changer de type")}
              </button>
            )}
            <button
              className="accept-secret"
              onClick={() => {
                props.onGenerate(proposal.secret, proposal.kind);
                setProposal(null);
              }}
              type="button"
            >
              <Icon name="check" />{" "}{t("Utiliser ce secret")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PassphrasePreview(props: { secret: string; separator: string }) {
  const separator = props.separator || "-";
  const words = props.secret.split(separator);
  return (
    <code
      aria-label={props.secret}
      className="passphrase-preview"
      title={t("Les couleurs distinguent les mots ; les tirets font partie de la phrase.")}
    >
      {words.map((word, index) => (
        <span className={`passphrase-part color-${index % 6}`} key={`${word}-${index}`}>
          <b>{word}</b>
          {index < words.length - 1 && (
            <i aria-hidden="true">{separator}</i>
          )}
        </span>
      ))}
    </code>
  );
}

export function generateAccountSecret(
  policy: PasswordPolicy,
  requestedKind?: SecretKind,
  username?: string,
) {
  const kind = requestedKind ??
    (policy.mode === "CLASSIC" ? "CLASSIC" : "PASSPHRASE");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const secret =
      kind === "CLASSIC"
        ? generateClassicSecret(policy)
        : generatePassphrase(policy);
    if (
      (!policy.forbidUsername ||
        !username ||
        !secret.toLocaleLowerCase().includes(username.toLocaleLowerCase())) &&
      secret.length <=
        (kind === "CLASSIC"
          ? policy.maximumLength
          : policy.passphraseMaximumLength)
    )
      return secret;
  }
  throw new Error(t("Impossible de générer un secret conforme à cette politique."));
}

function generateClassicSecret(policy: PasswordPolicy) {
  const groups = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnopqrstuvwxyz",
    "23456789",
    "!@#$%*-_",
  ];
  const required = [
    policy.requireUppercase ? pick(groups[0]!) : "",
    policy.requireLowercase ? pick(groups[1]!) : "",
    policy.requireNumber ? pick(groups[2]!) : "",
    policy.requireSymbol ? pick(groups[3]!) : "",
  ].filter(Boolean);
  const alphabet = groups.join("");
  const length = Math.min(
    policy.maximumLength,
    Math.max(policy.minimumLength, 20, required.length),
  );
  const characters = [
    ...required,
    ...Array.from({ length: length - required.length }, () => pick(alphabet)),
  ];
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const target = randomIndex(index + 1);
    [characters[index], characters[target]] = [
      characters[target]!,
      characters[index]!,
    ];
  }
  return characters.join("");
}

function generatePassphrase(policy: PasswordPolicy) {
  const words = [
    ...(policy.passphraseDictionaries.includes("FR") ? FRENCH_WORDS : []),
    ...(policy.passphraseDictionaries.includes("EN") ? ENGLISH_WORDS : []),
    ...(policy.passphraseDictionaries.includes("CUSTOM")
      ? policy.customPassphraseWords
      : []),
  ];
  const dictionary = words.length >= 20 ? words : currentLanguage().startsWith("fr") ? FRENCH_WORDS : ENGLISH_WORDS;
  const targetWords = Math.min(
    policy.passphraseMaximumWords,
    Math.max(policy.passphraseMinimumWords, policy.passphraseDefaultWords),
  );
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const selected = Array.from({ length: targetWords }, () => pick(dictionary));
    while (
      selected.join(policy.passphraseSeparator).length <
        policy.passphraseMinimumLength &&
      selected.length < policy.passphraseMaximumWords
    )
      selected.push(pick(dictionary));
    const value = selected.join(policy.passphraseSeparator);
    if (value.length <= policy.passphraseMaximumLength) return value;
  }
  const shortest = [...dictionary].sort((left, right) => left.length - right.length);
  return shortest
    .slice(0, policy.passphraseMinimumWords)
    .join(policy.passphraseSeparator);
}

function pick(values: string | string[]) {
  return values[randomIndex(values.length)]!;
}

function randomIndex(maximum: number) {
  if (maximum <= 1) return 0;
  const range = 2 ** 32;
  const ceiling = range - (range % maximum);
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while (value[0]! >= ceiling);
  return value[0]! % maximum;
}
