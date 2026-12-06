// Ejemplo: enviar eventos a GA4 / Meta Pixel / lo que uses.
import { on } from "../utils/hooks.js";
const send = (name, data) => window.gtag?.("event", name, data); // reemplaza por tu herramienta
on("product:view", (p) => send("view_item", { item_name: p.title }));
on("cart:add", (d) => send("add_to_cart", { quantity: d.quantity }));
on("checkout:start", () => send("begin_checkout", {}));
