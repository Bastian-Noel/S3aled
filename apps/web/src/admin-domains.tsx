import { t, tn } from "./i18n";
import { useState, type FormEvent } from "react";
import {
  addDomain, decideSignup, removeDomain, saveDomain, testAddress, verifyDomain,
  type AccountTypeItem, type DomainRule, type MailDomain, type OidcOverview, type PendingSignup, type SignInMode, type SignupRule,
} from "./control-api";
import { DomainExceptions, incompleteException, SIGN_IN_LABEL } from "./admin-domain-exceptions";
import { ControlNotice } from "./control-shell";
import { SelectField, TextField } from "./control-fields";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { friendlyApiError } from "./upload-api";

const SIGNUP: Array<{ value: SignupRule; label: string; hint: string }> = [
  { value: "AUTO", label: t("Automatique"), hint: t("Le compte s’ouvre dès que l’adresse est prouvée par un code.") },
  { value: "APPROVAL", label: t("À valider"), hint: t("La personne fait sa demande, vous l’acceptez dans l’onglet Liste.") },
  { value: "INVITE", label: t("Sur invitation"), hint: t("Seul un administrateur crée les comptes.") },
  { value: "REFUSED", label: t("Refusé"), hint: t("Aucun compte avec ces adresses, même créé par un administrateur.") },
];
const SIGN_IN: Array<{ value: SignInMode; hint: string }> = [
  { value: "PASSWORD", hint: t("Le mot de passe du compte, géré ici.") },
  { value: "OIDC_OPTIONAL", hint: t("Le bouton de l’entreprise s’ajoute au mot de passe.") },
  { value: "OIDC_REQUIRED", hint: t("Seule la connexion de l’entreprise est acceptée.") },
];
const OTHER = "*";
const nameOf = (id: string) => (id === OTHER ? t("Tous les autres domaines") : id);

export function DomainsAdmin(props: {
  domains: MailDomain[];
  mailReady: boolean;
  profiles: AccountTypeItem[];
  oidc: OidcOverview;
  onDomains(items: MailDomain[]): void;
  /** Profiles of existing accounts may have moved with the rule. */
  onAccountsMoved(): void;
  onToast(message: string): void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Only user profiles: administrator rights are always given by hand.
  const profiles = props.profiles.filter((item) => item.role === "USER");
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const domain = name.trim().toLowerCase().replace(/^@/u, "");
    void run(async () => { props.onDomains((await addDomain(domain)).items); setName(""); setOpen(domain); });
  };
  return <div className="domains">
    {!props.mailReady && <ControlNotice tone="warning" title={t("Aucun service d’e-mail")}>{t("Sans lui, personne ne peut prouver son adresse : les règles « Automatique » et « À valider » attendent. Configurez-le dans Service, E-mails.")}</ControlNotice>}
    <form className="domain-add" onSubmit={add}>
      <TextField label={t("Ajouter un domaine")} onChange={(event) => setName(event.target.value)} placeholder={t("entreprise.fr")} value={name} />
      <button className="ds-button primary" disabled={busy || !name.trim()} type="submit"><Icon name="plus" />{t("Ajouter")}</button>
    </form>
    <ul className="domain-list">
      {props.domains.map((domain) => <DomainCard
        busy={busy}
        domain={domain}
        key={`${domain.id}:${JSON.stringify(ruleOf(domain))}`}
        onRemove={() => void run(async () => { props.onDomains((await removeDomain(domain.id)).items); props.onAccountsMoved(); props.onToast(t("Domaine retiré. Ses comptes gardent leur profil.")); })}
        onSave={(rule) => void run(async () => {
          const result = await saveDomain(domain.id, rule);
          props.onDomains(result.items);
          if (result.moved) props.onAccountsMoved();
          props.onToast(result.moved ? tn(result.moved, "Règle enregistrée. {moved} compte a changé de profil. || Règle enregistrée. {moved} comptes ont changé de profil.", { moved: result.moved }) : t("Règle enregistrée."));
        })}
        onToggle={() => setOpen(open === domain.id ? null : domain.id)}
        onVerify={() => void run(async () => {
          const result = await verifyDomain(domain.id);
          props.onDomains(result.items);
          props.onToast(result.verified ? t("Domaine vérifié.") : t("Enregistrement introuvable. Un changement DNS peut mettre quelques heures à être visible."));
        })}
        oidc={props.oidc}
        onIncomplete={(label) => props.onToast(t("Complétez l’exception « {label} » avant d’enregistrer.", { label: label || t("sans nom") }))}
        open={open === domain.id}
        profiles={profiles}
      />)}
    </ul>
    <AddressTester groups={props.oidc.items.some((item) => item.fields.groups)} profiles={props.profiles} />
  </div>;
}

