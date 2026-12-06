// localStorage puede lanzar error (Safari modo privado, cookies bloqueadas). Estas funciones nunca fallan.
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento: se ignora */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* idem */ } },
};
