// Apartado privado de inventario: escáner (entrada / salida / consulta), asignar códigos y crear productos.
// Habla solo con las funciones de Netlify /api/admin-login y /api/admin/* (Admin API de Shopify vía la app CR Rewards).
// Salida + "Es venta": arma un pedido (venta fuera de la página o comprobante de pedido web) y pestaña Pedidos con historial.
// Pestaña Mercado Libre: conectar la cuenta, vincular publicaciones y ver las ventas que descontaron stock.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mxn = (n) => Number(n).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
const TOKEN_KEY = "crInvSession", HIST_KEY = "crInvHistory";

const CATEGORIES = ["Suplementos", "Proteínas", "Creatinas", "Pre Entrenadores", "Bebidas", "Ropa Deportiva", "Hombres", "Mujeres",
  "Accesorios", "Oversized Tees", "Compression Tees", "Tanks & Cut-Offs", "Joggers", "Hoodie", "Jerseys", "Shorts de Hombre",
  "Leggings", "Tops", "Shorts de Dama", "Descuentos"];
const QUICK = { Talla: ["XS", "S", "M", "L", "XL", "2XL", "3XL", "Unitalla"], Tamaño: ["1 lb", "2 lb", "5 lb"], Sabor: [], Color: ["Negro", "Blanco", "Gris"] };
const BRANDS = ["Dymatize", "Ghost", "Mutant", "Nutrex", "GAT", "NOW", "USN", "Optimum Nutrition", "Gymshark", "YoungLA", "Darc Sport", "Alphalete"];

const ERRORS = {
  auth: "Tu sesión terminó. Vuelve a entrar.",
  scope: "La app de Shopify aún no tiene permiso para productos/inventario. Hay que aprobar los permisos nuevos de la app CR Rewards.",
  "barcode-used": "Ese código de barras ya es de otro producto",
  "barcode-dup": "Hay dos variantes con el mismo código de barras.",
  price: "Revisa el precio (solo números).",
  title: "Falta el nombre del producto.",
  options: "Cada variante necesita su talla/opción.",
  "no-location": "No se encontró la sucursal en Shopify.",
  size: "La foto es demasiado grande.",
  server: "Shopify no respondió bien. Intenta de nuevo.",
  busy: "Otro dispositivo guardó al mismo tiempo. Intenta de nuevo.",
  empty: "El pedido no tiene productos.",
  "shopify-order": "Escribe el número de pedido de Shopify.",
  "not-pending": "Ese pedido ya no está pendiente.",
  "ml-env": "Faltan ML_CLIENT_ID y ML_CLIENT_SECRET en Netlify.",
  "ml-not-connected": "La cuenta de Mercado Libre no está conectada.",
  "ml-api": "Mercado Libre no aceptó el cambio.",
  "ml-id": "Pega el enlace o el número de la publicación (empieza con MLM).",
  "ml-not-yours": "Esa publicación no es de la cuenta conectada.",
  "ml-token": "Mercado Libre no entregó el permiso. Intenta conectar otra vez.",
};
const errText = (e) => (ERRORS[e.error] || "Algo salió mal.") + (e.detail ? ` (${e.detail})` : "");

// ---------------- Sesión y API ----------------
let session = null;
try { session = JSON.parse(localStorage.getItem(TOKEN_KEY) || "null"); } catch {}
if (session && !(session.exp > Date.now())) session = null;

