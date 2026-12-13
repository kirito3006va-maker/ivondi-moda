import {
  PERU_DEPARTMENTS,
  calculateShipping,
  formatCurrency,
  isLimaOrCallao,
  processCheckoutOrder
} from './checkout.js';

/**
 * ============================================================================
 * js/app.js — Lógica Principal de IVONDI Moda Femenina
 * ============================================================================
 */

const CART_STORAGE_KEY = 'ivondi_moda_cart_v1';
const CATEGORIES = ['Todo', 'Wide Leg', 'Flare', 'Straight'];

const state = {
  config: null,
  products: [],
  activeCategory: 'Todo',
  activeSize: 'Todas',
  searchQuery: '',
  sortBy: 'featured',
  cardSelections: {},
  cart: [],
  modalProduct: null,
  modalSelectedColor: '',
  modalSelectedSize: '',
  modalQty: 1,
  lastWhatsAppText: ''
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeAssetPath(src) {
  const str = String(src || '');
  if (/^(https?:|data:|blob:)/i.test(str)) return str;
  return str.replace(/^\/+/, '');
}

function getEffectivePrice(product) {
  const regular = Number(product.precio_regular) || 0;
  const offer = product.precio_oferta !== null && product.precio_oferta !== undefined && product.precio_oferta !== ''
    ? Number(product.precio_oferta)
    : null;
  if (offer !== null && offer > 0 && offer < regular) {
    return offer;
  }
  return regular;
}

function getDiscountPercent(product) {
  const regular = Number(product.precio_regular) || 0;
  const effective = getEffectivePrice(product);
  if (effective < regular && regular > 0) {
    return Math.round(((regular - effective) / regular) * 100);
  }
  return 0;
}

function getAvailableSizes(product) {
  if (Array.isArray(product.stock_tallas) && product.stock_tallas.length > 0) {
    return product.stock_tallas
      .filter((s) => Number(s.stock) > 0)
      .map((s) => String(s.talla));
  }
  return (product.tallas || []).map(String);
}

function getSizeStock(product, size) {
  if (!Array.isArray(product?.stock_tallas)) return null;
  const entry = product.stock_tallas.find((s) => String(s.talla) === String(size));
  return entry !== undefined ? Number(entry.stock) : null;
}

function formatStockMessage(size, stock) {
  if (stock === null || !Number.isFinite(stock)) return '';
  if (stock <= 0) return `Talla ${size} agotada`;
  if (stock === 1) return `¡Última unidad en talla ${size}!`;
  return `Disponibles en talla ${size}: ${stock}`;
}

function getSymbol() {
  return state.config?.tienda?.simbolo_moneda || 'S/';
}

function showToast(message) {
  const toast = document.getElementById('toast-notification');
  const msgEl = document.getElementById('toast-message');
  if (!toast || !msgEl) return;
  msgEl.textContent = message;
  toast.classList.remove('opacity-0', 'translate-y-3');
  toast.classList.add('opacity-100', 'translate-y-0');

  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-3');
    toast.classList.remove('opacity-100', 'translate-y-0');
  }, 2600);
}

/* ============================================================================
   Carrito (localStorage) con control de stock por talla
   ============================================================================ */
function loadCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCart() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
  } catch {
    // Ignorar si localStorage está restringido
  }
}

function makeCartKey({ id, color, talla }) {
  return `${id}__${color}__${talla}`;
}

function addToCart(product, { color, size, qty = 1 }) {
  const availSizes = getAvailableSizes(product);
  if (!product.en_stock || availSizes.length === 0) {
    showToast('Esta prenda está agotada temporalmente');
    return;
  }

  const chosenColor = color || product.colores?.[0]?.nombre || 'Estándar';
  const chosenSize = size && availSizes.includes(String(size)) ? String(size) : availSizes[0];
  const maxStock = getSizeStock(product, chosenSize);
  const key = makeCartKey({ id: product.id, color: chosenColor, talla: chosenSize });

  const existing = state.cart.find((item) => item.key === key);
  const currentQty = existing ? existing.cantidad : 0;
  let nextQty = currentQty + qty;

  if (maxStock !== null && nextQty > maxStock) {
    nextQty = maxStock;
    if (currentQty >= maxStock) {
      showToast(`Solo quedan ${maxStock} disponible(s) en talla ${chosenSize}`);
      return;
    }
    showToast(`Ajustado al máximo disponible (${maxStock}) en talla ${chosenSize}`);
  } else {
    showToast(`Agregado: ${product.nombre} (Talla ${chosenSize})`);
  }

  const effectivePrice = getEffectivePrice(product);
  const regularPrice = Number(product.precio_regular) || effectivePrice;

  if (existing) {
    existing.cantidad = nextQty;
  } else {
    state.cart.push({
      key,
      id: product.id,
      nombre: product.nombre,
      imagen: normalizeAssetPath(product.imagenes?.[0] || 'assets/img/logo-ivondi.jpeg'),
      color: chosenColor,
      color_hex: product.colores?.find((c) => c.nombre === chosenColor)?.hex || '#4A1818',
      talla: chosenSize,
      precio_regular: regularPrice,
      precio_efectivo: effectivePrice,
      cantidad: nextQty
    });
  }

  saveCart();
  renderCart();
}

function updateCartItemQty(key, delta) {
  const item = state.cart.find((i) => i.key === key);
  if (!item) return;

  const product = state.products.find((p) => p.id === item.id);
  const maxStock = product ? getSizeStock(product, item.talla) : null;
  const nextQty = item.cantidad + delta;

  if (delta > 0 && maxStock !== null && nextQty > maxStock) {
    showToast(`Solo quedan ${maxStock} disponible(s) en talla ${item.talla}`);
    return;
  }

  item.cantidad = nextQty;
  if (item.cantidad <= 0) {
    state.cart = state.cart.filter((i) => i.key !== key);
  }
  saveCart();
  renderCart();
}

function removeCartItem(key) {
  state.cart = state.cart.filter((i) => i.key !== key);
  saveCart();
  renderCart();
}

