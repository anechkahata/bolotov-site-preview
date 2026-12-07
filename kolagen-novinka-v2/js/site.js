/* ═══════════════════════════════════════════════════════════════════════════
   site.js — shared by every page of the landing
   0. ad attribution      1. appear animations   2. cookie consent   3. the burger menu
   4. product + quantity + total   5. delivery country → market   6. analytics
   Loaded with `defer`, so it runs after the markup is parsed.
   ═══════════════════════════════════════════════════════════════════════════ */

/* ─── 0. Ad attribution — the campaign labels reach the order ──────────────
   The ad's `utm_*` must reach the amoCRM deal whether or not the visitor
   pressed «accept all» (site-build/RULES.md item 7, owner 2026-11-28 «на всех
   сайтах так сделать»), and nothing may go into the browser's storage before
   consent.

   - Every page reads the labels of its OWN address into memory.
   - With consent («accept all», `cookieConsent` = `all`) the visit is kept in
     sessionStorage `kolagenAttribution` (utm_*, gclid, fbclid, the entry
     referrer) until the tab closes and goes with the order — as before.
   - Without consent nothing is stored. The order form sends the utm_* of its
     own page's address, and a same-site link the visitor follows (say to the
     terms and back to the landing) gets ONLY the utm_* appended, so they are
     still in the address of the page the order is sent from. gclid, fbclid
     and the referrer are never handed on and go with an order only with
     consent.
   Withdrawing consent («necessary only» from «Nastavení cookies») drops the
   stored copy. js/order.js reads the result through window.kolAttribution().
   Same mechanism as the CZ/SK shop (shops/czsk/shared/cart.js, cbCarry). */
(function () {
  try {
    // No `yclid` / `utm_referrer` since 2026-11-16: nothing reads them (GDPR minimisation).
    var KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'];
    var TAGS = KEYS.filter(function (k) { return k.indexOf('utm_') === 0; });
    var SS = 'kolagenAttribution';
    var consented = function () {
      try { return localStorage.getItem('cookieConsent') === 'all'; } catch (e) { return false; }
    };

    var mem = {};                                      // this page's own address — memory only
    var q = new URLSearchParams(window.location.search);
    KEYS.forEach(function (k) { var v = q.get(k); if (v) mem[k] = v.slice(0, 255); });
    // The referrer is only meaningful for the entry pageview, and only when it is not us.
    if (document.referrer && document.referrer.indexOf(window.location.host) === -1) {
      mem.referrer = document.referrer.slice(0, 255);
    }

    /* With consent: what this tab kept, with fresh labels from this address on top (as before 2026-11-28 —
       a later ad click in the same tab wins), the entry referrer kept from the first page. */
    var merged = function () {
      var s = {};
      try { s = JSON.parse(sessionStorage.getItem(SS) || '{}') || {}; } catch (e) { s = {}; }
      var fresh = false;
      KEYS.forEach(function (k) { if (mem[k] && s[k] !== mem[k]) { s[k] = mem[k]; fresh = true; } });
      if (!s.referrer && mem.referrer) { s.referrer = mem.referrer; fresh = true; }
      if (fresh) { try { sessionStorage.setItem(SS, JSON.stringify(s)); } catch (e) { /* private mode */ } }
      return s;
    };
    if (consented()) merged();
    document.addEventListener('kol:consent', function () {
      if (consented()) merged();
      else { try { sessionStorage.removeItem(SS); } catch (e) {} }
    });

    window.kolAttribution = function () {
      if (consented()) return merged();
      var out = {};
      TAGS.forEach(function (k) { if (mem[k]) out[k] = mem[k]; });
      return out;
    };

    /* Without consent: hand the utm_* on in a same-site link (never another host, never a link that already
       carries utm_*). Used for the clicks below; window.kolCarry(url) is there for a script navigation too. */
    window.kolCarry = function (url) {
      try {
        if (consented()) return url;
        var have = TAGS.filter(function (k) { return mem[k]; });
        if (!have.length) return url;
        var u = new URL(url, window.location.href);
        if (u.host !== window.location.host || !/^https?:$/.test(u.protocol)) return url;
        var any = false;
        u.searchParams.forEach(function (_v, k) { if (k.indexOf('utm_') === 0) any = true; });
        if (any) return url;
        have.forEach(function (k) { u.searchParams.set(k, mem[k]); });
        return u.href;
      } catch (e) { return url; }
    };
    var decorate = function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('download')) return;
      var h = a.getAttribute('href') || '';
      if (!h || h.charAt(0) === '#' || /^(mailto|tel|sms|javascript|whatsapp):/i.test(h)) return;
      var to = window.kolCarry(a.href);
      if (to !== a.href) a.href = to;
    };
    document.addEventListener('click', decorate, true);      // capture: before the page's own handlers
    document.addEventListener('auxclick', decorate, true);   // middle click → new tab
  } catch (e) { /* never break the page over attribution */ }
})();
if (!window.kolCarry) window.kolCarry = function (url) { return url; };

