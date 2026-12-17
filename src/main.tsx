import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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
