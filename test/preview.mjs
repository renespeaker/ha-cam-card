// Vorschau-Bilder mit ausgedachten Beispieldaten: npm run build && node test/preview.mjs  → docs/vorschau*.png
// Kamerabilder sind gezeichnete Platzhalter, keine echten Aufnahmen; die Hausansicht kommt ohne Hausbild aus.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const card = readFileSync('dist/ha-cam-card.js', 'utf8');
const NOW = new Date('2026-12-16T07:44:00+01:00');

// Gezeichnete Platzhalter statt Kamerabildern.
const scene = (sky, ground, glow) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient><radialGradient id="l" cx="0.5" cy="0.35" r="0.35"><stop offset="0" stop-color="#e8d9b0" stop-opacity="${glow}"/><stop offset="1" stop-color="#e8d9b0" stop-opacity="0"/></radialGradient></defs><rect width="640" height="360" fill="url(#s)"/><rect y="200" width="640" height="160" fill="${ground}"/><rect width="640" height="360" fill="url(#l)"/></svg>`;
const person = (bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${bg}"/><circle cx="320" cy="170" r="62" fill="#e3c6a4"/><path d="M170 480 C170 320 470 320 470 480Z" fill="#4c6a8c"/></svg>`;
const uri = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const LIVE = {
  haustuer: scene(['#1d2731', '#2c3640'], '#303840', 0.5),
  terrasse_links: scene(['#26313a', '#3a4650'], '#3b4a3a', 0),
  terrasse_rechts: scene(['#2a3540', '#46525c'], '#435240', 0.35),
};

function makeHass(dark, open) {
  const at = (min) => new Date(NOW.getTime() - min * 60000).toISOString();
  const s = (entity_id, state, attributes = {}, min = 30) => [entity_id, { entity_id, state, attributes, last_changed: at(min), last_updated: at(min) }];
  const states = Object.fromEntries([
    s('camera.haustuer', 'idle', { friendly_name: 'Haustür', entity_picture: PIC.haustuer }),
    s('image.tuerstation_letztes_klingeln', at(46), { entity_picture: PIC.ring }, 46),
    s('image.tuerstation_letzte_bewegung', at(32), { entity_picture: PIC.motion }, 32),
    s('camera.tuerstation_letzte_bewegung', 'idle', { entity_picture: PIC.motion }),
    s('binary_sensor.terrasse_links_bewegung', 'on', { device_class: 'motion' }, 13),
    s('binary_sensor.terrasse_rechts_bewegung', 'off', { device_class: 'motion' }, 12),
    s('light.terrasse_links', 'on', { brightness: 178 }),
    s('light.terrasse_rechts', 'off', {}),
    s('binary_sensor.terrassentuer', open ? 'on' : 'off', { device_class: 'door' }, open ? 3 : 545),
    s('binary_sensor.garagentor', 'off', { device_class: 'garage_door' }, 89),
    s('binary_sensor.garage_bewegung', 'off', { device_class: 'motion' }, 90),
    s('button.tuer_nachtsicht', 'unknown'),
    s('button.tuer_oeffner', 'unknown'),
  ]);
  // Verlauf heute: Bewegungen auf den Terrassen und zwei Klingeln
  const day0 = new Date(NOW);
  day0.setHours(0, 0, 0, 0);
  const t = (h, m) => (day0.getTime() + (h * 60 + m) * 60000) / 1000;
  const flips = (list) => list.flatMap(([h, m]) => [{ s: 'on', lu: t(h, m) }, { s: 'off', lu: t(h, m + 2) }]);
  const hist = {
    'binary_sensor.terrasse_links_bewegung': flips([[1, 12], [2, 40], [4, 5], [5, 50], [6, 2], [6, 20], [6, 31], [7, 31]]),
    'binary_sensor.terrasse_rechts_bewegung': flips([[3, 15], [5, 58], [6, 10], [6, 25]]),
    'binary_sensor.garage_bewegung': flips([[6, 14]]),
    'image.tuerstation_letzte_bewegung': [{ s: 'x', lu: t(6, 40) }, { s: 'y', lu: t(7, 12) }],
    'image.tuerstation_letztes_klingeln': [{ s: 'a', lu: t(0, 0) }, { s: 'b', lu: t(6, 58) }],
  };
  return {
    states,
    themes: { darkMode: dark },
    callWS: async (msg) => (msg.type === 'history/history_during_period' ? hist : null),
    callService: async () => {},
  };
}

