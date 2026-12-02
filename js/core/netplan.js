/* Логічна частина мережі корпусу (інфокомунікаційний проєкт, пункти P1):
 *   1) сегментація VLAN і IP-адресний план (10.9.x.x — корпус № 9);
 *   2) розрахунок надійності каналів і обладнання (коефіцієнт готовності);
 *   3) кошторис мережевої частини (CAPEX) і щомісячні платежі (OPEX), грн.
 *
 * Кількості беруться з моделі (реєстр пристроїв, кабельні траси, розрахунок трафіку),
 * параметри надійності й ціни — типові, їх можна змінити в розділі «Мережа і зв'язок»
 * (зберігаються в SK.store.state.netPlan).
 */
SK.netplan = (function () {
  var B = SK.building, REG = SK.devicesI3;

  /* ---------- Параметри за замовчуванням (усі можна змінити в розділі) ---------- */
  var DEF = {
    // Надійність: K = частка часу, коли елемент працює
    k1: 99.5, k2: 99.5, klte: 98.0,          // %, оптичні вводи (типовий SLA) і один мобільний модем
    mtbfGw: 200000, mtbfCore: 250000, mtbfSw: 300000, mttr: 4,   // год; запасні шлюз/ядро/комутатор — на складі серверної
    // Кошторис
    usd: 46.0,          // грн за 1 USD (комерційний курс, листопад 2026)
    imp: 1.30,          // ціна в Україні до ціни магазину Ubiquiti (ПДВ 20 % + доставка й розмитнення ≈ 10 %)
    mount: 25,          // монтаж і пусконалагодження, % від обладнання
    isp1Gb: 7500, isp2Gb: 7500,   // грн/міс за 1 Гбіт/с гарантованої смуги (оцінка до комерційних пропозицій)
    sim: 500,           // грн/міс, бізнес-тариф SIM для модема
    eur: 51.5,          // грн за 1 EUR (комерційний курс, листопад 2026)
    impEU: 1.10,        // ціна в Україні до роздрібної ціни ЄС з ПДВ (доставка й розмитнення)
    kwh: 10,            // грн/кВт·год для бюджетної установи (оцінка; граничний ринковий кеп 15 грн)
    diesel: 101,        // грн/л дизпалива (листопад 2026)
    outH: 150,          // годин роботи ДГУ на рік під час відключень (оцінка)
    maint: 3            // % вартості обладнання на рік — сервісне обслуговування
  };
  function P() {
    var st = SK.store && SK.store.state, s = st && st.netPlan || {}, o = {};
    Object.keys(DEF).forEach(function (k) { o[k] = typeof s[k] === 'number' && isFinite(s[k]) ? s[k] : DEF[k]; });
    return o;
  }
  function set(k, v) {
    if (!(k in DEF)) return;
    var st = SK.store.state; st.netPlan = st.netPlan || {};
    if (v === null || v === '' || !isFinite(+v)) delete st.netPlan[k]; else st.netPlan[k] = +v;
    SK.store.save();
  }
  function reset(keys) { var st = SK.store.state; if (!keys) st.netPlan = {}; else keys.forEach(function (k) { if (st.netPlan) delete st.netPlan[k]; }); SK.store.save(); }

  /* ---------- Кількості з моделі ---------- */
  function counts() {
    var c = {};
    REG.devices.forEach(function (d) { c[d.kind] = (c[d.kind] || 0) + 1; });
    var models = {};
    REG.cabinets.forEach(function (cb) { SK.wiring.instances(cb.id).forEach(function (i) { models[i.model] = (models[i.model] || 0) + 1; }); });
    var pcs = B.rooms.filter(function (r) { return r.type === 'computer'; }).reduce(function (a, r) { return a + (r.pcs || 0); }, 0);
    var eq = SK.netload.equipment();
    return { kind: c, models: models, pcs: pcs, staff: eq.staff, poeSw: eq.poeSwitches,
      controllers: Object.keys(models).filter(function (m) { return /^Atom/.test(m); }).reduce(function (a, m) { return a + models[m]; }, 0),
      accCtl: models['Контролер доступу (біометрія)'] || 0 };
  }
  function n(c, k) { return c.kind[k] || 0; }

  /* ---------- VLAN і адресація ---------- */
  var SPARE = 1.3;    // запас адрес на зростання
  var RESERVED = 10;  // .1 — шлюз, .2–.9 — службові статичні адреси
  /* base — третій октет початку діапазону (10.9.<base>.0); блоки вирівнюються за розміром */
  var VLANS = [
    { id: 10, base: 10, key: 'mgmt',  name: 'Керування мережею', who: 'шлюз, ядро, комутатори, точки Wi-Fi, модеми',
      need: function (c) { return 2 + c.poeSw + n(c, 'pcsw') + n(c, 'wifi') + n(c, 'wifiHd') + n(c, 'modem5g'); }, dhcp: 'резервування за MAC' },
    { id: 20, base: 20, key: 'auto',  name: 'Автоматика «Розумного корпусу»', who: 'контролери i3 Atom, сервер і MQTT-брокер, лічильники людей, інфотабло, пульт диспетчера',
      need: function (c) { return c.controllers + n(c, 'server') + n(c, 'console') + n(c, 'counter') + n(c, 'counterDoor') + n(c, 'signage'); }, dhcp: 'резервування за MAC' },
    { id: 30, base: 30, key: 'video', name: 'Відеоспостереження', who: 'IP-камери й відеореєстратор',
      need: function (c) { return n(c, 'camera') + n(c, 'nvr'); }, dhcp: 'статичні адреси' },
    { id: 40, base: 40, key: 'acc',   name: 'Контроль доступу', who: 'контролери доступу, сервер біометрії, турнікети',
      need: function (c) { return c.accCtl + n(c, 'accsrv') + n(c, 'turnstile'); }, dhcp: 'статичні адреси' },
    { id: 50, base: 50, key: 'staff', name: 'Персонал', who: 'ПК, ноутбуки й телефони кафедр і кабінетів, принтери',
      need: function (c) { return Math.round(c.staff * 2.5); }, dhcp: 'DHCP, оренда 8 год' },
    { id: 60, base: 60, key: 'edu',   name: 'Навчальні класи', who: 'ПК комп’ютерних класів, онлайн-дошки',
      need: function (c) { return c.pcs + n(c, 'board'); }, dhcp: 'DHCP, оренда 24 год' },
    { id: 70, base: 64, key: 'wifi',  name: 'Wi-Fi студентів', who: 'телефони й ноутбуки студентів (обмеження 25 Мбіт/с)',
      need: function (c, peak) { return Math.round(peak * SK.netload.A.devPerStudent); }, dhcp: 'DHCP, оренда 2 год' },
    { id: 80, base: 80, key: 'guest', name: 'Гості й заходи', who: 'відвідувачі конференцій і подій, ізольовано від усіх мереж',
      need: function () { return 500; }, dhcp: 'DHCP, оренда 1 год, портал' }
  ];
  function prefixFor(hosts) {
    for (var p = 30; p >= 8; p--) if (Math.pow(2, 32 - p) - 2 - RESERVED >= hosts) return p;
    return 8;
  }
  function peakPeople() {
    var z = SK.netload.sizing(new Date(2026, 11, 1, 12)), mx = 0;
    z.ref.res.series.forEach(function (x) { mx = Math.max(mx, x.people); });
    return mx;
  }
  function ip(o3, o4) { return '10.9.' + o3 + '.' + o4; }
  function plan() {
    var c = counts(), pk = peakPeople();
    return VLANS.map(function (v) {
      var need = v.need(c, pk), p = prefixFor(Math.ceil(need * SPARE)), size = Math.pow(2, 32 - p);
      var blk = Math.max(1, size / 256), start = Math.floor(v.base / blk) * blk;        // третій октет початку, вирівняно
      var last = start + Math.ceil(size / 256) - 1, hosts = size - 2;
      return { id: v.id, key: v.key, name: v.name, who: v.who, dhcp: v.dhcp, need: need, prefix: p, hosts: hosts, free: hosts - RESERVED - need,
        o3: start, o3end: last, net: ip(start, 0) + '/' + p, gw: ip(start, 1),
        range: ip(start, RESERVED) + ' – ' + (size >= 256 ? ip(last, 254) : ip(start, size - 2)), fill: need / (hosts - RESERVED) };
    });
  }
  function overlaps(pl) {
    var bad = [];
    pl.forEach(function (a, i) { pl.forEach(function (b, j) { if (j > i && a.o3 <= b.o3end && b.o3 <= a.o3end) bad.push(a.id + '/' + b.id); }); });
    return bad;
  }
  /* VLAN пристрою (для картки пристрою й перевірок) */
  var KIND_VLAN = { gateway: 10, core: 10, pcsw: 10, wifi: 10, wifiHd: 10, modem5g: 10,
    server: 20, console: 20, counter: 20, counterDoor: 20, signage: 20,
    camera: 30, nvr: 30, accsrv: 40, turnstile: 40, board: 60 };
  function vlanOf(kind) { return KIND_VLAN[kind] || null; }

  /* Статичні адреси інфраструктури */
  function statics() {
    var pl = plan(), by = {}; pl.forEach(function (v) { by[v.key] = v; });
    var m = by.mgmt.o3, a = by.auto.o3, vd = by.video.o3, ac = by.acc.o3, out = [];
    out.push(['Шлюз UniFi Gateway Enterprise', 'кожен VLAN', '10.9.<VLAN>.1', 'шлюз за замовчуванням, DHCP, міжмережевий екран']);
    out.push(['Ядро Hi-Capacity Aggregation', 'VLAN 10', ip(m, 2), 'керування']);
    REG.cabinets.forEach(function (cb, i) {
      var sw = SK.wiring.instances(cb.id).filter(function (x) { return /PoE/.test(x.model); });
      if (sw.length) out.push(['Комутатори шафи ' + cb.id + ' (' + sw.length + ' шт.)', 'VLAN 10', ip(m, 20 + i * 4) + (sw.length > 1 ? ' – .' + (20 + i * 4 + sw.length - 1) : ''), 'керування']);
    });
    out.push(['Комутатори комп’ютерних класів', 'VLAN 10', ip(m, 80) + ' – .' + (80 + (counts().kind.pcsw || 1) - 1), 'керування']);
    out.push(['Модеми UniFi 5G Max (Київстар, Vodafone)', 'VLAN 10', ip(m, 90) + ', .91', 'WAN 3 і WAN 4 шлюзу']);
    out.push(['Точки Wi-Fi', 'VLAN 10', 'з ' + ip(m, 100), 'резервування DHCP за MAC']);
    out.push(['Сервер «Розумного корпусу», MQTT-брокер', 'VLAN 20', ip(a, 10), 'порт MQTT 8883 (TLS)']);
    out.push(['Пульт диспетчера А-001', 'VLAN 20', ip(a, 11), '']);
    out.push(['Контролери i3 Atom', 'VLAN 20', 'з ' + ip(a, 32), 'резервування DHCP за MAC']);
    out.push(['Відеореєстратор Hikvision', 'VLAN 30', ip(vd, 10), 'камери — з ' + ip(vd, 32)]);
    out.push(['Сервер доступу (біометрія)', 'VLAN 40', ip(ac, 10), 'контролери — з ' + ip(ac, 32)]);
    return out;
  }

  /* Що куди дозволено (коротко; детальну матрицю правил вирішено не робити на цьому етапі) */
  var ISOLATION = [
    'Автоматика (20), відео (30) і доступ (40) не мають виходу в Інтернет; сервер корпусу виходить лише на сервіси моніторингу й оновлень.',
    'Студентський Wi-Fi (70) і гості (80) бачать лише Інтернет; між клієнтами — ізоляція на точках доступу.',
    'Персонал (50) і класи (60) — Інтернет і внутрішні сервіси ЧНУ; до автоматики, відео й доступу доступу немає.',
    'Керування мережею (10) — лише з пульта диспетчера й серверної.'
  ];

  /* ---------- Надійність ---------- */
  function kOf(mtbf, mttr) { return mtbf / (mtbf + mttr); }
  function down(k) { var h = (1 - k) * 8760; return { h: h, min: h * 60 }; }
  function reliability() {
    var p = P(), K1 = p.k1 / 100, K2 = p.k2 / 100, Kl = p.klte / 100;
    var Kgw = kOf(p.mtbfGw, p.mttr), Kcore = kOf(p.mtbfCore, p.mttr), Ksw = kOf(p.mtbfSw, p.mttr), chain = Kgw * Kcore;
    var fiber = 1 - (1 - K1) * (1 - K2), any = 1 - (1 - K1) * (1 - K2) * Math.pow(1 - Kl, 2);
    var lv = [
      { id: 'full', name: 'Уся смуга 3 Гбіт/с (усі класи трафіку)', via: 'лише ввід 1', kch: K1 },
      { id: 'edu', name: 'Навчання й персонал (класи 1–2) повністю', via: 'ввід 1 або ввід 2', kch: fiber },
      { id: 'sys', name: 'Система корпусу (клас 1)', via: 'будь-який з 4 каналів', kch: any }
    ].map(function (x) {
      var k = x.kch * chain, ku = k * Ksw;
      return { id: x.id, name: x.name, via: x.via, kch: x.kch, k: k, kUser: ku, down: down(k), downUser: down(ku) };
    });
    return { p: p, K1: K1, K2: K2, Kl: Kl, Kgw: Kgw, Kcore: Kcore, Ksw: Ksw, chain: chain, levels: lv,
      single: { k: K1 * chain, down: down(K1 * chain) } };
  }

  /* ---------- Кошторис ---------- */
  var SRC = {
    ui: 'https://store.ui.com/us/en',
    uxg: 'https://store.ui.com/us/en/products/uxg-enterprise',
    agg: 'https://store.ui.com/us/en/products/usw-pro-aggregation',
    sw24: 'https://store.ui.com/us/ja/products/usw-pro-max-24-poe',
    sw48: 'https://store.ui.com/us/en/products/usw-pro-max-48',
    u7: 'https://store.ui.com/products/u7-pro',
    u7max: 'https://store.ui.com/products/u7-pro-max',
    u5g: 'https://store.ui.com/us/en/products/u5g-max?a_aid=nascompares',
    nvr: 'https://www.panacompu.com/panama/en/product-information/hikvision-ds-7732-nxi-k-4-nvr-system-32-channels-4-k-up-to-10-tb-hdmi-vga',
    cam: 'https://vencon.ua/ua/products/hikvision-ds-2cd2143g2-i-2-8mm',
    utp: 'https://prom.ua/Kabel-utp-cat-6.html',
    rate: 'https://thepage.ua/ua/currency/2026-11-07/amp',
    isp: 'https://utels.ua/for-business/internet'
  };
  function cost() {
    var p = P(), c = counts(), W = SK.wiring.cables(), z = SK.netload.sizing(new Date(2026, 11, 1, 12));
    var usd = function (v) { return v * p.usd * p.imp; };
    var utpM = Math.round(W['UTP cat.6'] || 0), omM = Math.round(W['Оптика OM3, 10GBASE-SR'] || 0);
    var nSfp = (REG.cabinets.length + n(c, 'pcsw')) * 2;
    var items = [
      { g: 'Обладнання', name: 'Шлюз UniFi Gateway Enterprise (UXG-Enterprise)', q: n(c, 'gateway'), u: usd(1999), src: SRC.uxg, how: '$1 999' },
      { g: 'Обладнання', name: 'Ядро UniFi Hi-Capacity Aggregation', q: n(c, 'core'), u: usd(899), src: SRC.agg, how: '$899' },
      { g: 'Обладнання', name: 'PoE-комутатори шаф UniFi Pro Max 24 PoE', q: c.poeSw, u: usd(799), src: SRC.sw24, how: '$799' },
      { g: 'Обладнання', name: 'Комутатори комп’ютерних класів UniFi Pro Max 48', q: n(c, 'pcsw'), u: usd(649), src: SRC.sw48, how: '$649' },
      { g: 'Обладнання', name: 'Точки Wi-Fi 7 UniFi U7 Pro', q: n(c, 'wifi'), u: usd(189), src: SRC.u7, how: '$189' },
      { g: 'Обладнання', name: 'Точки Wi-Fi 7 UniFi U7 Pro Max', q: n(c, 'wifiHd'), u: usd(279), src: SRC.u7max, how: '$279' },
      { g: 'Обладнання', name: 'Модеми UniFi 5G Max', q: n(c, 'modem5g'), u: usd(399), src: SRC.u5g, how: '$399' },
      { g: 'Обладнання', name: 'Модулі SFP+ 10G багатомодові (аплінки шаф і класів, по 2 на лінію)', q: nSfp, u: usd(20), src: SRC.agg, how: '$20' },
      { g: 'Обладнання', name: 'Модулі SFP+ 10G одномодові (оптичні вводи на шлюзі)', q: 2, u: usd(86), src: SRC.agg, how: '$86' },
      { g: 'Обладнання', cat: 'video', name: 'Відеореєстратор Hikvision DS-7732NXI-K4', q: n(c, 'nvr'), u: usd(318.73), src: SRC.nvr, how: '$318,73' },
      { g: 'Обладнання', cat: 'video', name: 'Жорсткі диски для відеореєстратора, 8 ТБ', q: 4, u: 9000, src: null, how: 'оцінка' },
      { g: 'Обладнання', cat: 'video', name: 'IP-камери Hikvision DS-2CD2143G2-I, 4 Мп', q: n(c, 'camera'), u: 5927, src: SRC.cam, how: '5 927 грн' },
      { g: 'Кабель', cat: 'cable', name: 'Кабель U/UTP cat.6, мідь, LSZH (бухта 305 м), за трасами: ' + utpM + ' м', q: Math.ceil(utpM / 305), u: 10801, src: SRC.utp, how: '10 801 грн / 305 м' },
      { g: 'Кабель', cat: 'cable', name: 'Оптика OM3 (аплінки шаф), за трасами: ' + omM + ' м', q: omM, u: 25, src: null, how: 'оцінка, грн/м' }
    ];
    items.forEach(function (x) { x.sum = x.q * x.u; });
    var eqSum = items.reduce(function (a, x) { return a + x.sum; }, 0);
    var mount = eqSum * p.mount / 100, capex = eqSum + mount;
    var opex = [
      { name: 'Ввід 1 · Vega Telecom, ' + z.main / 1000 + ' Гбіт/с', m: z.main / 1000 * p.isp1Gb, how: p.isp1Gb + ' грн за Гбіт/с' },
      { name: 'Ввід 2 · Датагруп-Volia, ' + z.second / 1000 + ' Гбіт/с', m: z.second / 1000 * p.isp2Gb, how: p.isp2Gb + ' грн за Гбіт/с' },
      { name: 'SIM для модемів (Київстар, Vodafone)', m: n(c, 'modem5g') * p.sim, how: n(c, 'modem5g') + ' × ' + p.sim + ' грн' }
    ];
    var month = opex.reduce(function (a, x) { return a + x.m; }, 0);
    return { p: p, items: items, equipment: eqSum, mount: mount, capex: capex, opex: opex, month: month, year: month * 12,
      firstYear: capex + month * 12, utpM: utpM, omM: omM, SRC: SRC };
  }

  return { DEF: DEF, params: P, set: set, reset: reset, counts: counts, VLANS: VLANS, plan: plan, overlaps: overlaps, prefixFor: prefixFor,
    vlanOf: vlanOf, statics: statics, ISOLATION: ISOLATION, reliability: reliability, kOf: kOf, cost: cost };
})();
