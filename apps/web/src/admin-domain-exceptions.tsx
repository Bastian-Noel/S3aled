/** Exceptions of a domain: read from top to bottom, the first true one decides instead of the rule. */
import { listOf, t } from "./i18n";
import { useState } from "react";
import type { AccountTypeItem, DomainException, DomainExceptionField, OidcConnector, SignInMode, SignupRule } from "./control-api";
import { SelectField, TextField } from "./control-fields";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { move, Picks, WordsField } from "./design/rule-parts";

export const SIGN_IN_LABEL: Record<SignInMode, string> = { PASSWORD: t("Mot de passe"), OIDC_OPTIONAL: t("OIDC au choix"), OIDC_REQUIRED: t("OIDC obligatoire") };
export const SIGNUP_LABEL: Record<SignupRule, string> = { AUTO: t("Automatique"), APPROVAL: t("À valider"), INVITE: t("Sur invitation"), REFUSED: t("Refusé") };
const FIELDS: Record<DomainExceptionField, string> = { ADDRESS: t("Adresse"), SUBDOMAIN: t("Sous-domaine"), GROUP: t("Groupe reçu"), CLAIM: t("Autre champ reçu") };
const received = (item: DomainException) => item.conditions.some((condition) => condition.field === "GROUP" || condition.field === "CLAIM");
export const incompleteException = (items: DomainException[]) => items.find((item) => !item.label.trim() || !item.conditions.length || item.conditions.some((condition) => !condition.values.length || (condition.field === "CLAIM" && !condition.claim?.trim())) || !Object.values(item.actions).some((value) => value !== undefined));

export function DomainExceptions(props: { domainId: string; items: DomainException[]; profiles: AccountTypeItem[]; connector?: OidcConnector | undefined; canRequire: boolean; onChange(items: DomainException[]): void }) {
  const [open, setOpen] = useState<string | null>(null);
  const { items } = props;
  const profile = props.profiles[0]?.id ?? "STANDARD";
  const models: Array<{ label: string; item: Pick<DomainException, "label" | "conditions" | "actions"> }> = [
    ...(props.connector?.fields.groups ? [{ label: t("Un groupe a un autre profil"), item: { label: t("Groupe particulier"), conditions: [{ field: "GROUP" as const, values: [] }], actions: { accountTypeId: profile } } }] : []),
    { label: t("Des adresses sont refusées"), item: { label: t("Adresses refusées"), conditions: [{ field: "ADDRESS", values: [] }], actions: { signup: "REFUSED" } } },
    { label: t("Des prestataires pour 90 jours"), item: { label: t("Prestataires"), conditions: [{ field: "ADDRESS", values: props.domainId === "*" ? [] : [`ext-*`] }], actions: { signup: "APPROVAL", expiresInDays: 90 } } },
    ...(props.domainId === "*" ? [] : [{ label: t("Un sous-domaine à part"), item: { label: t("Sous-domaine"), conditions: [{ field: "SUBDOMAIN" as const, values: [`filiale.${props.domainId}`] }], actions: { signup: "INVITE" as const } } }]),
  ];
  const add = (index: number) => {
    const id = `exc_${globalThis.crypto.randomUUID()}`;
    props.onChange([...items, { ...models[index]!.item, id, enabled: true, match: "ALL" }]);
    setOpen(id);
  };
  const change = (next: DomainException) => props.onChange(items.map((item) => (item.id === next.id ? next : item)));
  return <>
    {items.length === 0 && <p>{t("Aucune : la règle vaut pour toutes les adresses.")}</p>}
    {items.length > 0 && <ol className="auto-rules">{items.map((item, index) => <ExceptionCard canRequire={props.canRequire} connector={props.connector} expanded={open === item.id} first={index === 0} item={item} key={item.id} last={index === items.length - 1} onChange={change} onMove={(delta) => props.onChange(move(items, index, delta))} onRemove={() => props.onChange(items.filter((other) => other.id !== item.id))} onToggle={() => setOpen(open === item.id ? null : item.id)} profiles={props.profiles} />)}</ol>}
    <div className="exception-add"><SelectField hideLabel label={t("Ajouter une exception")} onChange={(event) => event.target.value && add(Number(event.target.value))} value="">
      <option value="">{t("Ajouter une exception…")}</option>
      {models.map((model, index) => <option key={model.label} value={index}>{model.label}</option>)}
    </SelectField></div>
  </>;
}