/* ─── 1. Appear animations ──────────────────────────────────────────────────
   The original (Tilda) reveals a subset of the Zero-block elements when they
   scroll into view. Which element gets which style, with what delay and
   distance, is transcribed in style.css → «Appear animations»; markup carries
   only the `anim` classes. Here we do the one thing CSS cannot: notice that an
   element has come into view.

   Anything that would leave content invisible falls back to "just show it".
   Reduced motion reveals everything at once, and the CSS that hides an element
   in the first place is scoped to `.js` — a class a one-liner in the page head
   adds — so a visitor with scripts blocked never sees a hidden element at all. */
(function () {
  var pending = Array.prototype.slice.call(document.querySelectorAll('.anim'));
  if (!pending.length) return;

  var showAll = function () {
    pending.forEach(function (el) { el.classList.add('is-in'); });
    pending = [];
  };

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { showAll(); return; }

  /* A plain scroll sweep rather than an IntersectionObserver, and deliberately
     without requestAnimationFrame: both of those only run while the page is
     actually being painted, which makes "did it reveal?" impossible to assert
     in a headless check. This runs straight off the scroll event instead.
     The browser fires scroll at most once per frame, each element leaves the
     list the moment it is revealed, and the listeners detach when the list is
     empty — so the whole thing costs a handful of rect reads and then nothing. */
  function sweep() {
    var h = window.innerHeight || document.documentElement.clientHeight;
    for (var i = pending.length - 1; i >= 0; i--) {
      var r = pending[i].getBoundingClientRect();
      /* reveal a little before the element is fully in — the original starts
         its animation as the block comes up, not when it is centred */
      if (r.top < h * 0.9 && r.bottom > 0) {
        pending[i].classList.add('is-in');
        pending.splice(i, 1);
      }
    }
    if (!pending.length) {
      window.removeEventListener('scroll', sweep);
      window.removeEventListener('resize', sweep);
      window.removeEventListener('load', sweep);
    }
  }

  window.addEventListener('scroll', sweep, { passive: true });
  window.addEventListener('resize', sweep);
  window.addEventListener('load', sweep);   // late images can shift the page
  sweep();                                  // whatever is already on screen
})();

/* ─── 2. Cookie consent ─────────────────────────────────────────────────────
   Same shape as the izzhoga landing (landings/CLAUDE.md → Analytics): the page
   head defaults every consent signal to `denied` (Consent Mode v2), this bar
   is the only thing that grants them, and the choice is remembered in
   localStorage under `cookieConsent`.

   This is the switch the GTM container reads: every tag that needs consent is
   gated on it, and nothing marketing-related loads until «accept all» is
   pressed. Section 4 below only writes to the dataLayer, which needs no
   consent of its own — a push stores nothing on the visitor's device. */
function acceptCookies(all) {
  try { localStorage.setItem('cookieConsent', all ? 'all' : 'necessary'); } catch (e) {}
  /* section 0 keeps the ad labels in sessionStorage from now on, or drops them on «necessary only» */
  try { document.dispatchEvent(new Event('kol:consent')); } catch (e) {}

  var bar = document.getElementById('cookieBar');
  if (bar) bar.hidden = true;

  window.dataLayer = window.dataLayer || [];
  if (all) {
    if (typeof gtag === 'function') gtag('consent', 'update', {
      ad_storage: 'granted', ad_user_data: 'granted',
      ad_personalization: 'granted', analytics_storage: 'granted'
    });
    window.dataLayer.push({ event: 'cookie_consent_granted' });
  } else {
    /* «Necessary only» chosen again from «Nastavení cookies» withdraws a consent given earlier on this page
       (2026-11-16, websites#29); for a first-time choice the state is already «denied» and this changes nothing. */
    if (typeof gtag === 'function') gtag('consent', 'update', {
      ad_storage: 'denied', ad_user_data: 'denied',
      ad_personalization: 'denied', analytics_storage: 'denied'
    });
    window.dataLayer.push({ event: 'cookie_consent_denied' });
  }
}

