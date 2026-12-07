/**
 * Order form + the two popup forms → our own backend.
 *
 * Shared by every market's page; the market is read from `data-market` on the form, so this file
 * never hardcodes a country. Prices are NOT computed here — the server re-prices every order from
 * the canon, and this script only shows what came back.
 *
 * What it wires:
 *   - the quantity stepper (the ± buttons the markup draws);
 *   - ad attribution: what goes with the order comes from js/site.js → window.kolAttribution(), read
 *     at submit (the consent may change in between): with «accept all» the visit's utm_* / click ids /
 *     referrer kept in sessionStorage; without consent nothing is stored and only the utm_* of this
 *     page's own address go (site.js hands them on in same-site links) — since 2026-11-28;
 *   - submit: lock the button, show progress, POST JSON, then redirect to Stripe (card) or to the
 *     thank-you page (cash on delivery). The product is posted as `sku` (one per order, since
 *     2026-10-13) — see chosenSku();
 *   - the popups: the same POST to /inquiry, then a thank-you line inside the dialog;
 *   - the contact fields: the phone is composed into one international number (trunk zero after
 *     +420/+421 dropped), and a likely typo in the e-mail domain gets a one-tap «did you mean»
 *     hint under the field (since 2026-10-05). The hint itself never blocks; the SERVER does refuse
 *     an address no letter can reach (no mail on the domain, or a squatted typo — since 2026-11-10,
 *     site-build/email-check), and that refusal is shown under the field with the server's fix.
 *
 * Back from the payment page (owner 2026-11-12, site-build/CHECKOUT-MOBILE.md rule 91): a card order is remembered
 * in this browser until it is paid (localStorage `cb_pending_order_v1`: number + the server's `pay_key`, the proof of
 * ownership — backend/src/PendingOrder.php). Back on the page — Stripe's cancel URL or any later visit — the server is
 * asked, and while the order still waits for money one box offers «pay on delivery» for THE SAME order and «pay by card
 * again» on that order's own page. Pressing the order button again with an unchanged order does the same; a changed
 * order is sent with `replaces_order`, and the server closes the old unpaid deal. Never a second deal for one order.
 * (What the buyer typed is kept by the cart drawer itself — `kolCartForm`, in the page; the thank-you page clears it.)
 *
 * Double-submit protection, all three layers (landings/CLAUDE.md, learned live 2026-07-03 when one
 * order produced three deals): the button is disabled and relabelled instantly, a re-entry guard
 * ignores repeat clicks, and a stable `idempotency_key` per form fill lets the server replay the
 * first response instead of creating a second order. The button is released on error or timeout —
 * a failure must never lock the buyer out; a success navigates away instead.
 */
