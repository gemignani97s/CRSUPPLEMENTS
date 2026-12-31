import { renderLayout } from "./ui/layout.js";
import { initCart } from "./services/cart.js";
import { t } from "./utils/i18n.js";
import { initQuickAdd } from "./ui/quickAdd.js";
import { initSmoothScroll } from "./ui/smoothScroll.js";
import { initWelcomePopup } from "./ui/welcomePopup.js";
import { mountFlashBubble } from "./ui/flashSale.js";
import { initChat } from "./ui/chatLauncher.js";
import "./integrations/index.js";

const pages = {
  home: () => import("./pages/home.js"),
  catalog: () => import("./pages/catalog.js"),
  product: () => import("./pages/product.js"),
  brands: () => import("./pages/brands.js"),
  rewards: () => import("./pages/rewards.js"),
  account: () => import("./pages/account.js"),
  about: () => import("./pages/about.js"),
};

renderLayout();
initCart();
initQuickAdd();
initSmoothScroll();
initWelcomePopup();
mountFlashBubble();
initChat();
const page = document.body.dataset.page;
pages[page]?.().then((m) => m.init()).catch((e) => {
  console.error(e);
  document.querySelector('[data-i18n="common.loading"]')?.remove();
  document.querySelector("main").insertAdjacentHTML("afterbegin",
    `<p class="empty">${t("error.load")}</p>`);
});