function getCartTotals() {
  return state.cart.reduce(
    (acc, item) => {
      const qty = Number(item.cantidad) || 1;
      const eff = Number(item.precio_efectivo) || 0;
      const reg = Number(item.precio_regular) || eff;
      acc.count += qty;
      acc.subtotal += eff * qty;
      if (reg > eff) {
        acc.savings += (reg - eff) * qty;
      }
      return acc;
    },
    { count: 0, subtotal: 0, savings: 0 }
  );
}

/* ============================================================================
   Carga inicial de JSON
   ============================================================================ */
async function loadStoreData() {
  const cacheBust = `?v=${Date.now()}`;
  const [configRes, productsRes] = await Promise.all([
    fetch(`data/config.json${cacheBust}`),
    fetch(`data/productos.json${cacheBust}`)
  ]);

  if (!configRes.ok || !productsRes.ok) {
    throw new Error('No se pudo cargar data/config.json o data/productos.json');
  }

  const configData = await configRes.json();
  const productsData = await productsRes.json();

  state.config = configData;
  state.products = Array.isArray(productsData) ? productsData : productsData.productos || [];

  state.products.forEach((p) => {
    if (Array.isArray(p.imagenes)) {
      p.imagenes = p.imagenes.map(normalizeAssetPath);
    }
    const availSizes = getAvailableSizes(p);
    state.cardSelections[p.id] = {
      color: p.colores?.[0]?.nombre || 'Estándar',
      size: availSizes[0] || p.tallas?.[0] || 'Única'
    };
  });

  // Limpiar de localStorage productos que ya no existen en el catálogo actual
  const validIds = new Set(state.products.map((p) => p.id));
  const cleanedCart = state.cart.filter((item) => validIds.has(item.id));
  if (cleanedCart.length !== state.cart.length) {
    state.cart = cleanedCart;
    saveCart();
  }
}

/* ============================================================================
   Renderizado de Ticker, Banner y Footer
   ============================================================================ */
function renderTicker() {
  const track = document.getElementById('ticker-track');
  if (!track) return;
  const items = state.config?.anuncios?.length
    ? state.config.anuncios
    : ['IVONDI Moda Femenina · Envíos a todo el Perú'];
  const sequence = [...items, ...items];
  track.innerHTML = sequence
    .map((txt) => `<span class="mx-6 inline-flex items-center gap-2 whitespace-nowrap"><span class="opacity-65">✦</span>${escapeHtml(txt)}</span>`)
    .join('');
}

function renderBanner() {
  const b = state.config?.banner || {};
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el && val) el.textContent = val;
  };
  setText('hero-eyebrow', b.etiqueta);
  setText('hero-title', b.titulo);
  setText('hero-subtitle', b.subtitulo);
  setText('hero-cta-text', b.cta_texto);
  if (b.destacado_texto) setText('hero-promo-pill', `✨ ${b.destacado_texto}`);
}

function renderFooterInfo() {
  const cfg = state.config;
  const yearEl = document.getElementById('current-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  const freeText = document.getElementById('footer-free-shipping-text');
  if (freeText && cfg?.envios?.monto_envio_gratis) {
    freeText.textContent = `• Envío GRATIS en compras desde ${formatCurrency(cfg.envios.monto_envio_gratis, getSymbol())}`;
  }

  const socialsEl = document.getElementById('footer-socials');
  if (socialsEl) {
    const rawWa = String(cfg?.tienda?.whatsapp || '51989634384').replace(/\D/g, '');
    const displayWa = cfg?.tienda?.whatsapp_display || '+51 989 634 384';
    const r = cfg?.redes_sociales || {};
    const links = [
      { label: `WhatsApp Pedidos: ${displayWa}`, url: `https://wa.me/${rawWa}` },
      { label: 'Instagram IVONDI', url: r.instagram },
      { label: 'TikTok IVONDI', url: r.tiktok },
      { label: 'Facebook IVONDI', url: r.facebook }
    ].filter((l) => Boolean(l.url));

    socialsEl.innerHTML = links
      .map((l) => `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" class="hover:text-[#4A1818] hover:underline transition">${escapeHtml(l.label)}</a>`)
      .join('');
  }

  const hoursEl = document.getElementById('footer-hours');
  if (hoursEl && cfg?.tienda?.horario_atencion) {
    hoursEl.textContent = `Atención: ${cfg.tienda.horario_atencion}`;
  }
}

/* ============================================================================
   Filtros y Catálogo
   ============================================================================ */
function renderFilters() {
  const extraCats = state.products
    .map((p) => p.categoria)
    .filter((c) => c && !CATEGORIES.includes(c));
  const allCats = [...CATEGORIES, ...new Set(extraCats)];

  const catContainer = document.getElementById('category-filters');
  if (catContainer) {
    catContainer.innerHTML = allCats
      .map((cat) => {
        const isActive = state.activeCategory === cat;
        return `
          <button
            type="button"
            role="tab"
            aria-selected="${isActive}"
            data-cat="${escapeHtml(cat)}"
            class="filter-tab whitespace-nowrap px-4 py-2 text-xs sm:text-sm font-semibold ${isActive ? 'is-active' : ''}"
          >
            ${escapeHtml(cat)}
          </button>
        `;
      })
      .join('');

    catContainer.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeCategory = btn.dataset.cat;
        renderFilters();
        renderCatalog();
      });
    });
  }

  const sizeSet = new Set();
  state.products.forEach((p) => getAvailableSizes(p).forEach((t) => sizeSet.add(t)));
  const sortedSizes = Array.from(sizeSet).sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b);
  });
  const sizes = ['Todas', ...sortedSizes];

  const sizeBar = document.getElementById('size-filter-bar');
  const sizeContainer = document.getElementById('size-filters');
  if (sizeBar && sizeContainer) {
    if (sizes.length <= 2) {
      sizeBar.classList.add('hidden');
    } else {
      sizeBar.classList.remove('hidden');
      sizeContainer.innerHTML = sizes
        .map((sz) => {
          const active = state.activeSize === sz;
          return `
            <button
              type="button"
              data-filter-size="${escapeHtml(sz)}"
              class="size-pill px-3 py-1 rounded-full text-xs font-semibold ${active ? 'is-selected' : 'bg-white'}"
            >
              ${escapeHtml(sz)}
            </button>
          `;
        })
        .join('');

      sizeContainer.querySelectorAll('[data-filter-size]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.activeSize = btn.dataset.filterSize;
          renderFilters();
          renderCatalog();
        });
      });
    }
  }
}