async function api(action, { method = "GET", body, params } = {}) {
  const url = `/api/admin/${action}` + (params ? `?${new URLSearchParams(params)}` : "");
  let res;
  try {
    res = await fetch(url, { method, headers: { Authorization: `Bearer ${session?.token || ""}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw { error: "net", detail: "sin conexión" }; }
  const data = await res.json().catch(() => ({ error: "server" }));
  if (res.status === 401) { logout(); throw { error: "auth" }; }
  if (!res.ok) throw data;
  return data;
}

function logout() {
  session = null;
  localStorage.removeItem(TOKEN_KEY);
  $("#app").hidden = true; $("#login").hidden = false;
  $("#password").value = ""; $("#password").focus();
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter, err = $("#loginError");
  err.textContent = ""; btn.disabled = true;
  try {
    const res = await fetch("/api/admin-login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#password").value }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      err.textContent = { password: "Contraseña incorrecta.", rate: "Demasiados intentos. Espera unos minutos.", "no-password": "Falta configurar ADMIN_PASSWORD en Netlify." }[data.error] || "No se pudo entrar.";
      return;
    }
    session = data;
    localStorage.setItem(TOKEN_KEY, JSON.stringify(data));
    start();
  } catch { err.textContent = "Sin conexión."; }
  finally { btn.disabled = false; }
});
$("#logout").addEventListener("click", logout);

// ---------------- Toast ----------------
let toastT;
function toast(msg, kind = "") {
  const t = $("#toast");
  t.textContent = msg; t.className = `inv-toast is-on ${kind ? "inv-toast--" + kind : ""}`;
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("is-on"), 2600);
}
// Sonido corto: agudo = bien, grave = error (útil al escanear sin ver la pantalla).
let audio;
function beep(ok = true) {
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 1250 : 220; o.type = ok ? "sine" : "square";
    g.gain.setValueAtTime(.12, audio.currentTime); g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + (ok ? .12 : .35));
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .4);
  } catch {}
}

// ---------------- Pestañas ----------------
function showTab(name) {
  $$(".inv-tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  $("#tab-scan").hidden = name !== "scan";
  $("#tab-new").hidden = name !== "new";
  $("#tab-ml").hidden = name !== "ml";
  $("#tab-orders").hidden = name !== "orders";
  if (name === "orders") loadOrders();
  if (name === "scan") focusScan();
  if (name === "ml") loadMl();
  window.scrollTo({ top: 0 });
}
$$(".inv-tab").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

// ======================================================================
//  ESCANEAR
// ======================================================================
let mode = localStorage.getItem("crInvMode") || "in";
const scanInput = $("#scanInput");
const qtyInput = $("#qty");
const result = $("#scanResult");

function setMode(m) {
  mode = m; localStorage.setItem("crInvMode", m);
  $$(".inv-mode").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === m)));
  document.body.dataset.mode = m;
  $("#qtyBox").hidden = m === "look";
  $("#scanForm button[type=submit]").textContent = m === "look" ? "Buscar" : m === "in" ? "Sumar" : "Restar";
  renderSaleMode();
  focusScan();
}
$$(".inv-mode").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
$$(".inv-qty__btn").forEach((b) => b.addEventListener("click", () => {
  qtyInput.value = Math.max(1, Math.min(999, (Number(qtyInput.value) || 1) + Number(b.dataset.step)));
}));
const qty = () => Math.max(1, Math.min(999, Math.trunc(Number(qtyInput.value) || 1)));

// El lector funciona como un teclado: mantenemos el cursor en el campo de escaneo mientras esa pestaña esté abierta,
// salvo que estés escribiendo en otro campo.
function focusScan() { if (!$("#tab-scan").hidden && !$("#app").hidden) scanInput.focus({ preventScroll: true }); }
document.addEventListener("click", (e) => {
  if ($("#tab-scan").hidden) return;
  if (e.target.closest("input, textarea, select, button, a, label")) return;
  setTimeout(focusScan, 0);
});
// Toque en la pista = teclado del celular para escribir el código a mano.
$("#scanHint").addEventListener("click", () => { scanInput.setAttribute("inputmode", "text"); scanInput.focus(); });
scanInput.addEventListener("blur", () => scanInput.setAttribute("inputmode", "none"));

let busy = Promise.resolve();
$("#scanForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = scanInput.value.trim();
  scanInput.value = "";
  if (!code) return;
  const delta = mode === "look" ? 0 : (mode === "in" ? 1 : -1) * qty();
  // En fila: si escaneas muy rápido, cada código se aplica en orden.
  busy = busy.then(() => handleScan(code, delta)).catch(() => {});
});

async function handleScan(code, delta) {
  result.innerHTML = `<div class="inv-card inv-res is-loading"><span class="inv-spin"></span> Buscando <b>${esc(code)}</b>…</div>`;
  let matches;
  try { ({ matches } = await api("lookup", { params: { code } })); }
  catch (e) { beep(false); result.innerHTML = errorCard(errText(e)); return; }

  if (!matches.length) { beep(false); return renderUnknown(code, delta); }
  if (matches.length > 1) { beep(false); return renderChoice(code, matches, delta); }
  await applyTo(matches[0], delta, code);
}

async function applyTo(v, delta, code) {
  if (saleActive()) return addLine(v, Math.abs(delta) || qty());
  if (!delta) { beep(true); result.innerHTML = variantCard(v, { note: "Consulta" }); return; }
  if (delta < 0 && v.available !== null && v.available + delta < 0 &&
      !confirm(`${v.product} ${v.variant}\nEn Shopify hay ${v.available}. ¿Restar ${-delta} de todas formas? (quedaría en negativo)`)) {
    result.innerHTML = variantCard(v, { note: "No se restó" }); return;
  }
  result.innerHTML = variantCard(v, { note: delta > 0 ? `Sumando ${delta}…` : `Restando ${-delta}…`, loading: true });
  try {
    const r = await api("adjust", { method: "POST", body: { inventoryItemId: v.inventoryItemId, delta } });
    beep(true);
    const entry = { id: Date.now() + Math.random(), at: Date.now(), code: code || v.barcode, product: v.product, variant: v.variant, image: v.image,
      inventoryItemId: v.inventoryItemId, delta, after: r.available };
    addHistory(entry);
    result.innerHTML = variantCard({ ...v, available: r.available }, { delta, before: r.before, entry, push: r.ml });
  } catch (e) { beep(false); result.innerHTML = variantCard(v, { error: errText(e) }); }
}

function variantCard(v, { note, delta, before, entry, error, loading, push } = {}) {
  lastCard = v;
  const img = v.image ? `<img src="${esc(v.image)}" alt="" width="96" height="96">` : `<div class="inv-res__noimg">Sin foto</div>`;
  const stock = v.available === null ? "—" : v.available;
  const change = delta ? `<span class="inv-res__delta ${delta > 0 ? "is-in" : "is-out"}">${delta > 0 ? "+" : "−"}${Math.abs(delta)}</span>` : "";
  return `<div class="inv-card inv-res ${delta ? (delta > 0 ? "is-in" : "is-out") : ""} ${loading ? "is-loading" : ""}">
    ${img}
    <div class="inv-res__info">
      <p class="inv-res__title">${esc(v.product)}</p>
      ${v.variant ? `<p class="inv-res__variant">${esc(v.variant)}</p>` : ""}
      <p class="inv-muted inv-res__meta">${v.barcode ? `Código ${esc(v.barcode)} · ` : ""}${mxn(v.price)}${v.status && v.status !== "ACTIVE" ? " · Borrador" : ""}</p>
      ${error ? `<p class="inv-error">${esc(error)}</p>` : note ? `<p class="inv-res__note">${esc(note)}</p>` : ""}
      ${mlLine(v, push)}
    </div>
    <div class="inv-res__stock">${change}<span class="inv-res__num">${esc(stock)}</span><small>${before !== undefined ? `antes ${esc(before)}` : "en tienda"}</small>
      ${entry ? `<button class="inv-btn inv-btn--ghost inv-btn--sm" data-undo="${entry.id}" type="button">Deshacer</button>` : ""}</div>
  </div>`;
}
// Línea de Mercado Libre en la tarjeta del producto escaneado (solo si la cuenta está conectada).
let lastCard = null;
function mlLine(v, push) {
  if (!v.ml) return "";
  if (!v.ml.length) return `<p class="inv-res__ml inv-muted">Mercado Libre: sin vincular <button class="inv-link" data-mlopen type="button">Vincular</button></p><div data-mlbox></div>`;
  const ids = v.ml.map((l) => esc(l.item)).join(", ");
  if (push?.errors?.length) return `<p class="inv-res__ml is-bad">Mercado Libre no se actualizó: ${esc(push.errors[0])}</p>`;
  const msg = push?.ok ? `Mercado Libre actualizado a ${esc(Math.max(0, v.available ?? 0))}` : "Mercado Libre vinculado";
  return `<p class="inv-res__ml inv-muted">✓ ${msg} <small>(${ids})</small> <button class="inv-link" data-mlopen type="button">Cambiar</button></p><div data-mlbox></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mlopen]");
  if (!b || !lastCard) return;
  const box = b.closest(".inv-res__info").querySelector("[data-mlbox]");
  linkForm(box, lastCard, (ml) => { lastCard = { ...lastCard, ml }; result.innerHTML = variantCard(lastCard, { note: "Vinculado con Mercado Libre" }); });
});

// Formulario para vincular una variante de Shopify con una publicación: pegar enlace o número MLM…, elegir variación si tiene.
function linkForm(box, v, done) {
  box.innerHTML = `<form class="inv-mlform"><input placeholder="Enlace o número de la publicación (MLM…)" aria-label="Publicación de Mercado Libre">
    <button class="inv-btn inv-btn--sm inv-btn--primary" type="submit">Vincular</button>
    ${v.ml?.length ? `<button class="inv-btn inv-btn--sm inv-btn--ghost" type="button" data-unlink>Quitar vínculo</button>` : ""}</form><div data-vars></div>`;
  const f = $("form", box), input = $("input", f);
  input.focus();
  const send = async (variation) => {
    const btn = $("button[type=submit]", f); btn.disabled = true;
    try {
      const r = await api("ml-link", { method: "POST", body: { inventoryItemId: v.inventoryItemId, item: input.value, variation } });
      if (r.needVariation) {
        $("[data-vars]", box).innerHTML = `<p class="inv-muted">¿Qué variación de “${esc(r.info.title)}” es?</p><div class="inv-chips">${r.info.variations
          .map((x) => `<button type="button" class="inv-chip" data-var="${esc(x.v)}">${esc(x.label || x.v)} <small>(${esc(x.available)})</small></button>`).join("")}</div>`;
        $$("[data-var]", box).forEach((c) => c.addEventListener("click", () => send(c.dataset.var)));
        return;
      }
      toast(r.info?.full ? "Vinculado. Es de Full: ese stock lo maneja Mercado Libre." : r.push?.errors?.length ? `Vinculado, pero Mercado Libre no aceptó el stock: ${r.push.errors[0]}` : `Vinculado: Mercado Libre queda en ${Math.max(0, r.available)}`, r.push?.errors?.length ? "bad" : "ok");
      done(r.ml);
    } catch (e) { toast(errText(e), "bad"); }
    finally { btn.disabled = false; }
  };
  f.addEventListener("submit", (e) => { e.preventDefault(); send(); });
  $("[data-unlink]", f)?.addEventListener("click", async () => {
    try { await api("ml-link", { method: "POST", body: { inventoryItemId: v.inventoryItemId, clear: true } }); toast("Vínculo quitado", "ok"); done([]); }
    catch (e) { toast(errText(e), "bad"); }
  });
}

const errorCard = (msg) => `<div class="inv-card inv-res is-error"><p class="inv-error">${esc(msg)}</p></div>`;

function renderChoice(code, matches, delta) {
  result.innerHTML = `<div class="inv-card"><p><b>Ese código lo tienen ${matches.length} productos.</b> Elige cuál es:</p>
    <ul class="inv-list">${matches.map((m, i) => `<li><button class="inv-pick" data-i="${i}" type="button">
      ${m.image ? `<img src="${esc(m.image)}" alt="" width="48" height="48">` : ""}<span>${esc(m.product)} <small>${esc(m.variant)}</small></span><b>${esc(m.available ?? "—")}</b></button></li>`).join("")}</ul></div>`;
  $$(".inv-pick", result).forEach((b) => b.addEventListener("click", () => applyTo(matches[b.dataset.i], delta, code)));
}

// Código que no existe: crear producto nuevo o asignarlo a uno que ya está en Shopify.
function renderUnknown(code, delta) {
  result.innerHTML = `<div class="inv-card inv-unknown">
    <p class="inv-res__title">El código <b>${esc(code)}</b> no está en ningún producto.</p>
    <div class="inv-unknown__actions">
      <button class="inv-btn inv-btn--primary" id="uNew" type="button">Crear producto nuevo</button>
      <button class="inv-btn inv-btn--ghost" id="uAssign" type="button">Es un producto que ya está en la tienda</button>
    </div>
    <div id="assignBox" hidden>
      <input class="inv-search" id="assignQ" placeholder="Busca por nombre (ej. creatina gat)" aria-label="Buscar producto">
      <ul class="inv-list" id="assignList"></ul>
    </div>
  </div>`;
  $("#uNew").addEventListener("click", () => { resetNew(); $("#newForm").barcode.value = code; showTab("new"); $("#newForm").title.focus(); });
  $("#uAssign").addEventListener("click", () => { $("#assignBox").hidden = false; $("#assignQ").focus(); });
  let t;
  $("#assignQ").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => searchAssign(e.target.value, code, delta), 300); });
}

