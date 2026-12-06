# Tienda headless (HTML + CSS + JS) con Shopify Storefront API

## Arrancar
1. Edita `js/config.js` con tu dominio `.myshopify.com` y tu token público de Storefront.
2. Los módulos ES **no funcionan abriendo el archivo con doble clic**. Usa un servidor local:
   `npx serve .`  o  `python3 -m http.server 8000`  o la extensión Live Server de VS Code.
3. Abre http://localhost:8000

## Estructura
- `index.html` home · `catalogo.html` grid, búsqueda, colecciones · `producto.html?handle=...` detalle
- `css/` tokens de diseño (variables.css), base, componentes. **Cambia el diseño aquí.**
- `js/config.js` ajustes globales
- `js/api/` cliente GraphQL y queries (único lugar que habla con Shopify)
- `js/services/` lógica de productos y carrito (sin HTML)
- `js/ui/` piezas visuales reutilizables (header, tarjeta, carrito)
- `js/pages/` un archivo por página
- `js/integrations/` analytics, pixel, WhatsApp, etc. Escuchan eventos (`hooks.js`)
- `js/utils/` utilidades

## Agregar una integración
Crea `js/integrations/miIntegracion.js`, escucha eventos con `on("cart:add", fn)` y regístrala en `integrations/index.js`.

## Antes de publicar
Cada página ya incluye `<title>`; agrega meta descripción y Open Graph. Si el SEO es prioritario, considera pre-generar páginas con Astro o Eleventy reutilizando `js/api/queries.js`.