const ruleOf = ({ signup, accountTypeId, profileSync, signIn, connectorId, exceptions }: MailDomain): DomainRule => ({ signup, accountTypeId, profileSync, signIn, ...(connectorId ? { connectorId } : {}), exceptions });

function DomainCard(props: {
  domain: MailDomain; busy: boolean; open: boolean; profiles: AccountTypeItem[]; oidc: OidcOverview;
  onIncomplete(label: string): void;
  onToggle(): void; onVerify(): void; onRemove(): void;
  onSave(rule: DomainRule): void;
}) {
  const { domain } = props;
  const other = domain.id === OTHER;
  const [rule, setRule] = useState<DomainRule>(() => ruleOf(domain));
  const dirty = JSON.stringify(rule) !== JSON.stringify(ruleOf(domain));
  const connectors = props.oidc.items.filter((item) => item.enabled || item.id === rule.connectorId);
  const connector = connectors.find((item) => item.id === rule.connectorId);
  const verified = other || Boolean(domain.verifiedAt);
  const waiting = !verified && (rule.signup === "AUTO" || rule.signup === "APPROVAL");
  // Never lock anybody out: what is still missing before the company sign-in can be the only one.
  const missing = other ? t("Impossible ici : on ne peut pas prouver que ces domaines sont à vous.") : !domain.verifiedAt ? t("Vérifiez d’abord le domaine.") : !connector?.lastSuccessAt ? t("Testez d’abord le connecteur, dans « Connexion OIDC ».") : !props.oidc.rescueAccountId ? t("Choisissez d’abord un compte de secours, dans « Connexion OIDC ».") : "";
  const save = () => { const bad = incompleteException(rule.exceptions); if (bad) props.onIncomplete(bad.label); else props.onSave(rule); };
  const profile = props.profiles.find((item) => item.id === domain.accountTypeId)?.label ?? domain.accountTypeId;
  const moving = rule.accountTypeId !== domain.accountTypeId && rule.profileSync === "ALWAYS" ? domain.accounts.following : 0;
  // Nobody can prove they own every other domain: opening them without a check would open the service to the world.
  const choices = SIGNUP.filter((item) => !other || item.value !== "AUTO");
  return <li className={`domain-card paper${props.open ? " is-open" : ""}`}>
    <button aria-expanded={props.open} className="domain-head" onClick={props.onToggle} type="button">
      <span><b>{nameOf(domain.id)}</b><small>{tn(domain.accounts.matching, "{SIGN_IN_LABEL} · {label} · profil {profile}{count} · {matching} compte || {SIGN_IN_LABEL} · {label} · profil {profile}{count} · {matching} comptes", { SIGN_IN_LABEL: SIGN_IN_LABEL[domain.signIn], label: SIGNUP.find((item) => item.value === domain.signup)!.label.toLowerCase(), profile, count: domain.exceptions.length > 0 && tn(domain.exceptions.length, " · {count} exception ||  · {count} exceptions", { count: domain.exceptions.length }), matching: domain.accounts.matching })}</small></span>
      {!other && <em className={`domain-state${verified ? " is-ok" : ""}`}>{verified ? t("Vérifié") : t("À vérifier")}</em>}
      <Icon name={props.open ? "chevron-up" : "chevron-down"} />
    </button>
    {props.open && <div className="domain-body">
      {!other && domain.dnsRecord && <section>
        <h4>{t("Vérification DNS")}</h4>
        {verified ? <p>{t("Ce domaine est bien à vous. Vous pouvez laisser l’enregistrement en place.")}</p> : <>
          <p>{t("Ajoutez cet enregistrement TXT chez votre hébergeur de domaine, puis vérifiez. Rien n’est automatique avant.")}</p>
          <dl className="domain-dns"><div><dt>{t("Nom")}</dt><dd><code>{domain.dnsRecord.name}</code></dd></div><div><dt>{t("Valeur")}</dt><dd><code>{domain.dnsRecord.value}</code></dd></div></dl>
          <button className="ds-button secondary" disabled={props.busy} onClick={props.onVerify} type="button"><Icon name="refresh" />{t("Vérifier")}</button>
        </>}
      </section>}
      <section>
        <h4>{t("Connexion")}</h4>
        {connectors.length === 0 ? <p>{t("Par mot de passe. Pour la connexion de l’entreprise, ajoutez un connecteur dans l’onglet « Connexion OIDC ».")}</p> : <>
          <div aria-label={t("Connexion")} className="domain-choices" role="radiogroup">
            {SIGN_IN.map((item) => { const blocked = item.value === "OIDC_REQUIRED" && missing && rule.signIn !== "OIDC_REQUIRED"; return <button aria-checked={rule.signIn === item.value} className="ds-state" data-state={rule.signIn === item.value ? "on" : undefined} disabled={Boolean(blocked)} key={item.value} onClick={() => setRule({ ...rule, signIn: item.value, ...(item.value === "PASSWORD" ? {} : { connectorId: rule.connectorId ?? connectors[0]!.id }) })} role="radio" type="button"><b>{SIGN_IN_LABEL[item.value]}</b><small>{blocked ? missing : item.hint}</small></button>; })}
          </div>
          {connectors.length > 0 && (rule.signIn !== "PASSWORD" || rule.connectorId) && <div className="domain-connector"><SelectField label={t("Connecteur")} onChange={(event) => setRule({ ...rule, connectorId: event.target.value })} value={rule.connectorId ?? ""}>{connectors.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</SelectField></div>}
          {rule.signIn !== "PASSWORD" && !verified && <p className="domain-warning">{t("En attente de la vérification DNS : d’ici là, le mot de passe reste utilisé.")}</p>}
        </>}
      </section>
      <section>
        <h4>{t("Nouveaux comptes")}</h4>
        <div aria-label={t("Nouveaux comptes")} className="domain-choices" role="radiogroup">
          {choices.map((item) => <button aria-checked={rule.signup === item.value} className="ds-state" data-state={rule.signup === item.value ? "on" : undefined} key={item.value} onClick={() => setRule({ ...rule, signup: item.value })} role="radio" type="button"><b>{item.label}</b><small>{item.hint}</small></button>)}
        </div>
        {waiting && <p className="domain-warning">{t("En attente de la vérification DNS : d’ici là, les comptes restent sur invitation.")}</p>}
      </section>
      <section>
        <h4>{t("Profil")}</h4>
        <div className="field-grid columns-2">
          <SelectField label={t("Profil donné")} onChange={(event) => setRule({ ...rule, accountTypeId: event.target.value })} value={rule.accountTypeId}>
            {props.profiles.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </SelectField>
          <SelectField label={t("Quand il change ici")} onChange={(event) => setRule({ ...rule, profileSync: event.target.value as MailDomain["profileSync"] })} value={rule.profileSync}>
            <option value="ALWAYS">{t("Les comptes existants suivent")}</option>
            <option value="AT_CREATION">{t("Seuls les nouveaux comptes sont concernés")}</option>
          </SelectField>
        </div>
      </section>
      <section>
        <h4>{t("Exceptions")}</h4>
        <DomainExceptions canRequire={!missing} connector={connector} domainId={domain.id} items={rule.exceptions} onChange={(exceptions) => setRule({ ...rule, exceptions })} profiles={props.profiles} />
      </section>
      <section>
        <h4>{t("Effet sur les comptes")}</h4>
        <p>{other ? domain.accounts.following === 0 ? tn(domain.accounts.matching, "{matching} compte avec ces adresses, aucun ne suit sa règle.{text}{signIn} || {matching} comptes avec ces adresses, aucun ne suit sa règle.{text}{signIn}", { matching: domain.accounts.matching, text: moving > 0 ? tn(moving, " {moving} compte changera de profil à l’enregistrement. ||  {moving} comptes changeront de profil à l’enregistrement.", { moving }) : t(" Un profil choisi à la main ne bouge jamais."), signIn: rule.signIn === "OIDC_REQUIRED" && domain.signIn !== "OIDC_REQUIRED" && t(" Leur mot de passe ne sera plus accepté à la prochaine connexion.") }) : tn(domain.accounts.matching, "{matching} compte avec ces adresses, {following}.{text2}{signIn} || {matching} comptes avec ces adresses, {following}.{text2}{signIn}", { matching: domain.accounts.matching, following: tn(domain.accounts.following, "{following} suit sa règle || {following} suivent sa règle", { following: domain.accounts.following }), text2: moving > 0 ? tn(moving, " {moving} compte changera de profil à l’enregistrement. ||  {moving} comptes changeront de profil à l’enregistrement.", { moving }) : t(" Un profil choisi à la main ne bouge jamais."), signIn: rule.signIn === "OIDC_REQUIRED" && domain.signIn !== "OIDC_REQUIRED" && t(" Leur mot de passe ne sera plus accepté à la prochaine connexion.") }) : domain.accounts.following === 0 ? tn(domain.accounts.matching, "{matching} compte avec ce domaine, aucun ne suit sa règle.{text}{signIn} || {matching} comptes avec ce domaine, aucun ne suit sa règle.{text}{signIn}", { matching: domain.accounts.matching, text: moving > 0 ? tn(moving, " {moving} compte changera de profil à l’enregistrement. ||  {moving} comptes changeront de profil à l’enregistrement.", { moving }) : t(" Un profil choisi à la main ne bouge jamais."), signIn: rule.signIn === "OIDC_REQUIRED" && domain.signIn !== "OIDC_REQUIRED" && t(" Leur mot de passe ne sera plus accepté à la prochaine connexion.") }) : tn(domain.accounts.matching, "{matching} compte avec ce domaine, {following}.{text2}{signIn} || {matching} comptes avec ce domaine, {following}.{text2}{signIn}", { matching: domain.accounts.matching, following: tn(domain.accounts.following, "{following} suit sa règle || {following} suivent sa règle", { following: domain.accounts.following }), text2: moving > 0 ? tn(moving, " {moving} compte changera de profil à l’enregistrement. ||  {moving} comptes changeront de profil à l’enregistrement.", { moving }) : t(" Un profil choisi à la main ne bouge jamais."), signIn: rule.signIn === "OIDC_REQUIRED" && domain.signIn !== "OIDC_REQUIRED" && t(" Leur mot de passe ne sera plus accepté à la prochaine connexion.") })}</p>
      </section>
      <footer>
        {!other && <ConfirmButton confirmLabel={t("Retirer, les comptes restent")} disabled={props.busy} icon="trash" label={t("Retirer")} onConfirm={props.onRemove} variant="danger" />}
        <button className="ds-button primary" disabled={props.busy || !dirty} onClick={save} type="button">{t("Enregistrer")}</button>
      </footer>
    </div>}
  </li>;
}

/** "What happens to this address?": the server answers with the very rule it applies at sign-up. */
function AddressTester(props: { profiles: AccountTypeItem[]; groups: boolean }) {
  const [email, setEmail] = useState("");
  const [groups, setGroups] = useState("");
  const [answer, setAnswer] = useState("");
  const test = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const result = await testAddress(email, groups.split(",").map((item) => item.trim()).filter(Boolean));
      const profile = props.profiles.find((item) => item.id === result.accountTypeId)?.label ?? result.accountTypeId;
      const text = {
        AUTO: t("Compte ouvert dès que l’adresse est prouvée, avec le profil {profile}.", { profile }),
        APPROVAL: t("Demande à valider par un administrateur, puis profil {profile}.", { profile }),
        INVITE: result.waitingForDns ? t("Sur invitation pour l’instant : le domaine n’est pas encore vérifié.") : t("Sur invitation : un administrateur doit créer le compte."),
        REFUSED: t("Refusée : aucun compte possible avec cette adresse."),
      }[result.outcome];
      setAnswer(result.exceptionLabel ? result.expiresInDays ? t("Règle « {domainId} », exception « {exceptionLabel} ». Connexion : {SIGN_IN_LABEL}. {text} Le compte expire après {expiresInDays} jours.", { domainId: nameOf(result.domainId), exceptionLabel: result.exceptionLabel, SIGN_IN_LABEL: SIGN_IN_LABEL[result.signIn], text, expiresInDays: result.expiresInDays }) : t("Règle « {domainId} », exception « {exceptionLabel} ». Connexion : {SIGN_IN_LABEL}. {text}", { domainId: nameOf(result.domainId), exceptionLabel: result.exceptionLabel, SIGN_IN_LABEL: SIGN_IN_LABEL[result.signIn], text }) : result.expiresInDays ? t("Règle « {domainId} ». Connexion : {SIGN_IN_LABEL}. {text} Le compte expire après {expiresInDays} jours.", { domainId: nameOf(result.domainId), SIGN_IN_LABEL: SIGN_IN_LABEL[result.signIn], text, expiresInDays: result.expiresInDays }) : t("Règle « {domainId} ». Connexion : {SIGN_IN_LABEL}. {text}", { domainId: nameOf(result.domainId), SIGN_IN_LABEL: SIGN_IN_LABEL[result.signIn], text }));
    } catch (caught) { setAnswer(friendlyApiError(caught)); }
  };
  return <form className="domain-test" onSubmit={(event) => void test(event)}>
    <TextField label={t("Tester une adresse")} onChange={(event) => { setEmail(event.target.value); setAnswer(""); }} placeholder={t("claire@entreprise.fr")} type="email" value={email} />
    {props.groups && <TextField label={t("Avec ces groupes")} onChange={(event) => { setGroups(event.target.value); setAnswer(""); }} placeholder={t("Direction, Compta")} value={groups} />}
    <button className="ds-button secondary" disabled={!email} type="submit">{t("Tester")}</button>
    {answer && <p role="status">{answer}</p>}
  </form>;
}

