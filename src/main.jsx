import axios from "axios";
import { createRoot } from "react-dom/client";
import { supabase, supabaseConfigured } from "./lib/supabaseClient.js";
import App from "./App.jsx";

window.axios = axios;
window.WebKasirSessionToken = async () => {
  if (!supabaseConfigured) return "";
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token || "";
};

createRoot(document.getElementById("root")).render(<App />);
