/* Демо-тур для захисту: інфокомунікаційна частина проєкту, ~10 хвилин.
 *
 * Кожен крок сам відкриває потрібну вкладку, вид карти й запускає імітації; при переході
 * до іншого кроку або закритті туру все, що тур увімкнув (обрив каналів, відключення мережі,
 * несправність шафи), прибирається.
 * Керування: «Далі» / «Назад», клавіші → ← Пробіл, Esc — вихід; «Авто» перемикає кроки самостійно.
 */
SK.tour = (function () {
  var U = SK.util, store = SK.store, $ = U.$;
  function D() { return SK.dashboard; }
  var i = 0, on = false, auto = false, timer = null, t0 = 0, raf = null, saved = null;
  var made = { net: false, power: false, faults: false };
  var CAB = 'ЩА-А2', ROOM = 'А-205';

  /* ---------- допоміжне ---------- */
  function setRole(r) {
    if (store.state.role === r) return;
    var s = $('#role'); store.state.role = r; s.value = r; store.save();
    s.dispatchEvent(new Event('change'));
  }
  function floor(f) { D().setFloorBtn(f === null ? '' : f); D().viewer.setFloor(f); }
  function dev(kind, room) { return SK.devicesI3.devices.filter(function (d) { return d.kind === kind && (!room || d.room === room); })[0]; }
  /* Розгорнути розділ панелі й прокрутити до нього, коротко підсвітивши */
  function sec(key) {
    setTimeout(function () {
      var el = document.querySelector('#panel details[data-key="' + key + '"]') || document.querySelector('#panel #' + key);
      if (!el) return;
      if (el.tagName === 'DETAILS') el.open = true;
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el.classList.add('tour-hl'); setTimeout(function () { el.classList.remove('tour-hl'); }, 2600);
    }, 120);
  }
  /* Прибрати все, що увімкнув попередній крок */
  function cleanup() {
    if (made.net) { SK.netlink.set('normal'); made.net = false; }
    if (made.power) { SK.power.restore(); made.power = false; }
    if (made.faults) { SK.faults.resetAll(); made.faults = false; }
    D().unfocusRoom(); D().openDevice(null); D().viewer.setFocus(null); D().viewer.select(null);
    D().setDevCats(null);
  }

  /* ---------- кроки ---------- */
  var STEPS = [
    { title: 'Корпус № 9 і розклад', dur: 55,
      text: 'Цифрова модель корпусу: блоки А і Б (поверхи 0–4) та перемичка. Аудиторії розфарбовано за станом з реального розкладу ННІФТКН: зайняті, вільні, заброньовані. Саме розклад і люди в аудиторіях задають навантаження на мережу й живлення.',
      run: function () { D().setSimTime(1, '10:05'); D().setTab('rooms'); D().setColorMode('status'); floor(null); D().viewer.home(); } },
    { title: 'Датчики та їх моделі', dur: 70,
      text: 'Кожен тип пристрою має конкретну модель з єдиного реєстру: PIR Dahua ARD1112C, CO₂ Belimo P-22RT (Modbus), лічильники Milesight VS121-P / VS133-P (PoE), зчитувачі ZKTeco FR1500S тощо. Модель видно в картці пристрою, у підказці на карті, на схемі комутації й у кошторисі.',
      run: function () {
        D().setTab('equipment'); D().setDevCats(['sensors']); floor(2);
        var d = dev('co2', ROOM) || dev('co2'); if (d) { D().viewer.focusRoom(d.room); D().openDevice(d); }
        sec('eq-models');
      } },
    { title: 'Комутація: шафа → РК → пристрій', dur: 65,
      text: 'Шафа ЩА-А2: контролери i3 Atom, контролер доступу ZKTeco Atlas-460 і PoE-комутатор. Виділено датчик CO₂ — на схемі ліній підписано його модель і шину (RS-485 через Atom Cobalt), на плані — траса кабелю пристрій → розподільча коробка → лоток → шафа.',
      run: function () {
        D().ui.wCab = CAB; D().setTab('wiring');
        var d = SK.devicesI3.devices.filter(function (x) { return x.kind === 'co2' && x.cabinet === CAB; })[0];
        if (d) setTimeout(function () { SK.adminTabs.focusDevice(d); sec('w-tree'); }, 60);
      } },
    { title: 'Потрібна ширина каналу', dur: 60,
      text: 'Пікове навантаження рахується з розкладу й кількості людей: трансляції пар, хмарні сервіси, Wi-Fi студентів, телеметрія MQTT і відео. Звідси — вимога до основного вводу 3 Гбіт/с і резервного 2 Гбіт/с із запасом.',
      run: function () { D().setTab('network'); floor(null); D().viewer.home(); sec('nt-size'); } },
    { title: 'Провайдери й резервування', dur: 70,
      text: 'Імітація: обірвано обидва оптичні вводи (Vega Telecom і Датагруп-Volia). Шлюз UniFi Gateway Enterprise перемикає корпус на два модеми 5G/4G (Київстар + Vodafone); QoS залишає пріоритет системі корпусу й трансляціям, Wi-Fi студентів обмежено. Подія — у журналі.',
      run: function () { SK.netlink.set('isp12'); made.net = true; D().setTab('network'); sec('nt-isp'); } },
    { title: 'VLAN і IP-план', dur: 55,
      text: 'Адреси 10.9.x.x розділено на 8 VLAN: керування мережею, автоматика «Розумного корпусу», відеоспостереження, контроль доступу, персонал, навчальні класи, Wi-Fi студентів, гості й заходи. Автоматика, відео й доступ ізольовані від користувацьких мереж; контролери й сервери — на статичних адресах.',
      run: function () { D().setTab('network'); sec('nt-vlan'); } },
    { title: 'Надійність каналів', dur: 55,
      text: 'Коефіцієнт готовності: уся смуга лише через ввід 1 — ≈ 99,5 %; навчання й персонал (ввід 1 або 2) — ≈ 99,994 %; система корпусу (будь-який з 4 каналів) — ≈ 99,996 %. Обмежують шлюз і ядро. Параметри (MTBF, MTTR) змінюються — результат перераховується одразу.',
      run: function () { D().setTab('network'); sec('nt-rel'); } },
    { title: 'Живлення й ланцюжок несправностей', dur: 75,
      text: 'Імітація: зникла напруга мережі — ДБЖ тримає серверну, АВР запускає ДГУ; додатково обірвано ввід шафи ЩА-А2. Наслідки узгоджені: шафа переходить на власний ДБЖ 24 В, PoE-комутатор вимикається → гаснуть Wi-Fi, камери й лічильники, контролери працюють локально.',
      run: function () {
        D().setSimTime(1, '13:10'); SK.power.startOutage(false); made.power = true;
        SK.faults.toggleCabFeed(CAB); made.faults = true;
        D().setTab('power'); D().setColorMode('scenario'); floor(2); sec('pwConseq');
      } },
    { title: 'Енергія', dur: 55,
      text: 'Після відновлення мережі: споживання корпусу за добу з автоматикою (суцільна) і без неї (пунктир). Енергопаспорти пристроїв беруть потужність з паспортів обраних моделей; власне споживання системи також враховано.',
      run: function () { D().setSimTime(1, '15:30'); D().setTab('energy'); D().setColorMode('power'); floor(null); D().viewer.home(); sec('ef-pass'); } },
    { title: 'Кошторис проєкту', dur: 60,
      text: 'Разові витрати на весь проєкт з монтажем, експлуатація на рік і окупність. Позиції названо моделями з реєстру з посиланнями на ціни; позначені «оцінка» — без публічної ціни. Чесний висновок: проєкт окуповується не енергоощадністю, а керованістю, безпекою й безперервністю навчання.',
      run: function () { D().setTab('budget'); } }
  ];

  /* ---------- показ ---------- */
  function total() { return STEPS.reduce(function (a, s) { return a + s.dur; }, 0); }
  function show() {
    var s = STEPS[i];
    cleanup();
    try { s.run(); } catch (e) { console.error('tour step ' + (i + 1), e); }
    $('#tourNum').textContent = (i + 1) + ' / ' + STEPS.length;
    $('#tourStep').textContent = s.title;
    $('#tourText').textContent = s.text;
    $('#tourPrev').disabled = i === 0;
    $('#tourNext').textContent = i === STEPS.length - 1 ? 'Завершити' : 'Далі →';
    U.$all('#tourDots i').forEach(function (x, k) { x.className = k < i ? 'done' : k === i ? 'on' : ''; });
    restartAuto();
  }
  function go(k) { if (k < 0 || k >= STEPS.length) return; i = k; show(); }
  function next() { if (i < STEPS.length - 1) go(i + 1); else stop(); }
  function prev() { if (i > 0) go(i - 1); }

  /* Авторежим: смужка прогресу кроку, перехід по завершенню */
  function restartAuto() {
    clearTimeout(timer); cancelAnimationFrame(raf);
    var bar = $('#tourBar'); bar.style.width = '0';
    $('#tourAuto').classList.toggle('on', auto);
    $('#tourAuto').innerHTML = SK.icon(auto ? 'pause' : 'play', 'ico sm') + (auto ? 'Пауза' : 'Авто');
    if (!auto) return;
    var ms = STEPS[i].dur * 1000; t0 = Date.now();
    timer = setTimeout(function () { if (i < STEPS.length - 1) next(); else { auto = false; restartAuto(); } }, ms);
    (function frame() { bar.style.width = Math.min(100, (Date.now() - t0) / ms * 100) + '%'; if (auto && on) raf = requestAnimationFrame(frame); })();
  }
  function toggleAuto() { auto = !auto; restartAuto(); }

  function start(opts) {
    if (on) return;
    saved = { role: store.state.role, speed: store.state.clock.speed };
    on = true; i = 0; auto = !!(opts && opts.auto);
    store.clock.setSpeed(1); setRole('admin');
    if (document.body.classList.contains('drawer-open')) $('#drawerClose').click();
    $('#tourDots').innerHTML = STEPS.map(function () { return '<i></i>'; }).join('');
    $('#tourMin').textContent = '≈ ' + Math.round(total() / 60) + ' хв';
    $('#tour').hidden = false; document.body.classList.add('touring');
    show();
  }
  function stop() {
    if (!on) return;
    on = false; auto = false; clearTimeout(timer); cancelAnimationFrame(raf);
    cleanup();
    $('#tour').hidden = true; document.body.classList.remove('touring');
    if (saved) { store.clock.setSpeed(saved.speed); setRole(saved.role); }
    D().setTab('overview');
  }

  document.addEventListener('DOMContentLoaded', function () {
    $('#tourBtn').onclick = function () { start(); };
    $('#tourClose').onclick = stop;
    $('#tourPrev').onclick = prev;
    $('#tourNext').onclick = next;
    $('#tourAuto').onclick = toggleAuto;
    $('#tourDots').onclick = function (e) { var x = e.target.closest('i'); if (x) go([].indexOf.call(x.parentNode.children, x)); };
    document.addEventListener('keydown', function (e) {
      if (!on || /INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
      else if (e.key === 'Escape') stop();
      else if (e.key === 'a' || e.key === 'A' || e.key === 'ф' || e.key === 'Ф') toggleAuto();
    });
    if (/^#tour(auto)?$/.test(location.hash)) setTimeout(function () { start({ auto: location.hash === '#tourauto' }); }, 400);
  });

  return { start: start, stop: stop, next: next, prev: prev, go: go, toggleAuto: toggleAuto, steps: STEPS,
    get active() { return on; }, get step() { return i; }, get auto() { return auto; }, made: made };
})();