(function () {
  var choice = null;
  try { choice = localStorage.getItem('cookieConsent'); } catch (e) {}
  var bar = document.getElementById('cookieBar');
  if (!bar) return;
  /* the bar is `hidden` in the markup so it never flashes before we know the
     stored choice; show it only when nothing has been chosen yet */
  if (!choice) bar.hidden = false;

  /* Phones (owner 2026-11-19, «первый экран куки везде сделать меньше»): one short line instead of four, the same
     privacy link the page's own sentence carries. The long sentence stays in the markup for wider screens. */
  var SHORT = {
    cs: 'Cookies pro analytiku a reklamu jen se souhlasem. ',
    sk: 'Cookies na analytiku a reklamu len so súhlasom. ',
    pl: 'Cookies do analityki i reklamy tylko za zgodą. '
  };
  var MORE = { cs: 'Více', sk: 'Viac', pl: 'Więcej' };
  var lang = (document.documentElement.lang || '').slice(0, 2);
  var txt = bar.querySelector('.ckbar__text'), link = txt && txt.querySelector('a');
  if (txt && link && SHORT[lang] && window.matchMedia && window.matchMedia('(max-width: 700px)').matches) {
    var a = document.createElement('a'); a.href = link.getAttribute('href'); a.textContent = MORE[lang];
    txt.textContent = SHORT[lang]; txt.appendChild(a);
  }

  bar.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-cookie]');
    if (btn) acceptCookies(btn.dataset.cookie === 'all');
  });

  /* «Nastavení cookies» / «Nastavenia cookies» / «Ustawienia cookies» in the footer (2026-11-16, websites#29, as on the
     shops): opens the same bar again, whatever was chosen before. */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.cookie-settings');
    if (!a) return;
    e.preventDefault();
    bar.hidden = false;
    var first = bar.querySelector('[data-cookie]');
    if (first) { try { first.focus({ preventScroll: true }); } catch (er) {} }
  });
})();

/* ─── 3. The burger menu ────────────────────────────────────────────────────
   Below 960 px the header collapses to a single button. Until 2026-08-16 that button was
   drawn and nothing listened to it: the nav and the CZ ⇄ SK switch were `display: none` at
   that width, so a phone had no navigation and no route to the other market's page. The ads
   run on mobile, so this was most of the audience.

   The panel itself is CSS (`style.css` → «The burger's dropdown»); all this does is toggle the
   class and keep `aria-expanded` honest. Tapping a link closes the menu, because every link in
   it is an in-page anchor — leaving the panel open would cover the section just jumped to. */
