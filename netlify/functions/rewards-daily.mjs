// CR Rewards: tarea diaria (Netlify Scheduled Function, 1:00 a. m. hora del centro de México).
//  - Cumpleaños: +200 puntos el día del cumpleaños (metacampo loyalty.birthday), una vez al año.
//  - Caducidad: si un cliente con puntos no compra en 365 días, su saldo vuelve a 0 (REWARDS_EXPIRE=off lo apaga).
//  - Repasa los reembolsos recientes y cuadra sus puntos.
//  - Revisa que los webhooks sigan registrados.
import { NS, RULES, adminQuery, addPoints, ensureWebhooks, settleRecentRefunds } from "../lib/shopify.mjs";

const EXPIRE = (process.env.REWARDS_EXPIRE || "on") !== "off";
const TZ = "America/Mexico_City";

const LIST = `query L($after: String) { customers(first: 100, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { id createdAt lastOrder { processedAt }
    points: metafield(namespace: "${NS}", key: "points") { value }
    birthday: metafield(namespace: "${NS}", key: "birthday") { value }
    year: metafield(namespace: "${NS}", key: "birthday_year") { value } } } }`;

export default async () => {
  if (process.env.URL) await ensureWebhooks(process.env.URL).catch((e) => console.warn("webhooks", e));
  const refunds = await settleRecentRefunds().catch((e) => { console.warn("reembolsos", e); return 0; });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const year = today.slice(0, 4), md = today.slice(5);
  const yearAgo = Date.now() - 365 * 864e5;
  let after = null, birthdays = 0, expired = 0;

  do {
    const { customers } = await adminQuery(LIST, { after });
    for (const c of customers.nodes) {
      const pts = Number(c.points?.value || 0);
      try {
        if (RULES.birthdayBonus && c.birthday?.value?.slice(5) === md && c.year?.value !== year) {
          await addPoints(c.id, { type: "birthday", year, points: RULES.birthdayBonus },
            (h) => h.some((x) => x.type === "birthday" && x.year === year),
            [{ ownerId: c.id, namespace: NS, key: "birthday_year", type: "single_line_text_field", value: year }]);
          birthdays++;
        } else if (EXPIRE && pts > 0 && Date.parse(c.lastOrder?.processedAt || c.createdAt) < yearAgo) {
          await addPoints(c.id, { type: "expired", points: -pts });
          expired++;
        }
      } catch (e) { console.warn(c.id, e); }
    }
    after = customers.pageInfo.hasNextPage ? customers.pageInfo.endCursor : null;
  } while (after);

  console.log(`CR Rewards ${today}: ${birthdays} cumpleaños, ${expired} saldos vencidos, ${refunds} reembolsos cuadrados`);
};

export const config = { schedule: "0 7 * * *" };
