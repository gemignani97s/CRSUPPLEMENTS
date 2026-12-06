import { CONFIG } from "../config.js";

const HOST = CONFIG.shop.replace(/^https?:\/\//, "").replace(/\/+$/, "");

export async function shopify(query, variables = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`https://${HOST}/api/${CONFIG.apiVersion}/graphql.json`, {
      method: "POST",
      credentials: "omit",
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Storefront-Access-Token": CONFIG.token,
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error(`Shopify respondió ${res.status}`);
    const json = await res.json();
    if (json.errors) throw new Error(json.errors.map((e) => e.message).join(" | "));
    return json.data;
  } finally { clearTimeout(timer); }
}