function describe(item: DomainException, profiles: AccountTypeItem[], groupNames: Record<string, string>) {
  const when = listOf(item.conditions.map((condition) => (condition.not ? t("sauf {value} {values}", { value: { ADDRESS: t("adresse"), SUBDOMAIN: t("sous-domaine"), GROUP: t("groupe"), CLAIM: condition.claim || t("champ") }[condition.field], values: condition.values.map((value) => groupNames[value] ?? value).join(", ") || t("à compléter") }) : `${{ ADDRESS: t("adresse"), SUBDOMAIN: t("sous-domaine"), GROUP: t("groupe"), CLAIM: condition.claim || t("champ") }[condition.field]} ${condition.values.map((value) => groupNames[value] ?? value).join(", ") || t("à compléter")}`)), item.match === "ANY" ? "or" : "and");
  const { signIn, signup, accountTypeId, expiresInDays } = item.actions;
  const then = [signIn && SIGN_IN_LABEL[signIn], signup && t("compte {SIGNUP_LABEL}", { SIGNUP_LABEL: SIGNUP_LABEL[signup].toLowerCase() }), accountTypeId && t("profil {label}", { label: profiles.find((profile) => profile.id === accountTypeId)?.label ?? accountTypeId }), expiresInDays && t("{expiresInDays} jours", { expiresInDays })].filter(Boolean).join(", ");
  return `${when[0]?.toUpperCase() ?? ""}${when.slice(1)} → ${then || t("à compléter")}`;
}

