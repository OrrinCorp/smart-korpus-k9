/* Мережеве навантаження корпусу (інфокомунікаційна частина проєкту).
 *
 * Трафік корпусу в Інтернет (вхідний DL і вихідний UL, Мбіт/с) з кроком 5 хв — шарами, як
 * енергоспоживання в devpower.js. Основа — реальний розклад і симуляція присутності
 * (js/core/schedule.js): хто де сидить, яка пара йде, скільки людей у коридорах на перерві.
 *
 * Шари (класи QoS у дужках — порядок обслуговування на резервному каналі):
 *   system (1) — «Розумний корпус»: віддалений моніторинг, сповіщення, сервіс, оновлення контролерів.
 *                Телеметрія датчиків (MQTT) і відео камер у Інтернет НЕ виходять — брокер і
 *                відеореєстратор у серверній (див. LAN нижче).
 *   teach (2)  — трансляції / запис УСІХ пар з онлайн-дошок у хмару (Google Meet / Teams).
 *   pcs (2)    — комп'ютерні класи під час занять.
 *   staff (2)  — кабінети й кафедри: хмари, пошта, відеозв'язок.
 *   wifi (3)   — Wi-Fi студентів (обмеження 25 Мбіт/с на користувача, персонал — 100).
 *   bg (4)     — фонові: оновлення ПЗ ПК увечері, резервна копія сервера вночі (можна відкласти).
 *
 * Канали: основна оптика (провайдер 1), друга оптика іншого провайдера іншою трасою,
 * 2 модеми 5G/4G різних операторів (у Чернівцях поки 4G — пілот 5G лише в кількох містах).
 * Ширина каналу = пік доби × запас 30 %, округлено до тарифної сітки провайдерів.
 */