async function searchAssign(text, code, delta) {
  const list = $("#assignList");
  if (text.trim().length < 2) { list.innerHTML = ""; return; }
  list.innerHTML = `<li class="inv-muted">Buscando…</li>`;
  try {
    const { matches } = await api("search", { params: { q: text } });
    if (!matches.length) { list.innerHTML = `<li class="inv-muted">Sin resultados.</li>`; return; }
    const label = saleActive() ? "Asignar y agregar al pedido" : delta > 0 ? `Asignar y sumar ${delta}` : delta < 0 ? `Asignar y restar ${-delta}` : "Asignar";
    list.innerHTML = matches.map((m, i) => `<li class="inv-assign">
      ${m.image ? `<img src="${esc(m.image)}" alt="" width="48" height="48">` : `<span class="inv-assign__noimg"></span>`}
      <span class="inv-assign__txt">${esc(m.product)}${m.variant ? ` <small>${esc(m.variant)}</small>` : ""}
        <small class="inv-muted">${m.barcode ? `Ya tiene código ${esc(m.barcode)}` : "Sin código"} · ${esc(m.available ?? "—")} en tienda</small></span>
      <button class="inv-btn inv-btn--sm inv-btn--primary" data-i="${i}" type="button">${label}</button></li>`).join("");
    $$("button[data-i]", list).forEach((b) => b.addEventListener("click", async () => {
      const m = matches[b.dataset.i];
      if (m.barcode && !confirm(`Esta variante ya tiene el código ${m.barcode}. ¿Cambiarlo por ${code}?`)) return;
      b.disabled = true;
      try {
        const r = await api("barcode", { method: "POST", body: { productId: m.productId, variantId: m.id, barcode: code } });
        toast("Código guardado en Shopify", "ok");
        const v = r.matches.find((x) => x.id === m.id) || { ...m, barcode: code };
        await applyTo(v, delta, code);
        focusScan();
      } catch (e) { b.disabled = false; toast(errText(e), "bad"); }
    }));
  } catch (e) { list.innerHTML = `<li class="inv-error">${esc(errText(e))}</li>`; }
}

// ---------------- Historial (en este dispositivo, solo del día) ----------------
let history = [];
try { history = JSON.parse(localStorage.getItem(HIST_KEY) || "[]"); } catch {}
const today = new Date().toDateString();
history = history.filter((h) => new Date(h.at).toDateString() === today);

function addHistory(e) { history.unshift(e); history = history.slice(0, 200); saveHistory(); }
function saveHistory() { localStorage.setItem(HIST_KEY, JSON.stringify(history)); renderHistory(); }
function renderHistory() {
  const ul = $("#history");
  if (!history.length) { ul.innerHTML = `<li class="inv-muted inv-history__empty">Aún no hay movimientos.</li>`; return; }
  ul.innerHTML = history.map((h) => `<li class="inv-hist ${h.undone ? "is-undone" : ""}">
    <span class="inv-hist__delta ${h.delta > 0 ? "is-in" : "is-out"}">${h.delta > 0 ? "+" : "−"}${Math.abs(h.delta)}</span>
    <span class="inv-hist__txt">${esc(h.product)}${h.variant ? ` <small>${esc(h.variant)}</small>` : ""}
      <small class="inv-muted">${new Date(h.at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })} · quedan ${esc(h.after)}${h.undone ? " · deshecho" : ""}</small></span>
    ${h.undone ? "" : `<button class="inv-link" data-undo="${h.id}" type="button">Deshacer</button>`}</li>`).join("");
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-undo]");
  if (!b) return;
  const h = history.find((x) => String(x.id) === b.dataset.undo);
  if (!h || h.undone) return;
  b.disabled = true;
  try {
    const r = await api("adjust", { method: "POST", body: { inventoryItemId: h.inventoryItemId, delta: -h.delta } });
    h.undone = true; saveHistory();
    toast(`Deshecho: ${h.product} queda en ${r.available}`, "ok");
    if (b.closest("#scanResult")) result.innerHTML = "";
  } catch (err) { b.disabled = false; toast(errText(err), "bad"); }
  focusScan();
});
$("#clearHistory").addEventListener("click", () => { history = []; saveHistory(); focusScan(); });

// ======================================================================
//  PRODUCTO NUEVO
// ======================================================================
const form = $("#newForm");
let collections = [];
const picked = { tags: new Set(), cols: new Set() };
const opts = [{ values: [] }, { values: [] }];
let photos = []; // { file, url }
const variantData = new Map(); // clave "S|Negro" → { price, barcode, quantity }

// Enter dentro del formulario = pasar al siguiente campo (el lector manda Enter al terminar de escanear).
form.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.target.tagName === "TEXTAREA" || e.target.type === "submit") return;
  if (e.target.closest(".inv-opt__add")) return; // ahí Enter agrega el valor
  e.preventDefault();
  const fields = $$("input:not([type=checkbox]):not([type=file]):not([hidden]), textarea, select", form).filter((x) => x.offsetParent);
  fields[fields.indexOf(e.target) + 1]?.focus();
});

