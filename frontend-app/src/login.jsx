import { createRoot } from "react-dom/client";
import LegacyPage from "./LegacyPage.jsx";
import loginSource from "./templates/login.html?raw";
import "../style.css";

createRoot(document.getElementById("root")).render(
  <LegacyPage source={loginSource} scripts={["data-sync.js", "auth.js", "script.js"]} />,
);
