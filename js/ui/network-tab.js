/* Розділ «Зв'язок → Мережа і зв'язок»: потреба корпусу в каналі Інтернету (Гбіт/с) з добовим
 * графіком шарами й піком (як «Енергія»), канали й резервування (друга оптика, 2 × 5G/4G),
 * QoS на резерві, провайдери, локальна мережа (аплінки шаф, PoE, відео, Wi-Fi). Модель — js/core/netload.js. */
SK.netTab = (function () {
  var U = SK.util, B = SK.building, N = SK.netload, DEV = SK.devicesI3, SEC = SK.security, esc = U.esc, $ = U.$;
  var st = { date: '', dir: 'dl', view: 'demand' };
  function D() { return SK.dashboard; }
  function M(v) {
    if (v >= 1000) { var g = v / 1000; return U.fmt(g, Math.abs(g - Math.round(g)) < 0.005 ? 0 : 2) + ' Гбіт/с'; }
    return U.fmt(v, v < 10 ? 1 : 0) + ' Мбіт/с';
  }
  function pct(x) { return Math.round(x * 100) + ' %'; }

  /* Провайдери м. Чернівці (оптика для бізнесу). Наявність послуги за адресою корпусу й незалежність трас
     треба підтвердити технічними умовами провайдерів. */
  var PROVIDERS = [
    { name: 'Vega Telecom', role: 'Основний (ввід 1)', what: 'Виділена лінія для бізнесу: від 1 до 1000 Мбіт/с, індивідуальні канали до 10 Гбіт/с; моніторинг 24/7; учасник UA-IX, DTEL-IX, AMS-IX, DE-CIX', url: 'https://vega.ua/eng/for_office/meganet' },
    { name: 'Київстар Бізнес', role: 'Резервний (ввід 2)', what: 'Національний оператор із власною магістраллю (незалежна від міського провайдера інфраструктура); захист від DDoS для бізнес-клієнтів; також оператор SIM для модема 5G/4G', url: 'https://zaxid.net/kiyivstar_biznes_proponuye_kliyentam_poslugu_zahistu_vid_ddos_atak_n1517622' },
    { name: 'Укртелеком', role: 'Альтернатива для вводу 2', what: 'Національний оператор, офіс у Чернівцях на вул. Університетській (поруч з університетом)', url: 'https://bankchart.com.ua/spravochniki/kompanii/40/11' },
    { name: 'Langate', role: 'Альтернатива (місцевий)', what: 'Оптика до 1000 Мбіт/с; у відгуках — працює під час відключень світла (резервне живлення вузлів)', url: 'https://top20.ua/cv/dim-i-pobut/telebachennya-ta-internet-provayderi/langeyt.html' }
  ];
  var LINKS = [
    ['Google Meet: вимоги до каналу (1080p — до 3,6 Мбіт/с, середнє на учасника 1 / 1,3 Мбіт/с)', 'https://support.google.com/a/answer/1279090'],
    ['UniFi Gateway Enterprise: IPS 12,5 Гбіт/с, до 5 WAN, балансування й failover', 'https://techspecs.ui.com/unifi/advanced-hosting/uxg-enterprise'],
    ['UniFi 5G Max: 5G NSA до 3,4 Гбіт/с, 4G LTE до 1,6 Гбіт/с вниз / 210 Мбіт/с вгору', 'https://techspecs.ui.com/unifi/integrations/u5g-max'],
    ['5G в Україні: пілот у Львові, Бородянці, Харкові, Києві та Одесі (Чернівців поки немає)', 'https://espreso.tv/tekhnologiyi-u-kievi-zapustili-pilotniy-proekt-5g-nastupnoyu-stane-odesa']
  ];
  var NET_KINDS = ['gateway', 'core', 'pcsw', 'wifi', 'wifiHd', 'modem5g', 'ont', 'nvr', 'camera'];

  function render(p) {
    var n = D().now(), sel = D().sel, kpi = D().kpi, DP = SK.devpower;
    var dateKey = st.date || U.dateKey(n), date = new Date(dateKey + 'T12:00:00'), isToday = dateKey === U.dateKey(n), m = n.getHours() * 60 + n.getMinutes();
    var r = N.day(date), z = N.sizing(date), sc = N.scenarios(date), cur = SK.netlink.state();
    var pts = N.points(r, st.dir), pk = N.peak(pts), gb = N.volumeGB(pts), gbO = N.volumeGB(N.points(r, st.dir === 'dl' ? 'ul' : 'dl'));
    var dirName = st.dir === 'dl' ? 'вхідний (з Інтернету в корпус)' : 'вихідний (з корпусу в Інтернет)';

    var h = '<h2>Мережа і зв’язок</h2><div class="muted small">Скільки каналу Інтернету потрібно корпусу, як він резервується і як навантажена локальна мережа. ' +
      'Трафік рахується від реального розкладу й симуляції присутності людей. <span class="demo-badge">розрахунок · симуляція</span></div>';

    /* ---- Головні висновки ---- */
    h += '<div class="kpis net-kpis" style="margin-top:8px">' +
      kpi(M(z.main), 'потрібно подати до корпусу: основний канал', 'var(--accent)') +
      kpi(M(z.peakDL) + ' / ' + M(z.peakUL), 'пік вхідний / вихідний (' + U.DAYS[U.dow(z.ref.date)].toLowerCase() + ' ' + U.minToHHMM(z.ref.dl.t) + ')') +
      kpi(M(z.second), 'друга оптика (резерв)') +
      kpi('2 × 4G/5G', 'модеми Київстар + Vodafone, ≈ ' + M(z.lte.dl) + ' вниз') + '</div>';

    /* ---- Стан каналів ---- */
    h += '<h3>Канали Інтернету</h3><div class="net-links">' + linkCard('Ввід 1 · основна оптика', 'Провайдер 1, західний фасад', M(z.main), cur === 'normal' ? 'active' : 'down') +
      linkCard('Ввід 2 · друга оптика', 'Провайдер 2, південна траса', M(z.second), cur === 'isp1' ? 'active' : cur === 'isp12' ? 'down' : 'standby') +
      linkCard('2 × UniFi 5G Max', 'Київстар + Vodafone (зараз 4G)', '≈ ' + M(z.lte.dl) + ' / ' + M(z.lte.ul), cur === 'isp12' ? 'active' : 'standby') + '</div>' +
      '<div class="small muted">Перемикання — шлюз UniFi Gateway Enterprise (режим резервування: працює основний, при обриві — наступний за пріоритетом). ' +
      'Обидва оптичні вводи заходять у серверну А-002 різними трасами, щоб одне пошкодження не обірвало обидва.</div>';
    if (SEC.can('scenario')) {
      h += '<div class="row" style="margin-top:6px"><span class="small muted">Імітувати:</span>' + [['normal', 'Норма'], ['isp1', 'Обрив вводу 1'], ['isp12', 'Обрив обох вводів']].map(function (x) {
        return '<button class="btn small' + (cur === x[0] ? ' primary' : '') + '" data-net-sc="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '<button class="btn small" id="netShow">' + SK.icon('target', 'ico sm') + 'Вводи на карті</button></div>';
    }

    /* ---- Графік доби ---- */
    h += '<h3>Трафік корпусу за добу</h3><div class="ef-row"><input type="date" id="ntDate" value="' + dateKey + '">' +
      sel('ntDir', [['dl', 'Вхідний (завантаження)'], ['ul', 'Вихідний (вивантаження)']], st.dir) +
      sel('ntView', [['demand', 'Попит (без обмежень)'], ['normal', 'Як обслуговується: норма'], ['isp1', 'Як обслуговується: лише ввід 2'], ['isp12', 'Як обслуговується: лише 4G/5G']], st.view) +
      (isToday ? '' : '<button class="btn small" id="ntToday">Сьогодні</button>') + '</div>';
    var view = st.view !== 'demand' ? sc[st.view] : null, served = view ? N.serve(r, st.dir, st.dir === 'ul' ? view.ul : view.dl) : null;
    h += '<div class="small muted">' + U.DAYS[U.dow(date)] + ', ' + dateKey.split('-').reverse().join('.') + ' · ' + dirName +
      (view ? ' · канал ' + M(st.dir === 'ul' ? view.ul : view.dl) + ' (' + esc(view.via) + ')' : '') + '</div>';
    h += '<div class="kpis" style="margin-top:6px">' + kpi(pk ? M(pk.total) : '—', pk ? 'пік о ' + U.minToHHMM(pk.t) : 'пік', 'var(--bad)') +
      kpi(U.fmt(gb / 1000, 2) + ' ТБ', 'обсяг за добу (' + (st.dir === 'dl' ? 'вхідний' : 'вихідний') + ')') +
      kpi(U.fmt(gbO / 1000, 2) + ' ТБ', st.dir === 'dl' ? 'вихідний за добу' : 'вхідний за добу') + '</div>';
    h += '<div id="ntChart"></div><div class="small muted">Крок 5 хв. Шари знизу вгору: ' + N.LAYERS.map(function (L) { return esc(L.short); }).join(' → ') +
      (served ? '. Сірий шар — те, що не вміщується в канал (обмежується QoS)' : '') + '. Наведіть на графік — склад трафіку.</div>';

    /* Легенда з обсягами */
    var tot = {}; N.LAYERS.forEach(function (L) { tot[L.id] = 0; });
    r.series.forEach(function (x) { var Ls = st.dir === 'ul' ? x.ul : x.dl; N.LAYERS.forEach(function (L) { tot[L.id] += Ls[L.id] * N.STEP * 60 / 8000; }); });
    h += '<div class="layer-legend">' + N.LAYERS.slice().reverse().filter(function (L) { return tot[L.id] > 0; }).map(function (L) {
      return '<span><i style="background:' + L.css + '"></i>' + esc(L.name) + ' <span class="muted">(клас ' + L.cls + ')</span></span><span class="num">' + U.fmt(tot[L.id], tot[L.id] < 10 ? 1 : 0) + ' ГБ</span>' +
        '<span class="pct">' + Math.round(tot[L.id] / (gb || 1) * 100) + ' %</span>';
    }).join('') + '</div>';

    /* Пік: хто створює */
    if (pk && pk.total > 0) {
      var px = r.series.filter(function (x) { return x.t === pk.t; })[0];
      h += '<div class="peak-box"><div class="row"><span class="grow">Піковий ' + (st.dir === 'dl' ? 'вхідний' : 'вихідний') + ' трафік</span><b class="big" style="color:var(--bad)">' + M(pk.total) + '</b></div>' +
        '<div class="small">о ' + U.minToHHMM(pk.t) + '–' + U.minToHHMM(pk.t + N.STEP) + ' · ' + N.LAYERS.slice().reverse().filter(function (L) { return pk.layers[L.id] > 0.5; }).map(function (L) {
          return '<span style="white-space:nowrap"><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:' + L.css + '"></i> ' + esc(L.short) + ' ' + Math.round(pk.layers[L.id] / pk.total * 100) + ' %</span>';
        }).join(' · ') + '</div><div class="small muted" style="margin-top:4px">У корпусі ≈ ' + px.people + ' студентів, персоналу ' + px.staff + '. ' +
        (breakAt(date, pk.t) ? 'Пік припадає на перерву між парами: пара закінчилась, студенти ще в аудиторіях і коридорах і активно користуються Wi-Fi (відео, соцмережі).' : 'Пік — під час пар.') + '</div></div>';
    }

    /* ---- Розрахунок каналу ---- */
    var ref = z.ref, A = N.A;
    h += '<details class="sec" data-key="nt-size" open><summary><h3>Розрахунок ширини каналу</h3></summary>' +
      '<div class="small">Розрахунковий день — найнавантаженіший робочий день тижня: <b>' + U.DAYS[U.dow(ref.date)].toLowerCase() + ' ' + U.dateKey(ref.date).split('-').reverse().join('.') + '</b>.</div>' +
      '<table class="t" style="margin-top:6px"><tbody>' +
      row('Пік вхідного трафіку', M(z.peakDL) + ' о ' + U.minToHHMM(ref.dl.t)) +
      row('Пік вихідного трафіку (за тиждень)', M(z.peakUL)) +
      row('Запас на сплески й зростання', '× ' + U.fmt(A.headroom, 1)) +
      row('<b>Основний канал (симетричний)</b>', '<b>' + M(z.main) + '</b> — порт 10G, гарантована смуга ' + M(z.main)) +
      row('Друга оптика: класи 1–2 повністю + половина Wi-Fi, × 1,2', M(Math.max(z.b2DL, z.b2UL)) + ' → <b>' + M(z.second) + '</b>') +
      row('Мобільний резерв: 2 модеми × (' + A.lteDL + ' / ' + A.lteUL + ' Мбіт/с)', M(z.lte.dl) + ' / ' + M(z.lte.ul) + ' — лише критичне й навчання') +
      '</tbody></table><div class="small muted">Тарифна сітка: ' + N.TIERS.map(function (x) { return x >= 1000 ? x / 1000 + 'G' : x + 'M'; }).join(', ') +
      '. Обмеження на користувача: студенти ' + A.studentCap + ' Мбіт/с, персонал ' + A.staffCap + ' Мбіт/с (налаштовується на точках UniFi) — один пристрій не може «з’їсти» канал.</div></details>';

    /* ---- QoS на резерві ---- */
    h += '<details class="sec" data-key="nt-qos" open><summary><h3>Пріоритети (QoS) на резервних каналах</h3></summary><table class="t"><thead><tr><th>Клас</th>' +
      ['normal', 'isp1', 'isp12'].map(function (k) { return '<th style="text-align:right">' + esc(sc[k].name.split(':')[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      [1, 2, 3, 4].map(function (c) {
        return '<tr><td class="small"><b>' + c + '</b> · ' + esc(N.CLASSES[c].name) + '</td>' + ['normal', 'isp1', 'isp12'].map(function (k) {
          var sD = N.serve(z.ref.res, 'dl', sc[k].dl).share[c], sU = N.serve(z.ref.res, 'ul', sc[k].ul).share[c], v = Math.min(sD, sU);
          return '<td class="small" style="text-align:right;color:' + (v > 0.98 ? 'var(--good)' : v > 0.6 ? 'var(--warn)' : 'var(--bad)') + '">' + pct(v) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table><div class="small muted">Частка обсягу трафіку класу за розрахунковий день, яку канал пропускає (менше з вхідного й вихідного). ' +
      'Клас 1 обслуговується першим, клас 4 (оновлення, резервні копії) відкладається. На 4G трансляції пар переходять у 720p (≈ 1,7 Мбіт/с за Google Meet), Wi-Fi студентів обмежується.</div></details>';

    /* ---- Провайдери ---- */
    h += '<details class="sec" data-key="nt-isp"><summary><h3>Провайдери (Чернівці)</h3></summary><table class="t"><tbody>' + PROVIDERS.map(function (x) {
      return '<tr><td class="small"><b>' + esc(x.name) + '</b><div class="muted">' + esc(x.role) + '</div></td><td class="small">' + esc(x.what) +
        ' <a href="' + esc(x.url) + '" target="_blank" rel="noopener">джерело ↗</a></td></tr>';
    }).join('') + '</tbody></table><div class="small muted">Вимоги до провайдерів: оптичний ввід з окремою трасою, гарантована смуга (не «до»), SLA з часом відновлення, ' +
      'резервне живлення власних вузлів, статичні IP. Доступність за адресою корпусу й незалежність трас підтверджуються технічними умовами провайдерів.</div></details>';

    /* ---- Локальна мережа ---- */
    var L = N.lan(date);
    h += '<details class="sec" data-key="nt-lan"><summary><h3>Локальна мережа: шафи поверхів</h3></summary><table class="t"><thead><tr><th>Шафа</th><th>PoE-комутатори (порти · PoE)</th><th style="text-align:right">Пік аплінку</th></tr></thead><tbody>' +
      L.cabinets.map(function (c) {
        return '<tr><td><b>' + esc(c.cab) + '</b><div class="small muted">' + c.aps + ' Wi-Fi · ' + c.cams + ' камер</div></td><td class="small">' + c.switches.map(function (s) {
          var bad = s.poeW > L.budgetW * 0.8;
          return '<span style="white-space:nowrap' + (bad ? ';color:var(--warn)' : '') + '">' + s.ports + ' портів · ' + s.poeW + ' з ' + L.budgetW + ' Вт</span>';
        }).join('<br>') + '</td><td class="small" style="text-align:right">' + M(c.peakMbps) + '<div class="muted">' + U.fmt(c.peakMbps / c.uplink * 100, 1) + ' % з 10G</div></td></tr>';
      }).join('') + '</tbody></table><div class="small muted">Комутатори шаф — UniFi Pro Max 24 PoE (бюджет PoE 400 Вт, 2 × 10G SFP+), аплінк — оптика OM3 10G до ядра ' +
      'UniFi Hi-Capacity Aggregation (28 × 10G). Комп’ютерні класи мають власні комутатори Pro Max 48 з окремим 10G-аплінком. Телеметрія датчиків (MQTT) і відео камер — лише в LAN.</div>' +
      '<div class="small" style="margin-top:6px">Відео: ' + L.nvr.cams + ' камер × ' + A.camMbps + ' Мбіт/с = <b>' + M(L.nvr.mbps) + '</b> на відеореєстратор (вхідний потік до ' + L.nvr.cap + ' Мбіт/с — запас ' +
      Math.round((1 - L.nvr.mbps / L.nvr.cap) * 100) + ' %); в Інтернет не виходить.</div>' +
      '<h4 style="margin:10px 0 4px">Найнавантаженіші точки Wi-Fi в аудиторіях</h4><table class="t"><tbody>' + L.aps.slice(0, 8).map(function (a) {
        var rr = B.room(a.room);
        return '<tr class="click" data-room="' + esc(a.room) + '"><td class="small"><b>' + esc(rr.label || a.room) + '</b> · ' + a.n + ' × ' + (a.model === 'wifiHd' ? 'U7 Pro Max' : 'U7 Pro') + '</td>' +
          '<td class="small" style="text-align:right;' + (a.clients > A.apTarget ? 'color:var(--warn)' : '') + '">' + a.clients + ' клієнтів на точку о ' + U.minToHHMM(a.t) + '</td></tr>';
      }).join('') + '</tbody></table><div class="small muted">Комфортно — до ' + A.apTarget + ' клієнтів на точку (паспорт U7 Pro — 300+). Точки стоять в аудиторіях від 40 місць; малі аудиторії й кабінети покривають коридорні U7 Pro.</div></details>';

    /* ---- Обладнання ---- */
    var eq = N.equipment();
    h += '<details class="sec" data-key="nt-eq"><summary><h3>Мережеве обладнання</h3></summary><table class="t"><thead><tr><th>Тип</th><th>шт.</th><th>Вт (роб./макс.)</th></tr></thead><tbody>' +
      NET_KINDS.map(function (k) {
        var pp = DP.passportOf(k); if (!pp || !eq.counts[k]) return '';
        return '<tr><td class="small">' + DEV.KINDS[k].icon + ' ' + esc(DEV.KINDS[k].name) + '<div class="muted">' + (pp.src.url ? '<a href="' + esc(pp.src.url) + '" target="_blank" rel="noopener">' + esc(pp.src.t) + ' ↗</a>' : esc(pp.src.t)) +
          (pp.p.ref ? '<span class="src-ref">довідково</span>' : '') + '</div></td><td>' + eq.counts[k] + '</td><td class="small">' + U.fmt(pp.p.avg, 0) + ' / ' + U.fmt(pp.p.max, 1) + '</td></tr>';
      }).join('') + '<tr><td class="small">PoE-комутатор шафи UniFi Pro Max 24 PoE<div class="muted"><a href="' + esc(DP.SOURCES.uswmax24.url) + '" target="_blank" rel="noopener">' + esc(DP.SOURCES.uswmax24.t) + ' ↗</a></div></td><td>' +
      eq.poeSwitches + '</td><td class="small">≈ 30 / 50 (без PoE)</td></tr></tbody></table>' +
      '<div class="small muted">Енергоспоживання цього обладнання вже враховане в розділі «Енергія» (шар «Система»), шлюз, ядро, модеми й термінали провайдерів — на центральному ДБЖ і ДГУ.</div></details>';

    /* ---- Припущення ---- */
    h += '<details class="sec" data-key="nt-ass"><summary><h3>Припущення розрахунку</h3></summary><ul class="small">' +
      '<li>Пристроїв на студента: ' + A.devPerStudent + '. На парі активні ' + pct(A.lessonActive) + ' пристроїв по ' + A.lessonDL + ' / ' + A.lessonUL + ' Мбіт/с; у коридорах на перерві — ' + pct(A.breakActive) + ' по ' + A.breakDL + ' / ' + A.breakUL + ' Мбіт/с.</li>' +
      '<li>Студенти в коридорах = максимум людей в аудиторіях у вікні ±20 хв мінус ті, хто зараз в аудиторіях (лічильники).</li>' +
      '<li>Трансляція кожної пари з онлайн-дошки: ' + A.streamUL + ' Мбіт/с вихідний (1080p) і ' + A.streamDL + ' Мбіт/с вхідний (групова зустріч) — за даними Google Meet.</li>' +
      '<li>ПК комп’ютерних класів на занятті: ' + A.pcDL + ' / ' + A.pcUL + ' Мбіт/с.</li>' +
      '<li>Персонал: ' + eq.staff + ' осіб (' + eq.offices + ' кабінетів × ' + A.staffPerOffice + ' + 6), робочий день 7:30–18:30; ' + A.staffDL + ' / ' + A.staffUL + ' Мбіт/с, ' + pct(A.callShare) + ' одночасно у відеозв’язку.</li>' +
      '<li>Фонові: оновлення ПЗ ≈ ' + A.updDailyGB + ' ГБ увечері робочого дня, резервна копія сервера ≈ ' + A.backupGB + ' ГБ уночі.</li>' +
      '<li>4G: реальна швидкість одного модема під навантаженням ≈ ' + A.lteDL + ' / ' + A.lteUL + ' Мбіт/с (оцінка; паспортний пік — 1,6 Гбіт/с / 210 Мбіт/с). Після запуску 5G у Чернівцях ті самі модеми дадуть більше.</li>' +
      '</ul><div class="small">' + LINKS.map(function (l) { return '<a href="' + esc(l[1]) + '" target="_blank" rel="noopener">' + esc(l[0]) + ' ↗</a>'; }).join('<br>') + '</div></details>';

    p.innerHTML = h;
    var ch = $('#ntChart', p), unitK = (pk && pk.total >= 1000) ? 1000 : 1;
    var layers = N.LAYERS.concat(served ? [{ id: 'lost', name: 'Не вміщується в канал', short: 'Понад канал', css: '#8a8f98' }] : []);
    SK.charts.stack(ch, served ? served.points : pts, layers, { now: isToday ? m : null, scale: unitK, unit: unitK === 1000 ? 'Гбіт/с' : 'Мбіт/с',
      threshold: view ? (st.dir === 'ul' ? view.ul : view.dl) / unitK : null, label: 'Трафік корпусу за добу, ' + dirName });
    D().bindRoomRows(p);
    $('#ntDate', p).onchange = function (e) { st.date = e.target.value; D().renderPanel(); };
    $('#ntDir', p).onchange = function (e) { st.dir = e.target.value; D().renderPanel(); };
    $('#ntView', p).onchange = function (e) { st.view = e.target.value; D().renderPanel(); };
    var td = $('#ntToday', p); if (td) td.onclick = function () { st.date = ''; D().renderPanel(); };
    p.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.netSc) {
        SK.netlink.set(b.dataset.netSc);
        if (b.dataset.netSc !== 'normal') st.view = b.dataset.netSc; else st.view = 'demand';
        U.toast(b.dataset.netSc === 'normal' ? 'Канали в нормі: працює основна оптика' : b.dataset.netSc === 'isp1' ? 'Імітація: обрив вводу 1 — корпус працює через другу оптику' : 'Імітація: обидва оптичні вводи недоступні — працюють модеми 4G/5G з пріоритетами QoS', b.dataset.netSc === 'normal' ? 'good' : 'bad');
        D().renderPanel();
      }
      if (b.id === 'netShow') showOnMap();
    };
  }
  function showOnMap() {
    var v = D().viewer, W = SK.wiring;
    if (!v || !v.setFocus) return;
    v.setFloor(0);
    v.setFocus({ rooms: ['А-002'], floor: 0, devices: DEV.devices.filter(function (d) { return /^(ont|gateway|modem5g|core)$/.test(d.kind); }),
      paths: W.isp.map(function (x, i) { return { pts: x.pts, color: i ? 0xc084fc : 0xf59e0b }; }),
      marks: W.isp.map(function (x) { return { x: x.pts[0].x, y: x.pts[0].y, z: 1.2, text: x.id + ' · ' + x.len + ' м' }; }) });
  }
  function linkCard(t, s, cap, state) {
    var nm = { active: 'працює', standby: 'у резерві', down: 'недоступний' }[state];
    return '<div class="net-link ' + state + '"><div class="nl-h"><b>' + esc(t) + '</b><span class="nl-st">' + nm + '</span></div><div class="small muted">' + esc(s) + '</div><div class="nl-cap">' + cap + '</div></div>';
  }
  function breakAt(date, t) { var d = new Date(date); d.setHours(0, t, 0, 0); return !SK.schedule.pairAt(d); }
  function row(a, b) { return '<tr><td class="small">' + a + '</td><td class="small" style="text-align:right">' + b + '</td></tr>'; }
  function leave() { var v = D().viewer; if (v && v.setFocus) v.setFocus(null); }
  return { render: render, leave: leave, state: st };
})();