(function () {
  var hdr    = document.querySelector('.hdr');
  var burger = hdr && hdr.querySelector('.hdr__burger');
  var menu   = hdr && hdr.querySelector('.hdr__menu');
  if (!hdr || !burger || !menu) return;

  function setOpen(open) {
    hdr.classList.toggle('is-open', open);
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  burger.addEventListener('click', function () {
    setOpen(!hdr.classList.contains('is-open'));
  });

  /* An anchor closes it; the language links navigate away, so they close it either way. */
  menu.addEventListener('click', function (e) {
    if (e.target.closest('a')) setOpen(false);
  });

  /* A tap anywhere else closes it — the panel is small and floats over the hero, so leaving it
     open after the visitor's attention has moved on is just an obstacle. */
  document.addEventListener('click', function (e) {
    if (!hdr.classList.contains('is-open')) return;
    if (e.target.closest('.hdr__menu') || e.target.closest('.hdr__burger')) return;
    setOpen(false);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setOpen(false);
  });
})();

/* ─── 4. Quantity stepper + the running total ───────────────────────────────
   Both are page behaviour rather than sending, so they live here and not in
   js/order.js — which means they work on the Polish page too, where the form is
   deliberately not wired to any backend yet.

   The prices come from data attributes on the form (`data-unit`, `data-delivery`,
   `data-cod`, `data-cur`), never from parsing the visible copy. Those attributes
   are the same numbers `backend/tools/verify-catalog.php` asserts against
   `knowledge-base/finance/catalog.json` and against the prices printed on the
   page, so what the buyer adds up here is what the server charges. A market with
   no `data-cod` (Poland) simply never shows a surcharge.

   Delivery has two shapes, mirroring Catalog::deliveryFee() on the server:
     · flat — `data-delivery` on the form; every carrier costs the same (CZ, SK);
     · per carrier — `data-delivery` on each carrier radio, which wins over the
       form's value, plus an optional `data-free-from` on the form that drops the
       fee to zero once the GOODS reach the threshold (PL: GLS 21 / PPL 31, free
       from 500 zł). `data-free-label` is the word shown instead of «0 zł».
   The cash-on-delivery surcharge is added after all of that, because free
   shipping is not free cash handling — the same order as on the server.

   Display only: the server re-prices every order from the canon regardless.

   ── The product (since 2026-10-13) ──
   The buyer picks ONE product per order: Kolagen by Bolotov or Marine Collagen Shots. The choice
   is the checked `input[name="sku"]` anywhere on the page (the picker sits in its own block above
   the form) — the same rule js/order.js posts — and no picker means Kolagen by Bolotov. The unit
   price then comes from PRICES below, per SKU and market; `data-unit` on the form stays Kolagen's
   price and is the fallback. Elements carrying `data-sku` are shown only where that SKU has a
   price in the current market, and a choice the market does not sell falls back to Kolagen — so
   the CZ ⇄ SK switch can never leave the buyer on a product that country does not get. The markup
   contract for the picker: backend/README.md → «The product picker».

   ⚠️ PRICES is a copy of the canon (`price_regular` per market), and
   `backend/tools/verify-catalog.php` asserts every number against
   knowledge-base/finance/catalog.json. It lists a product BEFORE it launches — whether the server
   will SELL it is the canon's call (active + DS code), and verify-catalog fails a page that offers
   a SKU the backend would refuse. */
(function () {
  var form = document.querySelector('.ord__form');
  if (!form) return;

  var qty = form.querySelector('.ord__num');
  var out = form.querySelector('.ord__total-v');
  if (!qty || !out || !(parseFloat(form.dataset.unit) > 0)) return;

  var DEFAULT_SKU = 'KOL/7/13';
  var PRICES = {
    'KOL/7/13':   { CZ: 1450, SK: 59, PL: 279 },
    'SC/SHOT/20': { CZ: 1450, SK: 59, PL: 279 }
  };

  function market() { return (form.dataset.market || '').toUpperCase(); }

  function sellable(sku) {
    var row = PRICES[sku];
    return !!(row && row[market()] > 0);
  }

  /* Same rule as js/order.js → chosenSku(): a checked radio anywhere, else a non-radio field in the
     form, else the default. */
  function sku() {
    var picked = document.querySelector('input[name="sku"]:checked');
    var own = form.querySelector('input[name="sku"]:not([type="radio"])');
    var v = String((picked ? picked.value : (own ? own.value : '')) || '').trim();
    return v || DEFAULT_SKU;
  }

  /* Show only what this market sells, and never leave a hidden product chosen. */
  function syncPicker() {
    document.querySelectorAll('[data-sku]').forEach(function (el) {
      el.hidden = !sellable(el.getAttribute('data-sku'));
    });
    var picked = document.querySelector('input[name="sku"]:checked');
    if (picked && !sellable(picked.value)) {
      picked.checked = false;
      var fallback = document.querySelector('input[name="sku"][value="' + DEFAULT_SKU + '"]');
      if (fallback) fallback.checked = true;
    }
  }

  /* ⚠️ Read on every render, never captured once: the delivery-country switch (section 5)
     rewrites these attributes in place when the buyer picks the other market, and a captured
     value would leave the total showing the country they did NOT choose. */
  function unit() {
    /* A page that carries the generated @catalog block (the 2026-11 draft, backend/tools/gen-page-prices.php)
       prices from it, the 3+ ladder included — the same price the server charges (Catalog::unitPrice). */
    var k = { 'KOL/7/13': 'kol', 'SC/SHOT/20': 's20' }[sku()];
    if (window.KP && window.kpUnit && k && window.KP.p[k]) return window.kpUnit(k, count());
    var row = PRICES[sku()];
    var p = row ? row[market()] : NaN;
    return p > 0 ? p : (parseFloat(form.dataset.unit) || 0);
  }
  function delivery() { return parseFloat(form.dataset.delivery) || 0; }
  function codFee()   { return parseFloat(form.dataset.cod) || 0; }
  function cur()      { return form.dataset.cur || ''; }

  var codRadio  = form.querySelector('input[name="pay"][value="cod"]');
  var freeFrom  = parseFloat(form.dataset.freeFrom);
  var freeLabel = form.dataset.freeLabel || '';
  var shipOut   = form.querySelector('.ord__ship-v');

  var MAX = parseInt(qty.getAttribute('max'), 10) || 20;
  var MIN = parseInt(qty.getAttribute('min'), 10) || 1;

  /* «1 549 Kč» — a non-breaking thin space for thousands, the symbol after the
     number, decimals only when the amount actually has them — and then BOTH of them:
     a price reads «65,30 €», never «65,3 €». Every fee on this page is currently a whole
     unit, so nothing exercises it; it is here so the next fractional one prints like money. */
  function money(v) {
    var s = (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '');
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return parts.join(',') + ' ' + cur();
  }

  function count() {
    var n = parseInt(qty.value, 10);
    if (!(n >= MIN)) n = MIN;
    return Math.min(MAX, n);
  }

  /* What the buyer pays to ship: the chosen carrier's own rate when the page gives one,
     the form's flat rate otherwise, and nothing once the goods reach the free threshold. */
  function shipping(goods) {
    if (freeFrom > 0 && goods >= freeFrom) return 0;
    var picked = form.querySelector('input[name="carrier"]:checked');
    var per    = picked ? parseFloat(picked.getAttribute('data-delivery')) : NaN;
    return isNaN(per) ? delivery() : per;
  }

  function total() {
    var isCod = !!(codRadio && codRadio.checked);
    var goods = unit() * count();
    return goods + shipping(goods) + (isCod ? codFee() : 0);
  }

  function render() {
    out.textContent = money(total());
    /* Only pages that give the delivery figure its own span have a line to keep in step;
       on a flat market the printed price never changes, so there is nothing to rewrite. */
    if (shipOut) {
      var fee = shipping(unit() * count());
      shipOut.textContent = (fee === 0 && freeLabel) ? freeLabel : money(fee);
    }
  }

  /* Read by js/order.js for the `begin_checkout` value, so the number the analytics event
     reports is literally the number the buyer was looking at when they pressed the button —
     not a second implementation of the same sum that could drift from this one. */
  window.cbOrderState = function () { return { value: total(), qty: count(), sku: sku(), unit: unit() }; };

  form.querySelectorAll('.ord__step').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var step = Number(btn.getAttribute('data-step') || 1);
      qty.value = String(Math.min(MAX, Math.max(MIN, count() + step)));
      render();
    });
  });
  /* While typing, only the total follows — rewriting the field mid-keystroke would fight the
     buyer. On commit (blur / Enter / the native spinner) the value is pulled back into range, so
     the field can never show a quantity the server would reject. */
  qty.addEventListener('input', render);
  qty.addEventListener('change', function () {
    qty.value = String(count());
    render();
  });
  form.querySelectorAll('input[name="pay"], input[name="carrier"]').forEach(function (r) {
    r.addEventListener('change', render);
  });
  /* The product picker is outside the form, so its change is caught on the document. A choice the
     market does not sell (only reachable by script — its card is hidden) is put back first. */
  document.addEventListener('change', function (e) {
    if (e.target && e.target.name === 'sku') {
      syncPicker();
      render();
    }
  });
  /* Section 5 fires this after it has rewritten the form's price attributes. An event rather
     than a shared function keeps the two sections independent: a page without a country switch
     simply never fires it. The other market may not sell the chosen product — re-check first. */
  form.addEventListener('cb:market', function () {
    syncPicker();
    render();
  });

  syncPicker();
  render();
})();

