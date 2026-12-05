import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "./styles/index.css";
import { App } from "./App";
import { RouterProvider } from "./lib/router";
import { I18nProvider } from "./lib/i18n";
import { ThemeProvider } from "./lib/theme";
import { StoreProvider } from "./lib/store";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <StoreProvider>
          <RouterProvider>
            <App />
          </RouterProvider>
        </StoreProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
