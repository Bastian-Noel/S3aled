import { t } from "./i18n";
import { useState } from "react";
import type { InterfacePolicyV2 } from "@s3aled/contracts";
import { FieldGroup, ToggleField } from "./control-fields";
import { Icon } from "./components/icon";

/** Which page opens after signing in: one lit icon among the rows. */
export function ArrivalButton(props: { label: string; selected: boolean; onSelect(): void }) {
  const text = props.selected ? t("« {label} » s’ouvre après la connexion", { label: props.label }) : t("Ouvrir « {label} » après la connexion", { label: props.label });
  return <button aria-label={text} aria-pressed={props.selected} className="arrival-button" data-tooltip={text} data-tooltip-title={t("Page d’arrivée")} onClick={props.onSelect} type="button"><Icon name="home" /></button>;
}

export function ProfileNavigationEditor(props: {
  value: InterfacePolicyV2["navigation"];
  defaultAuthenticatedPage: InterfacePolicyV2["defaultAuthenticatedPage"];
  inherited: boolean;
  global: boolean;
  embedded?: boolean;
  onChange(value: InterfacePolicyV2["navigation"]): void;
  onDefaultAuthenticatedPageChange(value: InterfacePolicyV2["defaultAuthenticatedPage"]): void;
  onInherit(): void;
}) {
  const [draggedId, setDraggedId] = useState<
    InterfacePolicyV2["navigation"][number]["id"] | null
  >(null);

  const labels = {
    UPLOAD: t("Envoyer"),
    TRANSFERS: t("Mes partages"),
    RECEIVE: t("Recevoir"),
    ACCOUNT: t("Mon compte"),
  } as const;

  const arrivalNavigationId =
    props.defaultAuthenticatedPage === "FILES" || props.defaultAuthenticatedPage === "CREDITS"
      ? "ACCOUNT"
      : props.defaultAuthenticatedPage;

  const move = (
    id: typeof draggedId,
    targetId: NonNullable<typeof draggedId>,
  ) => {
    if (!id || id === targetId) return;
    const next = [...props.value];
    const from = next.findIndex((item) => item.id === id);
    const to = next.findIndex((item) => item.id === targetId);
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    props.onChange(next);
  };

  if (props.inherited) {
    const preview = (
      <div className="profile-navigation-preview span-2">
        <span>{props.value.map((item) => labels[item.id]).join(" → ")}</span>
        <button
          className="profile-customize"
          onClick={() => props.onChange(structuredClone(props.value))}
          type="button"
        >
          {t("Personnaliser l’ordre")}
        </button>
      </div>
    );
    return props.embedded ? (
      preview
    ) : (
      <FieldGroup
        title={t("Ordre de navigation")}
        description={t("La présence des pages dépend automatiquement des accès effectifs du profil.")}
      >
        {preview}
      </FieldGroup>
    );
  }

  const editor = (
    <>
      <div className="profile-policy-status span-2">
        <b>
          {props.inherited
            ? t("Ordre hérité des paramètres globaux")
            : t("Ordre personnalisé")}
        </b>
        {!props.global && (
          <button
            onClick={() =>
              props.inherited
                ? props.onChange(structuredClone(props.value))
                : props.onInherit()
            }
            type="button"
          >
            {props.inherited ? t("Personnaliser") : t("Revenir à Globaux")}
          </button>
        )}
      </div>
      <div className="navigation-editor span-2">
        {props.value.map((item, index) => (
          <div
            className={draggedId === item.id ? "dragging" : ""}
            key={item.id}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              event.preventDefault();
              move(
                (event.dataTransfer.getData("text/profile-navigation") ||
                  draggedId) as typeof draggedId,
                item.id,
              );
              setDraggedId(null);
            }}
          >
            <button
              aria-label={t("Déplacer {labels}", { labels: labels[item.id] })}
              className="drag-handle"
              draggable
              onDragEnd={() => setDraggedId(null)}
              onDragStart={(event) => {
                setDraggedId(item.id);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/profile-navigation", item.id);
              }}
              type="button"
            >
              <Icon name="grip" />
            </button>
            <span>
              <b>{labels[item.id]}</b>
              <small>{arrivalNavigationId === item.id ? t("Page ouverte après la connexion") : t("Page de navigation")}</small>
            </span>
            <ToggleField
              checked={item.visible}
              description={t("Afficher dans la navigation.")}
              label={item.visible ? t("Visible") : t("Masquée")}
              onChange={(visible) =>
                props.onChange(
                  props.value.map((entry) =>
                    entry.id === item.id ? { ...entry, visible } : entry,
                  ),
                )
              }
            />
            <span className="nav-order-actions" aria-label={t("Réordonner")}>
              <button
                disabled={index === 0}
                onClick={() => move(item.id, props.value[index - 1]!.id)}
                type="button"
              ><Icon name="arrow-up" /></button>
              <i aria-hidden="true" />
              <button
                disabled={index === props.value.length - 1}
                onClick={() => move(item.id, props.value[index + 1]!.id)}
                type="button"
              ><Icon name="arrow-down" /></button>
            </span>
            <ArrivalButton label={labels[item.id]} onSelect={() => props.onDefaultAuthenticatedPageChange(item.id as InterfacePolicyV2["defaultAuthenticatedPage"])} selected={arrivalNavigationId === item.id} />
          </div>
        ))}
      </div>
    </>
  );

  return props.embedded ? (
    editor
  ) : (
    <FieldGroup
      title={t("Navigation")}
      description={t("Déplacez la poignée ou utilisez les flèches. L’ordre est enregistré dans le profil.")}
    >
      {editor}
    </FieldGroup>
  );
}
