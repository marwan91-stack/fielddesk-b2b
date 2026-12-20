// FieldDesk — Offline-First Trilingual B2B Tablet Store (AR / HE / EN · ₪ ILS · 18% VAT)
(function () {
  const { StoreDB, Icons, I18N } = window;
  const { t, statusLabel, backdropLabel } = I18N;

  const STATUSES = ['Draft', 'Confirmed', 'Delivered', 'Paid'];
  const UNIT_PRESETS_BY_LANG = {
    ar: ['قطعة', 'صندوق', 'صندوق (6 قطع)', 'عبوة (6 قطع)', 'كرتون (4 قطع)', 'كرتون (12 قطعة)', 'طقم', 'كغم'],
    he: ['יחידה', 'קופסה', 'קופסה (6 יח׳)', 'מארז (6 יח׳)', 'קרטון (4 יח׳)', 'קרטון (12 יח׳)', 'סט', 'ק״ג'],
    en: ['piece', 'box', 'box (6 pcs)', 'pack (6 pcs)', 'case (4 pcs)', 'case (12 pcs)', 'set', 'kg']
  };
  const CAT_COLORS = ['#145345', '#1D4ED8', '#B45309', '#7C3AED', '#BE123C', '#0F766E', '#3F3F46', '#C2410C'];

  const state = {
    view: 'showroom', // showroom | order | catalogue | buyers | orders | settings
    categories: [],
    products: [],
    buyers: [],
    orders: [],
    settings: { ...StoreDB.DEFAULT_SETTINGS },
    draft: { id: 'active', buyerId: null, items: [], discountType: 'percent', discountValue: 0, notes: '' },

    searchQuery: '',
    selectedCategory: 'all',
    catalogueSearch: '',
    catalogueCategory: 'all',
    buyerSearch: '',
    orderSearch: '',
    orderStatusFilter: 'all',
    activeBuyerDetailId: null,
    activeOrderId: null,

    isOnline: navigator.onLine,
    deferredInstallPrompt: null,
    isStandalone: window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true,
    swStatus: 'not-supported',
    storagePersisted: null
  };

  // ---------- Helpers ----------
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function unitPresets() {
    return UNIT_PRESETS_BY_LANG[I18N.getLang()] || UNIT_PRESETS_BY_LANG.en;
  }

  function moneyPlain(val) {
    const n = Number(val) || 0;
    const formatted = n.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    return `${state.settings.currencySymbol || '₪'}${formatted}`;
  }

  function money(val) {
    return `<span class="ltr tabular">${esc(moneyPlain(val))}</span>`;
  }

  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleDateString(I18N.dateLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return new Date(ts).toLocaleDateString('en-GB');
    }
  }

  function initials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || '')
      .join('');
  }

  function getCategory(id) {
    return state.categories.find((c) => c.id === id) || null;
  }

  function getProduct(id) {
    return state.products.find((p) => p.id === id) || null;
  }

  function getBuyer(id) {
    return state.buyers.find((b) => b.id === id) || null;
  }

  function toast(message) {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${Icons.check()} <span>${esc(message)}</span>`;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2500);
  }

  function renderLangSwitcher(variant = 'light') {
    const cur = I18N.getLang();
    const isDark = variant === 'dark';
    const isFull = variant === 'full';
    return `
      <div class="lang-switcher ${isDark ? 'on-dark' : ''}" role="group" aria-label="Language switcher">
        ${I18N.LANGS.map(
          (l) => `<button type="button" class="lang-pill ${cur === l.code ? 'active' : ''}" data-set-lang="${l.code}" title="${esc(l.label)}">${esc(isFull ? l.label : l.short)}</button>`
        ).join('')}
      </div>
    `;
  }

  function bindLangSwitchers(container = document) {
    container.querySelectorAll('[data-set-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.setLang;
        if (next === I18N.getLang()) return;
        I18N.setLang(next);
        render();
      });
    });
  }

  function getDraftSummary() {
    let subtotal = 0;
    let totalUnits = 0;
    state.draft.items.forEach((it) => {
      subtotal += (Number(it.unitPrice) || 0) * (Number(it.qty) || 0);
      totalUnits += Number(it.qty) || 0;
    });
    const dVal = Math.max(0, Number(state.draft.discountValue) || 0);
    const discountAmount =
      state.draft.discountType === 'percent'
        ? subtotal * Math.min(dVal, 100) / 100
        : Math.min(dVal, subtotal);
    const afterDiscount = Math.max(0, subtotal - discountAmount);
    const taxRate = Math.max(0, Number(state.settings.taxRate) || 0);
    const taxAmount = afterDiscount * taxRate / 100;
    const total = afterDiscount + taxAmount;
    return { subtotal, totalUnits, lineCount: state.draft.items.length, discountAmount, taxRate, taxAmount, total };
  }

  function getProductQtyInDraft(productId, variantId = null) {
    if (variantId !== null) {
      const found = state.draft.items.find((i) => i.productId === productId && i.variantId === variantId);
      return found ? found.qty : 0;
    }
    return state.draft.items
      .filter((i) => i.productId === productId)
      .reduce((acc, i) => acc + (Number(i.qty) || 0), 0);
  }

  async function saveDraft() {
    state.draft.id = 'active';
    await StoreDB.put('draft', state.draft);
    renderNav();
  }

  async function setLineQty(product, variant, newQty) {
    const qty = Math.max(0, Math.floor(Number(newQty) || 0));
    const variantId = variant ? variant.id : null;
    const idx = state.draft.items.findIndex((i) => i.productId === product.id && i.variantId === variantId);

    if (qty === 0) {
      if (idx !== -1) state.draft.items.splice(idx, 1);
    } else {
      const unitPrice =
        variant && variant.price !== null && variant.price !== '' && !Number.isNaN(Number(variant.price))
          ? Number(variant.price)
          : Number(product.price) || 0;
      const entry = {
        productId: product.id,
        variantId,
        name: product.name,
        variantLabel: variant ? variant.label : '',
        sku: (variant && variant.sku) || product.sku || '',
        unit: product.unit || t('unitDefault'),
        unitPrice,
        qty
      };
      if (idx !== -1) state.draft.items[idx] = entry;
      else state.draft.items.push(entry);
    }
    await saveDraft();
  }

  function formatOrderShareText(order) {
    const s = state.settings;
    const b = order.buyerSnapshot || {};
    const lines = [
      `*${t('shareOrderHeader', { store: s.storeName, num: order.orderNumber })}*`,
      s.taxId ? t('shareSellerTax', { id: s.taxId }) : '',
      t('shareDate', { date: fmtDate(order.createdAt), status: statusLabel(order.status) }),
      b.company ? t('shareBuyer', { name: `${b.company}${b.contactName ? ' (' + b.contactName + ')' : ''}` }) : '',
      b.taxId ? t('shareBuyerTax', { id: b.taxId }) : '',
      `-------------------------`,
      ...order.items.map((it) => {
        const v = it.variantLabel ? ` [${it.variantLabel}]` : '';
        const sku = it.sku ? ` (${it.sku})` : '';
        return `• ${it.qty} × ${it.name}${v}${sku} @ ${moneyPlain(it.unitPrice)}/${it.unit} = ${moneyPlain(it.qty * it.unitPrice)}`;
      }),
      `-------------------------`,
      t('shareSub', { val: moneyPlain(order.subtotal) }),
      order.discountAmount > 0 ? t('shareDisc', { val: moneyPlain(order.discountAmount) }) : '',
      order.taxAmount > 0 ? t('shareVat', { rate: order.taxRate, val: moneyPlain(order.taxAmount) }) : '',
      `*${t('shareTotal', { val: moneyPlain(order.total) })}*`,
      order.notes ? `\n${t('shareNotes', { notes: order.notes })}` : ''
    ];
    return lines.filter(Boolean).join('\n');
  }

  // ---------- Load Data ----------
  async function loadAll() {
    await StoreDB.seedIfEmpty();
    const [categories, products, buyers, orders, settings, draft] = await Promise.all([
      StoreDB.getAll('categories'),
      StoreDB.getAll('products'),
      StoreDB.getAll('buyers'),
      StoreDB.getAll('orders'),
      StoreDB.get('settings', 'store'),
      StoreDB.get('draft', 'active')
    ]);
    state.categories = categories.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    state.products = products.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    state.buyers = buyers.sort((a, b) => a.company.localeCompare(b.company));
    state.orders = orders.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    state.settings = { ...StoreDB.DEFAULT_SETTINGS, ...(settings || {}) };
    state.draft = draft || { id: 'active', buyerId: state.buyers[0]?.id || null, items: [], discountType: 'percent', discountValue: 0, notes: '' };
  }

  // ---------- Navigation ----------
  function renderNav() {
    const { totalUnits } = getDraftSummary();
    const navItems = [
      { id: 'showroom', label: t('navShowroom'), icon: Icons.grid() },
      { id: 'order', label: t('navOrder'), icon: Icons.bag(), badge: totalUnits > 0 ? totalUnits : null },
      { id: 'catalogue', label: t('navCatalogue'), icon: Icons.layers() },
      { id: 'buyers', label: t('navBuyers'), icon: Icons.users() },
      { id: 'orders', label: t('navOrders'), icon: Icons.fileText() },
      { id: 'settings', label: t('navSettings'), icon: Icons.settings() }
    ];

    const rail = document.getElementById('nav-rail');
    rail.innerHTML = `
      <div class="nav-brand" title="${esc(state.settings.storeName)}">${Icons.package()}</div>
      <div class="nav-links">
        ${navItems
          .map(
            (n) => `
          <button class="nav-btn ${state.view === n.id ? 'active' : ''}" data-nav="${n.id}" aria-label="${esc(n.label)}">
            ${n.icon}
            <span>${esc(n.label)}</span>
            ${n.badge ? `<span class="nav-badge">${n.badge}</span>` : ''}
          </button>`
          )
          .join('')}
      </div>
      ${renderLangSwitcher('dark')}
      <div class="nav-offline ${state.isOnline ? '' : 'is-offline'}">
        <span class="nav-offline-dot"></span>
        <span>${state.isOnline ? t('statusLocal') : t('statusOffline')}</span>
      </div>
    `;

    rail.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.nav;
        state.activeBuyerDetailId = null;
        state.activeOrderId = null;
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    });
    bindLangSwitchers(rail);
  }

  // ---------- Modal Helper ----------
  function openModal({ title, bodyHtml, footerHtml = '', wide = false, onMount = null }) {
    const root = document.getElementById('modal-root');
    root.classList.remove('hidden');
    root.innerHTML = `
      <div class="modal-sheet ${wide ? 'wide' : ''}" role="document">
        <div class="modal-header">
          <h2 class="modal-title">${esc(title)}</h2>
          <button class="icon-btn" data-close-modal aria-label="${esc(t('close'))}">${Icons.x()}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    `;
    root.querySelectorAll('[data-close-modal]').forEach((el) => el.addEventListener('click', closeModal));
    root.onclick = (e) => {
      if (e.target === root) closeModal();
    };
    if (onMount) onMount(root);
  }

  function closeModal() {
    const root = document.getElementById('modal-root');
    root.classList.add('hidden');
    root.innerHTML = '';
    root.onclick = null;
  }

  // ---------- Active Buyer Bar ----------
  function renderBuyerBar() {
    const activeBuyer = getBuyer(state.draft.buyerId);
    return `
      <div class="buyer-bar">
        <div class="buyer-bar-left">
          <div class="buyer-avatar">${activeBuyer ? esc(initials(activeBuyer.company)) : Icons.user()}</div>
          <div style="min-width:0;flex:1;">
            <div class="buyer-bar-label">${t('activeBuyer')}</div>
            <select id="active-buyer-select" class="buyer-select" aria-label="${esc(t('activeBuyer'))}">
              <option value="">${t('walkInBuyer')}</option>
              ${state.buyers
                .map(
                  (b) => `<option value="${esc(b.id)}" ${b.id === state.draft.buyerId ? 'selected' : ''}>${esc(b.company)}${b.contactName ? ` · ${esc(b.contactName)}` : ''}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>
        <div class="header-actions">
          <button class="btn btn-soft btn-sm" id="quick-add-buyer-btn">${Icons.plus()} ${t('newBuyer')}</button>
        </div>
      </div>
    `;
  }

  function bindBuyerBar(container) {
    const sel = container.querySelector('#active-buyer-select');
    if (sel) {
      sel.addEventListener('change', async () => {
        state.draft.buyerId = sel.value || null;
        await saveDraft();
        render();
      });
    }
    const addBtn = container.querySelector('#quick-add-buyer-btn');
    if (addBtn) {
      addBtn.addEventListener('click', () => openBuyerFormModal(null, async (newBuyer) => {
        state.draft.buyerId = newBuyer.id;
        await saveDraft();
        render();
      }));
    }
  }

  // ---------- Save to Home Screen ----------
  function isIOSDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  async function handleAddToHomeScreen() {
    if (state.isStandalone) {
      toast(t('pwaAlreadyInstalled'));
      return;
    }
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        toast(t('pwaAddedToast'));
        state.isStandalone = true;
      }
      state.deferredInstallPrompt = null;
      render();
      return;
    }
    const isIOS = isIOSDevice();
    openModal({
      title: t('a2hsTitle'),
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;align-items:center;gap:14px;background:var(--bg);padding:14px;border-radius:14px;">
            <img src="./icons/apple-touch-icon-152.png" alt="FieldDesk" style="width:56px;height:56px;border-radius:14px;flex-shrink:0;box-shadow:var(--shadow-sm);" />
            <div>
              <div style="font-weight:800;font-size:16px;">${esc(state.settings.storeName)}</div>
              <div style="font-size:13px;color:var(--ink-secondary);">${t('a2hsSub')}</div>
            </div>
          </div>

          ${
            isIOS
              ? `<div style="font-size:14.5px;line-height:1.9;background:var(--accent-soft);color:var(--accent);padding:14px 16px;border-radius:14px;">
                  <strong>${t('a2hsIosTitle')}</strong><br/>
                  ${t('a2hsIosStep1')}<br/>
                  ${t('a2hsIosStep2')}<br/>
                  ${t('a2hsIosStep3')}
                </div>`
              : `<div style="font-size:14.5px;line-height:1.9;background:var(--accent-soft);color:var(--accent);padding:14px 16px;border-radius:14px;">
                  <strong>${t('a2hsOtherTitle')}</strong><br/>
                  ${t('a2hsOtherIos')}<br/>
                  ${t('a2hsOtherAndroid')}
                </div>`
          }

          <div style="font-size:12.5px;color:var(--ink-muted);line-height:1.6;">${t('a2hsHttpsNote')}</div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="copy-app-url-btn">${Icons.copy()} ${t('copyAppUrl')}</button>
        <button type="button" class="btn btn-primary" data-close-modal>${t('okBtn')}</button>
      `,
      onMount: (root) => {
        root.querySelector('#copy-app-url-btn')?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(location.href);
            toast(t('toastUrlCopied'));
          } catch {
            toast(t('toastCopyFail'));
          }
        });
      }
    });
  }

  // ---------- 1: Showroom ----------
  function renderShowroom(main) {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.products.filter((p) => {
      const catOk = state.selectedCategory === 'all' || p.categoryId === state.selectedCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q) ||
        (p.variants || []).some((v) => (v.label || '').toLowerCase().includes(q) || (v.sku || '').toLowerCase().includes(q))
      );
    });

    const summary = getDraftSummary();
    const sub = summary.taxRate > 0 ? t('showroomSubWithTax', { tax: summary.taxRate }) : t('showroomSubNoTax');

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(state.settings.storeName)}</h1>
          <p class="page-subtitle">${esc(sub)}</p>
        </div>
        <div class="header-actions">
          ${renderLangSwitcher('light')}
          ${!state.isStandalone ? `<button class="btn btn-soft btn-sm" id="showroom-install-btn">${Icons.download()} ${t('saveToHome')}</button>` : ''}
          <button class="btn btn-secondary btn-sm" id="go-add-product-btn">${Icons.plus()} ${t('addItem')}</button>
          <button class="btn btn-primary btn-sm" id="go-order-pad-btn">${Icons.bag()} ${t('orderPadBtn')} ${summary.totalUnits ? `(${summary.totalUnits})` : ''}</button>
        </div>
      </div>

      ${renderBuyerBar()}

      <div class="toolbar">
        <div class="search-row">
          <div class="search-box">
            ${Icons.search()}
            <input id="showroom-search" class="search-input" type="search" placeholder="${esc(t('showroomSearch'))}" value="${esc(state.searchQuery)}" />
          </div>
        </div>
        <div class="chip-strip">
          <button class="chip ${state.selectedCategory === 'all' ? 'active' : ''}" data-cat="all">${t('all')} (${state.products.length})</button>
          ${state.categories
            .map((c) => {
              const count = state.products.filter((p) => p.categoryId === c.id).length;
              return `<button class="chip ${state.selectedCategory === c.id ? 'active' : ''}" data-cat="${esc(c.id)}">
                <span class="chip-dot" style="background:${esc(c.color || '#145345')}"></span>
                ${esc(c.name)} (${count})
              </button>`;
            })
            .join('')}
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="card empty-state">
              <div class="empty-state-icon">${Icons.package()}</div>
              <h3>${t('noItemsFound')}</h3>
              <p>${t('noItemsFoundDesc')}</p>
              <button class="btn btn-primary" id="empty-add-item-btn">${Icons.plus()} ${t('addItem')}</button>
            </div>`
          : `<div class="product-grid">
              ${filtered
                .map((p) => {
                  const cat = getCategory(p.categoryId);
                  const qty = getProductQtyInDraft(p.id);
                  const hasVars = p.hasVariants && p.variants && p.variants.length > 0;
                  return `
                  <article class="product-card ${qty > 0 ? 'in-order' : ''}" data-product-card="${esc(p.id)}">
                    <div class="product-media" data-open-product="${esc(p.id)}">
                      ${
                        p.imageDataUrl
                          ? `<img src="${esc(p.imageDataUrl)}" alt="${esc(p.name)}" loading="lazy" />`
                          : `<div class="product-media-placeholder">${Icons.image()}</div>`
                      }
                      ${cat ? `<span class="media-badge"><span class="chip-dot" style="background:${esc(cat.color)}"></span>${esc(cat.name)}</span>` : ''}
                      ${qty > 0 ? `<span class="media-qty-pill">${esc(t('selectedCount', { qty }))}</span>` : ''}
                    </div>
                    <div class="product-body">
                      ${p.sku ? `<div class="product-sku ltr align-start">${esc(p.sku)}</div>` : ''}
                      <h3 class="product-name" data-open-product="${esc(p.id)}">${esc(p.name)}</h3>
                      ${p.notes ? `<p class="product-notes-preview">${esc(p.notes)}</p>` : ''}
                      <div class="product-footer">
                        <div class="product-price-row">
                          <div>
                            <span class="product-price">${money(p.price)}</span>
                            <span class="product-unit">/ ${esc(p.unit || t('unitDefault'))}</span>
                          </div>
                          ${hasVars ? `<span class="variant-count">${esc(t('variantsCount', { n: p.variants.length }))}</span>` : ''}
                        </div>
                        ${
                          hasVars
                            ? `<button class="btn ${qty > 0 ? 'btn-soft' : 'btn-secondary'}" style="width:100%" data-open-product="${esc(p.id)}">
                                ${qty > 0 ? `${Icons.edit()} ${t('editQty', { qty })}` : `${Icons.plus()} ${t('chooseQty')}`}
                              </button>`
                            : `<div class="stepper ${qty > 0 ? 'has-qty' : ''}" data-stepper-prod="${esc(p.id)}">
                                <button type="button" data-dec="${esc(p.id)}" aria-label="-">${Icons.minus()}</button>
                                <input type="number" min="0" inputmode="numeric" value="${qty}" data-qty-input="${esc(p.id)}" aria-label="${esc(p.name)}" />
                                <button type="button" data-inc="${esc(p.id)}" aria-label="+">${Icons.plus()}</button>
                              </div>`
                        }
                      </div>
                    </div>
                  </article>`;
                })
                .join('')}
            </div>`
      }

      ${
        summary.totalUnits > 0
          ? `<div class="floating-cart-bar">
              <div class="floating-cart-info">
                <div class="floating-cart-total">${money(summary.total)}</div>
                <div class="floating-cart-meta">${esc(t('floatingMeta', { units: summary.totalUnits, lines: summary.lineCount }))}${summary.taxRate > 0 ? ` · ${esc(t('inclVat', { tax: summary.taxRate }))}` : ''}</div>
              </div>
              <button class="btn btn-primary" style="background:#E9B872;color:#18181B" id="floating-review-btn">
                ${t('reviewOrder')} ${Icons.chevronRight('flip-rtl')}
              </button>
            </div>`
          : ''
      }
    `;

    bindLangSwitchers(main);
    bindBuyerBar(main);

    const searchInput = main.querySelector('#showroom-search');
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderShowroom(main);
      const next = main.querySelector('#showroom-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    main.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedCategory = btn.dataset.cat;
        renderShowroom(main);
      });
    });

    main.querySelectorAll('[data-open-product]').forEach((el) => {
      el.addEventListener('click', () => {
        const p = getProduct(el.dataset.openProduct);
        if (p) openProductOrderModal(p);
      });
    });

    main.querySelectorAll('[data-inc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const p = getProduct(btn.dataset.inc);
        if (!p) return;
        await setLineQty(p, null, getProductQtyInDraft(p.id, null) + 1);
        renderShowroom(main);
      });
    });

    main.querySelectorAll('[data-dec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const p = getProduct(btn.dataset.dec);
        if (!p) return;
        await setLineQty(p, null, Math.max(0, getProductQtyInDraft(p.id, null) - 1));
        renderShowroom(main);
      });
    });

    main.querySelectorAll('[data-qty-input]').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const p = getProduct(inp.dataset.qtyInput);
        if (!p) return;
        await setLineQty(p, null, inp.value);
        renderShowroom(main);
      });
    });

    main.querySelector('#showroom-install-btn')?.addEventListener('click', handleAddToHomeScreen);
    main.querySelector('#go-add-product-btn')?.addEventListener('click', () => openProductFormModal(null));
    main.querySelector('#empty-add-item-btn')?.addEventListener('click', () => openProductFormModal(null));
    main.querySelector('#go-order-pad-btn')?.addEventListener('click', () => { state.view = 'order'; render(); });
    main.querySelector('#floating-review-btn')?.addEventListener('click', () => { state.view = 'order'; render(); });
  }

  // ---------- Product Quick-Order Modal ----------
  function openProductOrderModal(product) {
    const cat = getCategory(product.categoryId);
    const hasVars = product.hasVariants && product.variants && product.variants.length > 0;
    const tempQty = {};
    if (hasVars) {
      product.variants.forEach((v) => { tempQty[v.id] = getProductQtyInDraft(product.id, v.id); });
    } else {
      tempQty.__single = getProductQtyInDraft(product.id, null);
    }

    function calcModalSubtotal() {
      if (!hasVars) return (tempQty.__single || 0) * (Number(product.price) || 0);
      return product.variants.reduce((sum, v) => {
        const price = v.price !== null && v.price !== '' && !Number.isNaN(Number(v.price)) ? Number(v.price) : Number(product.price) || 0;
        return sum + (tempQty[v.id] || 0) * price;
      }, 0);
    }

    function calcModalUnits() {
      return Object.values(tempQty).reduce((a, b) => a + (Number(b) || 0), 0);
    }

    const bodyHtml = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:18px;align-items:start;">
        <div style="border-radius:14px;overflow:hidden;background:var(--surface-alt);aspect-ratio:4/3;border:1px solid var(--border);">
          ${product.imageDataUrl ? `<img src="${esc(product.imageDataUrl)}" alt="${esc(product.name)}" style="width:100%;height:100%;object-fit:cover;"/>` : `<div class="product-media-placeholder">${Icons.image()}</div>`}
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            ${cat ? `<span class="status-badge" style="background:var(--surface-alt);color:var(--ink)"><span class="chip-dot dot-gap" style="background:${esc(cat.color)};"></span>${esc(cat.name)}</span>` : ''}
            ${product.sku ? `<span class="product-sku ltr">${esc(product.sku)}</span>` : ''}
          </div>
          <div style="font-size:24px;font-weight:800;">${money(product.price)} <span class="product-unit" style="font-size:14px;">/ ${esc(product.unit || t('unitDefault'))}</span></div>
          ${product.notes ? `<p style="margin:4px 0 0;color:var(--ink-secondary);font-size:14px;">${esc(product.notes)}</p>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" style="align-self:flex-start;margin-top:4px;" id="modal-edit-item-link">${Icons.edit()} ${t('editItemDetails')}</button>
        </div>
      </div>

      <div style="margin-top:20px;border-top:1px solid var(--border);padding-top:16px;">
        <div style="font-weight:700;font-size:14px;margin-bottom:10px;">${hasVars ? t('selectQtyPerVariant') : t('selectQty')}</div>
        ${
          hasVars
            ? `<div style="display:flex;flex-direction:column;gap:10px;">
                ${product.variants
                  .map((v) => {
                    const price = v.price !== null && v.price !== '' && !Number.isNaN(Number(v.price)) ? Number(v.price) : Number(product.price) || 0;
                    return `
                    <div style="display:grid;grid-template-columns:1fr auto;gap:12px;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:12px;">
                      <div>
                        <div style="font-weight:700;font-size:14.5px;">${esc(v.label)}</div>
                        <div style="font-size:12px;color:var(--ink-muted);">${v.sku ? `<span class="ltr">${esc(v.sku)}</span> · ` : ''}${money(price)} / ${esc(product.unit || t('unitDefault'))}</div>
                      </div>
                      <div class="stepper ${tempQty[v.id] > 0 ? 'has-qty' : ''}" style="width:142px;">
                        <button type="button" data-vdec="${esc(v.id)}">${Icons.minus()}</button>
                        <input type="number" min="0" inputmode="numeric" value="${tempQty[v.id] || 0}" data-vinp="${esc(v.id)}" />
                        <button type="button" data-vinc="${esc(v.id)}">${Icons.plus()}</button>
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : `<div class="stepper ${tempQty.__single > 0 ? 'has-qty' : ''}" style="max-width:220px;">
                <button type="button" data-vdec="__single">${Icons.minus()}</button>
                <input type="number" min="0" inputmode="numeric" value="${tempQty.__single || 0}" data-vinp="__single" />
                <button type="button" data-vinc="__single">${Icons.plus()}</button>
              </div>`
        }
      </div>
    `;

    const footerHtml = `
      <div class="auto-margin-end">
        <div style="font-size:12px;color:var(--ink-muted);font-weight:600;" id="modal-units-label">${calcModalUnits()} ${esc(product.unit || t('unitGeneric'))}</div>
        <div style="font-size:19px;font-weight:800;" id="modal-sub-label">${money(calcModalSubtotal())}</div>
      </div>
      <button type="button" class="btn btn-secondary" data-close-modal>${t('cancel')}</button>
      <button type="button" class="btn btn-primary" id="save-product-order-btn">${Icons.check()} ${t('updateOrder')}</button>
    `;

    openModal({
      title: product.name,
      bodyHtml,
      footerHtml,
      onMount: (root) => {
        const refreshTotals = () => {
          root.querySelector('#modal-units-label').textContent = `${calcModalUnits()} ${product.unit || t('unitGeneric')}`;
          root.querySelector('#modal-sub-label').innerHTML = money(calcModalSubtotal());
          Object.keys(tempQty).forEach((k) => {
            const inp = root.querySelector(`[data-vinp="${k}"]`);
            if (inp) {
              inp.value = tempQty[k];
              inp.closest('.stepper')?.classList.toggle('has-qty', tempQty[k] > 0);
            }
          });
        };

        root.querySelectorAll('[data-vinc]').forEach((b) =>
          b.addEventListener('click', () => { tempQty[b.dataset.vinc] = (tempQty[b.dataset.vinc] || 0) + 1; refreshTotals(); })
        );
        root.querySelectorAll('[data-vdec]').forEach((b) =>
          b.addEventListener('click', () => { tempQty[b.dataset.vdec] = Math.max(0, (tempQty[b.dataset.vdec] || 0) - 1); refreshTotals(); })
        );
        root.querySelectorAll('[data-vinp]').forEach((inp) =>
          inp.addEventListener('input', () => {
            tempQty[inp.dataset.vinp] = Math.max(0, Math.floor(Number(inp.value) || 0));
            root.querySelector('#modal-units-label').textContent = `${calcModalUnits()} ${product.unit || t('unitGeneric')}`;
            root.querySelector('#modal-sub-label').innerHTML = money(calcModalSubtotal());
            inp.closest('.stepper')?.classList.toggle('has-qty', tempQty[inp.dataset.vinp] > 0);
          })
        );

        root.querySelector('#modal-edit-item-link')?.addEventListener('click', () => {
          closeModal();
          openProductFormModal(product);
        });

        root.querySelector('#save-product-order-btn').addEventListener('click', async () => {
          if (hasVars) {
            for (const v of product.variants) await setLineQty(product, v, tempQty[v.id] || 0);
          } else {
            await setLineQty(product, null, tempQty.__single || 0);
          }
          closeModal();
          toast(t('toastOrderUpdated'));
          render();
        });
      }
    });
  }

  // ---------- 2: Order Pad ----------
  function renderOrderPad(main) {
    const summary = getDraftSummary();
    const activeBuyer = getBuyer(state.draft.buyerId);

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${t('orderPadTitle')}</h1>
          <p class="page-subtitle">${t('orderPadSub')}</p>
        </div>
        <div class="header-actions">
          ${state.draft.items.length > 0 ? `<button class="btn btn-ghost" id="clear-draft-btn">${Icons.trash()} ${t('clearPad')}</button>` : ''}
          <button class="btn btn-secondary" id="back-to-showroom-btn">${Icons.plus()} ${t('addItems')}</button>
        </div>
      </div>

      ${renderBuyerBar()}

      ${
        state.draft.items.length === 0
          ? `<div class="card empty-state">
              <div class="empty-state-icon">${Icons.bag()}</div>
              <h3>${t('orderPadEmpty')}</h3>
              <p>${t('orderPadEmptyDesc')}</p>
              <button class="btn btn-primary" id="empty-browse-btn">${Icons.grid()} ${t('openShowroom')}</button>
            </div>`
          : `<div class="order-layout">
              <div class="card">
                <div class="card-header">
                  <h2 class="card-title">${esc(t('selectedItemsTitle', { units: summary.totalUnits }))}</h2>
                  <span style="font-size:13px;color:var(--ink-muted);">${esc(t('linesCount', { n: summary.lineCount }))}</span>
                </div>
                <div>
                  ${state.draft.items
                    .map((it, idx) => {
                      const prod = getProduct(it.productId);
                      const thumb = prod?.imageDataUrl || '';
                      return `
                      <div class="order-line">
                        ${thumb ? `<img class="order-thumb" src="${esc(thumb)}" alt="" />` : `<div class="order-thumb" style="display:grid;place-items:center;color:var(--ink-muted);">${Icons.image()}</div>`}
                        <div>
                          <div class="order-line-title">${esc(it.name)}</div>
                          <div class="order-line-sub">
                            ${it.variantLabel ? `<strong>${esc(it.variantLabel)}</strong> · ` : ''}
                            ${it.sku ? `<span class="ltr">${esc(it.sku)}</span> · ` : ''}
                            ${money(it.unitPrice)} / ${esc(it.unit)}
                          </div>
                        </div>
                        <div class="order-line-actions" style="display:flex;align-items:center;gap:10px;">
                          <div class="stepper has-qty" style="width:132px;height:40px;">
                            <button type="button" data-d-dec="${idx}">${Icons.minus()}</button>
                            <input type="number" min="0" inputmode="numeric" value="${it.qty}" data-d-inp="${idx}" />
                            <button type="button" data-d-inc="${idx}">${Icons.plus()}</button>
                          </div>
                          <button class="icon-btn danger" data-d-rem="${idx}" aria-label="${esc(t('remove'))}">${Icons.trash()}</button>
                        </div>
                        <div class="order-line-total">${money(it.qty * it.unitPrice)}</div>
                      </div>`;
                    })
                    .join('')}
                </div>
              </div>

              <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px;">
                <h2 class="card-title">${t('orderSummary')}</h2>

                <div class="form-field">
                  <label class="form-label">${t('discount')}</label>
                  <div style="display:grid;grid-template-columns:1fr 96px;gap:8px;">
                    <input class="input tabular" id="draft-discount-val" type="number" min="0" step="0.01" value="${state.draft.discountValue || 0}" />
                    <select class="select" id="draft-discount-type">
                      <option value="percent" ${state.draft.discountType === 'percent' ? 'selected' : ''}>%</option>
                      <option value="fixed" ${state.draft.discountType === 'fixed' ? 'selected' : ''}>${esc(state.settings.currencySymbol || '₪')}</option>
                    </select>
                  </div>
                </div>

                <div class="form-field">
                  <label class="form-label">${t('orderNotes')}</label>
                  <textarea class="textarea" id="draft-notes" placeholder="${esc(t('orderNotesPh'))}">${esc(state.draft.notes || '')}</textarea>
                </div>

                <div>
                  <div class="summary-row"><span>${t('subtotal')}</span><span>${money(summary.subtotal)}</span></div>
                  ${summary.discountAmount > 0 ? `<div class="summary-row"><span>${t('discount')}</span><span style="color:var(--accent)">-${money(summary.discountAmount)}</span></div>` : ''}
                  ${summary.taxRate > 0 ? `<div class="summary-row"><span>${esc(t('vatFull'))} (${summary.taxRate}%)</span><span>${money(summary.taxAmount)}</span></div>` : ''}
                  <div class="summary-row total"><span>${t('grandTotal')}</span><span>${money(summary.total)}</span></div>
                </div>

                ${
                  !activeBuyer
                    ? `<div style="background:var(--warn-soft);color:var(--warn);padding:10px 12px;border-radius:10px;font-size:13px;font-weight:600;">${t('selectBuyerWarn')}</div>`
                    : ''
                }

                <button class="btn btn-primary btn-lg" id="generate-po-btn" style="width:100%;">
                  ${Icons.fileText()} ${t('generatePO')}
                </button>
              </div>
            </div>`
      }
    `;

    bindBuyerBar(main);

    main.querySelector('#back-to-showroom-btn')?.addEventListener('click', () => { state.view = 'showroom'; render(); });
    main.querySelector('#empty-browse-btn')?.addEventListener('click', () => { state.view = 'showroom'; render(); });
    main.querySelector('#clear-draft-btn')?.addEventListener('click', async () => {
      if (!confirm(t('confirmClearPad'))) return;
      state.draft.items = [];
      state.draft.discountValue = 0;
      state.draft.notes = '';
      await saveDraft();
      renderOrderPad(main);
    });

    main.querySelectorAll('[data-d-inc]').forEach((b) =>
      b.addEventListener('click', async () => {
        const it = state.draft.items[Number(b.dataset.dInc)];
        if (it) { it.qty += 1; await saveDraft(); renderOrderPad(main); }
      })
    );
    main.querySelectorAll('[data-d-dec]').forEach((b) =>
      b.addEventListener('click', async () => {
        const idx = Number(b.dataset.dDec);
        const it = state.draft.items[idx];
        if (!it) return;
        if (it.qty <= 1) state.draft.items.splice(idx, 1);
        else it.qty -= 1;
        await saveDraft();
        renderOrderPad(main);
      })
    );
    main.querySelectorAll('[data-d-inp]').forEach((inp) =>
      inp.addEventListener('change', async () => {
        const idx = Number(inp.dataset.dInp);
        const qty = Math.max(0, Math.floor(Number(inp.value) || 0));
        if (qty === 0) state.draft.items.splice(idx, 1);
        else state.draft.items[idx].qty = qty;
        await saveDraft();
        renderOrderPad(main);
      })
    );
    main.querySelectorAll('[data-d-rem]').forEach((b) =>
      b.addEventListener('click', async () => {
        state.draft.items.splice(Number(b.dataset.dRem), 1);
        await saveDraft();
        renderOrderPad(main);
      })
    );

    main.querySelector('#draft-discount-val')?.addEventListener('change', async (e) => {
      state.draft.discountValue = Math.max(0, Number(e.target.value) || 0);
      await saveDraft();
      renderOrderPad(main);
    });
    main.querySelector('#draft-discount-type')?.addEventListener('change', async (e) => {
      state.draft.discountType = e.target.value;
      await saveDraft();
      renderOrderPad(main);
    });
    main.querySelector('#draft-notes')?.addEventListener('input', (e) => {
      state.draft.notes = e.target.value;
      StoreDB.put('draft', state.draft);
    });

    main.querySelector('#generate-po-btn')?.addEventListener('click', async () => {
      let buyer = getBuyer(state.draft.buyerId);
      if (!buyer) {
        openBuyerFormModal(null, async (created) => {
          state.draft.buyerId = created.id;
          await saveDraft();
          await finalizeOrder(created);
        }, t('createBuyerForPO'));
        return;
      }
      await finalizeOrder(buyer);
    });
  }

  async function finalizeOrder(buyer) {
    const summary = getDraftSummary();
    const seq = Number(state.settings.nextOrderSeq) || 1001;
    const prefix = (state.settings.orderPrefix || 'PO').trim();
    const orderNumber = `${prefix}-${seq}`;
    const now = Date.now();

    const order = {
      id: StoreDB.uid('ord'),
      orderNumber,
      buyerId: buyer.id,
      buyerSnapshot: { ...buyer },
      items: state.draft.items.map((i) => ({ ...i })),
      subtotal: summary.subtotal,
      discountType: state.draft.discountType,
      discountValue: Number(state.draft.discountValue) || 0,
      discountAmount: summary.discountAmount,
      taxRate: summary.taxRate,
      taxAmount: summary.taxAmount,
      total: summary.total,
      notes: state.draft.notes || '',
      status: 'Confirmed',
      createdAt: now,
      updatedAt: now
    };

    await StoreDB.put('orders', order);
    state.orders.unshift(order);

    state.settings.nextOrderSeq = seq + 1;
    await StoreDB.put('settings', state.settings);

    state.draft.items = [];
    state.draft.discountValue = 0;
    state.draft.notes = '';
    await saveDraft();

    toast(t('toastPOCreated', { num: orderNumber }));
    state.view = 'orders';
    state.activeOrderId = order.id;
    render();
  }

  // ---------- 3: Catalogue Studio ----------
  function renderCatalogue(main) {
    const q = state.catalogueSearch.trim().toLowerCase();
    const filtered = state.products.filter((p) => {
      const catOk = state.catalogueCategory === 'all' || p.categoryId === state.catalogueCategory;
      if (!catOk) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
    });

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${t('catTitle')}</h1>
          <p class="page-subtitle">${t('catSub')}</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-secondary" id="manage-cats-btn">${Icons.tag()} ${esc(t('categoriesBtn', { n: state.categories.length }))}</button>
          <button class="btn btn-primary" id="new-item-btn">${Icons.plus()} ${t('addItem')}</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-row">
          <div class="search-box">
            ${Icons.search()}
            <input id="cat-search" class="search-input" type="search" placeholder="${esc(t('catSearch'))}" value="${esc(state.catalogueSearch)}" />
          </div>
        </div>
        <div class="chip-strip">
          <button class="chip ${state.catalogueCategory === 'all' ? 'active' : ''}" data-ccat="all">${t('all')} (${state.products.length})</button>
          ${state.categories
            .map(
              (c) => `<button class="chip ${state.catalogueCategory === c.id ? 'active' : ''}" data-ccat="${esc(c.id)}">
                <span class="chip-dot" style="background:${esc(c.color)}"></span>${esc(c.name)}
              </button>`
            )
            .join('')}
        </div>
      </div>

      <div class="card">
        ${
          filtered.length === 0
            ? `<div class="empty-state">
                <div class="empty-state-icon">${Icons.layers()}</div>
                <h3>${t('noCatItems')}</h3>
                <p>${t('noCatItemsDesc')}</p>
                <button class="btn btn-primary" id="empty-cat-add">${Icons.plus()} ${t('addItem')}</button>
              </div>`
            : `<div class="manage-list">
                ${filtered
                  .map((p) => {
                    const cat = getCategory(p.categoryId);
                    const vCount = p.hasVariants && p.variants ? p.variants.length : 0;
                    return `
                    <div class="manage-row">
                      ${
                        p.imageDataUrl
                          ? `<img class="manage-thumb" src="${esc(p.imageDataUrl)}" alt="" />`
                          : `<div class="manage-thumb" style="display:grid;place-items:center;color:var(--ink-muted);">${Icons.image()}</div>`
                      }
                      <div style="min-width:0;">
                        <div style="font-weight:700;font-size:15px;">${esc(p.name)}</div>
                        <div style="font-size:12.5px;color:var(--ink-muted);">
                          ${p.sku ? `<span class="ltr">${esc(p.sku)}</span>` : esc(t('noSku'))}${vCount ? ` · ${esc(t('variantsCount', { n: vCount }))}` : ''}
                        </div>
                      </div>
                      <div class="manage-hide-sm">
                        ${cat ? `<span class="status-badge" style="background:var(--surface-alt);color:var(--ink)"><span class="chip-dot dot-gap" style="background:${esc(cat.color)};"></span>${esc(cat.name)}</span>` : `<span style="color:var(--ink-muted);font-size:13px;">${t('uncategorized')}</span>`}
                      </div>
                      <div class="manage-hide-sm" style="font-weight:800;font-size:15px;">
                        ${money(p.price)}<span style="font-weight:500;font-size:12px;color:var(--ink-muted);"> / ${esc(p.unit || t('unitDefault'))}</span>
                      </div>
                      <div style="display:flex;gap:4px;">
                        <button class="icon-btn" data-edit-prod="${esc(p.id)}" title="${esc(t('edit'))}">${Icons.edit()}</button>
                        <button class="icon-btn" data-dup-prod="${esc(p.id)}" title="${esc(t('copy'))}">${Icons.copy()}</button>
                        <button class="icon-btn danger" data-del-prod="${esc(p.id)}" title="${esc(t('delete'))}">${Icons.trash()}</button>
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>
    `;

    const sInput = main.querySelector('#cat-search');
    sInput.addEventListener('input', (e) => {
      state.catalogueSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderCatalogue(main);
      const next = main.querySelector('#cat-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    main.querySelectorAll('[data-ccat]').forEach((b) => b.addEventListener('click', () => {
      state.catalogueCategory = b.dataset.ccat;
      renderCatalogue(main);
    }));

    main.querySelector('#manage-cats-btn').addEventListener('click', openCategoriesModal);
    main.querySelector('#new-item-btn').addEventListener('click', () => openProductFormModal(null));
    main.querySelector('#empty-cat-add')?.addEventListener('click', () => openProductFormModal(null));

    main.querySelectorAll('[data-edit-prod]').forEach((b) => b.addEventListener('click', () => {
      const p = getProduct(b.dataset.editProd);
      if (p) openProductFormModal(p);
    }));

    main.querySelectorAll('[data-dup-prod]').forEach((b) => b.addEventListener('click', async () => {
      const p = getProduct(b.dataset.dupProd);
      if (!p) return;
      const copy = {
        ...p,
        id: StoreDB.uid('prod'),
        name: `${p.name} ${t('copySuffix')}`,
        sku: p.sku ? `${p.sku}-C` : '',
        variants: (p.variants || []).map((v) => ({ ...v, id: StoreDB.uid('var') })),
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      await StoreDB.put('products', copy);
      state.products.unshift(copy);
      toast(t('toastDuplicated'));
      renderCatalogue(main);
    }));

    main.querySelectorAll('[data-del-prod]').forEach((b) => b.addEventListener('click', async () => {
      const p = getProduct(b.dataset.delProd);
      if (!p || !confirm(t('confirmDelItem', { name: p.name }))) return;
      await StoreDB.del('products', p.id);
      state.products = state.products.filter((x) => x.id !== p.id);
      state.draft.items = state.draft.items.filter((i) => i.productId !== p.id);
      await saveDraft();
      toast(t('toastItemDeleted'));
      renderCatalogue(main);
    }));
  }

  // ---------- Studio Background Remover Modal ----------
  function openBgStudioModal(originalSrc, onApply) {
    const { BgStudio } = window;
    const opts = { tolerance: 32, softness: 1.5, backdrop: 'warm', shadow: true, autoCrop: true, enhance: true };
    let latestOutput = originalSrc;
    let showingOriginal = false;

    const root = document.createElement('div');
    root.className = 'modal-root';
    root.style.zIndex = '120';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.innerHTML = `
      <div class="modal-sheet wide">
        <div class="modal-header">
          <h2 class="modal-title">${t('studioTitle')}</h2>
          <button type="button" class="icon-btn" data-bg-close aria-label="${esc(t('close'))}">${Icons.x()}</button>
        </div>
        <div class="modal-body" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;align-items:start;">
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div style="position:relative;border-radius:14px;overflow:hidden;border:1px solid var(--border);background:var(--surface-alt);aspect-ratio:4/3;">
              <img id="bgs-preview" src="${esc(originalSrc)}" alt="" style="width:100%;height:100%;object-fit:contain;display:block;" />
              <div id="bgs-busy" style="position:absolute;inset:0;background:rgba(255,255,255,0.72);display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--accent);">${t('studioBusy')}</div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" id="bgs-compare-btn">${t('showOriginal')}</button>
              <span style="font-size:12px;color:var(--ink-muted);">${t('studioOfflineNote')}</span>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-field">
              <label class="form-label">${t('studioBackdrop')}</label>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${Object.keys(BgStudio.BACKDROPS)
                  .map((k) => `<button type="button" class="chip ${opts.backdrop === k ? 'active' : ''}" data-bgs-bd="${k}">${esc(backdropLabel(k))}</button>`)
                  .join('')}
              </div>
            </div>

            <div class="form-field">
              <label class="form-label" style="display:flex;justify-content:space-between;">
                <span>${t('studioTol')}</span>
                <span id="bgs-tol-val" class="ltr">${opts.tolerance}</span>
              </label>
              <input type="range" id="bgs-tol" min="5" max="85" step="1" value="${opts.tolerance}" style="width:100%;accent-color:var(--accent);" />
            </div>

            <div class="form-field">
              <label class="form-label" style="display:flex;justify-content:space-between;">
                <span>${t('studioSoft')}</span>
                <span id="bgs-soft-val" class="ltr">${opts.softness}</span>
              </label>
              <input type="range" id="bgs-soft" min="0" max="3" step="0.5" value="${opts.softness}" style="width:100%;accent-color:var(--accent);" />
            </div>

            <div style="display:flex;flex-direction:column;gap:9px;padding-top:4px;border-top:1px solid var(--border);">
              <label style="display:flex;align-items:center;gap:9px;font-size:14px;cursor:pointer;">
                <input type="checkbox" id="bgs-shadow" checked style="width:18px;height:18px;accent-color:var(--accent);" />
                ${t('studioShadow')}
              </label>
              <label style="display:flex;align-items:center;gap:9px;font-size:14px;cursor:pointer;">
                <input type="checkbox" id="bgs-crop" checked style="width:18px;height:18px;accent-color:var(--accent);" />
                ${t('studioCrop')}
              </label>
              <label style="display:flex;align-items:center;gap:9px;font-size:14px;cursor:pointer;">
                <input type="checkbox" id="bgs-enhance" checked style="width:18px;height:18px;accent-color:var(--accent);" />
                ${t('studioEnhance')}
              </label>
            </div>

            <div style="font-size:12px;color:var(--ink-secondary);background:var(--bg);padding:10px 12px;border-radius:10px;line-height:1.55;">${t('studioTip')}</div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-bg-close>${t('cancel')}</button>
          <button type="button" class="btn btn-primary" id="bgs-apply-btn">${Icons.check()} ${t('studioApply')}</button>
        </div>
      </div>
    `;

    document.body.appendChild(root);

    const preview = root.querySelector('#bgs-preview');
    const busy = root.querySelector('#bgs-busy');
    const compareBtn = root.querySelector('#bgs-compare-btn');
    let timer = null;

    const run = async () => {
      busy.style.display = 'flex';
      try {
        latestOutput = await BgStudio.processImageToCatalogue(originalSrc, opts);
        if (!showingOriginal) preview.src = latestOutput;
      } catch {
        toast(t('toastPhotoError'));
      } finally {
        busy.style.display = 'none';
      }
    };

    const scheduleRun = () => { clearTimeout(timer); timer = setTimeout(run, 120); };
    const close = () => root.remove();
    root.querySelectorAll('[data-bg-close]').forEach((b) => b.addEventListener('click', close));
    root.addEventListener('click', (e) => { if (e.target === root) close(); });

    root.querySelectorAll('[data-bgs-bd]').forEach((btn) =>
      btn.addEventListener('click', () => {
        opts.backdrop = btn.dataset.bgsBd;
        root.querySelectorAll('[data-bgs-bd]').forEach((x) => x.classList.toggle('active', x === btn));
        showingOriginal = false;
        compareBtn.textContent = t('showOriginal');
        run();
      })
    );

    root.querySelector('#bgs-tol').addEventListener('input', (e) => {
      opts.tolerance = Number(e.target.value);
      root.querySelector('#bgs-tol-val').textContent = opts.tolerance;
      scheduleRun();
    });
    root.querySelector('#bgs-soft').addEventListener('input', (e) => {
      opts.softness = Number(e.target.value);
      root.querySelector('#bgs-soft-val').textContent = opts.softness;
      scheduleRun();
    });
    root.querySelector('#bgs-shadow').addEventListener('change', (e) => { opts.shadow = e.target.checked; run(); });
    root.querySelector('#bgs-crop').addEventListener('change', (e) => { opts.autoCrop = e.target.checked; run(); });
    root.querySelector('#bgs-enhance').addEventListener('change', (e) => { opts.enhance = e.target.checked; run(); });

    compareBtn.addEventListener('click', () => {
      showingOriginal = !showingOriginal;
      preview.src = showingOriginal ? originalSrc : latestOutput;
      compareBtn.textContent = showingOriginal ? t('showPolished') : t('showOriginal');
    });

    root.querySelector('#bgs-apply-btn').addEventListener('click', () => {
      onApply(latestOutput);
      close();
      toast(t('toastStudioDone'));
    });

    run();
  }

  // ---------- Product Add / Edit Modal ----------
  function openProductFormModal(product) {
    const isEdit = Boolean(product);
    let imageDataUrl = product?.imageDataUrl || '';
    let originalImageDataUrl = product?.imageDataUrl || '';
    let hasVariants = Boolean(product?.hasVariants && product?.variants?.length);
    let variants = (product?.variants || []).map((v) => ({ ...v }));

    const bodyHtml = `
      <form id="product-form" style="display:flex;flex-direction:column;gap:16px;">
        <div class="photo-dropzone" id="photo-dropzone">
          <div class="photo-preview" id="photo-preview">
            ${imageDataUrl ? `<img src="${esc(imageDataUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;"/>` : Icons.image()}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;flex:1;min-width:180px;">
            <div style="font-weight:700;font-size:14px;">${t('productPhoto')}</div>
            <div style="font-size:12.5px;color:var(--ink-muted);">${t('photoHint')}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                ${Icons.upload()} ${t('uploadPhoto')}
                <input type="file" accept="image/*" id="photo-file-input" class="hidden" />
              </label>
              <label class="btn btn-soft btn-sm" style="cursor:pointer;">
                ${Icons.camera()} ${t('cameraBtn')}
                <input type="file" accept="image/*" capture="environment" id="photo-cam-input" class="hidden" />
              </label>
              <button type="button" class="btn btn-primary btn-sm ${imageDataUrl ? '' : 'hidden'}" id="studio-polish-btn">${Icons.star()} ${t('studioBtn')}</button>
              <button type="button" class="btn btn-ghost btn-sm ${imageDataUrl ? '' : 'hidden'}" id="remove-photo-btn">${t('remove')}</button>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--ink-secondary);cursor:pointer;margin-top:2px;">
              <input type="checkbox" id="auto-studio-on-upload" style="width:16px;height:16px;accent-color:var(--accent);" />
              ${t('autoStudioLabel')}
            </label>
          </div>
        </div>

        <div class="form-grid">
          <div class="form-field full">
            <label class="form-label" for="pf-name">${t('itemName')}</label>
            <input class="input" id="pf-name" required value="${esc(product?.name || '')}" placeholder="${esc(t('itemNamePh'))}" />
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-price">${esc(t('priceBeforeTax', { sym: state.settings.currencySymbol || '₪' }))}</label>
            <input class="input tabular" id="pf-price" type="number" step="0.01" min="0" required value="${product?.price ?? ''}" placeholder="0.00" />
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-unit">${t('unitType')}</label>
            <input class="input" id="pf-unit" list="unit-presets" value="${esc(product?.unit || t('unitDefault'))}" placeholder="${esc(t('unitPh'))}" />
            <datalist id="unit-presets">${unitPresets().map((u) => `<option value="${esc(u)}">`).join('')}</datalist>
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-category">${t('categoryLabel')}</label>
            <select class="select" id="pf-category">
              <option value="">${t('uncategorized')}</option>
              ${state.categories.map((c) => `<option value="${esc(c.id)}" ${product?.categoryId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="pf-sku">${t('skuLabel')}</label>
            <input class="input ltr align-start" id="pf-sku" value="${esc(product?.sku || '')}" placeholder="APP-101" />
          </div>
          <div class="form-field full">
            <label class="form-label" for="pf-notes">${t('notesLabel')}</label>
            <textarea class="textarea" id="pf-notes" placeholder="${esc(t('notesPh'))}">${esc(product?.notes || '')}</textarea>
          </div>
        </div>

        <div style="border-top:1px solid var(--border);padding-top:14px;">
          <label style="display:flex;align-items:center;gap:10px;font-weight:700;font-size:14px;cursor:pointer;">
            <input type="checkbox" id="pf-has-variants" ${hasVariants ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);" />
            ${t('hasVariantsLabel')}
          </label>
          <div id="variants-editor" style="margin-top:12px;display:${hasVariants ? 'flex' : 'none'};flex-direction:column;gap:8px;">
            <div style="font-size:12px;color:var(--ink-muted);display:grid;grid-template-columns:1.4fr 1fr 0.8fr 40px;gap:8px;font-weight:700;">
              <span>${t('variantOptLabel')}</span><span>${t('variantSkuLabel')}</span><span>${t('variantPriceLabel')}</span><span></span>
            </div>
            <div id="variants-list" style="display:flex;flex-direction:column;gap:8px;"></div>
            <button type="button" class="btn btn-soft btn-sm" id="add-variant-row-btn" style="align-self:flex-start;">${Icons.plus()} ${t('addVariant')}</button>
          </div>
        </div>
      </form>
    `;

    const footerHtml = `
      <button type="button" class="btn btn-secondary" data-close-modal>${t('cancel')}</button>
      <button type="button" class="btn btn-primary" id="save-product-btn">${Icons.check()} ${isEdit ? t('saveChanges') : t('addToCatalogue')}</button>
    `;

    openModal({
      title: isEdit ? t('editProductTitle') : t('newProductTitle'),
      bodyHtml,
      footerHtml,
      wide: true,
      onMount: (root) => {
        const preview = root.querySelector('#photo-preview');
        const dropzone = root.querySelector('#photo-dropzone');
        const studioBtn = root.querySelector('#studio-polish-btn');
        const removeBtn = root.querySelector('#remove-photo-btn');
        const autoStudioChk = root.querySelector('#auto-studio-on-upload');

        function syncPhotoUi() {
          preview.innerHTML = imageDataUrl ? `<img src="${esc(imageDataUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;"/>` : Icons.image();
          studioBtn?.classList.toggle('hidden', !imageDataUrl);
          removeBtn?.classList.toggle('hidden', !imageDataUrl);
        }

        async function handleFile(file) {
          if (!file || !file.type.startsWith('image/')) return;
          try {
            const compressed = await StoreDB.compressImage(file, 960, 0.88);
            originalImageDataUrl = compressed;
            if (autoStudioChk?.checked && window.BgStudio) {
              toast(t('toastStudioWorking'));
              imageDataUrl = await window.BgStudio.processImageToCatalogue(compressed);
              toast(t('toastStudioDone'));
            } else {
              imageDataUrl = compressed;
            }
            syncPhotoUi();
          } catch {
            toast(t('toastPhotoError'));
          }
        }

        root.querySelector('#photo-file-input').addEventListener('change', (e) => handleFile(e.target.files[0]));
        root.querySelector('#photo-cam-input').addEventListener('change', (e) => handleFile(e.target.files[0]));
        studioBtn?.addEventListener('click', () => {
          const src = originalImageDataUrl || imageDataUrl;
          if (!src || !window.BgStudio) return;
          openBgStudioModal(src, (polishedUrl) => { imageDataUrl = polishedUrl; syncPhotoUi(); });
        });
        removeBtn?.addEventListener('click', () => { imageDataUrl = ''; originalImageDataUrl = ''; syncPhotoUi(); });

        ['dragenter', 'dragover'].forEach((evt) => dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.add('dragover'); }));
        ['dragleave', 'drop'].forEach((evt) => dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); }));
        dropzone.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));

        const vToggle = root.querySelector('#pf-has-variants');
        const vEditor = root.querySelector('#variants-editor');
        const vList = root.querySelector('#variants-list');

        function renderVariantRows() {
          vList.innerHTML = variants
            .map(
              (v, i) => `
              <div class="variant-row">
                <input class="input" data-vl="${i}" placeholder="${esc(t('variantPh'))}" value="${esc(v.label || '')}" />
                <input class="input ltr align-start" data-vs="${i}" placeholder="${esc(t('variantOptPh'))}" value="${esc(v.sku || '')}" />
                <input class="input tabular" data-vp="${i}" type="number" step="0.01" min="0" placeholder="${esc(t('variantBasePh'))}" value="${v.price ?? ''}" />
                <button type="button" class="icon-btn danger" data-vdel="${i}">${Icons.trash()}</button>
              </div>`
            )
            .join('');
          vList.querySelectorAll('[data-vl]').forEach((el) => el.addEventListener('input', () => { variants[el.dataset.vl].label = el.value; }));
          vList.querySelectorAll('[data-vs]').forEach((el) => el.addEventListener('input', () => { variants[el.dataset.vs].sku = el.value; }));
          vList.querySelectorAll('[data-vp]').forEach((el) => el.addEventListener('input', () => {
            variants[el.dataset.vp].price = el.value === '' ? null : Number(el.value);
          }));
          vList.querySelectorAll('[data-vdel]').forEach((el) => el.addEventListener('click', () => {
            variants.splice(Number(el.dataset.vdel), 1);
            renderVariantRows();
          }));
        }

        vToggle.addEventListener('change', () => {
          hasVariants = vToggle.checked;
          vEditor.style.display = hasVariants ? 'flex' : 'none';
          if (hasVariants && variants.length === 0) variants.push({ id: StoreDB.uid('var'), label: '', sku: '', price: null });
          renderVariantRows();
        });
        root.querySelector('#add-variant-row-btn').addEventListener('click', () => {
          variants.push({ id: StoreDB.uid('var'), label: '', sku: '', price: null });
          renderVariantRows();
        });
        renderVariantRows();

        root.querySelector('#save-product-btn').addEventListener('click', async () => {
          const name = root.querySelector('#pf-name').value.trim();
          const priceRaw = root.querySelector('#pf-price').value;
          if (!name || priceRaw === '') { toast(t('toastNeedNamePrice')); return; }
          const cleanVariants = hasVariants
            ? variants.filter((v) => (v.label || '').trim() !== '').map((v) => ({ ...v, label: v.label.trim() }))
            : [];
          const saved = {
            id: product?.id || StoreDB.uid('prod'),
            name,
            price: Math.max(0, Number(priceRaw) || 0),
            unit: root.querySelector('#pf-unit').value.trim() || t('unitDefault'),
            categoryId: root.querySelector('#pf-category').value || '',
            sku: root.querySelector('#pf-sku').value.trim(),
            notes: root.querySelector('#pf-notes').value.trim(),
            imageDataUrl,
            hasVariants: cleanVariants.length > 0,
            variants: cleanVariants,
            createdAt: product?.createdAt || Date.now(),
            updatedAt: Date.now()
          };
          await StoreDB.put('products', saved);
          const idx = state.products.findIndex((x) => x.id === saved.id);
          if (idx !== -1) state.products[idx] = saved;
          else state.products.unshift(saved);
          closeModal();
          toast(isEdit ? t('toastItemUpdated') : t('toastItemAdded'));
          render();
        });
      }
    });
  }

  // ---------- Categories Manager ----------
  function openCategoriesModal() {
    let selectedColor = CAT_COLORS[0];

    function bodyHtml() {
      return `
        <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;">
          <input class="input" id="new-cat-name" placeholder="${esc(t('newCatPh'))}" style="flex:1;min-width:180px;" />
          <select class="select" id="new-cat-color" style="width:110px;">
            ${CAT_COLORS.map((c, i) => `<option value="${c}" ${i === 0 ? 'selected' : ''}>${esc(t('colorN', { n: i + 1 }))}</option>`).join('')}
          </select>
          <button class="btn btn-primary" id="add-cat-btn">${Icons.plus()} ${t('add')}</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${
            state.categories.length === 0
              ? `<p style="color:var(--ink-muted);text-align:center;">${t('noCatsYet')}</p>`
              : state.categories
                  .map(
                    (c) => `
                  <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;">
                    <input type="color" value="${esc(c.color || '#145345')}" data-ccolor="${esc(c.id)}" style="width:36px;height:36px;border:none;background:none;cursor:pointer;" />
                    <input class="input" value="${esc(c.name)}" data-cname="${esc(c.id)}" style="flex:1;min-height:38px;" />
                    <button class="icon-btn danger" data-cdel="${esc(c.id)}" title="${esc(t('delete'))}">${Icons.trash()}</button>
                  </div>`
                  )
                  .join('')
          }
        </div>
      `;
    }

    const mount = (root) => {
      root.querySelector('#add-cat-btn').addEventListener('click', async () => {
        const name = root.querySelector('#new-cat-name').value.trim();
        if (!name) return;
        selectedColor = root.querySelector('#new-cat-color').value;
        const cat = { id: StoreDB.uid('cat'), name, color: selectedColor, order: state.categories.length };
        await StoreDB.put('categories', cat);
        state.categories.push(cat);
        root.querySelector('.modal-body').innerHTML = bodyHtml();
        mount(root);
        render();
      });
      root.querySelectorAll('[data-cname]').forEach((inp) =>
        inp.addEventListener('change', async () => {
          const cat = getCategory(inp.dataset.cname);
          if (!cat || !inp.value.trim()) return;
          cat.name = inp.value.trim();
          await StoreDB.put('categories', cat);
          toast(t('toastCatRenamed'));
          render();
        })
      );
      root.querySelectorAll('[data-ccolor]').forEach((inp) =>
        inp.addEventListener('change', async () => {
          const cat = getCategory(inp.dataset.ccolor);
          if (!cat) return;
          cat.color = inp.value;
          await StoreDB.put('categories', cat);
          render();
        })
      );
      root.querySelectorAll('[data-cdel]').forEach((btn) =>
        btn.addEventListener('click', async () => {
          const id = btn.dataset.cdel;
          if (!confirm(t('confirmDelCat'))) return;
          await StoreDB.del('categories', id);
          state.categories = state.categories.filter((c) => c.id !== id);
          root.querySelector('.modal-body').innerHTML = bodyHtml();
          mount(root);
          render();
        })
      );
    };

    openModal({
      title: t('manageCats'),
      bodyHtml: bodyHtml(),
      footerHtml: `<button class="btn btn-primary" data-close-modal>${t('done')}</button>`,
      onMount: mount
    });
  }

  // ---------- 4: Buyers ----------
  function renderBuyers(main) {
    if (state.activeBuyerDetailId) {
      const buyer = getBuyer(state.activeBuyerDetailId);
      if (buyer) { renderBuyerDetail(main, buyer); return; }
      state.activeBuyerDetailId = null;
    }

    const q = state.buyerSearch.trim().toLowerCase();
    const filtered = state.buyers.filter((b) => {
      if (!q) return true;
      return (
        b.company.toLowerCase().includes(q) ||
        (b.contactName || '').toLowerCase().includes(q) ||
        (b.phone || '').toLowerCase().includes(q) ||
        (b.email || '').toLowerCase().includes(q) ||
        (b.taxId || '').toLowerCase().includes(q)
      );
    });

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${t('buyersTitle')}</h1>
          <p class="page-subtitle">${t('buyersSub')}</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="add-buyer-btn">${Icons.plus()} ${t('addBuyer')}</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-box">
          ${Icons.search()}
          <input id="buyer-search" class="search-input" type="search" placeholder="${esc(t('buyerSearch'))}" value="${esc(state.buyerSearch)}" />
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="card empty-state">
              <div class="empty-state-icon">${Icons.users()}</div>
              <h3>${t('noBuyers')}</h3>
              <p>${t('noBuyersDesc')}</p>
              <button class="btn btn-primary" id="empty-buyer-add">${Icons.plus()} ${t('addBuyer')}</button>
            </div>`
          : `<div class="buyer-grid">
              ${filtered
                .map((b) => {
                  const bOrders = state.orders.filter((o) => o.buyerId === b.id);
                  const totalSpent = bOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
                  const totalUnits = bOrders.reduce((s, o) => s + (o.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0), 0);
                  return `
                  <div class="buyer-card" data-open-buyer="${esc(b.id)}">
                    <div style="display:flex;align-items:center;gap:12px;">
                      <div class="buyer-avatar" style="width:48px;height:48px;font-size:16px;">${esc(initials(b.company))}</div>
                      <div style="min-width:0;flex:1;">
                        <div style="font-weight:800;font-size:16px;">${esc(b.company)}</div>
                        <div style="font-size:13px;color:var(--ink-secondary);">${esc(b.contactName || t('noContact'))}</div>
                      </div>
                      ${Icons.chevronRight('flip-rtl')}
                    </div>
                    <div style="font-size:13px;color:var(--ink-muted);display:flex;flex-direction:column;gap:3px;">
                      ${b.phone ? `<span class="ltr align-start">${esc(b.phone)}</span>` : ''}
                      ${b.email ? `<span class="ltr align-start">${esc(b.email)}</span>` : ''}
                      ${b.taxId ? `<span>${t('taxIdLabel')}: <span class="ltr">${esc(b.taxId)}</span></span>` : ''}
                    </div>
                    <div class="buyer-stats">
                      <div><div class="stat-value">${bOrders.length}</div><div class="stat-label">${t('statOrders')}</div></div>
                      <div><div class="stat-value">${totalUnits}</div><div class="stat-label">${t('statUnits')}</div></div>
                      <div><div class="stat-value">${money(totalSpent)}</div><div class="stat-label">${t('statTotal')}</div></div>
                    </div>
                  </div>`;
                })
                .join('')}
            </div>`
      }
    `;

    const sInput = main.querySelector('#buyer-search');
    sInput.addEventListener('input', (e) => {
      state.buyerSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderBuyers(main);
      const next = main.querySelector('#buyer-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    main.querySelector('#add-buyer-btn').addEventListener('click', () => openBuyerFormModal(null));
    main.querySelector('#empty-buyer-add')?.addEventListener('click', () => openBuyerFormModal(null));
    main.querySelectorAll('[data-open-buyer]').forEach((card) =>
      card.addEventListener('click', () => { state.activeBuyerDetailId = card.dataset.openBuyer; renderBuyers(main); })
    );
  }

  function renderBuyerDetail(main, buyer) {
    const bOrders = state.orders.filter((o) => o.buyerId === buyer.id);
    const totalSpent = bOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);

    const itemMap = new Map();
    bOrders.forEach((o) => {
      (o.items || []).forEach((it) => {
        const key = `${it.name}__${it.variantLabel || ''}`;
        const prev = itemMap.get(key) || { name: it.name, variantLabel: it.variantLabel || '', sku: it.sku || '', unit: it.unit || t('unitDefault'), totalQty: 0, totalSpent: 0, lastDate: 0 };
        prev.totalQty += Number(it.qty) || 0;
        prev.totalSpent += (Number(it.qty) || 0) * (Number(it.unitPrice) || 0);
        prev.lastDate = Math.max(prev.lastDate, o.createdAt || 0);
        itemMap.set(key, prev);
      });
    });
    const boughtItems = Array.from(itemMap.values()).sort((a, b) => b.totalQty - a.totalQty);

    main.innerHTML = `
      <div class="page-header">
        <div style="display:flex;align-items:center;gap:12px;">
          <button class="icon-btn" id="back-buyers-btn" title="${esc(t('buyersTitle'))}">${Icons.arrowLeft('flip-rtl')}</button>
          <div>
            <h1 class="page-title">${esc(buyer.company)}</h1>
            <p class="page-subtitle">${esc(t('buyerProfileSub', { contact: buyer.contactName || t('buyersTitle'), n: bOrders.length, total: moneyPlain(totalSpent) }))}</p>
          </div>
        </div>
        <div class="header-actions">
          <button class="btn btn-secondary" id="edit-buyer-btn">${Icons.edit()} ${t('editProfile')}</button>
          <button class="btn btn-primary" id="start-order-for-buyer-btn">${Icons.bag()} ${t('startNewOrder')}</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px;margin-bottom:20px;">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:8px;">
          <h2 class="card-title" style="margin-bottom:4px;">${t('contactDetails')}</h2>
          <div style="font-size:14px;color:var(--ink-secondary);"><strong>${t('contactLabel')}</strong> ${esc(buyer.contactName || '—')}</div>
          <div style="font-size:14px;color:var(--ink-secondary);"><strong>${t('phoneLabel')}</strong> <span class="ltr">${esc(buyer.phone || '—')}</span></div>
          <div style="font-size:14px;color:var(--ink-secondary);"><strong>${t('emailLabel')}</strong> <span class="ltr">${esc(buyer.email || '—')}</span></div>
          <div style="font-size:14px;color:var(--ink-secondary);"><strong>${t('addressLabel')}</strong> ${esc(buyer.address || '—')}</div>
          ${buyer.taxId ? `<div style="font-size:14px;color:var(--ink-secondary);"><strong>${t('taxIdLabel')}:</strong> <span class="ltr">${esc(buyer.taxId)}</span></div>` : ''}
        </div>
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:8px;">
          <h2 class="card-title" style="margin-bottom:4px;">${t('buyerNotes')}</h2>
          <p style="margin:0;color:var(--ink-secondary);font-size:14px;">${esc(buyer.notes || t('noBuyerNotes'))}</p>
          <button class="btn btn-danger btn-sm" id="delete-buyer-btn" style="align-self:flex-start;margin-top:auto;">${Icons.trash()} ${t('deleteBuyer')}</button>
        </div>
      </div>

      <div class="card" style="margin-bottom:20px;">
        <div class="card-header"><h2 class="card-title">${esc(t('prevItemsTitle', { n: boughtItems.length }))}</h2></div>
        ${
          boughtItems.length === 0
            ? `<div class="card-pad" style="color:var(--ink-muted);font-size:14px;">${t('noBuyerOrdersYet')}</div>`
            : `<div class="orders-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr><th>${t('thItem')}</th><th>${t('thVariant')}</th><th class="align-end">${t('thTotalQty')}</th><th class="align-end">${t('thSpend')}</th><th>${t('thLastOrdered')}</th></tr>
                  </thead>
                  <tbody>
                    ${boughtItems
                      .map(
                        (it) => `<tr style="cursor:default;">
                          <td><strong>${esc(it.name)}</strong>${it.sku ? `<div style="font-size:11.5px;color:var(--ink-muted);" class="ltr">${esc(it.sku)}</div>` : ''}</td>
                          <td>${esc(it.variantLabel || '—')}</td>
                          <td class="align-end tabular" style="font-weight:700;">${it.totalQty} ${esc(it.unit)}</td>
                          <td class="align-end" style="font-weight:700;">${money(it.totalSpent)}</td>
                          <td style="color:var(--ink-muted);">${fmtDate(it.lastDate)}</td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">${t('orderHistory')}</h2></div>
        ${
          bOrders.length === 0
            ? `<div class="card-pad" style="color:var(--ink-muted);font-size:14px;">${esc(t('noOrdersForBuyer', { name: buyer.company }))}</div>`
            : `<div class="orders-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr><th>${t('thOrderNum')}</th><th>${t('thDate')}</th><th>${t('thStatus')}</th><th class="align-end">${t('statTotal')}</th><th class="align-end">${t('thAction')}</th></tr>
                  </thead>
                  <tbody>
                    ${bOrders
                      .map(
                        (o) => `<tr data-open-ord="${esc(o.id)}">
                          <td><strong class="ltr">${esc(o.orderNumber)}</strong></td>
                          <td>${fmtDate(o.createdAt)}</td>
                          <td><span class="status-badge status-${esc(o.status)}">${esc(statusLabel(o.status))}</span></td>
                          <td class="align-end" style="font-weight:800;">${money(o.total)}</td>
                          <td class="align-end">
                            <button class="btn btn-soft btn-sm" data-reorder-id="${esc(o.id)}">${Icons.repeat()} ${t('reorder')}</button>
                          </td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    main.querySelector('#back-buyers-btn').addEventListener('click', () => { state.activeBuyerDetailId = null; renderBuyers(main); });
    main.querySelector('#edit-buyer-btn').addEventListener('click', () => openBuyerFormModal(buyer));
    main.querySelector('#start-order-for-buyer-btn').addEventListener('click', async () => {
      state.draft.buyerId = buyer.id;
      await saveDraft();
      state.view = 'showroom';
      render();
    });
    main.querySelector('#delete-buyer-btn').addEventListener('click', async () => {
      if (!confirm(t('confirmDelBuyer', { name: buyer.company }))) return;
      await StoreDB.del('buyers', buyer.id);
      state.buyers = state.buyers.filter((b) => b.id !== buyer.id);
      if (state.draft.buyerId === buyer.id) { state.draft.buyerId = null; await saveDraft(); }
      state.activeBuyerDetailId = null;
      toast(t('toastBuyerDeleted'));
      renderBuyers(main);
    });
    main.querySelectorAll('[data-reorder-id]').forEach((btn) =>
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const ord = state.orders.find((o) => o.id === btn.dataset.reorderId);
        if (ord) await copyOrderToDraft(ord);
      })
    );
    main.querySelectorAll('[data-open-ord]').forEach((row) =>
      row.addEventListener('click', () => { state.view = 'orders'; state.activeOrderId = row.dataset.openOrd; render(); })
    );
  }

  function openBuyerFormModal(buyer, onSaved = null, customTitle = null) {
    const isEdit = Boolean(buyer);
    const bodyHtml = `
      <div class="form-grid">
        <div class="form-field full">
          <label class="form-label" for="bf-company">${t('companyName')}</label>
          <input class="input" id="bf-company" required value="${esc(buyer?.company || '')}" placeholder="${esc(t('companyPh'))}" />
        </div>
        <div class="form-field">
          <label class="form-label" for="bf-contact">${t('contactPerson')}</label>
          <input class="input" id="bf-contact" value="${esc(buyer?.contactName || '')}" placeholder="${esc(t('contactPh'))}" />
        </div>
        <div class="form-field">
          <label class="form-label" for="bf-phone">${t('phoneWhatsapp')}</label>
          <input class="input ltr align-start" id="bf-phone" type="tel" value="${esc(buyer?.phone || '')}" placeholder="+972 50-000-0000" />
        </div>
        <div class="form-field">
          <label class="form-label" for="bf-email">${t('emailField')}</label>
          <input class="input ltr align-start" id="bf-email" type="email" value="${esc(buyer?.email || '')}" placeholder="buyer@store.co.il" />
        </div>
        <div class="form-field">
          <label class="form-label" for="bf-tax">${t('taxIdField')}</label>
          <input class="input ltr align-start" id="bf-tax" value="${esc(buyer?.taxId || '')}" placeholder="515000000" />
        </div>
        <div class="form-field full">
          <label class="form-label" for="bf-address">${t('deliveryAddr')}</label>
          <input class="input" id="bf-address" value="${esc(buyer?.address || '')}" placeholder="${esc(t('addrPh'))}" />
        </div>
        <div class="form-field full">
          <label class="form-label" for="bf-notes">${t('buyerNotesField')}</label>
          <textarea class="textarea" id="bf-notes">${esc(buyer?.notes || '')}</textarea>
        </div>
      </div>
    `;
    const footerHtml = `
      <button class="btn btn-secondary" data-close-modal>${t('cancel')}</button>
      <button class="btn btn-primary" id="save-buyer-btn">${Icons.check()} ${isEdit ? t('saveProfile') : t('createBuyer')}</button>
    `;

    openModal({
      title: customTitle || (isEdit ? t('editBuyerTitle') : t('newBuyerTitle')),
      bodyHtml,
      footerHtml,
      onMount: (root) => {
        root.querySelector('#save-buyer-btn').addEventListener('click', async () => {
          const company = root.querySelector('#bf-company').value.trim();
          if (!company) { toast(t('toastNeedCompany')); return; }
          const saved = {
            id: buyer?.id || StoreDB.uid('buyer'),
            company,
            contactName: root.querySelector('#bf-contact').value.trim(),
            phone: root.querySelector('#bf-phone').value.trim(),
            email: root.querySelector('#bf-email').value.trim(),
            taxId: root.querySelector('#bf-tax').value.trim(),
            address: root.querySelector('#bf-address').value.trim(),
            notes: root.querySelector('#bf-notes').value.trim(),
            createdAt: buyer?.createdAt || Date.now(),
            updatedAt: Date.now()
          };
          await StoreDB.put('buyers', saved);
          const idx = state.buyers.findIndex((b) => b.id === saved.id);
          if (idx !== -1) state.buyers[idx] = saved;
          else state.buyers.push(saved);
          state.buyers.sort((a, b) => a.company.localeCompare(b.company));
          closeModal();
          toast(isEdit ? t('toastBuyerUpdated') : t('toastBuyerCreated'));
          if (onSaved) await onSaved(saved);
          else render();
        });
      }
    });
  }

  async function copyOrderToDraft(order) {
    state.draft.buyerId = order.buyerId;
    state.draft.items = (order.items || []).map((i) => ({ ...i }));
    state.draft.discountType = order.discountType || 'percent';
    state.draft.discountValue = order.discountValue || 0;
    state.draft.notes = order.notes || '';
    await saveDraft();
    toast(t('toastLoadedDraft', { num: order.orderNumber }));
    state.view = 'order';
    render();
  }

  // ---------- 5: Orders & PO ----------
  function buildPOHtml(order) {
    const s = state.settings;
    const b = order.buyerSnapshot || {};
    return `
      <article class="po-paper">
        <div class="po-head">
          <div>
            <h2 class="po-store-name">${esc(s.storeName)}</h2>
            <div style="font-size:13px;color:#52525B;line-height:1.6;">
              ${s.sellerName ? `${esc(s.sellerName)}<br/>` : ''}
              ${s.address ? `${esc(s.address)}<br/>` : ''}
              ${s.taxId ? `${t('taxIdLabel')}: <span class="ltr">${esc(s.taxId)}</span><br/>` : ''}
              ${s.phone ? `<span class="ltr">${esc(s.phone)}</span> ` : ''}${s.email ? `· <span class="ltr">${esc(s.email)}</span>` : ''}
            </div>
          </div>
          <div class="align-end">
            <div class="po-label">${t('poHeading')}</div>
            <div class="po-title ltr">${esc(order.orderNumber)}</div>
            <div style="font-size:13px;color:#52525B;margin-top:4px;">${t('thDate')}: ${fmtDate(order.createdAt)}</div>
            <div style="margin-top:6px;"><span class="status-badge status-${esc(order.status)}">${esc(statusLabel(order.status))}</span></div>
          </div>
        </div>

        <div class="po-meta-grid">
          <div>
            <div class="po-label">${t('poBuyer')}</div>
            <div style="font-weight:800;font-size:15.5px;">${esc(b.company || '—')}</div>
            <div style="font-size:13px;color:#52525B;line-height:1.6;">
              ${b.contactName ? `${t('poAttn')} ${esc(b.contactName)}<br/>` : ''}
              ${b.address ? `${esc(b.address)}<br/>` : ''}
              ${b.phone ? `<span class="ltr">${esc(b.phone)}</span><br/>` : ''}
              ${b.email ? `<span class="ltr">${esc(b.email)}</span><br/>` : ''}
              ${b.taxId ? `${t('taxIdLabel')}: <span class="ltr">${esc(b.taxId)}</span>` : ''}
            </div>
          </div>
          <div>
            <div class="po-label">${t('poDetails')}</div>
            <div style="font-size:13.5px;color:#52525B;line-height:1.7;">
              ${t('poLines')} <strong>${(order.items || []).length}</strong><br/>
              ${t('poUnits')} <strong>${(order.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0)}</strong><br/>
              ${t('poCurrency')} <strong>${t('currencyName')} (${esc(s.currencyCode || 'ILS')})</strong>
            </div>
          </div>
        </div>

        <table class="po-table">
          <thead>
            <tr>
              <th>#</th>
              <th>${t('poDesc')}</th>
              <th>SKU</th>
              <th class="num">${t('poQty')}</th>
              <th class="num">${t('poUnitPrice')}</th>
              <th class="num">${t('poAmount')}</th>
            </tr>
          </thead>
          <tbody>
            ${(order.items || [])
              .map(
                (it, idx) => `
                <tr>
                  <td style="color:#71717A;">${idx + 1}</td>
                  <td>
                    <strong>${esc(it.name)}</strong>
                    ${it.variantLabel ? `<div style="font-size:12px;color:#52525B;">${esc(it.variantLabel)}</div>` : ''}
                  </td>
                  <td style="color:#52525B;"><span class="ltr">${esc(it.sku || '—')}</span></td>
                  <td class="num"><strong>${it.qty}</strong> <span style="font-size:11.5px;color:#71717A;">${esc(it.unit)}</span></td>
                  <td class="num">${money(it.unitPrice)}</td>
                  <td class="num"><strong>${money(it.qty * it.unitPrice)}</strong></td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>

        <div class="po-totals">
          <div class="summary-row"><span>${t('subtotal')}</span><span>${money(order.subtotal)}</span></div>
          ${order.discountAmount > 0 ? `<div class="summary-row"><span>${t('discount')}${order.discountType === 'percent' ? ` (${order.discountValue}%)` : ''}</span><span>-${money(order.discountAmount)}</span></div>` : ''}
          ${order.taxAmount > 0 ? `<div class="summary-row"><span>${esc(t('vatFull'))} (${order.taxRate}%)</span><span>${money(order.taxAmount)}</span></div>` : ''}
          <div class="summary-row total"><span>${t('grandTotalIncl')}</span><span>${money(order.total)}</span></div>
        </div>

        ${order.notes ? `<div style="margin-top:20px;padding:12px 14px;background:#F6F5F1;border-radius:10px;font-size:13px;"><strong>${t('poNotes')}</strong> ${esc(order.notes)}</div>` : ''}
        ${s.terms ? `<div style="margin-top:14px;font-size:11.5px;color:#71717A;line-height:1.6;"><strong>${t('poTerms')}</strong> ${esc(s.terms)}</div>` : ''}

        <div class="po-signatures">
          <div class="po-sig-line">${t('poBuyerSig')}</div>
          <div class="po-sig-line">${t('poSellerSig')}</div>
        </div>
      </article>
    `;
  }

  function renderOrders(main) {
    if (state.activeOrderId) {
      const ord = state.orders.find((o) => o.id === state.activeOrderId);
      if (ord) { renderOrderDetail(main, ord); return; }
      state.activeOrderId = null;
    }

    const q = state.orderSearch.trim().toLowerCase();
    const filtered = state.orders.filter((o) => {
      const statusOk = state.orderStatusFilter === 'all' || o.status === state.orderStatusFilter;
      if (!statusOk) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        (o.buyerSnapshot?.company || '').toLowerCase().includes(q) ||
        (o.buyerSnapshot?.contactName || '').toLowerCase().includes(q)
      );
    });

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${t('ordersTitle')}</h1>
          <p class="page-subtitle">${t('ordersSub')}</p>
        </div>
        <div class="header-actions">
          <button class="btn btn-primary" id="new-ord-showroom-btn">${Icons.plus()} ${t('newOrder')}</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-box">
          ${Icons.search()}
          <input id="order-search" class="search-input" type="search" placeholder="${esc(t('orderSearch'))}" value="${esc(state.orderSearch)}" />
        </div>
        <div class="chip-strip">
          <button class="chip ${state.orderStatusFilter === 'all' ? 'active' : ''}" data-ostatus="all">${t('all')} (${state.orders.length})</button>
          ${STATUSES.map((st) => {
            const count = state.orders.filter((o) => o.status === st).length;
            return `<button class="chip ${state.orderStatusFilter === st ? 'active' : ''}" data-ostatus="${st}">${esc(statusLabel(st))} (${count})</button>`;
          }).join('')}
        </div>
      </div>

      <div class="card">
        ${
          filtered.length === 0
            ? `<div class="empty-state">
                <div class="empty-state-icon">${Icons.fileText()}</div>
                <h3>${t('noOrders')}</h3>
                <p>${t('noOrdersDesc')}</p>
                <button class="btn btn-primary" id="empty-ord-btn">${Icons.grid()} ${t('openShowroom')}</button>
              </div>`
            : `<div class="orders-table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>${t('thOrderNum')}</th>
                      <th>${t('thBuyer')}</th>
                      <th>${t('thDate')}</th>
                      <th>${t('thUnits')}</th>
                      <th>${t('thStatus')}</th>
                      <th class="align-end">${t('thTotalIncl')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
                      .map((o) => {
                        const units = (o.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0);
                        return `<tr data-view-ord="${esc(o.id)}">
                          <td><strong class="ltr">${esc(o.orderNumber)}</strong></td>
                          <td>
                            <div style="font-weight:700;">${esc(o.buyerSnapshot?.company || '—')}</div>
                            <div style="font-size:12px;color:var(--ink-muted);">${esc(o.buyerSnapshot?.contactName || '')}</div>
                          </td>
                          <td>${fmtDate(o.createdAt)}</td>
                          <td class="tabular">${units}</td>
                          <td><span class="status-badge status-${esc(o.status)}">${esc(statusLabel(o.status))}</span></td>
                          <td class="align-end" style="font-weight:800;">${money(o.total)}</td>
                        </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    `;

    const sInput = main.querySelector('#order-search');
    sInput.addEventListener('input', (e) => {
      state.orderSearch = e.target.value;
      const pos = e.target.selectionStart;
      renderOrders(main);
      const next = main.querySelector('#order-search');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });

    main.querySelectorAll('[data-ostatus]').forEach((b) =>
      b.addEventListener('click', () => { state.orderStatusFilter = b.dataset.ostatus; renderOrders(main); })
    );
    main.querySelector('#new-ord-showroom-btn').addEventListener('click', () => { state.view = 'showroom'; render(); });
    main.querySelector('#empty-ord-btn')?.addEventListener('click', () => { state.view = 'showroom'; render(); });
    main.querySelectorAll('[data-view-ord]').forEach((row) =>
      row.addEventListener('click', () => { state.activeOrderId = row.dataset.viewOrd; renderOrders(main); })
    );
  }

  function renderOrderDetail(main, order) {
    const shareText = formatOrderShareText(order);
    const phoneDigits = (order.buyerSnapshot?.phone || '').replace(/[^\d]/g, '');
    const waUrl = `https://wa.me/${phoneDigits}?text=${encodeURIComponent(shareText)}`;
    const mailUrl = `mailto:${encodeURIComponent(order.buyerSnapshot?.email || '')}?subject=${encodeURIComponent(t('shareOrderHeader', { store: state.settings.storeName, num: order.orderNumber }))}&body=${encodeURIComponent(shareText)}`;

    main.innerHTML = `
      <div class="page-header">
        <div style="display:flex;align-items:center;gap:12px;">
          <button class="icon-btn" id="back-orders-btn" title="${esc(t('ordersTitle'))}">${Icons.arrowLeft('flip-rtl')}</button>
          <div>
            <h1 class="page-title ltr">${esc(order.orderNumber)}</h1>
            <p class="page-subtitle">${esc(order.buyerSnapshot?.company || '')} · ${fmtDate(order.createdAt)}</p>
          </div>
        </div>
        <div class="header-actions">
          <select class="select" id="po-status-select" style="width:auto;min-height:44px;font-weight:700;">
            ${STATUSES.map((st) => `<option value="${st}" ${order.status === st ? 'selected' : ''}>${esc(statusLabel(st))}</option>`).join('')}
          </select>
          <button class="btn btn-primary" id="po-print-btn">${Icons.printer()} ${t('printPdf')}</button>
          <a class="btn btn-secondary" href="${waUrl}" target="_blank" rel="noopener">${Icons.message()} ${t('whatsapp')}</a>
          <a class="btn btn-secondary" href="${mailUrl}">${Icons.mail()} ${t('emailBtn')}</a>
          <button class="btn btn-soft" id="po-copy-btn">${Icons.copy()} ${t('copy')}</button>
        </div>
      </div>

      ${buildPOHtml(order)}

      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:18px;flex-wrap:wrap;">
        <button class="btn btn-secondary" id="po-reorder-btn">${Icons.repeat()} ${t('copyToPad')}</button>
        <button class="btn btn-danger" id="po-delete-btn">${Icons.trash()} ${t('deleteOrder')}</button>
      </div>
    `;

    main.querySelector('#back-orders-btn').addEventListener('click', () => { state.activeOrderId = null; renderOrders(main); });
    main.querySelector('#po-status-select').addEventListener('change', async (e) => {
      order.status = e.target.value;
      order.updatedAt = Date.now();
      await StoreDB.put('orders', order);
      toast(t('toastStatusChanged', { status: statusLabel(order.status) }));
      renderOrderDetail(main, order);
    });
    main.querySelector('#po-print-btn').addEventListener('click', () => {
      document.getElementById('print-root').innerHTML = buildPOHtml(order);
      window.print();
    });
    main.querySelector('#po-copy-btn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(shareText); toast(t('toastCopied')); }
      catch { toast(t('toastCopyFail')); }
    });
    main.querySelector('#po-reorder-btn').addEventListener('click', () => copyOrderToDraft(order));
    main.querySelector('#po-delete-btn').addEventListener('click', async () => {
      if (!confirm(t('confirmDelOrder', { num: order.orderNumber }))) return;
      await StoreDB.del('orders', order.id);
      state.orders = state.orders.filter((o) => o.id !== order.id);
      state.activeOrderId = null;
      toast(t('toastOrderDeleted'));
      renderOrders(main);
    });
  }

  // ---------- 6: Settings ----------
  function renderSettings(main) {
    const s = state.settings;
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">${t('settingsTitle')}</h1>
          <p class="page-subtitle">${t('settingsSub')}</p>
        </div>
      </div>

      <div class="settings-grid">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px;">
          <h2 class="card-title">${t('langCardTitle')}</h2>
          <p style="margin:0;color:var(--ink-secondary);font-size:14px;">${t('langCardDesc')}</p>
          <div>${renderLangSwitcher('full')}</div>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px;">
          <h2 class="card-title">${t('storeCardTitle')}</h2>
          <div class="form-grid">
            <div class="form-field full">
              <label class="form-label" for="st-name">${t('storeNameField')}</label>
              <input class="input" id="st-name" value="${esc(s.storeName)}" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-seller">${t('sellerNameField')}</label>
              <input class="input" id="st-seller" value="${esc(s.sellerName)}" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-taxid">${t('sellerTaxField')}</label>
              <input class="input ltr align-start" id="st-taxid" value="${esc(s.taxId || '')}" placeholder="516000000" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-phone">${t('phoneWhatsapp')}</label>
              <input class="input ltr align-start" id="st-phone" value="${esc(s.phone)}" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-email">${t('emailField')}</label>
              <input class="input ltr align-start" id="st-email" value="${esc(s.email)}" />
            </div>
            <div class="form-field full">
              <label class="form-label" for="st-address">${t('deliveryAddr')}</label>
              <input class="input" id="st-address" value="${esc(s.address)}" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-curr-sym">${t('currSymField')}</label>
              <input class="input" id="st-curr-sym" value="${esc(s.currencySymbol)}" placeholder="₪" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-curr-code">${t('currCodeField')}</label>
              <input class="input ltr align-start" id="st-curr-code" value="${esc(s.currencyCode)}" placeholder="ILS" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-tax">${t('taxRateField')}</label>
              <input class="input tabular" id="st-tax" type="number" min="0" step="0.01" value="${s.taxRate ?? 18}" />
            </div>
            <div class="form-field">
              <label class="form-label" for="st-prefix">${t('prefixField')}</label>
              <input class="input ltr align-start" id="st-prefix" value="${esc(s.orderPrefix || 'PO')}" />
            </div>
            <div class="form-field full">
              <label class="form-label" for="st-terms">${t('termsField')}</label>
              <textarea class="textarea" id="st-terms">${esc(s.terms || '')}</textarea>
            </div>
          </div>
          <button class="btn btn-primary" id="save-settings-btn" style="align-self:flex-start;">${Icons.check()} ${t('saveSettings')}</button>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:16px;">
          <h2 class="card-title">${t('backupCardTitle')}</h2>
          <p style="margin:0;color:var(--ink-secondary);font-size:14px;">${t('backupDesc')}</p>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button class="btn btn-primary" id="export-backup-btn">${Icons.download()} ${t('exportBackup')}</button>
            <label class="btn btn-secondary" style="cursor:pointer;">
              ${Icons.upload()} ${t('restoreBackup')}
              <input type="file" accept="application/json,.json" id="import-backup-input" class="hidden" />
            </label>
          </div>
          <div style="border-top:1px solid var(--border);padding-top:16px;margin-top:6px;">
            <div class="form-label" style="margin-bottom:8px;">${t('localInventory')}</div>
            <div style="font-size:13.5px;color:var(--ink-secondary);line-height:1.8;">
              ${t('invProducts')} <strong>${state.products.length}</strong><br/>
              ${t('invCats')} <strong>${state.categories.length}</strong><br/>
              ${t('invBuyers')} <strong>${state.buyers.length}</strong><br/>
              ${t('invOrders')} <strong>${state.orders.length}</strong>
            </div>
          </div>
          <div style="border-top:1px solid var(--border);padding-top:16px;display:flex;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-soft btn-sm" id="reset-sample-btn">${Icons.repeat()} ${t('reloadSample')}</button>
            <button class="btn btn-danger btn-sm" id="clear-all-btn">${Icons.trash()} ${t('clearAllData')}</button>
          </div>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px;">
          <h2 class="card-title">${t('pwaCardTitle')}</h2>
          <p style="margin:0;color:var(--ink-secondary);font-size:14px;">${t('pwaDesc')}</p>
          <div style="background:var(--bg);border-radius:12px;padding:12px 14px;font-size:13.5px;color:var(--ink-secondary);line-height:1.75;">
            ${t('pwaMode')} <strong>${state.isStandalone ? t('pwaStandalone') : t('pwaBrowser')}</strong><br/>
            ${t('pwaCache')} <strong>${state.swStatus === 'active' ? t('pwaReady') : state.swStatus === 'registering' ? t('pwaCaching') : t('pwaNeedsHttps')}</strong><br/>
            ${t('pwaStorage')} <strong>${state.storagePersisted === true ? t('pwaPersisted') : state.storagePersisted === false ? t('pwaManaged') : t('pwaStandard')}</strong>
          </div>
          ${
            state.isStandalone
              ? `<div style="color:var(--success);font-weight:700;font-size:14px;">${t('pwaInstalledOk')}</div>`
              : `<button class="btn btn-primary" id="pwa-install-btn">${Icons.download()} ${t('saveToHome')}</button>`
          }
        </div>
      </div>
    `;

    bindLangSwitchers(main);

    main.querySelector('#save-settings-btn').addEventListener('click', async () => {
      state.settings = {
        ...state.settings,
        id: 'store',
        storeName: main.querySelector('#st-name').value.trim() || t('defaultStore'),
        sellerName: main.querySelector('#st-seller').value.trim(),
        taxId: main.querySelector('#st-taxid').value.trim(),
        phone: main.querySelector('#st-phone').value.trim(),
        email: main.querySelector('#st-email').value.trim(),
        address: main.querySelector('#st-address').value.trim(),
        currencySymbol: main.querySelector('#st-curr-sym').value.trim() || '₪',
        currencyCode: main.querySelector('#st-curr-code').value.trim().toUpperCase() || 'ILS',
        taxRate: Math.max(0, Number(main.querySelector('#st-tax').value) || 0),
        orderPrefix: main.querySelector('#st-prefix').value.trim() || 'PO',
        terms: main.querySelector('#st-terms').value.trim()
      };
      await StoreDB.put('settings', state.settings);
      toast(t('toastSettingsSaved'));
      render();
    });

    main.querySelector('#export-backup-btn').addEventListener('click', async () => {
      const json = await StoreDB.exportBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fielddesk-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast(t('toastBackupExported'));
    });

    main.querySelector('#import-backup-input').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (!confirm(t('confirmRestore'))) return;
      try {
        await StoreDB.importBackup(await file.text());
        await loadAll();
        toast(t('toastBackupRestored'));
        render();
      } catch (err) {
        toast(err.message || t('toastInvalidBackup'));
      }
    });

    main.querySelector('#reset-sample-btn').addEventListener('click', async () => {
      if (!confirm(t('confirmResetSample'))) return;
      await StoreDB.resetToSample();
      await loadAll();
      toast(t('toastSampleLoaded'));
      render();
    });

    main.querySelector('#clear-all-btn').addEventListener('click', async () => {
      if (!confirm(t('confirmClearAll'))) return;
      await StoreDB.clearAllData();
      await loadAll();
      toast(t('toastAllCleared'));
      render();
    });

    main.querySelector('#pwa-install-btn')?.addEventListener('click', handleAddToHomeScreen);
  }

  // ---------- Main Render ----------
  function render() {
    renderNav();
    const main = document.getElementById('main-view');
    switch (state.view) {
      case 'showroom': renderShowroom(main); break;
      case 'order': renderOrderPad(main); break;
      case 'catalogue': renderCatalogue(main); break;
      case 'buyers': renderBuyers(main); break;
      case 'orders': renderOrders(main); break;
      case 'settings': renderSettings(main); break;
      default: renderShowroom(main);
    }
  }

  // ---------- Boot ----------
  window.addEventListener('online', () => { state.isOnline = true; renderNav(); });
  window.addEventListener('offline', () => { state.isOnline = false; renderNav(); });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (state.view === 'settings') render();
  });
  window.addEventListener('appinstalled', () => {
    state.isStandalone = true;
    state.deferredInstallPrompt = null;
    toast(t('pwaAddedToast'));
    if (state.view === 'settings') render();
  });

  window.addEventListener('DOMContentLoaded', async () => {
    try {
      await loadAll();
      if (navigator.storage && navigator.storage.persist) {
        state.storagePersisted = await navigator.storage.persist().catch(() => false);
      }
      render();
    } catch (err) {
      document.getElementById('main-view').innerHTML = `
        <div class="card card-pad" style="max-width:520px;margin:60px auto;text-align:center;">
          <h2>${t('storageUnavail')}</h2>
          <p>${t('storageUnavailDesc')}</p>
          <p style="color:var(--ink-muted);font-size:13px;">${esc(err.message)}</p>
        </div>`;
    }

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      state.swStatus = 'registering';
      navigator.serviceWorker.register('./sw.js')
        .then((reg) => {
          state.swStatus = reg.active ? 'active' : 'registering';
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'activated') {
                state.swStatus = 'active';
                if (state.view === 'settings') render();
              }
            });
          });
          if (state.view === 'settings') render();
        })
        .catch(() => { state.swStatus = 'error'; });
    }
  });
})();
