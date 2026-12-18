// Newsletter del inicio: manda el correo a /api/newsletter (función de Netlify que lo suscribe en Shopify).
import { $ } from "../utils/format.js";
import { t, lang } from "../utils/i18n.js";

const EMAIL = /^[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}$/i;

export function mountNewsletter(form) {
  if (!form) return;
  const shownAt = Date.now(); // el servidor rechaza envíos hechos en menos de 2.5 s (bots)
  const input = $("input[type=email]", form), btn = $("button[type=submit]", form), msg = $(".nl__msg", form);
  const say = (key, kind) => { msg.textContent = key ? t(key) : ""; msg.dataset.kind = kind || ""; };

  input.addEventListener("input", () => { input.removeAttribute("aria-invalid"); if (msg.dataset.kind === "error") say(""); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = input.value.trim();
    if (!EMAIL.test(email)) { input.setAttribute("aria-invalid", "true"); input.focus(); return say("nl.invalid", "error"); }
    btn.disabled = true; form.classList.add("is-busy"); say("nl.sending");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, lang, website: form.elements.website?.value || "", t: Date.now() - shownAt }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.ok) {
        form.classList.add("is-done"); input.value = "";
        say(j.already ? "nl.already" : "nl.ok", "ok");
      } else if (j.error === "email") { input.setAttribute("aria-invalid", "true"); say("nl.invalid", "error"); }
      else say("nl.error", "error");
    } catch { say("nl.error", "error"); }
    btn.disabled = false; form.classList.remove("is-busy");
  });
}
