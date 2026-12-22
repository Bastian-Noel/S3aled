import { t } from "./i18n";
export const adminValueLabels: Record<string, string> = {
  UPLOAD: t("Envoyer"),
  FILES: t("Mes fichiers"),
  TRANSFERS: t("Mes partages"),
  RECEIVE: t("Recevoir"),
  CREDITS: t("Crédits et utilisation"),
  DAILY: t("Chaque jour"),
  WEEKLY: t("Chaque semaine"),
  MONTHLY: t("Chaque mois"),
  QUARTERLY: t("Chaque trimestre"),
  SEMIANNUAL: t("Chaque semestre"),
  ANNUAL: t("Chaque année"),
  ALLOWED: t("Disponible au choix"),
  REQUIRED: t("Toujours obligatoire"),
  FORBIDDEN: t("Indisponible"),
  ACTIVE: t("Actif"),
  DISABLED: t("Désactivé"),
  PENDING: t("En attente"),
  APPROVED: t("Acceptée"),
  REJECTED: t("Refusée"),
  CANCELLED: t("Annulée"),
  USER: t("Utilisateur"),
  ADMIN: t("Administrateur"),
  SUPERADMIN: t("Superadministrateur"),
  STANDARD: t("Standard"),
  STORAGE_QUOTA: t("Espace de stockage"),
  MONTHLY_CREDITS: t("Dépense mensuelle de crédits"),
  CREDIT_BALANCE: t("Solde de crédits"),
  FILE_SIZE: t("Taille maximale d’un fichier"),
  TRANSFER_SIZE: t("Taille maximale d’un envoi"),
};

