// "Encuéntranos": mapa en modo oscuro (Leaflet + OpenStreetMap, sin llaves ni cuentas).
// La ubicación del local se cambia en CONFIG.location (js/config.js).
import { $, esc } from "../utils/format.js";
import { t, lang } from "../utils/i18n.js";
import { CONFIG } from "../config.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Dónde queda el pin dentro del recuadro (proporción), para que no lo tape la tarjeta de la dirección.
const wide = () => matchMedia("(min-width: 861px)").matches;
const spot = () => (wide() ? { x: 0.64, y: 0.55 } : { x: 0.5, y: 0.55 });
// 17: a partir de este acercamiento el mapa ya muestra los negocios de alrededor.
const STORE_ZOOM = 17;

const ICON = {
  pin: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg>`,
  route: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 15V9a4 4 0 0 1 4-4h2m-2 14h4a4 4 0 0 0 4-4V9"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M9 9h10v12H9zM5 15H4V3h11v1"/></svg>`,
  me: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v3m0 14v3M2 12h3m14 0h3"/><circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="currentColor"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 7v5l3 2"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>`,
};

const loc = () => {
  const l = CONFIG.location || {};
  const pick = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v[lang] || v.es : v);
  return {
    name: l.name || CONFIG.brand, lat: Number(l.lat), lng: Number(l.lng),
    address: l.address || "", area: l.area || "", mapsUrl: l.mapsUrl || "",
    hours: [].concat(pick(l.hours) || []), phone: l.phone || "",
  };
};

export function mountFindUs(section) {
  if (!section) return;
  const L0 = loc();
  if (!Number.isFinite(L0.lat) || !Number.isFinite(L0.lng)) { section.remove(); return; }
  card($("#findus-card", section), L0);
  // El mapa (Leaflet) se carga hasta que la sección está cerca de verse.
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    map(section, L0).catch((e) => { console.error(e); section.classList.add("findus--nomap"); });
  }, { rootMargin: "300px 0px" });
  io.observe(section);
}

const directions = (l) => l.mapsUrl || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(l.address ? [l.name, l.address, l.area].join(", ") : `${l.lat},${l.lng}`)}`;

function card(box, l) {
  const tel = l.phone.replace(/[^\d+]/g, "");
  box.innerHTML = `
    <p class="findus__name">${ICON.pin}<span>${esc(l.name)}</span></p>
    ${l.address ? `<p class="findus__addr">${esc(l.address)}</p>` : ""}
    ${l.area ? `<p class="findus__area">${esc(l.area)}</p>` : ""}
    ${l.hours.length ? `<div class="findus__hours">${ICON.clock}<ul>${l.hours.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></div>` : ""}
    ${tel ? `<a class="findus__phone" href="tel:${esc(tel)}">${ICON.phone}<span>${esc(l.phone)}</span></a>` : ""}
    <div class="findus__ctas">
      <a class="btn btn--primary" href="${esc(directions(l))}" target="_blank" rel="noopener">${ICON.route}<span>${esc(t("fu.directions"))}</span></a>
      <a class="btn btn--glass" href="https://waze.com/ul?ll=${l.lat},${l.lng}&amp;navigate=yes" target="_blank" rel="noopener">Waze</a>
      ${l.address ? `<button class="btn btn--glass" type="button" data-copy>${ICON.copy}<span>${esc(t("fu.copy"))}</span></button>` : ""}
    </div>
    <p class="findus__dist" aria-live="polite" hidden></p>
    <form class="findus__from" hidden>
      <label for="fu-from">${esc(t("fu.fromLabel"))}</label>
      <div><input class="input" id="fu-from" name="q" type="text" autocomplete="street-address" required maxlength="160" placeholder="${esc(t("fu.fromPh"))}">
      <button class="btn btn--primary" type="submit">${esc(t("fu.fromGo"))}</button></div>
    </form>`;
  const copy = $("[data-copy]", box);
  copy?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText([l.name, l.address, l.area].filter(Boolean).join(", ")); } catch { return; }
    const s = $("span", copy); s.textContent = t("fu.copied");
    setTimeout(() => { s.textContent = t("fu.copy"); }, 2000);
  });
}