(function () {
  'use strict';

  var API = '/backend/public/api/';
  var TIMEOUT_MS = 20000;

  // The only copy this file owns: progress and error states. Everything the buyer reads before
  // pressing the button lives in the HTML.
  var STR = {
    CZ: {
      nameOneWord: 'Napište jméno i příjmení (např. Jana Nováková) – bez příjmení zásilku nemůžeme odeslat',
      // The PSČ belongs to another country than the one chosen (server 422 zip_reason «country», 2026-12-02).
      zipCountry: { SK: 'Toto PSČ je slovenské – zvolte zemi doručení Slovensko, nebo PSČ opravte',
                    CZ: 'Toto PSČ je české – zvolte zemi doručení Česká republika, nebo PSČ opravte',
                    PL: 'Toto PSČ je polské – sem doručujeme jen do Česka a na Slovensko' },
      sending: 'Odesílá se…',
      invalid: 'Zkontrolujte prosím vyplněná pole.',
      consent: 'Bez souhlasu se zásadami ochrany osobních údajů objednávku bohužel nemůžeme přijmout.',
      failed:  'Objednávku se nepodařilo odeslat. Zkuste to prosím znovu nebo nám napište na WhatsApp.',
      failedMsg: 'Zprávu se nepodařilo odeslat. Zkuste to prosím znovu nebo nám napište na WhatsApp.',
      thanks:  'Děkujeme! Ozveme se vám co nejdříve.',
      mailNoMail: 'Na tuto adresu žádný e-mail nedojde — zkontrolujte ji prosím.',
      mailTypo:   'Na tuto adresu žádný e-mail nedojde — doména vypadá jako překlep.',
      pendTitle:  'Platba nebyla dokončena',
      pendText:   'Objednávku č. {n} máme uloženou, nic nemusíte vyplňovat znovu. Zaplatit můžete při převzetí, nebo znovu kartou.',
      pendCard:   'Objednávku č. {n} máme uloženou, nic nemusíte vyplňovat znovu. Zaplatit ji můžete znovu kartou.',
      pendPlain:  'Objednávka č. {n} zatím není zaplacená. Pokud ji chcete zaplatit jinak, napište nám prosím na WhatsApp.',
      pendCod:    'Zaplatit při převzetí — {t}',
      pendAgain:  'Zaplatit znovu kartou',
      pendEdit:   'Chci objednávku změnit',
      pendPaid:   'Objednávka je už zaplacená. Děkujeme!',
      pendNoCod:  'Tento dopravce dobírku nevozí — zaplaťte prosím kartou, nebo objednávku změňte.',
      pendGone:   'Tuto objednávku už nelze změnit. Napište nám prosím na WhatsApp.',
      close:      'Zavřít'
    },
    SK: {
      nameOneWord: 'Napíšte meno aj priezvisko (napr. Jana Nováková) – bez priezviska zásielku nemôžeme odoslať',
      zipCountry: { SK: 'Toto PSČ je slovenské – zvoľte krajinu doručenia Slovensko, alebo PSČ opravte',
                    CZ: 'Toto PSČ je české – zvoľte krajinu doručenia Česká republika, alebo PSČ opravte',
                    PL: 'Toto PSČ je poľské – sem doručujeme len do Česka a na Slovensko' },
      sending: 'Odosiela sa…',
      invalid: 'Skontrolujte prosím vyplnené polia.',
      consent: 'Bez súhlasu so zásadami ochrany osobných údajov objednávku, žiaľ, nemôžeme prijať.',
      failed:  'Objednávku sa nepodarilo odoslať. Skúste to prosím znova alebo nám napíšte na WhatsApp.',
      failedMsg: 'Správu sa nepodarilo odoslať. Skúste to prosím znova alebo nám napíšte na WhatsApp.',
      thanks:  'Ďakujeme! Ozveme sa vám čo najskôr.',
      mailNoMail: 'Na túto adresu nepríde žiadny e-mail — skontrolujte ju, prosím.',
      mailTypo:   'Na túto adresu nepríde žiadny e-mail — doména vyzerá ako preklep.',
      pendTitle:  'Platba nebola dokončená',
      pendText:   'Objednávku č. {n} máme uloženú, nič nemusíte vypĺňať znova. Zaplatiť môžete pri prevzatí alebo znova kartou.',
      pendCard:   'Objednávku č. {n} máme uloženú, nič nemusíte vypĺňať znova. Zaplatiť ju môžete znova kartou.',
      pendPlain:  'Objednávka č. {n} zatiaľ nie je zaplatená. Ak ju chcete zaplatiť inak, napíšte nám, prosím, na WhatsApp.',
      pendCod:    'Zaplatiť pri prevzatí — {t}',
      pendAgain:  'Zaplatiť znova kartou',
      pendEdit:   'Chcem objednávku zmeniť',
      pendPaid:   'Objednávka je už zaplatená. Ďakujeme!',
      pendNoCod:  'Tento dopravca dobierku nevozí — zaplaťte, prosím, kartou alebo objednávku zmeňte.',
      pendGone:   'Túto objednávku už nie je možné zmeniť. Napíšte nám, prosím, na WhatsApp.',
      close:      'Zavrieť'
    },
    PL: {
      nameOneWord: 'Podaj imię i nazwisko (np. Anna Nowak) – bez nazwiska nie możemy wysłać przesyłki',
      zipCountry: { CZ: 'To nie jest polski kod pocztowy – wysyłamy tylko na terenie Polski (format 00-000)',
                    SK: 'To nie jest polski kod pocztowy – wysyłamy tylko na terenie Polski (format 00-000)',
                    PL: 'Sprawdź kod pocztowy (format 00-000)' },
      sending: 'Wysyłanie…',
      invalid: 'Sprawdź proszę wypełnione pola.',
      consent: 'Bez zgody na politykę prywatności nie możemy przyjąć zamówienia.',
      failed:  'Nie udało się wysłać zamówienia. Spróbuj ponownie lub napisz do nas na WhatsApp.',
      failedMsg: 'Nie udało się wysłać wiadomości. Spróbuj ponownie lub napisz do nas na WhatsApp.',
      thanks:  'Dziękujemy! Odezwiemy się najszybciej, jak to możliwe.',
      mailNoMail: 'Na ten adres nie dotrze żaden e-mail — sprawdź go, proszę.',
      mailTypo:   'Na ten adres nie dotrze żaden e-mail — domena wygląda na literówkę.',
      pendTitle:  'Płatność nie została dokończona',
      pendText:   'Zamówienie nr {n} mamy zapisane — nie trzeba niczego wpisywać ponownie. Możesz zapłacić przy odbiorze albo ponownie online.',
      pendCard:   'Zamówienie nr {n} mamy zapisane — nie trzeba niczego wpisywać ponownie. Możesz je opłacić ponownie online.',
      pendPlain:  'Zamówienie nr {n} nie jest jeszcze opłacone. Jeśli chcesz zapłacić inaczej, napisz do nas na WhatsApp.',
      pendCod:    'Zapłać przy odbiorze — {t}',
      pendAgain:  'Zapłać ponownie online',
      pendEdit:   'Chcę zmienić zamówienie',
      pendPaid:   'Zamówienie jest już opłacone. Dziękujemy!',
      pendNoCod:  'Ten przewoźnik nie przyjmuje płatności za pobraniem — zapłać online albo zmień zamówienie.',
      pendGone:   'Tego zamówienia nie można już zmienić. Napisz do nas na WhatsApp.',
      close:      'Zamknij'
    }
  };

  function strings(market) { return STR[market] || STR.CZ; }

  // ── Ad attribution ────────────────────────────────────────────────────────
  // `yclid` (Yandex) is not collected since 2026-11-16: nothing reads it (GDPR minimisation).
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
                  'gclid', 'fbclid'];

  /* What goes with the order — js/site.js section 0 decides (consent → the stored visit; no consent → only the
     utm_* of this address, nothing stored). Read when the payload is built, not at load. Should site.js be
     missing, this page's own utm_* still go, and nothing is stored. */
  function attribution() {
    if (typeof window.kolAttribution === 'function') {
      try { return window.kolAttribution() || {}; } catch (e) { /* fall through */ }
    }
    var out = {}, q = new URLSearchParams(window.location.search);
    UTM_KEYS.forEach(function (k) {
      var v = q.get(k);
      if (v && k.indexOf('utm_') === 0) { out[k] = v.slice(0, 255); }
    });
    return out;
  }

  // ── Small helpers ─────────────────────────────────────────────────────────

  function val(form, selector) {
    var el = form.querySelector(selector);
    return el ? String(el.value || '').trim() : '';
  }

  function checkedValue(form, name) {
    var el = form.querySelector('input[name="' + name + '"]:checked');
    return el ? String(el.value || '') : '';
  }

  /**
   * The product the buyer is ordering — one per order (owner 2026-10-13). The product picker sits in
   * its own block ABOVE the order form, outside the <form>, so its radios are looked up in the whole
   * document: the checked `input[name="sku"]` wins wherever it is. Without a picker, a non-radio
   * `input[name="sku"]` inside the form (e.g. a hidden one) decides; with neither, Kolagen by
   * Bolotov — the same default the server applies to an order that posts no `sku` at all.
   * js/site.js reads the choice by the same rule for the running total and the analytics events.
   * The markup contract for the picker: backend/README.md → «The product picker».
   */
  var DEFAULT_SKU = 'KOL/7/13';

  function chosenSku(form) {
    var picked = document.querySelector('input[name="sku"]:checked');
    var own = form.querySelector('input[name="sku"]:not([type="radio"])');   // an unchecked radio is no choice
    var v = picked ? picked.value : (own ? own.value : '');
    return String(v || '').trim() || DEFAULT_SKU;
  }

  /**
   * Compose the phone the way the backend routes on: the page shows a fixed country code, but a
   * buyer may type a full international number (a Slovak ordering on the Czech page is the normal
   * case, not the exception — the funnel follows the prefix). Anything the buyer typed with a
   * `+`, a `00` or a full country code wins over the page's default.
   *
   * ⚠️ The Slovak trunk zero. A Slovak writes her mobile as «0905 123 456», and behind the fixed
   * «+421» on the page that became «+4210905123456» — a number the courier cannot dial and the
   * WhatsApp order confirmation cannot reach. 10 of the 42 uncollected collagen orders analysed on
   * 2026-08-06 had a broken contact like this (analytics: kollagen-nevyzvednute-2026-08). So a 0
   * right after +420 / +421 is dropped. Neither country keeps a 0 inside an international number,
   * so nothing valid is lost. The backend repeats the same rule (backend/src/Phone.php), because
   * the deal must be clean even if an old copy of this script posted the order.
   *
   * A full number typed without the `+` (12 digits starting 420/421, 11 starting 48) is taken as
   * international, whichever page it was typed on: «421905123456» on the Czech page used to come
   * out as +420421905123456. Nine digits are always a national number.
   */
  var TRUNK_ZERO_CC = ['420', '421'];
  var FULL_LENGTH = { '420': 12, '421': 12, '48': 11 };

  function composePhone(form) {
    var typed = val(form, '[name="phone"]').replace(/[^\d+]/g, '');
    if (!typed) { return ''; }
    var digits;
    if (typed.charAt(0) === '+') {
      digits = typed.slice(1).replace(/\+/g, '');
    } else if (typed.indexOf('00') === 0) {
      digits = typed.slice(2);
    } else {
      var cc = (form.getAttribute('data-cc') || '').replace(/[^\d]/g, '');
      // «4210905123456» — the full number with the trunk zero still in it — counts as full too.
      var full = Object.keys(FULL_LENGTH).filter(function (c) {
        if (typed.indexOf(c) !== 0) { return false; }
        return typed.length === FULL_LENGTH[c] ||
          (TRUNK_ZERO_CC.indexOf(c) !== -1 && typed.length === FULL_LENGTH[c] + 1 &&
           typed.charAt(c.length) === '0');
      })[0];
      digits = full ? typed : cc + typed.replace(/^0+/, '');
    }
    TRUNK_ZERO_CC.forEach(function (c) {
      if (digits.indexOf(c + '0') === 0) { digits = c + digits.slice(c.length).replace(/^0+/, ''); }
    });
    return '+' + digits;
  }

  /**
   * A typo in the e-mail domain — «gemail.com», «gmial.com», «seznam.cy» — means the order and
   * payment e-mails never arrive, and the same 2026-08-06 analysis found them on uncollected
   * orders. The page suggests the likely domain under the field and one tap applies it. It is a
   * HINT, never a block: the order goes through exactly as typed, because a rare real domain that
   * happens to look like a typo must still be able to buy.
   */
  var MAIL_DOMAINS = [ // = EmailCheck::KNOWN (site-build/email-check), same order — its test compares them
    'gmail.com', 'googlemail.com', 'seznam.cz', 'email.cz', 'post.cz', 'centrum.cz', 'atlas.cz', 'volny.cz',
    'tiscali.cz', 'quick.cz', 'o2active.cz', 'seznam.sk', 'hotmail.cz', 'outlook.cz', 'live.cz', 'azet.sk',
    'zoznam.sk', 'post.sk', 'centrum.sk', 'atlas.sk', 'pobox.sk', 'inmail.sk', 'orangemail.sk', 'stonline.sk',
    'outlook.sk', 'hotmail.sk', 'live.sk', 'wp.pl', 'onet.pl', 'onet.eu', 'op.pl', 'vp.pl', 'o2.pl', 'go2.pl',
    'tlen.pl', 'interia.pl', 'interia.eu', 'poczta.fm', 'gazeta.pl', 'poczta.onet.pl', 'buziaczek.pl', 'yahoo.com',
    'ymail.com', 'yahoo.de', 'yahoo.co.uk', 'hotmail.com', 'hotmail.de', 'hotmail.co.uk', 'hotmail.it',
    'outlook.com', 'outlook.de', 'outlook.it', 'live.com', 'live.de', 'live.co.uk', 'live.it', 'msn.com',
    'icloud.com', 'me.com', 'mac.com', 'aol.com', 'gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'web.de', 'email.de',
    't-online.de', 'freenet.de', 'mail.com', 'email.com', 'proton.me', 'protonmail.com', 'pm.me', 'ukr.net', 'i.ua',
    'meta.ua'
  ];
  var HINT = {
    CZ: 'Nemysleli jste ',
    SK: 'Nemysleli ste ',
    PL: 'Czy chodziło o '
  };

  /** Edit distance with adjacent swaps («gmial» → «gmail» is one step, not two). */
  function editDistance(a, b) {
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) { d[0][j] = j; }
    for (i = 1; i <= a.length; i++) {
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[a.length][b.length];
  }

  /** The address with its domain corrected, or '' when it looks fine (or is too odd to guess). */
  function suggestEmail(address) {
    var at = address.lastIndexOf('@');
    if (at < 1) { return ''; }
    var domain = address.slice(at + 1).toLowerCase();
    if (domain.length < 4 || MAIL_DOMAINS.indexOf(domain) !== -1) { return ''; }
    // The right provider under the wrong ending — «gmail.cz», «gmail.sk» — is the commonest typo of
    // all here, and edit distance alone would rather pick «email.cz». Same name, known ending wins.
    var name = domain.slice(0, domain.lastIndexOf('.') + 1);
    var sameName = MAIL_DOMAINS.filter(function (known) { return name && known.indexOf(name) === 0; })[0];
    if (sameName) { return address.slice(0, at + 1) + sameName; }
    var best = '', bestD = 99;
    MAIL_DOMAINS.forEach(function (known) {
      // Two edits for a normal-length domain, one for a short one: «wp.pl» is two edits away from
      // half the internet, and a false hint is worse than none.
      var limit = known.length >= 8 ? 2 : 1;
      var dist = editDistance(domain, known);
      if (dist <= limit && dist < bestD) { best = known; bestD = dist; }
    });
    return best ? address.slice(0, at + 1) + best : '';
  }

  function wireEmailHint(form, market) {
    var input = form.querySelector('[name="email"]');
    if (!input) { return; }
    var hint = document.createElement('p');
    hint.className = 'form__hint';
    hint.hidden = true;
    hint.setAttribute('aria-live', 'polite');
    // The server's refusal of the address (site-build/email-check): the reason right under the field,
    // the «did you mean» hint below it.
    var refusal = document.createElement('p');
    refusal.className = 'form__hint form__hint--err';
    refusal.hidden = true;
    refusal.setAttribute('role', 'alert');
    input.insertAdjacentElement('afterend', hint);
    input.insertAdjacentElement('afterend', refusal);

    var clearRefusal = function () {
      refusal.textContent = '';
      refusal.hidden = true;
      // The cart drawer (the live pages' visible form) reads these two off this hidden field.
      input.removeAttribute('data-refusal');
      input.removeAttribute('data-suggest');
    };

    // `fromServer`: the corrected address the server sent with its refusal; otherwise the page guesses.
    var check = function (fromServer) {
      var fix = (typeof fromServer === 'string' && fromServer) || suggestEmail(String(input.value || '').trim());
      hint.textContent = '';
      hint.hidden = !fix;
      if (!fix) { return; }
      var apply = document.createElement('button');
      apply.type = 'button';
      apply.className = 'form__hint-fix';
      apply.textContent = fix;
      apply.addEventListener('click', function () {
        input.value = fix;
        hint.hidden = true;
        clearRefusal();
        input.classList.remove('is-invalid');
        try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* old browser */ }
      });
      hint.appendChild(document.createTextNode(HINT[market] || HINT.CZ));
      hint.appendChild(apply);
      hint.appendChild(document.createTextNode('?'));
    };
    input.addEventListener('blur', check);
    input.addEventListener('change', check);
    // Hide a stale hint and refusal as soon as the buyer edits the field again; it re-checks on blur.
    input.addEventListener('input', function () { hint.hidden = true; clearRefusal(); });

    /** The server refused the address: `reason` no_mail | typo | format, `suggest` its fix or ''. */
    form._emailRefused = function (reason, suggest) {
      var t = strings(market);
      var msg = reason === 'no_mail' ? t.mailNoMail : (reason === 'typo' ? t.mailTypo : '');
      clearRefusal();
      if (msg) {
        refusal.textContent = msg;
        refusal.hidden = false;
        input.setAttribute('data-refusal', msg);
      }
      if (suggest) { input.setAttribute('data-suggest', suggest); }
      check(suggest || '');
    };
  }

  /** A stable key per form fill, so a retry replays the first response instead of ordering twice. */
  function idempotencyKey(form) {
    if (!form._idemKey) {
      var rnd = (window.crypto && window.crypto.randomUUID)
        ? window.crypto.randomUUID()
        : String(Date.now()) + '-' + Math.random().toString(16).slice(2);
      form._idemKey = rnd;
    }
    return form._idemKey;
  }

  function setError(form, message) {
    var box = form.querySelector('.form__err');
    if (!box) {
      box = document.createElement('p');
      box.className = 'form__err';
      box.setAttribute('role', 'alert');
      form.appendChild(box);
    }
    box.textContent = message || '';
    box.hidden = !message;
  }

  function markInvalid(form, fields) {
    form.querySelectorAll('.is-invalid').forEach(function (el) { el.classList.remove('is-invalid'); });
    (fields || []).forEach(function (f) {
      var el = form.querySelector('[name="' + f + '"]');
      if (el) { el.classList.add('is-invalid'); }
    });
  }

  function post(path, payload, signal) {
    return fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: signal
    }).then(function (res) {
      return res.json().catch(function () { return { ok: false, error: 'bad_response' }; });
    });
  }

  /**
   * Run a submit with the button locked and always released on failure. `build` returns the
   * payload; `done` handles a successful response; `failKey` picks the wording of the "could not
   * send" line, since a popup sends a message and the order form sends an order.
   */
  function submitting(form, button, market, path, build, done, failKey) {
    if (form._submitting) { return; }           // re-entry guard: repeat taps do nothing
    form._submitting = true;
    var t = strings(market);
    var failed = t[failKey || 'failed'];
    var label = button.textContent;
    button.disabled = true;
    button.textContent = t.sending;
    button.classList.add('is-sending');
    setError(form, '');

    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);

    var release = function () {
      clearTimeout(timer);
      form._submitting = false;
      button.disabled = false;
      button.textContent = label;
      button.classList.remove('is-sending');
    };

    post(path, build(), controller.signal).then(function (res) {
      if (res && res.ok) {
        done(res, release);                     // a success either navigates away or releases
        return;
      }
      if (res && res.error === 'validation') {
        markInvalid(form, res.fields);
        // A one-word name (the server's name_reason, CHECKOUT-MOBILE 93): the reason goes under the field — the cart
        // drawer of the live pages reads `data-refusal` off this hidden field, as for the e-mail.
        var nameEl = form.querySelector('[name="name"]');
        if (nameEl) {
          if (res.name_reason === 'one_word') { nameEl.setAttribute('data-refusal', t.nameOneWord); }
          else { nameEl.removeAttribute('data-refusal'); }
        }
        // A postcode of another country than the chosen one (server: zip_reason «country», 2026-12-02): say which
        // country it is, under «PSČ» — the cart drawer reads `data-refusal` off this hidden field, as for the name.
        var zipEl = form.querySelector('[name="zipcode"]');
        if (zipEl) {
          var zmsg = res.zip_reason === 'country' && t.zipCountry ? t.zipCountry[res.zip_country] : '';
          if (zmsg) { zipEl.setAttribute('data-refusal', zmsg); } else { zipEl.removeAttribute('data-refusal'); }
        }
        // An address no letter can reach (site-build/email-check): say why, under the field, and offer the fix.
        if (res.fields && res.fields.indexOf('email') !== -1 && form._emailRefused) {
          form._emailRefused(res.email_reason || '', res.email_suggest || '');
        }
        setError(form, res.fields && res.fields.indexOf('consent') !== -1 ? t.consent : t.invalid);
      } else {
        setError(form, failed);
      }
      release();
    }).catch(function () {
      setError(form, failed);                   // network error or the 20 s timeout
      release();
    });
  }

  // ── Back from the payment page: the unpaid card order ─────────────────────
  /* `cb_pending_order_v1` = {order_no, key, pay_url, fp, at}: written when a card order goes to Stripe, read on every
     visit, dropped once the server says the order is no longer waiting (paid, switched, closed) and by the thank-you
     page (js/site.js). `key` is the server's pay_key — without it (no pay reminder record) nothing can be switched and
     the box only says «payment not finished». `fp` is what the order consisted of, so the next press of the order
     button knows whether the buyer changed it. Kept 7 days, as the server's PendingOrder::MAX_AGE. */
  var PKEY = 'cb_pending_order_v1', PEND_DAYS = 7;

  var Pending = {
    get: function () {
      var p = null;
      try { p = JSON.parse(window.localStorage.getItem(PKEY) || 'null'); } catch (e) { p = null; }
      if (!p || !p.order_no || !(Date.now() - (+p.at || 0) < PEND_DAYS * 864e5)) { if (p) { Pending.clear(); } return null; }
      return p;
    },
    set: function (p) { try { window.localStorage.setItem(PKEY, JSON.stringify(p)); } catch (e) { /* private mode */ } },
    clear: function () { try { window.localStorage.removeItem(PKEY); } catch (e) { /* private mode */ } }
  };

  /** What the order IS (not how it is paid): equal fingerprints = the same order, pressed again. */
  function orderPrint(p) {
    return JSON.stringify([p.market, p.sku, p.qty, p.name, p.phone, p.email, p.zipcode, p.city, p.street, p.house,
      p.country, p.courier, p.pickup_point_id]);
  }

  /** The box: «pay on delivery» (THE SAME order) · «pay by card again» (its own page) · «change the order». */
  function pendingBox(page, pend, st) {
    var t = strings(page), old = document.getElementById('cbPend');
    if (old) { old.remove(); }
    var box = document.createElement('div');
    box.className = 'cbpend';
    box.id = 'cbPend';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-labelledby', 'cbPendT');
    var n = pend.order_no;
    var text = !st ? t.pendPlain : (st.cod_ok ? t.pendText : t.pendCard);
    var html = '<button type="button" class="cbpend__x" aria-label="' + t.close + '">×</button>'
      + '<p class="cbpend__t" id="cbPendT"></p><p class="cbpend__p"></p>';
    if (st && st.cod_ok) { html += '<button type="button" class="cbpend__cod"></button>'; }
    if (st && st.pay_url) { html += '<a class="cbpend__card"></a>'; }
    if (st) { html += '<button type="button" class="cbpend__edit"></button>'; }
    html += '<p class="cbpend__msg" role="alert" hidden></p>';
    box.innerHTML = html;
    box.querySelector('.cbpend__t').textContent = t.pendTitle;
    box.querySelector('.cbpend__p').textContent = text.replace('{n}', n);
    var msg = box.querySelector('.cbpend__msg');
    var say = function (m) { msg.textContent = m; msg.hidden = !m; };
    box.querySelector('.cbpend__x').addEventListener('click', function () { box.hidden = true; });
    var cod = box.querySelector('.cbpend__cod');
    if (cod) {
      cod.textContent = t.pendCod.replace('{t}', st.cod_total_text || '');
      cod.addEventListener('click', function () {
        if (cod.disabled) { return; }
        cod.disabled = true;
        var label = cod.textContent;
        cod.textContent = t.sending;
        say('');
        switchToCod(pend).then(function (res) {
          if (res.ok) { return; }                 // navigating to the thank-you page
          cod.disabled = res.keep !== true;
          cod.textContent = label;
          say(res.message);
        });
      });
    }
    var again = box.querySelector('.cbpend__card');
    if (again) { again.textContent = t.pendAgain; again.href = st.pay_url; }
    var edit = box.querySelector('.cbpend__edit');
    if (edit) {
      edit.textContent = t.pendEdit;
      edit.addEventListener('click', function () {
        box.hidden = true;
        var c = document.querySelector('[data-cart="open"]');
        if (c) { c.click(); }
      });
    }
    document.body.appendChild(box);
    return box;
  }

  /**
   * The SAME order becomes cash on delivery (api/order-pending.php → PendingOrder::toCod); success goes to the
   * thank-you page. Resolves {ok} or {ok: false, message, keep} — `keep`: the button may be pressed again.
   */
  function switchToCod(pend) {
    var page = (window.location.pathname.split('/')[1] || '').toUpperCase();
    var t = strings(STR[page] ? page : 'CZ');
    return post('order-pending.php', { order_no: pend.order_no, key: pend.key, action: 'cod' }).then(function (res) {
      if (res && res.ok && res.thanks_url) {
        Pending.clear();
        window.location.href = res.thanks_url;
        return { ok: true };
      }
      var err = res && res.error;
      if (err === 'paid' || err === 'closed' || err === 'not_found') { Pending.clear(); }
      return { ok: false, keep: err === 'stripe' || err === 'busy' || err === 'server' || !err,
               message: err === 'paid' ? t.pendPaid : (err === 'carrier' ? t.pendNoCod
                 : (err === 'closed' || err === 'not_found' ? t.pendGone : t.failed)) };
    }).catch(function () { return { ok: false, keep: true, message: t.failed }; });
  }

  // ── The order form ────────────────────────────────────────────────────────
  (function () {
    var form = document.querySelector('.ord__form');
    if (!form) { return; }
    /* Two markets, and they are NOT the same thing:
       - `page`: the page the buyer is on. Fixed at load. It picks the language of the progress
         and error lines below, and the backend sends the buyer back to THIS page's host and
         thank-you page — see order.php → «page».
       - the PRICING market: `data-market` as it stands at the moment of the submit. js/site.js
         (section 5) rewrites it when the buyer picks the other delivery country, so it must be
         read on submit, never captured here.
       ⚠️ Captured here is exactly the bug that shipped from 2026-08-16 to 2026-09-27: the page
       re-priced itself to 64 € when the buyer chose «Slovensko», while this file still posted
       the `CZ` it had read at load — so the deal, the warehouse order and Stripe all came out at
       1 549 Kč (deal 33130219, KOL-260927-62899, never paid). */
    /* The page comes from the PATH (`/cz/` → CZ), not from `data-market`: site.js runs first
       (both are `defer`, in that order) and re-applies a restored «Slovensko» on reload, so by
       the time this line runs the attribute may already say SK on the Czech page. */
    var page = (window.location.pathname.split('/')[1] || '').toUpperCase();
    if (!STR[page]) { page = (form.getAttribute('data-market') || 'CZ').toUpperCase(); }
    function pricingMarket() {
      return (form.getAttribute('data-market') || page).toUpperCase();
    }

    // The quantity stepper and the running total live in js/site.js — they are page behaviour and
    // must work on the Polish page too, which loads no order.js. Binding the stepper here as well
    // would step the count twice per click.
    var qtyInput = form.querySelector('[name="qty"]');

    var button = form.querySelector('.ord__submit');
    wireEmailHint(form, page);

    /* What the form sends — one builder for the order and for the «is it the same order?» check. */
    function payload() {
      var p = {
        market: pricingMarket(),
        page: page,
        sku: chosenSku(form),
        qty: parseInt(qtyInput && qtyInput.value, 10) || 1,
        name: val(form, '[name="name"]'),
        phone: composePhone(form),
        email: val(form, '[name="email"]'),
        zipcode: val(form, '[name="zipcode"]'),
        city: val(form, '[name="city"]'),
        street: val(form, '[name="street"]'),
        house: val(form, '[name="house"]'),
        country: val(form, '[name="country"]'),
        courier: checkedValue(form, 'carrier'),
        // the pickup point (Zásilkovna / Packeta / Paczkomaty) — hidden fields the cart drawer fills; empty for a courier
        pickup_point_id: val(form, '[name="pickup_point_id"]'),
        pickup_point_name: val(form, '[name="pickup_point_name"]'),
        pickup_point_street: val(form, '[name="pickup_point_street"]'),
        pickup_point_zip: val(form, '[name="pickup_point_zip"]'),
        pickup_point_city: val(form, '[name="pickup_point_city"]'),
        paymode: checkedValue(form, 'pay'),
        consent: 1,   // no box since 2026-11-16 (websites#29): sending under the notice above the button is the acknowledgement
        // Honeypot (the hidden `cb_hp` field — a name autofill ignores; it was `company_website` until
        // 2026-11-10). Empty for every person; the server keeps a filled one and flags the deal.
        cb_hp: val(form, '[name="cb_hp"]'),
        idempotency_key: idempotencyKey(form)
      };
      var attr = attribution();
      UTM_KEYS.concat(['referrer']).forEach(function (k) {
        if (attr[k]) { p[k] = attr[k]; }
      });
      return p;
    }

    /* Back from Stripe with the card order unpaid: the box, while the server says the order still waits. On Stripe's
       cancel URL a pending order without a key (nothing can be switched) still gets the plain «not finished» line. */
    var pend = Pending.get();
    var cancelled = new URLSearchParams(window.location.search).get('status') === 'cancel';
    if (pend && pend.key) {
      post('order-pending.php', { order_no: pend.order_no, key: pend.key, action: 'status' }).then(function (st) {
        if (st && st.ok && st.state === 'pending') { pendingBox(page, pend, st); }
        else if (st && st.ok) { Pending.clear(); }            // paid, switched, closed or unknown: nothing to offer
        else if (cancelled) { pendingBox(page, pend, null); }
      }).catch(function () { if (cancelled) { pendingBox(page, pend, null); } });
    } else if (pend && cancelled) {
      pendingBox(page, pend, null);
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (form._submitting) { return; }
      var p = Pending.get();
      if (!p || !p.key) { sendOrder(null); return; }
      /* An unpaid card order of this browser: the same order pressed again is acted on — cash on delivery for it, or
         its own payment page — and a changed one replaces it. The server is asked first: an order that is no longer
         waiting (paid, closed by a manager) is forgotten and this press is a new order. */
      var t = strings(page), label = button.textContent;
      form._submitting = true;
      button.disabled = true;
      button.textContent = t.sending;
      setError(form, '');
      var release = function () {
        form._submitting = false;
        button.disabled = false;
        button.textContent = label;
      };
      var now = payload();
      post('order-pending.php', { order_no: p.order_no, key: p.key, action: 'status' }).then(function (st) {
        if (!st || !st.ok || st.state !== 'pending') {
          if (st && st.ok) { Pending.clear(); }
          release();
          sendOrder(st && st.ok ? null : { order_no: p.order_no, key: p.key });
          return;
        }
        if (orderPrint(now) !== p.fp) {                     // changed: a new order that replaces the old one
          release();
          sendOrder({ order_no: p.order_no, key: p.key });
          return;
        }
        if (now.paymode !== 'cod') {                          // the same order, by card: its own payment page
          window.location.href = st.pay_url;
          return;
        }
        if (!st.cod_ok) { setError(form, t.pendNoCod); release(); return; }
        switchToCod(p).then(function (res) {
          if (res.ok) { return; }
          setError(form, res.message);
          release();
        });
      }).catch(function () {
        release();
        sendOrder({ order_no: p.order_no, key: p.key });      // the server checks the key and the order itself
      });
    });

    function sendOrder(replaces) {
      /* begin_checkout before the request goes out: this is the moment the buyer committed, and
         an order that then fails on the network is still a started checkout. The event itself
         is built in js/site.js, which owns the SKU and the currency map.

         ⚠️ ONCE per form fill, not once per press. The submit is also where a rejected field
         sends the buyer back: they fix the typo and press again, and without this guard that
         second press counts as a second started checkout. Seen live on 2026-08-09 — order
         KOL-260809-D7834 produced ONE deal and TWO begin_checkout in GA4 Realtime. It matters
         more than it looks, because begin_checkout is about to become a key event and feed ad
         optimisation, so every corrected typo would inflate it.

         The dedupe token is the idempotency key: it is already unique per fill and it is what
         the server dedupes the ORDER on, so the browser event and the deal now count the same
         thing. The key lives as long as the page does and is never reset in place — it does not
         need to be, because a successful order navigates away (Stripe, or the thank-you page).
         A buyer who comes back therefore loads a fresh page, gets a fresh key, and their second
         order is counted as a second begin_checkout, correctly. */
      if (typeof window.cbBeginCheckout === 'function' && form._bcKey !== idempotencyKey(form)) {
        form._bcKey = idempotencyKey(form);
        window.cbBeginCheckout(checkedValue(form, 'pay'));
      }
      var sent = null;
      submitting(form, button, page, 'order.php', function () {
        sent = payload();
        if (replaces) { sent.replaces_order = replaces; }
        return sent;
      }, function (res) {
        // Card → Stripe's hosted page; cash on delivery → straight to the thank-you page.
        // Deliberately no release() here: the page is navigating away, and re-enabling the
        // button would invite a second order during the redirect.
        // The anti-bot field filled: the order is kept but is no sale for the ads (the server sends no
        // cash-on-delivery Purchase for it either) — mark it as already counted, so the thank-you page
        // (site.js 6c) skips `purchase`.
        if (val(form, '[name="cb_hp"]') && res.order_no) {
          try { window.localStorage.setItem('cbPurchase:' + res.order_no, String(Date.now())); } catch (e) {}
        }
        // A card order is remembered until it is paid (see «Back from the payment page» above); any other answer
        // means the order is settled, and an older unpaid one was replaced by this one on the server.
        if (res.checkout_url && res.order_no) {
          Pending.set({ order_no: res.order_no, key: res.pay_key || '', pay_url: res.pay_url || '',
                        fp: orderPrint(sent || payload()), at: Date.now() });
        } else {
          Pending.clear();
        }
        window.location.href = res.checkout_url || res.thanks_url;
      });
    }
  })();

  // ── The two popups ────────────────────────────────────────────────────────
  document.querySelectorAll('.pop__card').forEach(function (form) {
    var market = (form.getAttribute('data-market') || 'CZ').toUpperCase();
    var button = form.querySelector('.pop__submit');
    if (!button) { return; }
    wireEmailHint(form, market);

    button.addEventListener('click', function () {
      submitting(form, button, market, 'inquiry.php', function () {
        var payload = {
          market: market,
          form: form.getAttribute('data-form') || 'question',
          name: val(form, '[name="name"]'),
          phone: composePhone(form),
          email: val(form, '[name="email"]'),
          question: val(form, '[name="question"]'),
          consent: 1,   // no box since 2026-11-16 (websites#29): sending under the notice above the button is the acknowledgement
          company_website: val(form, '[name="company_website"]')
        };
        var attr = attribution();
        UTM_KEYS.concat(['referrer']).forEach(function (k) {
          if (attr[k]) { payload[k] = attr[k]; }
        });
        return payload;
      }, function (res, release) {
        release();
        setError(form, '');
        // Replace the form body with a thank-you line; the dialog stays open so the buyer sees it.
        var thanks = document.createElement('p');
        thanks.className = 'pop__thanks';
        thanks.textContent = strings(market).thanks;
        form.querySelectorAll('.pop__in, .pop__phone, .pop__area, .pop__consent, .pop__submit, .form__hint')
          .forEach(function (el) { el.hidden = true; });
        form.appendChild(thanks);
      }, 'failedMsg');
    });
  });
})();
