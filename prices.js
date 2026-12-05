/* CarDeck website: every price comes from the ONE CarDeck price list on the server (Supabase table "plans",
   2026-12-04). The CarDeck app reads the same list, so the app and the website always show the same prices.
   No price is typed on the website: each one is an empty <span data-p="..."></span> that this file fills.
   While the list loads, the spans show a soft grey bar. If it can't load, they show "—" and a short note asks to
   refresh the page. A guessed or old price is never shown. */
/* ONE switch: false = every price is hidden and "Pricing coming soon" shows (same as the app's FEATURES.plansPricing). */
var SHOW_PRICES = false;
if (SHOW_PRICES) document.documentElement.classList.add('prices-on');
(function(){
  var URL = 'https://dpogvcifovbjvcnvoftf.supabase.co';
  var KEY = 'sb_publishable_3zCfOx5T9G4y-8xt1nRiqQ_4Gp1nmVF'; /* public key (same one the sign and photos pages use) */
  var COLS = 'id,base_price,included_drivers,driver_price,driver_price_limit,driver_price_after,min_drivers,max_drivers,spots,offer_days';
  var NOTE = "Prices couldn't load right now. Please refresh the page.";

  var plans = null, values = null, failed = false, waiting = [];

  function cents(n){ return Math.round(Number(n) * 100); }
  /* $19.99 — always with cents; savings ("whole" = true) drop .00: $25, $300. */
  function money(c, whole){
    if (c == null || !isFinite(c)) return null;
    var d = c / 100;
    var s = (whole && c % 100 === 0) ? String(Math.round(d)) : d.toFixed(2);
    return '$' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function num(v){ return (v === null || v === undefined || v === '') ? null : Number(v); }

  function compute(rows){
    var p = {};
    rows.forEach(function(r){
      p[r.id] = {
        base: r.base_price == null ? null : cents(r.base_price),
        incl: num(r.included_drivers) || 0,
        driver: r.driver_price == null ? null : cents(r.driver_price),
        limit: num(r.driver_price_limit),
        after: r.driver_price_after == null ? null : cents(r.driver_price_after),
        min: num(r.min_drivers), max: num(r.max_drivers),
        spots: num(r.spots), days: num(r.offer_days)
      };
    });
    var v = {}, f = p.founding, c = p.crew, pro = p.pro, fl = p.fleet;
    if (f){
      v['founding.base'] = money(f.base); v['founding.extra'] = money(f.driver);
      if (f.limit != null){ v['founding.limit'] = String(f.limit); v['founding.after'] = money(f.after); }
      if (f.spots != null) v['founding.spots'] = String(f.spots);
      if (f.days != null) v['founding.days'] = String(f.days);
    }
    if (c){
      v['crew.base'] = money(c.base); v['crew.extra'] = money(c.driver);
      if (c.min != null && c.max != null){ v['crew.range'] = c.min + '–' + c.max; v['crew.min'] = String(c.min); v['crew.max'] = String(c.max); }
    }
    if (pro){
      v['pro.driver'] = money(pro.driver);
      if (pro.min != null && pro.max != null) v['pro.range'] = pro.min + '–' + pro.max;
    }
    if (fl){ v['fleet.driver'] = money(fl.driver); if (fl.min != null) v['fleet.min'] = String(fl.min); }
    /* "Do the math · Owner + N drivers": N = the founding extra-driver limit (3). */
    var ok = function(){ for (var i = 0; i < arguments.length; i++) if (arguments[i] == null) return false; return true; };
    if (f && c && ok(f.limit, f.base, f.driver, c.base, c.driver)){
      var n = f.limit;
      var crewT = c.base + n * c.driver, foundT = f.base + n * f.driver;
      v['math.n'] = String(n);
      v['math.crew'] = money(crewT); v['math.crewcalc'] = money(c.base) + ' + ' + n + ' × ' + money(c.driver);
      v['math.found'] = money(foundT); v['math.foundcalc'] = money(f.base) + ' + ' + n + ' × ' + money(f.driver);
      v['save.month'] = money(crewT - foundT, true); v['save.year'] = money((crewT - foundT) * 12, true);
      v._saves = crewT > foundT;
    }
    /* "Growing from Crew to Pro never costs more": biggest Crew vs smallest Pro. Shown only while it's true. */
    if (c && pro && ok(c.max, c.base, c.driver, pro.min, pro.driver)){
      var crewMax = c.base + Math.max(0, c.max - c.incl) * c.driver, proMin = pro.min * pro.driver;
      v['grow.crewn'] = String(c.max); v['grow.crew'] = money(crewMax);
      v['grow.pron'] = String(pro.min); v['grow.pro'] = money(proMin);
      v._grows = proMin <= crewMax;
    }
    v._p = p;
    return v;
  }

  function lang(){ return (document.documentElement.lang || 'en').slice(0, 2); }
  function note(){
    if (!SHOW_PRICES) return; /* prices hidden: no "couldn't load" note */
    var T = window.CD_I18N || {}, d = T[lang()];
    var el = document.querySelector('.price-err');
    if (!el){
      el = document.createElement('p');
      el.className = 'price-err'; el.setAttribute('role', 'status');
      var main = document.querySelector('main') || document.body;
      main.insertBefore(el, main.firstChild);
    }
    el.textContent = (d && d.perr) || NOTE;
  }

  function fill(){
    var els = document.querySelectorAll('[data-p]');
    for (var i = 0; i < els.length; i++){
      var k = els[i].getAttribute('data-p');
      if (values && values[k] != null) els[i].textContent = values[k];
      else if (failed || values) els[i].textContent = '—';
    }
    if (values){
      /* hide a sentence whose claim stopped being true after a price change */
      document.querySelectorAll('[data-i="grow"]').forEach(function(el){ el.hidden = values._grows === false; });
      document.querySelectorAll('[data-i="msave"],[data-i="save25"]').forEach(function(el){ el.hidden = values._saves === false; });
    }
    if (failed) note();
  }

  function done(){
    var w = waiting; waiting = [];
    w.forEach(function(cb){ var fn = failed ? cb[1] : cb[0]; if (fn) fn(plans); });
  }

  window.CDPrices = {
    fill: fill,
    /* ok(plans) runs once the list is in (plans.founding / .crew / .pro / .fleet); fail() if it can't load. */
    ready: function(ok, fail){ waiting.push([ok, fail]); if (values || failed) done(); }
  };

  var ctl = window.AbortController ? new AbortController() : null;
  var timer = setTimeout(function(){ if (ctl) ctl.abort(); }, 10000);
  fetch(URL + '/rest/v1/plans?select=' + COLS + '&active=eq.true&order=sort_order.asc', {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, Accept: 'application/json' },
    cache: 'no-store', signal: ctl ? ctl.signal : undefined
  }).then(function(r){
    if (!r.ok) throw new Error('plans ' + r.status);
    return r.json();
  }).then(function(rows){
    if (!Array.isArray(rows) || !rows.length) throw new Error('no plans');
    rows.forEach(function(r){
      ['base_price','driver_price','driver_price_after'].forEach(function(k){
        if (r[k] != null && !(isFinite(Number(r[k])) && Number(r[k]) >= 0)) throw new Error('bad price');
      });
      if (r.base_price == null && r.driver_price == null) throw new Error('plan without price');
    });
    values = compute(rows); plans = values._p;
  }).catch(function(){ failed = true; }).then(function(){
    clearTimeout(timer);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ fill(); done(); });
    else { fill(); done(); }
  });
})();
