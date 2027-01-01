import { country, apiLanguage } from "../utils/i18n.js";
const CTX = `@inContext(country: ${country}, language: ${apiLanguage})`;

const CARD = `fragment Card on Product {
  id handle title vendor tags createdAt availableForSale
  featuredImage { url(transform:{maxWidth:600}) altText }
  priceRange { minVariantPrice { amount currencyCode } }
  compareAtPriceRange { minVariantPrice { amount } }
  options(first:3) { name optionValues { name } }
}`;

export const PRODUCTS = `${CARD}
query($first:Int!,$after:String,$sortKey:ProductSortKeys,$reverse:Boolean) ${CTX} {
  products(first:$first, after:$after, sortKey:$sortKey, reverse:$reverse) {
    pageInfo { hasNextPage endCursor } nodes { ...Card } } }`;

export const SEARCH = `${CARD}
query($q:String!,$first:Int!,$after:String) ${CTX} {
  products(query:$q, first:$first, after:$after) {
    pageInfo { hasNextPage endCursor } nodes { ...Card } } }`;

// Búsqueda en vivo (mientras se escribe). Shopify ya ordena por relevancia.
export const PREDICTIVE = `${CARD}
query($q:String!,$limit:Int!) ${CTX} {
  predictiveSearch(query:$q, limit:$limit, limitScope:EACH, types:[PRODUCT, COLLECTION, QUERY]) {
    queries { text }
    collections { handle title }
    products { ...Card } } }`;

export const COLLECTION_PRODUCTS = `${CARD}
query($handle:String!,$first:Int!,$after:String,$sortKey:ProductCollectionSortKeys,$reverse:Boolean) ${CTX} {
  collection(handle:$handle) { title description
    products(first:$first, after:$after, sortKey:$sortKey, reverse:$reverse) {
      pageInfo { hasNextPage endCursor } nodes { ...Card } } } }`;

// Los más vendidos (para el escenario de la home), con su modelo 3D si existe.
export const BEST_SELLERS = `${CARD}
query($q:String!,$first:Int!) ${CTX} {
  products(query:$q, first:$first, sortKey:BEST_SELLING) { nodes { ...Card
    media(first:10) { nodes { mediaContentType ... on Model3d { sources { url format mimeType } } } } } } }`;

// Portada (inicio): productos de la colección manual "portada" en su orden, con su foto sin fondo (metacampo cr.hero_image).
export const HERO = `${CARD}
query($handle:String!) ${CTX} {
  collection(handle:$handle) { products(first:10, sortKey:COLLECTION_DEFAULT) { nodes { ...Card
    heroCut: metafield(namespace:"crweb", key:"hero_image") { reference { ... on MediaImage { image { url(transform:{maxWidth:900}) } } } } } } } }`;

export const COLLECTIONS = `query($first:Int!) ${CTX} {
  collections(first:$first) { nodes { id handle title image { url(transform:{maxWidth:600}) } } } }`;

export const PRODUCT = `query($handle:String!) ${CTX} {
  product(handle:$handle) {
    id handle title vendor descriptionHtml availableForSale
    options { name values }
    images(first:10) { nodes { url(transform:{maxWidth:1000}) altText } }
    media(first:12) { nodes { mediaContentType
      ... on Video { previewImage { url(transform:{maxWidth:1000}) } sources { url mimeType height } }
      ... on ExternalVideo { host embedUrl previewImage { url(transform:{maxWidth:1000}) } } } }
    variants(first:250) { nodes {
      id title availableForSale
      selectedOptions { name value }
      price { amount currencyCode }
      compareAtPrice { amount }
      image { url(transform:{maxWidth:1000}) } } } } }`;

const CART = `fragment CartF on Cart {
  id checkoutUrl totalQuantity
  buyerIdentity { countryCode }
  cost { subtotalAmount { amount currencyCode } }
  discountCodes { code applicable }
  lines(first:100) { nodes { id quantity cost { totalAmount { amount currencyCode } subtotalAmount { amount } } merchandise { ... on ProductVariant {
    id title availableForSale quantityAvailable price { amount currencyCode }
    image { url(transform:{maxWidth:160}) }
    product { title handle } } } } } }`;

export const CART_GET = `${CART} query($id:ID!) ${CTX} { cart(id:$id) { ...CartF } }`;
export const CART_CREATE = `${CART} mutation($lines:[CartLineInput!]) ${CTX} {
  cartCreate(input:{lines:$lines, buyerIdentity:{countryCode:${country}}}) {
    cart { ...CartF } userErrors { message } warnings { code target } } }`;
export const CART_ADD = `${CART} mutation($cartId:ID!,$lines:[CartLineInput!]!) {
  cartLinesAdd(cartId:$cartId, lines:$lines) { cart { ...CartF } userErrors { message } warnings { code target } } }`;
export const CART_UPDATE = `${CART} mutation($cartId:ID!,$lines:[CartLineUpdateInput!]!) {
  cartLinesUpdate(cartId:$cartId, lines:$lines) { cart { ...CartF } userErrors { message } warnings { code target } } }`;
export const CART_BUYER = `${CART} mutation($cartId:ID!,$countryCode:CountryCode!) {
  cartBuyerIdentityUpdate(cartId:$cartId, buyerIdentity:{countryCode:$countryCode}) {
    cart { ...CartF } userErrors { message } warnings { code target } } }`;
export const CART_BUYER_CUSTOMER = `${CART} mutation($cartId:ID!,$countryCode:CountryCode!,$token:String!) {
  cartBuyerIdentityUpdate(cartId:$cartId, buyerIdentity:{countryCode:$countryCode, customerAccessToken:$token}) { cart { ...CartF } userErrors { message } warnings { code target } } }`;
export const CART_DISCOUNTS = `${CART} mutation($cartId:ID!,$codes:[String!]!) {
  cartDiscountCodesUpdate(cartId:$cartId, discountCodes:$codes) { cart { ...CartF } userErrors { message } warnings { code target } } }`;
export const CART_REMOVE = `${CART} mutation($cartId:ID!,$lineIds:[ID!]!) {
  cartLinesRemove(cartId:$cartId, lineIds:$lineIds) { cart { ...CartF } userErrors { message } warnings { code target } } }`;
