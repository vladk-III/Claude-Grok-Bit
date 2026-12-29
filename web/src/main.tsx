import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { setupInstall } from "./install";
import "@fontsource-variable/hanken-grotesk";
import "./styles.css";
import "./look";

setupInstall();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
