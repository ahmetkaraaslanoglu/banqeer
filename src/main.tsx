import "./app/initial-theme";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource-variable/dm-sans";
import "@fontsource-variable/jetbrains-mono";

import { AppShell } from "./app/app-shell";
import "./index.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root not found");
}

createRoot(root).render(
  <StrictMode>
    <AppShell />
  </StrictMode>,
);
