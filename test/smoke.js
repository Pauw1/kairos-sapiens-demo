// Recorre una sesión completa en Chromium con el proxy simulado.
// No gasta API: finge el otro lado.
const { chromium } = require('playwright');
const path = require('path').resolve(__dirname, '..', 'index.html');

let fails = 0;
const check = (n, cond, extra = '') => {
  console.log((cond ? 'PASS ' : 'FAIL ') + n + (cond ? '' : '  << ' + extra));
  if (!cond) fails++;
};

(async () => {
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  const page = await browser.newPage();

  const sent = [];
  let failNext = 0;

  await page.route('**/kairos-proxy.rojasgpaulina.workers.dev/**', async route => {
    const body = JSON.parse(route.request().postData());
    sent.push(body);
    if (failNext > 0) { failNext--; return route.fulfill({ status: 500, body: '{}' }); }
    const last = body.messages[body.messages.length - 1].content;
    const text = /CITA:/.test(last)
      ? 'Ya está.\n\nCITA: La libertad asusta porque no trae instrucciones'
      : 'turno ' + sent.length + ' <img src=x onerror="window.__XSS=1"> **fuerte**';
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text }) });
  });

  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('file://' + path);

  // ---------- Palanka ----------
  const studio = page.locator('.studio a');
  check('el crédito de Palanka está visible', await studio.isVisible());
  check('dice "hecho en casa en Palanka Estudio"',
    (await studio.textContent()).trim() === 'hecho en casa en Palanka Estudio');
  check('enlaza a palanka.cl', await studio.getAttribute('href') === 'https://palanka.cl');
  check('el enlace abre fuera sin exponer la página',
    (await studio.getAttribute('rel') || '').includes('noopener'));

  // ---------- sesión completa: el bug del 5º mensaje ----------
  await page.fill('#nameInput', 'Pau');
  await page.click('.item-btn[data-state="lluvia"]');   // 14 mensajes
  await page.click('.enter-btn');
  await page.waitForSelector('.message.kairos .msg-bubble');

  for (let i = 1; i <= 14; i++) {
    if (i === 6) failNext = 3;                           // caída de red a mitad
    await page.fill('#msgInput', 'mensaje ' + i);
    await page.click('#sendBtn');
    if (i === 6) {
      await page.waitForSelector('.error-card');
      check('una caída de red ofrece reintentar', true);
      await page.click('.error-card .copy-quote-btn');
    }
    await page.waitForFunction(n => document.querySelectorAll('.message.kairos .msg-bubble').length >= n,
      i + 1, { timeout: 15000 });
  }

  let badFirst = 0, badAlt = 0, maxLen = 0;
  for (const r of sent) {
    const m = r.messages;
    maxLen = Math.max(maxLen, m.length);
    if (m[0].role !== 'user') badFirst++;
    for (let k = 1; k < m.length; k++) if (m[k].role === m[k - 1].role) badAlt++;
  }
  check('todo request empieza en user', badFirst === 0, badFirst + ' malformados');
  check('los roles siempre alternan', badAlt === 0, badAlt + ' saltos');
  check('el historial queda acotado', maxLen <= 11, 'max ' + maxLen);
  check('la sesión llegó entera a los 14 turnos', sent.length >= 15, sent.length + ' llamadas');

  // ---------- cierre ----------
  await page.waitForSelector('.quote-card', { timeout: 20000 });
  check('la cita se extrae limpia',
    (await page.textContent('.quote-text')).includes('La libertad asusta'));
  check('el texto previo a la cita se separa', (await page.textContent('#messages')).includes('Ya está.'));
  check('el input queda bloqueado', await page.locator('#msgInput').isDisabled());

  // ---------- seguridad ----------
  check('el HTML del modelo no se ejecuta', await page.evaluate(() => !window.__XSS));
  check('el <img> queda como texto', (await page.textContent('#messages')).includes('<img'));
  check('el markdown sigue funcionando', await page.locator('.msg-bubble strong').count() > 0);

  // ---------- nombre hostil ----------
  await page.goto('file://' + path);
  await page.fill('#nameInput', '<img src=x onerror=window.__XSS2=1>');
  await page.click('.enter-btn');
  await page.waitForSelector('.message.kairos .msg-bubble');
  await page.fill('#msgInput', 'hola');
  await page.click('#sendBtn');
  await page.waitForTimeout(800);
  check('el nombre de la persona no se ejecuta', await page.evaluate(() => !window.__XSS2));

  // ---------- móvil: la grilla no se corta ----------
  const phone = await browser.newPage({ viewport: { width: 360, height: 640 } });
  await phone.goto('file://' + path);
  await phone.waitForSelector('.item-btn');
  const grid = await phone.evaluate(() => {
    const g = document.querySelector('.item-grid');
    const labels = [...g.querySelectorAll('.item-label')];
    return {
      desborde: g.scrollWidth > g.clientWidth + 1,
      sinTexto: labels.filter(l => l.getBoundingClientRect().height === 0).length,
      pagina: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  check('la grilla no se desborda en el teléfono', !grid.desborde);
  check('todas las etiquetas se ven', grid.sinTexto === 0, grid.sinTexto + ' invisibles');
  check('la página no hace scroll lateral', !grid.pagina);
  check('se alcanza el botón entrar', await phone.locator('.enter-btn').isVisible());

  check('sin errores de JS', errors.length === 0, errors.join(' | '));

  await browser.close();
  console.log(fails === 0 ? '\nTODO VERDE' : '\n' + fails + ' FALLOS');
  process.exit(fails === 0 ? 0 : 1);
})();