SK.netload = (function () {
  var B = SK.building, U = SK.util, S = SK.schedule, REG = SK.devicesI3;
  var STEP = 5;

  var LAYERS = [
    { id: 'bg',     cls: 4, name: 'Фонові: оновлення ПЗ, резервні копії', short: 'Фонові', css: '#6c7f8f' },
    { id: 'system', cls: 1, name: 'Система «Розумний корпус»: моніторинг, сповіщення, сервіс', short: 'Система', css: '#3ecf8e' },
    { id: 'staff',  cls: 2, name: 'Кабінети й кафедри: хмари, пошта, відеозв’язок', short: 'Персонал', css: '#4fa3e0' },
    { id: 'pcs',    cls: 2, name: 'Комп’ютерні класи під час занять', short: 'ПК класів', css: '#9b8cff' },
    { id: 'teach',  cls: 2, name: 'Трансляції й запис пар з онлайн-дошок', short: 'Трансляції', css: '#f472b6' },
    { id: 'wifi',   cls: 3, name: 'Wi-Fi студентів', short: 'Wi-Fi студентів', css: '#f2c94c' }
  ];
  var CLASSES = {
    1: { name: 'Критичні: система корпусу, безпека, доступ', short: 'Критичні' },
    2: { name: 'Навчання й персонал', short: 'Навчання й персонал' },
    3: { name: 'Wi-Fi студентів', short: 'Wi-Fi студентів' },
    4: { name: 'Фонові (відкладаються)', short: 'Фонові' }
  };

  /* ---------- Припущення моделі (усі — в одному місці, показуються в розділі) ---------- */
  var A = {
    devPerStudent: 1.5,      // пристроїв на студента (телефон + ноутбук у частини)
    lessonActive: 0.20, lessonDL: 2.5, lessonUL: 0.4,     // на парі: 20 % пристроїв активні, Мбіт/с на активний
    breakActive: 0.45, breakDL: 3.0, breakUL: 0.5,        // у коридорах на перерві: 45 % активні (соцмережі, відео)
    compRoomActive: 0.08,    // у комп'ютерному класі власні пристрої студентів майже не працюють
    streamUL: 3.6, streamDL: 4.0,   // Google Meet: 1080p — до 3,6 Мбіт/с вихідний; групова зустріч — до 4,0 вхідний
    pcDL: 1.5, pcUL: 0.3,           // ПК класу під час заняття: хмарні IDE, Moodle, документи
    staffPerOffice: 1.5, staffDL: 1.2, staffUL: 0.35,
    callShare: 0.10, callDL: 1.3, callUL: 1.0,   // Google Meet, середнє на учасника у великих організаціях
    sysDL: 2, sysUL: 3,
    updDailyGB: 40,          // оновлення ПЗ ПК класів і кабінетів, ГБ за вечір (18:30–23:30)
    backupGB: 6,             // резервна копія сервера «Розумного корпусу» в хмару, ГБ (01:00–03:00)
    studentCap: 25, staffCap: 100,
    headroom: 1.3,           // запас на сплески й зростання
    camMbps: 4,              // камера 4 Мп, H.265+, основний потік — лише в LAN до відеореєстратора
    lteDL: 80, lteUL: 25,    // реальна швидкість одного модема в 4G під навантаженням (оцінка); паспорт — до 1,6 Гбіт/с / 210 Мбіт/с
    apTarget: 120            // клієнтів на точку доступу для комфортної роботи (паспорт — 300+)
  };
  var TIERS = [100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000];
  function tier(mbps) { for (var i = 0; i < TIERS.length; i++) if (TIERS[i] >= mbps) return TIERS[i]; return Math.ceil(mbps / 1000) * 1000; }

  /* ---------- Статичні дані корпусу ---------- */
  var bookable = B.bookableRooms();
  var offices = B.rooms.filter(function (r) { return /^(office|admin|library|security)$/.test(r.type); });
  var staffN = Math.round(offices.length * A.staffPerOffice + 6);
  var boards = {}, apOf = {};
  REG.devices.forEach(function (d) {
    if (d.kind === 'board' && d.room) boards[d.room] = true;
    if ((d.kind === 'wifi' || d.kind === 'wifiHd') && d.room) (apOf[d.room] = apOf[d.room] || []).push(d);
  });
  function staffPresence(m, dow) {
    if (dow === 7) return 0;
    if (dow === 6) return m >= 600 && m < 900 ? 0.1 : 0;
    if (m < 450 || m >= 1110) return 0;
    if (m < 540) return (m - 450) / 90;
    if (m >= 750 && m < 810) return 0.8;          // обідня перерва
    if (m >= 1020) return Math.max(0, (1110 - m) / 90);
    return 1;
  }

  /* ---------- Розрахунок доби ---------- */
  var cache = {};
  function day(date) {
    var key = U.dateKey(date) + '|' + (SK.store.state.scheduleImport ? SK.store.state.scheduleImport.at : 0) + '|' + SK.store.state.bookings.length;
    if (cache[key]) return cache[key];
    var base = new Date(date.getFullYear(), date.getMonth(), date.getDate()), dow = U.dow(base), N = 1440 / STEP;
    var roomPpl = new Float64Array(N), per = [];
    /* 1-й прохід: люди в аудиторіях (лічильники) і стан пар */
    var segsOf = {};
    bookable.forEach(function (r) { segsOf[r.id] = S.occupancy(r.id, base); });
    for (var i = 0; i < N; i++) {
      var t = i * STEP, d = new Date(base); d.setHours(0, t, 0, 0);
      var rows = [], tot = 0;
      bookable.forEach(function (r) {
        var segs = segsOf[r.id]; if (!segs.length) return;
        var p = S.peopleAt(r.id, d); if (!p) return;
        var cur = segs.filter(function (s) { return t >= s.s && t < s.e; })[0];
        rows.push({ r: r, p: p, lesson: cur && (cur.kind === 'lesson' || cur.kind === 'event') ? cur : null });
        tot += p;
      });
      roomPpl[i] = tot; per.push(rows);
    }
    /* 2-й прохід: шари трафіку */
    var ser = [], lanPeak = {}, apPeak = {};
    for (i = 0; i < N; i++) {
      t = i * STEP;
      var dl = {}, ul = {};
      LAYERS.forEach(function (L) { dl[L.id] = 0; ul[L.id] = 0; });
      /* студенти в будівлі: максимум у вікні ±20 хв (ті, хто між парами, — у коридорах) */
      var inB = roomPpl[i];
      for (var k = -4; k <= 4; k++) { var j = i + k; if (j >= 0 && j < N) inB = Math.max(inB, roomPpl[j]); }
      var corridor = Math.max(0, inB - roomPpl[i]);
      var lan = {};
      per[i].forEach(function (x) {
        var r = x.r, comp = r.type === 'computer', stud = Math.max(0, x.p - (x.lesson ? 1 : 0));
        var act = x.lesson ? (comp ? A.compRoomActive : A.lessonActive) : A.breakActive;
        var wd = stud * A.devPerStudent * act * (x.lesson ? A.lessonDL : A.breakDL), wu = stud * A.devPerStudent * act * (x.lesson ? A.lessonUL : A.breakUL);
        dl.wifi += wd; ul.wifi += wu;
        var cab = 'ЩА-' + (r.block === 'A' ? 'А' : 'Б') + r.floor, ld = wd + wu;
        if (x.lesson && boards[r.id] && x.lesson.kind === 'lesson') { dl.teach += A.streamDL; ul.teach += A.streamUL; ld += A.streamDL + A.streamUL; }
        if (x.lesson && comp) { var pcs = Math.min(r.pcs || 0, stud); dl.pcs += pcs * A.pcDL; ul.pcs += pcs * A.pcUL; }
        lan[cab] = (lan[cab] || 0) + ld;
        if (apOf[r.id]) { var cl = x.p * A.devPerStudent / apOf[r.id].length; if (!apPeak[r.id] || cl > apPeak[r.id].c) apPeak[r.id] = { c: Math.round(cl), t: t }; }
      });
      dl.wifi += corridor * A.devPerStudent * A.breakActive * A.breakDL;
      ul.wifi += corridor * A.devPerStudent * A.breakActive * A.breakUL;
      var sp = staffPresence(t, dow) * staffN;
      dl.staff = sp * (A.staffDL + A.callShare * A.callDL); ul.staff = sp * (A.staffUL + A.callShare * A.callUL);
      dl.system = A.sysDL; ul.system = A.sysUL;
      if (t >= 1110 && t < 1410 && dow <= 5) dl.bg += A.updDailyGB * 8000 / (300 * 60);
      if (t >= 60 && t < 180) ul.bg += A.backupGB * 8000 / (120 * 60);
      var sDL = 0, sUL = 0;
      LAYERS.forEach(function (L) { dl[L.id] = Math.round(dl[L.id] * 10) / 10; ul[L.id] = Math.round(ul[L.id] * 10) / 10; sDL += dl[L.id]; sUL += ul[L.id]; });
      Object.keys(lan).forEach(function (c) { if (!lanPeak[c] || lan[c] > lanPeak[c].mbps) lanPeak[c] = { mbps: lan[c], t: t }; });
      ser.push({ t: t, dl: dl, ul: ul, totalDL: sDL, totalUL: sUL, people: Math.round(inB), corridor: Math.round(corridor), staff: Math.round(sp) });
    }
    var res = { date: base, series: ser, lanPeak: lanPeak, apPeak: apPeak };
    if (Object.keys(cache).length > 20) cache = {};
    cache[key] = res;
    return res;
  }

  /* Точки для графіка (формат SK.charts.stack: {t, total, layers}) */
  function points(dayRes, dir) {
    return dayRes.series.map(function (x) { return { t: x.t, total: dir === 'ul' ? x.totalUL : x.totalDL, layers: dir === 'ul' ? x.ul : x.dl }; });
  }
  function peak(pts) { var pk = null; pts.forEach(function (p) { if (!pk || p.total > pk.total) pk = p; }); return pk; }
  function volumeGB(pts) { return pts.reduce(function (a, p) { return a + p.total * STEP * 60 / 8000; }, 0); }

  /* ---------- Канали й сценарії ---------- */
  /* Найнавантаженіший робочий день тижня, що містить date — для підбору каналу */
  var refCache = {};
  function reference(date) {
    var mon = new Date(date.getFullYear(), date.getMonth(), date.getDate()); mon.setDate(mon.getDate() - (U.dow(mon) - 1));
    var key = U.dateKey(mon);
    if (refCache[key]) return refCache[key];
    var best = null;
    for (var k = 0; k < 5; k++) {
      var d = new Date(mon); d.setDate(mon.getDate() + k);
      var r = day(d), pd = peak(points(r, 'dl')), pu = peak(points(r, 'ul'));
      if (!best || pd.total > best.dl.total) best = { date: d, dl: pd, ul: pu, res: r };
    }
    best.ulMax = 0;
    for (k = 0; k < 5; k++) { var d2 = new Date(mon); d2.setDate(mon.getDate() + k); best.ulMax = Math.max(best.ulMax, peak(points(day(d2), 'ul')).total); }
    return (refCache[key] = best);
  }
  function clsDemand(x, dir) {
    var o = { 1: 0, 2: 0, 3: 0, 4: 0 }, L = dir === 'ul' ? x.ul : x.dl;
    LAYERS.forEach(function (l) { o[l.cls] += L[l.id]; });
    return o;
  }
  /* Рекомендовані ширини: основний (усе × запас), другий ввід (класи 1–2 повністю + половина Wi-Fi) */
  function sizing(date) {
    var ref = reference(date), r = ref.res;
    var pkDL = ref.dl.total, pkUL = ref.ulMax;
    var b2DL = 0, b2UL = 0;
    r.series.forEach(function (x) {
      var cd = clsDemand(x, 'dl'), cu = clsDemand(x, 'ul');
      b2DL = Math.max(b2DL, cd[1] + cd[2] + cd[3] * 0.5); b2UL = Math.max(b2UL, cu[1] + cu[2] + cu[3] * 0.5);
    });
    var main = tier(Math.max(pkDL, pkUL) * A.headroom), second = tier(Math.max(b2DL, b2UL) * 1.2);
    return { ref: ref, peakDL: pkDL, peakUL: pkUL, main: main, second: second, b2DL: b2DL, b2UL: b2UL,
      lte: { dl: 2 * A.lteDL, ul: 2 * A.lteUL } };
  }
  /* Сценарії роботи каналів */
  function scenarios(date) {
    var z = sizing(date);
    return {
      normal: { id: 'normal', name: 'Норма: основна оптика', dl: z.main, ul: z.main, via: 'Vega Telecom (оптика, ввід 1)' },
      isp1: { id: 'isp1', name: 'Обрив вводу 1: друга оптика', dl: z.second, ul: z.second, via: 'Датагруп-Volia (оптика, ввід 2, інша траса)' },
      isp12: { id: 'isp12', name: 'Обрив обох оптичних вводів: 2 × 4G/5G', dl: z.lte.dl, ul: z.lte.ul, via: 'Модеми 5G Max: Київстар + Vodafone (зараз 4G)' }
    };
  }
  /* QoS: строгий пріоритет класів 1 → 4 у межах ширини каналу */
  function serve(dayRes, dir, cap) {
    var out = [], tot = { 1: [0, 0], 2: [0, 0], 3: [0, 0], 4: [0, 0] }, worst = null;
    dayRes.series.forEach(function (x) {
      var L = dir === 'ul' ? x.ul : x.dl, left = cap, layers = {}, total = 0, need = 0;
      [1, 2, 3, 4].forEach(function (c) {
        var ids = LAYERS.filter(function (l) { return l.cls === c; }), dem = ids.reduce(function (a, l) { return a + L[l.id]; }, 0);
        var k = dem > 0 ? Math.min(1, left / dem) : 1;
        ids.forEach(function (l) { layers[l.id] = L[l.id] * k; total += L[l.id] * k; });
        left = Math.max(0, left - dem * k); need += dem;
        tot[c][0] += dem; tot[c][1] += dem * k;
      });
      layers.lost = Math.max(0, need - total);
      if (!worst || layers.lost > worst.lost) worst = { t: x.t, lost: layers.lost, need: need };
      out.push({ t: x.t, total: need, layers: layers });
    });
    var share = {};
    [1, 2, 3, 4].forEach(function (c) { share[c] = tot[c][0] > 0 ? tot[c][1] / tot[c][0] : 1; });
    return { points: out, share: share, worst: worst };
  }

  /* ---------- Локальна мережа: аплінки шаф, PoE, відео, Wi-Fi ---------- */
  var POE_POWERED = { wifi: 1, wifiHd: 1, camera: 1, counter: 1, counterDoor: 1, modem5g: 1 };
  function lan(date) {
    var r = day(date), W = SK.wiring, DP = SK.devpower, out = [];
    REG.cabinets.forEach(function (c) {
      var insts = W.instances(c.id).filter(function (i) { return /PoE/.test(i.model); });
      var cams = REG.devices.filter(function (d) { return d.cabinet === c.id && d.kind === 'camera'; }).length;
      var aps = REG.devices.filter(function (d) { return d.cabinet === c.id && (d.kind === 'wifi' || d.kind === 'wifiHd'); }).length;
      var sw = insts.map(function (i) {
        var poe = i.ports.reduce(function (a, l) { var k = l.device.kind, P = DP.PASSPORT[k]; return a + (POE_POWERED[k] && P ? P.max : 0); }, 0);
        return { id: i.id || i.short, ports: i.ports.length, poeW: Math.round(poe) };
      });
      var lp = r.lanPeak[c.id] || { mbps: 0, t: 0 };
      out.push({ cab: c.id, switches: sw, cams: cams, aps: aps, peakMbps: Math.round(lp.mbps + cams * A.camMbps), peakT: lp.t, uplink: 10000 });
    });
    var nCam = REG.devices.filter(function (d) { return d.kind === 'camera'; }).length;
    var aps = Object.keys(r.apPeak).map(function (id) { return { room: id, clients: r.apPeak[id].c, t: r.apPeak[id].t, n: apOf[id].length, model: apOf[id][0].kind }; })
      .sort(function (a, b) { return b.clients - a.clients; });
    return { cabinets: out, nvr: { cams: nCam, mbps: nCam * A.camMbps, cap: 256 }, aps: aps, budgetW: 400 };
  }

  /* Обладнання мережі, що бере участь у розрахунку */
  function equipment() {
    var c = {};
    REG.devices.forEach(function (d) { c[d.kind] = (c[d.kind] || 0) + 1; });
    var poeSw = 0;
    REG.cabinets.forEach(function (cb) { poeSw += SK.wiring.instances(cb.id).filter(function (i) { return /PoE/.test(i.model); }).length; });
    return { counts: c, poeSwitches: poeSw, staff: staffN, offices: offices.length };
  }

  return { LAYERS: LAYERS, CLASSES: CLASSES, A: A, STEP: STEP, TIERS: TIERS, tier: tier, day: day, points: points, peak: peak,
    volumeGB: volumeGB, reference: reference, sizing: sizing, scenarios: scenarios, serve: serve, lan: lan, equipment: equipment };
})();

