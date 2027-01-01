export const CONFIG = {
  brand: "CR Supplements",
  // Puedes cambiarlo por una ruta local (p. ej. "assets/img/logo.png"); si usas un dominio externo, debe estar en img-src del CSP.
  logo: "img/logo-400.webp", // versión ligera; el original es img/logo.png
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

  // Tema por defecto ("dark" o "light"). El cliente puede cambiarlo con el botón del header.
  defaultTheme: "dark",

  // Novedades (home): si en Shopify existe una colección con este handle, se muestran sus productos en el orden
  // que tengan ahí (para elegirlos a mano). Si no existe o está vacía, se muestran los productos creados más recientemente.
  newArrivalsCollection: "novedades",

  // Novedades por sexo (home): colecciones manuales de Shopify, una pestaña cada una (en el orden de la colección).
  newArrivalsTabs: [
    { key: "women", collection: "novedades-mujer" },
    { key: "men", collection: "novedades-hombre" },
  ],

  // ---------- Ventas relámpago ----------
  // Colección MANUAL de Shopify: los productos que agregues ahí (en el orden que les des) salen en la sección del inicio,
  // en la burbuja de flama y en el filtro de "Compra rápida". Colección vacía = todo se oculta solo.
  // Cuenta regresiva: escribe la fecha de fin en la descripción de la colección en Shopify, p. ej. "Termina: 2026-12-24 23:59"
  // (hora de Monterrey), o ponla aquí en endsAt ("2026-12-24T23:59:00-06:00"). Sin fecha = "Por tiempo limitado".
  flashSale: { collection: "ventas-relampago", endsAt: "", perDay: 3, pool: 12, percent: 15 }, // percent: igual al descuento automático "Venta relámpago 15%" de Shopify // perDay: productos por día; pool: de los N más vendidos de la colección

  // Hero (portada): productos de la colección Best Seller con foto recortada sin fondo (assets/img/hero/*.webp).
  // Si un producto se agota o no existe, se omite. Para cambiarlos: pon el handle y su imagen sin fondo.
  // heroCollection: colección manual de Shopify que manda en la portada (se edita en inventario.html > Colecciones > Portada).
  // Si no existe o está vacía, se usa esta lista fija.
  heroCollection: "portada",
  hero: [
    { handle: "power-t-shirt-oversized-fit-gymshark", img: "/assets/img/hero/power-t-shirt-oversized-fit-gymshark.webp" },
    { handle: "mutant-whey", img: "/assets/img/hero/mutant-whey.webp" },
    { handle: "everyday-seamless-leggings-gymshark", img: "/assets/img/hero/everyday-seamless-leggings-gymshark.webp" },
    { handle: "c-1000-now", img: "/assets/img/hero/c-1000-now.webp" },
    { handle: "creatina-monohidratada-gat", img: "/assets/img/hero/creatina-monohidratada-gat.webp" },
  ],

  // Escenario "Los más vendidos, bajo la luz" (home).
  // models: modelos 3D (.glb) propios por handle de producto. Si el producto ya tiene un 3D subido en Shopify, se usa ese.
  // pin: productos que siempre salen primero en el escenario (el resto son los más vendidos). Máximo 3 en total.
  studio: {
    models: {
      "pre-entreno-legend-ghost": "/assets/3d/ghost-legend.glb",
      "iso-100-dymatize": "/assets/3d/iso-100-dymatize.glb",
      "creatine-monohydrate-nutrex": "/assets/3d/nutrex-creatine.glb",
    },
    pin: ["pre-entreno-legend-ghost", "iso-100-dymatize", "creatine-monohydrate-nutrex"],
  },

  // ---------- Reels en "Marcas que manejamos" (inicio) ----------
  // Videos verticales (9:16) en assets/video/web/, sin audio (siempre se reproducen en silencio). El segundo va al centro.
  // brand: nombre de la marca (el video lleva a sus productos). poster: imagen mientras carga.
  reels: [
    { src: "/assets/video/web/batman-youngla-video.mp4", poster: "/assets/video/web/batman-youngla-video.jpg", brand: "YoungLA" },
    { src: "/assets/video/web/gymshark-video.mp4", poster: "/assets/video/web/gymshark-video.jpg", brand: "Gymshark" },
    { src: "/assets/video/web/youngla-demoslayer-video.mp4", poster: "/assets/video/web/youngla-demoslayer-video.jpg", brand: "YoungLA" },
  ],

  // ---------- "Encuéntranos" (inicio): ubicación del local en el mapa ----------
  // lat / lng: en Google Maps haz clic derecho sobre el local y copia los dos números (p. ej. 25.6866, -100.3161).
  // mapsUrl: link de "Compartir" del local en Google Maps (opcional; si está vacío, "Cómo llegar" usa lat/lng).
  // hours: horario (una línea por renglón). phone: teléfono (opcional).
  location: {
    name: "CR Supplements",
    address: "Av. Simón Bolívar 1985, Mitras Centro",
    area: "64460 Monterrey, N.L.",
    lat: 25.7008219, lng: -100.3427911,
    mapsUrl: "",
    hours: {
      es: ["Lunes a viernes: 11:30 a.m. a 7 p.m.", "Sábado: 12 a 5 p.m.", "Domingo: cerrado"],
      en: ["Monday to Friday: 11:30 a.m. to 7 p.m.", "Saturday: 12 to 5 p.m.", "Sunday: closed"],
    },
    phone: "",
  },

  // Redes sociales (pie de página). Deja vacío el link de la que no uses.
  social: {
    instagram: "https://www.instagram.com/cr.supplements_mty/",
    facebook: "https://www.facebook.com/profile.php?id=61569528851578",
  },

  // Cuenta de cliente: página de inicio de sesión de Shopify (cuentas de cliente nuevas).
  // Ahí se activan Google/Facebook (Configuración > Cuentas de cliente) y la base para un programa de puntos.
  // Si conectas un dominio propio, cámbialo por https://TU-DOMINIO/account
  accountUrl: "https://8k2p6g-v1.myshopify.com/account",

  // ---------- Página "Mi cuenta" (cuenta.html) ----------
  // Para que el cliente vea sus datos, pedidos y puntos DENTRO de esta tienda:
  // Shopify > canal de ventas "Headless" > tu storefront > Customer Account API > Configuración:
  //   Tipo de cliente: Público · URI de devolución de llamada: https://TU-DOMINIO/cuenta.html
  //   Orígenes de JavaScript: https://TU-DOMINIO · URI de cierre de sesión: https://TU-DOMINIO/
  // y pega aquí el "ID de cliente". Vacío = el botón de cuenta abre la cuenta alojada de Shopify (accountUrl).
  customerAccount: { clientId: "c1fa715c-44af-42de-afcb-2178cbf34907" },

  // Saldo de puntos: "metafield" = programa propio CR Rewards activo (ver js/services/loyalty.js y netlify/functions). "none" = solo estimados.
  loyalty: { provider: "metafield", metafield: { namespace: "loyalty", key: "points" }, redeemUrl: "/api/rewards/redeem" },

  // ---------- Programa de recompensas (puntos por compra) ----------
  // Si cambias estas reglas, cambia también RULES en netlify/lib/shopify.mjs (o sus variables de entorno en Netlify).
  // Con estos: 1 punto por cada $10 gastados; 100 puntos = $50 de descuento (equivale a 5% de regreso).
  rewards: {
    enabled: true,
    pointsPerUnit: 0.1,   // puntos por cada $1 (0.1 = 1 punto por cada $10)
    redeemPoints: 100,    // cada tantos puntos...
    redeemValue: 50,      // ...valen esta cantidad de descuento
    signupBonus: 100,     // puntos de regalo con la primera compra pagada
    birthdayBonus: 200,   // puntos en su cumpleaños
  },

  // ---------- 10% de bienvenida en la primera compra ----------
  // Anuncio al abrir la página + cupón personal en "Mi cuenta" que el carrito aplica solo al pagar.
  // El % real lo decide la función de Netlify (WELCOME_PERCENT, 10 por defecto): si lo cambias, cambia los dos.
  // enabled: false = no sale el anuncio · snoozeDays: días sin volver a mostrarlo si lo cierran · delayMs: espera al abrir.
  welcome: { enabled: true, percent: 10, url: "/api/welcome", snoozeDays: 3, delayMs: 1200 },

  // ---------- Chat de ventas ----------
  // Asistente que guía la compra y contesta dudas (js/chat/, textos en js/chat/texts.js). Sin IA ni costo mensual.
  // name: apodo del bot · freeShippingFrom: compra mínima del envío gratis (debe coincidir con el descuento automático de Shopify;
  // 0 = no lo menciona) · tipMs: cuánto tarda en salir el mensaje flotante · enabled: false = se oculta todo.
  chat: { enabled: true, name: "Spotter", freeShippingFrom: 1599, tipMs: 2500 },

  // ---------- Página "Sobre nosotros" (nosotros.html) ----------
  // photos: fotos propias (Bel Cast, tienda, equipo). Ponlas en assets/img/nosotros/ y escribe aquí sus rutas.
  //   Mientras esté vacío, se usan fotos de productos de las marcas de la tienda.
  // stats: cifras del negocio.
  about: {
    photos: [],
    stats: [
      { value: 1000, suffix: "+", label: { es: "Clientes satisfechos", en: "Happy customers" } },
      { value: 5, suffix: "+", label: { es: "Años de experiencia", en: "Years of experience" } },
    ],
    // Marcas destacadas en el texto de "Nuestras marcas".
    highlightBrands: ["YoungLA", "RGMNT", "DFYNE", "Dymatize", "Nutrex", "NOW"],
  },

  // Fotos de las tarjetas "Ver todo el catálogo" y "Ver todas las marcas" del menú.
  // Vacío = se usan fotos de productos (catálogo) y los logos de las marcas. Puedes poner una ruta local, p. ej. "assets/img/menu-catalogo.jpg".
  menuImages: { catalog: "", brands: "" },

  // ---------- Menú "Productos" ----------
  // Cada enlace filtra el catálogo por etiqueta (tags) o colección de Shopify.
  // Varias etiquetas = el producto debe tenerlas todas (p. ej. Hombres + Joggers).
  productMenu: [
    { title: { es: "Suplementos", en: "Supplements" }, all: { tags: ["Suplementos"] }, links: [
      { es: "Proteínas", en: "Protein", tags: ["Proteínas"] },
      { es: "Creatinas", en: "Creatine", tags: ["Creatinas"] },
      { es: "Pre entrenadores", en: "Pre-workout", tags: ["Pre Entrenadores"] },
      { es: "Bebidas", en: "Drinks", tags: ["Bebidas"] },
    ] },
    { title: { es: "Hombre", en: "Men" }, all: { tags: ["Hombres"] }, links: [
      { es: "Oversized tees", en: "Oversized tees", tags: ["Hombres", "Oversized Tees"] },
      { es: "Compression tees", en: "Compression tees", tags: ["Hombres", "Compression Tees"] },
      { es: "Joggers", en: "Joggers", tags: ["Hombres", "Joggers"] },
      { es: "Tanks y cut-offs", en: "Tanks & cut-offs", tags: ["Hombres", "Tanks & Cut-Offs"] },
      { es: "Shorts", en: "Shorts", tags: ["Shorts de Hombre"] },
      { es: "Hoodies", en: "Hoodies", tags: ["Hombres", "Hoodie"] },
      { es: "Jerseys", en: "Jerseys", tags: ["Jerseys"] },
    ] },
    { title: { es: "Mujer", en: "Women" }, all: { tags: ["Mujeres"] }, links: [
      { es: "Leggings", en: "Leggings", tags: ["Leggings"] },
      { es: "Tops", en: "Tops", tags: ["Tops"] },
      { es: "Shorts", en: "Shorts", tags: ["Shorts de Dama"] },
      { es: "Joggers", en: "Joggers", tags: ["Mujeres", "Joggers"] },
      { es: "Oversized tees", en: "Oversized tees", tags: ["Mujeres", "Oversized Tees"] },
    ] },
    { title: { es: "Más", en: "More" }, links: [
      { es: "Accesorios", en: "Accessories", tags: ["Accesorios"] },
      { es: "Más vendidos", en: "Best sellers", collection: "best-seller" },
      { es: "Descuentos", en: "Deals", tags: ["Descuentos"] },
      { es: "Venta final", en: "Final sale", tags: ["SALE - Venta Final"] },
    ] },
  ],

  // ---------- Hombre / Mujer / Accesorios ----------
  // Corrige en la tienda (sin tocar Shopify) las etiquetas de sexo que vienen mal:
  //  - Los accesorios (gorras, mochilas, joyería, shakers...) solo salen en "Accesorios", no en Hombre ni Mujer,
  //    salvo los de keepWomen / keepMen (unos pocos rosas para Mujer y negros para Hombre).
  //  - YoungLA: los modelos "W123 ..." son de mujer y los "123 ..." de hombre (se les quita el otro sexo).
  //  - force: handle → "Hombres" | "Mujeres" | "Unisex" para casos sueltos. notAccessory: ropa marcada como accesorio por error.
  genderFix: {
    accessoryTag: "Accesorios",
    keepWomen: ["small-sleek-backpack-gymshark", "crossbody-bag-dfyne", "collegiate-mini-tote-bag-gymshark", "w6107-velocity-headband"],
    keepMen: ["sport-cap-gymshark", "9106-batman-trucker-hats", "double-prong-lifting-belt-gymshark", "boxer-brief-3pk-gymshark-2"],
    notAccessory: ["w5168-camo-bling-hoodie", "w2230-camo-cargo-joggers"],
    force: { "midnight-black-snug-cover": "Hombres" },
  },

  // Filtro "Talla" del catálogo: orden de los botones (las tallas que no estén aquí salen al final).
  sizeOrder: ["XS", "S", "M", "L", "XL", "2XL", "3XL", "Unitalla"],

  // ---------- Marcas ----------
  // Lo ideal: llenar el campo "Proveedor" (vendor) de cada producto en Shopify con su marca.
  // Mientras siga diciendo "Mi tienda", la marca se deduce del título usando esta lista.
  // aliases: otras formas en que aparece la marca en los títulos. strict: solo al final o inicio del título.
  // featured: aparece en el menú desplegable de Marcas.
  genericVendors: ["Mi tienda", "CR Supplements"],
  numberedTitlesBrand: "YoungLA", // títulos tipo "4118 - Warrior Tees" o "W215 ..." son de esta marca
  brands: [
    // Con logo (assets/img/brands, salen de la carpeta MARCAS) = aparecen en el menú, en orden alfabético.
    // Ropa
    { name: "Breathe Divinity", group: "apparel", aliases: ["BreatheDivinity", "BreatheDivinty"], featured: true, logo: "assets/img/brands/breathe-divinity.webp" },
    { name: "Controlled Insanity", group: "apparel", featured: true, logo: "assets/img/brands/controlled-insanity.webp" },
    // Darc Sport usa el logo que antes se llamaba "Wolves Club" (misma imagen). Los alias agrupan aquí productos viejos.
    { name: "Darc Sport", group: "apparel", aliases: ["DarcSport", "Wolves Club", "Wolves"], featured: true, logo: "assets/img/brands/wolves-club.webp" },
    { name: "DFYNE", group: "apparel", featured: true, logo: "assets/img/brands/dfyne.webp" },
    { name: "Gymshark", group: "apparel", featured: true, logo: "assets/img/brands/gymshark.webp" },
    { name: "RGMNT", group: "apparel", featured: true, logo: "assets/img/brands/rgmnt.webp" },
    { name: "Yeoreo", group: "apparel", featured: true, logo: "assets/img/brands/yeoreo.webp" },
    { name: "YoungLA", group: "apparel", aliases: ["Youngla", "YLA"], featured: true, logo: "assets/img/brands/youngla.webp" },
    { name: "Civil Regime", group: "apparel", aliases: ["Civilregime"] },
    // Suplementos
    { name: "ALLMAX", group: "supplements", aliases: ["ALL MAX"], featured: true, logo: "assets/img/brands/all-max.webp" },
    { name: "Barebells", group: "supplements", featured: true, logo: "assets/img/brands/barebells.webp" },
    { name: "Cellucor", group: "supplements", aliases: ["C4"], featured: true, logo: "assets/img/brands/cellucor.webp" },
    { name: "Dragon Pharma", group: "supplements", featured: true, logo: "assets/img/brands/dragon-pharma.webp" },
    { name: "Dymatize", group: "supplements", featured: true, logo: "assets/img/brands/dymatize.webp" },
    { name: "EVOGEN", group: "supplements", featured: true, logo: "assets/img/brands/evogen.webp" },
    { name: "GAT", group: "supplements", strict: true, featured: true, logo: "assets/img/brands/gat-sport.webp" },
    { name: "GHOST", group: "supplements", featured: true, logo: "assets/img/brands/ghost.webp" },
    { name: "Insane Labz", group: "supplements", featured: true, logo: "assets/img/brands/insane-labz.webp" },
    { name: "ISOPURE", group: "supplements", featured: true, logo: "assets/img/brands/isopure.webp" },
    { name: "MuscleTech", group: "supplements", featured: true, logo: "assets/img/brands/muscletech.webp" },
    { name: "NOW", group: "supplements", strict: true, featured: true, logo: "assets/img/brands/now-vitamines.webp" },
    { name: "Nutrex", group: "supplements", featured: true, logo: "assets/img/brands/nutrex.webp" },
    { name: "Optimum Nutrition", group: "supplements", featured: true, logo: "assets/img/brands/optimum-nutrition.webp" },
    { name: "Premier Protein", group: "supplements", featured: true, logo: "assets/img/brands/premier-protein.webp" },
    { name: "RYSE", group: "supplements", featured: true, logo: "assets/img/brands/ryse.webp" },
    { name: "USN", group: "supplements", aliases: ["USN Lab"], featured: true, logo: "assets/img/brands/usn.webp" },
    { name: "RAW", group: "supplements", strict: true },
    { name: "Life Extension", group: "supplements" },
    { name: "ANIMAL", group: "supplements", strict: true },
    { name: "Garden of Life", group: "supplements" },
    { name: "Mutant", group: "supplements" },
    { name: "DAS Labs", group: "supplements" },
    { name: "Muscle Meds", group: "supplements" },
    { name: "Miracle Moo", group: "supplements" },
    { name: "Nordic Naturals", group: "supplements", aliases: ["NORDIC"] },
    { name: "Hi-Tech", group: "supplements" },
    { name: "USP Labs", group: "supplements" },
    { name: "Solaray", group: "supplements" },
    { name: "Solgar", group: "supplements" },
    { name: "Force Factor", group: "supplements" },
    { name: "Dr. Best", group: "supplements" },
    { name: "Xtend", group: "supplements" },
    { name: "Labrada", group: "supplements" },
    { name: "Nature's Way", group: "supplements" },
  ],
};
