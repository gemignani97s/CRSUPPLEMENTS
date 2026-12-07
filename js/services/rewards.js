// Programa de recompensas: reglas en CONFIG.rewards. Aquí solo se calculan y muestran los puntos;
// el saldo real de cada cliente lo lleva la app de lealtad instalada en Shopify (deben coincidir las reglas).
import { CONFIG } from "../config.js";

const R = CONFIG.rewards || {};
export const rewardsOn = () => !!R.enabled;
// Puntos que gana una compra de "amount" (en la moneda de la tienda). Se redondea hacia abajo.
export const pointsFor = (amount) => (rewardsOn() ? Math.floor(Number(amount || 0) * (R.pointsPerUnit || 0)) : 0);
// Valor en dinero de "points" al canjearlos.
export const valueOf = (points) => (points / (R.redeemPoints || 1)) * (R.redeemValue || 0);
export const rules = R;
