// Mapa del sitio para Google (GET /sitemap.xml): páginas fijas + todos los productos publicados en Shopify.
// Lee los productos con la Storefront API pública (la misma que usa la tienda); se guarda en caché 6 horas.
import { CONFIG } from "../../js/config.js";

const PAGES = ["/", "/catalogo", "/marcas", "/nosotros", "/recompensas"];
const Q = `query($after:String){ products(first:250, after:$after){ pageInfo{ hasNextPage endCursor } nodes{ handle updatedAt } } }`;
const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function allProducts() {
  const out = []; let after = null;
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`https://${CONFIG.shop}/api/${CONFIG.apiVersion}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Storefront-Access-Token": CONFIG.token },
      body: JSON.stringify({ query: Q, variables: { after } }),
    });
    const d = (await r.json())?.data?.products;
    if (!d) break;
    out.push(...d.nodes);
    if (!d.pageInfo.hasNextPage) break;
    after = d.pageInfo.endCursor;
  }
  return out;
}

export default async (req) => {
  const site = new URL(req.url).origin;
  let products = [];
  try { products = await allProducts(); } catch { /* si Shopify falla, al menos van las páginas fijas */ }
  const urls = [
    ...PAGES.map((p) => `<url><loc>${xml(site + p)}</loc></url>`),
    ...products.map((p) => `<url><loc>${xml(`${site}/producto?handle=${encodeURIComponent(p.handle)}`)}</loc><lastmod>${xml(p.updatedAt.slice(0, 10))}</lastmod></url>`),
  ];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", "Netlify-CDN-Cache-Control": "public, durable, s-maxage=21600" },
  });
};

export const config = { path: "/sitemap.xml" };
