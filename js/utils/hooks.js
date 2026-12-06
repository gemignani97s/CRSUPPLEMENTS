// Bus de eventos simple: las integraciones escuchan, el core emite.
const map = {};
export const on = (evt, fn) => (map[evt] ||= []).push(fn);
export const emit = (evt, data) => (map[evt] || []).forEach((fn) => fn(data));
