/* Модель несправностей та імітацій (одне джерело правди).
 *
 * Причини, від найсильнішої до найслабшої:
 *   1. шафа ЩА без живлення і її ДБЖ розряджений / несправний → усі пристрої шафи offline;
 *   2. відмова контролера (модуля в шафі)                       → пристрої на його портах offline;
 *   3. несправність самого пристрою (датчик, зчитувач…)          → лише цей пристрій;
 *   4. обрив зв'язку шафи з серверною                           → пристрої працюють локально,
 *      але дані не надходять у систему (сценарії на контролерах виконуються далі).
 * Тривоги (двері, протікання, вейп, рух) — це події безпеки; вони теж прив'язані до портів.
 *
 * Стан, карта, схема комутації, журнал подій читають усе звідси, тому не суперечать одне одному.
 * Імітації запускаються зі схеми комутації (вкладка «Комутація») та вкладки «Живлення».
 */
SK.faults = (function () {
  var REG = SK.devicesI3, SEC = SK.security;

  function sim() {
    var s = SK.store.state;
    if (!s.sim) s.sim = {};
    if (!s.sim.cab) s.sim.cab = {};
    if (!s.sim.ctrl) s.sim.ctrl = {};
    if (!s.sim.flags) s.sim.flags = {};
    return s.sim;
  }
  function now() { return SK.store.clock.now(); }

  /* ---------- Діагностика ----------
   * Контекст (живлення корпусу + стан шаф) рахується один раз на момент часу — так його використовують
   * і стан пристроїв, і енергоспоживання, і мережа, і схема комутації, тому вони не суперечать одне одному. */
  var INFRA = { server: 'сервер', accsrv: 'сервер доступу', core: 'ядро мережі', gateway: 'шлюз', modem5g: 'модем', nvr: 'відеореєстратор', ont: 'термінал провайдера' };
  var ctxCache = { t: null, key: null, v: null };
  function ctxKey() { var st = SK.store.state; return JSON.stringify(st.sim || 0) + '|' + JSON.stringify(st.power || 0); }
  function ctx(date) {
    date = date || now();
    var k = ctxKey();
    if (ctxCache.t === date.getTime() && ctxCache.key === k) return ctxCache.v;
    var ps = SK.power.state(date), cab = {};
    REG.cabinets.forEach(function (c) { cab[c.id] = SK.power.cabState(c.id, date, ps); });
    var v = { date: date, ps: ps, cab: cab, infraDown: !!ps.serverDown };
    ctxCache = { t: date.getTime(), key: k, v: v };
    return v;
  }
  function poeInst(dev) { var c = dev.conn || []; for (var i = 0; i < c.length; i++) if (c[i].inst && /PoE/.test(c[i].inst.model)) return c[i].inst; return null; }
  function deviceIssue(dev, date, cx) {
    cx = cx || ctx(date || now());
    var st = SK.store.state, faults = st.faults || {}, S = sim();
    if (INFRA[dev.kind] && cx.infraDown) return { status: 'fault', cause: 'infra', value: 'вимкнено: центральний ДБЖ розряджено (немає мережі й ДГУ)' };
    var c = dev.cabinet ? cx.cab[dev.cabinet] : null, poe = poeInst(dev);
    if (c && poe && !c.poe) return { status: 'fault', cause: 'poe', value: 'немає живлення PoE: комутатор шафи ' + dev.cabinet + ' без 230 В', inst: poe.id };
    if (c && !c.online) return { status: 'fault', cause: 'cab', value: 'немає живлення (шафа ' + dev.cabinet + ')' };
    var conn = dev.conn || [];
    for (var i = 0; i < conn.length; i++) {
      var l = conn[i];
      if (l.inst && S.ctrl[l.inst.id]) return { status: 'fault', cause: 'ctrl', value: (/PoE/.test(l.inst.model) ? 'комутатор ' : 'контролер ') + l.inst.short + ' не відповідає', inst: l.inst.id };
    }
    if (faults[dev.id] || (dev.kind === 'temp' && faults['T-' + dev.room]) || (dev.kind === 'co2' && faults['CO2-' + dev.room]))
      return { status: 'fault', cause: 'dev', value: 'пристрій не відповідає' };
    if (c && c.uplink === false) return { status: 'fault', cause: 'link', value: 'працює локально, дані не надходять (' + LINK_WHY[c.uplinkWhy] + ')' };
    return null;
  }
  var LINK_WHY = { cable: 'обрив зв’язку шафи', poe: 'PoE-комутатор шафи без живлення', 'switch': 'відмова PoE-комутатора шафи', core: 'сервер і ядро вимкнено' };
  /* Чи має пристрій живлення (для енергоспоживання): ні — якщо знеструмлена шафа, немає PoE, вимкнено інфраструктуру або відмовив його комутатор */
  function unpowered(dev, cx) {
    var x = deviceIssue(dev, cx.date, cx);
    if (!x) return false;
    if (x.cause === 'ctrl') return poeInst(dev) && x.inst === poeInst(dev).id;
    return x.cause === 'cab' || x.cause === 'poe' || x.cause === 'infra';
  }
  function ctrlState(inst, date) {
    var cx = ctx(date || now()), c = cx.cab[inst.cabinet], isSw = /PoE/.test(inst.model);
    if (isSw && !c.poe) return { status: 'offline', text: 'немає 230 В — PoE вимкнено' };
    if (!c.online) return { status: 'offline', text: 'немає живлення шафи' };
    if (sim().ctrl[inst.id]) return { status: 'offline', text: isSw ? 'відмова комутатора' : 'відмова контролера' };
    var bad = inst.ports.filter(function (l) { var x = deviceIssue(l.device, date, cx); return x && x.cause === 'dev'; }).length;
    return bad ? { status: 'warn', text: bad + ' несправних пристроїв' } : { status: 'ok', text: 'норма' };
  }
  /* Стан порту для схеми шафи: ok | fault | alarm | off */
  function portState(link, date) {
    var x = deviceIssue(link.device, date);
    if (x) return x.cause === 'dev' ? 'fault' : x.cause === 'link' ? 'stale' : 'off';   // cab, poe, infra, ctrl → off
    if (SK.control && SK.control.isOff(link.device)) return 'manual';
    var d = link.device, ev = d.room ? SEC.roomAlarm(d.room) : null;
    var map = { door_forced: ['door', 'finger'], access_repeat: ['finger'], alarm: ['pir'], leak: ['leak'], vape: ['vape'], smoke_door: ['door'] };
    if (ev && map[ev.type] && map[ev.type].indexOf(d.kind) >= 0) return 'alarm';
    return 'ok';
  }
  function summary(date) {
    var S = sim(), cx = ctx(date || now()), out = { cabOff: 0, cabBatt: 0, cabLink: 0, poeOff: 0, ctrl: Object.keys(S.ctrl).length, dev: Object.keys(SK.store.state.faults || {}).length, infra: cx.infraDown ? 1 : 0 };
    REG.cabinets.forEach(function (c) {
      var x = cx.cab[c.id];
      if (!x.online) out.cabOff++; else if (!x.feedOk) out.cabBatt++;
      if (!x.uplink) out.cabLink++;
      if (x.poeSw && !x.poe) out.poeOff++;
    });
    out.any = out.cabOff + out.cabBatt + out.cabLink + out.ctrl + out.dev + out.infra;
    return out;
  }

  /* ---------- Імітації ---------- */
  /* Усунення: відкриті події з тим самим ключем закриваються (лишаються в журналі), плюс запис «усунуто» */
  function fixed(ref, room, text) { var n = SEC.resolve(ref, text); SEC.addEvent('sim_ok', room, text + (n ? ' Закрито подій: ' + n + '.' : ''), true, ref); }
  var TRIGGERS = {     // тип пристрою → подія безпеки, яку він може згенерувати
    door: { type: 'door_forced', label: 'Двері відчинено без доступу' },
    finger: { type: 'access_denied', label: 'Невідомий відбиток' },
    leak: { type: 'leak', label: 'Спрацювання: протікання' },
    vape: { type: 'vape', label: 'Спрацювання: дим/вейп' },
    pir: { type: 'alarm', label: 'Рух в охоронному режимі' }
  };
  function trigger(dev) {
    var t = TRIGGERS[dev.kind]; if (!t) return null;
    if (dev.kind === 'finger') { var door = SEC.door('D-' + dev.room); if (door) return SEC.attempt(null, door.id); }
    if (dev.kind === 'door') {
      var r = SK.building.room(dev.room);
      if (r && r.type === 'smoking') { SK.store.state.faults['SMKDOOR-' + r.id] = true; return SEC.addEvent('smoke_door', r.id, 'Імітація зі схеми комутації: ' + dev.id + ' (' + linkText(dev) + ').'); }
      SEC.setDoor('D-' + dev.room, 'open');
    }
    return SEC.addEvent(t.type, dev.room, 'Імітація зі схеми комутації: ' + dev.id + ' (' + linkText(dev) + ').');
  }
  function linkText(dev) { return (dev.conn || []).filter(function (l) { return l.inst; }).map(function (l) { return l.inst.id + ' ' + l.port; }).join(', '); }
  function toggleDevice(dev) {
    var f = SK.store.state.faults;
    if (f[dev.id]) { delete f[dev.id]; fixed('dev:' + dev.id, dev.room, 'Відновлено: ' + dev.name + ' (' + dev.id + ').'); }
    else { f[dev.id] = true; SEC.addEvent('sensor_fault', dev.room, dev.name + ' (' + dev.id + ') не відповідає · порт ' + linkText(dev) + ' (імітація).', false, 'dev:' + dev.id); }
    SK.store.save();
  }
  function toggleCtrl(inst) {
    var S = sim();
    if (S.ctrl[inst.id]) { delete S.ctrl[inst.id]; fixed('ctrl:' + inst.id, null, (/PoE/.test(inst.model) ? 'PoE-комутатор ' : 'Контролер ') + inst.id + ' знову на зв’язку.'); }
    else { S.ctrl[inst.id] = SK.store.clock.now().getTime(); SEC.addEvent('ctrl_fault', null, (/PoE/.test(inst.model) ? 'PoE-комутатор ' : 'Контролер ') + inst.id + ' (' + inst.model + ') не відповідає — ' + inst.ports.length + ' пристроїв без керування (імітація).', false, 'ctrl:' + inst.id); }
    SK.store.save();
  }
  function cab(cabId) { var S = sim(); return S.cab[cabId] || (S.cab[cabId] = {}); }
  function toggleCabFeed(cabId) {
    var c = cab(cabId);
    if (c.feedLost) { c.feedLost = false; delete sim().flags['batt-' + cabId]; delete sim().flags['off-' + cabId]; fixed('feed:' + cabId, null, 'Живлення шафи ' + cabId + ' відновлено.'); }
    else { c.feedLost = true; c.feedLostAt = SK.store.clock.now().getTime(); SEC.addEvent('cab_power', null, 'Шафа ' + cabId + ': немає напруги на вводі — працює від власного ДБЖ (імітація).', false, 'feed:' + cabId); }
    SK.store.save();
  }
  function toggleCabUps(cabId) {
    var c = cab(cabId); c.upsFault = !c.upsFault;
    if (c.upsFault) SEC.addEvent('ups_fault', null, 'Шафа ' + cabId + ': несправність АКБ ДБЖ — резерву немає (імітація).', false, 'ups:' + cabId); else fixed('ups:' + cabId, null, 'АКБ ДБЖ шафи ' + cabId + ' замінено.');
    SK.store.save();
  }
  function toggleCabLink(cabId) {
    var c = cab(cabId); c.linkLost = !c.linkLost;
    if (c.linkLost) SEC.addEvent('cab_link', null, 'Шафа ' + cabId + ': немає зв’язку із серверною. Контролери виконують сценарії локально (імітація).', false, 'link:' + cabId); else fixed('link:' + cabId, null, 'Зв’язок шафи ' + cabId + ' відновлено.');
    SK.store.save();
  }
  function resetCab(cabId) {
    var S = sim(); delete S.cab[cabId];
    ['feed:', 'ups:', 'link:'].forEach(function (k) { SEC.resolve(k + cabId, 'скинуто'); });
    SK.wiring.instances(cabId).forEach(function (i) { delete S.ctrl[i.id]; SEC.resolve('ctrl:' + i.id, 'скинуто'); });
    REG.devices.forEach(function (d) { if (d.cabinet === cabId) { delete SK.store.state.faults[d.id]; SEC.resolve('dev:' + d.id, 'скинуто'); } });
    SEC.addEvent('sim_ok', null, 'Усі імітації в шафі ' + cabId + ' скинуто.', true);
    SK.store.save();
  }
  function resetAll() {
    SK.store.state.events.forEach(function (e) { if (e.ref && /^(dev|ctrl|feed|ups|link|poe):/.test(e.ref)) SEC.resolve(e.ref, 'скинуто'); });
    SK.store.state.sim = { cab: {}, ctrl: {}, flags: {} }; SK.store.state.faults = {};
    SEC.addEvent('sim_ok', null, 'Усі імітації несправностей скинуто.', true); SK.store.save();
  }
  /* Порогові події по шафах (раз на тік) */
  function check(date) {
    var F = sim().flags;
    REG.cabinets.forEach(function (c) {
      var x = ctx(date).cab[c.id];
      if (!x.feedOk && x.online && x.batt <= 20 && !F['batt-' + c.id]) { F['batt-' + c.id] = 1; SEC.addEvent('cab_power', null, 'Шафа ' + c.id + ': ДБЖ ' + x.batt + ' % (~' + x.leftMin + ' хв).', false, 'batt:' + c.id); }
      if (!x.online && !F['off-' + c.id]) { F['off-' + c.id] = 1; SEC.addEvent('cab_off', null, 'Шафа ' + c.id + ' знеструмлена: контролери, зчитувачі й датчики поверху недоступні. Замки — у безпечному стані за проєктом.', false, 'off:' + c.id); }
      if (x.online) delete F['off-' + c.id];
      if (x.feedOk) delete F['batt-' + c.id];
      if (x.poeSw && !x.poe && !F['poe-' + c.id]) {
        F['poe-' + c.id] = 1;
        var lost = REG.devices.filter(function (d) { return d.cabinet === c.id && poeInst(d); });
        var cnt = {}; lost.forEach(function (d) { cnt[d.kind] = (cnt[d.kind] || 0) + 1; });
        SEC.addEvent('cab_power', null, 'Шафа ' + c.id + ': PoE-комутатори без 230 В — вимкнулися ' + (cnt.camera || 0) + ' камер, ' + ((cnt.wifi || 0) + (cnt.wifiHd || 0)) + ' точок Wi-Fi, ' +
          ((cnt.counter || 0) + (cnt.counterDoor || 0)) + ' лічильників людей; зв’язку шафи із серверною немає. Контролери працюють від ДБЖ шафи.', false, 'poe:' + c.id);
      }
      if (x.poe && F['poe-' + c.id]) { delete F['poe-' + c.id]; SEC.resolve('poe:' + c.id, 'живлення PoE відновлено'); }
    });
    SEC.autoResolve(date);
  }

  /* Демонстрація: по одній несправності кожного виду в шафі cabId */
  function demo(cabId) {
    cabId = cabId || 'ЩА-А2'; resetAll();
    var devs = REG.devices.filter(function (d) { return d.cabinet === cabId; });
    var co2 = devs.filter(function (d) { return d.kind === 'co2'; })[0], leak = devs.filter(function (d) { return d.kind === 'leak'; })[0];
    var hy = SK.wiring.instances(cabId).filter(function (i) { return i.model === 'Atom Hydrogen'; })[0];
    if (co2) toggleDevice(co2);
    if (hy) toggleCtrl(hy);
    if (leak) trigger(leak);
    toggleCabFeed(cabId);
    return co2;
  }

  return { deviceIssue: deviceIssue, ctx: ctx, unpowered: unpowered, poeInst: poeInst, INFRA: INFRA, demo: demo, ctrlState: ctrlState, portState: portState, summary: summary, TRIGGERS: TRIGGERS,
    trigger: trigger, toggleDevice: toggleDevice, toggleCtrl: toggleCtrl, toggleCabFeed: toggleCabFeed, toggleCabUps: toggleCabUps,
    toggleCabLink: toggleCabLink, resetCab: resetCab, resetAll: resetAll, check: check, cab: function (id) { return sim().cab[id] || {}; },
    ctrlDown: function (id) { return !!sim().ctrl[id]; } };
})();
