// Cerebro del chat: guía la compra (objetivo → dos opciones → sabor/talla → cantidad → complemento → pago)
// y contesta preguntas frecuentes. No usa IA ni servicios externos: solo el catálogo de Shopify.
// Todo el estado vive en S (serializable), para que la plática siga al cambiar de página.
import { CONFIG } from "../config.js";
import { esc } from "../utils/format.js";
import { t, lang, locale, currency } from "../utils/i18n.js";
import { allConfiguredBrands, brandOf } from "../services/brands.js";
import { sortSizes, normSize } from "../services/categories.js";
import { addItem, getCurrentCart, goToCheckout } from "../services/cart.js";
import { isSignedIn, signIn } from "../services/customerAuth.js";
import { welcomeOn, welcomePercent, welcomeDoneHere } from "../services/welcome.js";
import * as Flash from "../ui/flashSale.js";
import { openCart } from "../ui/cartDrawer.js";
import { tx, remember } from "./texts.js";
import { norm, words, find, live, left, byHandle, kindOf, sizesFor, isSizeOpt, fitsSize, WEAR, UPPER, LOWER } from "./catalog.js";

const C = CONFIG.chat || {};
const FREE = Number(C.freeShippingFrom) || 0;
const m0 = (n) => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
// Venta relámpago: descuento automático (fracción, p. ej. 0.15) que no se junta con otras promociones. 0 = no lo tiene.
const off = (h) => Flash.flashOff?.(h) || 0;
const cost = (v, h) => Math.round(+v.price.amount * (1 - off(h)) * 100) / 100;
const total = () => Number(getCurrentCart()?.cost.subtotalAmount.amount || 0);
const cartHandles = () => (getCurrentCart()?.lines.nodes || []).map((l) => l.merchandise.product.handle);
// "4118 - Warrior Tees" → "Warrior Tees"; "Iso 100 - Dymatize" → "Iso 100"
const short = (p) => {
  const b = brandOf(p);
  let s = p.title.trim().replace(/^W?\d{3,5}\s*-?\s*/i, "");
  if (b) s = s.replace(new RegExp(`\\s*[-–]\\s*${b.replace(/[^\w ]/g, ".")}\\b.*$`, "i"), "");
  s = (s || p.title).replace(/\s+/g, " ").trim();
  return s.length > 34 ? s.slice(0, 32).replace(/\s+\S*$/, "") + "…" : s;
};
// Si dos productos se llaman igual (p. ej. "Creatina Monohidratada" de dos marcas), se agrega la marca.
const two2 = (a, b) => { const x = short(a), y = short(b); return x === y ? { a: `${x} ${brandOf(a) || ""}`.trim(), b: `${y} ${brandOf(b) || ""}`.trim() } : { a: x, b: y }; };
const val = (s) => { const x = String(s).match(/^([A-Za-z0-9]{1,4})\s*\/\s*\D/); return x ? x[1].toUpperCase() : s; }; // "M / Mediana" → "M"

const MENU = () => [o("supp", ["new", { d: "supp" }]), o("wear", ["new", { d: "wear" }]), o("offers", ["offers"]), o("doubt", ["faqs"])];
const o = (k, a, v) => ({ l: tx(k, v), a });
const COMP = { // con qué se complementa cada cosa (sin juntar dos estimulantes)
  protein: ["creatine", "shaker"], creatine: ["protein", "pre"], pre: ["creatine", "amino"], amino: ["protein", "creatine"],
  burn: ["protein", "amino"], carb: ["protein", "creatine"], vit: ["omega", "protein"], omega: ["vit", "protein"], special: ["vit", "protein"],
  snack: ["protein", "drink"], drink: ["snack", "creatine"], shaker: ["protein", "creatine"],
  tee: ["jog", "short"], comp: ["short", "jog"], tank: ["short", "jog"], hood: ["jog", "tee"], jersey: ["short", "acc"], top: ["leg", "short"],
  jog: ["tee", "hood"], short: ["tank", "comp"], leg: ["top", "tee"], acc: ["tee", "shaker"], wear: ["acc", "tee"],
};