function getFilteredProducts() {
  const q = state.searchQuery.trim().toLowerCase();
  let list = [...state.products];

  if (state.activeCategory !== 'Todo') {
    list = list.filter((p) => p.categoria === state.activeCategory);
  }

  if (state.activeSize !== 'Todas') {
    list = list.filter((p) => getAvailableSizes(p).includes(state.activeSize));
  }

  if (q) {
    list = list.filter((p) => {
      const colorNames = (p.colores || []).map((c) => c.nombre).join(' ');
      const tallaNames = getAvailableSizes(p).join(' ');
      const haystack = `${p.nombre} ${p.categoria} ${p.material || ''} ${p.descripcion} ${colorNames} ${tallaNames}`.toLowerCase();
      return haystack.includes(q);
    });
  }

  if (state.sortBy === 'price-asc') {
    list.sort((a, b) => getEffectivePrice(a) - getEffectivePrice(b));
  } else if (state.sortBy === 'price-desc') {
    list.sort((a, b) => getEffectivePrice(b) - getEffectivePrice(a));
  } else if (state.sortBy === 'offers') {
    list.sort((a, b) => getDiscountPercent(b) - getDiscountPercent(a));
  } else {
    list.sort((a, b) => Number(Boolean(b.destacado)) - Number(Boolean(a.destacado)));
  }

  return list;
}

function buildProductCardHtml(product, idx = 0) {
  const symbol = getSymbol();
  const effective = getEffectivePrice(product);
  const regular = Number(product.precio_regular) || effective;
  const discountPct = getDiscountPercent(product);
  const availSizes = getAvailableSizes(product);
  const selection = state.cardSelections[product.id] || {
    color: product.colores?.[0]?.nombre || 'Estándar',
    size: availSizes[0] || product.tallas?.[0] || 'Única'
  };
  const colors = product.colores || [];
  const selectedStock = getSizeStock(product, selection.size);
  const stockText = formatStockMessage(selection.size, selectedStock);
  const inStock = Boolean(product.en_stock) && availSizes.length > 0;
  const photoCount = product.imagenes?.length || 1;

  return `
    <article
      class="product-card flex flex-col overflow-hidden animate-card-in"
      style="animation-delay: ${Math.min(idx * 45, 240)}ms"
      data-product-id="${escapeHtml(product.id)}"
    >
      <div class="product-image-wrap relative aspect-[4/5] overflow-hidden cursor-pointer" data-open-modal="${escapeHtml(product.id)}">
        <img
          src="${escapeHtml(normalizeAssetPath(product.imagenes?.[0] || ''))}"
          alt="${escapeHtml(product.nombre)}"
          loading="lazy"
          class="product-image-main w-full h-full object-contain p-1.5"
        />

        ${discountPct > 0 ? `
          <span class="badge-discount absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold shadow-sm">
            -${discountPct}%
          </span>
        ` : ''}

        ${photoCount > 1 ? `
          <span class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FAF0EE]/95 text-[#4A1818] border border-[#4A1818]/15">
            ${photoCount} fotos
          </span>
        ` : ''}

        ${!inStock ? `
          <div class="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex items-center justify-center">
            <span class="px-3.5 py-1.5 rounded-full bg-white text-stone-900 text-xs font-bold uppercase tracking-wider shadow">Agotado</span>
          </div>
        ` : ''}

        <button
          type="button"
          data-open-modal="${escapeHtml(product.id)}"
          aria-label="Ver ${photoCount} fotos de ${escapeHtml(product.nombre)}"
          class="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 text-theme-primary border border-theme shadow-sm flex items-center justify-center hover:scale-105 transition"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7Z" />
          </svg>
        </button>
      </div>

      <div class="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-2.5">
        <div class="space-y-1">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-bold uppercase tracking-wider text-theme-muted">
              ${escapeHtml(product.categoria)}
            </span>
            ${product.destacado ? `<span class="text-[10px] font-bold text-[#4A1818]">★ Top</span>` : ''}
          </div>

          <h3
            data-open-modal="${escapeHtml(product.id)}"
            class="brand-heading text-sm sm:text-base font-bold text-theme-primary leading-snug line-clamp-2 cursor-pointer hover:underline"
          >
            ${escapeHtml(product.nombre)}
          </h3>

          ${product.material ? `
            <p class="text-[11px] text-theme-muted truncate">${escapeHtml(product.material)}</p>
          ` : ''}

          <div class="flex items-baseline gap-2 pt-0.5">
            <span class="text-base sm:text-lg font-extrabold text-theme-primary">
              ${formatCurrency(effective, symbol)}
            </span>
            ${discountPct > 0 ? `<span class="text-xs text-theme-muted line-through">${formatCurrency(regular, symbol)}</span>` : ''}
          </div>
        </div>

        <div class="space-y-2 pt-1.5 border-t border-theme">
          ${colors.length > 0 ? `
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5 flex-wrap">
                ${colors.map((c) => {
                  const isSel = selection.color === c.nombre;
                  return `
                    <button
                      type="button"
                      title="${escapeHtml(c.nombre)}"
                      aria-label="Color ${escapeHtml(c.nombre)}"
                      data-card-color="${escapeHtml(c.nombre)}"
                      data-prod-id="${escapeHtml(product.id)}"
                      class="color-swatch ${isSel ? 'is-selected' : ''}"
                      style="background-color: ${escapeHtml(c.hex)}"
                    ></button>
                  `;
                }).join('')}
              </div>
              <span class="text-[11px] text-theme-muted truncate max-w-[110px]" data-color-label="${escapeHtml(product.id)}">
                ${escapeHtml(selection.color)}
              </span>
            </div>
          ` : ''}

          ${availSizes.length > 0 ? `
            <div class="space-y-1">
              <div class="flex items-center gap-1 flex-wrap">
                <span class="text-[10px] font-semibold text-theme-muted mr-0.5">Talla:</span>
                ${availSizes.map((sz) => {
                  const isSel = selection.size === sz;
                  return `
                    <button
                      type="button"
                      data-card-size="${escapeHtml(sz)}"
                      data-prod-id="${escapeHtml(product.id)}"
                      class="size-pill px-2 py-0.5 rounded-md text-[11px] font-semibold ${isSel ? 'is-selected' : ''}"
                    >
                      ${escapeHtml(sz)}
                    </button>
                  `;
                }).join('')}
              </div>
              ${stockText ? `
                <p data-stock-label="${escapeHtml(product.id)}" class="text-[10px] font-semibold ${selectedStock === 1 ? 'text-[#D61100]' : 'text-theme-muted'}">
                  ${escapeHtml(stockText)}
                </p>
              ` : ''}
            </div>
          ` : ''}
        </div>

        <div class="flex items-center gap-2 pt-1">
          <button
            type="button"
            data-quick-add="${escapeHtml(product.id)}"
            ${!inStock ? 'disabled' : ''}
            class="btn-brand flex-1 py-2 sm:py-2.5 px-3 text-xs sm:text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ${inStock ? 'Agregar' : 'Agotado'}
          </button>
          <button
            type="button"
            data-open-modal="${escapeHtml(product.id)}"
            class="btn-brand-outline py-2 sm:py-2.5 px-2.5 sm:px-3 text-xs font-semibold"
          >
            Ver
          </button>
        </div>
      </div>
    </article>
  `;
}

