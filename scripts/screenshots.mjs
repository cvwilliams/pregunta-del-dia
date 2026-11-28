// Takes the README and install-dialog screenshots from a running preview build.
// Run with `make screenshots`, which starts the preview and runs this in a container
// with Chromium and puppeteer-core. Every shot starts from the same saved deck, so
// they come out the same each time.
//
//   node screenshots.mjs <app url> <readme dir> <manifest dir>
import puppeteer from 'puppeteer-core';

const [APP = 'http://localhost:4173/', README = '/readme', MANIFEST = '/manifest'] = process.argv.slice(2);
const KEY = 'pregunta-del-dia';
const PHONE = { width: 390, height: 844 };

// Drawn cards, oldest first, as [id, days ago, hour]. The last is on the table.
const HISTORY = [
  ['q0074', 4, 20], // Tiempo libre
  ['q2374', 4, 21], // Relaciones
  ['q3489', 1, 9], //  Cultura y viajes
  ['q2701', 1, 19], // Trabajo y estudios
  ['q1478', 0, 8], //  Comida
  ['q1067', 0, 13], // Día a día
  ['q4363', 0, 18], // Imagina
];
const SAVED = ['q3489', 'q1067'];

const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--lang=es-ES'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A fresh page with the demo deck loaded: `table` is the card face up (or none), on deck `deckId`. */
async function open({ viewport, scale, dark = false, table = true, deckId = 'imagina' }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.emulateTimezone('Europe/Madrid');
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }]);
  await page.setViewport({ ...viewport, deviceScaleFactor: scale });
  // The first visit creates a shuffled deck; then swap in the demo history.
  await page.goto(APP, { waitUntil: 'networkidle0' });
  await page.evaluate(
    (key, history, saved, table, deckId) => {
      const s = JSON.parse(localStorage.getItem(key));
      const ids = history.map(([id]) => id);
      const at = (daysAgo, hour) => {
        const d = new Date();
        d.setDate(d.getDate() - daysAgo);
        d.setHours(hour, 0, 0, 0);
        return Math.min(d.getTime(), Date.now() - 60_000);
      };
      const today = Math.floor(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) / 864e5);
      s.order = s.order.filter((id) => !ids.includes(id));
      s.history = history.map(([id, daysAgo, hour]) => ({ id, at: at(daysAgo, hour) }));
      s.current = table ? ids[ids.length - 1] : null;
      s.saved = saved;
      s.deckId = deckId;
      // A five-day streak.
      s.days = [4, 3, 2, 1, 0].map((n) => ({ day: today - n, draws: 2 }));
      localStorage.setItem(key, JSON.stringify(s));
    },
    KEY,
    HISTORY,
    SAVED,
    table,
    deckId,
  );
  await page.reload({ waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(1500);
  return { page, ctx };
}

async function clickText(page, selector, text) {
  const ok = await page.evaluate(
    (selector, text) => {
      const el = [...document.querySelectorAll(selector)].find((b) => (b.textContent + (b.getAttribute('aria-label') ?? '')).includes(text));
      el?.click();
      return !!el;
    },
    selector,
    text,
  );
  if (!ok) throw new Error(`No ${selector} with "${text}"`);
  await sleep(600);
}

async function shot(path, options, act) {
  const { page, ctx } = await open(options);
  if (act) await act(page);
  // Leave nothing focused or hovered (no focus rings in the picture).
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
  await page.screenshot({ path, type: 'webp', quality: 82 });
  await ctx.close();
  console.log('wrote', path);
}

const help = (page) => clickText(page, '.pdd__card button', 'Ayuda');
const historyList = async (page) => {
  await clickText(page, 'button', 'Historial');
  await clickText(page, '.pdd__segmented button', 'Lista');
};

// README: the deck, the card on the table, a card with its help in dark mode, and the history.
await shot(`${README}/deck.webp`, { viewport: PHONE, scale: 2, table: false, deckId: 'todas' });
await shot(`${README}/card.webp`, { viewport: PHONE, scale: 2 });
await shot(`${README}/help-dark.webp`, { viewport: PHONE, scale: 2, dark: true, deckId: 'dia-a-dia' }, async (page) => {
  // The Día a día card, from earlier today, back on the table.
  await page.evaluate((key) => {
    const s = JSON.parse(localStorage.getItem(key));
    s.current = 'q1067';
    localStorage.setItem(key, JSON.stringify(s));
  }, KEY);
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(1500);
  await help(page);
});
await shot(`${README}/history.webp`, { viewport: PHONE, scale: 2 }, historyList);

// The install dialog (sizes as in vite.config.ts).
await shot(`${MANIFEST}/narrow-deck.webp`, { viewport: PHONE, scale: 3, table: false, deckId: 'todas' });
await shot(`${MANIFEST}/narrow-card.webp`, { viewport: PHONE, scale: 3 }, help);
await shot(`${MANIFEST}/wide-card.webp`, { viewport: { width: 1280, height: 800 }, scale: 1.5 });

await browser.close();