async function map(section, l) {
  const L = await import("../vendor/leaflet.esm.min.js");
  const el = $("#findus-map", section), stage = $("#findus-stage", section);
  const pin = L.latLng(l.lat, l.lng);
  const m = L.map(el, {
    zoomControl: false, scrollWheelZoom: false, minZoom: 10, maxZoom: 19,
    zoomSnap: 0.5, center: pin, zoom: reduce ? STORE_ZOOM : 12,
  });
  m.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, crossOrigin: false,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(m);

  // centro del mapa para que el pin quede en spot() y no debajo de la tarjeta
  const framed = (z) => {
    const s = m.getSize(), sp = spot();
    return m.unproject(m.project(pin, z).subtract([s.x * (sp.x - 0.5), s.y * (sp.y - 0.5)]), z);
  };
  const home = (animate = !reduce) => animate ? m.flyTo(framed(STORE_ZOOM), STORE_ZOOM, { duration: 2.2 }) : m.setView(framed(STORE_ZOOM), STORE_ZOOM);

  L.marker(pin, {
    title: l.name, alt: l.name, riseOnHover: true,
    icon: L.divIcon({
      className: "fu-pin", iconSize: [56, 72], iconAnchor: [28, 66],
      html: `<span class="fu-pin__pulse"></span><span class="fu-pin__head"><b>CR</b></span>`,
    }),
  }).addTo(m)
    .bindTooltip(esc(l.name), { permanent: true, direction: "top", offset: [0, -64], className: "fu-tip" })
    .on("click", () => m.flyTo(framed(18), 18, { duration: reduce ? 0 : 1 }));

  // rueda del mouse solo después de hacer clic en el mapa (para no atrapar el scroll de la página)
  m.on("click", () => m.scrollWheelZoom.enable());
  el.addEventListener("mouseleave", () => m.scrollWheelZoom.disable());

  // controles propios
  stage.insertAdjacentHTML("beforeend", `
    <div class="findus__tools">
      <button class="fu-btn" type="button" data-z="1" aria-label="${esc(t("fu.zoomIn"))}">+</button>
      <button class="fu-btn" type="button" data-z="-1" aria-label="${esc(t("fu.zoomOut"))}">−</button>
      <button class="fu-btn" type="button" data-home aria-label="${esc(t("fu.recenter"))}" title="${esc(t("fu.recenter"))}">${ICON.pin}</button>
      <button class="fu-btn" type="button" data-me aria-label="${esc(t("fu.me"))}" title="${esc(t("fu.me"))}">${ICON.me}</button>
    </div>`);
  const tools = $(".findus__tools", stage);
  tools.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.z) m.zoomIn(Number(b.dataset.z)); // zoomIn(-1) = alejar
    if (b.hasAttribute("data-home")) home();
    if (b.hasAttribute("data-me")) locate(L, m, pin, b, section);
  });
  // si el navegador no da la ubicación, el cliente escribe desde dónde viene
  const from = $(".findus__from", section);
  from.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = from.elements.q.value.trim(); if (!q) return;
    const btn = $("button", from), out = $(".findus__dist", section);
    btn.disabled = true; out.hidden = false; out.textContent = t("fu.searching");
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=mx&accept-language=${lang}`
        + `&viewbox=-100.65,25.95,-100.05,25.45&q=${encodeURIComponent(q)}`;
      const [hit] = await (await fetch(url)).json();
      if (!hit) out.textContent = t("fu.notFound");
      else route(L, m, pin, L.latLng(+hit.lat, +hit.lon), out);
    } catch { out.textContent = t("fu.notFound"); }
    btn.disabled = false;
  });

  // entrada: de todo Monterrey hasta la tienda cuando el mapa aparece en pantalla
  m.setView(framed(reduce ? STORE_ZOOM : 13), reduce ? STORE_ZOOM : 13);
  const io = new IntersectionObserver((en) => {
    if (!en.some((e) => e.intersectionRatio > 0.45)) return;
    io.disconnect(); stage.classList.add("is-live"); home();
  }, { threshold: [0, 0.45, 1] });
  io.observe(stage);
  addEventListener("resize", () => m.invalidateSize(), { passive: true });
}

// "¿Qué tan lejos estoy?": ubica al cliente, traza una línea al local y dice la distancia.
// Si el navegador no da la ubicación (permiso negado o no disponible), muestra el campo para escribir la dirección.
let me = null;
function route(L, m, pin, you, out) {
  me?.remove();
  me = L.layerGroup([
    L.polyline([you, pin], { className: "fu-line", interactive: false }),
    L.circleMarker(you, { radius: 7, className: "fu-me", interactive: false }),
  ]).addTo(m);
  m.flyToBounds(L.latLngBounds([you, pin]).pad(0.35), { duration: reduce ? 0 : 1.4, maxZoom: 16 });
  const km = you.distanceTo(pin) / 1000;
  out.hidden = false;
  out.textContent = t("fu.distance", { km: km < 10 ? km.toFixed(1) : Math.round(km) });
}
function locate(L, m, pin, btn, section) {
  const out = $(".findus__dist", section), from = $(".findus__from", section);
  const ask = () => {
    btn.disabled = false; out.hidden = false; out.textContent = t("fu.noLocation");
    from.hidden = false; from.elements.q.focus();
  };
  if (!("geolocation" in navigator) || !isSecureContext) return ask();
  btn.disabled = true; out.hidden = false; out.textContent = t("fu.locating");
  navigator.geolocation.getCurrentPosition((p) => {
    btn.disabled = false; from.hidden = true;
    route(L, m, pin, L.latLng(p.coords.latitude, p.coords.longitude), out);
  }, ask, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
}
