/* Кошторис усього проєкту «Розумний корпус К9»: разові витрати (обладнання, кабелі, монтаж) і експлуатація на рік,
 * окупність від заощадженої електроенергії.
 *
 * Кількості — з моделі (реєстр пристроїв, двері, кабельні траси), тому кошторис змінюється разом із проєктом.
 * Ціни: src — сторінка магазину / виробника; позначка «оцінка» — публічної ціни немає, значення типове для класу
 * обладнання, його треба замінити комерційною пропозицією. Валюта цін: uah | usd (магазин США, без ПДВ → × imp) |
 * eur (роздріб ЄС з ПДВ → × impEU). Параметри (курси, націнки, тарифи) — SK.netplan.params(), змінюються в розділі.
 */
SK.budget = (function () {
  var REG = SK.devicesI3, NP = SK.netplan;

  var SRC = {
    atlas: 'https://www.uhs-hardware.com/products/zkteco-atlas460-full-biometric-access-control-panel-with-poe-board-only-4-door',
    fr1500s: 'https://smartcitymall.africa/product/fr1500s-fingerprint-reader/',
    lcm60: 'https://ie.rs-online.com/web/p/led-drivers/7717724',
    qb55c: 'https://www.dateks.lv/en/cenas/lielformata-displeji/1038729-samsung-qb55c',
    vs133: 'https://resource.milesight.com/milesight/iot/document/vs133-p-datasheet-en.pdf',
    lock: 'https://rozetka.com.ua/tyto_ds264194/p223368649/',
    board: 'https://aio.lv/en/product--hikvision-ds-d5b75rbel--12064476',
    vs121: 'https://store.mcci.com/collections/all/products/ai-workplace-occupancy-sensor-vs121-p',
    halo: 'https://www.staples.com/ipvideo-halo-smart-sensor-3c-white-halo-3c/product_IM108JG80',
    somfy: 'https://aio.lv/en/product--somfy-1039409--3661208',
    gen: 'https://220volt.com.ua/ua/generatory/maksimalnaya_moschnost_block__60/',
    ups: 'https://220volt.com.ua/ua/istochniki-besperebojnogo-pitaniya/typearhetekturi_neprerivnogo-dejstviya/?page=3',
    cable15: 'https://vencon.ua/ua/products/zzcm-vvg-p-ng-3x1-5-mm-707234',
    utp: 'https://prom.ua/Kabel-utp-cat-6.html',
    eur: 'https://thepage.ua/ua/currency/2026-11-07/amp',
    kwh: 'https://biz.ligazakon.net/news/243672_nkrekp-zatverdila-nov-prays-kepi-elektroenergya-dlya-bznesu-zmnit-tsnov-orntiri',
    diesel: 'https://kurs.com.ua/novost/1488935-dvi-veliki-merezhi-azs-znizili-cini-na-dizel-monitoring-cin'
  };
  var EST = 'оцінка';

  /* Ціна за одиницю, грн */
  function price(p, v, cur) { return cur === 'usd' ? v * p.usd * p.imp : cur === 'eur' ? v * p.eur * p.impEU : v; }
  function how(v, cur) { return cur === 'usd' ? '$' + SK.util.fmt(v, v % 1 ? 2 : 0) : cur === 'eur' ? SK.util.fmt(v, 2) + ' €' : SK.util.fmt(v, 0) + ' грн'; }

  /* Каталог: kind / model → [група, назва, ціна, валюта, джерело або null (оцінка), примітка] */
  var CTRL = {
    'Atom Krypton + R12': 30000, 'Atom Carbon + R12': 26000, 'Atom Ferrum + R12': 26000, 'Atom Helium + R12': 26000,
    'Atom Hydrogen': 15000, 'Atom Argon': 15000, 'Atom Cobalt': 8000
  };
  var KIND = {
    cabinet:   ['auto', 'Шафа автоматики ЩА (корпус, DIN-рейки, автомати, клеми)', 25000, 'uah', null],
    upscab:    ['auto', 'DIN-ДБЖ 24 В + АКБ 2 × 17 А·год у шафі', 9000, 'uah', null],
    meter:     ['auto', 'Облік електроенергії поверху (датчики струму)', 6000, 'uah', null],
    panel:     ['room', 'Настінна панель сценаріїв i3 Home', 9000, 'uah', null],
    pir:       ['sens', 'PIR-датчик руху', 1200, 'uah', null],
    temp:      ['sens', 'Термодатчик 1-Wire', 250, 'uah', null],
    co2:       ['sens', 'Датчик CO₂ / T / RH (NDIR, Modbus)', 9000, 'uah', null],
    leak:      ['sens', 'Датчик протікання', 900, 'uah', null],
    door:      ['sens', 'Геркон дверей', 200, 'uah', null],
    pm:        ['sens', 'Датчик PM2.5 / диму (Modbus)', 6000, 'uah', null],
    vape:      ['sens', 'Детектор диму / вейпу HALO Smart Sensor 3C', 713.99, 'usd', 'halo'],
    counter:   ['sens', 'Лічильник людей Milesight VS121-P (PoE)', 346, 'usd', 'vs121'],
    counterDoor: ['sens', 'Лічильник проходів Milesight VS133-P (ToF, PoE)', 550, 'usd', null],
    light:     ['room', 'LED-драйвер 0–10 В для групи світла', 63.95, 'eur', 'lcm60'],
    hvac:      ['room', 'Інтерфейс керування фанкойлом / припливом (0–10 В)', 1500, 'uah', null],
    blinds:    ['room', 'Електропривод жалюзі (комплект)', 193.49, 'eur', 'somfy'],
    sockets:   ['room', 'Керована розеткова група (контактор, автомат)', 1800, 'uah', null],
    exhaust:   ['room', 'Витяжний вентилятор кімнати для куріння (0–10 В)', 5000, 'uah', null],
    finger:    ['acc', 'Біометричний зчитувач ZKTeco FR1500S (OSDP)', 89.92, 'usd', 'fr1500s'],
    turnstile: ['acc', 'Турнікет-трипод із зчитувачем', 120000, 'uah', null],
    accsrv:    ['acc', 'Сервер доступу (біометрія)', 60000, 'uah', null],
    board:     ['edu', 'Інтерактивна панель 75″ (онлайн-дошка)', 1705.99, 'eur', 'board'],
    signage:   ['edu', 'Інфотабло розкладу 55″ (плеєр вбудований)', 693.32, 'eur', 'qb55c'],
    server:    ['srv', 'Сервер «Розумного корпусу» + MQTT-брокер', 180000, 'uah', null],
    console:   ['srv', 'Робоче місце диспетчера (2 × 55″ + ПК)', 150000, 'uah', null],
    gen:       ['pwr', 'ДГУ 60 кВА в кожусі з автозапуском (Aksa APD-75A)', 2492600, 'uah', 'gen'],
    upsc:      ['pwr', 'Центральний онлайн-ДБЖ 20 кВА (Ever Powerline Green 20-33)', 345600, 'uah', 'ups'],
    ats:       ['pwr', 'АВР і доопрацювання ГРЩ', 150000, 'uah', null],
    parking:   ['terr', 'Шлюз датчиків паркомісць', 30000, 'uah', null],
    bench:     ['terr', 'Розумна лавка (USB, підсвітка)', 35000, 'uah', null],
    pole:      ['terr', 'Вуличний світильник з PIR', 18000, 'uah', null]
  };
  var CABLE = {   // грн/м
    'NYM 3×1,5': [58, 'cable15'], 'NYM 3×2,5': [85, null], 'ВВГнг-LS 3×4': [140, null], 'КСПВ 4×0,5': [14, null], 'КСПВ 2×0,5 (ТС)': [9, null],
    'ШВВП 2×0,75': [22, null], 'КВВГЭ 4×0,75': [48, null], 'UTP cat.5e (1-Wire)': [22, null], 'КИПЭВ 2×2×0,6 (RS-485 + 24 В)': [50, null],
    'UTP cat.6 (OSDP)': [35.4, 'utp']
  };
  var GROUPS = {
    auto: 'Автоматика i3 (контролери, шафи)', sens: 'Датчики', room: 'Керування приміщеннями', acc: 'Доступ за відбитками',
    edu: 'Навчання й інформування', video: 'Відеоспостереження', net: 'Мережа і зв’язок', srv: 'Сервер і диспетчерська',
    pwr: 'Резервне живлення', terr: 'Територія', cable: 'Кабелі й оптика (за трасами)'
  };

  /* Назва позиції + модель з єдиного реєстру (без повтору, якщо модель уже в назві) */
  function modelName(name, k) {
    var o = SK.models.of(k), m = o && o.m; if (!m || o.ex) return name;
    if (k === 'finger') return name;                       // замок — окремою позицією (Tyto LM-280-LED)
    var base = name.replace(/\s*\([^)]*\)\s*$/, '');
    return name.indexOf(m) >= 0 ? name : base + ' — ' + m;
  }
  function capex() {
    var p = NP.params(), c = NP.counts(), items = [];
    function add(g, name, q, v, cur, src, unit) {
      if (!q) return;
      var u = price(p, v, cur);
      items.push({ g: g, name: name, q: q, unit: unit || 'шт.', u: u, sum: q * u, how: how(v, cur) + (unit === 'м' ? '/м' : ''), src: src ? SRC[src] : null, est: !src });
    }
    Object.keys(CTRL).forEach(function (m) { add('auto', 'Контролер i3 Engineering ' + m, c.models[m] || 0, CTRL[m], 'uah', null); });
    Object.keys(KIND).forEach(function (k) { var x = KIND[k]; add(x[0], modelName(x[1], k), c.kind[k] || 0, x[2], x[3], x[4]); });
    add('acc', 'Контролер доступу ZKTeco Atlas-460 (4 двері, 8 зчитувачів OSDP)', c.accCtl, 794.44, 'usd', 'atlas');
    add('acc', 'Електромагнітний замок 280 кг (Tyto LM-280-LED)', SK.security.doors.filter(function (d) { return d.id !== 'D-MAIN'; }).length, 845, 'uah', 'lock');
    /* мережа, відео, UTP і OM3 — з кошторису мережі (SK.netplan), щоб не дублювати */
    NP.cost().items.forEach(function (x) {
      items.push({ g: x.cat || 'net', name: x.name, q: x.q, unit: 'шт.', u: x.u, sum: x.sum, how: x.how, src: x.src, est: !x.src });
    });
    var W = SK.wiring.cables();
    Object.keys(CABLE).forEach(function (k) { if (W[k]) add('cable', 'Кабель ' + k, Math.round(W[k]), CABLE[k][0], 'uah', CABLE[k][1], 'м'); });
    var order = Object.keys(GROUPS), groups = order.map(function (g) {
      var its = items.filter(function (x) { return x.g === g; });
      return { id: g, name: GROUPS[g], items: its, sum: its.reduce(function (a, x) { return a + x.sum; }, 0) };
    }).filter(function (g) { return g.items.length; });
    var equip = groups.reduce(function (a, g) { return a + g.sum; }, 0);
    var est = items.filter(function (x) { return x.est; }).reduce(function (a, x) { return a + x.sum; }, 0);
    var mount = equip * p.mount / 100;
    return { p: p, groups: groups, items: items, equipment: equip, estShare: est / equip, mount: mount, total: equip + mount };
  }

  /* Енергія обладнання системи за рік (шар «Система»: контролери, шафи, мережа, сервер, датчики) */
  var memo = {};
  function key() { var st = SK.store.state; return JSON.stringify(st.settings.automation) + '|' + JSON.stringify(st.scenarioCfg || 0).length; }
  function systemKwhYear() {
    var k = 'sys' + key(); if (memo[k] != null) return memo[k];
    var DP = SK.devpower, d = DP.day(new Date(2026, 11, 1, 12)), sum = 0;
    d.vals.forEach(function (v) { DP.entries.forEach(function (e) { if (e.dev && DP.layerOf(e.dev.kind) === 'system') sum += v[e.i] * DP.STEP / 60 / 1000; }); });
    return (memo[k] = sum * 365);
  }
  /* Заощадження від автоматики: середній тиждень × 52 × 0,85 (канікули й свята) */
  function savingsKwhYear() {
    var k = 'sav' + key(); if (memo[k]) return memo[k];
    var w = SK.energy.week(new Date(2026, 11, 6, 23, 30)), saved = 0, used = 0;
    w.forEach(function (x) { saved += Math.max(0, x.kwhBase - x.kwh); used += x.kwh; });
    return (memo[k] = { saved: saved * 52 * 0.85, used: used * 52 * 0.85, week: saved });
  }

  function opex(cap) {
    var p = NP.params(), z = SK.netload.sizing(new Date(2026, 11, 1, 12)), c = NP.counts();
    cap = cap || capex();
    var sysKwh = systemKwhYear();
    var upsBat = 250000, cabBat = 2 * 2500 * (c.kind.upscab || 0);
    var fuelL = (52 * 0.25 + p.outH) * 9;               // ≈ 9 л/год при навантаженні 50 % (ДГУ 60 кВА)
    var rows = [
      { name: 'Ввід 1 · Vega Telecom, ' + z.main / 1000 + ' Гбіт/с', y: z.main / 1000 * p.isp1Gb * 12, how: p.isp1Gb + ' грн/міс за Гбіт/с', est: true },
      { name: 'Ввід 2 · Датагруп-Volia, ' + z.second / 1000 + ' Гбіт/с', y: z.second / 1000 * p.isp2Gb * 12, how: p.isp2Gb + ' грн/міс за Гбіт/с', est: true },
      { name: 'SIM для 2 модемів (Київстар, Vodafone)', y: (c.kind.modem5g || 0) * p.sim * 12, how: p.sim + ' грн/міс', est: true },
      { name: 'Електроенергія обладнання системи', y: sysKwh * p.kwh, how: SK.util.fmt(Math.round(sysKwh), 0) + ' кВт·год × ' + p.kwh + ' грн', src: SRC.kwh },
      { name: 'Паливо ДГУ: щотижневий тест + ' + p.outH + ' год відключень', y: fuelL * p.diesel, how: SK.util.fmt(Math.round(fuelL), 0) + ' л × ' + p.diesel + ' грн', src: SRC.diesel },
      { name: 'Заміна АКБ центрального ДБЖ (раз на 5 років)', y: upsBat / 5, how: '250 000 грн / 5', est: true },
      { name: 'Заміна АКБ у шафах ЩА (раз на 4 роки)', y: cabBat / 4, how: (c.kind.upscab || 0) + ' шаф × 2 АКБ × 2 500 грн / 4', est: true },
      { name: 'Сервісне обслуговування обладнання', y: cap.equipment * p.maint / 100, how: p.maint + ' % вартості обладнання', est: true }
    ];
    return { rows: rows, year: rows.reduce(function (a, r) { return a + r.y; }, 0), sysKwh: sysKwh };
  }

  function payback() {
    var cap = capex(), op = opex(cap), p = cap.p, sv = savingsKwhYear();
    var save = sv.saved * p.kwh;
    var energyOp = op.rows[3].y;                       // власне споживання системи «з’їдає» частину економії
    var net = save - energyOp;
    return { capex: cap.total, opexYear: op.year, savedKwh: sv.saved, savedWeekKwh: sv.week, savedUAH: save, netUAH: net,
      years: net > 0 ? cap.total / net : null };
  }

  return { SRC: SRC, GROUPS: GROUPS, capex: capex, opex: opex, payback: payback, systemKwhYear: systemKwhYear, savingsKwhYear: savingsKwhYear };
})();