/* ─── 5. Delivery country → market ──────────────────────────────────────────
   The order form's country field is a <select> on the Czech and Slovak pages, and choosing the
   other country re-prices the whole page — the offer block and the form alike — from that
   market's own numbers, then posts `market=SK`/`CZ` so the server charges that market's VAT,
   files the deal in its funnel and writes to the buyer in its language.

   Why it exists (owner, 2026-08-16): 12 of 13 Slovak orders arrive through the Czech page, and
   until now they read korunas. The old rule — «a Slovak ordering on /cz pays the Czech price in
   CZK» (backend/README.md, 2026-08-07) — existed only because the page had no way to say
   otherwise; an explicit choice replaces it.

   ⚠️ The page's LANGUAGE does not change. That is the same call the CZ/SK shop made
   (shops/czsk/docs/OPEN-QUESTIONS.md §12): a Slovak on the Czech page gets Slovak prices,
   carriers and VAT, and the copy stays as written. The header switch is what changes language.

   ⚠️ These numbers are a second copy of the canon, exactly like the CURRENCY map in section 6,
   and `backend/tools/verify-catalog.php` asserts every one of them against
   knowledge-base/finance/catalog.json — so they cannot quietly drift from what the server
   charges. The anchor is the one exception: it is a marketing figure the canon does not carry
   (see verify-catalog.php, note on `offer__old`). */