// Categorías (etiquetas que usa el menú de la tienda)
$("#tagChips").innerHTML = CATEGORIES.map((c) => `<button type="button" class="inv-chip" data-tag="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join("");
$("#tagChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tag]"); if (!b) return;
  const on = !picked.tags.has(b.dataset.tag);
  on ? picked.tags.add(b.dataset.tag) : picked.tags.delete(b.dataset.tag);
  b.setAttribute("aria-pressed", String(on));
});
$("#brandList").innerHTML = BRANDS.map((b) => `<option value="${esc(b)}">`).join("");

// Colecciones (solo las manuales: las automáticas se llenan solas por sus reglas)
function renderCollections() {
  const f = $("#colSearch").value.trim().toLowerCase();
  const list = collections.filter((c) => c.manual && (!f || c.title.toLowerCase().includes(f)));
  $("#collections").innerHTML = list.length ? list.map((c) => `<label class="inv-col"><input type="checkbox" value="${esc(c.id)}" ${picked.cols.has(c.id) ? "checked" : ""}><span>${esc(c.title)}</span></label>`).join("")
    : `<p class="inv-muted">${collections.length ? "Ninguna coincide." : "No hay colecciones manuales."}</p>`;
  const auto = collections.filter((c) => !c.manual).length;
  if (auto && !f) $("#collections").insertAdjacentHTML("beforeend", `<p class="inv-muted inv-cols__note">${auto} colecciones automáticas no salen aquí: el producto entra solo si cumple sus reglas (por ejemplo, por etiqueta).</p>`);
}
$("#colSearch").addEventListener("input", renderCollections);
$("#collections").addEventListener("change", (e) => { if (e.target.checked) picked.cols.add(e.target.value); else picked.cols.delete(e.target.value); });

// Opciones y variantes
function renderOpt(k) {
  const box = $(`.inv-opt[data-opt="${k}"]`);
  const name = $(".inv-opt__name", box).value;
  const quick = [...new Set([...(QUICK[name] || []), ...opts[k].values])];
  $(".inv-opt__quick", box).innerHTML = quick.map((v) => `<button type="button" class="inv-chip" data-v="${esc(v)}" aria-pressed="${opts[k].values.includes(v)}">${esc(v)}</button>`).join("")
    || `<span class="inv-muted">Escribe abajo cada ${name.toLowerCase()} y da Enter.</span>`;
  renderVariants();
}
$$(".inv-opt").forEach((box) => {
  const k = Number(box.dataset.opt);
  $(".inv-opt__name", box).addEventListener("change", () => { opts[k].values = []; renderOpt(k); });
  $(".inv-opt__quick", box).addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    const v = b.dataset.v, i = opts[k].values.indexOf(v);
    i >= 0 ? opts[k].values.splice(i, 1) : opts[k].values.push(v);
    renderOpt(k);
  });
  $(".inv-opt__add input", box).addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    const v = e.target.value.trim();
    if (v && !opts[k].values.includes(v)) opts[k].values.push(v);
    e.target.value = ""; renderOpt(k);
  });
});
$("#hasOptions").addEventListener("change", (e) => {
  $("#optionsBox").hidden = !e.target.checked;
  $("#singleBarcode").hidden = e.target.checked;
  $("#singleQty").hidden = e.target.checked;
  renderOpt(0);
});
$("#addOpt2").addEventListener("click", () => { $('.inv-opt[data-opt="1"]').hidden = false; $("#addOpt2").hidden = true; renderOpt(1); });

function activeOptions() {
  if (!$("#hasOptions").checked) return [];
  return [0, 1].filter((k) => !$(`.inv-opt[data-opt="${k}"]`).hidden && opts[k].values.length)
    .map((k) => ({ name: $(`.inv-opt[data-opt="${k}"] .inv-opt__name`).value, values: [...opts[k].values] }));
}
function combos(options) {
  return options.reduce((acc, o) => acc.flatMap((a) => o.values.map((v) => [...a, v])), [[]]);
}
function renderVariants() {
  const options = activeOptions();
  const box = $("#variants");
  if (!options.length) { box.innerHTML = `<p class="inv-muted">Elige al menos una ${$(".inv-opt__name").value.toLowerCase()}.</p>`; return; }
  const rows = combos(options);
  box.innerHTML = `<div class="inv-vhead"><span>Variante</span><span>Precio</span><span>Código de barras</span><span>Piezas</span></div>` +
    rows.map((r) => {
      const key = r.join(" / "), d = variantData.get(key) || {};
      return `<div class="inv-vrow" data-key="${esc(key)}">
        <b class="inv-vrow__name">${esc(key)}</b>
        <input data-f="price" inputmode="decimal" placeholder="${esc(form.price.value || "Igual")}" value="${esc(d.price || "")}" aria-label="Precio de ${esc(key)}">
        <input data-f="barcode" inputmode="none" placeholder="Escanear" value="${esc(d.barcode || "")}" data-scan aria-label="Código de ${esc(key)}">
        <input data-f="quantity" type="number" min="0" inputmode="numeric" value="${esc(d.quantity ?? 1)}" aria-label="Piezas de ${esc(key)}">
      </div>`;
    }).join("") + `<p class="inv-muted">Precio vacío = el precio general. Toca "Escanear" y pasa el código de cada talla.</p>`;
}
$("#variants").addEventListener("input", (e) => {
  const row = e.target.closest(".inv-vrow"); if (!row) return;
  const d = variantData.get(row.dataset.key) || {};
  d[e.target.dataset.f] = e.target.value;
  variantData.set(row.dataset.key, d);
});
form.price.addEventListener("input", () => $$('#variants [data-f="price"]').forEach((i) => { i.placeholder = form.price.value || "Igual"; }));
// Campos de código: teclado oculto en celular hasta que tocas dos veces (el lector no lo necesita).
form.addEventListener("dblclick", (e) => { if (e.target.matches("[data-scan]")) { e.target.setAttribute("inputmode", "text"); e.target.blur(); e.target.focus(); } });

// Fotos
$("#photoInput").addEventListener("change", (e) => {
  for (const file of e.target.files) if (file.type.startsWith("image/")) photos.push({ file, url: URL.createObjectURL(file) });
  e.target.value = ""; renderPhotos();
});
function renderPhotos() {
  $$(".inv-photo", $("#photos")).forEach((x) => x.remove());
  $("#photos").insertAdjacentHTML("afterbegin", photos.map((p, i) => `<figure class="inv-photo ${i === 0 ? "is-main" : ""}">
    <img src="${esc(p.url)}" alt="Foto ${i + 1}">
    ${i === 0 ? `<figcaption>Principal</figcaption>` : `<button type="button" class="inv-photo__btn" data-first="${i}" title="Hacer principal">★</button>`}
    <button type="button" class="inv-photo__btn inv-photo__del" data-del="${i}" title="Quitar">×</button></figure>`).join(""));
}
$("#photos").addEventListener("click", (e) => {
  const d = e.target.closest("[data-del]"), f = e.target.closest("[data-first]");
  if (d) { URL.revokeObjectURL(photos[d.dataset.del].url); photos.splice(d.dataset.del, 1); renderPhotos(); }
  if (f) { photos.unshift(...photos.splice(f.dataset.first, 1)); renderPhotos(); }
});

// Reduce la foto en el navegador (máx. 2048 px, JPEG) para que suba rápido aunque venga de la cámara.
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bmp) throw { error: "server", detail: `no se pudo leer ${file.name}` };
  const max = 2048, s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); // PNG transparente → fondo blanco como las demás fotos
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { data: btoa(bin), mimeType: "image/jpeg", filename: file.name };
}

// Enviar
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#newError"), prog = $("#newProgress"), btn = $("#createBtn");
  err.textContent = "";
  const title = form.title.value.trim();
  const price = form.price.value.trim();
  if (!title) { err.textContent = ERRORS.title; form.title.focus(); return; }
  if (!price || !(Number(price.replace(/[$,\s]/g, "")) >= 0)) { err.textContent = ERRORS.price; form.price.focus(); return; }
  const options = activeOptions();
  if ($("#hasOptions").checked && !options.length) { err.textContent = "Elige las tallas u opciones, o desactiva \"Tiene opciones\"."; return; }

  const variants = options.length
    ? combos(options).map((r) => { const d = variantData.get(r.join(" / ")) || {}; return { options: r, price: d.price || price, barcode: (d.barcode || "").trim(), quantity: d.quantity ?? 1, compareAtPrice: form.compareAtPrice.value }; })
    : [{ price, barcode: form.barcode.value.trim(), quantity: form.quantity.value, compareAtPrice: form.compareAtPrice.value }];
  const extraTags = form.tags.value.split(",").map((t) => t.trim()).filter(Boolean);

  btn.disabled = true;
  try {
    const media = [];
    for (let i = 0; i < photos.length; i++) {
      prog.textContent = `Subiendo foto ${i + 1} de ${photos.length}…`;
      media.push((await api("upload", { method: "POST", body: await shrink(photos[i].file) })).resourceUrl);
    }
    prog.textContent = "Creando el producto en Shopify…";
    const r = await api("product", { method: "POST", body: {
      title, description: form.description.value, vendor: form.vendor.value, price,
      tags: [...picked.tags, ...extraTags], status: $("#draft").checked ? "DRAFT" : "ACTIVE",
      options, variants, media, collectionIds: [...picked.cols],
    } });
    prog.textContent = "";
    showDone(r, $("#draft").checked);
  } catch (e2) {
    prog.textContent = "";
    err.textContent = errText(e2);
  } finally { btn.disabled = false; }
});

function showDone(r, draft) {
  form.hidden = true;
  const done = $("#newDone");
  done.hidden = false;
  done.innerHTML = `<div class="inv-card inv-done">
    <div class="inv-done__check" aria-hidden="true">✓</div>
    <h2>Producto creado</h2>
    <p><b>${esc(r.product.title)}</b> ya está en Shopify${draft ? " como borrador" : " y en la tienda"}.</p>
    ${r.warnings?.length ? `<p class="inv-error">Detalles: ${esc(r.warnings.join(" · "))}</p>` : ""}
    <div class="inv-unknown__actions">
      ${draft ? "" : `<a class="inv-btn inv-btn--ghost" href="/producto.html?handle=${encodeURIComponent(r.product.handle)}" target="_blank" rel="noopener">Ver en la tienda</a>`}
      <button class="inv-btn inv-btn--primary" type="button" id="another">Agregar otro</button>
      <button class="inv-btn inv-btn--ghost" type="button" id="backScan">Volver a escanear</button>
    </div></div>`;
  $("#another").addEventListener("click", () => { resetNew(); form.barcode.focus(); });
  $("#backScan").addEventListener("click", () => { resetNew(); showTab("scan"); });
}

function resetNew() {
  form.reset(); form.hidden = false; $("#newDone").hidden = true;
  photos.forEach((p) => URL.revokeObjectURL(p.url)); photos = []; renderPhotos();
  picked.tags.clear(); picked.cols.clear(); $$("#tagChips .inv-chip").forEach((b) => b.setAttribute("aria-pressed", "false"));
  opts[0].values = []; opts[1].values = []; variantData.clear();
  $('.inv-opt[data-opt="1"]').hidden = true; $("#addOpt2").hidden = false;
  $("#optionsBox").hidden = true; $("#singleBarcode").hidden = false; $("#singleQty").hidden = false;
  $("#colSearch").value = ""; renderCollections();
  $("#newError").textContent = "";
}

// ======================================================================
// ======================================================================
//  MERCADO LIBRE
// ======================================================================
const ML_BACK = { ok: "Cuenta de Mercado Libre conectada. Vinculando publicaciones…", denied: "Se canceló el permiso en Mercado Libre.",
  state: "El enlace de permiso venció. Vuelve a dar Conectar.", env: ERRORS["ml-env"], error: "Mercado Libre no entregó el permiso. Intenta otra vez." };
const when = (iso) => iso ? new Date(iso).toLocaleString("es-MX", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
let mlState = null, mlAutoSync = false;

async function loadMl() {
  const box = $("#mlAccount");
  try { mlState = await api("ml-status"); }
  catch (e) { box.innerHTML = `<h2>Mercado Libre</h2><p class="inv-error">${esc(errText(e))}</p>`; return; }
  renderMl();
  if (mlAutoSync && mlState.connected) { mlAutoSync = false; syncMl(); }
}

function renderMl(syncMsg = "") {
  const s = mlState, box = $("#mlAccount");
  const urls = s.redirectUri ? `<div class="inv-ml__urls"><span class="inv-muted">Datos de la app en developers.mercadolibre.com.mx:</span>
    <span>URI de redirect: <code>${esc(s.redirectUri)}</code></span><span>Notificaciones: <code>${esc(s.notifications)}</code></span></div>` : "";
  if (!s.ready) {
    box.innerHTML = `<h2>Mercado Libre</h2><p class="inv-ml__status"><span class="inv-ml__dot"></span>Aún no está configurado</p>
      <p class="inv-muted">Falta crear la app en Mercado Libre y poner <b>ML_CLIENT_ID</b> y <b>ML_CLIENT_SECRET</b> en Netlify.</p>`;
    $("#mlListings").hidden = $("#mlLog").hidden = true; return;
  }
  if (!s.connected) {
    box.innerHTML = `<h2>Mercado Libre</h2><p class="inv-ml__status"><span class="inv-ml__dot"></span>Sin cuenta conectada</p>
      <p class="inv-muted">Entra con la cuenta de Mercado Libre de la tienda y acepta el permiso. Desde ese momento, lo que escanees aquí también cambia el stock en Mercado Libre, y cada venta allá se resta en Shopify.</p>
      <div class="inv-ml__actions"><button class="inv-btn inv-btn--primary" id="mlConnect" type="button">Conectar cuenta de Mercado Libre</button></div>${urls}`;
    $("#mlConnect").addEventListener("click", async (e) => {
      e.target.disabled = true;
      try { location.href = (await api("ml-connect", { method: "POST" })).url; } catch (err) { e.target.disabled = false; toast(errText(err), "bad"); }
    });
    $("#mlListings").hidden = $("#mlLog").hidden = true; return;
  }
  box.innerHTML = `<h2>Mercado Libre</h2><p class="inv-ml__status"><span class="inv-ml__dot is-on"></span>Conectada como <b>${esc(s.nick || "cuenta")}</b></p>
    <div class="inv-ml__stats"><span><b>${esc(s.linked)}</b> vinculadas</span>${s.total !== null ? `<span><b>${esc(s.unmatched.length)}</b> sin vincular de ${esc(s.total)}</span>` : ""}<span class="inv-muted">Última revisión: ${esc(when(s.syncedAt))}</span></div>
    ${syncMsg ? `<p class="inv-res__note">${esc(syncMsg)}</p>` : ""}
    <div class="inv-ml__actions"><button class="inv-btn inv-btn--primary" id="mlSync" type="button">Vincular y emparejar stock</button>
      <button class="inv-link" id="mlOff" type="button">Desconectar</button></div>
    <p class="inv-muted inv-ml__help">Se vinculan solas las publicaciones cuyo SKU o código universal (GTIN) es igual al SKU o código de barras en Shopify. El stock de Shopify manda: Mercado Libre queda con la misma cantidad. Se revisa sola cada 6 horas.</p>${urls}`;
  $("#mlSync").addEventListener("click", syncMl);
  $("#mlOff").addEventListener("click", async () => {
    if (!confirm("¿Desconectar Mercado Libre? Las ventas de allá ya no se restarán en Shopify.")) return;
    try { await api("ml-disconnect", { method: "POST" }); toast("Mercado Libre desconectado", "ok"); loadMl(); } catch (e) { toast(errText(e), "bad"); }
  });

  // Publicaciones sin vincular
  const L = $("#mlListings");
  L.hidden = !s.unmatched.length;
  L.innerHTML = `<h2>Publicaciones sin vincular</h2><p class="inv-muted">Su SKU o código no coincide con ningún producto de Shopify. Vincúlalas a mano (solo una vez).</p>
    <ul class="inv-list">${s.unmatched.map((u, k) => `<li class="inv-ml__row">
      ${u.image ? `<img src="${esc(u.image.replace(/^http:/, "https:"))}" alt="" width="48" height="48">` : `<span></span>`}
      <span>${esc(u.title)}${u.label ? ` <small>${esc(u.label)}</small>` : ""}<small class="inv-muted">${esc(u.i)} · ${esc(u.available)} en ML${u.codes?.length ? ` · ${esc(u.codes.join(", "))}` : ""}</small></span>
      <button class="inv-btn inv-btn--sm inv-btn--ghost" data-u="${k}" type="button">Vincular</button>
      <div class="inv-ml__pick" data-pick="${k}" hidden></div></li>`).join("")}</ul>`;
  $$("[data-u]", L).forEach((b) => b.addEventListener("click", () => pickShopify(s.unmatched[b.dataset.u], $(`[data-pick="${b.dataset.u}"]`, L))));

  // Movimientos
  const G = $("#mlLog");
  G.hidden = !s.log.length;
  G.innerHTML = `<h2>Últimos movimientos de Mercado Libre</h2><ul class="inv-list inv-ml__log">${s.log.map((x) => `<li>
    <span><span class="inv-ml__tag ${x.error ? "is-bad" : ""}">${esc(x.kind || "")}</span> ${x.order ? `Pedido ${esc(x.order)} · ` : ""}<span class="inv-muted">${esc(when(x.at))}</span></span>
    ${x.error ? `<span class="inv-error">${esc(x.error)}</span>` : ""}
    ${(x.lines || []).map((l) => `<span>${l.status === "ok" ? (x.kind === "venta" ? "−" : "+") + esc(l.qty) : "⚠"} ${esc(l.title)}${l.status === "ok" ? ` <small class="inv-muted">quedan ${esc(l.after ?? "—")}</small>` : ` <small class="inv-error">no está vinculado: réstalo a mano</small>`}</span>`).join("")}</li>`).join("")}</ul>`;
}

// Elegir el producto de Shopify para una publicación sin vincular.
function pickShopify(u, box) {
  box.hidden = false;
  box.innerHTML = `<input class="inv-search" placeholder="Busca el producto de la tienda por nombre" aria-label="Buscar producto"><ul class="inv-list"></ul>`;
  const input = $("input", box), list = $("ul", box);
  input.focus();
  let t;
  input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => {
    if (input.value.trim().length < 2) { list.innerHTML = ""; return; }
    list.innerHTML = `<li class="inv-muted">Buscando…</li>`;
    try {
      const { matches } = await api("search", { params: { q: input.value } });
      list.innerHTML = matches.length ? matches.map((m, i) => `<li class="inv-assign">
        ${m.image ? `<img src="${esc(m.image)}" alt="" width="48" height="48">` : `<span class="inv-assign__noimg"></span>`}
        <span class="inv-assign__txt">${esc(m.product)}${m.variant ? ` <small>${esc(m.variant)}</small>` : ""}<small class="inv-muted">${esc(m.available ?? "—")} en tienda</small></span>
        <button class="inv-btn inv-btn--sm inv-btn--primary" data-i="${i}" type="button">Es este</button></li>`).join("") : `<li class="inv-muted">Sin resultados.</li>`;
      $$("button[data-i]", list).forEach((b) => b.addEventListener("click", async () => {
        b.disabled = true;
        const m = matches[b.dataset.i];
        try {
          const r = await api("ml-link", { method: "POST", body: { inventoryItemId: m.inventoryItemId, item: u.i, variation: u.v, add: true } });
          toast(r.push?.errors?.length ? `Vinculado, pero Mercado Libre no aceptó el stock: ${r.push.errors[0]}` : `Vinculado: Mercado Libre queda en ${Math.max(0, r.available)}`, r.push?.errors?.length ? "bad" : "ok");
          mlState.unmatched = mlState.unmatched.filter((x) => x !== u); mlState.linked++;
          renderMl();
        } catch (e) { b.disabled = false; toast(errText(e), "bad"); }
      }));
    } catch (e) { list.innerHTML = `<li class="inv-error">${esc(errText(e))}</li>`; }
  }, 300); });
}

async function syncMl() {
  const b = $("#mlSync");
  if (b) { b.disabled = true; b.textContent = "Revisando publicaciones…"; }
  try {
    const r = await api("ml-sync", { method: "POST" });
    const parts = [`${r.linked} vinculadas`, `${r.pushed} actualizadas en Mercado Libre`];
    if (r.full) parts.push(`${r.full} en Full (las maneja Mercado Libre)`);
    if (r.errors?.length) parts.push(`${r.errors.length} con error: ${r.errors[0]}`);
    mlState = await api("ml-status");
    renderMl(parts.join(" · "));
  } catch (e) { toast(errText(e), "bad"); if (b) { b.disabled = false; b.textContent = "Vincular y emparejar stock"; } }
}

// ======================================================================
//  VENTAS (Salida + "Es venta") Y PEDIDOS
// ======================================================================
const CART_KEY = "crInvCart";
const KIND = { local: "Fuera de la página", web: "Pedido web" };
const PAY = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia", mixto: "Mixto", otro: "Otro", "": "—" };
const STOCK = { applied: "Inventario descontado", none: "No baja inventario (ya lo bajó Shopify)", pending: "Inventario pendiente de descontar",
  partial: "Inventario descontado en parte", failed: "No se pudo descontar el inventario", returning: "Regresando piezas…",
  returned: "Piezas regresadas al inventario", "return-failed": "No se pudieron regresar las piezas" };
const num = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n >= 0 ? n : 0; };
const newKey = () => (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^\w-]/g, "");
const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const monthOf = (d) => `m${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

let saleOn = localStorage.getItem("crInvSale") === "1";
const saleActive = () => mode === "out" && saleOn;
let cart = null;
try { cart = JSON.parse(localStorage.getItem(CART_KEY) || "null"); } catch {}
if (!cart?.key) cart = { key: newKey(), kind: "local", lines: [] };

$("#isSale").checked = saleOn;
$("#isSale").addEventListener("change", (e) => { saleOn = e.target.checked; localStorage.setItem("crInvSale", saleOn ? "1" : "0"); renderSaleMode(); focusScan(); });

function renderSaleMode() {
  $("#saleToggle").hidden = mode !== "out";
  const on = saleActive();
  document.body.classList.toggle("is-sale", on);
  $("#cart").hidden = !on;
  if (on) $("#scanForm button[type=submit]").textContent = "Agregar";
  renderCart();
}

function saveCart() {
  cart.kind = $("input[name=kind]:checked").value;
  cart.shopifyOrder = $("#cShopify").value; cart.customer = $("#cCustomer").value; cart.phone = $("#cPhone").value;
  cart.payment = $("#cPayment").value; cart.discount = $("#cDiscount").value; cart.note = $("#cNote").value;
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}
function fillCartFields() {
  $(`input[name=kind][value="${cart.kind === "web" ? "web" : "local"}"]`).checked = true;
  $("#cShopify").value = cart.shopifyOrder || ""; $("#cCustomer").value = cart.customer || ""; $("#cPhone").value = cart.phone || "";
  $("#cPayment").value = cart.payment ?? "efectivo"; $("#cDiscount").value = cart.discount || ""; $("#cNote").value = cart.note || "";
}
const cartTotals = () => {
  const sub = cart.lines.reduce((s, l) => s + num(l.price) * l.qty, 0);
  const disc = Math.min(sub, num($("#cDiscount").value));
  return { sub, disc, total: sub - disc, pieces: cart.lines.reduce((s, l) => s + l.qty, 0) };
};

function addLine(v, n) {
  let l = cart.lines.find((x) => x.variantId === v.id);
  if (l) { l.qty = Math.min(999, l.qty + n); cart.lines.splice(cart.lines.indexOf(l), 1); cart.lines.unshift(l); }
  else cart.lines.unshift(l = { variantId: v.id, inventoryItemId: v.inventoryItemId, product: v.product, variant: v.variant, barcode: v.barcode,
    image: v.image, price: Number(v.price), qty: n, available: v.available });
  l.available = v.available;
  beep(true);
  saveCart(); renderCart();
  result.innerHTML = variantCard(v, { note: `Agregado al pedido · ${l.qty} en total` });
  const row = $(`#cartLines [data-id="${CSS.escape(v.id)}"]`);
  row?.classList.add("is-new");
}

function renderCart() {
  if ($("#cart").hidden) return;
  const web = $("input[name=kind]:checked").value === "web";
  $("#shopifyOrderField").hidden = !web;
  $("#cart").classList.toggle("is-web", web);
  const ul = $("#cartLines");
  ul.innerHTML = cart.lines.length ? cart.lines.map((l) => {
    const short = !web && l.available !== null && l.available !== undefined && l.qty > l.available;
    return `<li class="inv-cline" data-id="${esc(l.variantId)}">
      ${l.image ? `<img src="${esc(l.image)}" alt="" width="52" height="52">` : `<span class="inv-cline__noimg"></span>`}
      <span class="inv-cline__txt">${esc(l.product)}${l.variant ? ` <small>${esc(l.variant)}</small>` : ""}
        ${short ? `<small class="inv-error">En Shopify solo hay ${esc(l.available)}</small>` : ""}</span>
      <label class="inv-cline__price"><span class="sr-only">Precio</span><input data-f="price" inputmode="decimal" value="${esc(l.price)}"></label>
      <span class="inv-cline__qty"><button type="button" data-q="-1" aria-label="Menos">−</button><b>${l.qty}</b><button type="button" data-q="1" aria-label="Más">+</button></span>
      <b class="inv-cline__total">${mxn(num(l.price) * l.qty)}</b>
      <button type="button" class="inv-cline__del" data-del aria-label="Quitar">×</button>
    </li>`;
  }).join("") : `<li class="inv-muted inv-cart__empty">Escanea los productos de la venta. Cada código se agrega aquí.</li>`;
  const t = cartTotals();
  $("#cartCount").textContent = t.pieces ? `· ${t.pieces} pieza${t.pieces === 1 ? "" : "s"}` : "";
  $("#tSub").textContent = mxn(t.sub); $("#tDisc").textContent = `−${mxn(t.disc)}`; $("#tDiscRow").hidden = !t.disc; $("#tTotal").textContent = mxn(t.total);
  $("#cartClose").textContent = web ? "Guardar comprobante" : "Cerrar venta y bajar inventario";
  $("#cartClose").disabled = !cart.lines.length;
}
$("#cartLines").addEventListener("click", (e) => {
  const li = e.target.closest(".inv-cline"); if (!li) return;
  const l = cart.lines.find((x) => x.variantId === li.dataset.id); if (!l) return;
  const q = e.target.closest("[data-q]");
  if (q) l.qty = Math.max(1, Math.min(999, l.qty + Number(q.dataset.q)));
  else if (e.target.closest("[data-del]")) cart.lines.splice(cart.lines.indexOf(l), 1);
  else return;
  saveCart(); renderCart();
});
$("#cartLines").addEventListener("change", (e) => {
  if (e.target.dataset.f !== "price") return;
  const l = cart.lines.find((x) => x.variantId === e.target.closest(".inv-cline").dataset.id);
  if (l) { l.price = Math.round(num(e.target.value) * 100) / 100; saveCart(); renderCart(); }
});
$("#cart").addEventListener("input", (e) => { if (!e.target.closest("#cartLines")) { saveCart(); if (e.target.matches("#cDiscount, input[name=kind]")) renderCart(); } });
$("#cart").addEventListener("change", (e) => { if (e.target.name === "kind") { saveCart(); renderCart(); if (e.target.value === "web") $("#cShopify").focus(); } });
// Enter en los campos del pedido no debe mandar nada; el lector puede seguir escaneando al campo principal.
$("#cart").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); e.target.blur(); focusScan(); } });
$("#cartClear").addEventListener("click", () => {
  if (cart.lines.length && !confirm("¿Vaciar el pedido en curso?")) return;
  cart = { key: newKey(), kind: cart.kind, lines: [] }; fillCartFields(); saveCart(); renderCart(); result.innerHTML = ""; focusScan();
});