function ExceptionCard(props: { item: DomainException; expanded: boolean; first: boolean; last: boolean; canRequire: boolean; profiles: AccountTypeItem[]; connector?: OidcConnector | undefined; onToggle(): void; onChange(item: DomainException): void; onMove(delta: number): void; onRemove(): void }) {
  const { item, connector } = props;
  const groupNames = connector?.groupNames ?? {};
  const groups = [...new Set([...(connector?.seenGroups ?? []), ...item.conditions.flatMap((condition) => (condition.field === "GROUP" ? condition.values : []))])].map((value) => ({ value, label: groupNames[value] ?? value }));
  const late = received(item);
  const setCondition = (index: number, patch: Partial<DomainException["conditions"][number]>) => {
    const conditions = item.conditions.map((condition, position) => (position === index ? { ...condition, ...patch } : condition));
    const next = { ...item, conditions };
    // Groups are known after the sign-in: such an exception can no longer choose it.
    if (received(next)) { const { signIn: _signIn, ...actions } = next.actions; next.actions = actions; }
    props.onChange(next);
  };
  const act = (key: keyof DomainException["actions"], value: string | number | undefined) => {
    const { [key]: _previous, ...rest } = item.actions;
    props.onChange({ ...item, actions: value === undefined || value === "" ? rest : { ...rest, [key]: value } as DomainException["actions"] });
  };
  return <li className={`auto-rule${item.enabled ? "" : " is-off"}${props.expanded ? " is-open" : ""}`}>
    <div className="auto-rule-head">
      <button aria-checked={item.enabled} aria-label={t("Exception {label}", { label: item.label })} className="auto-switch" onClick={() => props.onChange({ ...item, enabled: !item.enabled })} role="switch" type="button"><i /></button>
      <button aria-expanded={props.expanded} className="auto-rule-summary" onClick={props.onToggle} type="button"><b>{item.label || t("Exception sans nom")}</b><small>{describe(item, props.profiles, groupNames)}</small></button>
      <span className="auto-rule-tools">
        <button aria-label={t("Monter")} className="ds-icon-button" disabled={props.first} onClick={() => props.onMove(-1)} type="button"><Icon name="arrow-up" /></button>
        <button aria-label={t("Descendre")} className="ds-icon-button" disabled={props.last} onClick={() => props.onMove(1)} type="button"><Icon name="arrow-down" /></button>
        <ConfirmButton confirmLabel={t("Supprimer")} icon="trash" iconOnly label={t("Supprimer l’exception")} onConfirm={props.onRemove} variant="danger" />
        <button aria-label={props.expanded ? t("Replier") : t("Modifier")} className="ds-icon-button" onClick={props.onToggle} type="button"><Icon name={props.expanded ? "chevron-up" : "chevron-down"} /></button>
      </span>
    </div>
    {props.expanded && <div className="auto-rule-body">
      <TextField label={t("Nom de l’exception")} maxLength={120} onChange={(event) => props.onChange({ ...item, label: event.target.value })} value={item.label} />
      <section className="auto-block">
        <h5>{t("Quand")}</h5>
        {item.conditions.map((condition, index) => <div className="auto-line-wrap" key={index}>
          {index > 0 && <button className="auto-joiner" onClick={() => props.onChange({ ...item, match: item.match === "ALL" ? "ANY" : "ALL" })} title={t("Basculer entre « et » et « ou »")} type="button">{item.match === "ALL" ? t("et") : t("ou")}</button>}
          <div className="auto-line">
            <SelectField hideLabel label={t("Condition")} onChange={(event) => setCondition(index, { field: event.target.value as DomainExceptionField, values: [] })} value={condition.field}>
              {Object.entries(FIELDS).filter(([value]) => connector || value === "ADDRESS" || value === "SUBDOMAIN" || value === condition.field).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </SelectField>
            {condition.field === "CLAIM" && <TextField hideLabel label={t("Nom du champ")} onChange={(event) => setCondition(index, { claim: event.target.value })} placeholder="department" value={condition.claim ?? ""} />}
            <SelectField hideLabel label={t("Sens")} onChange={(event) => setCondition(index, { not: event.target.value === "1" })} value={condition.not ? "1" : ""}><option value="">{t("est")}</option><option value="1">{t("n’est pas")}</option></SelectField>
            {condition.field === "GROUP" && groups.length > 0 ? <Picks add={t("Choisir un groupe…")} names={groups} onChange={(values) => setCondition(index, { values })} values={condition.values} />
              : <WordsField key={condition.field} label={FIELDS[condition.field]} onChange={(values) => setCondition(index, { values })} phrases={condition.field === "GROUP" || condition.field === "CLAIM"} placeholder={{ ADDRESS: "paul@entreprise.fr, ext-*", SUBDOMAIN: "filiale.entreprise.fr", GROUP: t("Direction, Compta"), CLAIM: t("Ventes") }[condition.field]} values={condition.values} />}
            {item.conditions.length > 1 && <button aria-label={t("Retirer la condition")} className="ds-icon-button" onClick={() => props.onChange({ ...item, conditions: item.conditions.filter((_, position) => position !== index) })} type="button"><Icon name="close" /></button>}
          </div>
        </div>)}
        <button className="auto-add-line" onClick={() => props.onChange({ ...item, conditions: [...item.conditions, { field: "ADDRESS", values: [] }] })} type="button"><Icon name="plus" />{t("Ajouter une condition")}</button>
      </section>
      <section className="auto-block">
        <h5>{t("Alors")}</h5>
        <div className="field-grid columns-2">
          <SelectField disabled={late || !connector} hint={late ? t("La connexion est choisie avant de connaître les groupes.") : undefined} label={t("Connexion")} onChange={(event) => act("signIn", event.target.value)} value={item.actions.signIn ?? ""}>
            <option value="">{t("Celle du domaine")}</option>{Object.entries(SIGN_IN_LABEL).filter(([value]) => props.canRequire || value !== "OIDC_REQUIRED" || value === item.actions.signIn).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <SelectField label={t("Nouveaux comptes")} onChange={(event) => act("signup", event.target.value)} value={item.actions.signup ?? ""}>
            <option value="">{t("Comme le domaine")}</option>{Object.entries(SIGNUP_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <SelectField label={t("Profil")} onChange={(event) => act("accountTypeId", event.target.value)} value={item.actions.accountTypeId ?? ""}>
            <option value="">{t("Celui du domaine")}</option>{props.profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
          </SelectField>
          <TextField hint={t("Vide : pas d’expiration. Seulement pour les comptes ouverts ensuite.")} label={t("Le compte expire après")} max={3650} min={1} onChange={(event) => act("expiresInDays", event.target.value ? Math.max(1, Math.min(3650, Math.round(Number(event.target.value)))) : undefined)} type="number" unit={t("jours")} value={item.actions.expiresInDays ?? ""} />
        </div>
      </section>
    </div>}
  </li>;
}