/* Стан каналів Інтернету.
 *   state() — імітація аварій провайдерів з розділу «Мережа і зв'язок»: normal | isp1 (обрив вводу 1) | isp12 (обрив обох оптичних вводів);
 *   effective(date) — що реально працює з урахуванням живлення: шлюз і модеми стоять на центральному ДБЖ (коли він розряджений
 *   без мережі й ДГУ — Інтернету немає), а під час довгого відключення світла (понад 3 год) частина базових станцій 4G
 *   вимикається — швидкість модемів падає вдвічі. Оптичні вузли провайдерів мають власне резервне живлення. */
SK.netlink = (function () {
  var NAMES = { isp1: 'Ввід 1 · Vega Telecom', isp2: 'Ввід 2 · Датагруп-Volia', lte: '2 × 4G/5G (Київстар, Vodafone)' };
  function state() { return SK.store.state.netScenario || 'normal'; }
  function set(s) {
    var prev = state(), SEC = SK.security;
    if (s === prev) return;
    SK.store.state.netScenario = s; SK.store.save();
    if (!SEC) return;
    if (s === 'normal') {
      var n = SEC.resolve('isp:1', 'канал відновлено') + SEC.resolve('isp:2', 'канал відновлено');
      SEC.addEvent('net_ok', 'А-002', 'Оптичні вводи відновлено, корпус знову працює через ввід 1 (Vega Telecom).' + (n ? ' Закрито подій: ' + n + '.' : ''), true);
      return;
    }
    if (prev === 'normal') SEC.addEvent('net_down', 'А-002', 'Обрив вводу 1 (Vega Telecom, західна траса): шлюз перемкнув корпус на ввід 2 (Датагруп-Volia, 2 Гбіт/с). Wi-Fi студентів частково обмежено (QoS).', false, 'isp:1');
    if (s === 'isp12') SEC.addEvent('net_down', 'А-002', 'Обрив обох оптичних вводів: корпус працює через 2 модеми 4G (Київстар, Vodafone). Пріоритет — система корпусу й трансляції пар у 720p, Wi-Fi студентів обмежено.', false, 'isp:2');
    if (s === 'isp1' && prev === 'isp12') { SEC.resolve('isp:2', 'ввід 2 відновлено'); SEC.addEvent('net_ok', 'А-002', 'Ввід 2 (Датагруп-Volia) відновлено — корпус знову на оптиці.', true); }
  }
  function effective(date) {
    date = date || SK.store.clock.now();
    var ps = SK.power ? SK.power.state(date) : { grid: true, minutes: 0 }, s = state();
    var z = SK.netload.sizing(date), lteF = !ps.grid && ps.minutes > 180 ? 0.5 : 1;
    var up = { isp1: s === 'normal', isp2: s !== 'isp12', lte: true };
    if (ps.serverDown) return { internet: false, via: null, up: { isp1: false, isp2: false, lte: false }, dl: 0, ul: 0, lteF: lteF, power: true,
      why: 'шлюз, ядро й модеми вимкнено: центральний ДБЖ розряджено (немає мережі й ДГУ)' };
    var via = up.isp1 ? 'isp1' : up.isp2 ? 'isp2' : 'lte';
    var dl = via === 'isp1' ? z.main : via === 'isp2' ? z.second : z.lte.dl * lteF, ul = via === 'isp1' ? z.main : via === 'isp2' ? z.second : z.lte.ul * lteF;
    return { internet: true, via: via, name: NAMES[via], up: up, dl: dl, ul: ul, lteF: lteF, power: !ps.grid,
      why: lteF < 1 ? 'відключення світла понад 3 год: частина базових станцій 4G без живлення, швидкість модемів ≈ 50 %' : '' };
  }
  function onBackup(date) { return state() !== 'normal' || !!(SK.power && SK.power.state(date || SK.store.clock.now()).serverDown); }
  return { state: state, set: set, effective: effective, onBackup: onBackup, NAMES: NAMES };
})();
