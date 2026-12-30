import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startVersionCheck } from "./lib/versionCheck";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "./styles/index.css";
import { App, reloadForNewVersion } from "./App";

// a file of an older version is gone (new upload) → load the new version once
window.addEventListener("vite:preloadError", (e) => { e.preventDefault(); reloadForNewVersion(); });
import { RouterProvider } from "./lib/router";
import { I18nProvider } from "./lib/i18n";
import { ThemeProvider } from "./lib/theme";
import { PaletteProvider } from "./theme/PaletteProvider";
import { StoreProvider } from "./lib/store";
import { AuthProvider } from "./lib/auth";
import { startHeroCards } from "./data/heroCards";
import { loadAnalytics } from "./lib/analytics";
import { startLaunch } from "./data/launch";

// Launch countdown: ask right away whether the shop is open (no flash of the shop before the countdown).
void startLaunch();
// Home page: ask for the banner cards before React renders (audit 22 Dec 2026 – no placeholder flash).
if (["", "#", "#/"].includes(location.hash)) void startHeroCards();
// Visitor statistics (Cloudflare Web Analytics) – after the page has loaded, so it never slows the shop down.
window.addEventListener("load", loadAnalytics, { once: true });

startVersionCheck();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <PaletteProvider>
        <AuthProvider>
          <StoreProvider>
            <RouterProvider>
              <App />
            </RouterProvider>
          </StoreProvider>
        </AuthProvider>
        </PaletteProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