/** Requests waiting for an administrator, above the account list. */
export function PendingSignups(props: { items: PendingSignup[]; onDecided(id: string, approved: boolean): void; onToast(message: string): void }) {
  const [busy, setBusy] = useState(false);
  if (!props.items.length) return null;
  const decide = async (item: PendingSignup, approved: boolean) => {
    setBusy(true);
    try {
      const { username } = await decideSignup(item.id, approved ? "approve" : "refuse");
      props.onDecided(item.id, approved);
      props.onToast(approved ? t("Compte @{username} ouvert.", { username }) : t("Demande refusée."));
    } catch (caught) { props.onToast(friendlyApiError(caught)); } finally { setBusy(false); }
  };
  return <section className="signup-queue paper">
    <h3>{t("Demandes à valider")}</h3>
    <ul>{props.items.map((item) => <li key={item.id}>
      <span><b>{item.displayName}</b><small>{t("{email} · adresse vérifiée", { email: item.email })}</small></span>
      <span><ConfirmButton confirmLabel={t("Confirmer le refus")} disabled={busy} icon="close" label={t("Refuser")} onConfirm={() => void decide(item, false)} variant="danger" />
        <button className="ds-button primary" disabled={busy} onClick={() => void decide(item, true)} type="button">{t("Accepter")}</button></span>
    </li>)}</ul>
  </section>;
}