$("#cartClose").addEventListener("click", async () => {
  const err = $("#cartError"), btn = $("#cartClose");
  err.textContent = ""; saveCart();
  const web = cart.kind === "web";
  if (web && !cart.shopifyOrder.trim()) { err.textContent = ERRORS["shopify-order"]; $("#cShopify").focus(); return; }
  const short = !web && cart.lines.filter((l) => l.available !== null && l.available !== undefined && l.qty > l.available);
  if (short?.length && !confirm(`Shopify tiene menos piezas de:\n${short.map((l) => `· ${l.product} ${l.variant} (hay ${l.available})`).join("\n")}\n¿Cerrar la venta de todas formas?`)) return;
  btn.disabled = true; btn.textContent = "Guardando…";
  try {
    const { order } = await api("orders-create", { method: "POST", body: {
      key: cart.key, kind: cart.kind, shopifyOrder: cart.shopifyOrder, customer: cart.customer, phone: cart.phone,
      payment: cart.payment, discount: cart.discount, note: cart.note,
      lines: cart.lines.map(({ variantId, inventoryItemId, product, variant, barcode, price, qty }) => ({ variantId, inventoryItemId, product, variant, barcode, price, qty })),
    } });
    beep(true);
    cart = { key: newKey(), kind: cart.kind, lines: [] }; fillCartFields(); saveCart(); renderCart();
    ordersCache = null;
    result.innerHTML = `<div class="inv-card inv-odone">
      <div class="inv-done__check" aria-hidden="true">✓</div>
      <div><p class="inv-res__title">Pedido ${esc(order.id)} guardado · ${mxn(order.total)}</p>
      <p class="inv-muted">${esc(STOCK[order.stock] || "")}${order.stockErrors?.length ? ` · ${esc(order.stockErrors[0])}` : ""}</p></div>
      <div class="inv-unknown__actions"><button class="inv-btn inv-btn--primary" type="button" id="printLast">Imprimir comprobante</button>
      <button class="inv-btn inv-btn--ghost" type="button" id="seeLast">Ver en Pedidos</button></div></div>`;
    $("#printLast").addEventListener("click", () => printOrder(order));
    $("#seeLast").addEventListener("click", () => { showTab("orders"); openOrder(order); });
    toast(`Pedido ${order.id} guardado`, "ok");
  } catch (e) { beep(false); err.textContent = errText(e); }
  finally { btn.disabled = false; renderCart(); focusScan(); }
});

