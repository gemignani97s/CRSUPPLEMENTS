// Videos tipo reel (formato vertical de Instagram) en "Marcas que manejamos".
// Siempre en silencio, en bucle y en automático (también con "reducir movimiento", a pedido del negocio);
// se pausan cuando no se ven para no gastar batería. Lista en CONFIG.reels.
import { $$, esc } from "../utils/format.js";
import { brandSlug } from "../services/brands.js";
import { t } from "../utils/i18n.js";
import { CONFIG } from "../config.js";

export function mountReels(box) {
  if (!box) return;
  const list = (CONFIG.reels || []).filter((r) => r.src);
  if (!list.length) { box.hidden = true; return; }
  box.innerHTML = list.map((r, i) => `
    <a class="reel" data-i="${i}" href="${esc(r.href || (r.brand ? `catalogo.html?brand=${encodeURIComponent(brandSlug(r.brand))}` : "catalogo.html"))}"
      aria-label="${esc(t("reels.see", { brand: r.brand || CONFIG.brand }))}">
      <span class="reel__ring" aria-hidden="true"></span>
      <span class="reel__frame">
        <video muted loop playsinline webkit-playsinline disablepictureinpicture preload="none"
          ${r.poster ? `poster="${esc(r.poster)}"` : ""} data-src="${esc(r.src)}" aria-hidden="true" tabindex="-1"></video>
        <span class="reel__shade" aria-hidden="true"></span>
        ${r.brand ? `<span class="reel__tag">${esc(r.brand)}</span>` : ""}
      </span>
    </a>`).join("");

  // en celular (carrusel) arranca en el video del centro
  const mid = box.children[Math.floor(list.length / 2)];
  requestAnimationFrame(() => {
    if (!mid || box.scrollWidth <= box.clientWidth) return;
    const a = box.getBoundingClientRect(), b = mid.getBoundingClientRect();
    box.scrollLeft += (b.left - a.left) - (a.width - b.width) / 2;
  });

  const vids = $$("video", box);
  vids.forEach((v) => { v.muted = true; v.defaultMuted = true; v.setAttribute("muted", ""); });

  // Algunos celulares (ahorro de batería en iPhone, ahorro de datos en Android) bloquean el autoplay:
  // en ese caso se reintenta con el primer toque o desplazamiento del cliente.
  // El video se descarga solo cuando la sección está por verse (antes se bajaban los 3 al abrir el inicio).
  const visible = new Set();
  const load = (v) => { if (v.dataset.src) { v.src = v.dataset.src; delete v.dataset.src; v.preload = "auto"; } };
  const near = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { load(e.target); near.unobserve(e.target); }
  }), { rootMargin: "300px 0px" });
  vids.forEach((v) => near.observe(v));
  const play = (v) => { load(v); return v.play().catch(() => box.classList.add("is-blocked")); };
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting) { visible.add(v); play(v); } else { visible.delete(v); v.pause(); }
  }), { threshold: 0.25 });
  vids.forEach((v) => io.observe(v));
  const retry = () => visible.forEach((v) => { if (v.paused) play(v); });
  ["touchstart", "pointerdown", "keydown"].forEach((ev) => addEventListener(ev, retry, { passive: true }));
  box.addEventListener("scroll", retry, { passive: true });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) retry(); });
}
