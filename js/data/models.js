/* Єдиний реєстр моделей обладнання «Розумного корпусу».
 *
 * Звідси беруть модель усі частини інтерфейсу: схема комутації, картка пристрою, підказка на карті,
 * модель кімнати, «Обладнання», енергопаспорти, кошторис, журнали CSV, документ .docx.
 * Змінити модель — тут, в одному місці.
 *
 * m    — коротка назва моделі (так вона пишеться на схемах і в картках)
 * spec — ключові характеристики, важливі для підключення
 * bus  — як пристрій підключено до системи
 * url  — сторінка виробника / паспорт (порожньо — перевіреного посилання немає)
 * ex   — наявне обладнання будівлі (система лише керує ним)
 */
SK.models = (function () {
  var BY_KIND = {
    /* ---- Датчики ---- */
    pir:       { m: 'Dahua ARD1112C', spec: 'стельовий PIR 360°, сухий контакт, 12 В, ≤ 30 мА', bus: 'DI Atom Krypton',
                 url: 'https://www.dahuasecurity.com/it/products/All-Products/Alarms/Wired-Alarm/Detectors/ARD1112C' },
    temp:      { m: 'DS18B20', spec: 'цифровий термодатчик у гільзі, ±0,5 °C, адресний', bus: 'шина 1-Wire Atom Krypton',
                 url: 'https://www.analog.com/en/products/ds18b20.html' },
    co2:       { m: 'Belimo P-22RT', spec: 'кімнатний NDIR CO₂ + T + RH, 24 В, 0,5 Вт', bus: 'Modbus RTU (RS-485) Atom Cobalt',
                 url: 'https://belimo.com/mam/general-documents/datasheets/en-gb/belimo_P-22RT..-1U00A-2_datasheet_en-gb.pdf' },
    pm:        { m: 'Renke RS-PM-N01-2', spec: 'лазерний PM2.5 / PM10, 10–30 В', bus: 'Modbus RTU (RS-485) Atom Cobalt',
                 url: 'https://www.renkeer.com/product/particulate-matter-sensor/' },
    counter:   { m: 'Milesight VS121-P', spec: 'AI-лічильник людей у зоні, 4,5 Вт', bus: 'Ethernet + PoE 802.3af',
                 url: 'https://www.milesight.com/iot/product/lorawan-sensor/vs121' },
    counterDoor: { m: 'Milesight VS133-P', spec: 'ToF-лічильник проходів над дверима, 9,4 Вт', bus: 'Ethernet + PoE 802.3at',
                 url: 'https://resource.milesight.com/milesight/iot/document/vs133-p-datasheet-en.pdf' },
    /* ---- Світло й клімат ---- */
    light:     { m: 'Mean Well LCM-60', spec: 'LED-драйвер 60 Вт, струм 0,5–1,4 А, диммування 0–10 В', bus: 'вихід DIM 0–10 В Atom Krypton',
                 url: 'https://ie.rs-online.com/web/p/led-drivers/7717724' },
    hvac:      { m: 'фанкойл / ПВУ будівлі', spec: 'наявне обладнання; вхід швидкості 0–10 В', bus: 'вихід AO 0–10 В Atom Hydrogen', ex: true, url: '' },
    blinds:    { m: 'Somfy Sonesse 40 RS485', spec: 'трубчастий привід жалюзі, 120 Вт у русі', bus: 'два реле (вгору / вниз) Atom Ferrum',
                 url: 'https://www.somfy.co.uk/products/1240557/sonesse-40-rs-485-6-20' },
    sockets:   { m: 'ABB ESB20-20N', spec: 'модульний контактор 20 А, 2 НВ, котушка 230 В', bus: 'реле Atom Ferrum', url: '' },
    exhaust:   { m: 'Vents ТТ ПРО 250', spec: 'канальний змішаний вентилятор, регулювання швидкості', bus: 'вихід FAN Atom Helium', url: '' },
    /* ---- Дошки й табло ---- */
    board:     { m: 'Hikvision DS-D5B75RB/EL', spec: '75″ інтерактивна панель 4K, середня 210 Вт', bus: 'Ethernet (живлення 230 В)',
                 url: 'https://www.hikvision.com/content/dam/hikvision/en/support/regional-materials/moldova/Datasheet_DS-D5B75RB_ES_20240506.pdf' },
    signage:   { m: 'Samsung QB55C', spec: '55″ 4K, вбудований плеєр Tizen, режим 16/7', bus: 'Ethernet (живлення 230 В)',
                 url: 'https://www.dateks.lv/en/cenas/lielformata-displeji/1038729-samsung-qb55c' },
    panel:     { m: 'Qbic TD-1060 Slim', spec: '10,1″ сенсорна панель Android, Wi-Fi, застосунок i3 Home', bus: 'Wi-Fi',
                 url: 'https://docs.smartsign.se/docs/room/intro/Technical_specifications' },
    /* ---- Доступ ---- */
    finger:    { m: 'ZKTeco FR1500S + Tyto LM-280-LED', spec: 'зчитувач відбитків і карт (OSDP 2.1.7) + електромагнітний замок 280 кг, 12 В', bus: 'OSDP → ZKTeco Atlas-460; замок — реле Atom Argon',
                 url: 'https://www.zkteco.com/en/FRSeries/FR1500S' },
    turnstile: { m: 'ZKTeco TS2000 Pro + FR1500S', spec: 'турнікет-трипод із біометричним зчитувачем', bus: 'OSDP → ZKTeco Atlas-460; дозвіл — реле Atom Argon', url: '' },
    /* ---- Безпека ---- */
    door:      { m: 'ІО 102-20/А2П', spec: 'магнітоконтактний сповіщувач (геркон), пасивний', bus: 'DI Atom Argon', url: '' },
    leak:      { m: 'Jablotron LD-12', spec: 'електродний датчик затоплення, 12 В, вихід 200 мА', bus: 'DI Atom Argon',
                 url: 'https://jablotron.com/en/produkt/flood-detector-184' },
    vape:      { m: 'HALO Smart Sensor 3C', spec: 'детектор вейпу, диму, THC і шуму, 11 Вт', bus: 'Ethernet + PoE 802.3af, тривога — DI Atom Argon',
                 url: 'https://www.pelco.com/fs/documents/pelco-halo-smart-sensor-3c-3pc-specsheet-en-100626.pdf' },
    camera:    { m: 'Hikvision DS-2CD2143G2-IU', spec: '4 Мп купольна, ІЧ 30 м, ≤ 6,5 Вт', bus: 'Ethernet + PoE 802.3af',
                 url: 'https://www.hikvision.com/ro/products/IP-Products/Network-Cameras/acusense-series/ds-2cd2143g2-iu' },
    nvr:       { m: 'Hikvision DS-7732NXI-K4', spec: '32 канали, 4 HDD, вхідний потік до 256 Мбіт/с', bus: 'Ethernet, серверна',
                 url: 'https://assets.hikvision.com/prd/normal/all/doc/m000160265/DS-7732NXI-K4_VPro_Datasheet_20260205.pdf' },
    /* ---- Мережа ---- */
    wifi:      { m: 'UniFi U7 Pro', spec: 'Wi-Fi 7, 300+ клієнтів, макс. 21 Вт', bus: 'Ethernet + PoE+', url: 'https://techspecs.ui.com/unifi/wifi/u7-pro' },
    wifiHd:    { m: 'UniFi U7 Pro Max', spec: 'Wi-Fi 7 для щільних залів, макс. 25 Вт', bus: 'Ethernet + PoE+', url: 'https://techspecs.ui.com/unifi/wifi/u7-pro-max' },
    pcsw:      { m: 'UniFi Pro Max 48', spec: '48 × 1G/2,5G, 4 × 10G SFP+', bus: 'оптика 10G до ядра', url: 'https://techspecs.ui.com/unifi/switching/usw-pro-max-48' },
    gateway:   { m: 'UniFi Gateway Enterprise', spec: 'шлюз / міжмережевий екран, IPS 12,5 Гбіт/с, до 5 WAN', bus: 'оптика 10G', url: 'https://techspecs.ui.com/unifi/advanced-hosting/uxg-enterprise' },
    core:      { m: 'UniFi Hi-Capacity Aggregation', spec: '28 × 10G SFP+, 4 × 25G', bus: 'оптика 10G до шаф', url: 'https://techspecs.ui.com/unifi/switching/usw-pro-aggregation' },
    modem5g:   { m: 'UniFi 5G Max', spec: 'модем 5G/4G (Київстар + Vodafone), макс. 14,5 Вт', bus: 'Ethernet + PoE', url: 'https://techspecs.ui.com/unifi/integrations/u5g-max' },
    ont:       { m: 'ONT провайдера', spec: 'термінал оптичного вводу Vega Telecom / Датагруп-Volia', bus: 'оптика OS2', ex: true, url: '' },
    /* ---- Шафи, сервер, диспетчерська ---- */
    cabinet:   { m: 'E.NEXT e.mbox IP54', spec: 'металева шафа з DIN-рейками, автоматами й клемами', bus: 'живлення від ГРЩ, оптика до ядра', url: '' },
    server:    { m: 'Dell PowerEdge R360', spec: 'сервер 1U: платформа «Розумного корпусу», MQTT-брокер, БД', bus: 'Ethernet 10G, серверна', url: '' },
    accsrv:    { m: 'ASUS NUC 14 Pro', spec: 'міні-ПК: архів подій і резерв шаблонів ZKTeco Atlas', bus: 'Ethernet, серверна', url: '' },
    console:   { m: '2 × Samsung QB55C + ПК', spec: 'відеостіна диспетчера 2 × 55″ і робоча станція', bus: 'Ethernet', url: '' },
    /* ---- Резервне живлення ---- */
    upsc:      { m: 'Ever Powerline Green 20-33', spec: 'онлайн-ДБЖ 20 кВА, 3 фази', bus: 'Modbus RTU Atom Cobalt',
                 url: 'https://220volt.com.ua/ua/istochniki-besperebojnogo-pitaniya/typearhetekturi_neprerivnogo-dejstviya/?page=3' },
    upscab:    { m: 'Mean Well DRC-100B + 2 × 17 А·год', spec: 'DIN-БЖ 27,6 В із зарядом АКБ, ~6 год автономії', bus: 'Modbus RTU Atom Cobalt', url: '' },
    meter:     { m: 'i3 Engineering i3-EM-1', spec: 'облік енергії поверху, 3 фази, < 2 Вт', bus: 'входи CT Atom Carbon',
                 url: 'https://i3engineering.com/accessories-ua/energy-meter-i3-em-1' },
    ats:       { m: 'ABB TruONE', spec: 'автоматичний ввід резерву в ГРЩ', bus: 'Modbus RTU Atom Cobalt + DI Atom Argon', url: '' },
    gen:       { m: 'Aksa APD-75A', spec: 'ДГУ 60 кВА в кожусі, автозапуск', bus: 'Modbus RTU Atom Cobalt + DI Atom Argon',
                 url: 'https://220volt.com.ua/ua/generatory/maksimalnaya_moschnost_block__60/' },
    /* ---- Територія ---- */
    parking:   { m: 'Milesight UG65 + EM400-MUD', spec: 'шлюз LoRaWAN і датчики паркомісць на батареях', bus: 'Modbus RTU Atom Cobalt', url: '' },
    bench:     { m: 'Steora Smart Bench', spec: 'сонячна лавка: USB-зарядка, підсвітка', bus: 'вихід DIM Atom Krypton', url: '' },
    pole:      { m: 'LED-світильник 40 Вт + PIR', spec: 'вуличний світильник із датчиком руху', bus: 'вихід DIM Atom Krypton', url: '' }
  };

  /* Модулі в шафах (контролери й комутатори) */
  var CTRL = {
    'Atom Krypton + R12': { m: 'i3 Engineering Atom Krypton + R12', url: 'https://i3engineering.com/atom-series' },
    'Atom Carbon + R12':  { m: 'i3 Engineering Atom Carbon + R12', url: 'https://i3engineering.com/atom-series' },
    'Atom Ferrum + R12':  { m: 'i3 Engineering Atom Ferrum + R12', url: 'https://i3engineering.com/atom-series' },
    'Atom Helium + R12':  { m: 'i3 Engineering Atom Helium + R12', url: 'https://i3engineering.com/atom-series' },
    'Atom Hydrogen':      { m: 'i3 Engineering Atom Hydrogen', url: 'https://i3engineering.com/atom-series' },
    'Atom Argon':         { m: 'i3 Engineering Atom Argon', url: 'https://i3engineering.com/atom-series' },
    'Atom Cobalt':        { m: 'i3 Engineering Atom Cobalt', url: 'https://i3engineering.com/atom-series' },
    'ZKTeco Atlas-460':   { m: 'ZKTeco Atlas-460', spec: '4 двері, 8 зчитувачів OSDP / відбитків, 5000 користувачів, PoE',
                            url: 'https://www.zkteco.com/en/Atlas_Series/Atlas-Bio-Series' },
    'UniFi Pro Max 24 PoE': { m: 'UniFi Pro Max 24 PoE', url: 'https://techspecs.ui.com/unifi/switching/usw-pro-max-24-poe' }
  };

  function of(x) { var k = typeof x === 'string' ? x : x && x.kind; return BY_KIND[k] || null; }
  /* Назва моделі (рядок) */
  function m(x) { var o = of(x); return o ? o.m : ''; }
  /* Текст «назва · модель» — для підказок, CSV, .docx */
  function full(name, x) { var mm = m(x); return mm ? name + ' · ' + mm : name; }
  /* HTML-мітка моделі для інтерфейсу */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function tag(x, cls) { var mm = m(x); return mm ? '<span class="mdl' + (cls ? ' ' + cls : '') + '" title="Модель обладнання">' + esc(mm) + '</span>' : ''; }
  /* Посилання на паспорт моделі (або просто назва) */
  function link(x) { var o = of(x); if (!o) return ''; return o.url ? '<a href="' + esc(o.url) + '" target="_blank" rel="noopener">' + esc(o.m) + ' ↗</a>' : esc(o.m); }

  return { BY_KIND: BY_KIND, CTRL: CTRL, of: of, m: m, full: full, tag: tag, link: link };
})();