(function () {
  var MARKETS = {
    CZ: { unit: 1450, delivery: 99, cod: 39,  cur: 'Kč', cc: '+420', anchor: 2670, gift: 599 },
    SK: { unit: 59,   delivery: 5,  cod: 2,   cur: '€',  cc: '+421', anchor: 106,  gift: 24 }
  };

  var form   = document.querySelector('.ord__form');
  var select = form && form.querySelector('select[name="country"]');
  if (!form || !select) return;

  function text(selector, value) {
    var el = document.querySelector(selector);
    if (el) el.textContent = String(value);
  }

  /* Prints a fee like money: comma, and both decimals if it has any. Every fee is a whole unit
     today — the Slovak surcharge was 1,30 € until 2026-09-12 and is a whole 2 € since, because
     amoCRM's deal budget is an integer — so this only matters if a fractional one comes back. */
  function fee(v) {
    return (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '').replace('.', ',');
  }

  function apply(iso) {
    var m = MARKETS[iso];
    if (!m) return;

    /* The form's data-* attributes ARE the contract: section 4 paints the total from them and
       js/order.js posts `data-market` and dials `data-cc`. Nothing else has to be told. */
    form.dataset.unit     = String(m.unit);
    form.dataset.delivery = String(m.delivery);
    form.dataset.cod      = String(m.cod);
    form.dataset.cur      = m.cur;
    form.dataset.market   = iso;
    form.dataset.cc       = m.cc;

    text('.ord__cc', m.cc);
    text('.ord__ship-p', m.delivery);
    text('.ord__ship-c', m.cur);
    text('.ord__cod-p', fee(m.cod));
    text('.ord__cod-c', m.cur);

    /* The offer block above the form prints the same prices; leaving it alone would show the
       buyer korunas in one section and euros in another. */
    text('.offer__old', m.anchor);
    text('.offer__new', m.unit);
    text('.offer__cur', m.cur);
    text('.offer__giftnum', m.gift);
    text('.offer__giftcur', m.cur);

    form.dispatchEvent(new CustomEvent('cb:market', { detail: { market: iso } }));
  }

  function chosen() {
    var opt = select.options[select.selectedIndex];
    return opt ? (opt.getAttribute('data-market') || '').toUpperCase() : '';
  }

  /* The postcode picks the country when the buyer forgot to (owner, 2026-10-25). The select
     defaults to the page's own country, and Slovaks on the Czech page leave it there: the order
     then reads korunas, routes to «Чехия 1», and their phone is dialled behind «+420» —
     KOL-261024-E593A (Bratislava, +420 902…) got no WhatsApp at all, and 3 of 39 Czech-funnel
     landing orders since 2026-08-15 were Slovak addresses. A Czech PSČ starts 1–7, a Slovak one
     0, 8 or 9, so five digits are enough to tell. A line under the select says what changed,
     because the prices change with it. The buyer's own choice wins: once they pick a country
     for this postcode by hand, it is not switched again. The server checks the same thing
     (backend order.php → cb_country_doubts) for an order that arrives mismatched anyway. */
  var zip = form.querySelector('[name="zipcode"]');
  var lang = (document.documentElement.lang || '').slice(0, 2) === 'sk' ? 'sk' : 'cs';
  var SWITCHED = {
    cs: { SK: 'PSČ je slovenské — přepnuli jsme doručení na Slovensko (ceny v €).',
          CZ: 'PSČ je české — přepnuli jsme doručení do Česka (ceny v Kč).' },
    sk: { SK: 'PSČ je slovenské — prepli sme doručenie na Slovensko (ceny v €).',
          CZ: 'PSČ je české — prepli sme doručenie do Česka (ceny v Kč).' }
  };
  var note = document.createElement('p');
  note.className = 'form__hint form__hint--country';
  note.hidden = true;
  note.setAttribute('aria-live', 'polite');
  select.insertAdjacentElement('afterend', note);
  var manualFor = null;   // the postcode the buyer last chose a country for by hand

  function zipDigits() {
    return zip ? String(zip.value || '').replace(/\D/g, '') : '';
  }

  function zipCountry(digits) {
    if (digits.length !== 5) return '';
    return '089'.indexOf(digits.charAt(0)) !== -1 ? 'SK' : 'CZ';
  }

  function followZip() {
    var digits = zipDigits();
    var iso = zipCountry(digits);
    if (!iso || iso === chosen() || digits === manualFor) return;
    var opt = select.querySelector('option[data-market="' + iso + '"]');
    if (!opt) return;
    select.value = opt.value;
    apply(iso);
    note.textContent = SWITCHED[lang][iso];
    note.hidden = false;
  }

  if (zip) {
    zip.addEventListener('input', function () { note.hidden = true; followZip(); });
    zip.addEventListener('change', followZip);
  }

  select.addEventListener('change', function () {
    manualFor = zipDigits();
    note.hidden = true;
    apply(chosen());
  });

  /* Browsers restore a <select> on reload and on back-navigation, but not the attributes we
     wrote — so re-apply whatever the control is actually showing. Without this a reload can
     leave «Slovensko» selected above a page still priced in korunas. */
  if (chosen() && chosen() !== (form.dataset.market || '').toUpperCase()) apply(chosen());
})();

