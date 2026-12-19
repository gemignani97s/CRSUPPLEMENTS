// Mercado Libre: regreso del permiso (GET /api/ml/callback?code=…&state=…).
// Esta es la "URI de redirect" que se escribe en la app de developers.mercadolibre.com.mx.
// Solo funciona si el permiso se pidió desde inventario.html (el state va firmado y dura 15 minutos).
import { finishAuth, ensureStockWebhook, mlReady } from "../lib/mercadolibre.mjs";

const back = (status) => new Response(null, { status: 302, headers: { Location: `/inventario.html#ml=${status}`, "Cache-Control": "no-store" } });

export default async (req) => {
  const url = new URL(req.url);
  if (!mlReady()) return back("env");
  if (url.searchParams.get("error")) return back("denied"); // Ernesto le dio "Cancelar"
  const code = url.searchParams.get("code"), state = url.searchParams.get("state");
  if (!code || !state) return back("state");
  try {
    const auth = await finishAuth(code, state, url.origin);
    if (auth.site && auth.site !== "MLM") console.warn("ml site", auth.site);
    await ensureStockWebhook(process.env.URL || url.origin).catch((e) => console.warn("ml webhook", e));
    return back("ok");
  } catch (e) {
    console.error("ml callback", e.code, e.detail || e.message);
    return back(e.code === "ml-state" ? "state" : "error");
  }
};

export const config = { path: "/api/ml/callback" };
