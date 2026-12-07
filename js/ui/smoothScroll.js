// Scroll suave con inercia para la rueda del mouse (solo escritorio). En touch y trackpad se deja el
// scroll nativo, que ya es suave. Se desactiva si el usuario pidió reducir movimiento.
export function initSmoothScroll() {
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!fine || reduce) return;

  let target = scrollY, current = scrollY, running = false;
  const max = () => document.documentElement.scrollHeight - innerHeight;
  const EASE = 0.12;

  // ¿Hay un elemento con scroll propio bajo el cursor que aún puede moverse en esa dirección?
  function innerScroller(el, dy) {
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight) {
        if ((dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) || (dy < 0 && el.scrollTop > 0)) return true;
      }
    }
    return false;
  }

  function tick() {
    if (!running) return;
    current += (target - current) * EASE;
    if (Math.abs(target - current) < 0.5) current = target;
    window.scrollTo({ top: current, behavior: "instant" }); // "instant": ignora scroll-behavior:smooth del CSS
    if (current !== target) requestAnimationFrame(tick); else running = false;
  }

  addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.defaultPrevented || document.documentElement.classList.contains("no-scroll") ||
        document.body.classList.contains("cart-open")) return;
    // trackpads envían deltas pequeños y continuos: se respetan tal cual
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    if (Math.abs(dy) < 40 && e.deltaMode === 0) return;
    if (innerScroller(e.target, dy)) return;
    e.preventDefault();
    if (!running) { current = scrollY; target = scrollY; }
    target = Math.max(0, Math.min(max(), target + dy));
    if (!running) { running = true; requestAnimationFrame(tick); }
  }, { passive: false });

  // Si el scroll cambia por otra vía (teclado, anclas, barra), se sincroniza
  addEventListener("scroll", () => { if (!running) { current = target = scrollY; } }, { passive: true });
  addEventListener("keydown", () => { running = false; target = current = scrollY; });
}
