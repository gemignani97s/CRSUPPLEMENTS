// "Los más vendidos, bajo la luz": escenario de noche con un solo producto al centro.
// Al hacer scroll, un haz de luz cae de arriba hacia abajo, revela el producto, lo hace girar
// y se apaga para dar paso al siguiente.
// Si el producto tiene un modelo 3D (GLB) subido en Shopify, se muestra con <model-viewer>
// y gira de verdad; si no, se usa la foto con un efecto de luz.
import { $, $$, esc, money } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { brandOf } from "../services/brands.js";
import { CONFIG } from "../config.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
const href = (p) => `/producto?handle=${encodeURIComponent(p.handle)}`;
const priceOf = (p) => money(p.priceRange.minVariantPrice.amount, p.priceRange.minVariantPrice.currencyCode);
const big = (url, w) => url.replace(/_\d+x(\.\w+)(\?|$)/, `_${w}x$1$2`);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (x) => x * x * (3 - 2 * x);

// Primer modelo 3D (GLB) del producto, si existe.
export const modelOf = (p) => {
  const own = CONFIG.studio?.models?.[p.handle];
  if (own) return own;
  const m = (p.media?.nodes || []).find((n) => n.mediaContentType === "MODEL_3D");
  const s = m && (m.sources.find((x) => x.format === "glb") || m.sources[0]);
  return s ? s.url : "";
};

let mvReady = null;
const loadModelViewer = () => (mvReady ||= import("/js/vendor/model-viewer.min.js"));

// Llama a fn una sola vez: después del primer scroll y con el elemento a una pantalla de distancia o menos.
function whenNear(el, fn) {
  const watch = () => {
    if (!("IntersectionObserver" in window)) return fn();
    new IntersectionObserver((en, io) => { if (en.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: "100% 0px" }).observe(el);
  };
  if (scrollY > 0) watch(); else addEventListener("scroll", watch, { once: true, passive: true });
}

export function mountStudio(items) {
  const sec = $("#studio"), stage = $("#studio-spin"), info = $("#studio-info"), bar = $("#studio-bar"), set = $("#studio-set");
  sec.style.setProperty("--n", items.length);

  stage.innerHTML = items.map((p, i) => {
    const glb = modelOf(p);
    const img = big(p.featuredImage.url, 900);
    const alt = esc(p.featuredImage.altText || p.title);
    return `<div class="studio__item${i ? "" : " is-on"}${glb ? " is-3d" : ""}" data-i="${i}">
      ${glb
        ? `<model-viewer src="${esc(glb)}" data-photo="${esc(img)}" alt="${alt}" environment-image="neutral"
             shadow-intensity="1" shadow-softness=".9" exposure=".2" camera-orbit="-38deg 80deg auto"
             field-of-view="21deg" interaction-prompt="none" disable-zoom disable-pan loading="${i ? "lazy" : "eager"}"
             tone-mapping="neutral"><div slot="progress-bar"></div><div slot="poster"></div></model-viewer>`
        : `<img class="studio__img" src="${esc(img)}" alt="${alt}" decoding="async" loading="lazy">`}
    </div>`;
  }).join("");
  // Sin barra de carga ni foto de espera: el modelo aparece con un fundido cuando ya está listo.
  // Si el visor 3D o el modelo fallan, se usa la foto.
  const usePhoto = (el) => {
    const mv = $("model-viewer", el); if (!mv) return;
    el.classList.remove("is-3d");
    el.innerHTML = `<img class="studio__img" src="${esc(mv.dataset.photo)}" alt="${esc(mv.getAttribute("alt"))}">`;
    if (el.classList.contains("is-on")) sec.classList.remove("has-3d");
  };
  $$(".studio__item.is-3d", stage).forEach((el) => {
    const mv = $("model-viewer", el);
    mv.addEventListener("load", () => el.classList.add("is-ready"), { once: true });
    mv.addEventListener("error", () => usePhoto(el), { once: true });
  });
  // El visor 3D pesa 1 MB: se carga hasta que el cliente empieza a bajar y la sección está cerca de la pantalla.
  if (items.some(modelOf)) whenNear(sec, () => loadModelViewer().catch(() => $$(".studio__item.is-3d", stage).forEach(usePhoto)));

  let shown = -1, ticking = false, mx = 0, my = 0;
  function caption(i) {
    if (i === shown) return; shown = i;
    $$(".studio__item", stage).forEach((el) => el.classList.toggle("is-on", +el.dataset.i === i));
    sec.classList.toggle("has-3d", !!$(`.studio__item[data-i="${i}"].is-3d`, stage));
    const p = items[i], b = brandOf(p);
    info.innerHTML = `<span class="studio__step">${String(i + 1).padStart(2, "0")} / ${String(items.length).padStart(2, "0")}</span>
      ${b ? `<span class="hero__brand">${esc(b)}</span>` : ""}
      <a class="studio__name" href="${href(p)}">${esc(p.title)}</a>
      <span class="hero__row"><strong>${priceOf(p)}</strong>
        <button class="btn btn--primary btn--sm" type="button" data-qa="${esc(p.handle)}">${esc(t("qa.label"))}</button></span>`;
  }
  caption(0);
  if (reduce) { sec.classList.add("is-static"); setVars(1, 1, .5); return; }

  function setVars(on, drop, local) {
    sec.style.setProperty("--on", on.toFixed(3));        // intensidad de la luz (0 apagada, 1 encendida)
    sec.style.setProperty("--drop", drop.toFixed(3));    // qué tanto ha bajado el haz
    sec.style.setProperty("--local", local.toFixed(3));  // avance dentro del producto actual
    const mv = $(".studio__item.is-on model-viewer", stage);
    if (mv) {
      mv.exposure = 0.15 + on * 1.05;
      // giro suave de frente (-38° a 38°) para que no se vea la unión de la etiqueta en los costados
      mv.cameraOrbit = `${(-38 + local * 76 + mx * 20).toFixed(1)}deg ${(80 - my * 10).toFixed(1)}deg auto`;
    }
  }

  function frame() {
    ticking = false;
    const r = sec.getBoundingClientRect();
    const prog = clamp(-r.top / ((r.height - innerHeight) || 1));
    const seg = prog * items.length, i = Math.min(items.length - 1, Math.floor(seg)), local = seg - i;
    caption(i);
    // la luz baja en el primer 22 % de cada tramo y se apaga en el último 14 % (menos en el último producto)
    const up = ease(clamp(local / .22));
    const down = i === items.length - 1 ? 1 : ease(clamp((1 - local) / .14));
    const on = Math.min(up, down);
    setVars(on, ease(clamp(local / .16)), local);
    sec.style.setProperty("--tilt-x", `${my * -4}deg`);
    sec.style.setProperty("--tilt-y", `${mx * 8}deg`);
    bar.style.transform = `scaleX(${prog})`;
  }
  const req = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  addEventListener("scroll", req, { passive: true });
  addEventListener("resize", req);
  if (fine) set.addEventListener("pointermove", (e) => {
    const r = set.getBoundingClientRect();
    mx = (e.clientX - r.left) / r.width - .5; my = (e.clientY - r.top) / r.height - .5; req();
  });
  frame();
}
