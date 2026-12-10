import { $, esc, money } from "../utils/format.js";
import { t, currency } from "../utils/i18n.js";
import { CONFIG } from "../config.js";
import { rules, pointsFor, valueOf, rewardsOn } from "../services/rewards.js";
import { signIn } from "../services/customerAuth.js";

const ICON = {
  user: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>`,
  bag: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/></svg>`,
  gift: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S9 8 12 8Zm0 0c2-4 6-4 6-1.5S15 8 12 8Z"/></svg>`,
};

export function init() {
  const box = $("#rewards");
  if (!rewardsOn()) { box.innerHTML = `<p class="empty">${esc(t("rewards.off"))}</p>`; return; }
  const m = (n) => money(n, currency);
  const per = Math.round(1 / (rules.pointsPerUnit || 1)); // $ por punto
  const pct = Math.round(valueOf(pointsFor(1000)) / 1000 * 1000) / 10; // % de regreso
  const tiers = [1, 2, 5, 10].map((k) => k * rules.redeemPoints);

  box.innerHTML = `
    <section class="rw-hero glass">
      <p class="eyebrow"><span class="dot" aria-hidden="true"></span>${esc(t("rewards.eyebrow"))}</p>
      <h1>${esc(t("rewards.title"))} <span class="grad">${esc(t("rewards.titleB", { pct }))}</span></h1>
      <p class="lead">${esc(t("rewards.lead", { per: m(per), pts: rules.redeemPoints, val: m(rules.redeemValue) }))}</p>
      <div class="hero__ctas">
        <button class="btn btn--primary btn--lg" type="button" data-signin>${esc(t("rewards.join"))}</button>
        <a class="btn btn--glass btn--lg" href="cuenta.html">${esc(t("rewards.signIn"))}</a>
      </div>
      ${rules.signupBonus ? `<p class="rw-bonus">🎁 ${esc(t("rewards.signupBonus", { n: rules.signupBonus }))}</p>` : ""}
      <div class="rw-card3d" aria-hidden="true"><div class="rw-card3d__in">
        ${CONFIG.logo ? `<img src="${esc(CONFIG.logo)}" alt="">` : ""}<span class="rw-card3d__k">CR REWARDS</span>
        <span class="rw-card3d__pts">★ ${pct}%</span><span class="rw-card3d__sub">${esc(t("rewards.cardSub"))}</span></div></div>
    </section>

    <section class="rw-steps">
      <h2>${esc(t("rewards.how"))}</h2>
      <ol class="rw-grid">
        <li class="rw-card glass">${ICON.user}<h3>${esc(t("rewards.s1"))}</h3><p>${esc(t("rewards.s1d"))}</p></li>
        <li class="rw-card glass">${ICON.bag}<h3>${esc(t("rewards.s2"))}</h3><p>${esc(t("rewards.s2d", { per: m(per) }))}</p></li>
        <li class="rw-card glass">${ICON.gift}<h3>${esc(t("rewards.s3"))}</h3><p>${esc(t("rewards.s3d", { pts: rules.redeemPoints, val: m(rules.redeemValue) }))}</p></li>
      </ol>
    </section>

    <section class="rw-calc glass">
      <div>
        <h2>${esc(t("rewards.calc"))}</h2>
        <label class="rw-calc__row"><span>${esc(t("rewards.spend"))}</span>
          <input class="input" type="range" id="rw-amount" min="200" max="10000" step="100" value="2000"></label>
        <p class="rw-calc__amount" id="rw-amount-out"></p>
      </div>
      <div class="rw-calc__out" aria-live="polite"><strong id="rw-points"></strong><span id="rw-value"></span></div>
    </section>

    <section>
      <h2>${esc(t("rewards.table"))}</h2>
      <div class="rw-tiers">${tiers.map((p) => `<div class="rw-tier glass"><strong>${p.toLocaleString()}</strong><span>${esc(t("rewards.pts"))}</span><em>= ${m(valueOf(p))}</em></div>`).join("")}</div>
      <ul class="rw-extra">
        ${rules.signupBonus ? `<li>${esc(t("rewards.extraSignup", { n: rules.signupBonus }))}</li>` : ""}
        ${rules.birthdayBonus ? `<li>${esc(t("rewards.extraBirthday", { n: rules.birthdayBonus }))}</li>` : ""}
      </ul>
    </section>

    <section class="rw-faq">
      <h2>${esc(t("rewards.faq"))}</h2>
      ${[1, 2, 3, 4].map((i) => `<details class="acc rw-q"><summary>${esc(t("rewards.q" + i))}</summary><p>${esc(t("rewards.a" + i, { pts: rules.redeemPoints, val: m(rules.redeemValue) }))}</p></details>`).join("")}
    </section>`;

  const r = $("#rw-amount");
  const paint = () => {
    const a = +r.value, p = pointsFor(a);
    $("#rw-amount-out").textContent = m(a);
    $("#rw-points").textContent = t("rewards.earn", { n: p.toLocaleString() });
    $("#rw-value").textContent = t("rewards.worth", { v: m(valueOf(p)) });
  };
  r.addEventListener("input", paint); paint();
  box.querySelectorAll("[data-signin]").forEach((b) => b.addEventListener("click", () => signIn("cuenta.html")));
}
