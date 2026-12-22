import { t } from "./i18n";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { loadTexts, provideInterfaceTexts } from "./i18n";
import { interfaceTexts } from "./i18n-catalog";
import { GlobalInteractionLayer, applyAppPalette, isAppPalette } from "./app-shell";
import { companyReturnPage, loadPublicConfig, resolveApiUrl } from "./upload-api";
import { AppRouter, shareTokenFromPath } from "./router";
import { GooeyBrandMark } from "./design/gooey";
import { startAnimatedFavicon, stopAnimatedFavicon } from "./design/animated-favicon";
import "./upload-page.css";
import "./control-pages.css";
// Design system last: shared components (pill, switch, state card…) override older page rules.
import "./design/system.css";

const UploadPage = lazy(() => import("./App").then((module) => ({ default: module.App })));
const AccountPage = lazy(() => import("./account-page").then((module) => ({ default: module.AccountPage })));
const AdminPage = lazy(() => loadTexts("admin").then(() => import("./admin-page")).then((module) => ({ default: module.AdminPage })));
const ReceivePage = lazy(() => import("./workspace-pages").then((module) => ({ default: module.ReceivePage })));
const TransfersPage = lazy(() => import("./workspace-pages").then((module) => ({ default: module.TransfersPage })));
const DownloadPage = lazy(() => import("./download-page").then((module) => ({ default: module.DownloadPage })));
const PublicInfoPage = lazy(() => import("./public-info").then((module) => ({ default: module.PublicInfoPage })));
const DepositPage = lazy(() => import("./deposit-page").then((module) => ({ default: module.DepositPage })));

provideInterfaceTexts(interfaceTexts);
const path = window.location.pathname.replace(/\/+$/, "") || "/";
const storedPalette = localStorage.getItem("s3aled-palette");
applyAppPalette(isAppPalette(storedPalette) ? storedPalette : "herbier", false);

void loadPublicConfig().then(async ({ branding, pwa }) => {
  document.title = branding.appName;
  const logo = branding.logoMode === "URL" ? branding.logoUrl : branding.logoMode === "UPLOAD" ? resolveApiUrl("/v2/public/branding/assets/logo") : null;
  if (logo) localStorage.setItem("s3aled-logo-src", logo); else localStorage.removeItem("s3aled-logo-src");
  window.dispatchEvent(new CustomEvent("s3aled:branding", { detail: { logo } }));
  if (!storedPalette && isAppPalette(branding.defaultTheme)) applyAppPalette(branding.defaultTheme, false);
  const favicon = branding.faviconMode === "URL" ? branding.faviconUrl
    : branding.faviconMode === "LOGO" && branding.logoMode === "URL" ? branding.logoUrl
    : branding.faviconMode === "LOGO" && branding.logoMode === "UPLOAD" ? resolveApiUrl("/v2/public/branding/assets/logo")
    : branding.faviconMode === "UPLOAD" ? resolveApiUrl("/v2/public/branding/assets/favicon") : null;
  if (favicon) stopAnimatedFavicon(); else startAnimatedFavicon();
  if (favicon) {
    let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.append(link); }
    link.href = favicon;
  }
  let manifest = document.querySelector<HTMLLinkElement>("link[rel='manifest']");
  window.dispatchEvent(new CustomEvent("s3aled:pwa-config", { detail: { enabled: pwa.enabled, installPromptEnabled: pwa.installPromptEnabled, appName: pwa.appName } }));
  if (pwa.enabled) {
    if (!manifest) { manifest = document.createElement("link"); manifest.rel = "manifest"; document.head.append(manifest); }
    manifest.crossOrigin = "anonymous";
    manifest.href = resolveApiUrl(`/v2/public/pwa/manifest.webmanifest?appOrigin=${encodeURIComponent(location.origin)}`);
    if (pwa.offlineShellEnabled && "serviceWorker" in navigator) await navigator.serviceWorker.register("/sw.js");
  } else {
    manifest?.remove();
    // Keep the streaming download worker (scope /__dl/, see download-stream.ts): it is not part of the PWA shell.
    if ("serviceWorker" in navigator) for (const registration of await navigator.serviceWorker.getRegistrations()) {
      if (new URL(registration.scope).pathname !== "/__dl/") await registration.unregister();
    }
  }
}).catch(() => undefined);

const pageFor = (route: string) => route === "/compte" ? <AccountPage />
  : route === "/utilisation" ? <AccountPage initialSection="credits" />
  : route === "/transferts" ? <TransfersPage />
  : route === "/recevoir" ? <ReceivePage />
  : route === "/admin" ? <AdminPage />
  : ["/mentions-legales", "/confidentialite", "/conditions", "/contact", "/signaler", "/mes-donnees"].includes(route) ? <PublicInfoPage path={route} />
  : shareTokenFromPath(route) ? <DownloadPage />
  : route.startsWith("/demande/") || route.startsWith("/invite/") ? <DepositPage />
  : <UploadPage />;
// Back from the company's sign-in page: go on where it started.
const signedInFrom = companyReturnPage();
if (signedInFrom) window.location.replace(signedInFrom);
const root = createRoot(document.getElementById("root")!);
// Dev only: this file runs again after an edit, and two roots in the same element break the page.
import.meta.hot?.dispose(() => root.unmount());
root.render(
  <>
    <Suspense fallback={<div className="app-route-loader" role="status"><GooeyBrandMark size={16} /><span>{t("Chargement…")}</span></div>}>
      <AppRouter render={pageFor} />
    </Suspense>
    <GlobalInteractionLayer />
  </>,
);