// ---------------- Comprobante (pantalla e impresión) ----------------
const fullDate = (iso) => new Date(iso).toLocaleString("es-MX", { dateStyle: "long", timeStyle: "short" });
function receiptHtml(o) {
  const pieces = o.lines.reduce((s, l) => s + l.qty, 0);
  return `<div class="inv-receipt">
    <div class="inv-receipt__head"><img src="img/logo.png" alt="" width="120" height="48"><div>
      <b>CR Supplements</b><small>Av. Simón Bolívar 1985, Mitras Centro, Monterrey, N.L.</small></div></div>
    <div class="inv-receipt__meta">
      <p><b>Pedido ${esc(o.id)}</b>${o.status === "cancelled" ? ` <span class="inv-badge inv-badge--bad">Cancelado</span>` : ""}</p>
      <p>${esc(fullDate(o.at))}</p>
      <p>${o.kind === "web" ? `Comprobante de pedido web <b>${esc(o.shopifyOrder)}</b>` : "Venta en tienda"}</p>
      ${o.customer ? `<p>Cliente: ${esc(o.customer)}${o.phone ? ` · ${esc(o.phone)}` : ""}</p>` : o.phone ? `<p>Tel: ${esc(o.phone)}</p>` : ""}
    </div>
    <table class="inv-receipt__lines"><thead><tr><th>Cant.</th><th>Producto</th><th>P. unit.</th><th>Importe</th></tr></thead><tbody>
      ${o.lines.map((l) => `<tr><td>${l.qty}</td><td>${esc(l.product)}${l.variant ? `<br><small>${esc(l.variant)}</small>` : ""}${l.barcode ? `<br><small>${esc(l.barcode)}</small>` : ""}</td>
        <td>${mxn(l.price)}</td><td>${mxn(l.price * l.qty)}</td></tr>`).join("")}
    </tbody></table>
    <dl class="inv-totals inv-receipt__totals">
      <div><dt>${pieces} pieza${pieces === 1 ? "" : "s"} · Subtotal</dt><dd>${mxn(o.subtotal)}</dd></div>
      ${o.discount ? `<div><dt>Descuento</dt><dd>−${mxn(o.discount)}</dd></div>` : ""}
      <div class="inv-totals__grand"><dt>Total</dt><dd>${mxn(o.total)}</dd></div>
      ${o.payment ? `<div><dt>Forma de pago</dt><dd>${esc(PAY[o.payment] || o.payment)}</dd></div>` : ""}
    </dl>
    ${o.note ? `<p class="inv-receipt__note">${esc(o.note)}</p>` : ""}
    <p class="inv-receipt__foot">Comprobante interno, no es factura. ¡Gracias por tu compra!</p>
  </div>`;
}
function printOrder(o) {
  $("#printArea").innerHTML = receiptHtml(o);
  const img = $("#printArea img");
  const go = () => { document.body.classList.add("is-printing"); window.print(); };
  if (img && !img.complete) { img.addEventListener("load", go, { once: true }); img.addEventListener("error", go, { once: true }); } else go();
}
window.addEventListener("afterprint", () => { document.body.classList.remove("is-printing"); $("#printArea").innerHTML = ""; });

