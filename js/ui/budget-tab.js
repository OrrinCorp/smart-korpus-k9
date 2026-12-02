/* Розділ «Кошторис»: разові витрати на весь проєкт, експлуатація на рік, окупність, параметри розрахунку. */
SK.budgetTab = (function () {
  var U = SK.util, SEC = SK.security, esc = U.esc, $ = U.$;
  function D() { return SK.dashboard; }
  function uah(v) { return U.fmt(Math.round(v), 0) + ' грн'; }
  function mln(v) { return U.fmt(v / 1e6, 2) + ' млн грн'; }
  var KEYS = ['usd', 'eur', 'imp', 'impEU', 'mount', 'isp1Gb', 'isp2Gb', 'sim', 'kwh', 'diesel', 'outH', 'maint'];

  function render(p) {
    var B = SK.budget, NP = SK.netplan, kpi = D().kpi, canEd = SEC.can('scenario');
    var C = B.capex(), O = B.opex(C), PB = B.payback(), pp = C.p;
    var h = '<h2>Кошторис проєкту</h2><div class="muted small">Скільки коштує реалізація «Розумного корпусу К9» повністю: обладнання всіх систем, кабелі за трасами, монтаж, ' +
      'а також експлуатація на рік і окупність. Кількості беруться з моделі корпусу, тому кошторис змінюється разом із проєктом. <span class="demo-badge">розрахунок</span></div>';

    h += '<div class="kpis" style="margin-top:8px">' + kpi(mln(C.total), 'реалізація разом (обладнання + кабелі + монтаж)', 'var(--accent)') +
      kpi(mln(O.year), 'експлуатація на рік') + kpi(mln(C.total + O.year), 'перший рік разом') +
      kpi(PB.years ? U.fmt(PB.years, 1) + ' р.' : 'немає', 'окупність лише за енергією', PB.years ? null : 'var(--warn)') + '</div>';

    /* Структура витрат — смуги */
    var max = Math.max.apply(null, C.groups.map(function (g) { return g.sum; }));
    h += '<h3>Структура разових витрат</h3><div class="bud-bars">' + C.groups.slice().sort(function (a, b) { return b.sum - a.sum; }).map(function (g) {
      return '<div class="bud-bar"><span class="bb-n">' + esc(g.name) + '</span><span class="bb-t"><i style="width:' + (g.sum / max * 100).toFixed(1) + '%"></i></span>' +
        '<span class="bb-v">' + mln(g.sum) + ' · ' + Math.round(g.sum / C.equipment * 100) + ' %</span></div>';
    }).join('') + '</div>' +
      '<div class="small muted">Обладнання й кабелі — ' + mln(C.equipment) + ', монтаж і пусконалагодження ' + pp.mount + ' % — ' + mln(C.mount) + '. ' +
      'Частка позицій з оцінкою (немає публічної ціни) — <b>' + Math.round(C.estShare * 100) + ' %</b> вартості обладнання.</div>';

    /* Детально по групах */
    h += '<h3>Детально за системами</h3>';
    C.groups.forEach(function (g) {
      h += '<details class="sec" data-key="bud-' + g.id + '"><summary><h4 style="margin:0">' + esc(g.name) + ' · ' + uah(g.sum) + '</h4></summary>' +
        '<div class="tw"><table class="t"><thead><tr><th>Позиція</th><th style="text-align:right">К-сть</th><th style="text-align:right">Ціна, грн</th><th style="text-align:right">Сума, грн</th></tr></thead><tbody>' +
        g.items.map(function (x) {
          return '<tr><td class="small">' + esc(x.name) + '<div class="muted">' + (x.src ? '<a href="' + esc(x.src) + '" target="_blank" rel="noopener">' + esc(x.how) + ' ↗</a>' : '<span class="src-ref">оцінка</span> ' + esc(x.how)) + '</div></td>' +
            '<td class="small" style="text-align:right;white-space:nowrap">' + U.fmt(x.q, 0) + ' ' + (x.unit || 'шт.') + '</td><td class="small" style="text-align:right">' + U.fmt(Math.round(x.u), 0) + '</td>' +
            '<td class="small" style="text-align:right">' + U.fmt(Math.round(x.sum), 0) + '</td></tr>';
        }).join('') + '</tbody></table></div></details>';
    });
    h += '<table class="t" style="margin-top:6px"><tbody>' +
      '<tr><td class="small">Обладнання й кабелі</td><td class="small" style="text-align:right">' + uah(C.equipment) + '</td></tr>' +
      '<tr><td class="small">Монтаж і пусконалагодження, ' + pp.mount + ' %</td><td class="small" style="text-align:right">' + uah(C.mount) + '</td></tr>' +
      '<tr><td class="small"><b>Разом реалізація</b></td><td class="small" style="text-align:right"><b>' + uah(C.total) + '</b></td></tr></tbody></table>';

    /* Експлуатація */
    h += '<h3>Експлуатація на рік</h3><div class="tw"><table class="t"><tbody>' + O.rows.map(function (r) {
      return '<tr><td class="small">' + esc(r.name) + '<div class="muted">' + (r.src ? '<a href="' + esc(r.src) + '" target="_blank" rel="noopener">' + esc(r.how) + ' ↗</a>' : '<span class="src-ref">оцінка</span> ' + esc(r.how)) + '</div></td>' +
        '<td class="small" style="text-align:right">' + uah(r.y) + '</td></tr>';
    }).join('') + '<tr><td class="small"><b>Разом на рік</b></td><td class="small" style="text-align:right"><b>' + uah(O.year) + '</b><div class="muted">' + uah(O.year / 12) + ' на місяць</div></td></tr></tbody></table></div>';

    /* Окупність */
    h += '<h3>Окупність</h3><table class="t"><tbody>' +
      '<tr><td class="small">Автоматика заощаджує електроенергії (модель «з автоматикою / без», ' + U.fmt(Math.round(PB.savedWeekKwh), 0) + ' кВт·год за тиждень × 52 × 0,85)</td><td class="small" style="text-align:right">' + U.fmt(Math.round(PB.savedKwh), 0) + ' кВт·год/рік</td></tr>' +
      '<tr><td class="small">Це в грошах за тарифом ' + pp.kwh + ' грн/кВт·год</td><td class="small" style="text-align:right;color:var(--good)">+ ' + uah(PB.savedUAH) + '</td></tr>' +
      '<tr><td class="small">Власне споживання обладнання системи (контролери, мережа, камери, сервер, датчики)</td><td class="small" style="text-align:right;color:var(--bad)">− ' + uah(O.rows[3].y) + '</td></tr>' +
      '<tr><td class="small"><b>Чиста економія енергії</b></td><td class="small" style="text-align:right"><b>' + (PB.netUAH >= 0 ? '+ ' : '− ') + uah(Math.abs(PB.netUAH)) + '</b></td></tr></tbody></table>' +
      '<div class="alert ' + (PB.years ? 'good' : 'warn') + '">' + (PB.years
        ? 'За самою економією електроенергії реалізація окупається за ≈ <b>' + U.fmt(PB.years, 1) + ' років</b> (без урахування експлуатації).'
        : 'За самою економією електроенергії проєкт <b>не окупається</b>: обладнання системи споживає більше, ніж автоматика заощаджує на світлі, ПК і клімату. ' +
          'Цінність проєкту — безпека, доступ, резервне живлення, зв’язок і керованість корпусу, а не прибуток. Найдорожчі статті, які варто переглянути, — у «Структурі витрат».') + '</div>';

    /* Параметри */
    function inp(k, step, w) { return '<input type="number" class="bud-in" data-np="' + k + '" value="' + pp[k] + '" step="' + step + '" style="width:' + (w || 86) + 'px"' + (canEd ? '' : ' disabled') + '>'; }
    h += '<h3>Параметри розрахунку</h3><div class="np-grid small">' +
      '<label>Курс, грн за $' + inp('usd', 0.1) + '</label><label>Курс, грн за €' + inp('eur', 0.1) + '</label>' +
      '<label>Ціни магазину США → Україна, ×' + inp('imp', 0.05) + '</label><label>Ціни ЄС з ПДВ → Україна, ×' + inp('impEU', 0.05) + '</label>' +
      '<label>Монтаж і ПНР, %' + inp('mount', 1) + '</label><label>Обслуговування, % на рік' + inp('maint', 0.5) + '</label>' +
      '<label>Ввід 1, грн/міс за Гбіт/с' + inp('isp1Gb', 500, 96) + '</label><label>Ввід 2, грн/міс за Гбіт/с' + inp('isp2Gb', 500, 96) + '</label>' +
      '<label>SIM модема, грн/міс' + inp('sim', 50) + '</label><label>Електроенергія, грн/кВт·год' + inp('kwh', 0.5) + '</label>' +
      '<label>Дизпаливо, грн/л' + inp('diesel', 1) + '</label><label>Робота ДГУ при відключеннях, год/рік' + inp('outH', 10) + '</label></div>' +
      (canEd ? '<button class="btn small" id="budReset" style="margin-top:6px">Повернути типові значення</button>' : '') +
      '<div class="small muted" style="margin-top:6px">Ціни Ubiquiti, Milesight і HALO — магазини США без ПДВ (× ' + pp.imp + '), Hikvision, ZKTeco, Somfy — роздріб ЄС з ПДВ (× ' + pp.impEU + '), ' +
      'кабель, замки, камери, ДГУ, ДБЖ — українські магазини. Курс — <a href="' + esc(SK.budget.SRC.eur) + '" target="_blank" rel="noopener">листопад 2026 ↗</a>. ' +
      'Контролери i3 Engineering, датчики й послуги без публічних цін позначені «оцінка» — їх треба замінити комерційними пропозиціями. ' +
      'До кошторису не входять проєктні роботи, ліцензії ПЗ, навчання персоналу й резерв на непередбачені витрати.</div>';

    p.innerHTML = h;
    p.querySelectorAll('.bud-in').forEach(function (el) { el.onchange = function () { NP.set(el.dataset.np, el.value === '' ? null : +el.value); D().renderPanel(); }; });
    var r = $('#budReset', p); if (r) r.onclick = function () { NP.reset(KEYS); U.toast('Параметри кошторису — типові'); D().renderPanel(); };
  }
  return { render: render };
})();
