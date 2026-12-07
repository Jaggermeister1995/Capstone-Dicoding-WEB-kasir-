import axios from "axios";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { supabase } from "./lib/supabaseClient.js";

window.axios = axios;
window.WebKasirSessionToken = async () => {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token || "";
};

createRoot(document.getElementById("root")).render(<App />);
