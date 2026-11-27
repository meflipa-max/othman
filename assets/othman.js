/* OTHMAN — Rail theme
 * - The Rail: garments hang edge-on, turn to face you on hover (desktop) or when
 *   centred (touch), swing like a pendulum, open into a 3D viewer.
 * - Viewer / product page: drag to turn front <-> back, choose options, add to bag.
 * - Cart drawer over the Ajax Cart API.
 */
(() => {
  'use strict';

  const C = window.OTHMAN || {};
  const S = C.strings || {};
  // Shopify's `t` filter HTML-escapes translations ("sull'appendino" -> "sull&#39;appendino"): decode them once
  const unescape = (v) => {
    if (typeof v !== 'string' || v.indexOf('&') < 0) return v;
    const t = document.createElement('textarea');
    t.innerHTML = v;
    return t.value;
  };
  Object.keys(S).forEach((k) => { S[k] = unescape(S[k]); });
  const R = Object.assign({ root: '/', cart: '/cart', cartAdd: '/cart/add', cartChange: '/cart/change' }, C.routes || {});
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const touchMQ = window.matchMedia('(hover: none), (max-width: 749px)');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------------------------------------------------------- money */
  function formatMoney(cents, format) {
    if (cents == null || cents === '') return '';
    format = String(format || C.moneyFormat || '{{amount}}').replace(/<[^>]*>/g, '');
    cents = typeof cents === 'string' ? parseInt(cents.replace('.', ''), 10) : cents;
    const fmt = (n, dec, th = ',', d = '.') => {
      const [i, f] = (n / 100).toFixed(dec).split('.');
      return i.replace(/\B(?=(\d{3})+(?!\d))/g, th) + (f ? d + f : '');
    };
    const key = (format.match(/\{\{\s*(\w+)\s*\}\}/) || [])[1] || 'amount';
    const map = {
      amount: () => fmt(cents, 2),
      amount_no_decimals: () => fmt(cents, 0),
      amount_with_comma_separator: () => fmt(cents, 2, '.', ','),
      amount_no_decimals_with_comma_separator: () => fmt(cents, 0, '.', ','),
      amount_with_apostrophe_separator: () => fmt(cents, 2, "'", '.'),
      amount_no_decimals_with_space_separator: () => fmt(cents, 0, ' '),
      amount_with_space_separator: () => fmt(cents, 2, ' ', ','),
      amount_with_period_and_space_separator: () => fmt(cents, 2, ' ', '.')
    };
    return format.replace(/\{\{\s*\w+\s*\}\}/, (map[key] || map.amount)());
  }

  const imgUrl = (src, w) => {
    if (!src) return '';
    if (/[?&]width=\d+/.test(src)) return src.replace(/([?&])width=\d+/, `$1width=${w}`);
    return src + (src.includes('?') ? '&' : '?') + 'width=' + w;
  };

  const COLOR_WORDS = {
    nero: '#111', black: '#111', bianco: '#f2f2f2', white: '#f2f2f2', verde: '#5b6b2f', green: '#5b6b2f', olive: '#5b6b2f', oliva: '#5b6b2f',
    blu: '#1f2a44', blue: '#1f2a44', navy: '#1b2236', denim: '#2c3a5a', grigio: '#7a7a7a', grey: '#7a7a7a', gray: '#7a7a7a',
    beige: '#cdbb9a', sabbia: '#c9b48f', sand: '#c9b48f', marrone: '#5a3b28', brown: '#5a3b28', rosso: '#8c1c1c', red: '#8c1c1c',
    crema: '#ede3cf', cream: '#ede3cf', khaki: '#8a7f55', kaki: '#8a7f55', antracite: '#33363a', charcoal: '#33363a'
  };
  const swatchColor = (val) => {
    const k = String(val).trim().toLowerCase();
    if (COLOR_WORDS[k]) return COLOR_WORDS[k];
    const first = k.split(/[\s/-]+/)[0];
    if (COLOR_WORDS[first]) return COLOR_WORDS[first];
    if (window.CSS && CSS.supports('color', k.replace(/\s+/g, ''))) return k.replace(/\s+/g, '');
    return '#4a4a4f';
  };

  /* ---------------------------------------------------------------- scroll lock */
  let locks = 0;
  const lock = () => { if (locks++ === 0) { document.documentElement.classList.add('is-locked'); document.body.classList.add('is-locked'); } };
  const unlock = () => { locks = Math.max(0, locks - 1); if (!locks) { document.documentElement.classList.remove('is-locked'); document.body.classList.remove('is-locked'); } };

  /* ================================================================ CART */
  const Cart = {
    init() {
      this.el = $('[data-cart-drawer]');
      if (!this.el) return;
      this.body = $('[data-cart-items]', this.el);
      this.foot = $('[data-cart-foot]', this.el);
      this.subtotal = $('[data-cart-subtotal]', this.el);
      this.error = $('[data-cart-error]', this.el);

      document.addEventListener('click', (e) => {
        if (e.target.closest('[data-cart-open]')) { e.preventDefault(); this.open(); }
        else if (e.target.closest('[data-cart-close]')) { this.close(); }
      });
      this.el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-line-change]');
        if (b) { this.change(b.dataset.key, parseInt(b.dataset.qty, 10)); return; }
        const a = e.target.closest('[data-piece-link]');
        if (a && RAILS.length) {
          const hit = findPiece(a.dataset.pieceLink, a.dataset.variant);
          if (hit) { e.preventDefault(); this.close(); setTimeout(() => hit.rail.openPiece(hit.i, a.dataset.variant), 380); }
        }
      });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.isOpen) this.close(); });
      this.refresh();
    },
    get isOpen() { return this.el && !this.el.hidden; },
    async request(url, body) {
      const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.description || data.message || S.error);
      return data;
    },
    async refresh() {
      try { this.render(await this.request(R.cart + '.js')); } catch (e) { /* keep server-rendered state */ }
    },
    async add(id, quantity = 1) {
      await this.request(R.cartAdd + '.js', { items: [{ id, quantity }] });
      await this.refresh();
      this.bump();
      this.open();
    },
    async change(key, quantity) {
      this.el.classList.add('is-busy');
      this.error.hidden = true;
      try { this.render(await this.request(R.cartChange + '.js', { id: key, quantity })); }
      catch (e) { this.error.textContent = e.message || S.error; this.error.hidden = false; }
      finally { this.el.classList.remove('is-busy'); }
    },
    render(cart) {
      $$('[data-cart-count]').forEach((n) => { n.textContent = cart.item_count; });
      this.el.classList.toggle('is-empty', !cart.item_count);
      if (!cart.item_count) {
        this.shown = [];
        this.body.innerHTML = `
          <div class="drawer__empty">
            <svg class="drawer__hanger" width="120" height="70" viewBox="0 0 120 70" aria-hidden="true">
              <path d="M60 4c-6 0-9 4-9 8 0 5 4 6 7 8l2 2-52 34c-4 3-2 8 3 8h98c5 0 7-5 3-8L60 22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <p>${esc(S.empty)}</p>
            <button type="button" class="drawer__back" data-cart-close>${esc(S.backToRail || '')}</button>
          </div>`;
        this.foot.hidden = true;
        return;
      }
      this.foot.hidden = false;
      let total = formatMoney(cart.total_price);
      if (cart.currency && !total.includes(cart.currency)) total += ' ' + cart.currency;
      this.subtotal.textContent = total;
      const known = new Set(this.shown || []);
      this.shown = cart.items.map((it) => it.key);
      this.body.innerHTML = cart.items.map((it, n) => {
        /* the same picture Shopify shows at checkout (the variant's own photo); the hanger photo only when the
           product has no photo of its own (or its photo is the hanger one) */
        const own = it.image && !/_rail-|gruccia/i.test(it.image);
        const h = own ? null : (hangerFor(it) || it.image || null);
        const link = pieceLink(it);
        const fresh = !known.has(it.key);
        return `
        <div class="line${fresh ? ' is-new' : ''}" style="--n:${fresh ? n : 0}">
          <a class="line__media${h ? ' is-hanger' : ''}" href="${esc(link)}" data-piece-link="${esc(it.handle || '')}" data-variant="${it.variant_id}" aria-label="${esc(it.product_title)}">
            <i class="line__bar" aria-hidden="true"></i>
            ${h ? `<img class="line__hanger" src="${esc(imgUrl(h, 420))}" alt="" loading="lazy" draggable="false">`
                : (it.image ? `<img class="line__img" src="${esc(imgUrl(it.image, 300))}" alt="" loading="lazy">` : '')}
          </a>
          <div class="line__info">
            <a class="line__title" href="${esc(link)}" data-piece-link="${esc(it.handle || '')}" data-variant="${it.variant_id}">${esc(it.product_title)}</a>
            ${it.product_has_only_default_variant ? '' : `<p class="line__variant">${esc(it.variant_title || '')}</p>`}
            <div class="line__qty">
              <div class="qty" role="group" aria-label="${esc(S.quantity)}">
                <button type="button" data-line-change data-key="${esc(it.key)}" data-qty="${it.quantity - 1}" aria-label="−1">−</button>
                <span>${it.quantity}</span>
                <button type="button" data-line-change data-key="${esc(it.key)}" data-qty="${it.quantity + 1}" aria-label="+1">+</button>
              </div>
              <p class="line__price">${esc(formatMoney(it.final_line_price))}</p>
            </div>
          </div>
          <button type="button" class="line__remove" data-line-change data-key="${esc(it.key)}" data-qty="0" aria-label="${esc(S.remove)}" title="${esc(S.remove)}">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1 1 11" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
          </button>
        </div>`;
      }).join('');
    },
    bump() {
      $$('.bag-count').forEach((n) => { n.classList.remove('is-bump'); void n.offsetWidth; n.classList.add('is-bump'); });
    },
    open() {
      if (this.isOpen) return;
      this.lastFocus = document.activeElement;
      this.el.hidden = false;
      lock();
      requestAnimationFrame(() => requestAnimationFrame(() => this.el.classList.add('is-open')));
      setTimeout(() => $('[data-cart-close].icon-btn', this.el)?.focus({ preventScroll: true }), 60);
    },
    close() {
      if (!this.isOpen) return;
      this.el.classList.remove('is-open');
      setTimeout(() => { this.el.hidden = true; unlock(); this.lastFocus?.focus?.({ preventScroll: true }); }, 520);
    }
  };

  /* ================================================================ RAIL PIECES <-> CART
     The cart shows each piece as it hangs on the rail (its hanger photo). Pieces are found in the rail data on the page;
     their hanger photos are also remembered (localStorage) for pages without the rail. */
  const RAILS = [];
  const HANGER_KEY = 'othman-hangers';
  let hangerCache = null;
  const hangerStore = () => {
    if (!hangerCache) { try { hangerCache = JSON.parse(localStorage.getItem(HANGER_KEY) || '{}'); } catch (e) { hangerCache = {}; } }
    return hangerCache;
  };
  const rememberHanger = (variantId, src) => {
    const st = hangerStore();
    if (!variantId || !src || st[variantId] === src) return;
    st[variantId] = src;
    try { localStorage.setItem(HANGER_KEY, JSON.stringify(st)); } catch (e) { /* ignore */ }
  };
  function findPiece(handle, variantId) {
    const vid = variantId ? String(variantId) : '';
    let first = null;
    for (const rail of RAILS) {
      for (let i = 0; i < rail.data.length; i++) {
        const p = rail.data[i];
        const byVariant = vid && (p.variants || []).some((v) => String(v.id) === vid);
        if (byVariant) return { rail, i, p };
        if (!first && handle && p.handle === handle) first = { rail, i, p };
      }
    }
    return first;
  }
  function hangerFor(it) {
    const hit = findPiece(it.handle, it.variant_id);
    if (hit) {
      const ph = photosFromMedia(hit.p);
      const src = ph && ph.photos.front && ph.photos.front.src;
      if (src) { rememberHanger(it.variant_id, src); return src; }
    }
    return hangerStore()[it.variant_id] || null;
  }
  const pieceLink = (it) => `${R.root}?piece=${encodeURIComponent(it.handle || '')}&variant=${it.variant_id}#shop`;

  /* ================================================================ PRODUCT FORM */
  function bindProductForm(root, product, opts = {}) {
    const form = $('[data-product-form]', root);
    if (!form || !product || !product.variants || !product.variants.length) return;
    const idInput = form.querySelector('input[name="id"]');
    const addBtn = $('[data-add]', form);
    const msg = $('[data-form-msg]', form);
    const stockEl = $('[data-stock]', form);
    const priceEl = $('[data-price]', root);
    const compareEl = $('[data-compare]', root);
    const fieldsets = $$('.opt', form);
    const selected = () => fieldsets.map((fs) => fs.querySelector('input:checked')?.value);
    const find = (sel) => product.variants.find((v) => v.options.every((o, i) => sel[i] == null || o === sel[i]));
    const inline = !!opts.priceInButton;

    function update() {
      const sel = selected();
      const v = fieldsets.length ? find(sel) : product.variants[0];
      fieldsets.forEach((fs, i) => {
        const nm = $('[data-opt-name]', fs);
        if (nm) nm.textContent = sel[i] || '';
        $$('.opt__btn', fs).forEach((lbl) => {
          const test = sel.slice();
          test[i] = lbl.querySelector('input').value;
          const m = find(test);
          lbl.classList.toggle('is-unavailable', !m || !m.available);
        });
      });
      if (v) {
        idInput.value = v.id;
        if (priceEl) priceEl.textContent = formatMoney(v.price);
        if (compareEl) compareEl.textContent = v.compare && v.compare > v.price ? formatMoney(v.compare) : '';
        addBtn.disabled = !v.available;
        addBtn.textContent = v.available ? (inline ? `${S.addToBag} — ${formatMoney(v.price)}` : S.addToBag) : S.soldOut;
        if (stockEl) {
          const low = v.available && v.stock != null && v.stock > 0 && v.stock <= 3;
          stockEl.textContent = !low ? '' : (v.stock === 1 ? (S.lastOne || '') : String(S.onlyLeft || '').replace('[count]', v.stock));
        }
      } else {
        addBtn.disabled = true;
        addBtn.textContent = S.unavailable;
        if (stockEl) stockEl.textContent = '';
      }
      if (opts.onVariant) opts.onVariant(v);
    }

    form.addEventListener('change', (e) => { if (e.target.matches('.opt input')) update(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (addBtn.disabled) return;
      const label = addBtn.textContent;
      addBtn.disabled = true;
      addBtn.textContent = S.adding;
      msg.textContent = '';
      msg.classList.remove('is-error');
      try {
        await Cart.add(parseInt(idInput.value, 10), 1);
        addBtn.textContent = S.added;
        setTimeout(() => { addBtn.textContent = label; addBtn.disabled = false; }, 1600);
      } catch (err) {
        msg.textContent = err.message || S.error;
        msg.classList.add('is-error');
        addBtn.textContent = label;
        addBtn.disabled = false;
      }
    });
    update();
  }

  function isDefaultOnly(p) {
    return p.variants.length <= 1 && (!p.options.length || (p.options.length === 1 && p.options[0].values.length <= 1));
  }
  const isColourOpt = (name) => /colou?r|colore|farbe|couleur/i.test(name);

  /* colours: classic round swatches. `colors` = the pieces of the same product (one per colour on the rail) */
  function renderColors(colors) {
    if (!colors || colors.length < 2) return '';
    const cur = colors.find((c) => c.active) || colors[0];
    return `
      <div class="pcolors" role="group" aria-label="${esc(S.colour || 'Colour')}">
        <p class="label pcolors__label">${esc(S.colour || 'Colour')} <span data-pcolor-name>${esc(cur.name)}</span></p>
        <div class="pcolors__list">${colors.map((c) => `
          <button type="button" class="pcolor${c.active ? ' is-active' : ''}${c.available ? '' : ' is-sold'}" data-viewer-color="${c.index}"
            aria-pressed="${c.active}" aria-label="${esc(c.name)}" title="${esc(c.name)}" data-name="${esc(c.name)}" data-src="${esc(c.src)}"
            style="--sw:${esc(swatchColor(c.name))}"><span></span></button>`).join('')}
        </div>
      </div>`;
  }

  /* "Uncut Pant — Grigio" -> "Uncut Pant" when the colour is shown by the swatches */
  const baseTitle = (p) => {
    if (!p.color) return p.title;
    const t = String(p.title), c = String(p.color);
    const m = t.match(/^(.*?)\s*[—–-]\s*(.+)$/);
    return m && m[2].trim().toLowerCase() === c.trim().toLowerCase() ? m[1] : t;
  };

  function renderInfo(p, colors) {
    const v0 = (p.variants || []).find((v) => v.available) || (p.variants || [])[0];
    let options = '';
    if (v0 && !isDefaultOnly(p)) {
      options = p.options.map((o, i) => {
        const swatch = isColourOpt(o.name);
        const values = o.values.map((val) => `
          <label class="opt__btn" title="${esc(val)}">
            <input type="radio" name="vopt-${i}" value="${esc(val)}" ${v0.options[i] === val ? 'checked' : ''} aria-label="${esc(val)}">
            <span${swatch ? ` style="--sw:${esc(swatchColor(val))}"` : ''}>${swatch ? '' : esc(val)}</span>
          </label>`).join('');
        const single = o.values.length < 2 ? ' is-single' : '';
        const legend = swatch ? `${esc(o.name)} <span data-opt-name></span>` : esc(o.name);
        return `<fieldset class="opt${swatch ? ' opt--swatch' : ''}${single}"><legend class="label">${legend}</legend><div class="opt__values">${values}</div></fieldset>`;
      }).join('');
    }
    const buy = p.demo || !v0
      ? `<p class="pinfo__soon">${esc(S.comingSoon)}</p>`
      : `<form class="pinfo__form" data-product-form novalidate>
           <input type="hidden" name="id" value="${v0.id}">
           ${options}
           <span class="opt__stock" data-stock></span>
           <div class="pinfo__buy"><button type="submit" class="btn btn--solid btn--block" data-add>${esc(S.addToBag)}</button></div>
           <p class="pinfo__msg" data-form-msg role="status"></p>
         </form>`;
    const price = p.demo ? esc(S.comingSoon) : esc(formatMoney(v0 ? v0.price : p.price));
    return `
      <div class="pinfo">
        <div class="pinfo__head">
          ${p.type ? `<p class="label">${esc(p.type)}</p>` : ''}
          <h2 class="pinfo__title" id="ViewerTitle">${esc(baseTitle(p))}</h2>
          <p class="pinfo__price"><span data-price>${price}</span><s class="pinfo__compare" data-compare></s></p>
        </div>
        ${renderColors(colors)}
        ${buy}
        ${p.description ? `<div class="pinfo__desc">${esc(p.description)}</div>` : ''}
      </div>`;
  }

  const readJSON = (el) => { try { return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; } };
  /* real-photo sets: from the theme manifest, or from product images named *_rail-front / _rail-side / _rail-back */
  const FRAME_ASPECT = 900 / 980, FRAME_RAIL = 0.0492;
  const photosFromMedia = (p) => {
    const ph = {};
    (p.media || []).forEach((u) => {
      const m = String(u).match(/_rail-(front|side|back)(?:_w(\d{3})-(\d{3}))?/i);
      if (m && !ph[m[1].toLowerCase()]) {
        ph[m[1].toLowerCase()] = { src: u, left: 0, top: 0, width: 1, height: 1, hx: 0.5, w0: m[2] ? +m[2] / 1000 : 0.25, w1: m[3] ? +m[3] / 1000 : 0.75 };
      }
    });
    return ph.front ? { aspect: FRAME_ASPECT, railY: FRAME_RAIL, photos: ph } : null;
  };
  const turntableFor = (manifest, p) => {
    if (!p) return null;
    const fromMedia = photosFromMedia(p);
    if (fromMedia) return fromMedia;
    if (!manifest) return null;
    if (manifest[p.turntable]) return manifest[p.turntable];
    if (manifest[p.handle]) return manifest[p.handle];
    const hay = `${p.handle || ''} ${p.title || ''}`.toLowerCase();
    return Object.values(manifest).find((t) => (t.match || []).some((w) => hay.includes(w))) || null;
  };
  const halfOf = (ph) => (ph.w0 != null ? Math.max(0.5 - ph.w0, ph.w1 - 0.5) : Math.max(0.5 - ph.left, ph.left + ph.width - 0.5));
  const smooth = (t) => t * t * (3 - 2 * t);
  /* average fabric colour of a hanger photo (body of the garment, opaque pixels only) */
  const colorCache = {};
  const sampleColor = (src) => {
    if (!src) return Promise.resolve(null);
    if (colorCache[src]) return colorCache[src];
    colorCache[src] = new Promise((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        try {
          const W = 48, H = 52, c = document.createElement('canvas');
          c.width = W; c.height = H;
          const x = c.getContext('2d', { willReadFrequently: true });
          x.drawImage(im, 0, 0, W, H);
          const d = x.getImageData(Math.round(W * 0.3), Math.round(H * 0.25), Math.round(W * 0.4), Math.round(H * 0.45)).data;
          let r = 0, g = 0, b = 0, n = 0;
          for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 220) { r += d[k]; g += d[k + 1]; b += d[k + 2]; n++; }
          resolve(n > 20 ? `rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})` : null);
        } catch (e) { resolve(null); }
      };
      im.onerror = () => resolve(null);
      im.src = src;
    });
    return colorCache[src];
  };
  const placePhoto = (im, ph) => {
    Object.assign(im.style, { left: ph.left * 100 + '%', top: ph.top * 100 + '%', width: ph.width * 100 + '%', height: ph.height * 100 + '%', transformOrigin: `${(ph.hx != null ? ph.hx : 0.5) * 100}% 0` });
  };

  /* Shadows on the wall: each one is the photo's silhouette, blurred ONCE into a small canvas.
     (A CSS blur filter on the shadow was re-rendered at every frame of a rail scroll, since the
     shadows re-skew as the pieces slide: that was the lag.) Moving / skewing / fading the canvas is cheap. */
  const CAST_PAD = 0.07;            // room around the photo for the blur (fraction of the frame)
  const CAST_RES = 0.5;             // canvas px per screen px: the shadow is soft anyway
  const canvasBlur = (() => {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 9;
      const x = c.getContext('2d'); x.filter = 'blur(2px)'; x.fillRect(4, 4, 1, 1);
      return x.getImageData(1, 4, 1, 1).data[3] > 0;
    } catch (e) { return false; }
  })();
  const placeCast = (c, ph) => {
    Object.assign(c.style, { left: (ph.left - CAST_PAD) * 100 + '%', top: (ph.top - CAST_PAD) * 100 + '%', width: (ph.width + CAST_PAD * 2) * 100 + '%', height: (ph.height + CAST_PAD * 2) * 100 + '%' });
  };
  let castScratch = null;
  function bakeCast(c, im, ph, FW, FH, blur) {
    if (!c || !im.complete || !im.naturalWidth || !FW) return;
    const s = CAST_RES, pw = Math.max(1, Math.round(ph.width * FW * s)), phh = Math.max(1, Math.round(ph.height * FH * s));
    const mx = Math.round(CAST_PAD * FW * s), my = Math.round(CAST_PAD * FH * s);
    const key = `${pw}x${phh}:${blur}`;
    if (c.dataset.baked === key) return;
    c.dataset.baked = key;
    // 1. black silhouette of the photo
    const sil = castScratch || (castScratch = document.createElement('canvas'));
    sil.width = pw; sil.height = phh;
    const sx = sil.getContext('2d');
    sx.globalCompositeOperation = 'source-over';
    sx.clearRect(0, 0, pw, phh);
    sx.drawImage(im, 0, 0, pw, phh);
    sx.globalCompositeOperation = 'source-in';
    sx.fillStyle = '#000'; sx.fillRect(0, 0, pw, phh);
    // 2. blurred into the shadow canvas
    c.width = pw + mx * 2; c.height = phh + my * 2;
    const x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    const r = blur * s;
    if (canvasBlur || r < 1) {
      x.filter = r >= 0.5 ? `blur(${r.toFixed(1)}px)` : 'none';
      x.drawImage(sil, mx, my);
      x.filter = 'none';
    } else {
      // no canvas filter (older Safari): shrink and enlarge again, which blurs about as much
      const k = Math.min(1, 1 / r), t = document.createElement('canvas');
      t.width = Math.max(1, Math.round(c.width * k)); t.height = Math.max(1, Math.round(c.height * k));
      const tx = t.getContext('2d');
      tx.imageSmoothingQuality = 'high';
      tx.drawImage(sil, mx * k, my * k, pw * k, phh * k);
      x.imageSmoothingQuality = 'high';
      x.drawImage(t, 0, 0, c.width, c.height);
    }
  }
  /* blend between real photos placed on a circle of angles (front 0, back 180, side 270):
     the outgoing photo turns away and fades, the incoming one turns in — no CG frames */
  function applyPose(keys, a, tilt = 52, casts) {
    if (!keys.length) return;
    const n = ((a % 360) + 360) % 360;
    let prev = keys[keys.length - 1], next = keys[0];
    for (let i = 0; i < keys.length; i++) if (keys[i].a <= n) { prev = keys[i]; next = keys[(i + 1) % keys.length]; }
    const span = keys.length === 1 ? 360 : (((next.a - prev.a) + 360) % 360 || 360);
    const t = keys.length === 1 ? 0 : (((n - prev.a) + 360) % 360) / span;
    const e = smooth(t);
    const fade = (x) => clamp((x - 0.28) / 0.44, 0, 1);
    keys.forEach((k) => {
      let op = 0, rot = 0;
      if (k === prev) { op = 1 - fade(e); rot = e * tilt; }
      if (k === next && keys.length > 1) { op = Math.max(op, fade(e)); rot = k === prev ? rot : -(1 - e) * tilt; }
      k.el.style.opacity = op.toFixed(3);
      k.el.style.transform = rot ? `rotateY(${rot.toFixed(2)}deg)` : '';
      if (casts && k.cast) k.cast.style.opacity = op.toFixed(3);
    });
  }

  /* ================================================================ TURN (viewer / product page) — real photos only
     Easy to turn: tap = next view, a short swipe = next view in that direction, view buttons jump straight there.
     Between two views the photos cross-fade in perspective (applyPose), never a CG frame. */
  const VIEW_ANGLE = { front: 0, back: 180, side: 270 };
  const VIEW_ORDER = ['front', 'side', 'back'];
  class Turntable {
    constructor(wrap, opts = {}) {
      this.wrap = wrap;
      this.onView = opts.onView || null;
      this.onTouch = opts.onTouch || null;
      this.angle = 0; this.goal = null; this.keys = []; this.view = null;
      this.tick = this.tick.bind(this);
      let startX = 0, startY = 0, startA = 0, lastX = 0, downT = 0, pid = null, moved = false;
      wrap.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        this.dragging = true; pid = e.pointerId; moved = false;
        startX = lastX = e.clientX; startY = e.clientY; downT = e.timeStamp;
        startA = this.angle; this.goal = null;
      });
      wrap.addEventListener('pointermove', (e) => {
        if (!this.dragging || e.pointerId !== pid) return;
        const dx = e.clientX - startX;
        if (!moved && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(e.clientY - startY)) {
          moved = true;
          try { wrap.setPointerCapture(pid); } catch (err) { /* ignore */ }
          if (this.onTouch) this.onTouch();
        }
        if (!moved) return;
        lastX = e.clientX;
        // a finger needs less travel than a mouse: ~half the screen width = a quarter turn
        const k = e.pointerType === 'mouse' ? 0.5 : 0.85;
        this.set(startA - dx * k);
      });
      const end = (e, cancelled) => {
        if (!this.dragging || (e.pointerId != null && e.pointerId !== pid)) return;
        this.dragging = false;
        const dx = lastX - startX;
        if (!moved) {
          // tap on the garment: turn to the next view (front -> side -> back)
          if (!cancelled && e.timeStamp - downT < 450 && Math.abs(e.clientY - startY) < 10) { this.step(1); if (this.onTouch) this.onTouch(); }
          else this.goal = null;
        } else if (Math.abs(dx) > 24) {
          this.flick(dx < 0 ? 1 : -1);
        } else this.goal = null;
        this.run();
      };
      wrap.addEventListener('pointerup', (e) => end(e, false));
      wrap.addEventListener('pointercancel', (e) => end(e, true));
      wrap.addEventListener('lostpointercapture', (e) => end(e, false));
      wrap.addEventListener('dragstart', (e) => e.preventDefault());
    }
    load(tt, startAngle = 0) {
      this.stop();
      this.tt = tt; this.angle = startAngle; this.goal = null; this.keys = []; this.view = null;
      $$('.viewer__photo', this.wrap).forEach((n) => n.remove());
      const ph = (tt && tt.photos) || {};
      const has = !!ph.front;
      this.wrap.classList.toggle('has-turntable', has);
      this.wrap.classList.toggle('photo-on', has);
      this.wrap.classList.remove('show-back');
      if (has) {
        this.wrap.style.setProperty('--aspect', tt.aspect || FRAME_ASPECT);
        Object.entries(ph).forEach(([view, info]) => {
          if (VIEW_ANGLE[view] == null) return;
          const im = document.createElement('img');
          im.className = 'viewer__photo is-on'; im.alt = ''; im.decoding = 'async'; im.src = info.src;
          im.draggable = false;
          placePhoto(im, info);
          this.wrap.appendChild(im);
          this.keys.push({ a: VIEW_ANGLE[view], el: im, view });
        });
        this.keys.sort((x, y) => x.a - y.a);
        const bottom = Math.max(...Object.values(ph).map((x) => x.top + x.height));
        this.wrap.style.setProperty('--trim', clamp(1 - bottom - 0.035, 0, 0.5).toFixed(3));
      } else {
        this.wrap.style.removeProperty('--aspect');
        this.wrap.style.removeProperty('--trim');
      }
      this.set(this.angle);
      this.run();
    }
    /* views available, in turning order */
    views() {
      if (this.keys.length) return VIEW_ORDER.filter((v) => this.keys.some((k) => k.view === v));
      return ['front', 'back'];
    }
    unload() { this.stop(); }
    fit() {}
    angles() { return this.keys.length ? this.keys.map((k) => k.a) : [0, 180]; }
    nearest(a) {
      const n = ((a % 360) + 360) % 360;
      let diff = 999;
      this.angles().forEach((ta) => { const d = ((ta - n + 540) % 360) - 180; if (Math.abs(d) < Math.abs(diff)) diff = d; });
      return diff;
    }
    set(a) {
      this.angle = a;
      if (this.keys.length) applyPose(this.keys, a);
      else {
        const n = ((a % 360) + 360) % 360;
        this.wrap.classList.toggle('show-back', n > 90 && n < 270);
      }
      // the view you are (nearly) looking at
      const n = ((Math.round(a + this.nearest(a)) % 360) + 360) % 360;
      const v = this.keys.length ? (this.keys.find((k) => Math.abs(k.a - n) < 1) || {}).view : (n === 180 ? 'back' : 'front');
      if (v && v !== this.view) { this.view = v; if (this.onView) this.onView(v); }
    }
    /* go to a view by the shortest way round */
    goTo(view) {
      const ta = VIEW_ANGLE[view];
      if (ta == null) return;
      const base = this.goal != null ? this.goal : this.angle;
      const n = ((base % 360) + 360) % 360;
      this.goal = base + (((ta - n + 540) % 360) - 180);
      this.run();
    }
    /* next / previous view in turning order (front -> side -> back) */
    step(dir) {
      const order = this.views();
      if (order.length < 2) return;
      const base = this.goal != null ? this.goal : this.angle;
      const n = ((Math.round(base + this.nearest(base)) % 360) + 360) % 360;
      const cur = Math.max(0, order.findIndex((v) => VIEW_ANGLE[v] === n));
      const next = order[(cur + dir + order.length) % order.length];
      // keep turning the same way the order goes (front 0 -> side 270 -> back 180 means the angle decreases)
      const ta = VIEW_ANGLE[next];
      let d = ((((n - ta) * dir) % 360) + 360) % 360;
      if (d === 0) d = 360;
      this.goal = base + this.nearest(base) - d * dir;
      this.run();
    }
    /* released after a swipe: finish the turn in that direction (unless barely past a view) */
    flick(dirAngle) {
      const back = this.nearest(this.angle);
      if (Math.abs(back) < 14) { this.goal = this.angle + back; return; }
      const n = ((this.angle % 360) + 360) % 360;
      let best = 999;
      this.angles().forEach((ta) => { const d = ((((ta - n) * dirAngle) % 360) + 360) % 360; if (d > 0.5 && d < best) best = d; });
      this.goal = best < 999 ? this.angle + best * dirAngle : null;
    }
    run() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
    tick(t) {
      const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
      this.raf = 0;
      if (this.dragging) return;
      if (this.goal == null) this.goal = this.angle + this.nearest(this.angle);
      const diff = this.goal - this.angle;
      if (Math.abs(diff) < 0.3 || reduceMotion.matches) { this.set(this.goal); this.goal = null; return; }
      this.set(this.angle + diff * Math.min(1, dt * 6.5));
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /* ================================================================ VIEWER (overlay) */
  class Viewer {
    constructor(root, rail) {
      this.rail = rail;
      this.el = $('[data-viewer]', root);
      if (!this.el) return;
      this.turnWrap = $('[data-viewer-turn]', this.el);
      this.front = $('[data-viewer-front]', this.el);
      this.back = $('[data-viewer-back]', this.el);
      this.info = $('[data-viewer-info]', this.el);
      this.count = $('[data-viewer-count]', this.el);
      this.scroll = $('.viewer__scroll', this.el);
      this.views = $('[data-viewer-views]', this.el);
      this.hint = $('[data-viewer-turnhint]', this.el);
      this.turntable = new Turntable(this.turnWrap, {
        onView: (v) => this.markView(v),
        onTouch: () => this.hideHint()
      });
      document.body.appendChild(this.el); // escape transformed ancestors

      this.el.addEventListener('click', (e) => {
        const sw = e.target.closest('[data-viewer-color]');
        const vb = e.target.closest('[data-view]');
        if (sw) this.switchColor(parseInt(sw.dataset.viewerColor, 10));
        else if (vb) { this.turntable.goTo(vb.dataset.view); this.hideHint(); }
        else if (e.target.closest('[data-viewer-close]')) this.close();
        else if (e.target.closest('[data-viewer-prev]')) this.go(-1);
        else if (e.target.closest('[data-viewer-next]')) this.go(1);
      });
      // hovering a swatch previews its name
      this.el.addEventListener('pointerover', (e) => {
        const sw = e.target.closest('.pcolor');
        const nm = $('[data-pcolor-name]', this.el);
        if (nm) nm.textContent = sw ? sw.dataset.name : ($('.pcolor.is-active', this.el)?.dataset.name || nm.textContent);
      });
      document.addEventListener('keydown', (e) => {
        if (this.el.hidden || Cart.isOpen) return;
        if (e.key === 'Escape') this.close();
        if (e.target.closest && e.target.closest('input, textarea, select')) return;
        if (e.key === 'ArrowRight') this.go(1);
        if (e.key === 'ArrowLeft') this.go(-1);
      });
    }
    fill(i, startAngle = 0) {
      const p = this.rail.data[i];
      if (!p) return;
      this.i = i;
      const n = this.rail.data.length;
      const tt = turntableFor(this.rail.manifest, p);
      const real = !!(tt && tt.photos && tt.photos.front);
      if (!real) {
        if (p.front) { this.front.src = p.front.src; this.front.alt = p.front.alt || p.title; }
        const back = p.back || p.front;
        if (back) { this.back.src = back.src; this.back.alt = back.alt || p.title; }
      }
      this.turntable.load(tt, startAngle);
      this.renderViews(p, tt);
      this.info.innerHTML = renderInfo(p, this.colors(i));
      // the real fabric colour, read from the hanger photo (falls back to the colour name)
      $$('.pcolor', this.info).forEach((b) => sampleColor(b.dataset.src).then((c) => { if (c) b.style.setProperty('--sw', c); }));
      // count and arrows follow the filter chosen on the rail
      const vis = this.rail.visibleIdx();
      const pos = Math.max(0, vis.indexOf(i));
      const total = vis.length || n;
      this.count.textContent = `${String(pos + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
      $$('[data-viewer-prev], [data-viewer-next]', this.el).forEach((b) => { b.hidden = total < 2; });
      bindProductForm(this.info, p, {
        priceInButton: false,
        onVariant: (v) => { if (!real && v && v.image && this.front) this.front.src = v.image; }
      });
    }
    selectVariant(variantId) {
      const p = this.rail.data[this.i];
      const v = p && (p.variants || []).find((x) => String(x.id) === String(variantId));
      if (!v) return;
      $$('.opt', this.info).forEach((fs, k) => {
        const inp = $$('input', fs).find((x) => x.value === v.options[k]);
        if (inp && !inp.checked) { inp.checked = true; inp.dispatchEvent(new Event('change', { bubbles: true })); }
      });
    }
    /* view buttons with a thumbnail of each real photo */
    renderViews(p, tt) {
      if (!this.views) return;
      const ph = (tt && tt.photos) || {};
      const label = { front: S.front || 'Front', side: S.side || 'Side', back: S.back || 'Back' };
      let list;
      if (ph.front) list = VIEW_ORDER.filter((v) => ph[v]).map((v) => ({ v, src: ph[v].src }));
      else {
        const f = p.front && (p.front.small || p.front.src), b = p.back && (p.back.small || p.back.src);
        list = f && b && b !== f ? [{ v: 'front', src: f }, { v: 'back', src: b }] : [];
      }
      this.views.hidden = list.length < 2;
      this.turnWrap.classList.toggle('can-turn', list.length > 1);
      this.views.innerHTML = list.map(({ v, src }) => `
        <button type="button" class="vview" data-view="${v}" aria-pressed="false">
          <span class="vview__img"><img src="${esc(imgUrl(src, 180))}" alt="" loading="lazy" draggable="false"></span>
          <span class="vview__name">${esc(label[v])}</span>
        </button>`).join('');
      this.markView(this.turntable.view || 'front');
      if (this.hint) this.hint.hidden = list.length < 2 || this.hintDone;
    }
    markView(v) {
      if (!this.views) return;
      $$('.vview', this.views).forEach((b) => {
        const on = b.dataset.view === v;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    hideHint() {
      if (this.hintDone) return;
      this.hintDone = true;
      if (this.hint) this.hint.classList.add('is-gone');
    }
    /* the other colours of the same product: each colour is its own piece on the rail (same Shopify product) */
    colors(i) {
      const p = this.rail.data[i];
      if (!p || !p.color) return [];
      return this.rail.data.map((d, j) => ({ d, j })).filter((x) => x.d.color && x.d.id === p.id).map(({ d, j }) => {
        const tt = turntableFor(this.rail.manifest, d);
        const src = (tt && tt.photos && tt.photos.front && tt.photos.front.src) || (d.front && d.front.small) || '';
        return { index: j, name: d.color, available: d.available !== false, active: j === i, src };
      });
    }
    /* colour change: the new colour comes down over the old one like a curtain — two real photos, no CG */
    async switchColor(j) {
      if (j === this.i || !this.rail.data[j] || this.switching) return;
      const angle = this.turntable.goal != null ? this.turntable.goal : this.turntable.angle;
      const wrap = this.turnWrap;
      const keepScroll = this.info.scrollTop;
      if (reduceMotion.matches || !wrap.animate) {
        this.fill(j, angle);
        this.info.scrollTop = keepScroll;
        this.rail.setTaken(j); this.rail.focusIndex(j);
        return;
      }
      this.switching = true;
      const ghost = wrap.cloneNode(true);
      ghost.removeAttribute('data-viewer-turn');
      $$('[data-viewer-front], [data-viewer-back], [data-viewer-loading], [data-viewer-canvas]', ghost).forEach((n) => n.remove());
      ghost.classList.add('viewer__ghost');
      Object.assign(ghost.style, {
        position: 'absolute', left: wrap.offsetLeft + 'px', top: wrap.offsetTop + 'px',
        width: wrap.offsetWidth + 'px', height: wrap.offsetHeight + 'px', margin: '0'
      });
      wrap.parentNode.appendChild(ghost);
      const line = document.createElement('span');
      line.className = 'viewer__wipe';
      Object.assign(line.style, { left: wrap.offsetLeft + 'px', top: wrap.offsetTop + 'px', width: wrap.offsetWidth + 'px' });
      wrap.parentNode.appendChild(line);

      this.fill(j, angle);
      this.info.scrollTop = keepScroll;
      this.rail.setTaken(j); this.rail.focusIndex(j);
      // wait for the new photos so the curtain never uncovers an empty frame
      const imgs = $$('.viewer__photo', wrap).concat(wrap.classList.contains('has-turntable') ? [] : [this.front]);
      await Promise.race([
        Promise.all(imgs.map((im) => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()))),
        new Promise((r) => setTimeout(r, 900))
      ]);
      const h = wrap.offsetHeight;
      const opts = { duration: 950, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' };
      const a = ghost.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], opts);
      line.animate([{ transform: 'translateY(0)', opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 }, { transform: `translateY(${h}px)`, opacity: 0 }], opts);
      a.onfinish = () => { ghost.remove(); line.remove(); this.switching = false; };
    }
    open(i, fromEl) {
      if (!this.el) return;
      this.lastFocus = fromEl || document.activeElement;
      this.el.hidden = false;
      this.scroll.scrollTop = 0;
      this.info.scrollTop = 0;
      lock();
      this.fill(i, 0);
      this.rail.setTaken(i);
      requestAnimationFrame(() => {
        this.el.classList.add('is-open');
        const src = fromEl && $('.garment__swing', fromEl);
        if (src && !reduceMotion.matches && this.turnWrap.animate) {
          const a = src.getBoundingClientRect();
          const b = this.turnWrap.getBoundingClientRect();
          if (a.width && b.width) {
            const s = a.height / b.height;
            const dx = (a.left + a.width / 2) - (b.left + b.width / 2);
            const dy = (a.top + a.height / 2) - (b.top + b.height / 2);
            this.turnWrap.animate(
              [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }],
              { duration: 900, easing: 'cubic-bezier(.16,1,.3,1)' }
            );
          }
        }
      });
      setTimeout(() => $('.viewer__close', this.el)?.focus({ preventScroll: true }), 80);
    }
    go(delta) {
      const vis = this.rail.visibleIdx();
      const n = vis.length;
      if (n < 2) return;
      const pos = Math.max(0, vis.indexOf(this.i));
      const i = vis[(pos + delta + n) % n];
      const out = this.turnWrap.animate ? this.turnWrap.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-delta * 40}px)` }], { duration: 180, fill: 'forwards' }) : null;
      const swap = () => {
        this.fill(i, delta > 0 ? -60 : 60);
        this.turntable.goTo('front');        // swing round to face you
        this.info.scrollTop = 0;
        this.rail.setTaken(i);
        this.rail.focusIndex(i);
        if (this.turnWrap.animate) this.turnWrap.animate([{ opacity: 0, transform: `translateX(${delta * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
        if (out) out.cancel();
      };
      if (out) out.onfinish = swap; else swap();
    }
    close() {
      if (!this.el || this.el.hidden) return;
      $$('.viewer__ghost, .viewer__wipe', this.el).forEach((n) => n.remove());
      this.switching = false;
      this.el.classList.remove('is-open');
      const i = this.i;
      setTimeout(() => {
        this.el.hidden = true;
        this.turntable.unload();
        unlock();
        this.rail.setTaken(-1);
        this.rail.kick(i, 50);
        const target = this.rail.items[i]?.el || this.lastFocus;
        target?.focus?.({ preventScroll: true });
      }, 450);
    }
  }

  /* ================================================================ DUST IN THE BEAM */
  class Dust {
    constructor(canvas, rail) {
      this.c = canvas; this.ctx = canvas.getContext('2d'); this.rail = rail;
      this.tick = this.tick.bind(this);
      this.visible = false;
      const n = touchMQ.matches ? 36 : 70;
      this.p = Array.from({ length: n }, () => this.spawn(true));
      if ('IntersectionObserver' in window) {
        new IntersectionObserver((en) => { this.visible = en[0].isIntersecting; if (this.visible && this.on) this.loop(); }, { threshold: 0 }).observe(canvas);
      } else this.visible = true;
    }
    spawn(init) {
      return { u: Math.random() * 2 - 1, y: init ? Math.random() : 1.05, r: 0.5 + Math.random() * 1.6, s: 0.02 + Math.random() * 0.05, ph: Math.random() * 6.28, a: 0.25 + Math.random() * 0.6 };
    }
    start() { this.on = true; this.loop(); }
    loop() { if (!this.raf && this.visible) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
    tick(t) {
      this.raf = 0;
      if (!this.visible) return;
      const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
      const w = this.c.clientWidth, h = this.c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (this.c.width !== Math.round(w * dpr) || this.c.height !== Math.round(h * dpr)) { this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr); }
      const g = this.ctx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      const sx = this.rail.spotX != null ? this.rail.spotX : w / 2;
      const half = (this.rail.FW || 400) * 0.55;
      for (const q of this.p) {
        q.y -= q.s * dt * 0.25; q.ph += dt * 0.6; q.u += Math.sin(q.ph) * dt * 0.03;
        if (q.y < -0.05 || Math.abs(q.u) > 1.1) Object.assign(q, this.spawn(false));
        const spread = 0.18 + q.y * 0.82;                 // beam widens towards the floor
        const x = sx + q.u * half * spread, y = q.y * h;
        const edge = 1 - Math.min(1, Math.abs(q.u));
        const alpha = q.a * edge * (0.35 + 0.65 * (1 - q.y)) * (0.6 + 0.4 * Math.sin(q.ph * 2));
        if (alpha <= 0.02) continue;
        g.beginPath(); g.fillStyle = 'rgba(255,243,226,' + alpha.toFixed(3) + ')'; g.arc(x, y, q.r, 0, 6.283); g.fill();
      }
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /* ================================================================ THE RAIL */
  const REST = 0, FRONT = 18;   // rail sprite: index 0 = -90°, 18 = front, 36 = +90°

  class Rail {
    constructor(root) {
      this.root = root;
      this.stage = $('[data-rail-stage]', root);
      this.track = $('[data-rail-track]', root);
      this.inner = $('[data-rail-inner]', root);
      this.caption = $('[data-rail-caption]', root);
      this.capName = $('[data-caption-name]', root);
      this.capMeta = $('[data-caption-meta]', root);
      this.capBtn = $('[data-caption-btn]', root);
      this.idleHTML = this.capName ? this.capName.innerHTML : '';
      this.data = readJSON($('[data-rail-data]', root)) || [];
      this.manifest = readJSON($('[data-turntables]', root)) || {};
      this.items = $$('[data-garment]', root).map((el, i) => {
        const d = this.data[i] || {};
        const tt = turntableFor(this.manifest, d);
        const frame = $('.garment__frame', el);
        const cast = $('.garment__cast', el);
        const castFrame = $('.garment__cast-frame', el);
        const swing = $('.garment__swing', el);
        const keys = [];
        const ph = (tt && tt.photos) || {};
        el.classList.toggle('has-turntable', !!ph.front);
        el.classList.toggle('is-long', !!d.long);
        if (ph.front) {
          el.style.setProperty('--ry', tt.railY || FRAME_RAIL);
          // rail uses the resting side view (270) and the front (360 = 0)
          [['side', 270], ['front', 360]].forEach(([view, a]) => {
            const info = ph[view];
            if (!info) return;
            const im = document.createElement('img');
            im.className = 'garment__photo'; im.alt = ''; im.decoding = 'async'; im.src = info.src;
            placePhoto(im, info);
            swing.appendChild(im);
            let castIm = null;
            if (cast) { castIm = document.createElement('canvas'); castIm.className = 'garment__cast-photo'; placeCast(castIm, info); cast.appendChild(castIm); }
            const key = { a: a % 360, el: im, cast: castIm, info };
            if (castIm) im.addEventListener('load', () => this.bakeKey(key), { once: true });
            keys.push(key);
          });
          keys.sort((x, y) => x.a - y.a);
        }
        const tags = new Set((d.tags || []).map((t) => String(t).trim().toLowerCase()));
        return { el, d, tt, frame, cast, swing, keys, ph, tags, out: false, idx: REST, target: REST, shownA: null, angle: 0, vel: 0 };
      });
      if (!this.items.length) return;
      this.bar = $('.rail__bar', root);
      this.head = $('[data-rail-head]', root);
      this.dock = $('[data-rail-dock]', root);
      // layers that follow the spotlight (moved with transform only) and the ones counter-moved inside them
      this.followers = $$('.rail__beam, .rail__lamp, .rail__flare, .rail__pool, .rail__shade, .rail__lit, .rail__smoke, .rail__floor > i, .rail__bar > i', root);
      this.counters = $$('.rail__lit > i, .rail__smoke > b', root);
      this.active = -1;
      this.lastActive = 0;
      this.k = 34; this.c = 2.6;
      this.tick = this.tick.bind(this);
      this.viewer = new Viewer(root, this);
      // light / dark studio toggle (remembered)
      this.modeBtns = $$('[data-rail-mode]', root);
      let saved = null;
      try { saved = localStorage.getItem('othman-rail-mode'); } catch (e) { /* private mode */ }
      root.classList.add('mode-instant');                // no fade on first paint
      this.setMode(saved || root.dataset.mode || 'dark', false);
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('mode-instant')));
      this.modeBtns.forEach((b) => b.addEventListener('click', () => this.setMode(b.dataset.railMode, true)));
      const dc = $('[data-rail-dust]', root);
      if (dc && !reduceMotion.matches) this.dust = new Dust(dc, this);
      this.initFilters();
      RAILS.push(this);
      this.bind();
      this.measure();
      // the heading / dock change height (web font arriving, a heading wrapping): fit the pieces again
      if ('ResizeObserver' in window) {
        let rq = 0;
        const ro = new ResizeObserver(() => {
          const h = this.head ? this.head.offsetHeight : 0, d = this.dock ? this.dock.offsetHeight : 0;
          if (h === this.fitHead && d === this.fitDock) return;   // the sizes the pieces were fitted to
          cancelAnimationFrame(rq);
          rq = requestAnimationFrame(() => { this.measure(); this.moveInk(true); });
        });
        [this.head, this.dock].forEach((el) => el && ro.observe(el));
      } else if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.measure(); this.moveInk(true); });
      this.items.forEach((s) => this.render(s, true));
      this.intro();
      this.updateCaption();               // idle caption: how many pieces are on the rail
      this.deepLink();
      if (Cart.el) Cart.refresh();        // re-render the cart lines with the hanger photos now that the rail is known
    }

    /* ---------------------------------------------------------------- filters (men / women / …)
       A piece matches a filter when one of its product tags is in the filter's word list.
       Pieces tagged "unisex", or carrying none of the filters' words, appear under every filter. */
    initFilters() {
      this.filterEl = $('[data-rail-filters]', this.root);
      this.filter = 'all';
      this.type = 'all';
      // collections row: the first one is shown when the page opens
      const colEl = $('[data-rail-cols]', this.root);
      this.cols = colEl ? $$('[data-col]', colEl).map((btn) => ({ key: btn.dataset.col, btn, heading: btn.dataset.heading })) : [];
      this.colInk = colEl ? $('[data-filter-ink]', colEl) : null;
      this.titleEl = $('[data-rail-title]', this.root);
      // opens on the first collection that has pieces (an emptied collection never leaves the rail empty)
      const firstFull = this.cols.find((c) => this.items.some((s) => this.colOk(s, c.key)));
      this.col = this.cols.length ? (firstFull || this.cols[this.cols.length - 1]).key : null;
      this.cols.forEach((c) => c.btn.setAttribute('aria-pressed', String(c.key === this.col)));
      if (firstFull && this.titleEl && firstFull.heading) this.titleEl.textContent = firstFull.heading;
      this.cols.forEach((c) => c.btn.addEventListener('click', () => this.setCol(c.key)));
      this.initTypes();
      this.filters = this.filterEl ? $$('[data-filter]', this.filterEl).map((btn) => ({
        key: btn.dataset.filter, btn,
        words: (btn.dataset.filterWords || '').split(',').map((w) => w.trim()).filter(Boolean)
      })) : [];
      this.allWords = new Set(this.filters.flatMap((f) => f.words));
      this.ink = this.filterEl ? $('[data-filter-ink]', this.filterEl) : null;
      this.filters.forEach((f) => f.btn.addEventListener('click', () => this.setFilter(f.key)));
      // pieces of the other collections start off the rail (no animation)
      if (this.col) this.items.forEach((s) => {
        s.out = !this.colOk(s, this.col);
        s.el.classList.toggle('is-out', s.out);
        if (s.out) { s.el.setAttribute('tabindex', '-1'); s.el.setAttribute('aria-hidden', 'true'); }
      });
      this.updateCounts();
      this.moveInk(true);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.moveInk(true));
    }
    /* garment-type filter: built from the products' "Tipo di prodotto" (Shopify product type), most common first */
    initTypes() {
      const el = $('[data-rail-types]', this.root);
      this.types = [];
      if (!el) return;
      const norm = (t) => String(t || '').trim().toLowerCase();
      const label = (t) => { t = String(t).trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
      const seen = new Map();
      this.items.forEach((s) => {
        s.typeKey = norm(s.d.type);
        if (s.typeKey && !seen.has(s.typeKey)) seen.set(s.typeKey, { key: s.typeKey, name: label(s.d.type), n: 0 });
        if (s.typeKey) seen.get(s.typeKey).n++;
      });
      const list = [...seen.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
      if (list.length < 2) return;                                   // one type only: nothing to filter
      const allLabel = el.dataset.allLabel || 'All';
      el.insertAdjacentHTML('beforeend', [{ key: 'all', name: allLabel }].concat(list).map((t) => `
        <button type="button" class="rfilter rfilter--type" data-type="${esc(t.key)}" aria-pressed="${t.key === 'all'}">
          <span class="rfilter__name">${esc(t.name)}</span><sup class="rfilter__count" data-filter-count></sup>
        </button>`).join(''));
      el.hidden = false;
      this.typeEl = el;
      this.typeInk = $('[data-filter-ink]', el);
      this.types = $$('[data-type]', el).map((btn) => ({ key: btn.dataset.type, btn }));
      this.types.forEach((t) => t.btn.addEventListener('click', () => this.setType(t.key)));
    }
    typeOk(s, key) { return key === 'all' || s.typeKey === key; }
    colOk(s, key) { return !key || key === 'all' || (s.d.cols || []).indexOf(key) >= 0; }
    wantFor(g, t, c) { const gf = this.genderFilter(g); return this.items.map((s) => this.matches(s, gf) && this.typeOk(s, t) && this.colOk(s, c)); }
    setCol(key) {
      if (key === this.col) return;
      let want = this.wantFor(this.filter, this.type, key);
      if (!want.some(Boolean)) {          // nothing of this kind in that collection: show all of it
        this.filter = 'all'; this.type = 'all';
        this.filters.forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === 'all')));
        (this.types || []).forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === 'all')));
        want = this.wantFor('all', 'all', key);
        if (!want.some(Boolean)) return;
      }
      this.col = key;
      this.cols.forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === key)));
      const c = this.cols.find((x) => x.key === key);
      if (c && this.titleEl && c.heading) this.swapTitle(c.heading);
      this.updateCounts();
      this.moveInk();
      this.applyWant(want);
    }
    /* the big heading becomes the chosen collection's name: out of focus, in again */
    swapTitle(text) {
      const el = this.titleEl;
      if (el.textContent === text) return;
      if (reduceMotion.matches || !el.animate) { el.textContent = text; return; }
      const out = el.animate([{ opacity: 1, filter: 'blur(0px)', letterSpacing: '-0.01em' }, { opacity: 0, filter: 'blur(10px)', letterSpacing: '0.08em' }], { duration: 380, easing: 'ease-in', fill: 'forwards' });
      out.onfinish = () => {
        el.textContent = text;
        el.animate([{ opacity: 0, filter: 'blur(10px)', letterSpacing: '0.12em' }, { opacity: 1, filter: 'blur(0px)', letterSpacing: '-0.01em' }], { duration: 900, easing: 'cubic-bezier(.16,1,.3,1)' });
        out.cancel();
      };
    }
    genderFilter(key) { return this.filters.find((x) => x.key === (key || this.filter)); }
    /* counts: each row counts what its buttons would show, given the choice in the other row */
    updateCounts() {
      const set = (btn, n, on) => {
        const c = $('[data-filter-count]', btn);
        if (c) c.textContent = String(n).padStart(2, '0');
        btn.disabled = n === 0 && !on;
      };
      this.filters.forEach((f) => set(f.btn, this.items.filter((s) => this.matches(s, f) && this.typeOk(s, this.type) && this.colOk(s, this.col)).length, f.key === this.filter));
      const gf = this.genderFilter();
      (this.types || []).forEach((t) => {
        const n = this.items.filter((s) => this.matches(s, gf) && this.typeOk(s, t.key) && this.colOk(s, this.col)).length;
        set(t.btn, n, t.key === this.type);
        if (t.key !== 'all') t.btn.hidden = !this.items.some((s) => this.typeOk(s, t.key) && this.colOk(s, this.col));
      });
      (this.cols || []).forEach((c) => {
        const n = this.items.filter((s) => this.colOk(s, c.key)).length;
        set(c.btn, n, c.key === this.col);
        c.btn.hidden = n === 0 && c.key !== this.col;      // an empty collection is not offered to customers
      });
    }
    matches(s, f) {
      if (!f || f.key === 'all' || !f.words.length) return true;
      if (s.tags.has('unisex')) return true;
      let tagged = false;
      for (const t of s.tags) if (this.allWords.has(t)) { tagged = true; break; }
      return !tagged || f.words.some((w) => s.tags.has(w));
    }
    visibleIdx() { return (this.items || []).map((s, i) => (s.out ? -1 : i)).filter((i) => i >= 0); }
    moveInk(instant) {
      const place = (ink, btn) => {
        if (!ink || !btn) return;
        if (instant) ink.style.transition = 'none';
        ink.style.width = btn.offsetWidth + 'px';
        ink.style.transform = `translateX(${btn.offsetLeft}px)`;
        if (instant) { void ink.offsetWidth; ink.style.transition = ''; }
      };
      const f = this.filters.find((x) => x.key === this.filter);
      place(this.ink, f && f.btn);
      const t = (this.types || []).find((x) => x.key === this.type);
      place(this.typeInk, t && t.btn);
      const c = (this.cols || []).find((x) => x.key === this.col);
      place(this.colInk, c && c.btn);
    }
    setType(key) {
      if (key === this.type) return;
      const want = this.wantFor(this.filter, key, this.col);
      if (!want.some(Boolean)) return;
      this.type = key;
      this.types.forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === key)));
      this.moveInk();
      this.updateCounts();
      this.applyWant(want);
    }
    resetFilters() {
      this.filter = 'all'; this.type = 'all';
      this.filters.forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === 'all')));
      (this.types || []).forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === 'all')));
      this.moveInk(); this.updateCounts();
      this.applyWant(this.wantFor('all', 'all', this.col));
    }

    /* FLIP: pieces out of the filter are lifted off the rail into the dark, the others slide along
       the rail to their new (centred) places and swing as they brake; pieces coming back are hung
       on the rail from above. */
    setFilter(key) {
      const f = this.filters.find((x) => x.key === key);
      if (!f || key === this.filter) return;
      const want = this.wantFor(key, this.type, this.col);
      if (!want.some(Boolean)) return;
      this.filter = key;
      this.filters.forEach((x) => x.btn.setAttribute('aria-pressed', String(x === f)));
      this.moveInk();
      this.updateCounts();
      this.applyWant(want);
    }
    applyWant(want) {
      cancelAnimationFrame(this.glideRaf);
      const instant = reduceMotion.matches || !this.root.animate;
      const before = this.items.map((s) => s.el.getBoundingClientRect().left);
      (this.flipAnims || []).forEach((a) => a.cancel());
      (this.flipTimers || []).forEach((t) => clearTimeout(t));
      this.flipAnims = []; this.flipTimers = [];
      clearTimeout(this.filterT);

      const wasOut = this.items.map((s) => s.out);
      this.items.forEach((s, i) => {
        s.out = !want[i];
        s.el.setAttribute('tabindex', s.out ? '-1' : '0');
        if (s.out) s.el.setAttribute('aria-hidden', 'true'); else s.el.removeAttribute('aria-hidden');
        if (!s.out) s.el.classList.remove('is-out');
      });

      // new layout, centred
      this.filtering = !instant;
      this.root.classList.toggle('is-filtering', !instant);
      const keep = this.touch && this.active >= 0 && !this.items[this.active].out ? this.active : -1;
      const ref = this.active >= 0 ? this.active : this.lastActive;
      if (!this.touch) this.active = -1;
      this.layout();
      let target = 0;
      const vis = this.visibleIdx();
      if (this.touch) {
        const t = keep >= 0 ? keep : vis.reduce((b, i) => (Math.abs(i - ref) < Math.abs(b - ref) ? i : b), vis[0]);
        target = this.slots[t].center - this.stageW / 2;
      } else target = Math.max(0, (this.innerW - this.stageW) / 2);
      this.track.scrollLeft = target;
      this.lastSL = this.track.scrollLeft; this.lastSV = 0;   // a jump, not a slide: no swing
      if (this.touch) this.onScroll(); else this.updateCaption();

      if (instant) {
        this.items.forEach((s) => s.el.classList.toggle('is-out', s.out));
        this.run();
        return;
      }

      const after = this.items.map((s) => s.el.getBoundingClientRect().left);
      const lift = this.FH * 0.34;
      const leaving = [], staying = [], entering = [];
      this.items.forEach((s, i) => {
        if (s.out && !wasOut[i]) leaving.push(i);
        else if (!s.out && wasOut[i]) entering.push(i);
        else if (!s.out) staying.push(i);
      });
      const push = (a) => { this.flipAnims.push(a); return a; };
      const later = (fn, ms) => this.flipTimers.push(setTimeout(fn, ms));
      const sx = this.stage.getBoundingClientRect().left;
      const seen = (left) => { const x = left - sx + this.FW / 2; return x > -this.FW && x < this.stageW + this.FW; };

      // 1. lifted off the rail, into the dark
      leaving.forEach((i, k) => {
        const s = this.items[i];
        const dx = before[i] - after[i];
        s.el.classList.add('is-leaving');
        const a = push(s.el.animate([
          { translate: `${dx}px 0`, opacity: 1, filter: 'brightness(1) blur(0px)' },
          { translate: `${dx}px ${-lift * 0.42}px`, opacity: 0.55, filter: 'brightness(.45) blur(1px)', offset: 0.5 },
          { translate: `${dx}px ${-lift}px`, opacity: 0, filter: 'brightness(.1) blur(4px)' }
        ], { duration: 620, delay: Math.min(k * 22, 160), easing: 'cubic-bezier(.45,0,.55,1)', fill: 'forwards' }));
        this.kick(i, (k % 2 ? -1 : 1) * 10);
        a.onfinish = () => { s.el.classList.add('is-out'); s.el.classList.remove('is-leaving'); a.cancel(); };
        a.oncancel = () => s.el.classList.remove('is-leaving');
      });

      // 2. the rest slide along the rail to their new place (the rail bar follows)
      const moveDelay = leaving.length ? 260 : 0;
      const moveDur = 1150;
      const ease = 'cubic-bezier(.62,.02,.22,1)';
      staying.forEach((i) => {
        const s = this.items[i];
        const dx = before[i] - after[i];
        if (Math.abs(dx) < 0.5 || (!seen(before[i]) && !seen(after[i]))) return;
        push(s.el.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: moveDur, delay: moveDelay, easing: ease, fill: 'backwards' }));
        const dir = dx > 0 ? -1 : 1, amp = clamp(Math.abs(dx) / 30, 4, 20);
        later(() => this.kick(i, dir * amp), moveDelay);                          // the hem lags behind…
        later(() => this.kick(i, -dir * amp * 1.7), moveDelay + moveDur * 0.58);  // …and swings on as it brakes
      });
      // 3. pieces coming back are hung on the rail from above
      entering.forEach((i, k) => {
        const s = this.items[i];
        const a = push(s.el.animate([
          { translate: `0 ${-lift}px`, opacity: 0, filter: 'brightness(.12) blur(4px)' },
          { opacity: 1, filter: 'brightness(.75) blur(0px)', offset: 0.55 },
          { translate: '0 0', opacity: 1, filter: 'brightness(1) blur(0px)' }
        ], { duration: 820, delay: moveDelay + 420 + Math.min(k * 45, 360), easing: 'cubic-bezier(.22,1.18,.42,1)', fill: 'backwards' }));
        a.onfinish = () => this.kick(i, (k % 2 ? -1 : 1) * 16);
      });

      this.run();
      this.filterT = setTimeout(() => {
        this.filtering = false;
        this.root.classList.remove('is-filtering');
      }, moveDelay + Math.max(moveDur, entering.length ? 420 + 360 + 820 : 0) + 60);
    }

    get touch() { return touchMQ.matches; }

    setMode(mode, save) {
      const light = mode === 'light';
      this.root.classList.toggle('is-light', light);
      document.body.classList.toggle('rail-light', light);
      if (this.viewer && this.viewer.el) this.viewer.el.classList.toggle('is-light', light);
      (this.modeBtns || []).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.railMode === mode)));
      if (save) { try { localStorage.setItem('othman-rail-mode', mode); } catch (e) { /* ignore */ } }
      this.lastSpot = null;               // shadows differ between the two studios
      if (this.items) { this.bakeCasts(); this.run(); }
    }

    /* --- geometry --- */
    /* One screen, one shot: the studio fills the window. The heading hangs on the wall above the rail,
       the caption and the filters lie on the floor (the dock); the pieces get all the height in between.
       Very short windows: the pieces keep a minimum size and the dock goes below the fold.
       Very tall ones: the pieces stop growing and the spare height is shared above the rail and on the floor. */
    measure() {
      const touch = this.touch;
      const vh = window.innerHeight;
      this.stageW = this.stage.clientWidth;
      const tt0 = this.items.find((s) => s.tt)?.tt;
      this.aspect = tt0 ? tt0.aspect : 0.918;
      // the studio floor is level with the bottom of the frames (just under the longest hem)
      const ry0 = tt0 ? (tt0.railY || FRAME_RAIL) : FRAME_RAIL;
      const headBottom = this.head ? this.head.offsetTop + this.head.offsetHeight : 0;
      const dockH = this.dock ? this.dock.offsetHeight : 0;
      this.fitHead = this.head ? this.head.offsetHeight : 0; this.fitDock = dockH;
      const clear = touch ? 34 : 46;                     // room for the lamp between the heading and the rail
      const floorGap = touch ? 6 : 10;                   // a strip of bare floor between the hems and the dock
      const minFH = touch ? 300 : 340;
      const maxFH = touch ? Math.min(500, this.stageW * 1.2) : Math.min(700, Math.max(minFH, this.stageW * 0.62));
      let railTop = headBottom + clear;
      const fit = (vh - railTop - floorGap - dockH) / (1 - ry0);
      this.FH = Math.round(clamp(fit, minFH, maxFH));
      const spare = Math.max(0, vh - (railTop + this.FH * (1 - ry0) + floorGap + dockH));
      railTop += Math.round(spare * 0.45);
      this.FW = this.FH * this.aspect;
      this.railTop = Math.round(railTop);
      const floorY = Math.round(this.railTop + this.FH * (1 - ry0));
      const stageH = Math.max(vh, floorY + floorGap + dockH);
      this.root.style.setProperty('--fh', this.FH + 'px');
      this.root.style.setProperty('--fw', this.FW + 'px');
      this.root.style.setProperty('--rail-top', this.railTop + 'px');
      this.root.style.setProperty('--floor-y', floorY + 'px');
      this.root.style.setProperty('--floor-h', (stageH - floorY) + 'px');
      this.root.style.setProperty('--stage-h', Math.round(stageH) + 'px');
      this.root.style.setProperty('--stage-w', this.stageW + 'px');
      this.lastSpot = null;
      this.bakeCasts();
      this.layout();
      if (this.touch) this.onScroll();
    }

    /* wall shadows: blur (screen px) depends on the studio — soft in the dark, crisp under the light studio's key light */
    castBlur() { return this.root.classList.contains('is-light') ? 3 : (this.touch ? 6 : 11); }
    bakeKey(k) { bakeCast(k.cast, k.el, k.info, this.FW, this.FH, this.castBlur()); }
    bakeCasts() { if (this.FW) this.items.forEach((s) => s.keys.forEach((k) => this.bakeKey(k))); }

    /* visual half-width (px) of a piece at a given rail-sprite index */
    halfWidth(s, idx) {
      const t = smooth(clamp(idx / FRONT, 0, 1));
      if (!s.ph || !s.ph.front) return this.FW * (0.1 + 0.18 * t);
      const hf = halfOf(s.ph.front);
      const hs = s.ph.side ? halfOf(s.ph.side) : hf * 0.45;
      return (hs + (hf - hs) * t) * this.FW;
    }

    slotWidth(s, i) {
      if (this.touch) return Math.max(this.halfWidth(s, FRONT) * 2 * 0.72, 140);
      const gap = Math.max(14, this.FW * 0.03);
      if (i === this.active) return this.halfWidth(s, FRONT) * 2 + gap * 2.2;
      return this.halfWidth(s, REST) * 2 + gap;
    }

    layout() {
      const slots = this.items.map((s, i) => (s.out ? 0 : this.slotWidth(s, i)));
      const sum = slots.reduce((a, b) => a + b, 0);
      const vis = this.visibleIdx();
      const first = vis.length ? vis[0] : 0, last = vis.length ? vis[vis.length - 1] : 0;
      let pad;
      if (this.touch) {
        pad = Math.max(16, this.stageW / 2 - slots[first] / 2);
        const padR = Math.max(16, this.stageW / 2 - slots[last] / 2);
        this.innerW = pad + sum + padR;
      } else {
        const base = Math.max(64, this.stageW * 0.1);
        this.innerW = Math.max(this.stageW, sum + base * 2);
        pad = (this.innerW - sum) / 2;
      }
      this.inner.style.width = this.innerW + 'px';
      this.root.classList.toggle('can-drag', !this.touch && this.innerW > this.stageW + 2);
      let x = pad;
      this.slots = this.items.map((s, i) => {
        const start = x;
        x += slots[i];
        const center = start + slots[i] / 2;
        // a piece out of the filter keeps its place (it is lifted off from there) and takes no room
        if (!s.out) s.el.style.setProperty('--x', (center - this.FW / 2).toFixed(1) + 'px');
        return { start, end: x, center };
      });
      // touch: native scroll-snap points, one per piece (smooth with momentum, no JS fighting the finger)
      this.root.classList.toggle('is-touch', this.touch);
      $$('.rail__snap', this.inner).forEach((n) => n.remove());
      if (this.touch) {
        this.slots.forEach((sl, i) => {
          if (this.items[i].out) return;
          const m = document.createElement('i');
          m.className = 'rail__snap'; m.setAttribute('aria-hidden', 'true');
          m.style.left = sl.center.toFixed(1) + 'px';
          this.inner.appendChild(m);
        });
      }
      if (!this.touch) {
        this.items.forEach((s, i) => {
          s.target = i === this.active ? FRONT : REST;
          s.el.classList.toggle('is-active', i === this.active);
          s.el.classList.toggle('is-dim', this.active >= 0 && i !== this.active);
        });
        this.run();
      }
    }

    /* pose a piece: blend its real side and front photos (no CG frames) */
    render(s, force) {
      if (!s.keys.length) return;
      // idx 0 = side (resting), 18 = front; on touch, pieces right of centre only tilt
      const a = s.idx <= FRONT ? 270 + (s.idx / FRONT) * 90 : clamp((s.idx - FRONT) / FRONT * 90, 0, 28);
      const r = Math.round(a * 4) / 4;
      if (!force && r === s.shownA) return;
      s.shownA = r;
      applyPose(s.keys, r, 48, true);
    }

    setActive(i) {
      if (i === this.active) return;
      const prev = this.active;
      this.active = i;
      if (i >= 0) this.lastActive = i;
      this.updateCaption();
      if (this.touch) return;
      this.layout();
      if (i >= 0) {
        const dir = prev < 0 ? 1 : (i > prev ? 1 : -1);
        this.kick(i, 26 * dir);
        if (this.items[i - 1]) this.kick(i - 1, -10 * dir);
        if (this.items[i + 1]) this.kick(i + 1, 10 * dir);
      }
    }

    updateCaption() {
      if (!this.capName) return;
      const s = this.items[this.active];
      this.caption.classList.add('is-swapping');
      clearTimeout(this.capT);
      this.root.classList.toggle('has-pick', !!s);
      this.capT = setTimeout(() => {
        if (s) {
          const p = s.d;
          this.capName.textContent = p.title || '';
          const colours = (p.options || []).find((o) => isColourOpt(o.name));
          const parts = [p.demo ? S.comingSoon : (p.available === false ? S.soldOut : formatMoney(p.price))];
          if (colours && colours.values.length > 1) parts.push(String(S.colours || '').replace('[count]', colours.values.length));
          this.capMeta.textContent = parts.filter(Boolean).join('  ·  ');
          this.capBtn.hidden = false;
          this.capBtn.firstElementChild.textContent = p.demo ? S.viewDetails : S.chooseSize;
        } else {
          this.capName.innerHTML = this.idleHTML;
          this.capMeta.textContent = String(S.pieces || '').replace('[count]', this.visibleIdx().length);
          this.capBtn.hidden = true;
        }
        this.caption.classList.remove('is-swapping');
      }, 160);
    }

    /* desktop: the piece under the pointer (only in the band where the pieces hang) */
    pieceAt(clientX, clientY) {
      const r = this.stage.getBoundingClientRect();
      const y = clientY - r.top;
      return y > this.railTop - 30 && y < this.railTop + this.FH * 0.86 ? this.indexAt(clientX) : -1;
    }
    /* desktop: the pieces slid under a still pointer (wheel / trackpad): light the one under it now,
       or none, so the spotlight never follows a piece off screen */
    /* the piece to light for a pointer position. Under the pieces (the floor, on the way down to the caption's
       "choose your size" button) the chosen piece stays chosen, otherwise the button would vanish as you reach for it. */
    hoverAt(clientX, clientY) {
      const i = this.pieceAt(clientX, clientY);
      if (i >= 0 || this.active < 0) return i;
      const y = clientY - this.stage.getBoundingClientRect().top;
      return y >= this.railTop + this.FH * 0.86 ? this.active : -1;
    }
    reHover() {
      if (this.touch || this.filtering || (this.drag && this.drag.moved)) return;
      if (this.ptr) { this.setActive(this.hoverAt(this.ptr.x, this.ptr.y)); return; }
      const sl = this.slots[this.active];
      if (sl) { const x = sl.center - this.track.scrollLeft; if (x < 0 || x > this.stageW) this.setActive(-1); }
    }

    indexAt(clientX) {
      const r = this.inner.getBoundingClientRect();
      const x = clientX - r.left;
      return this.slots.findIndex((sl) => x >= sl.start && x < sl.end);
    }

    /* --- touch: the centred piece faces you --- */
    onScroll() {
      if (!this.touch) return;
      const center = this.track.scrollLeft + this.stageW / 2;
      let best = -1, bestD = Infinity;
      this.items.forEach((s, i) => {
        if (s.out) return;
        const sl = this.slots[i];
        const d = (sl.center - center) / (sl.end - sl.start);
        if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = i; }
        s.target = clamp(FRONT + d * 15, 0, 36);
        s.el.classList.toggle('is-dim', Math.abs(d) > 0.5);
      });
      const active = bestD < 0.5 ? best : -1;
      if (active !== this.active) {
        if (active >= 0 && this.active >= 0) this.kick(active, (active > this.active ? 1 : -1) * 8);
        this.active = active;
        if (active >= 0) this.lastActive = active;
        this.updateCaption();
      }
      this.items.forEach((s, i) => s.el.classList.toggle('is-active', i === this.active));
      this.run();
    }

    centerOn(i, smooth = true) {
      const sl = this.slots[i];
      if (!sl) return;
      this.track.scrollTo({ left: sl.center - this.stageW / 2, behavior: smooth && !reduceMotion.matches ? 'smooth' : 'auto' });
    }
    focusIndex(i) { if (this.touch) { this.centerOn(i, false); this.lastSL = this.track.scrollLeft; this.lastSV = 0; } }

    /* the pieces slide along a fixed rail: when they speed up or brake, each one swings
       (hook accelerates -> the hem lags behind; hook stops -> the hem swings on) */
    slidePhysics() {
      const now = performance.now(), sl = this.track.scrollLeft;
      if (this.lastSL != null) {
        const dt = Math.max(8, now - this.lastST);
        const v = clamp(-(sl - this.lastSL) / dt * 1000, -4000, 4000);   // screen speed of the pieces, px/s
        this.impulse(v - (this.lastSV || 0));
        this.lastSV = v;
      }
      this.lastSL = sl; this.lastST = now;
      clearTimeout(this.stillT);
      this.stillT = setTimeout(() => { this.impulse(0 - (this.lastSV || 0)); this.lastSV = 0; }, 90);
    }
    impulse(dv) {
      if (!dv || reduceMotion.matches) return;
      const W = this.stageW, sl = this.track.scrollLeft;
      this.items.forEach((s, i) => {
        if (s.out || s.dropping) return;
        const x = this.slots[i].center - sl;
        if (x < -this.FW || x > W + this.FW) return;
        s.vel = clamp(s.vel + dv * 0.011 * (s.d.long ? 0.8 : 1), -60, 60);
      });
      this.run();
    }
    glide(v) {   /* mouse drag released: the pieces keep sliding and slow down */
      cancelAnimationFrame(this.glideRaf);
      let last = performance.now();
      const step = (t) => {
        const dt = Math.min(40, t - last); last = t;
        this.track.scrollLeft -= v * dt;
        v *= Math.pow(0.935, dt / 16);
        if (Math.abs(v) > 0.03 && !this.drag) this.glideRaf = requestAnimationFrame(step);
      };
      this.glideRaf = requestAnimationFrame(step);
    }

    /* --- one loop: turning (sprite frames) + pendulum swing --- */
    kick(i, v) {
      const s = this.items[i];
      if (!s || reduceMotion.matches) return;
      s.vel = clamp(s.vel + v, -60, 60);
      this.run();
    }
    run() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
    tick(t) {
      const dt = Math.min(0.034, Math.max(0.001, (t - this.last) / 1000));
      this.last = t;
      let moving = false;
      for (const s of this.items) {
        // turning
        const diff = s.target - s.idx;
        if (Math.abs(diff) > 0.02) {
          s.idx += reduceMotion.matches ? diff : diff * Math.min(1, dt * (this.touch ? 14 : 7.5));
          moving = true;
        } else s.idx = s.target;
        this.render(s);
        // swing
        if (s.dropping) continue;
        const acc = -this.k * s.angle - this.c * s.vel;
        s.vel += acc * dt;
        s.angle = clamp(s.angle + s.vel * dt, -9, 9);
        if (Math.abs(s.angle) > 0.01 || Math.abs(s.vel) > 0.04) moving = true;
        else { s.angle = 0; s.vel = 0; }
        s.swing.style.transform = s.angle ? `rotate(${s.angle.toFixed(3)}deg)` : '';
      }
      // spotlight glides to the active piece; shadows fall away from it
      const scroll = this.track.scrollLeft;
      let spotT = this.active >= 0 && this.slots[this.active] ? this.slots[this.active].center - scroll : this.stageW / 2;
      if (this.spotHold != null) spotT = this.spotHold;
      spotT = clamp(spotT, 0, this.stageW);   // the light never leaves the stage (its layers must always cover the wall)
      if (this.spotX == null) this.spotX = spotT;
      const sd = spotT - this.spotX;
      if (Math.abs(sd) > 0.5) { this.spotX += sd * Math.min(1, dt * (this.spotSlow ? 1.5 : 4.5)); moving = true; } else this.spotX = spotT;
      // shadows follow the light and the pieces sliding past it (cheap: pre-blurred canvases, transform + opacity only)
      if (this.spotX !== this.lastSpot || scroll !== this.lastScroll) { this.lastSpot = this.spotX; this.lastScroll = scroll; this.placeSpot(scroll); }
      this.raf = moving ? requestAnimationFrame(this.tick) : 0;
    }

    /* the spotlight moved: slide its layers (transform only, no repaint) and re-cast the shadows,
       sharp and dark near the light, faint far from it, falling away from it */
    placeSpot(scroll) {
      const x = this.spotX;
      const t = `translate3d(${x.toFixed(1)}px,0,0)`, c = `translate3d(${(-x).toFixed(1)}px,0,0)`;
      for (const el of this.followers) el.style.transform = t;
      for (const el of this.counters) el.style.transform = c;
      const light = this.root.classList.contains('is-light');
      const k = light ? 0.42 : (this.touch ? 0.55 : 0.66);
      const ty = (this.FH * (light ? 0.05 : 0.035)).toFixed(1);
      this.items.forEach((s, i) => {
        if (!s.cast || s.out) return;
        const off = this.slots[i].center - scroll - x;
        let cx = clamp(18 + off * 0.09, -70, 90), sk = clamp(-4 - off / this.stageW * 22, -18, 12);
        if (light) { cx = cx * 1.6 + 20; sk *= 1.5; }
        const a = clamp(1.15 - Math.abs(off) / (this.FW * 1.1), 0.22, 1);
        const tr = `translate(${cx.toFixed(0)}px, ${ty}px) skewX(${sk.toFixed(1)}deg) scale(${light ? 1.04 : 1.03})`;
        if (tr !== s.castT) { s.castT = tr; s.cast.style.transform = tr; }
        const op = (a * k).toFixed(2);
        if (op !== s.castO) { s.castO = op; s.cast.style.opacity = op; }
      });
    }

    /* --- intro: the lights flicker on, then the pieces slide in along the rail from the right,
       braking one after the other; each one swings forward as it stops, then settles. --- */
    intro() {
      const start = () => {
        this.root.classList.add('is-lit');            // studio lights flicker on
        if (this.dust) this.dust.start();
        if (reduceMotion.matches || !this.root.animate) { this.root.classList.add('is-in'); this.run(); return; }
        const t0 = 420;
        const W = this.stageW, scroll = this.track.scrollLeft;
        // the spotlight waits on the right, then follows the pieces in
        this.spotHold = W * 0.86; this.spotX = W * 0.86; this.spotSlow = true;
        setTimeout(() => { this.spotHold = null; this.run(); }, t0 + 650);
        setTimeout(() => { this.spotSlow = false; }, t0 + 2800);
        const list = this.items.map((s, i) => ({ s, i, x: this.slots[i].center - scroll }))
          .filter((o) => !o.s.out && o.x < W + this.FW * 0.6 && o.x > -this.FW * 0.6);
        const step = Math.min(90, 1000 / Math.max(1, list.length));
        const blur = this.touch ? 1.5 : 3;
        list.forEach((o, k) => {
          const s = o.s;
          const from = Math.max(0, W - o.x) + this.FW * 0.55 + k * this.FW * 0.05;
          const dur = 1500 + Math.min(from, 2600) * 0.16;
          const opt = { duration: dur, delay: t0 + k * step, fill: 'both' };
          s.dropping = true;
          const slide = s.swing.animate([{ translate: `${from.toFixed(1)}px 0` }, { translate: '0 0' }], Object.assign({ easing: 'cubic-bezier(.13,.78,.22,1)' }, opt));
          // trailing at speed, swinging forward as it brakes, a little back, then handed to the physics
          const swing = s.swing.animate([
            { rotate: '-4deg', easing: 'ease-in-out' },
            { rotate: '5.5deg', offset: 0.46, easing: 'ease-in-out' },
            { rotate: '-1.6deg', offset: 0.8, easing: 'ease-in-out' },
            { rotate: '0.7deg' }
          ], opt);
          const fade = s.swing.animate([
            { opacity: 0, filter: `blur(${blur}px) brightness(.4)` },
            { opacity: 1, filter: 'blur(0px) brightness(1)' }
          ], Object.assign({}, opt, { duration: dur * 0.5, easing: 'ease-out' }));
          slide.onfinish = () => {
            s.angle = 0.7; s.vel = 0; s.dropping = false;
            s.swing.style.transform = 'rotate(0.7deg)';
            slide.cancel(); swing.cancel(); fade.cancel();
            this.run();
          };
        });
        setTimeout(() => this.root.classList.add('is-in'), t0);
        this.run();
      };
      if (!('IntersectionObserver' in window)) return start();
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
      }, { threshold: 0.25 });
      io.observe(this.stage);
    }

    /* open a piece in the viewer from outside the rail (link, cart), with a variant preselected */
    openPiece(i, variantId) {
      const s = this.items[i];
      if (!s) return;
      if (s.out) {
        if (this.col && !this.colOk(s, this.col)) {
          const key = s.d.cols && s.d.cols.length ? s.d.cols[0] : 'all';
          const c = this.cols.find((x) => x.key === key);
          this.col = key;
          this.cols.forEach((x) => x.btn.setAttribute('aria-pressed', String(x.key === this.col)));
          if (c && this.titleEl && c.heading) this.swapTitle(c.heading);
        }
        this.resetFilters();
      }
      if (this.touch) this.centerOn(i, false);
      this.viewer.open(i, s.el);
      if (variantId) this.viewer.selectVariant(variantId);
    }
    deepLink() {
      const q = new URLSearchParams(location.search);
      const piece = q.get('piece');
      if (!piece) return;
      const variant = q.get('variant');
      const hit = findPiece(piece, variant);
      q.delete('piece'); q.delete('variant');
      const qs = q.toString();
      try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) { /* ignore */ }
      if (!hit || hit.rail !== this) return;
      this.root.scrollIntoView({ block: 'start' });
      // let the pieces arrive on the rail first, then open the chosen one
      setTimeout(() => this.openPiece(hit.i, variant), reduceMotion.matches ? 0 : 1400);
    }

    setTaken(i) { this.items.forEach((s, j) => { s.el.style.opacity = j === i ? '0' : ''; }); }

    open(i) {
      const s = this.items[i];
      if (!s || !this.viewer.el) return;
      this.viewer.open(i, s.el);
    }

    /* --- events --- */
    bind() {
      let lastPX = null, lastPT = 0;
      this.stage.addEventListener('pointermove', (e) => {
        if (this.touch || e.pointerType === 'touch' || this.filtering || (this.drag && this.drag.moved)) return;
        this.ptr = { x: e.clientX, y: e.clientY };
        const i = this.hoverAt(e.clientX, e.clientY);
        this.setActive(i);
        const inBand = this.pieceAt(e.clientX, e.clientY) >= 0;
        const now = e.timeStamp;
        if (lastPX != null && inBand && i >= 0) {
          const v = (e.clientX - lastPX) / Math.max(8, now - lastPT);
          if (Math.abs(v) > 0.8) this.kick(i, clamp(v * 6, -14, 14));
        }
        lastPX = e.clientX; lastPT = now;
      });
      // leaving the stage for the caption / filters on the floor keeps the chosen piece (its button is there);
      // leaving the studio altogether puts the light out
      const inDock = (el) => !!(el && this.dock && this.dock.contains(el));
      this.stage.addEventListener('pointerleave', (e) => {
        this.ptr = null; lastPX = null;
        if (!this.touch && !inDock(e.relatedTarget)) this.setActive(-1);
      });
      if (this.dock) this.dock.addEventListener('pointerleave', (e) => {
        if (this.touch || e.pointerType === 'touch') return;
        if (!(e.relatedTarget && this.stage.contains(e.relatedTarget))) this.setActive(-1);
      });

      // desktop: grab the pieces and slide them along the rail (with momentum)
      this.stage.addEventListener('pointerdown', (e) => {
        if (this.touch || e.pointerType !== 'mouse' || e.button !== 0 || !this.root.classList.contains('can-drag')) return;
        cancelAnimationFrame(this.glideRaf);
        this.drag = { x: e.clientX, s: this.track.scrollLeft, id: e.pointerId, moved: false, lx: e.clientX, lt: e.timeStamp, v: 0 };
      });
      this.stage.addEventListener('pointermove', (e) => {
        const d = this.drag;
        if (!d || e.pointerId !== d.id) return;
        const dx = e.clientX - d.x;
        if (!d.moved && Math.abs(dx) > 6) {
          d.moved = true;
          try { this.stage.setPointerCapture(d.id); } catch (err) { /* ignore */ }
          this.root.classList.add('is-dragging');
          this.setActive(-1);
        }
        if (!d.moved) return;
        this.track.scrollLeft = d.s - dx;
        const dt = Math.max(1, e.timeStamp - d.lt);
        d.v = d.v * 0.6 + ((e.clientX - d.lx) / dt) * 0.4;
        d.lx = e.clientX; d.lt = e.timeStamp;
      });
      const endDrag = (e) => {
        const d = this.drag;
        if (!d || (e.pointerId != null && e.pointerId !== d.id)) return;
        this.drag = null;
        if (!d.moved) return;
        this.root.classList.remove('is-dragging');
        this.suppressClick = true;
        setTimeout(() => { this.suppressClick = false; }, 50);
        if (e.timeStamp - d.lt < 80 && Math.abs(d.v) > 0.05) this.glide(d.v);
      };
      this.stage.addEventListener('pointerup', endDrag);
      this.stage.addEventListener('pointercancel', endDrag);
      this.stage.addEventListener('lostpointercapture', endDrag);

      this.stage.addEventListener('click', (e) => {
        if (this.suppressClick) { e.preventDefault(); this.suppressClick = false; return; }
        if (e.target.closest('[data-garment]') && e.detail === 0) return;
        const i = this.indexAt(e.clientX);
        if (this.touch) {
          if (i < 0) return;
          e.preventDefault();
          if (i === this.active) this.open(i); else this.centerOn(i);
        } else if (this.active >= 0 && this.pieceAt(e.clientX, e.clientY) === this.active) {
          e.preventDefault();
          this.open(this.active);
        }
      });
      if (this.capBtn) this.capBtn.addEventListener('click', () => this.open(this.active >= 0 ? this.active : this.lastActive));

      this.items.forEach((s, i) => {
        s.el.addEventListener('click', (e) => { e.preventDefault(); if (e.detail === 0) this.open(i); });
        s.el.addEventListener('focus', () => { if (this.touch) this.centerOn(i); else this.setActive(i); });
      });

      this.track.addEventListener('touchstart', () => { this.touching = true; }, { passive: true });
      const release = () => { this.touching = false; this.onScroll(); };
      this.track.addEventListener('touchend', release, { passive: true });
      this.track.addEventListener('touchcancel', release, { passive: true });
      let sRaf = 0;
      this.track.addEventListener('scroll', () => {
        if (sRaf) return;
        sRaf = requestAnimationFrame(() => { sRaf = 0; this.slidePhysics(); this.onScroll(); this.reHover(); this.run(); });
      }, { passive: true });

      let rT = 0, lastW = window.innerWidth;
      window.addEventListener('resize', () => {
        clearTimeout(rT);
        rT = setTimeout(() => {
          if (this.touch && window.innerWidth === lastW && this.FH) return; // ignore mobile URL-bar jitter
          lastW = window.innerWidth;
          this.measure();
          this.moveInk(true);
        }, 120);
      });
      touchMQ.addEventListener?.('change', () => { this.active = -1; this.measure(); });
    }
  }

  /* ================================================================ PRODUCT PAGE */
  function initProductPage(root) {
    const p = readJSON($('[data-product-json]', root));
    if (!p) return;
    const wrap = $('[data-viewer-turn]', root);
    const manifest = readJSON($('[data-turntables]', root)) || {};
    if (wrap) {
      const tt = turntableFor(manifest, p);
      const turn = new Turntable(wrap);
      turn.load(tt, 0);
    }
    const front = $('.viewer__still--front', root);
    bindProductForm($('[data-pinfo]', root), p, {
      onVariant: (v) => {
        if (v && v.image && front && front.tagName === 'IMG') { front.removeAttribute('srcset'); front.src = v.image; }
        if (v && history.replaceState) {
          const url = new URL(location.href);
          url.searchParams.set('variant', v.id);
          history.replaceState(null, '', url);
        }
      }
    });
  }

  /* ================================================================ HEADER / MENU / REVEAL */
  function initHeader() {
    const header = $('[data-header]');
    if (!header) return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      header.classList.toggle('is-scrolled', y > 40);
      header.classList.toggle('is-hidden', y > 320 && y > lastY + 4 && !document.body.classList.contains('is-locked'));
      if (y < lastY - 4) header.classList.remove('is-hidden');
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const toggle = $('[data-menu-toggle]');
    const menu = $('[data-menu]');
    if (!toggle || !menu) return;
    const set = (open) => {
      toggle.setAttribute('aria-expanded', open);
      menu.hidden = !open;
      if (open) lock(); else unlock();
    };
    toggle.addEventListener('click', () => set(menu.hidden));
    menu.addEventListener('click', (e) => { if (e.target.closest('[data-menu-link]')) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { set(false); toggle.focus(); } });
  }

  function initReveal() {
    const els = $$('[data-reveal]');
    if (!els.length) return;
    if (!('IntersectionObserver' in window) || reduceMotion.matches) { els.forEach((e) => e.classList.add('is-visible')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('is-visible'); io.unobserve(en.target); } });
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
    els.forEach((e) => io.observe(e));
  }

  /* ================================================================ BOOT */
  function boot() {
    Cart.init();
    initHeader();
    initReveal();
    $$('[data-rail]').forEach((r) => new Rail(r));
    $$('[data-product-page]').forEach(initProductPage);
    const q = new URLSearchParams(location.search);
    if (q.get('cart') === 'open') {
      q.delete('cart');
      const qs = q.toString();
      try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) { /* ignore */ }
      setTimeout(() => Cart.open(), 300);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  document.addEventListener('shopify:section:load', (e) => {
    $$('[data-rail]', e.target).forEach((r) => new Rail(r));
    initReveal();
  });
})();