const CONFIG = {
  height: '1024px',
  main: { name: 'Haustür', camera: 'camera.haustuer', talk: true, buttons: [{ entity: 'button.tuer_nachtsicht', name: 'Nachtsicht', icon: 'mdi:weather-night' }, { entity: 'button.tuer_oeffner', name: 'Tür öffnen', icon: 'mdi:lock-open-variant', hold: true }] },
  doorbell: { name: 'Klingel', image: 'image.tuerstation_letztes_klingeln' },
  motion: { name: 'Bewegung', camera: 'camera.tuerstation_letzte_bewegung', image: 'image.tuerstation_letzte_bewegung' },
  cameras: [
    { name: 'Terrasse links', stream: 'terrasse_links', motion: 'binary_sensor.terrasse_links_bewegung', light: 'light.terrasse_links' },
    { name: 'Terrasse rechts', stream: 'terrasse_rechts', motion: 'binary_sensor.terrasse_rechts_bewegung', light: 'light.terrasse_rechts' },
  ],
  sensors: [
    { entity: 'binary_sensor.terrasse_links_bewegung', name: 'Terrasse links' },
    { entity: 'binary_sensor.terrasse_rechts_bewegung', name: 'Terrasse rechts' },
    { entity: 'image.tuerstation_letzte_bewegung', name: 'Haustür', kind: 'event' },
    { entity: 'binary_sensor.terrassentuer', name: 'Terrassentür' },
    { entity: 'binary_sensor.garagentor', name: 'Garagentor' },
    { entity: 'binary_sensor.garage_bewegung', name: 'Garage' },
  ],
};
const PIC = { haustuer: uri(LIVE.haustuer), ring: uri(person('#5d6b78')), motion: uri(person('#3e4a55')) };
const day0 = new Date(NOW);
day0.setHours(0, 0, 0, 0);
const RINGS = [
  { t: day0.getTime() - (24 - 18) * 3600000 + 21 * 60000, src: uri(person('#4a5866')) },
  { t: day0.getTime() - (24 - 12) * 3600000 + 5 * 60000, src: uri(person('#56606a')) },
];

const shots = [['docs/vorschau.png', false, false], ['docs/vorschau-dunkel.png', true, true]];
const browser = await chromium.launch();
for (const [file, dark, open] of shots) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1024 }, deviceScaleFactor: Number(process.env.DSF || 1), timezoneId: 'Europe/Berlin', locale: 'de-DE' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => console.log('Seitenfehler:', e.message));
  await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><body></body>' }));
  await page.goto('http://preview.local/');
  await page.setContent(`<html><head><meta charset="utf-8"></head><body style="margin:0"><div id="w" style="width:1280px;height:1024px"></div>
    <script>
    localStorage.setItem('ha-cam-card.rings', ${JSON.stringify(JSON.stringify(RINGS))});
    const LIVE = ${JSON.stringify(Object.fromEntries(Object.entries(LIVE).map(([k, v]) => [k, uri(v)])))};
    // Platzhalter für die WebRTC-Karte: zeigt ein gezeichnetes Bild statt eines Livebilds.
    customElements.define('webrtc-camera', class extends HTMLElement {
      setConfig(c) { const k = c.url || c.streams?.[0]?.url || String(c.entity || '').replace('camera.', ''); this.innerHTML = '<img style="width:100%;height:100%;object-fit:cover;display:block" src="' + (LIVE[k] || LIVE.haustuer) + '">'; }
      set hass(h) {}
    });
    </script><script>${card}</script><script>
    const NOW = new Date(${NOW.getTime()}); const PIC = ${JSON.stringify(PIC)};
    const el = document.createElement('ha-cam-card');
    el.setConfig(${JSON.stringify({ ...CONFIG, theme: dark ? 'dark' : 'light' })});
    document.getElementById('w').appendChild(el);
    el.hass = (${makeHass.toString()})(${dark}, ${open});
    </script></body></html>`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: file });
  await ctx.close();
  console.log(file);
}
await browser.close();