function attachCardInteractions(container) {
  container.querySelectorAll('[data-card-color]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const prodId = btn.dataset.prodId;
      const colorName = btn.dataset.cardColor;
      if (!state.cardSelections[prodId]) state.cardSelections[prodId] = {};
      state.cardSelections[prodId].color = colorName;

      const card = btn.closest('[data-product-id]');
      card?.querySelectorAll('[data-card-color]').forEach((s) => s.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      const label = card?.querySelector(`[data-color-label="${CSS.escape(prodId)}"]`);
      if (label) label.textContent = colorName;
    });
  });

  container.querySelectorAll('[data-card-size]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const prodId = btn.dataset.prodId;
      const sizeVal = btn.dataset.cardSize;
      if (!state.cardSelections[prodId]) state.cardSelections[prodId] = {};
      state.cardSelections[prodId].size = sizeVal;

      const card = btn.closest('[data-product-id]');
      card?.querySelectorAll('[data-card-size]').forEach((s) => s.classList.remove('is-selected'));
      btn.classList.add('is-selected');

      const product = state.products.find((p) => p.id === prodId);
      const stockLbl = card?.querySelector(`[data-stock-label="${CSS.escape(prodId)}"]`);
      if (product && stockLbl) {
        const stock = getSizeStock(product, sizeVal);
        stockLbl.textContent = formatStockMessage(sizeVal, stock);
        stockLbl.classList.toggle('text-[#D61100]', stock === 1);
        stockLbl.classList.toggle('text-theme-muted', stock !== 1);
      }
    });
  });

  container.querySelectorAll('[data-quick-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prodId = btn.dataset.quickAdd;
      const product = state.products.find((p) => p.id === prodId);
      if (!product) return;
      const sel = state.cardSelections[prodId] || {};
      addToCart(product, { color: sel.color, size: sel.size, qty: 1 });
    });
  });

  container.querySelectorAll('[data-open-modal]').forEach((el) => {
    el.addEventListener('click', () => openProductModal(el.dataset.openModal));
  });
}

function renderCatalog() {
  const grid = document.getElementById('products-grid');
  const emptyState = document.getElementById('empty-state');
  const countEl = document.getElementById('catalog-count');
  const feedbackBox = document.getElementById('search-feedback');
  const feedbackText = document.getElementById('search-feedback-text');
  if (!grid) return;

  const filtered = getFilteredProducts();
  const q = state.searchQuery.trim();

  if (countEl) {
    countEl.textContent = `${filtered.length} ${filtered.length === 1 ? 'prenda' : 'prendas'}`;
  }

  if (feedbackBox && feedbackText) {
    if (q) {
      feedbackBox.classList.remove('hidden');
      feedbackText.textContent = `Resultados para "${q}": ${filtered.length}`;
    } else {
      feedbackBox.classList.add('hidden');
    }
  }

  if (filtered.length === 0) {
    grid.innerHTML = '';
    emptyState?.classList.remove('hidden');
  } else {
    emptyState?.classList.add('hidden');
    grid.innerHTML = filtered.map((p, idx) => buildProductCardHtml(p, idx)).join('');
    attachCardInteractions(grid);
  }
}

/* ============================================================================
   Modal de Detalle de Prenda
   ============================================================================ */
