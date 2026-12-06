export const CONFIG = {
  brand: "CR Supplements",
  // Puedes cambiarlo por una ruta local (p. ej. "assets/img/logo.png"); si usas un dominio externo, debe estar en img-src del CSP.
  logo: "https://assets.zyrosite.com/cdn-cgi/image/format=auto,w=375,fit=crop/yi6qI1tlrr4eu9xp/mesa-de-trabajo-11-4x-8-4s4AZrwMWMpXUcbo.png",
  shop: "8k2p6g-v1.myshopify.com",       // sin https:// ni "/" final
  token: "f009f607d1f8152ecd5af0c6001d0e1c", // público: solo lectura y carrito
  apiVersion: "2025-10",                // revisa la versión estable en shopify.dev
  pageSize: 24,

  // Idiomas y monedas. "api" es el código que entiende Shopify en @inContext.
  defaultLanguage: "es",
  languages: [
    { code: "es", label: "Español", api: "ES", locale: "es-MX" },
    { code: "en", label: "English", api: "EN", locale: "en-US" },
  ],
  // La moneda en Shopify depende del país (Markets). Cada país aquí = una moneda.
  defaultCountry: "MX",
  countries: [
    { code: "MX", currency: "MXN" },
    { code: "US", currency: "USD" },
  ],
  // Ponlo en false si en Shopify aún no hay mercado/moneda USD (se mostraría MXN aunque se elija USD).
  currencySelector: false,
};
