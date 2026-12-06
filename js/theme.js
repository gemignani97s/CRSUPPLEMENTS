// Se carga en <head> (sin "module") para poner el tema antes de pintar y evitar el destello claro/oscuro.
// Debe coincidir con CONFIG.defaultTheme. La preferencia del cliente se guarda en localStorage.
(function () {
  var DEFAULT = "dark", t = null;
  try { t = localStorage.getItem("theme"); } catch (e) { /* sin almacenamiento */ }
  document.documentElement.dataset.theme = t === "light" || t === "dark" ? t : DEFAULT;
})();