function openProductModal(productId) {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return;

  const availSizes = getAvailableSizes(product);
  const sel = state.cardSelections[product.id] || {};
  state.modalProduct = product;
  state.modalSelectedColor = sel.color || product.colores?.[0]?.nombre || 'Estándar';
  state.modalSelectedSize = sel.size && availSizes.includes(String(sel.size)) ? String(sel.size) : (availSizes[0] || product.tallas?.[0] || 'Única');
  state.modalQty = 1;

  const modal = document.getElementById('product-modal');
  const body = document.getElementById('product-modal-body');
  if (!modal || !body) return;

  const symbol = getSymbol();
  const effective = getEffectivePrice(product);
  const regular = Number(product.precio_regular) || effective;
  const discountPct = getDiscountPercent(product);
  const images = (product.imagenes?.length ? product.imagenes : ['assets/img/logo-ivondi.jpeg']).map(normalizeAssetPath);
  const inStock = Boolean(product.en_stock) && availSizes.length > 0;
  const initialStock = getSizeStock(product, state.modalSelectedSize);

  body.innerHTML = `
    <div class="space-y-3">
      <div class="relative rounded-2xl overflow-hidden bg-white border border-theme aspect-[3/4]">
        <img id="modal-main-img" src="${escapeHtml(images[0])}" alt="${escapeHtml(product.nombre)}" class="w-full h-full object-contain p-2 bg-white" />
        ${discountPct > 0 ? `<span class="badge-discount absolute top-3 left-3 px-3 py-1 rounded-full text-xs font-extrabold shadow">-${discountPct}% OFF</span>` : ''}
      </div>
      ${images.length > 1 ? `
        <div class="flex gap-2 overflow-x-auto pb-1">
          ${images.map((imgUrl, i) => `
            <button type="button" data-thumb-src="${escapeHtml(imgUrl)}" class="w-16 h-20 rounded-xl overflow-hidden border-2 bg-white p-0.5 ${i === 0 ? 'border-[#4A1818]' : 'border-transparent'} shrink-0 transition">
              <img src="${escapeHtml(imgUrl)}" alt="Vista ${i + 1}" class="w-full h-full object-contain" />
            </button>
          `).join('')}
        </div>
      ` : ''}
    </div>

    <div class="flex flex-col justify-between gap-4">
      <div class="space-y-3">
        <div class="flex items-center gap-2">
          <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#FAF0EE] text-[#4A1818]">
            IVONDI · Moda Femenina
          </span>
          <span class="text-xs font-semibold text-theme-muted">${escapeHtml(product.categoria)}</span>
        </div>

        <h3 class="brand-heading text-2xl font-bold text-theme-primary leading-tight">
          ${escapeHtml(product.nombre)}
        </h3>

        <div class="flex items-baseline gap-2.5">
          <span class="text-2xl font-extrabold text-theme-primary">${formatCurrency(effective, symbol)}</span>
          ${discountPct > 0 ? `<span class="text-sm text-theme-muted line-through">${formatCurrency(regular, symbol)}</span>` : ''}
        </div>

        ${product.material ? `
          <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FAF0EE] text-xs font-semibold text-[#4A1818]">
            <span>Material: ${escapeHtml(product.material)}</span>
          </div>
        ` : ''}

        <p class="text-xs sm:text-sm text-theme-muted leading-relaxed">
          ${escapeHtml(product.descripcion)}
        </p>

        ${product.colores?.length ? `
          <div class="pt-1">
            <p class="text-xs font-semibold text-theme-primary mb-2">
              Color: <span id="modal-color-name" class="text-theme-accent">${escapeHtml(state.modalSelectedColor)}</span>
            </p>
            <div class="flex flex-wrap gap-2">
              ${product.colores.map((c) => `
                <button
                  type="button"
                  data-modal-color="${escapeHtml(c.nombre)}"
                  class="color-swatch !w-7 !h-7 ${state.modalSelectedColor === c.nombre ? 'is-selected' : ''}"
                  style="background-color: ${escapeHtml(c.hex)}"
                  title="${escapeHtml(c.nombre)}"
                ></button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${availSizes.length ? `
          <div class="pt-1">
            <div class="flex items-center justify-between mb-2">
              <p class="text-xs font-semibold text-theme-primary">Talla disponible:</p>
              <span id="modal-stock-status" class="text-xs font-semibold ${initialStock === 1 ? 'text-[#D61100]' : 'text-theme-muted'}">
                ${escapeHtml(formatStockMessage(state.modalSelectedSize, initialStock))}
              </span>
            </div>
            <div class="flex flex-wrap gap-2">
              ${availSizes.map((sz) => {
                const st = getSizeStock(product, sz);
                const suffix = st !== null ? ` (${st})` : '';
                return `
                  <button
                    type="button"
                    data-modal-size="${escapeHtml(sz)}"
                    class="size-pill px-3.5 py-1.5 rounded-lg text-xs font-bold ${state.modalSelectedSize === sz ? 'is-selected' : ''}"
                  >
                    ${escapeHtml(sz)}${escapeHtml(suffix)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <div class="flex items-center gap-3 pt-3 border-t border-theme">
        <div class="flex items-center border border-theme rounded-full bg-theme-primary/40">
          <button id="modal-qty-minus" type="button" class="w-9 h-10 font-bold text-theme-primary hover:opacity-70">−</button>
          <span id="modal-qty-value" class="w-8 text-center text-sm font-bold">1</span>
          <button id="modal-qty-plus" type="button" class="w-9 h-10 font-bold text-theme-primary hover:opacity-70">+</button>
        </div>

        <button
          id="modal-add-btn"
          type="button"
          ${!inStock ? 'disabled' : ''}
          class="btn-brand flex-1 py-3 px-5 text-sm font-bold shadow-md disabled:opacity-45"
        >
          ${inStock ? 'Agregar a mi bolsa' : 'Prenda agotada'}
        </button>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-thumb-src]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mainImg = document.getElementById('modal-main-img');
      if (mainImg) mainImg.src = btn.dataset.thumbSrc;
      body.querySelectorAll('[data-thumb-src]').forEach((b) => {
        b.classList.remove('border-[#4A1818]');
        b.classList.add('border-transparent');
      });
      btn.classList.remove('border-transparent');
      btn.classList.add('border-[#4A1818]');
    });
  });

  body.querySelectorAll('[data-modal-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.modalSelectedColor = btn.dataset.modalColor;
      body.querySelectorAll('[data-modal-color]').forEach((b) => b.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      const lbl = document.getElementById('modal-color-name');
      if (lbl) lbl.textContent = state.modalSelectedColor;
    });
  });

  body.querySelectorAll('[data-modal-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.modalSelectedSize = btn.dataset.modalSize;
      body.querySelectorAll('[data-modal-size]').forEach((b) => b.classList.remove('is-selected'));
      btn.classList.add('is-selected');

      const st = getSizeStock(product, state.modalSelectedSize);
      const stEl = document.getElementById('modal-stock-status');
      if (stEl) {
        stEl.textContent = formatStockMessage(state.modalSelectedSize, st);
        stEl.classList.toggle('text-[#D61100]', st === 1);
        stEl.classList.toggle('text-theme-muted', st !== 1);
      }
      if (st !== null && state.modalQty > st) {
        state.modalQty = Math.max(1, st);
        document.getElementById('modal-qty-value').textContent = String(state.modalQty);
      }
    });
  });

  document.getElementById('modal-qty-minus')?.addEventListener('click', () => {
    if (state.modalQty > 1) {
      state.modalQty -= 1;
      document.getElementById('modal-qty-value').textContent = String(state.modalQty);
    }
  });

  document.getElementById('modal-qty-plus')?.addEventListener('click', () => {
    const maxStock = getSizeStock(product, state.modalSelectedSize);
    if (maxStock !== null && state.modalQty >= maxStock) {
      showToast(`Solo quedan ${maxStock} disponible(s) en talla ${state.modalSelectedSize}`);
      return;
    }
    state.modalQty += 1;
    document.getElementById('modal-qty-value').textContent = String(state.modalQty);
  });

  document.getElementById('modal-add-btn')?.addEventListener('click', () => {
    addToCart(product, {
      color: state.modalSelectedColor,
      size: state.modalSelectedSize,
      qty: state.modalQty
    });
    closeProductModal();
    openCartDrawer();
  });

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeProductModal() {
  const modal = document.getElementById('product-modal');
  modal?.classList.remove('is-open');
  modal?.setAttribute('aria-hidden', 'true');
}

/* ============================================================================
   Carrito Lateral
   ============================================================================ */
function openCartDrawer() {
  const drawer = document.getElementById('cart-drawer');
  if (!drawer) return;
  drawer.classList.remove('hidden');
  requestAnimationFrame(() => drawer.classList.add('drawer-open'));
  drawer.setAttribute('aria-hidden', 'false');
}

function closeCartDrawer() {
  const drawer = document.getElementById('cart-drawer');
  if (!drawer) return;
  drawer.classList.remove('drawer-open');
  drawer.setAttribute('aria-hidden', 'true');
  setTimeout(() => {
    if (!drawer.classList.contains('drawer-open')) {
      drawer.classList.add('hidden');
    }
  }, 300);
}

function renderCart() {
  const symbol = getSymbol();
  const { count, subtotal, savings } = getCartTotals();

  const countEl = document.getElementById('cart-count');
  const subtotalEl = document.getElementById('cart-subtotal');
  const savingsRow = document.getElementById('cart-savings-row');
  const savingsAmt = document.getElementById('cart-savings-amount');
  const checkoutBtn = document.getElementById('open-checkout-btn');
  const floatingBtn = document.getElementById('floating-cart-btn');
  const floatingCount = document.getElementById('floating-cart-count');
  const floatingTotal = document.getElementById('floating-cart-total');

  if (countEl) countEl.textContent = String(count);
  if (subtotalEl) subtotalEl.textContent = formatCurrency(subtotal, symbol);

  if (floatingBtn) floatingBtn.classList.toggle('hidden', count === 0);
  if (floatingCount) floatingCount.textContent = String(count);
  if (floatingTotal) floatingTotal.textContent = formatCurrency(subtotal, symbol);

  if (savingsRow && savingsAmt) {
    if (savings > 0) {
      savingsRow.classList.remove('hidden');
      savingsRow.classList.add('flex');
      savingsAmt.textContent = `- ${formatCurrency(savings, symbol)}`;
    } else {
      savingsRow.classList.add('hidden');
      savingsRow.classList.remove('flex');
    }
  }

  if (checkoutBtn) checkoutBtn.disabled = count === 0;

  const freeMin = Number(state.config?.envios?.monto_envio_gratis ?? 180);
  const freeMsg = document.getElementById('free-shipping-msg');
  const freeBar = document.getElementById('free-shipping-bar');
  if (freeMsg && freeBar) {
    const progress = Math.min(100, Math.round((subtotal / freeMin) * 100));
    freeBar.style.width = `${progress}%`;
    if (subtotal >= freeMin && subtotal > 0) {
      freeMsg.innerHTML = '🎉 <strong>¡Felicidades!</strong> Tu pedido califica para <strong>envío GRATIS</strong>';
    } else {
      const remaining = Math.max(0, freeMin - subtotal);
      freeMsg.innerHTML = `Te faltan <strong>${formatCurrency(remaining, symbol)}</strong> para obtener envío GRATIS`;
    }
  }

  const container = document.getElementById('cart-items-container');
  if (!container) return;

  if (state.cart.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 px-4 space-y-3">
        <div class="w-14 h-14 mx-auto rounded-full bg-theme-primary flex items-center justify-center text-2xl">🛍️</div>
        <p class="brand-heading text-lg font-bold text-theme-primary">Tu bolsa está vacía</p>
        <p class="text-xs text-theme-muted max-w-xs mx-auto">
          Explora nuestros modelos Wide Leg, Flare y Straight para empezar tu pedido.
        </p>
      </div>
    `;
    return;
  }

  container.innerHTML = state.cart
    .map((item) => {
      const lineTotal = item.precio_efectivo * item.cantidad;
      const lineRegular = item.precio_regular * item.cantidad;
      const hasDiscount = item.precio_regular > item.precio_efectivo;
      return `
        <div class="flex gap-3 p-3 rounded-xl border border-theme bg-white">
          <img
            src="${escapeHtml(normalizeAssetPath(item.imagen))}"
            alt="${escapeHtml(item.nombre)}"
            class="w-16 h-20 sm:w-20 sm:h-24 object-contain rounded-lg shrink-0 bg-white border border-theme p-0.5"
          />
          <div class="flex-1 min-w-0 flex flex-col justify-between">
            <div>
              <div class="flex items-start justify-between gap-2">
                <h4 class="text-xs sm:text-sm font-bold text-theme-primary leading-snug truncate">
                  ${escapeHtml(item.nombre)}
                </h4>
                <button
                  type="button"
                  data-remove-item="${escapeHtml(item.key)}"
                  aria-label="Eliminar ${escapeHtml(item.nombre)}"
                  class="text-xs text-stone-400 hover:text-red-600 transition shrink-0"
                >
                  ✕
                </button>
              </div>
              <p class="text-[11px] text-theme-muted flex items-center gap-1.5 mt-1">
                <span class="inline-block w-2.5 h-2.5 rounded-full border border-black/15" style="background-color: ${escapeHtml(item.color_hex)}"></span>
                ${escapeHtml(item.color)} · Talla ${escapeHtml(item.talla)}
              </p>
            </div>

            <div class="flex items-center justify-between pt-2">
              <div class="inline-flex items-center border border-theme rounded-full">
                <button type="button" data-qty-delta="-1" data-item-key="${escapeHtml(item.key)}" class="w-6 h-6 text-xs font-bold hover:bg-black/5 rounded-l-full">−</button>
                <span class="px-2 text-xs font-bold">${item.cantidad}</span>
                <button type="button" data-qty-delta="1" data-item-key="${escapeHtml(item.key)}" class="w-6 h-6 text-xs font-bold hover:bg-black/5 rounded-r-full">+</button>
              </div>
              <div class="text-right">
                ${hasDiscount ? `<span class="block text-[11px] text-theme-muted line-through">${formatCurrency(lineRegular, symbol)}</span>` : ''}
                <span class="text-sm font-extrabold text-theme-primary">${formatCurrency(lineTotal, symbol)}</span>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-qty-delta]').forEach((btn) => {
    btn.addEventListener('click', () => updateCartItemQty(btn.dataset.itemKey, Number(btn.dataset.qtyDelta)));
  });

  container.querySelectorAll('[data-remove-item]').forEach((btn) => {
    btn.addEventListener('click', () => removeCartItem(btn.dataset.removeItem));
  });
}

/* ============================================================================
   Modal Pedido Rápido Perú
   ============================================================================ */
function initCheckoutFields() {
  const deptSelect = document.getElementById('customer-department');
  if (deptSelect) {
    deptSelect.innerHTML = PERU_DEPARTMENTS.map(
      (dept) => `<option value="${escapeHtml(dept)}" ${dept === 'Lima' ? 'selected' : ''}>${escapeHtml(dept)}</option>`
    ).join('');
  }

  const payContainer = document.getElementById('payment-methods-container');
  const methods = state.config?.metodos_pago || [
    { id: 'Yape / Plin', nombre: 'Yape / Plin', detalle: 'Inmediato' },
    { id: 'Transferencia Bancaria', nombre: 'Transferencia', detalle: 'BCP / Interbank' },
    { id: 'Contraentrega', nombre: 'Contraentrega', detalle: 'Solo Lima' }
  ];

  if (payContainer) {
    payContainer.innerHTML = methods
      .map(
        (m, idx) => `
          <label class="cursor-pointer flex items-start gap-2 p-2.5 rounded-xl border border-theme hover:border-[#4A1818] transition has-[:checked]:border-[#4A1818] has-[:checked]:bg-[#F4B6C9]/25">
            <input type="radio" name="metodo_pago" value="${escapeHtml(m.id)}" ${idx === 0 ? 'checked' : ''} class="mt-0.5 accent-[#4A1818]" />
            <div>
              <span class="block text-xs font-bold text-theme-primary leading-tight">${escapeHtml(m.nombre)}</span>
              <span class="block text-[10px] text-theme-muted mt-0.5">${escapeHtml(m.detalle || '')}</span>
            </div>
          </label>
        `
      )
      .join('');
  }
}

function updateCheckoutSummary() {
  const symbol = getSymbol();
  const { count, subtotal, savings } = getCartTotals();
  const form = document.getElementById('checkout-form');
  if (!form) return;

  const department = form.departamento?.value || 'Lima';
  const deliveryType = form.querySelector('input[name="tipo_entrega"]:checked')?.value || 'delivery';
  const paymentMethod = form.querySelector('input[name="metodo_pago"]:checked')?.value || '';

  const shippingInfo = calculateShipping({
    subtotal,
    department,
    deliveryType,
    shippingConfig: state.config?.envios
  });

  const tarifas = state.config?.envios?.tarifas || {};
  const local = isLimaOrCallao(department);
  const deliveryHint = document.getElementById('delivery-rate-hint');
  const agencyHint = document.getElementById('agency-rate-hint');
  const addrLabel = document.getElementById('address-label');
  const addrInput = document.getElementById('customer-address');

  if (deliveryHint) {
    const rate = local ? tarifas.delivery_lima : tarifas.delivery_provincia;
    deliveryHint.textContent = shippingInfo.isFree && deliveryType === 'delivery'
      ? '¡GRATIS en este pedido!'
      : `Tarifa: ${formatCurrency(rate ?? 10, symbol)}`;
  }

  if (agencyHint) {
    const rate = local ? tarifas.agencia_lima : tarifas.agencia_provincia;
    agencyHint.textContent = shippingInfo.isFree && deliveryType === 'agencia'
      ? '¡GRATIS en este pedido!'
      : `Shalom / Olva: ${formatCurrency(rate ?? 12, symbol)}`;
  }

  if (addrLabel && addrInput) {
    if (deliveryType === 'agencia') {
      addrLabel.textContent = 'Agencia Shalom u Olva de preferencia y sede *';
      addrInput.placeholder = 'Ej. Shalom sede Miraflores / Olva sede Trujillo Centro';
    } else {
      addrLabel.textContent = 'Dirección exacta y referencia *';
      addrInput.placeholder = 'Av. / Jr. / Calle, número, dpto y referencia...';
    }
  }

  const codWarning = document.getElementById('cod-warning');
  if (codWarning) {
    codWarning.classList.toggle('hidden', !(paymentMethod.toLowerCase().includes('contraentrega') && !local));
  }

  const countEl = document.getElementById('checkout-items-count');
  const previewEl = document.getElementById('checkout-items-preview');
  if (countEl) countEl.textContent = `${count} ${count === 1 ? 'prenda' : 'prendas'}`;
  if (previewEl) {
    previewEl.innerHTML = state.cart
      .map(
        (i) => `
          <div class="flex justify-between gap-2">
            <span class="truncate">• ${escapeHtml(i.nombre)} (${escapeHtml(i.color)}, Talla ${escapeHtml(i.talla)}) ×${i.cantidad}</span>
            <span class="font-semibold shrink-0">${formatCurrency(i.precio_efectivo * i.cantidad, symbol)}</span>
          </div>
        `
      )
      .join('');
  }

  document.getElementById('summary-subtotal').textContent = formatCurrency(subtotal, symbol);
  document.getElementById('summary-shipping-label').textContent = shippingInfo.label;

  const shipEl = document.getElementById('summary-shipping');
  if (shipEl) {
    shipEl.textContent = shippingInfo.isFree ? 'GRATIS' : formatCurrency(shippingInfo.cost, symbol);
    shipEl.classList.toggle('text-emerald-600', shippingInfo.isFree);
  }

  const savRow = document.getElementById('summary-savings-row');
  const savVal = document.getElementById('summary-savings');
  if (savRow && savVal) {
    if (savings > 0) {
      savRow.classList.remove('hidden');
      savRow.classList.add('flex');
      savVal.textContent = `- ${formatCurrency(savings, symbol)}`;
    } else {
      savRow.classList.add('hidden');
      savRow.classList.remove('flex');
    }
  }

  document.getElementById('summary-total').textContent = formatCurrency(subtotal + shippingInfo.cost, symbol);
}

function openCheckoutModal() {
  if (state.cart.length === 0) return;
  closeCartDrawer();
  document.getElementById('checkout-error')?.classList.add('hidden');
  document.getElementById('checkout-success-box')?.classList.add('hidden');
  updateCheckoutSummary();

  const modal = document.getElementById('checkout-modal');
  modal?.classList.add('is-open');
  modal?.setAttribute('aria-hidden', 'false');
}

function closeCheckoutModal() {
  const modal = document.getElementById('checkout-modal');
  modal?.classList.remove('is-open');
  modal?.setAttribute('aria-hidden', 'true');
}

function handleCheckoutSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const errorEl = document.getElementById('checkout-error');

  const nombre = form.nombre.value.trim();
  const celular = form.celular.value.replace(/\s+/g, '').trim();
  const departamento = form.departamento.value;
  const distrito = form.distrito.value.trim();
  const tipo_entrega = form.querySelector('input[name="tipo_entrega"]:checked')?.value || 'delivery';
  const direccion = form.direccion.value.trim();
  const metodo_pago = form.querySelector('input[name="metodo_pago"]:checked')?.value || 'Yape / Plin';

  const showError = (msg) => {
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.classList.remove('hidden');
    }
  };

  if (nombre.length < 3) return showError('Por favor ingresa tu nombre completo.');
  if (!/^9\d{8}$/.test(celular)) return showError('Ingresa un número celular peruano válido de 9 dígitos (ej. 987654321).');
  if (distrito.length < 2) return showError('Por favor indica tu distrito o ciudad.');
  if (direccion.length < 5) return showError('Ingresa tu dirección exacta o agencia Shalom/Olva de preferencia.');

  errorEl?.classList.add('hidden');

  const { subtotal, savings } = getCartTotals();
  const shippingInfo = calculateShipping({
    subtotal,
    department: departamento,
    deliveryType: tipo_entrega,
    shippingConfig: state.config?.envios
  });

  const payload = {
    items: state.cart,
    customer: { nombre, celular, departamento, distrito, tipo_entrega, direccion, metodo_pago },
    totals: {
      subtotal,
      savings,
      shippingCost: shippingInfo.cost,
      shippingLabel: shippingInfo.label,
      isFreeShipping: shippingInfo.isFree,
      grandTotal: subtotal + shippingInfo.cost
    }
  };

  const result = processCheckoutOrder(payload, state.config);
  state.lastWhatsAppText = result.messageText;

  const successBox = document.getElementById('checkout-success-box');
  const directLink = document.getElementById('whatsapp-direct-link');
  if (directLink) directLink.href = result.whatsappUrl;
  successBox?.classList.remove('hidden');
}

/* ============================================================================
   Eventos e Inicialización
   ============================================================================ */
function bindEvents() {
  document.querySelectorAll('[data-nav-cat], [data-quick-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeCategory = btn.dataset.navCat || btn.dataset.quickCat || 'Todo';
      renderFilters();
      renderCatalog();
      document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
    });
  });

  const desktopSearch = document.getElementById('search-input-desktop');
  const mobileSearch = document.getElementById('search-input-mobile');

  const onSearchInput = (value, source) => {
    state.searchQuery = value;
    if (source !== desktopSearch && desktopSearch) desktopSearch.value = value;
    if (source !== mobileSearch && mobileSearch) mobileSearch.value = value;
    renderCatalog();
  };

  desktopSearch?.addEventListener('input', (e) => onSearchInput(e.target.value, desktopSearch));
  mobileSearch?.addEventListener('input', (e) => onSearchInput(e.target.value, mobileSearch));

  document.getElementById('clear-search-btn')?.addEventListener('click', () => onSearchInput('', null));

  document.getElementById('reset-filters-btn')?.addEventListener('click', () => {
    state.activeCategory = 'Todo';
    state.activeSize = 'Todas';
    onSearchInput('', null);
    renderFilters();
    renderCatalog();
  });

  document.getElementById('sort-select')?.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderCatalog();
  });

  document.getElementById('cart-open-btn')?.addEventListener('click', openCartDrawer);
  document.getElementById('floating-cart-btn')?.addEventListener('click', openCartDrawer);
  document.getElementById('cart-close-btn')?.addEventListener('click', closeCartDrawer);
  document.getElementById('cart-backdrop')?.addEventListener('click', closeCartDrawer);

  document.getElementById('modal-close-btn')?.addEventListener('click', closeProductModal);
  document.getElementById('product-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'product-modal') closeProductModal();
  });

  document.getElementById('open-checkout-btn')?.addEventListener('click', openCheckoutModal);
  document.getElementById('checkout-close-btn')?.addEventListener('click', closeCheckoutModal);
  document.getElementById('checkout-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'checkout-modal') closeCheckoutModal();
  });

  const checkoutForm = document.getElementById('checkout-form');
  checkoutForm?.addEventListener('change', updateCheckoutSummary);
  checkoutForm?.addEventListener('submit', handleCheckoutSubmit);

  document.getElementById('copy-order-btn')?.addEventListener('click', async () => {
    if (!state.lastWhatsAppText) return;
    try {
      await navigator.clipboard.writeText(state.lastWhatsAppText);
      showToast('Resumen copiado al portapapeles');
    } catch {
      showToast('No se pudo copiar automáticamente');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeProductModal();
      closeCheckoutModal();
      closeCartDrawer();
    }
  });
}

async function initApp() {
  state.cart = loadCart();

  try {
    await loadStoreData();
  } catch (err) {
    console.error(err);
    const grid = document.getElementById('products-grid');
    if (grid) {
      grid.innerHTML = `
        <div class="col-span-full bg-white border border-theme rounded-2xl p-6 text-center space-y-2">
          <p class="font-bold text-theme-primary">Abre la tienda desde Abrir-Tienda-IVONDI.cmd o Netlify</p>
          <p class="text-xs text-theme-muted">Por seguridad del navegador, la lectura de archivos JSON requiere servidor HTTP.</p>
        </div>
      `;
    }
  }

  renderTicker();
  renderBanner();
  renderFooterInfo();
  initCheckoutFields();
  bindEvents();
  renderFilters();
  renderCatalog();
  renderCart();
}

document.addEventListener('DOMContentLoaded', initApp);