// ---------------- Pestaña Pedidos ----------------
let ordersCache = null; // { from, to, orders }
let period = "month";

function periodRange() {
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  switch (period) {
    case "today": return [start, endOfDay(now)];
    case "7d": return [new Date(start.getTime() - 6 * 864e5), endOfDay(now)];
    case "last": return [new Date(now.getFullYear(), now.getMonth() - 1, 1), endOfDay(new Date(now.getFullYear(), now.getMonth(), 0))];
    case "custom": {
      const f = $("#oFrom").value, t = $("#oTo").value;
      const a = f ? new Date(`${f}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
      const b = t ? endOfDay(new Date(`${t}T00:00:00`)) : endOfDay(now);
      return a <= b ? [a, b] : [new Date(b.getFullYear(), b.getMonth(), b.getDate()), endOfDay(a)];
    }
    default: return [new Date(now.getFullYear(), now.getMonth(), 1), endOfDay(now)];
  }
}

async function loadOrders(force = false) {
  const [a, b] = periodRange();
  const from = monthOf(a), to = monthOf(b);
  if (force || !ordersCache || ordersCache.from !== from || ordersCache.to !== to) {
    $("#oList").innerHTML = `<p class="inv-muted"><span class="inv-spin"></span> Cargando pedidos…</p>`;
    try {
      const r = await api("orders-list", { params: { from, to } });
      ordersCache = { from, to, orders: r.orders };
    } catch (e) { $("#oList").innerHTML = errorCard(errText(e)); $("#oSummary").innerHTML = ""; return; }
  }
  renderOrders();
}

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function filteredOrders() {
  const [a, b] = periodRange();
  const q = norm($("#oSearch").value.trim()).replace(/^#/, "");
  const kind = $("#oKind").value, status = $("#oStatus").value;
  const min = $("#oMin").value.trim() ? num($("#oMin").value) : null, max = $("#oMax").value.trim() ? num($("#oMax").value) : null;
  let list = (ordersCache?.orders || []).filter((o) => {
    const t = new Date(o.at);
    if (t < a || t > b) return false;
    if (kind && o.kind !== kind) return false;
    if (status && o.status !== status) return false;
    if (min !== null && o.total < min) return false;
    if (max !== null && o.total > max) return false;
    if (q) {
      const hay = norm([o.id, o.shopifyOrder, o.customer, o.phone, o.note, ...o.lines.flatMap((l) => [l.product, l.variant, l.barcode])].join(" ")).replace(/#/g, "");
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const sort = $("#oSort").value;
  list.sort((x, y) => sort === "old" ? x.at.localeCompare(y.at) : sort === "high" ? y.total - x.total : sort === "low" ? x.total - y.total : y.at.localeCompare(x.at));
  return list;
}

function renderOrders() {
  const list = filteredOrders();
  const active = list.filter((o) => o.status !== "cancelled");
  const sum = (arr) => arr.reduce((s, o) => s + o.total, 0);
  const local = active.filter((o) => o.kind === "local"), web = active.filter((o) => o.kind === "web");
  $("#oSummary").innerHTML = `
    <div class="inv-stat"><small>Pedidos</small><b>${active.length}</b></div>
    <div class="inv-stat"><small>Total</small><b>${mxn(sum(active))}</b></div>
    <div class="inv-stat"><small>Fuera de la página</small><b>${mxn(sum(local))}</b><small>${local.length} pedido${local.length === 1 ? "" : "s"}</small></div>
    <div class="inv-stat"><small>Comprobantes web</small><b>${mxn(sum(web))}</b><small>${web.length} pedido${web.length === 1 ? "" : "s"}</small></div>`;
  if (!list.length) { $("#oList").innerHTML = `<p class="empty">No hay pedidos con estos filtros.</p>`; return; }
  // Agrupados por día (si se ordena por total, se agrupa igual y cada día conserva ese orden).
  const groups = new Map();
  for (const o of list) { const k = dayKey(o.at); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
  $("#oList").innerHTML = [...groups].map(([k, arr]) => {
    const d = new Date(`${k}T12:00:00`);
    const act = arr.filter((o) => o.status !== "cancelled");
    return `<section class="inv-oday"><header class="inv-oday__head"><h3>${esc(d.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</h3>
      <span>${act.length} pedido${act.length === 1 ? "" : "s"} · <b>${mxn(sum(act))}</b></span></header>
      <ul class="inv-list">${arr.map((o) => {
        const pieces = o.lines.reduce((s, l) => s + l.qty, 0);
        const warn = ["pending", "partial", "failed", "return-failed"].includes(o.stock);
        return `<li><button type="button" class="inv-orow ${o.status === "cancelled" ? "is-cancelled" : ""}" data-oid="${esc(o.id)}" data-m="${esc(o.month)}">
          <span class="inv-orow__id"><b>${esc(o.id)}</b><small>${new Date(o.at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</small></span>
          <span class="inv-orow__who">${o.kind === "web" ? `<span class="inv-badge inv-badge--web">Web ${esc(o.shopifyOrder)}</span>` : `<span class="inv-badge">Tienda</span>`}
            ${o.status === "cancelled" ? `<span class="inv-badge inv-badge--bad">Cancelado</span>` : ""}${warn ? `<span class="inv-badge inv-badge--warn">Revisar inventario</span>` : ""}
            <small>${esc(o.customer || "Sin nombre")} · ${pieces} pieza${pieces === 1 ? "" : "s"}${o.payment ? ` · ${esc(PAY[o.payment] || o.payment)}` : ""}</small></span>
          <b class="inv-orow__total">${mxn(o.total)}</b></button></li>`;
      }).join("")}</ul></section>`;
  }).join("");
}
$("#oList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-oid]"); if (!b) return;
  const o = ordersCache?.orders.find((x) => x.id === b.dataset.oid && x.month === b.dataset.m);
  if (o) openOrder(o);
});
$("#oPeriod").addEventListener("click", (e) => {
  const b = e.target.closest("[data-p]"); if (!b) return;
  period = b.dataset.p;
  $$("#oPeriod [data-p]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  $("#oCustom").hidden = period !== "custom";
  if (period === "custom" && !$("#oFrom").value) { const n = new Date(); $("#oFrom").value = dayKey(new Date(n.getFullYear(), n.getMonth(), 1)); $("#oTo").value = dayKey(n); }
  loadOrders();
});
["#oFrom", "#oTo"].forEach((s) => $(s).addEventListener("change", () => loadOrders()));
let oT;
["#oSearch", "#oMin", "#oMax"].forEach((s) => $(s).addEventListener("input", () => { clearTimeout(oT); oT = setTimeout(renderOrders, 150); }));
["#oKind", "#oStatus", "#oSort"].forEach((s) => $(s).addEventListener("change", renderOrders));

// Detalle de un pedido: comprobante, imprimir, cancelar, reintentar inventario.
const dialog = $("#orderDialog");
function openOrder(o) {
  const canRetry = o.kind === "local" && o.status === "ok" && ["pending", "failed"].includes(o.stock);
  $("#orderDetail").innerHTML = `<button class="inv-dialog__x" type="button" data-close aria-label="Cerrar">×</button>
    ${receiptHtml(o)}
    <p class="inv-odetail__stock ${["pending", "partial", "failed", "return-failed"].includes(o.stock) ? "inv-error" : "inv-muted"}">${esc(STOCK[o.stock] || "")}
      ${o.stockErrors?.length ? `<br><small>${esc(o.stockErrors.join(" · "))}</small>` : ""}
      ${o.status === "cancelled" ? `<br><small>Cancelado ${esc(fullDate(o.cancelledAt))}${o.cancelReason ? `: ${esc(o.cancelReason)}` : ""}</small>` : ""}</p>
    <div class="inv-unknown__actions">
      <button class="inv-btn inv-btn--primary" type="button" data-act="print">Imprimir</button>
      ${canRetry ? `<button class="inv-btn inv-btn--ghost" type="button" data-act="retry">Reintentar descontar inventario</button>` : ""}
      ${o.status === "ok" ? `<button class="inv-btn inv-btn--ghost inv-btn--danger" type="button" data-act="cancel">Cancelar pedido</button>` : ""}
    </div>`;
  dialog.dataset.oid = o.id; dialog.dataset.m = o.month;
  if (!dialog.open) dialog.showModal();
}
dialog.addEventListener("click", async (e) => {
  if (e.target === dialog || e.target.closest("[data-close]")) { dialog.close(); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const o = ordersCache?.orders.find((x) => x.id === dialog.dataset.oid && x.month === dialog.dataset.m);
  if (!o) return;
  if (b.dataset.act === "print") { dialog.close(); printOrder(o); return; }
  let action = "orders-retry", reason = "";
  if (b.dataset.act === "cancel") {
    const msg = o.kind === "local" && ["applied", "partial"].includes(o.stock)
      ? `¿Cancelar ${o.id}? Las piezas regresan al inventario de Shopify.` : `¿Cancelar ${o.id}? Queda en el historial como cancelado.`;
    reason = prompt(`${msg}\n\nMotivo (opcional):`, "");
    if (reason === null) return;
    action = "orders-cancel";
  }
  b.disabled = true;
  try {
    const { order } = await api(action, { method: "POST", body: { id: o.id, month: o.month, reason } });
    Object.assign(o, order);
    openOrder(o); renderOrders();
    toast(action === "orders-cancel" ? `${o.id} cancelado` : STOCK[order.stock] || "Listo", ["applied", "returned", "none"].includes(order.stock) ? "ok" : "bad");
  } catch (err) { b.disabled = false; toast(errText(err), "bad"); }
});

fillCartFields();

async function start() {
  $("#login").hidden = true; $("#app").hidden = false;
  setMode(mode); renderHistory();
  handleMlBack();
  try {
    const r = await api("init");
    collections = r.collections;
    renderCollections();
  } catch (e) {
    $("#collections").innerHTML = `<p class="inv-error">${esc(errText(e))}</p>`;
    if (e.error === "scope") result.innerHTML = errorCard(errText(e));
  }
}

// Regreso del permiso de Mercado Libre (/api/ml/callback → inventario.html#ml=ok). Se muestra al entrar.
let mlBack = /^#ml=(\w+)/.exec(location.hash)?.[1] || null;
if (mlBack) window.history.replaceState(null, "", location.pathname);
function handleMlBack() {
  if (!mlBack) return;
  const st = mlBack; mlBack = null;
  if (st === "ok") mlAutoSync = true;
  showTab("ml");
  toast(ML_BACK[st] || ML_BACK.error, st === "ok" ? "ok" : "bad");
}

if (session) start(); else { $("#login").hidden = false; $("#password").focus(); }
