// Videos tipo reel (formato vertical de Instagram) en "Marcas que manejamos".
// Siempre en silencio y en bucle; se pausan cuando no se ven para no gastar batería. Lista en CONFIG.reels.
import { $$, esc } from "../utils/format.js";
import { brandSlug } from "../services/brands.js";
import { t } from "../utils/i18n.js";
import { CONFIG } from "../config.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mountReels(box) {
  if (!box) return;
  const list = (CONFIG.reels || []).filter((r) => r.src);
  if (!list.length) { box.hidden = true; return; }
  box.innerHTML = list.map((r, i) => `
    <a class="reel" data-i="${i}" href="${esc(r.href || (r.brand ? `catalogo.html?brand=${encodeURIComponent(brandSlug(r.brand))}` : "catalogo.html"))}"
      aria-label="${esc(t("reels.see", { brand: r.brand || CONFIG.brand }))}">
      <span class="reel__ring" aria-hidden="true"></span>
      <span class="reel__frame">
        <video muted loop playsinline disablepictureinpicture preload="${i === 1 ? "auto" : "metadata"}"
          ${r.poster ? `poster="${esc(r.poster)}"` : ""} src="${esc(r.src)}" aria-hidden="true" tabindex="-1"></video>
        <span class="reel__shade" aria-hidden="true"></span>
        ${r.brand ? `<span class="reel__tag">${esc(r.brand)}</span>` : ""}
      </span>
    </a>`).join("");

  // en celular (carrusel) arranca en el video del centro
  const mid = box.children[Math.floor(list.length / 2)];
  if (mid && box.scrollWidth > box.clientWidth) box.scrollLeft = mid.offsetLeft - (box.clientWidth - mid.offsetWidth) / 2;

  const vids = $$("video", box);
  vids.forEach((v) => { v.muted = true; v.defaultMuted = true; });
  if (reduce) return; // con "reducir movimiento" se quedan en la portada
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting) v.play().catch(() => {}); else v.pause();
  }), { threshold: 0.25 });
  vids.forEach((v) => io.observe(v));
}
