// Acceso al apartado privado de inventario (inventario.html).
// Variable de entorno en Netlify: ADMIN_PASSWORD (la contraseña que escribes para entrar, mínimo 10 caracteres).
// Al entrar se entrega una sesión firmada que dura 12 horas. Si cambias la contraseña, todas las sesiones se cierran.
import { createHmac, createHash, timingSafeEqual } from "node:crypto";

const HOURS = 12;
const b64 = (s) => Buffer.from(s).toString("base64url");
const key = () => createHash("sha256")
  .update(`cr-inventario|${process.env.ADMIN_PASSWORD || ""}|${process.env.SHOPIFY_CLIENT_SECRET || ""}`).digest();
const sign = (data) => createHmac("sha256", key()).update(data).digest("base64url");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export const passwordReady = () => (process.env.ADMIN_PASSWORD || "").length >= 10;

export function checkPassword(given) {
  if (!passwordReady()) return false;
  const h = (s) => createHash("sha256").update(String(s)).digest();
  return timingSafeEqual(h(given), h(process.env.ADMIN_PASSWORD));
}

export function issueToken() {
  const exp = Date.now() + HOURS * 3600 * 1000;
  const data = b64(JSON.stringify({ exp }));
  return { token: `${data}.${sign(data)}`, exp };
}

export function validToken(req) {
  if (!passwordReady()) return false;
  const raw = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [data, sig] = raw.split(".");
  if (!data || !sig || !same(sig, sign(data))) return false;
  try { return JSON.parse(Buffer.from(data, "base64url").toString()).exp > Date.now(); } catch { return false; }
}

// Solo se aceptan peticiones del mismo sitio.
export const sameOrigin = (req) => { const o = req.headers.get("origin"); return !o || o === new URL(req.url).origin; };
