import axios from "axios";
import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

async function axiosFetch(input, init = {}) {
  const request = input instanceof Request ? input : null;
  const requestUrl = request ? request.url : String(input);
  const method = String(init.method || request?.method || "GET").toUpperCase();
  const headers = new Headers(request?.headers);
  new Headers(init.headers).forEach((value, name) => headers.set(name, value));
  const body = init.body ?? (request && !["GET", "HEAD"].includes(method)
    ? await request.clone().arrayBuffer()
    : undefined);

  let result;
  try {
    result = await axios.request({
      url: requestUrl,
      method,
      headers: Object.fromEntries(headers.entries()),
      data: body,
      signal: init.signal || request?.signal,
      responseType: "text",
      transformResponse: [(value) => value],
      validateStatus: () => true,
    });
  } catch (error) {
    if (axios.isCancel(error) || error.code === "ERR_CANCELED") {
      throw new DOMException("The request was aborted.", "AbortError");
    }
    throw error;
  }

  const responseHeaders = new Headers();
  for (const [name, value] of Object.entries(result.headers.toJSON())) {
    if (Array.isArray(value)) value.forEach((item) => responseHeaders.append(name, item));
    else if (value != null) responseHeaders.set(name, String(value));
  }
  const responseBody = [204, 205, 304].includes(result.status) ? null : result.data;
  return new Response(responseBody, {
    status: result.status,
    statusText: result.statusText || "",
    headers: responseHeaders,
  });
}

export const supabase = createClient(url, key, {
  global: { fetch: axiosFetch },
});
