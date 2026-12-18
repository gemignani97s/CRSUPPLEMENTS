// Apartado privado de inventario: escáner (entrada / salida / consulta), asignar códigos y crear productos.
// Habla solo con las funciones de Netlify /api/admin-login y /api/admin/* (Admin API de Shopify vía la app CR Rewards).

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
  if (name === "scan") focusScan();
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
    result.innerHTML = variantCard({ ...v, available: r.available }, { delta, before: r.before, entry });
  } catch (e) { beep(false); result.innerHTML = variantCard(v, { error: errText(e) }); }
}

function variantCard(v, { note, delta, before, entry, error, loading } = {}) {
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
    </div>
    <div class="inv-res__stock">${change}<span class="inv-res__num">${esc(stock)}</span><small>${before !== undefined ? `antes ${esc(before)}` : "en tienda"}</small>
      ${entry ? `<button class="inv-btn inv-btn--ghost inv-btn--sm" data-undo="${entry.id}" type="button">Deshacer</button>` : ""}</div>
  </div>`;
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
    const label = delta > 0 ? `Asignar y sumar ${delta}` : delta < 0 ? `Asignar y restar ${-delta}` : "Asignar";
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
async function start() {
  $("#login").hidden = true; $("#app").hidden = false;
  setMode(mode); renderHistory();
  try {
    const r = await api("init");
    collections = r.collections;
    renderCollections();
  } catch (e) {
    $("#collections").innerHTML = `<p class="inv-error">${esc(errText(e))}</p>`;
    if (e.error === "scope") result.innerHTML = errorCard(errText(e));
  }
}

if (session) start(); else { $("#login").hidden = false; $("#password").focus(); }
