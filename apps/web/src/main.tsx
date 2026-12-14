import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { registerServiceWorker } from "./service-worker/register-service-worker";
import "./styles.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error('index.html must contain an element with id "root".');
}

registerServiceWorker();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
