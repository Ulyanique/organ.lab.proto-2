import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { OrganLabApp } from "./app/OrganLabApp";

const container = document.getElementById("root");
if (!container) throw new Error("#root element is missing from index.html");

createRoot(container).render(
  <StrictMode>
    <OrganLabApp />
  </StrictMode>,
);
