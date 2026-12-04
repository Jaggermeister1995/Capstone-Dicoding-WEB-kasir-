import { createRoot } from "react-dom/client";
import LegacyPage from "./LegacyPage.jsx";
import employeeSource from "./templates/employee.html?raw";
import "../app.css";

createRoot(document.getElementById("root")).render(
  <LegacyPage source={employeeSource} scripts={["data-sync.js", "auth.js", "app.js", "karyawan.js", "settings.js"]} />,
);