/* ─── 6. Analytics events ───────────────────────────────────────────────────
   Everything here only pushes to the dataLayer; no GA4 or pixel code is on the
   page, exactly as on izzhoga (landings/CLAUDE.md → Analytics). The GTM
   container decides what listens, so the owner can change tools without a
   redeploy of the site.

   The event set is the canon's: `view_item` · `begin_checkout` (in order.js,
   which is where the submit lives) · `purchase` · `whatsapp_click` ·
   `cta_click`. Consent is not checked here — Consent Mode gates the TAGS, and
   a dataLayer push writes no cookie by itself.

   ⚠️ `purchase` must carry the order number as its `transaction_id`: the
   webhook sends a server-side CAPI Purchase with `event_id` = the same order
   number, and Meta only dedupes the browser event against it when the two ids
   match. Change one, change both. */
(function () {
  /* SKUs and currency codes come from knowledge-base/finance/catalog.json (CZ CZK · SK EUR ·
     PL PLN) and are duplicated here because the thank-you page has no form to read them off. They
     label events only — every price, sum and composition is decided by the server.
     `backend/tools/verify-catalog.php` asserts the SKUs and currencies against the canon, and
     `verify-ga4.php` asserts ITEMS equals the server's (src/Ga4Mp.php ITEMS), so the browser and
     the server-side purchase name a sale the same way. `item_id` is the SKU; the first entry is
     the default — every event before 2026-10-13, and any URL or page without a `sku`. */
  var ITEMS = {
    'KOL/7/13':   'Collagen by Bolotov',
    'SC/SHOT/20': 'Marine Collagen Shots'
  };
  var DEFAULT_SKU = 'KOL/7/13';
  var CURRENCY  = { CZ: 'CZK', SK: 'EUR', PL: 'PLN' };

  /* One GA4 item for a SKU; blank or unknown → the default product (a label never refuses). */
  function item(sku, extra) {
    var id = ITEMS[sku] ? sku : DEFAULT_SKU;
    var it = { item_id: id, item_name: ITEMS[id] };
    for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { it[k] = extra[k]; } }
    return it;
  }

  function push(obj) {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(obj);
  }

  /* GA4 reads `ecommerce` from the dataLayer and merges pushes, so a stale object from a
     previous event would leak into the next one. Clearing it first is Google's own remedy. */
  function pushEcommerce(name, extra, ecommerce) {
    push({ ecommerce: null });
    var e = { event: name, ecommerce: ecommerce };
    for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { e[k] = extra[k]; } }
    push(e);
  }

  /* ⚠️ Resolved on every event, not once at load. The order form's `data-market` is authoritative
     wherever there is a form, because section 5 rewrites it when the buyer picks the other
     delivery country — a value captured at load would report a Czech `begin_checkout` in CZK for
     an order the server is about to charge in EUR. The path is the fallback, and the only source
     that works on the thank-you and legal pages, which carry no form (`cz/` → `/cz`). */
  var form = document.querySelector('.ord__form');
  var fromPath = (window.location.pathname.split('/')[1] || '').toUpperCase();

  function market() {
    var m = form ? (form.dataset.market || '').toUpperCase() : '';
    if (CURRENCY[m]) return m;
    return CURRENCY[fromPath] ? fromPath : m;
  }

  /* 6a. view_item — the landing pages only; a visitor who lands here has seen the offer. The
     product is whatever the page has chosen at load (Kolagen by Bolotov unless a picker says
     otherwise), priced by section 4. */
  if (form) {
    var st   = typeof window.cbOrderState === 'function' ? window.cbOrderState() : null;
    var unit = st ? st.unit : (parseFloat(form.dataset.unit) || 0);
    pushEcommerce('view_item', { market: market() }, {
      currency: CURRENCY[market()] || '',
      value: unit,
      items: [item(st ? st.sku : DEFAULT_SKU, { price: unit, quantity: 1 })]
    });
  }

  /* 6b. begin_checkout — fired by js/order.js when the order form is submitted, because that is
     where the submit handler lives. It stays defined here so that the SKU, the currency map and
     the `ecommerce` shape have exactly one home. The amount comes from cbOrderState(), i.e. from
     the very code that paints the total the buyer is looking at. */
  window.cbBeginCheckout = function (paymode) {
    var state = typeof window.cbOrderState === 'function' ? window.cbOrderState() : null;
    pushEcommerce('begin_checkout', { market: market(), payment_type: paymode || '' }, {
      currency: CURRENCY[market()] || '',
      value: state ? state.value : 0,
      items: [item(state ? state.sku : DEFAULT_SKU, { quantity: state ? state.qty : 1 })]
    });
  };

  /* 6c-0. The «already counted» flags below (`cbPurchase:<order>`) are kept 30 days, then dropped on any page view
     (GDPR retention, 2026-11-16). The value is the time it was set (ms); a flag from before that (value '1') is
     stamped now and so goes 30 days later. A reload of a thank-you page more than 30 days old could book its sale
     again — accepted, it does not happen in practice. */
  try {
    var PURCHASE_KEEP = 30 * 864e5, nowMs = Date.now(), ls = window.localStorage, drop = [];
    for (var li = 0; li < ls.length; li++) {
      var lk = ls.key(li);
      if (!lk || lk.indexOf('cbPurchase:') !== 0) { continue; }
      var at = parseInt(ls.getItem(lk), 10);
      if (!(at > 1e12)) { ls.setItem(lk, String(nowMs)); } else if (nowMs - at > PURCHASE_KEEP) { drop.push(lk); }
    }
    drop.forEach(function (k) { ls.removeItem(k); });
  } catch (e) { /* storage blocked */ }

  /* 6c. purchase — the thank-you page, reached two ways: Stripe's success_url after a card
     payment, or the direct redirect after a cash-on-delivery order. Both carry the same query
     (order.php → cb_thanks_url and Stripe.php → success_url), so this reads one shape.

     Cash on delivery counts as a purchase (owner, 2026-08-07): it is the bulk of the orders and
     what Meta has to learn on. The consequence to remember when reading a report: an unredeemed
     parcel still shows up here as revenue. */
  if (document.body.classList.contains('thanks')) {
    var q = new URLSearchParams(window.location.search);
    var orderNo = (q.get('order') || '').trim();
    var seen = 'cbPurchase:' + orderNo;
    var already = false;
    /* A reload of the thank-you page — or a buyer returning to it from history — must not book a
       second sale. localStorage rather than sessionStorage so it survives a closed tab; this is
       a functional flag, which Consent Mode grants by default. */
    try { already = window.localStorage.getItem(seen) !== null; } catch (e) {}
    /* The order is done: forget what the cart drawer kept of the form (`kolCartForm`) and the unpaid card order the
       order form remembered (`cb_pending_order_v1`, js/order.js) — site-build/CHECKOUT-MOBILE.md rule 91, 2026-11-12. */
    if (orderNo) {
      try { window.localStorage.removeItem('kolCartForm'); window.localStorage.removeItem('cb_pending_order_v1'); } catch (e) {}
    }

    if (orderNo && !already) {
      try { window.localStorage.setItem(seen, String(Date.now())); } catch (e) {}
      var value = parseFloat(q.get('value'));
      var qty   = parseInt(q.get('qty'), 10);
      pushEcommerce('purchase', { order_no: orderNo }, {
        transaction_id: orderNo,               // = the CAPI event_id — see the warning above
        value: isFinite(value) ? value : 0,
        currency: (q.get('currency') || '').toUpperCase(),
        // `sku` since 2026-10-13; a URL without one (an older order, a bookmark) is Kolagen.
        items: [item((q.get('sku') || '').trim(), { quantity: qty > 0 ? qty : 1 })]
      });
    }
  }

  /* 6d. Engagement — the two CTAs that jump to the order card, and every WhatsApp link.
     Delegated from the document, so markup added later is covered without touching this. */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) { return; }
    var href = a.getAttribute('href') || '';
    if (href.indexOf('wa.me') !== -1) {
      push({ event: 'whatsapp_click', market: market(), link_text: (a.textContent || '').trim() });
    } else if (href === '#objednavka' || href === '#formularz') {
      push({ event: 'cta_click', market: market(), link_text: (a.textContent || '').trim() });
    }
  });
})();
