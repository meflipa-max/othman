/* OTHMAN — "Foto appendino": prepares the hanger photos for the rail, in the browser.
 * Same rules as pipeline/rail_photos.py: transparent 900 x 980 frame = 1.22 m, hook tip centred at 4.5 % from the top,
 * garment drawn at its real length (hook -> hem). Files are named <handle>[--<colour>]_rail-<view>_wNNN-NNN.png
 * so the theme recognises them. Nothing is uploaded: the files are downloaded, then added to the product
 * ("Foto appendino") in the Shopify admin.
 */
(() => {
  'use strict';
  const root = document.querySelector('[data-hanger-studio]');
  if (!root) return;

  const FRAME_W = 900, FRAME_H = 980, FRAME_M = 1.22;
  const TOP_F = 0.06 / FRAME_M - 0.004;
  const MAX_SIDE = 1800;                        // working resolution
  const VIEWS = [
    { key: 'front', label: 'Fronte', need: true, hint: 'Capo appeso visto davanti, gruccia e gancio interi.' },
    { key: 'side', label: 'Profilo', need: true, hint: 'Di lato, rivolto verso SINISTRA (se è girato a destra usa “Specchia”).' },
    { key: 'back', label: 'Retro', need: false, hint: 'Facoltativa: si vede nella scheda del capo.' }
  ];
  const LENGTHS = [            // hook tip -> hem, cm (editable)
    [/pant|jean|cargo|trouser|jogger/, 113], [/short|bermuda/, 62], [/gonn|skirt/, 75],
    [/cappott|coat|trench|parka/, 105], [/giacc|jacket|giubb|bomber|vest|gilet/, 83],
    [/camic/, 82], [/felp|hood|sweat/, 76], [/maglion|knit|cardigan|pullover/, 74],
    [/polo/, 74], [/t-?shirt|tee|canott|tank|long ?sleeve/, 74]
  ];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const handleize = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const pad3 = (n) => String(Math.max(0, Math.min(999, Math.round(n)))).padStart(3, '0');
  const isColour = (name) => /colou?r|colore|farbe|couleur/i.test(name || '');

  const state = { products: [], product: null, handle: '', colour: '', length: 0, photos: {}, results: {} };
  const adminBase = root.dataset.admin || '/admin';

  /* ---------------------------------------------------------------- UI */
  root.innerHTML = `
    <div class="hs">
      <header class="hs__head">
        <p class="label">Strumento interno</p>
        <h1 class="hs__title">Foto appendino</h1>
        <p class="hs__lead">Trascina le foto del capo sulla gruccia: lo strumento toglie lo sfondo, mette il gancio sul binario, porta il capo alla sua lunghezza vera e ti dà i file pronti da aggiungere al prodotto in Shopify.</p>
      </header>

      <section class="hs__step">
        <h2 class="hs__h"><span>1</span> Prodotto</h2>
        <div class="hs__grid">
          <label class="hs__field"><span>Scegli il prodotto</span>
            <select data-product><option value="">Caricamento…</option></select>
          </label>
          <label class="hs__field"><span>…oppure scrivi l'handle <small>(prodotto non ancora pubblicato)</small></span>
            <input type="text" data-handle placeholder="es. circle-hoodie" autocomplete="off" spellcheck="false">
          </label>
          <label class="hs__field" data-colour-wrap hidden><span>Colore di queste foto</span>
            <select data-colour></select>
          </label>
          <label class="hs__field"><span>Lunghezza appeso, dalla punta del gancio all'orlo (cm)</span>
            <input type="number" data-length min="30" max="200" step="1" value="74">
          </label>
        </div>
        <p class="hs__note" data-product-note></p>
      </section>

      <section class="hs__step">
        <h2 class="hs__h"><span>2</span> Foto</h2>
        <p class="hs__note">Meglio: sfondo bianco o chiaro uniforme, capo intero con gancio visibile, niente davanti. Se lo sfondo è complicato, togli prima lo sfondo (remove.bg, Photoshop, Canva…) e trascina qui il PNG trasparente.</p>
        <div class="hs__drops">${VIEWS.map((v) => `
          <div class="hs__drop" data-view="${v.key}">
            <div class="hs__drop-head"><b>${v.label}</b>${v.need ? '' : ' <small>facoltativa</small>'}</div>
            <label class="hs__zone" data-zone>
              <input type="file" accept="image/*" data-file hidden>
              <span class="hs__zone-empty">Trascina qui la foto<br><small>o clicca per sceglierla</small></span>
              <canvas class="hs__cut" data-cut hidden></canvas>
            </label>
            <p class="hs__hint">${v.hint}</p>
            <div class="hs__tools" data-tools hidden>
              <label class="hs__range"><span>Sfondo da togliere</span><input type="range" min="4" max="70" value="26" data-tol></label>
              <label class="hs__check"><input type="checkbox" data-holes> togli anche i buchi interni (tra gruccia e capo)</label>
              <button type="button" class="hs__mini" data-flip>Specchia</button>
              <button type="button" class="hs__mini" data-clear>Togli foto</button>
            </div>
          </div>`).join('')}
        </div>
      </section>

      <section class="hs__step">
        <h2 class="hs__h"><span>3</span> Controlla e scarica</h2>
        <div class="hs__stage" data-stage><i class="hs__bar"></i><div class="hs__frames" data-frames></div><p class="hs__stage-empty">Qui vedrai il capo appeso come sull'appendino.</p></div>
        <div class="hs__files" data-files></div>
        <button type="button" class="hs__go" data-download disabled>Scarica i file</button>
      </section>

      <section class="hs__step">
        <h2 class="hs__h"><span>4</span> Aggiungi al prodotto in Shopify</h2>
        <ol class="hs__list">
          <li><a data-admin-link href="${esc(adminBase)}/products" target="_blank" rel="noopener">Apri il prodotto nell'admin</a> (si apre in una nuova scheda).</li>
          <li>Scorri fino a <b>Metafield → Foto appendino</b>, clicca il campo, poi <b>Carica</b> e scegli i file appena scaricati. Non rinominarli.</li>
          <li>Per un prodotto con più colori: ripeti dal punto 1 per ogni colore e aggiungi tutte le foto allo stesso campo.</li>
          <li><b>Salva</b> il prodotto. Controlla che sia <b>Attivo</b> e che sia nella collezione dell'appendino.</li>
          <li>Per decidere dove appare: Prodotti → Collezioni → la collezione dell'appendino → trascina il prodotto nella posizione voluta.</li>
        </ol>
      </section>
    </div>`;

  const $ = (s, r = root) => r.querySelector(s);
  const $$ = (s, r = root) => Array.from(r.querySelectorAll(s));
  const selProduct = $('[data-product]'), inHandle = $('[data-handle]'), selColour = $('[data-colour]'), inLength = $('[data-length]');

  /* ---------------------------------------------------------------- products (public storefront data, same site) */
  async function loadProducts() {
    const urls = [root.dataset.collectionUrl, (root.dataset.root || '/') + 'products.json?limit=250'].filter(Boolean);
    const seen = new Map();
    for (const u of urls) {
      try {
        const d = await (await fetch(u, { headers: { Accept: 'application/json' } })).json();
        (d.products || []).forEach((p) => { if (!seen.has(p.handle)) seen.set(p.handle, p); });
      } catch (e) { /* ignore */ }
    }
    state.products = [...seen.values()].sort((a, b) => a.title.localeCompare(b.title));
    selProduct.innerHTML = '<option value="">— scegli —</option>' + state.products.map((p) => `<option value="${esc(p.handle)}">${esc(p.title)}${p.product_type ? ' · ' + esc(p.product_type) : ''}</option>`).join('');
  }
  function pickProduct(handle) {
    const p = state.products.find((x) => x.handle === handle) || null;
    state.product = p;
    state.handle = p ? p.handle : handleize(inHandle.value);
    const colourOpt = p && (p.options || []).find((o) => isColour(o.name));
    const colours = colourOpt ? colourOpt.values : [];
    $('[data-colour-wrap]').hidden = colours.length < 2;
    selColour.innerHTML = colours.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    state.colour = colours.length > 1 ? colours[0] : '';
    if (p) {
      // the product type decides first (a "Circle Vest" filed under T-shirt is a T-shirt), then the name
      const hit = LENGTHS.find(([re]) => re.test(String(p.product_type).toLowerCase())) || LENGTHS.find(([re]) => re.test(`${p.title} ${p.handle}`.toLowerCase()));
      if (hit) inLength.value = hit[1];
      $('[data-admin-link]').href = `${adminBase}/products/${p.id}`;
      $('[data-product-note]').textContent = `Tipologia: ${p.product_type || '—'} · ${colours.length > 1 ? colours.length + ' colori: prepara le foto un colore alla volta.' : 'un solo colore.'} Lunghezza suggerita in base alla tipologia: controllala sul capo vero.`;
    } else {
      $('[data-admin-link]').href = `${adminBase}/products`;
      $('[data-product-note]').textContent = state.handle ? `Handle: ${state.handle}` : '';
    }
    state.length = +inLength.value;
    renderAll();
  }
  selProduct.addEventListener('change', () => { inHandle.value = ''; pickProduct(selProduct.value); });
  inHandle.addEventListener('input', () => { selProduct.value = ''; pickProduct(''); });
  selColour.addEventListener('change', () => { state.colour = selColour.value; renderAll(); });
  inLength.addEventListener('input', () => { state.length = +inLength.value; renderAll(); });

  /* ---------------------------------------------------------------- photos: load, remove background */
  $$('[data-view]').forEach((box) => {
    const view = box.dataset.view;
    const zone = $('[data-zone]', box), file = $('[data-file]', box);
    const load = (f) => {
      if (!f || !f.type.startsWith('image/')) return;
      const url = URL.createObjectURL(f);
      const im = new Image();
      im.onload = () => {
        state.photos[view] = { img: im, flip: false, tol: +$('[data-tol]', box).value, holes: $('[data-holes]', box).checked, name: f.name };
        $('[data-tools]', box).hidden = false;
        process(view);
      };
      im.src = url;
    };
    file.addEventListener('change', () => load(file.files[0]));
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('is-over'); load(e.dataTransfer.files[0]); });
    let t = 0;
    $('[data-tol]', box).addEventListener('input', (e) => { const ph = state.photos[view]; if (!ph) return; ph.tol = +e.target.value; clearTimeout(t); t = setTimeout(() => process(view), 120); });
    $('[data-holes]', box).addEventListener('change', (e) => { const ph = state.photos[view]; if (!ph) return; ph.holes = e.target.checked; process(view); });
    $('[data-flip]', box).addEventListener('click', () => { const ph = state.photos[view]; if (!ph) return; ph.flip = !ph.flip; process(view); });
    $('[data-clear]', box).addEventListener('click', () => {
      delete state.photos[view]; delete state.results[view];
      file.value = ''; $('[data-tools]', box).hidden = true;
      $('[data-cut]', box).hidden = true; zone.classList.remove('has-photo');
      renderAll();
    });
  });

  /* background removal: the backdrop is what touches the border and looks like the border colour.
     A photo that already has transparency keeps its own cut-out. */
  function cutout(ph) {
    const im = ph.img;
    const k = Math.min(1, MAX_SIDE / Math.max(im.naturalWidth, im.naturalHeight));
    const W = Math.round(im.naturalWidth * k), H = Math.round(im.naturalHeight * k);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (ph.flip) { g.translate(W, 0); g.scale(-1, 1); }
    g.drawImage(im, 0, 0, W, H);
    const id = g.getImageData(0, 0, W, H), d = id.data, N = W * H;

    let transparent = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] < 10) transparent++;
    if (transparent / (N / 4) > 0.05) return trim(c, g, id);      // already cut out

    // backdrop colour: median of the border
    const bord = [];
    for (let x = 0; x < W; x += 2) { bord.push(x * 4, ((H - 1) * W + x) * 4); }
    for (let y = 0; y < H; y += 2) { bord.push(y * W * 4, (y * W + W - 1) * 4); }
    const med = [0, 1, 2].map((ch) => { const v = bord.map((o) => d[o + ch]).sort((a, b) => a - b); return v[v.length >> 1]; });
    const dist = new Float32Array(N);
    for (let i = 0, o = 0; i < N; i++, o += 4) dist[i] = Math.max(Math.abs(d[o] - med[0]), Math.abs(d[o + 1] - med[1]), Math.abs(d[o + 2] - med[2]));
    const tol = ph.tol;
    // flood from the border through pixels close to the backdrop
    const bg = new Uint8Array(N), q = new Int32Array(N);
    let qh = 0, qt = 0;
    const seed = (i) => { if (!bg[i] && dist[i] < tol) { bg[i] = 1; q[qt++] = i; } };
    for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
    while (qh < qt) {
      const i = q[qh++], x = i % W;
      if (x > 0) seed(i - 1); if (x < W - 1) seed(i + 1);
      if (i >= W) seed(i - W); if (i < N - W) seed(i + W);
    }
    if (ph.holes) {
      // enclosed backdrop-coloured regions (inside the hanger, between arms) larger than a speck
      const seen = new Uint8Array(N);
      for (let s = 0; s < N; s++) {
        if (bg[s] || seen[s] || dist[s] >= tol * 0.8) continue;
        let h = 0, t2 = 0; q[t2++] = s; seen[s] = 1; const comp = [];
        while (h < t2) {
          const i = q[h++]; comp.push(i); const x = i % W;
          const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1];
          for (const j of nb) if (j >= 0 && !seen[j] && !bg[j] && dist[j] < tol * 0.8) { seen[j] = 1; q[t2++] = j; }
        }
        if (comp.length > N * 0.0015) comp.forEach((i) => { bg[i] = 1; });
      }
    }
    // keep the garment (largest piece) and anything sizeable; drop specks
    const lab = new Int32Array(N); let nl = 0; const sizes = [0];
    for (let s = 0; s < N; s++) {
      if (bg[s] || lab[s]) continue;
      nl++; let h = 0, t2 = 0; q[t2++] = s; lab[s] = nl; let n = 0;
      while (h < t2) {
        const i = q[h++]; n++; const x = i % W;
        if (x > 0 && !bg[i - 1] && !lab[i - 1]) { lab[i - 1] = nl; q[t2++] = i - 1; }
        if (x < W - 1 && !bg[i + 1] && !lab[i + 1]) { lab[i + 1] = nl; q[t2++] = i + 1; }
        if (i >= W && !bg[i - W] && !lab[i - W]) { lab[i - W] = nl; q[t2++] = i - W; }
        if (i < N - W && !bg[i + W] && !lab[i + W]) { lab[i + W] = nl; q[t2++] = i + W; }
      }
      sizes.push(n);
    }
    const big = Math.max(...sizes);
    // soft edge: pixels next to the backdrop get partial alpha by how far they are from the backdrop colour
    for (let i = 0, o = 0; i < N; i++, o += 4) {
      if (bg[i] || sizes[lab[i]] < big * 0.01) { d[o + 3] = 0; continue; }
      const x = i % W;
      const edge = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (i >= W && bg[i - W]) || (i < N - W && bg[i + W]);
      if (!edge) continue;
      // edge pixel = garment mixed with backdrop: estimate how much garment it holds, give it that alpha and
      // take the backdrop colour out of it (otherwise a light halo shows on the dark rail)
      const al = Math.min(1, Math.max(0, (dist[i] - tol * 0.6) / (tol * 2.2)));
      if (al < 0.12) { d[o + 3] = 0; continue; }
      for (let ch = 0; ch < 3; ch++) d[o + ch] = Math.max(0, Math.min(255, Math.round((d[o + ch] - (1 - al) * med[ch]) / al)));
      d[o + 3] = Math.round(255 * al);
    }
    return trim(c, g, id);
  }
  function trim(c, g, id) {
    const { width: W, height: H, data: d } = id;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    // the "garment" reaches 3 or more edges of the photo: the backdrop was not removed
    const m = 3;
    const sides = (x0 <= m) + (y0 <= m) + (x1 >= W - 1 - m) + (y1 >= H - 1 - m);
    g.putImageData(id, 0, 0);
    const out = document.createElement('canvas'); out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    out.badBackdrop = sides >= 3;
    return out;
  }
  /* hook = the topmost opaque pixels; garment width measured below the hanger (like rail_photos.py) */
  function measure(cv) {
    const W = cv.width, H = cv.height;
    const a = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const topRows = Math.max(4, Math.round(H * 0.02));
    let sx = 0, n = 0, c0 = W, c1 = -1;
    for (let y = 0; y < topRows; y++) for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 60) { sx += x; n++; }
    for (let y = Math.round(H * 0.08); y < H; y++) for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 40) { if (x < c0) c0 = x; if (x > c1) c1 = x; }
    return { hx: n ? sx / n / W : 0.5, b0: c1 >= 0 ? c0 / W : 0.2, b1: c1 >= 0 ? (c1 + 1) / W : 0.8 };
  }
  function frame(cut, lengthCm) {
    const m = measure(cut);
    const hF = (lengthCm / 100) / FRAME_M;
    const wF = hF * (cut.width / cut.height) * (FRAME_H / FRAME_W);
    const left = 0.5 - m.hx * wF;
    const out = document.createElement('canvas'); out.width = FRAME_W; out.height = FRAME_H;
    const g = out.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(cut, Math.round(left * FRAME_W), Math.round(TOP_F * FRAME_H), Math.round(wF * FRAME_W), Math.round(hF * FRAME_H));
    const w0 = left + m.b0 * wF, w1 = left + m.b1 * wF;
    const off = w0 < -0.01 || w1 > 1.01;
    return { canvas: out, w0, w1, off };
  }
  function process(view) {
    const ph = state.photos[view];
    const box = $(`[data-view="${view}"]`);
    if (!ph) return;
    box.classList.add('is-busy');
    setTimeout(() => {            // let the UI paint first
      const cut = cutout(ph);
      box.classList.remove('is-busy');
      const show = $('[data-cut]', box);
      if (!cut) { show.hidden = true; delete state.results[view]; renderAll(); return; }
      ph.cut = cut;
      let warn = $('[data-warn]', box);
      if (!warn) { warn = document.createElement('p'); warn.className = 'hs__warn'; warn.setAttribute('data-warn', ''); $('[data-zone]', box).after(warn); }
      warn.textContent = cut.badBackdrop ? 'Lo sfondo non si stacca bene dal capo (sfondo non uniforme o capo che tocca i bordi). Prova ad alzare “Sfondo da togliere”, oppure togli lo sfondo con remove.bg / Photoshop e trascina qui il PNG trasparente.' : '';
      warn.hidden = !cut.badBackdrop;
      show.width = cut.width; show.height = cut.height;
      show.getContext('2d').drawImage(cut, 0, 0);
      show.hidden = false; $('[data-zone]', box).classList.add('has-photo');
      renderAll();
    }, 30);
  }

  /* ---------------------------------------------------------------- results */
  function fileName(view, r) {
    const tag = state.colour ? '--' + handleize(state.colour) : '';
    return `${state.handle || 'prodotto'}${tag}_rail-${view}_w${pad3(r.w0 * 1000)}-${pad3(r.w1 * 1000)}.png`;
  }
  function renderAll() {
    const frames = $('[data-frames]'), files = $('[data-files]');
    frames.innerHTML = ''; files.innerHTML = '';
    state.results = {};
    const len = +inLength.value || 74;
    VIEWS.forEach((v) => {
      const ph = state.photos[v.key];
      if (!ph || !ph.cut) return;
      const r = frame(ph.cut, len);
      r.name = fileName(v.key, r);
      state.results[v.key] = r;
      const fig = document.createElement('figure');
      fig.className = 'hs__frame';
      r.canvas.className = 'hs__frame-img';
      fig.appendChild(r.canvas);
      fig.insertAdjacentHTML('beforeend', `<figcaption>${v.label}</figcaption>`);
      frames.appendChild(fig);
      files.insertAdjacentHTML('beforeend', `<p class="hs__file${r.off ? ' is-warn' : ''}"><code>${esc(r.name)}</code>${r.off ? ' — il capo esce dal riquadro: controlla la lunghezza o il gancio' : ''}</p>`);
    });
    $('[data-stage]').classList.toggle('has-frames', !!frames.children.length);
    const ready = state.handle && state.results.front && state.results.side;
    const btn = $('[data-download]');
    btn.disabled = !ready;
    btn.textContent = !state.handle ? 'Scegli prima il prodotto' : (!state.results.front || !state.results.side ? 'Servono almeno Fronte e Profilo' : `Scarica ${Object.keys(state.results).length} file`);
  }
  $('[data-download]').addEventListener('click', async () => {
    for (const v of Object.keys(state.results)) {
      const r = state.results[v];
      const blob = await new Promise((res) => r.canvas.toBlob(res, 'image/png'));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = r.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      await new Promise((res) => setTimeout(res, 350));      // browsers block bursts of downloads
    }
  });

  loadProducts().then(() => {
    const q = new URLSearchParams(location.search).get('prodotto');
    if (q) { selProduct.value = q; pickProduct(q); }
  });
})();