/** Texts shared by several pages. */
export const interfaceTexts = {
  common: {
    cancel: t("Annuler"),
    close: t("Fermer"),
    save: t("Enregistrer"),
    saving: t("Enregistrement…"),
    signIn: t("Se connecter"),
    signingIn: t("Connexion…"),
    username: t("Identifiant"),
    password: t("Mot de passe"),
    administration: t("Administration"),
    myAccount: t("Mon compte"),
    signOut: t("Se déconnecter"),
    backToUpload: t("Retour à l’envoi"),
    french: t("Français"),
    language: t("Langue"),
  },
  shell: {
    primaryNavigation: t("Navigation principale"),
    sections: t("Sections"),
    upload: t("Envoyer"),
    manageAccount: t("Gérer mon compte"),
    accountEyebrow: `S3ALED / ${t("Mon compte").toUpperCase()}`,
    adminEyebrow: `S3ALED / ${t("Administration").toUpperCase()}`,
    loading: t("Chargement des paramètres…"),
    loadingDetail: t("Lecture des politiques et des droits effectifs."),
    unsaved: t("Modifications non enregistrées"),
    saved: t("Tout est enregistré"),
    serverValidation:
      t("Les contraintes sont vérifiées côté serveur avant application."),
  },
  upload: {
    navigation: {
      transfers: t("Partages"),
      receive: t("Recevoir"),
      fileRequests: t("Demandes de fichiers"),
      fileRequestsHint: t("Collecter des fichiers dans un espace dédié."),
      guestPasses: t("Liens d’envoi invité"),
      guestPassesHint: t("Prêter un envoi à quelqu’un sans compte."),
      usage: t("Utilisation"),
      settings: t("Paramètres"),
      accountRequired: t("Compte requis"),
      connection: t("Connexion"),
      openMenu: t("Ouvrir le menu"),
    },
    hero: {
      eyebrow: `S3ALED / ${t("Envoyer").toUpperCase()} / 001`,
      title: t("Envoyer"),
      titleAccent: t("des fichiers."),
      lead: t("Déposez. Ajustez. Envoyez."),
      description:
        t("Les options essentielles restent visibles jusqu’à l’envoi, sans imposer de configuration complexe."),
    },
    login: {
      eyebrow: t("COMPTE S3ALED"),
      title: t("Se connecter"),
      description:
        t("Votre compte est nécessaire pour vérifier les limites et réserver le coût."),
      development: t("ACCÈS RAPIDE · DÉVELOPPEMENT"),
      asSuperadmin: t("Entrer comme superadmin"),
      asUser: t("Entrer comme utilisateur"),
    },
    palette: {
      label: t("Palette"),
      names: {
        herbier: t("Herbier"),
        brume: t("Brume"),
        peche: t("Pêche"),
        lilas: t("Lilas"),
      },
    },
    cursor: { unavailable: t("Indisponible") },
  },
  account: {
    title: t("Votre espace personnel"),
    introduction:
      t("Vos préférences personnelles restent dans les limites fixées par l’administration. Les réglages indisponibles sont affichés et verrouillés, jamais silencieusement ignorés."),
    nav: {
      overview: [t("Vue d’ensemble"), t("Compte, espace et limites")],
      profile: [t("Profil"), t("Identité et contact")],
      appearance: [t("Apparence et langue"), t("Thème, langue et fuseau horaire")],
      notifications: [t("Notifications"), t("Événements importants")],
      security: [t("Mot de passe"), t("Le changer, en générer un")],
      sessions: [t("Appareils connectés"), t("Où votre compte est ouvert")],
      credits: [t("Crédits et limites"), t("Solde, historique et demandes")],
    },
    login: {
      eyebrow: t("ESPACE PERSONNEL"),
      title: t("Retrouvez votre compte."),
      description:
        t("Connectez-vous avec votre identifiant. L’adresse e-mail reste facultative."),
      failure: t("Connexion impossible"),
      open: t("Ouvrir mon compte"),
    },
  },
  admin: {
    title: t("Centre d’administration"),
    introduction:
      t("Configuration initiale, politiques de sécurité, coûts, comptes et exploitation. Chaque modification est validée puis auditée par le backend."),
    loading: t("Ouverture de l’administration…"),
    valueLabels: adminValueLabels,
    nav: {
      overview: [t("Vue d’ensemble"), t("Activité et état du service")],
      users: [t("Comptes"), t("Utilisateurs, rôles et crédits")],
      accountTypes: [t("Types de comptes"), t("Profils de quotas réutilisables")],
      requests: [t("Demandes de limites"), t("Validation des demandes")],
      branding: [t("Identité"), t("Nom, thème, logo et favicon")],
      interface: [t("Interface"), t("Affichage et confirmation")],
      features: [t("Fonctions"), t("Activation globale des routes")],
      uploads: [t("Dépôt"), t("Fichiers, ZIP et intégrité")],
      sharing: [t("Partage"), t("Liens et téléchargements")],
      limits: [t("Limites par défaut"), t("Quotas et autorisations")],
      defaults: [t("Valeurs par défaut"), t("Nouveaux comptes et envois")],
      customization: [t("Personnalisation"), t("Choix laissés aux utilisateurs")],
      credits: [t("Coûts et crédits"), t("Tarifs, jetons et recrédits")],
      automation: [t("Automatisation"), t("Allocations et alertes")],
      security: [t("Sécurité"), t("Sessions, mots de passe, abus")],
      retention: [t("Rétention"), t("Suppression et nettoyage")],
      smtp: ["E-mail / SMTP", t("Notifications facultatives")],
      operations: [t("Exploitation"), t("Maintenance et audit")],
      activity: [t("Activité"), t("Audit et notifications")],
    },
    login: {
      eyebrow: t("ADMINISTRATION"),
      title: t("Accès protégé."),
      description: t("Connectez-vous avec un compte administrateur autorisé."),
      failure: t("Accès impossible"),
      open: t("Ouvrir l’administration"),
      checking: t("Vérification…"),
    },
  },
} as const;

type WidenText<T> = T extends string
  ? string
  : T extends readonly [infer Left, infer Right]
    ? readonly [WidenText<Left>, WidenText<Right>]
    : T extends object
      ? { readonly [Key in keyof T]: WidenText<T[Key]> }
      : T;

export type InterfaceCatalog = WidenText<typeof interfaceTexts>;
