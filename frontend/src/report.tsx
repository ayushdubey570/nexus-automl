import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import ReportPage from "./ReportPage";
import "./index.css";

const container = document.getElementById("root");

if (!container) {
  throw new Error("Root container #root is missing from report.html");
}

createRoot(container).render(
  <StrictMode>
    <ReportPage />
  </StrictMode>,
);
