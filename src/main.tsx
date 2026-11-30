import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/controls.css";
import "./styles/topbar.css";
import "./styles/canvas.css";
import "./styles/page.css";
import "./styles/slip.css";
import "./styles/stamps.css";
import "./styles/guide.css";
import "./styles/claude.css";
import "./styles/chart.css";
import "./styles/modal.css";
import "./styles/welcome.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