/** say({ t, p, o, k }) pinta y guarda un mensaje. S = { log, x } (x = contexto). */
export function createBrain({ S, say }) {
  const X = () => (S.x ||= { me: {}, q: null, seen: [], rounds: 0 });
  const filt = (q) => (q.size && q.d !== "supp" && !q.kinds?.includes("acc") && !q.only ? tx("fSize", { s: q.size }) : "") + (q.max ? tx("fMax", { m: m0(q.max) }) : "");
  remember(S);
  const Q = (k, v) => ({ t: tx(k, v), r: [k, v] }); // r: para repetir la pregunta con otras palabras
  // Pregunta de venta: se recuerda para volver a ella después de una duda.
  const ask = (msg) => { const y = X().ack, { r, ...m } = msg; X().back = { t: m.t, r, o: m.o, h: (m.p || []).map((c) => c.h) }; if (y) { X().ack = ""; m.t = `${y} ${m.t}`; } return say(m); };

  const card = ({ p, vs }) => {
    const cheap = [...vs].sort((a, b) => a.price.amount - b.price.amount)[0];
    const pr = cost(cheap, p.handle), was = Number(cheap.compareAtPrice?.amount || 0) || (off(p.handle) ? +cheap.price.amount : 0);
    const real = vs.every((v) => v.quantityAvailable > 0) ? vs.reduce((n, v) => n + left(v), 0) : 99;
    return { h: p.handle, t: p.title, i: (vs.length === 1 && cheap.image?.url) || p.featuredImage.url, m: m0(pr), w: was > pr ? m0(was) : "", n: real <= 2 ? real : 0 };
  };

  // ---------- Embudo: pregunta lo que falte y luego ofrece ----------
  async function next() {
    const x = X(), q = x.q;
    if (q.ws?.length || q.brand || q.only) return offer();
    const kinds = q.kinds;
    if (!q.d && kinds) q.d = kinds.some((k) => WEAR.includes(k)) ? "wear" : "supp";
    if (q.d === "wear") {
      if (kinds?.length === 1 && kinds[0] === "leg") q.g = "Mujeres";
      if (!q.g && !(kinds && kinds.every((k) => k === "acc"))) return ask({ ...Q("gender"), o: [o("men", ["set", { g: "Hombres" }]), o("women", ["set", { g: "Mujeres" }])] });
      const W = q.g === "Mujeres";
      if (!kinds && !q.sale) return ask({ ...Q("part"), o: [o("partUp", ["set", { kinds: UPPER }]), o("down", ["set", { kinds: LOWER }]), o("acc", ["set", { kinds: ["acc"] }])] });
      if (kinds === UPPER || kinds?.length === UPPER.length) return ask(W
        ? { ...Q("upW"), o: [o("tops", ["set", { kinds: ["top", "tank"] }]), o("tee", ["set", { kinds: ["tee"] }]), o("hood", ["set", { kinds: ["hood"] }])] }
        : { ...Q("upM"), o: [o("tee", ["set", { kinds: ["tee"] }]), o("comp", ["set", { kinds: ["comp"] }]), o("tank", ["set", { kinds: ["tank"] }]), o("hood", ["set", { kinds: ["hood"] }])] });
      if (kinds?.length === LOWER.length) return ask(W
        ? { ...Q("dnW"), o: [o("leg", ["set", { kinds: ["leg"] }]), o("sho", ["set", { kinds: ["short"] }]), o("jog", ["set", { kinds: ["jog"] }])] }
        : { ...Q("dnM"), o: [o("jog", ["set", { kinds: ["jog"] }]), o("sho", ["set", { kinds: ["short"] }])] });
      if (q.size === undefined && !kinds?.includes("acc")) {
        const list = sortSizes([...await sizesFor(q)]);
        if (list.length > 1) return ask({ ...Q("size"), o: [...list.slice(0, 8).map((s) => ({ l: s, a: ["set", { size: s }] })), o("sizeAny", ["set", { size: null }])] });
      }
    } else if (q.d === "supp") {
      if (!kinds && !q.sale) return ask({ ...Q("goal"), o: [["gMuscle", ["protein"]], ["gStrength", ["creatine"]], ["gEnergy", ["energy"]], ["gBurn", ["burn"]], ["gRecover", ["amino"]], ["gHealth", ["health"]], ["gSnack", ["eats"]]].map(([k, v]) => o(k, ["set", { kinds: v }])) });
      const k = kinds?.[0];
      if (k === "energy") return ask({ ...Q("energy"), o: [o("enPre", ["set", { kinds: ["pre"] }]), o("enCan", ["set", { kinds: ["drink"] }])] });
      if (k === "health") return ask({ ...Q("health"), o: [o("hVit", ["set", { kinds: ["vit"] }]), o("hOme", ["set", { kinds: ["omega"] }])] });
      if (k === "eats") return ask({ ...Q("snack"), o: [o("snEat", ["set", { kinds: ["snack"] }]), o("snDrink", ["set", { kinds: ["drink"] }])] });
      if (k === "protein" && q.iso === undefined && !q.sale && !q.max) return ask({ ...Q("iso"), o: [o("isoY", ["set", { iso: true }]), o("isoN", ["set", { iso: false }])] });
    } else if (!q.sale) return ask({ t: tx("again"), o: MENU() });
    return offer();
  }

  // Dos opciones con existencias: la más vendida y otra de distinto precio, para que haya de dónde escoger.
  async function pickTwo(q, skip = []) {
    const list = (await find(q)).filter((p) => !skip.includes(p.handle));
    let got = [];
    for (let i = 0; i < list.length && i < 36 && got.length < 2; i += 12) got = got.concat(await live(list.slice(i, i + 12), q));
    if (got.length < 3 || q.ws?.length) return got.slice(0, 2);
    const pr = (x) => Math.min(...x.vs.map((v) => cost(v, x.p.handle))), a = got[0];
    return [a, got.slice(1, 7).find((b) => Math.abs(pr(b) / pr(a) - 1) > 0.12) || got[1]];
  }

  // Un comentario útil sobre las dos opciones, siempre con datos reales (precio, rebaja, existencias).
  async function remark(two) {
    const [a, b] = two, s = two2(a.p, b.p), name = (c) => (c === a ? s.a : s.b);
    if (two.every((c) => off(c.p.handle))) return tx("flashTag");
    const low = (c) => Math.min(...c.vs.map((v) => cost(v, c.p.handle))), d = low(a) - low(b), say = [];
    if (Math.abs(d) >= 80 && kindOf(a.p) === kindOf(b.p)) say.push(["save", { b: name(d > 0 ? b : a), m: m0(Math.abs(d)) }]);
    for (const c of two) {
      const k = card(c);
      if (k.w && c.vs.length === 1) say.push(["offTag", { b: name(c), w: k.w, m: k.m }]);
      if (k.n === 1) say.push(["lastTag", { b: name(c) }]);
    }
    return say.length && Math.random() < 0.8 ? tx(...say[Math.floor(Math.random() * say.length)]) : "";
  }

  async function offer(text) {
    const x = X(), q = x.q;
    const two = await pickTwo(q, x.seen);
    if (!two.length) {
      const had = x.seen.length > 0;
      const loose = q.size || q.max || q.iso != null;
      return ask({ t: had ? tx("noMore") : tx(loose ? "none" : "noneAll", { f: filt(q) }), o: [...(loose ? [o("noFilter", ["loose"])] : []), o("supp", ["new", { d: "supp" }]), o("wear", ["new", { d: "wear" }])] });
    }
    const was = [...x.seen];
    x.seen.push(...two.map((c) => c.p.handle));
    if (two.length === 1) {
      const a = two[0].p;
      return ask({ ...Q("one", { a: short(a), f: filt(q) }), p: two.map(card), o: [o("addIt", ["pick", a.handle]), o("similar", ["like", a.handle])] });
    }
    const [a, b] = two.map((c) => c.p);
    const f = x.ack && q.size ? filt({ ...q, size: null }) : filt(q); // si acaba de decir su talla, no se repite
    return ask({ t: tx(text || (was.length ? "pairMore" : "pair"), { ...two2(a, b), f }) + await remark(two), p: two.map(card), o: [o("both", ["both", a.handle, b.handle]), o("more", ["more"]), o("other", ["menu"])] });
  }

  // ---------- Elegir sabor / talla ----------
  async function pick(h, queue = [], batch = []) {
    const x = X(), p = await byHandle(h);
    const mine = p && WEAR.includes(kindOf(p)) ? x.me.size : null;
    let [it] = p ? await live([p]) : [];
    if (!it) {
      if (queue.length) return pick(queue[0], queue.slice(1), batch);
      if (batch.length) return add(batch, h);
      if (p && cartHandles().includes(h)) { await say({ t: tx("inCart", { p: short(p) }) }); return after(p); }
      x.q = p ? { kinds: [kindOf(p)], g: x.me.g } : { d: "supp" };
      return ask({ t: tx("gone"), o: [o("similar", p ? ["like", h] : ["menu"]), o("other", ["menu"])] });
    }
    x.pend = { h, sel: {}, queue, batch };
    // Si ya me dijo su talla y la hay, no se la vuelvo a preguntar.
    if (mine) {
      const so = it.options.find((y) => isSizeOpt(y.name));
      const v = so && it.vs.find((y) => fitsSize(y, mine));
      if (v) x.pend.sel[so.name] = v.selectedOptions.find((y) => y.name === so.name).value;
    }
    return choose(it, true);
  }
  async function choose(it, first) {
    const x = X(), P = x.pend;
    if (!it) [it] = await live([await byHandle(P.h)]);
    if (!it) return pick(P.h);
    const fits = () => it.vs.filter((v) => v.selectedOptions.every((s) => !(s.name in P.sel) || P.sel[s.name] === s.value));
    if (!fits().length) P.sel = {};
    for (const op of it.options) {
      if (op.name in P.sel) continue;
      const vals = [...new Set(fits().map((v) => v.selectedOptions.find((s) => s.name === op.name)?.value))].filter(Boolean);
      if (vals.length < 2) { if (vals[0]) P.sel[op.name] = vals[0]; continue; }
      const opts = vals.slice(0, 14).map((v) => ({ l: val(v), a: ["opt", op.name, v] }));
      const many = first && (P.queue.length || P.batch.length);
      const [T, Tk, Tv] = ((k, v) => [tx(k, v), k, v])(...(vals.length === 2 ? [first ? "opt2" : "optNext2", { a: val(vals[0]), b: val(vals[1]) }] : [first ? "optN" : "optNext", { o: op.name.toLowerCase() }]));
      // Con varios productos a la vez se dice de cuál se está preguntando.
      return ask({ t: many ? tx("forP", { p: short(it.p), q: T.replace(/^\p{L}/u, (c) => c.toLowerCase()) }) : first ? `${tx("nice")} ${T}` : T, r: many ? null : [Tk, Tv], o: opts });
    }
    return quantity(it, fits()[0]);
  }

  // ---------- Cantidad: siempre con alternativa de llevar más, según lo que de verdad hay ----------
  const vname = (v) => v.selectedOptions.filter((s) => !/^(title|presentaci|cantidad|gramaje|unidad)/i.test(s.name)).map((s) => val(s.value)).join(" · ");
  async function quantity(it, v) {
    const P = X().pend, { p } = it, batch = [...P.batch, [v.id, 1, p.handle]];
    if (P.queue.length) return pick(P.queue[0], P.queue.slice(1), batch);
    if (P.batch.length) return add(batch, p.handle);
    const pr = cost(v, p.handle), n = left(v), k = kindOf(p);
    const one = ["add", [[v.id, 1, p.handle]], p.handle];
    if (n >= 2 && k !== "special" || n >= 3) {
      const q = pr <= 120 && n >= 6 ? 6 : pr <= 120 && n >= 4 ? 4 : 2;
      const ship = FREE && total() + pr < FREE && total() + pr * q >= FREE;
      return ask({ ...Q(ship ? "qtyShip" : "qty", { n: q, m: m0(pr * q) }), o: [o("q1", one), o("qn", ["add", [[v.id, q]], p.handle], { n: q })] });
    }
    // Queda una: otro sabor / color de lo mismo (misma talla y presentación)
    const same = (a, b) => a.selectedOptions.every((s) => /sabor|color|flavor/i.test(s.name) || b.selectedOptions.some((y) => y.name === s.name && y.value === s.value));
    const sib = it.vs.find((y) => y.id !== v.id && same(y, v) && vname(y) !== vname(v));
    if (sib) {
      const a = vname(v), b = vname(sib);
      return ask({ ...Q("flav", { a, b }), o: [o("flavY", ["add", [[v.id, 1], [sib.id, 1]], p.handle], { b }), o("flavN", one, { a })] });
    }
    const [c] = await mates(p, 1);
    if (c) return ask({ ...Q("combo", { a: short(p), b: short(c.p), m: card(c).m }), p: [card(c)].map((y) => ({ ...y, a: ["both+", one[1], c.p.handle] })), o: [o("comboY", ["both+", one[1], c.p.handle], { b: short(c.p) }), o("comboN", one)] });
    return add(one[1], p.handle);
  }

  async function add(lines, h) {
    const x = X(), p = await byHandle(lines[0][2] || h);
    try { for (const [id, n] of lines) await addItem(id, n); }
    catch (e) { return ask({ t: tx("addErr", { e: e.message || t("error.generic") }), o: [o("similar", ["like", h]), o("view", ["cart"])] }); }
    x.pend = null; x.sold = true;
    const n = lines.reduce((s, l) => s + l[1], 0);
    await say({ t: n > 1 ? tx("addedN", { n, m: m0(total()) }) : tx("added", { p: short(p), m: m0(total()) }) });
    return after(p);
  }

  // ---------- Complemento y cierre ----------
  async function mates(p, want) {
    const x = X(), k = kindOf(p), got = [], skip = [p.handle, ...cartHandles(), ...(x.no || [])];
    const inCart = [];
    for (const h of cartHandles()) { const c = await byHandle(h); if (c) inCart.push(kindOf(c)); }
    const g = WEAR.includes(k) ? (["Mujeres", "Hombres"].find((y) => p.tags.includes(y)) || x.me.g) : x.me.g;
    const gap = FREE - total();
    const pool = [...new Set([...(COMP[k] || []).filter((y) => !inCart.includes(y)), ...(COMP[k] || []), ...(WEAR.includes(k) ? ["acc"] : ["protein", "vit"])])].filter((y) => y !== k);
    for (const y of pool) {
      if (got.length >= want) break;
      if (inCart.includes(y) && ["protein", "creatine", "pre", "shaker"].includes(y)) continue;
      const q = { kinds: [y], g: WEAR.includes(y) ? g : undefined, size: WEAR.includes(y) && y !== "acc" ? x.me.size : null };
      if (WEAR.includes(y) && y !== "acc" && !q.size && !g) continue;
      const l = await live((await find(q)).filter((z) => !skip.includes(z.handle)).slice(0, 8), q);
      const pr = (z) => Math.min(...z.vs.map((v) => cost(v, z.p.handle)));
      // Si falta poco para el envío gratis, primero lo que lo completa sin pasarse de más.
      const fit = gap > 0 ? l.filter((z) => pr(z) >= gap && pr(z) <= gap + 500).sort((a, b) => pr(a) - pr(b))[0] : null;
      const c = fit || l[0];
      if (c) got.push(c);
    }
    return got;
  }
  async function after(p) {
    const x = X();
    x.rounds = (x.rounds || 0) + 1;
    if (x.rounds > 2) return close();
    const two = await mates(p, 2);
    if (two.length < 2) return close();
    const gap = FREE - total(), [a, b] = two.map((c) => c.p);
    x.no = [...(x.no || []), a.handle, b.handle];
    return ask({ t: tx(!FREE ? "up" : gap > 0 ? "upShip" : "upFree", { g: m0(gap), ...two2(a, b) }), p: two.map(card), o: [o("both", ["both", a.handle, b.handle]), o("upNo", ["close"])] });
  }
  async function close() {
    if (!getCurrentCart()?.lines.nodes.length) return ask({ ...Q("emptyCart"), o: MENU().slice(0, 3) });
    const gap = FREE - total(), n = welcomePercent();
    const inFlash = cartHandles().filter(off).length;
    // El descuento de primera compra no aplica a lo que va en venta relámpago.
    const w = welcomeOn() && !isSignedIn() && !welcomeDoneHere() && inFlash < cartHandles().length;
    const msg = { t: tx(FREE && gap > 0 ? "closeGap" : "close", { m: m0(total()), g: m0(gap) }) + (w && !X().tip ? tx("first", { n, x: inFlash ? tx("firstX") : "" }) : ""),
      o: [o("pay", ["pay"]), o("view", ["cart"]), ...(w ? [o("signin", ["signin"], { n })] : []), o("keep", ["keep"])] };
    if (w) X().tip = 1; // el aviso del descuento se dice una vez por plática; el botón se queda
    return ask(msg);
  }

  async function offers() {
    const x = X(), d = await Flash.getFlashSale();
    x.seen = [];
    if (d.items.length >= 2 && !x.flash) {
      x.flash = 1; x.q = { only: d.items.map((p) => p.handle) };
      return offer("pairFlash");
    }
    return ask({ ...Q("offWhich"), o: [o("supp", ["new", { d: "supp", sale: 1 }]), o("wear", ["new", { d: "wear", sale: 1 }])] });
  }

  // ---------- Preguntas frecuentes ----------
  const L = CONFIG.location || {}, R = CONFIG.rewards || {}, ig = CONFIG.social?.instagram, fb = CONFIG.social?.facebook;
  const IG = ig ? { l: tx("lIG"), h: ig } : null;
  const MAP = { l: tx("lMap"), h: L.mapsUrl || `https://www.google.com/maps/dir/?api=1&destination=${L.lat},${L.lng}` };
  const ACCT = { l: tx("lAcct"), h: "/cuenta.html" };
  const FAQ = {
    ship: () => [tx("a_ship", { free: m0(FREE) })],
    pay: () => [tx("a_pay")],
    loc: () => { const h = L.hours?.[lang] || []; return [`${tx("a_loc", { addr: `${L.address}, ${L.area}`.replace(/\.$/, "") })} ${h.length ? tx("a_hours", { h: h.join("\n") }) : tx("a_noHours")}`, MAP, IG]; },
    orig: () => [tx("a_orig")], ret: () => [tx("a_ret"), IG], inv: () => [tx("a_inv"), IG], track: () => [tx("a_track"), ACCT],
    disc: () => [tx("a_disc", { free: m0(FREE), per: m0(Math.round(1 / (R.pointsPerUnit || 0.1))), pts: R.redeemPoints, val: m0(R.redeemValue || 0), w: welcomeOn() ? tx("a_discW", { n: welcomePercent() }) : "", f: Flash.flashOff ? tx("a_discF") : "" }), { l: tx("lRew"), h: "/recompensas.html" }],
    acct: () => [tx("a_acct"), ACCT], human: () => [tx("a_human"), IG, fb ? { l: tx("lFB"), h: fb } : null], whole: () => [tx("a_whole"), IG],
    health: () => [tx("a_health"), IG], use: () => [tx("a_use")], caf: () => [tx("a_caf")], creat: () => [tx("a_creat")], prot: () => [tx("a_prot")], pre: () => [tx("a_pre")],
    sizeg: () => [tx("a_sizeg"), IG], who: () => [tx("a_who", { name: C.name }), IG], thanks: () => [tx("a_thanks")], bye: () => [tx("a_bye")],
  };
  const WHAT = /\b(que es|para que|sirve|diferencia|beneficio|what is|what does|what s|difference|benefit)/;
  const RULES = [ // orden = prioridad
    ["health", /embaraz|lactancia|amamant|diabet|hipertens|presion alta|cardiac|corazon|rinon|higado|medicament|anticoagul|alergi|menor de edad|mi hij[oa]\b|\bnino|\b1[0-7] anos\b|pregnan|breastfeed|heart condition|blood pressure|kidney|medication|allerg|\bmy (son|daughter|kid)/],
    ["creat", (n) => WHAT.test(n) && /creatin/.test(n)], ["pre", (n) => WHAT.test(n) && /pre ?(entren|workout)/.test(n)], ["prot", (n) => WHAT.test(n) && /protein|whey|aislad|isolate/.test(n)],
    ["use", /como (se |me |lo |la )?(tom|us|prepar)|cuand[oa]s? (se |me |lo |la )?tom|dosis|cuantas (tomas|capsulas|cucharadas)|how (do i|to) (take|use)|dosage|efectos secundarios|side effect/],
    ["caf", /cafeina|caffeine|estimulante|stimulant/],
    ["track", /(donde|como va|estado|rastre|segui|status|track|where).*(pedido|orden|paquete|compra|guia|order|package)|rastre|numero de guia|mi pedido|my order|tracking/],
    ["ret", /devoluci|devolver|\bcambios?\b|cambiar (la |de )?(talla|producto|pieza)|garantia|reembols|refund|return|exchange|warranty/],
    ["inv", /factur|\brfc\b|\bcfdi\b|invoice/],
    ["ship", /envi[oa]|entrega|paqueteri|cuant[oa]s? (dias |tiempo )?(se )?tarda|cuantos dias|cuando (me )?llega|domicilio|shipping|delivery|deliver\b|\bship\b/],
    ["pay", /(forma|metodo|manera)s? de pago|como (puedo )?pag|puedo pagar|aceptan|tarjeta|mercado ?pago|paypal|oxxo|transferencia|efectivo|meses|payment|pay with|credit card|apple pay/],
    ["loc", /donde (estan|se ubican|queda|es la tienda)|ubicaci|direccion|sucursal|tienda fisica|local\b|horario|que hora|abren|abierto|cierran|location|address|where are you|hours|open today/],
    ["orig", /original|autentic|pirata|clon|falso|replica|authentic|genuine|fake|legit/],
    ["whole", /mayoreo|revend|distribuidor|wholesale/],
    ["disc", /descuento|cupon|acumul|combinar? (promo|ofert)|relampago.*(aplica|junta)|(aplica|junta).*relampago|codigo|puntos|recompensa|promocion|discount|coupon|promo\b|points|rewards/],
    ["acct", /contrasena|mi cuenta|crear cuenta|iniciar sesion|registr|password|my account|sign in|log in/],
    ["sizeg", /guia de tallas|tabla de tallas|medidas|que talla (soy|me queda)|como (vienen|quedan)|size (guide|chart)|run small|measurements/],
    ["human", /humano|una persona|asesor real|alguien real|whats ?app|telefono|contacto|instagram|facebook|hablar con|queja|human|real person|contact|phone|complain/],
    ["who", /eres (un )?(robot|bot|humano|real|ia)|quien eres|como te llamas|are you (a )?(bot|robot|human|real|ai)|who are you|your name/],
    ["thanks", /^(muchas )?gracias|^(thanks|thank you|thx)/], ["bye", /^(adios|bye|hasta luego|nos vemos|goodbye)/],
  ];
  // Contesta y regresa a la venta en el punto donde iba.
  async function faq(k) {
    const [text, ...ks] = FAQ[k](), b = X().back;
    const [h1, h2] = b?.h || [];
    let q = "", opts;
    // Si mencionó embarazo, medicamentos, etc., ya no se le empujan suplementos en esta plática.
    if (k === "health") { X().care = 1; X().back = X().q = X().pend = null; }
    if (k === "health" || (X().care && ["creat", "prot", "pre", "use", "caf"].includes(k))) opts = [o("fHuman", ["faq", "human"]), o("wear", ["new", { d: "wear" }])];
    else if (h2 && !X().pend) { const [p1, p2] = [await byHandle(h1), await byHandle(h2)]; const s = two2(p1, p2); q = tx("lPick", s); opts = [{ l: s.a, a: ["pick", h1] }, { l: s.b, a: ["pick", h2] }, ...b.o.slice(0, 1)]; }
    else if (b?.o && !b.o.some((y) => y.a[0] === "faqs")) { q = b.r ? tx(b.r[0], b.r[1] || {}) : b.t; opts = b.o; }
    else { q = tx("next"); opts = k === "creat" ? [o("gStrength", ["new", { kinds: ["creatine"] }]), o("supp", ["new", { d: "supp" }])] : MENU(); }
    if (k === "bye") { q = ""; opts = []; }
    return say({ f: 1, t: q ? `${text}\n${q}` : text, k: (ks.includes(IG) || !ig ? ks : [...ks, { l: tx("lFollow"), h: ig }]).filter(Boolean), o: opts });
  }

  // Reacción corta a lo que acaba de contestar, antes de la siguiente pregunta.
  const GOAL = { protein: "ackMuscle", creatine: "ackStrength", energy: "ackEnergy", burn: "ackBurn", amino: "ackRecover", health: "ackHealth", eats: "ackSnack" };
  const ackOf = (s) => s.size ? tx("ackSize", { s: s.size }) : s.g ? tx(s.g === "Mujeres" ? "ackWomen" : "ackMen") : GOAL[s.kinds?.[0]] ? tx(GOAL[s.kinds[0]])
    : s.kinds && Math.random() < 0.6 ? tx("ackWear") : ""; // a veces nada: nadie contesta siempre igual
  // ---------- Acciones de los botones ----------
  const ACT = {
    menu: () => { const x = X(); x.q = null; x.seen = []; x.pend = null; return ask({ ...Q("keepQ"), o: MENU() }); },
    new: (q) => { const x = X(); x.pend = null; x.seen = []; x.q = { ...q }; if (q.d !== "supp") { x.q.g ||= x.me.g; if (x.q.size === undefined && x.me.size) x.q.size = x.me.size; } return next(); },
    set: (s) => { const x = X(); x.q = { ...(x.q || {}), ...s }; x.seen = []; if (s.g) x.me.g = s.g; if (s.kinds?.[0] === "acc") x.q.size = null; if (s.size) x.me.size = s.size; x.ack = ackOf(s); return next(); },
    loose: () => { const x = X(); Object.assign(x.q, { size: null, max: undefined, iso: null }); x.seen = []; return offer(); },
    more: () => offer(), offers, close,
    like: async (h) => { const x = X(), p = await byHandle(h); if (!p) return ACT.menu(); x.pend = null; x.seen = [...new Set([...x.seen, h])]; const k = kindOf(p); x.q = { kinds: [k], g: ["Mujeres", "Hombres"].find((g) => p.tags.includes(g)), size: WEAR.includes(k) ? x.me.size || null : null, iso: null }; return offer(); },
    pick: (h) => pick(h), both: (a, b) => pick(a, [b]), "both+": (lines, h) => pick(h, [], lines),
    opt: (n, v) => { const P = X().pend; if (!P) return ACT.menu(); P.sel[n] = v; return choose(); },
    add, faq,
    faqs: () => say({ t: tx("faqQ"), o: [["fShip", "ship"], ["fPay", "pay"], ["fTrack", "track"], ["fDisc", "disc"], ["fOrig", "orig"], ["fLoc", "loc"], ["fRet", "ret"], ["fHuman", "human"]].map(([l, k]) => o(l, ["faq", k])) }),
    keep: () => { X().rounds = 1; return ACT.menu(); },
    cart: async () => { if (!getCurrentCart()?.lines.nodes.length) return close(); await say({ t: tx("opened"), o: [o("pay", ["pay"]), o("keep", ["keep"])] }); openCart(); return "cart"; },
    pay: async () => { if (!getCurrentCart()?.lines.nodes.length) return close(); await say({ t: tx("going"), o: [o("view", ["cart"]), o("keep", ["keep"])] }); if (await goToCheckout() === false) { openCart(); return "cart"; } },
    signin: () => signIn(location.pathname + location.search),
    catalog: () => { location.href = "/catalogo.html"; },
    start: () => hello(),
  };

  // ---------- Texto libre ----------
  const KW = [ // palabra → tipo de producto
    [["creatine"], /creatin/], [["pre"], /pre ?entren|pre ?workout|\bpreworkout|\bpre\b/], [["drink"], /bebida|lata|energy drink|energizante|\bdrinks?\b/],
    [["snack"], /barrit|barras?\b|snack|protein bar/], [["protein"], /protein|\bwhey\b|\biso\b|masa muscular|ganar musculo|build muscle/], [["amino"], /amino|bcaa|\beaa|glutamin|recuper|recovery/],
    [["burn"], /quemador|quemar|bajar de peso|adelgaz|definir|definicion|carnitin|fat burner|lose weight|get lean/], [["omega"], /omega|colageno|collagen/], [["vit"], /vitamin|mineral|magnesi|zinc|inmun|multivit/],
    [["energy"], /\benergia\b|\benergy\b/], [["creatine"], /\bfuerza\b|strength/],
    [["shaker"], /shaker|\bvaso|botella|termo|bottle/], [["leg"], /leggin|\blicra|\bmallas?\b/], [["jog"], /jogger|pantalon|\bpants?\b|sweat ?pants/], [["short"], /\bshorts?\b/],
    [["hood"], /hoodie|sudadera/], [["comp"], /compres/], [["tank"], /\btanks?\b|sin mangas|stringer|tirantes|sleeveless/], [["top"], /\btops?\b|\bbras?\b/], [["jersey"], /jersey/], [["tee"], /oversize|playera|camis|\btees?\b|t shirt/],
    [["acc"], /accesori|gorra|mochila|cadena|collar|pulsera|calceta|calcetin|boxer|accessor|\bcaps?\b|\bhats?\b|backpack|necklace|bracelet|socks/],
  ];
  const LOOK = { gorra: "cap hat hats snapback", mochila: "backpack backpacks bag", cadena: "chain", collar: "necklace pendant collar", pulsera: "bracelet", calcet: "socks sock", boxer: "boxer brief", cintur: "belt", rodill: "knee sleeves" };
  function parse(raw) {
    const n = norm(raw), out = {};
    const hit = KW.find(([, re]) => re.test(n));
    if (hit) out.kinds = hit[0];
    else if (/suplement|supplement/.test(n)) out.d = "supp";
    else if (/\bropa\b|apparel|clothes|outfit|conjunto/.test(n)) out.d = "wear";
    if (/\b(mujer|mujeres|dama|novia|esposa|chava|ella|women|woman|girlfriend|wife|her)\b/.test(n)) out.g = "Mujeres";
    else if (/\b(hombre|hombres|caballero|novio|esposo|chavo|men|man|boyfriend|husband|him)\b/.test(n)) out.g = "Hombres";
    const inWear = out.kinds?.some((k) => WEAR.includes(k)) || out.d === "wear" || X().q?.d === "wear" || X().q?.kinds?.some((k) => WEAR.includes(k));
    const s = n.match(/\b(?:talla|size) (?:la |es |soy )?(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl|chica|mediana|grande)\b/) || (inWear && n.match(/\b(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl|chica|mediana|grande)$|^(?:soy )?(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl|chica|mediana|grande)\b/));
    if (s) { const z = s[1] || s[2]; out.size = { chica: "S", mediana: "M", grande: "L" }[z] || normSize(z)[0]; }
    const pr = raw.replace(/(\d)[,](\d{3})/g, "$1$2").match(/(?:menos de|hasta|m[aá]ximo|no m[aá]s de|presupuesto(?: de| es)?|tengo|traigo|under|less than|up to|max|budget(?: of| is)?)\s*(?:de\s*)?\$?\s*(\d{2,5})/i);
    if (pr) out.max = Number(pr[1]);
    if (/aislad|isolate|\biso\b/.test(n)) { out.iso = true; out.kinds ||= ["protein"]; } else if (/whey clasic|classic whey|concentrad/.test(n)) out.iso = false;
    const b = allConfiguredBrands().find((y) => [y.name, ...(y.aliases || [])].some((a) => (y.strict && lang === "en" ? new RegExp(`\\b${esc(a)}\\b`).test(raw) : ` ${n} `.includes(` ${norm(a)} `))));
    if (b) out.brand = b.name;
    return { n, out };
  }

  async function free(raw) {
    const x = X(), last = [...S.log].reverse().find((y) => y.w === "b"), opts = last?.o || [], cards = last?.p || (last?.f && x.back?.h?.map((h) => ({ h }))) || [];
    const { n, out } = parse(raw);
    if (!n) return ask({ t: tx("next"), o: MENU() });
    const run = (a) => (a ? act(a) : null);

    // 1. ¿Está contestando la última pregunta?
    const exact = opts.find((y) => norm(y.l) === n);
    if (exact) return run(exact.a);
    const rule = RULES.find(([, re]) => (typeof re === "function" ? re(n) : re.test(n)));
    if (rule?.[0] === "health") return faq("health");
    if (n.split(" ").length <= 5 && !rule) {
      if (/\b(las|los) dos\b|\bambos\b|\bambas\b|\bboth\b/.test(n)) { const a = opts.find((y) => /^both|^add$/.test(y.a[0]) && (y.a[0] !== "add" || y.a[1].length > 1)); if (a) return run(a.a); }
      if (cards.length > 1) {
        if (/\b(primer[oa]?|first|1)\b/.test(n)) return pick(cards[0].h);
        if (/\b(segund[oa]|second|2|otra|otro)\b/.test(n) && !/ver|show/.test(n)) return pick(cards[1].h);
        if (/barat|economic|cheap/.test(n)) { const l = await Promise.all(cards.map((c) => byHandle(c.h))); return pick(l.sort((a, b) => a.priceRange.minVariantPrice.amount - b.priceRange.minVariantPrice.amount)[0].handle); }
      } else if (cards.length === 1 && /^(si|ese|esa|dale|va|ok|yes|sure|that one|1)\b/.test(n)) return pick(cards[0].h);
      const num = n.match(/^(?:van |quiero |dame |solo |just )?(\d)$/)?.[1];
      const byNum = num && opts.find((y) => new RegExp(`\\b${num}\\b`).test(y.l));
      if (byNum) return run(byNum.a);
      const part = n.length > 2 && !out.brand && opts.find((y) => { const l = norm(y.l); return l.includes(n) || (l.length > 3 && ` ${n} `.includes(` ${l} `)); });
      if (part) return run(part.a);
      if (/^(ya |quiero )?(pag|checkout|check out|terminar|finalizar|pay)/.test(n)) return close();
      if (/carrito|\bcart\b/.test(n)) return ACT.cart();
      if (/^(no|nel|asi esta bien|nada mas|ya no|no gracias|nope|i m good|no thanks)$/.test(n)) return x.sold ? close() : ACT.menu();
      if (/^(si|va|dale|ok|claro|sale|yes|yeah|sure)$/.test(n)) return cards.length > 1 ? say({ t: tx("yes1"), o: opts }) : opts[0] ? run(opts[0].a) : ACT.menu();
      if (/^(hola|buenas|que onda|que tal|buen(os|as)? (dias?|tardes|noches)|hi|hello|hey)\b/.test(n) && !out.kinds && !out.brand && !out.d) return ask({ t: tx("next"), o: MENU() });
      if (/\b(oferta|ofertas|rebaja|rebajas|deals?|sale|relampago)\b/.test(n) && !out.kinds) return offers();
      if (/\b(otra|otras|otro|otros|mas opciones|more|others)\b/.test(n) && x.q) return offer();
    }

    // 2. Pregunta frecuente (si además nombra un producto al pedirlo, gana el producto)
    const wants = /\b(quiero|busco|necesito|dame|recomiend|recomienda|tienen|tienes|hay|venden|want|need|looking|recommend|do you have|sell)\b/.test(n) && (out.kinds || out.brand);
    if (rule && !(wants && ["ship", "disc", "orig", "caf"].includes(rule[0]))) return faq(rule[0]);

    // 3. Producto: lo que ya me dijo (sexo, talla) se conserva
    const was = x.q?.g || x.me.g;
    if (out.g && was && out.g !== was && !out.size) delete x.me.size; // es para otra persona: su talla no es la misma
    if (out.g) x.me.g = out.g;
    if (out.size) x.me.size = out.size;
    const ws = words(raw).filter((w) => !/^\d{1,5}$/.test(w) || w.length > 2 && !out.max);
    if (out.kinds || out.brand || out.d) {
      x.ack = Math.random() < 0.7 ? tx("heard") : "";
      const wear = out.d === "wear" || out.kinds?.some((k) => WEAR.includes(k));
      const extra = Object.entries(LOOK).filter(([k]) => n.includes(k)).flatMap(([, v]) => v.split(" "));
      const q = { ...out, g: wear ? out.g || x.me.g : out.g };
      if (wear && (out.size || x.me.size)) q.size = out.size || x.me.size;
      x.seen = []; x.pend = null; x.q = q;
      if (extra.length) { q.ws = extra; q.only = (await find({ ws: extra })).map((p) => p.handle); if (!q.only.length) delete q.only; return offer(); }
      if (out.kinds && !["energy"].includes(out.kinds[0])) { // "creatina nutrex 1 kg": lo escrito ordena los resultados
        const names = ws.filter((w) => !KW.some(([, re]) => re.test(w)) && !/aislad|isolate|menos|hasta|presupuesto|recomiend|mejor|buen|novi|espos|under|budget|best|good/.test(w));
        const hits = names.length && (await find({ kinds: out.kinds, ws: names }))[0];
        if (hits && (await find({ ws: names })).some((p) => p.handle === hits.handle)) { q.ws = names; return offer(); }
      }
      return next();
    }
    if ((out.size || out.max || out.g) && x.q && ws.length < 3) return ACT.set({ ...(out.size && { size: out.size }), ...(out.max && { max: out.max }), ...(out.g && { g: out.g }), only: undefined });
    if (out.max && !x.q) { x.q = { max: out.max }; return ask({ ...Q("maxWhich", { m: m0(out.max) }), o: [o("supp", ["new", { d: "supp", max: out.max, sale: 0 }]), o("wear", ["new", { d: "wear", max: out.max }])] }); }
    if (ws.length) {
      const q = { ws };
      if ((await find(q)).length) { x.seen = []; x.pend = null; x.q = q; return offer(); }
    }
    return say({ t: tx("notFound", { q: raw.slice(0, 40) }), k: IG ? [IG] : [], o: [o("guide", ["menu"]), o("fHuman", ["faq", "human"])] });
  }

  async function act([k, ...args]) { return ACT[k]?.(...args); }

  // Saludo según la hora de Monterrey.
  const me = () => { const h = +new Intl.DateTimeFormat("en-US", { timeZone: "America/Monterrey", hour: "2-digit", hourCycle: "h23" }).format(); return { name: C.name, g: tx(h >= 5 && h < 12 ? "gM" : h >= 12 && h < 19 ? "gT" : "gN") }; };
  const meet = () => { X().ack = tx("meet", me()); };
  async function hello() {
    const h = document.body.dataset.page === "product" && new URLSearchParams(location.search).get("handle");
    const p = h && await byHandle(h).catch(() => null);
    if (p?.availableForSale) { X().seen = [h]; return ask({ t: tx("hiProduct", { ...me(), p: short(p) }), o: [o("addIt", ["pick", h]), o("similar", ["like", h]), o("doubt", ["faqs"])] }); }
    return ask({ t: tx("hi", me()), o: MENU() });
  }

  const guard = (fn) => async (v) => {
    try { await Flash.getFlashSale(); return await fn(v); }
    catch (e) { console.warn("chat:", e); return say({ t: tx("err"), o: [{ l: tx("retry"), a: Array.isArray(v) ? v : ["menu"] }, o("catalog", ["catalog"])] }); }
  };
  return { act: guard(act), free: guard(free), hello: guard(hello), meet };
}
