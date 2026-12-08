import { $, esc } from "../utils/format.js";
import { t } from "../utils/i18n.js";
import { getBrandList } from "../services/brands.js";

const GROUPS = ["all", "supplements", "apparel"];
const initial = (name) => {
  const c = name.normalize("NFD").replace(/[̀-ͯ]/g, "").charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
};

export async function init() {
  const box = $("#brands"), seg = $("#brand-groups"), input = $("#brand-filter");
  let group = "all";
  seg.innerHTML = GROUPS.map((g) =>
    `<button type="button" data-group="${g}" aria-pressed="${g === group}">${esc(t("brands.group." + g))}</button>`).join("");

  const brands = await getBrandList();

  function render() {
    const q = input.value.trim().toLowerCase();
    const list = brands.filter((b) => (group === "all" || b.group === group) && (!q || b.name.toLowerCase().includes(q)));
    if (!list.length) { box.innerHTML = `<p class="empty">${esc(t("brands.empty"))}</p>`; return; }
    const byLetter = new Map();
    list.forEach((b) => { const k = initial(b.name); byLetter.set(k, [...(byLetter.get(k) || []), b]); });
    const letters = [...byLetter.keys()];
    box.innerHTML = `
      <nav class="az" aria-label="${esc(t("brands.az"))}">${letters.map((l) => `<a href="#az-${l === "#" ? "num" : l}">${l}</a>`).join("")}</nav>
      ${letters.map((l) => `
        <section class="az-group" id="az-${l === "#" ? "num" : l}" aria-label="${l}">
          <h2 class="az-letter">${l}</h2>
          <div class="brand-grid">${byLetter.get(l).map((b) => `
            <a class="brand-card glass" href="catalogo.html?brand=${encodeURIComponent(b.slug)}">
              <span class="brand-card__media${b.logo ? " has-logo" : ""}">${b.logo || b.image ? `<img loading="lazy" src="${esc(b.logo || b.image)}" alt="">` : ""}</span>
              <span class="brand-card__name">${esc(b.name)}</span>
              <span class="brand-card__count">${esc(t("brands.count", { n: b.count }))}</span>
            </a>`).join("")}</div>
        </section>`).join("")}`;
  }

  seg.addEventListener("click", (e) => {
    const b = e.target.closest("[data-group]"); if (!b) return;
    group = b.dataset.group;
    seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render();
  });
  input.addEventListener("input", render);
  render();
}
