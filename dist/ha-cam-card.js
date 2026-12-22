/* ha-cam-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Logik der Kamerakarte, ohne Zugriff auf Browser oder Home Assistant.

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
};

const dayStart = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};

/** Uhrzeit mit Tagesangabe: „07:12“, „gestern 22:40“, „Mo 18:05“, „12.12. 09:00“. */
function clock(t, now) {
  if (t === null || t === undefined) return '';
  const ms = new Date(t).getTime();
  if (Number.isNaN(ms)) return '';
  const days = Math.round((dayStart(now) - dayStart(ms)) / 86400000);
  if (days <= 0) return hhmm(ms);
  if (days === 1) return `gestern ${hhmm(ms)}`;
  const d = new Date(ms);
  if (days < 7) return `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]} ${hhmm(ms)}`;
  return `${d.getDate()}.${d.getMonth() + 1}. ${hhmm(ms)}`;
}

/** Abstand zu jetzt: „gerade eben“, „vor 12 Min.“, „vor 3 Std.“, „vor 2 Tagen“. */
function ago(t, now) {
  if (t === null || t === undefined) return '';
  const ms = new Date(t).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.floor((new Date(now).getTime() - ms) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.floor(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
}

const MOTION_CLASSES = ['motion', 'occupancy', 'presence', 'moving', 'vibration'];
const OPENING_CLASSES = ['door', 'window', 'garage_door', 'opening', 'lock'];

/** Welche Art Sensor ist das? motion | opening | event | other */
function kindOf(entityId, state, override) {
  if (override) return override;
  const domain = String(entityId).split('.')[0];
  const dc = state && state.attributes && state.attributes.device_class;
  if (domain === 'camera' || domain === 'image' || domain === 'event') return 'event';
  if (domain === 'lock') return 'opening';
  if (domain === 'binary_sensor') {
    if (MOTION_CLASSES.includes(dc)) return 'motion';
    if (OPENING_CLASSES.includes(dc)) return 'opening';
    if (/beweg|motion|praesenz|presence/i.test(entityId)) return 'motion';
    if (/tur|tuer|door|fenster|window|contact|kontakt|tor/i.test(entityId)) return 'opening';
  }
  return 'other';
}

const isOn = (s) => s === 'on' || s === 'open' || s === 'unlocked' || s === 'opening';

/** Zeitpunkt eines Ereignisses: Bild-Entitäten tragen ihn als Zustand, sonst last_changed. */
function eventTime(state) {
  if (!state) return null;
  const domain = String(state.entity_id || '').split('.')[0];
  if ((domain === 'image' || domain === 'event') && state.state && !Number.isNaN(Date.parse(state.state))) {
    return Date.parse(state.state);
  }
  const t = Date.parse(state.last_changed || state.last_updated);
  return Number.isNaN(t) ? null : t;
}

/** Eine Zeile der Sensorliste: Zustandswort, Farbe, Zeitangaben. */
function sensorRow(item, state, now) {
  const kind = kindOf(item.entity, state, item.kind);
  const t = eventTime(state);
  const row = { kind, tone: '', word: '', sub: '', active: false };
  // Drei Fälle auseinanderhalten, damit man weiß, wo man suchen muss.
  if (!state) return { ...row, word: 'fehlt', tone: 'mu', sub: 'Entität nicht gefunden', missing: true };
  if (state.state === 'unavailable') return { ...row, word: 'nicht erreichbar', tone: 'mu', sub: 'Gerät offline' };
  if (state.state === 'unknown') return { ...row, word: 'kein Wert', tone: 'mu', sub: 'noch nichts gemeldet' };
  if (kind === 'motion') {
    row.active = state.state === 'on';
    row.word = row.active ? 'Bewegung' : 'ruhig';
    row.tone = row.active ? 'motion' : '';
    row.sub = row.active ? `${clock(t, now)} · ${ago(t, now)}` : `seit ${clock(t, now)}`;
  } else if (kind === 'opening') {
    row.active = isOn(state.state);
    row.word = row.active ? 'offen' : 'zu';
    if (state.state === 'locked') row.word = 'verriegelt';
    if (state.state === 'unlocked') row.word = 'entriegelt';
    row.tone = row.active ? 'bad' : 'good';
    row.sub = `seit ${clock(t, now)}`;
  } else if (kind === 'event') {
    row.word = clock(t, now);
    row.sub = ago(t, now);
  } else {
    const unit = state.attributes && state.attributes.unit_of_measurement;
    row.word = unit ? `${state.state} ${unit}` : String(state.state);
    row.sub = clock(t, now);
  }
  return row;
}

/**
 * Gesamtlage für die Kopfzeile.
 * items: [{ entity, name, kind? }], states: hass.states, ring: Zeitpunkt des letzten Klingelns
 */
function overview(items, states, now, ring = null, events = null) {
  const rows = items.map((it) => ({ ...it, st: states[it.entity], k: kindOf(it.entity, states[it.entity], it.kind) }))
    .filter((r) => r.st && r.st.state !== 'unavailable' && r.st.state !== 'unknown');
  const open = rows.filter((r) => r.k === 'opening' && isOn(r.st.state))
    .sort((a, b) => eventTime(a.st) - eventTime(b.st));
  const nowMs = new Date(now).getTime();
  const moving = rows.filter((r) => (r.k === 'motion' && r.st.state === 'on') || (r.k === 'event' && nowMs - eventTime(r.st) < 120000));
  const motions = rows.filter((r) => r.k === 'motion').sort((a, b) => eventTime(b.st) - eventTime(a.st));
  const doors = rows.filter((r) => r.k === 'opening');

  const parts = [];
  if (doors.length && !open.length) parts.push('Alle Türen zu');
  if (!moving.length && Array.isArray(events)) {
    // Aus dem Verlauf: der letzte echte Wechsel auf „Bewegung“. last_changed allein zeigt nach einem Neustart die Startzeit.
    const last = events.filter((e) => e.kind === 'motion').pop();
    const it = last && items.find((i) => i.entity === last.entity);
    if (last) parts.push(`letzte Bewegung ${(it && it.name) || ''} ${ago(last.t, now)}`.replace(/\s+/g, ' '));
  } else if (motions.length && !moving.length) {
    const m = motions[0];
    parts.push(`letzte Bewegung ${m.name} ${ago(eventTime(m.st), now)}`);
  }
  if (ring) parts.push(`letzte Klingel ${clock(ring, now)}`);

  if (open.length) {
    const first = open[0];
    const more = open.length > 1 ? ` und ${open.length - 1} weitere` : '';
    return { level: 'bad', title: `${first.name} offen${more}`, sub: [`seit ${clock(eventTime(first.st), now)}`, ...parts].join(' · '), open: open.map((o) => o.entity), moving: moving.map((m) => m.entity) };
  }
  if (moving.length) {
    const names = moving.map((m) => m.name);
    return { level: 'motion', title: `Bewegung ${names.slice(0, 2).join(' und ')}${names.length > 2 ? ' …' : ''}`, sub: parts.join(' · '), open: [], moving: moving.map((m) => m.entity) };
  }
  return { level: 'good', title: 'Alles ruhig', sub: parts.join(' · '), open: [], moving: [] };
}

/** Anteil des Tages (0–1) für einen Zeitpunkt. */
function dayFraction(t, now) {
  const s = dayStart(now);
  return Math.min(1, Math.max(0, (new Date(t).getTime() - s) / 86400000));
}

/**
 * Ereignisse von heute aus der Verlaufsantwort (history/history_during_period, minimal_response).
 * kinds: { entity_id: 'motion' | 'ring' }. Liefert [{ t, kind, entity }] sortiert.
 */
function todayEvents(history, kinds, now) {
  const start = dayStart(now);
  const out = [];
  for (const [id, list] of Object.entries(history || {})) {
    const kind = kinds[id];
    if (!kind || !Array.isArray(list)) continue;
    let prev = null;
    let seen = null; // letzter gültiger Wert, damit ein Neustart (unavailable → alter Wert) nicht als neues Ereignis zählt
    list.forEach((e, i) => {
      const s = e.s !== undefined ? e.s : e.state;
      let t = e.lc !== undefined ? e.lc : e.lu !== undefined ? e.lu : Date.parse(e.last_changed || e.last_updated);
      if (typeof t === 'number' && t < 1e11) t *= 1000; // Sekunden → Millisekunden
      if (kind === 'motion') {
        if (s === 'on' && prev !== 'on' && t >= start) out.push({ t, kind, entity: id });
      } else if (kind === 'ring' || kind === 'stamp') {
        // Bild- oder Ereignis-Entität: jeder neue Zustand ist ein neues Bild, der erste Eintrag ist der Stand vor Mitternacht.
        const ts = Date.parse(s);
        const when = Number.isNaN(ts) ? t : ts;
        const valid = s !== 'unavailable' && s !== 'unknown' && s != null;
        if (valid && i > 0 && s !== seen && when >= start) out.push({ t: when, kind: kind === 'stamp' ? 'motion' : kind, entity: id });
        if (valid) seen = s;
      }
      prev = s;
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Licht: an/aus und Helligkeit in Prozent. */
function lightInfo(state) {
  if (!state || state.state === 'unavailable') return { on: false, pct: 0, ok: false, dimmable: false };
  const on = state.state === 'on';
  const b = state.attributes && state.attributes.brightness;
  const modes = (state.attributes && state.attributes.supported_color_modes) || [];
  const dimmable = b !== undefined || modes.some((m) => m !== 'onoff');
  const pct = on ? (b === undefined || b === null ? 100 : Math.max(1, Math.round((Number(b) / 255) * 100))) : 0;
  return { on, pct, ok: true, dimmable };
}

/** Welcher Dienst löst einen Knopf aus? */
function pressService(entityId) {
  const domain = String(entityId).split('.')[0];
  switch (domain) {
    case 'button':
    case 'input_button':
      return [domain, 'press'];
    case 'lock':
      return ['lock', 'unlock'];
    case 'script':
    case 'scene':
      return [domain, 'turn_on'];
    case 'switch':
    case 'light':
    case 'input_boolean':
      return [domain, 'toggle'];
    default:
      return ['homeassistant', 'toggle'];
  }
}

/** Die Konfiguration einer Kamera in die Einstellungen der webrtc-camera-Karte übersetzen. */
function webrtcConfig(cam, { muted = true, ui = false } = {}) {
  const c = { type: 'custom:webrtc-camera', muted, ui, intersection: 0 };
  if (cam.stream) c.url = cam.stream;
  if (cam.camera) c.entity = cam.camera;
  if (cam.camera && cam.stream) c.poster = cam.camera;
  if (cam.mode) c.mode = cam.mode;
  if (cam.media) c.media = cam.media;
  return c;
}

/** Aus den Kameras der Konfiguration eine Sensorliste ableiten, wenn keine angegeben ist. */
function defaultSensors(config) {
  const out = [];
  const seen = new Set();
  const add = (entity, name, kind) => {
    if (!entity || seen.has(entity)) return;
    seen.add(entity);
    out.push({ entity, name, ...(kind ? { kind } : {}) });
  };
  const main = config.main || {};
  if (main.motion) add(main.motion, main.name || 'Haustür');
  if (config.motion && config.motion.camera) add(config.motion.camera, config.motion.name || main.name || 'Haustür', 'event');
  if (main.contact) add(main.contact, main.name || 'Haustür');
  for (const c of config.cameras || []) {
    if (c.motion) add(c.motion, c.name);
    if (c.contact) add(c.contact, c.name);
  }
  return out;
}

/** Auf Platzhalter achten: Zugangsdaten in RTSP-Adressen nicht anzeigen. */
function hideCredentials(url) {
  return String(url || '').replace(/(\w+:\/\/)[^/@\s]+@/g, '$1***@');
}

/** Hausansicht aus der Konfiguration: entweder { image, markers } oder { floors: [{ name, image, markers }] }. */
/**
 * Lage eines Punkts lesen. Home Assistant liest YAML nach Version 1.1: Dort wird der Schlüssel `y` zu `true`.
 * Darum auch `true`, `top`/`left` und `pos: [x, y]` annehmen.
 */
function markerPos(m) {
  if (!m) return m;
  const pos = Array.isArray(m.pos) ? m.pos : null;
  const x = pos ? pos[0] : m.x ?? m.left;
  const y = pos ? pos[1] : m.y ?? m.true ?? m.top;
  return { ...m, x, y };
}

function houseFloors(house) {
  if (!house) return [];
  const list = Array.isArray(house.floors) ? house.floors : house.image ? [{ name: house.name || 'EG', image: house.image, markers: house.markers }] : [];
  return list
    .filter((f) => f && f.image)
    .map((f, i) => ({
      name: f.name || `Ebene ${i + 1}`,
      image: f.image,
      markers: (f.markers || [])
        .map(markerPos)
        .filter((m) => m && m.entity && Number.isFinite(Number(m.x)) && Number.isFinite(Number(m.y)))
        .map((m) => ({ ...m, x: Math.min(100, Math.max(0, Number(m.x))), y: Math.min(100, Math.max(0, Number(m.y))), ...(m.camera !== undefined ? { camera: String(m.camera) } : {}) })),
    }));
}

/**
 * Sichtkegel eines Melders als SVG-Pfad. Fläche: Breite 100, Höhe 100 × h/w (Seitenverhältnis des Hausbilds).
 * cone: { direction: Grad (0 = rechts, 90 = unten), spread: Öffnungswinkel in Grad, length: Länge in % der Bildbreite }
 */
function conePath(marker, aspect) {
  const c = marker && marker.cone;
  if (!c) return '';
  const dir = Number(c.direction ?? c.dir ?? 90);
  const spread = Math.min(350, Math.max(5, Number(c.spread ?? 90)));
  const len = Math.max(1, Number(c.length ?? 20));
  if (![dir, spread, len].every(Number.isFinite)) return '';
  const k = Number(aspect) > 0 ? Number(aspect) : 1; // Höhe / Breite
  const x0 = Number(marker.x);
  const y0 = Number(marker.y) * k;
  const rad = (d) => (d * Math.PI) / 180;
  const pt = (d) => [x0 + len * Math.cos(rad(d)), y0 + len * Math.sin(rad(d))].map((v) => v.toFixed(2)).join(' ');
  const a = dir - spread / 2;
  const b = dir + spread / 2;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} L${pt(a)} A${len} ${len} 0 ${spread > 180 ? 1 : 0} 1 ${pt(b)} Z`;
}

/** Aussehen eines Punkts in der Hausansicht: Farbe und kurze Beschriftung, nur wenn etwas los ist. */
function markerState(marker, state, now) {
  const r = sensorRow(marker, state, now);
  if (r.kind === 'motion' && r.active) return { kind: r.kind, tone: 'motion', label: `Bewegung ${clock(eventTime(state), now)}` };
  if (r.kind === 'opening') return { kind: r.kind, tone: r.active ? 'bad' : 'good', label: r.active ? `${marker.name ? `${marker.name} ` : ''}offen` : '' };
  if (r.kind === 'event') {
    // Kamera- oder Bild-Entität (z. B. „letzte Bewegung“ der Türstation): ein frisches Ereignis zählt als Bewegung.
    const t = eventTime(state);
    const fresh = t && new Date(now).getTime() - t < (marker.recent_s || 120) * 1000;
    return { kind: fresh ? 'motion' : r.kind, tone: fresh ? 'motion' : '', label: fresh ? `Bewegung ${clock(t, now)}` : '' };
  }
  return { kind: r.kind, tone: '', label: '' };
}


const VERSION = '0.1.15';
const DESIGN_W = 1280;
const DESIGN_H = 1024;
const HISTORY_REFRESH_MS = 5 * 60000;
const PICTURE_REFRESH_MS = 10000;
const FULLSCREEN_CLOSE_S = 60;
const SNAP_KEYS = { ring: 'ha-cam-card.rings', motion: 'ha-cam-card.motions' };

// ---------- Symbole (Material Design Icons, Pfade vereinfacht) ----------

const svg = (d, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = {
  door: 'M8 3h8a2 2 0 0 1 2 2v16H6V5a2 2 0 0 1 2-2zm7 9a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM4 21h16v1H4z',
  bell: 'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11a6 6 0 0 0-5-5.9V4a1 1 0 0 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1z',
  walk: 'M13.5 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3A7.3 7.3 0 0 0 19 13v-2a5 5 0 0 1-4.3-2.4l-1-1.6a2 2 0 0 0-2.5-.8L6 8.3V13h2V9.6z',
  moon: 'M12 3a9 9 0 1 0 9 9c0-.5 0-1-.1-1.4A5.5 5.5 0 0 1 13.4 3.1 9 9 0 0 0 12 3z',
  unlock: 'M18 8h-1V6a5 5 0 0 0-9.9-1l1.9.5A3 3 0 0 1 15 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4z',
  full: 'M5 5h5v2H7v3H5zm9 0h5v5h-2V7h-3zM5 14h2v3h3v2H5zm12 0h2v5h-5v-2h3z',
  bulb: 'M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zM9 21a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1H9z',
  garage: 'M12 3 2 8v13h3v-9h14v9h3V8zM7 14h10v2H7zm0 3h10v2H7z',
  shield: 'M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5zm-2 16-4-4 1.4-1.4L10 14.2l6.6-6.6L18 9z',
  alert: 'M12 2 1 21h22zm1 15h-2v-2h2zm0-4h-2V9h2z',
  close: 'M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z',
  mic: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 6-6.9z',
  cam: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z',
  dot: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
};
const kindIcon = (kind, entity) => {
  if (kind === 'motion') return I.walk;
  if (/garage/i.test(entity)) return I.garage;
  if (kind === 'opening') return I.door;
  if (kind === 'event') return I.cam;
  return I.dot;
};
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (mdi, fallback) => (mdi ? `<ha-icon class="ic" icon="${esc(mdi)}"></ha-icon>` : svg(fallback));

// ---------- Aussehen: dieselben Farben, Schrift und Abstände wie ha-start2-card und ha-weather-card ----------

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545;--motion:#E07B39;--ring:#7C4DDB;--cam:#0B1015}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B;--motion:#FF9F5A;--ring:#B49CFF}
*{box-sizing:border-box}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:384px 384px 456px;grid-template-rows:112px 256px 256px minmax(0,1fr);
  background:var(--bg);color:var(--text);font-size:13px;line-height:1.3}
.card{background:var(--card);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;min-height:0;overflow:hidden;position:relative}
h2{margin:0;font-size:11.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:8px}
.hd{display:flex;align-items:center;gap:10px;min-height:22px}
.hd .r{margin-left:auto;white-space:nowrap;font-size:12.5px;color:var(--muted)}
.hd .r b{color:var(--text)}
/* Mehrere Pills nebeneinander: mittig ausrichten, sonst sitzt die Pill mit Symbol ein paar Pixel höher. */
#cnt{display:flex;align-items:center;gap:6px}
.ic{width:20px;height:20px;fill:currentColor;flex:none;--mdc-icon-size:20px}
h2 .ic{width:16px;height:16px;--mdc-icon-size:16px}
.num{font-variant-numeric:tabular-nums}
.mu{color:var(--muted)}
.pill{font-size:12px;font-weight:600;padding:3px 9px;border-radius:20px;background:var(--inner);color:var(--muted);display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.pill i{width:8px;height:8px;border-radius:50%;background:currentColor}
.pill.motion{background:color-mix(in srgb,var(--motion) 18%,transparent);color:var(--motion)}
.pill.good{background:color-mix(in srgb,var(--good) 16%,transparent);color:var(--good)}
.pill.bad{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.pill.ring{background:color-mix(in srgb,var(--ring) 16%,transparent);color:var(--ring)}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.btn{height:44px;border:1.5px solid var(--border);border-radius:10px;display:inline-flex;align-items:center;gap:8px;padding:0 16px;font-size:14px;font-weight:600;color:var(--text);background:var(--card);position:relative;overflow:hidden;white-space:nowrap}
.btn.primary{background:var(--text);color:var(--card);border-color:var(--text)}
.btn.hold::after{content:"";position:absolute;left:0;bottom:0;height:4px;width:0;background:var(--accent)}
.btn.holding::after{width:100%;transition:width var(--hold,1000ms) linear}
.btn.done{border-color:var(--good);background:var(--good);color:#fff}
.btn.fail{border-color:var(--bad);background:var(--bad);color:#fff}

/* Kopf */
.head{grid-column:1 / -1;flex-direction:row;align-items:center;gap:22px;padding:18px 24px}
.badge{width:64px;height:64px;border-radius:16px;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--good) 15%,transparent);color:var(--good)}
.badge .ic{width:38px;height:38px}
.head[data-level="motion"] .badge{background:color-mix(in srgb,var(--motion) 18%,transparent);color:var(--motion)}
.head[data-level="bad"] .badge{background:color-mix(in srgb,var(--bad) 16%,transparent);color:var(--bad)}
.ttl{font-size:30px;font-weight:800;letter-spacing:-.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.head[data-level="bad"] .ttl{color:var(--bad)}
.sub{font-size:14px;color:var(--muted);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htxt{min-width:0;flex:1}
.today{width:470px;flex:none;background:var(--inner);border-radius:10px;padding:8px 14px}
.today .hd{min-height:20px;gap:8px}
.today h2{font-size:11px}
.tl{position:relative;height:26px;margin-top:5px;border-radius:6px;background:color-mix(in srgb,var(--line) 55%,transparent)}
.tl i{position:absolute;top:5px;width:4px;height:16px;margin-left:-2px;border-radius:2px;background:var(--motion);opacity:.55}
.tl i.ring{background:var(--ring);width:4px;height:16px;top:5px;margin-left:-2px;opacity:1;z-index:2;box-shadow:0 0 0 1.5px var(--card)}
.tl .now{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--muted);border-radius:1px;z-index:1}
.tlx{display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:4px}

/* Kameras */
.cam{position:relative;border-radius:10px;overflow:hidden;background:var(--cam);flex:1;min-height:0;cursor:pointer}
.cam > .live, .cam > img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.cam .tag{position:absolute;top:10px;left:10px;font-size:11px;font-weight:700;letter-spacing:.8px;color:#fff;background:rgba(0,0,0,.45);padding:4px 8px;border-radius:6px;display:flex;gap:6px;align-items:center;pointer-events:none;z-index:2}
.cam .tag i{width:8px;height:8px;border-radius:50%;background:#FF4D4D;box-shadow:0 0 0 3px rgba(255,77,77,.3)}
.cam .ts{position:absolute;bottom:10px;right:10px;font-size:12px;color:#fff;background:rgba(0,0,0,.45);padding:4px 8px;border-radius:6px;pointer-events:none;z-index:2}
.cam .fs{position:absolute;top:10px;right:10px;width:32px;height:32px;border-radius:8px;background:rgba(0,0,0,.45);display:grid;place-items:center;color:#fff;pointer-events:none;z-index:2}
.cam .fs .ic{width:18px;height:18px}
.cam .none{position:absolute;inset:0;display:grid;place-items:center;color:#9AA8B4;font-size:13px;text-align:center;padding:20px}
.cam.motion{box-shadow:inset 0 0 0 3px var(--motion)}
.main{grid-column:1 / 3;grid-row:2 / 4}
.row{display:flex;align-items:center;gap:10px}
.row .hint{font-size:13px;color:var(--muted);margin-left:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .sp{margin-left:auto}
.ringc{grid-column:3;grid-row:2}
.ringbox{display:flex;gap:10px;flex:1;min-height:0}
.ringbox .cam{flex:none;width:300px}
.thumbs{flex:1;display:flex;flex-direction:column;gap:8px;min-width:0}
.thumb{flex:1;border-radius:8px;background:var(--inner);overflow:hidden;position:relative}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.thumb span{position:absolute;left:6px;bottom:4px;font-size:11px;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.8)}
.thumb .e{position:absolute;inset:0;display:grid;place-items:center;font-size:11px;color:var(--muted);text-align:center;padding:6px}
.ringbox.single .cam{width:auto;flex:1}
.ringbox.single .thumbs{display:none}
button.tab{height:28px;padding:0 11px;border-radius:999px;border:1.5px solid var(--border);background:transparent;font-size:12px;font-weight:600;color:var(--text);white-space:nowrap}
button.tab.on{background:var(--text);color:var(--card);border-color:var(--text)}
button.tab.ring{border-color:var(--ring);color:var(--ring)}
button.tab.ring.on{background:var(--ring);color:var(--card);border-color:var(--ring)}
.tabs{display:flex;gap:5px}
.ev [data-pane]{display:none;flex:1;min-height:0}
.ev[data-show="ring"] [data-pane="ring"],.ev[data-show="motion"] [data-pane="motion"]{display:flex}
.house{position:relative;height:372px;border-radius:10px;overflow:hidden;background:var(--inner);flex:none}
.house > img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
:host([data-theme="dark"]) .house > img{filter:brightness(.6) saturate(.75)}
.mk{position:absolute;transform:translate(-50%,-50%);border:0;padding:0;background:none;z-index:1}
.mk .pt{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:#16202A;color:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.9),0 2px 6px rgba(0,0,0,.35)}
.mk .pt .ic{width:16px;height:16px;--mdc-icon-size:16px}
.mk .lb{position:absolute;left:50%;top:38px;transform:translateX(-50%);white-space:nowrap;font-size:12px;font-weight:700;color:#fff;background:var(--motion);padding:3px 8px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.25)}
.mk.bad .lb{background:var(--bad)}
.mk.lb-above .lb{top:auto;bottom:38px}
.mk.lb-right .lb{left:38px;top:50%;transform:translateY(-50%)}
.mk.lb-left .lb{left:auto;right:38px;top:50%;transform:translateY(-50%)}
.mk.motion .pt{background:var(--motion);animation:pulse 1.6s ease-out infinite}
@keyframes pulse{0%{box-shadow:0 0 0 3px rgba(255,255,255,.95),0 0 0 3px color-mix(in srgb,var(--motion) 50%,transparent)}100%{box-shadow:0 0 0 3px rgba(255,255,255,.95),0 0 0 24px transparent}}
.mk.good .pt{background:var(--good)}
.mk.bad .pt{background:var(--bad)}
.cones{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.cones path{stroke:var(--motion);stroke-width:.35;stroke-opacity:.7;animation:cone 2.4s ease-in-out infinite}
@keyframes cone{0%,100%{opacity:.75}50%{opacity:1}}
.hmiss{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;padding:24px;color:var(--muted);font-size:13px}
.hmiss b{color:var(--text);font-size:15px}.hmiss span{font-family:ui-monospace,monospace;font-size:12px}.hmiss small{font-size:12px;line-height:1.5;word-break:break-all}
.hnote{position:absolute;left:8px;bottom:8px;font-size:11px;color:#16202A;background:rgba(255,255,255,.88);padding:3px 7px;border-radius:6px}
.chips{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px}
.chip{display:flex;align-items:center;gap:8px;background:var(--inner);border-radius:9px;padding:6px 8px;height:44px;min-width:0}
.chip .si{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:var(--card);flex:none;color:var(--muted)}
.chip .si .ic{width:16px;height:16px;--mdc-icon-size:16px}
.chip .tx{min-width:0;flex:1}
.chip b{display:block;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip small{display:block;font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip .st{flex:none;font-size:12.5px;font-weight:700;white-space:nowrap}
.chip.motion .si{background:var(--motion);color:#fff}
.chip .st.motion{color:var(--motion)} .chip .st.good{color:var(--good)} .chip .st.bad{color:var(--bad)} .chip .st.mu{color:var(--muted)}
.chip.bad .si{background:var(--bad);color:#fff}
.c1{grid-column:1;grid-row:4}
.c2{grid-column:2;grid-row:4}
.sens{grid-column:3;grid-row:3 / 5}
.sr{display:flex;align-items:center;gap:12px;height:46px;border-top:1px solid var(--line);min-width:0}
.sr:first-of-type{border-top:0}
.sr .si{width:34px;height:34px;border-radius:9px;background:var(--inner);display:grid;place-items:center;flex:none;color:var(--muted)}
.sr.motion .si{background:color-mix(in srgb,var(--motion) 18%,transparent);color:var(--motion)}
.sr.bad .si{background:color-mix(in srgb,var(--bad) 15%,transparent);color:var(--bad)}
.sr b{font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sr .st{margin-left:auto;text-align:right;font-size:13.5px;font-weight:600;white-space:nowrap}
.sr .st small{display:block;font-weight:400;color:var(--muted);font-size:12px}
.st.motion{color:var(--motion)} .st.good{color:var(--good)} .st.bad{color:var(--bad)} .st.mu{color:var(--muted)}

/* Licht */
.light{display:flex;align-items:center;gap:12px;background:var(--inner);border-radius:10px;height:48px;padding:0 12px;flex:none}
.bulb{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:var(--border);color:var(--card);border:0;padding:0;flex:none}
.bulb.on{background:var(--accent);color:#3a2a00}
.bulb .ic{width:18px;height:18px}
.light .n{font-size:14px;font-weight:600;white-space:nowrap}
.bar{flex:1;height:28px;position:relative;cursor:pointer;touch-action:none}
.bar::before{content:"";position:absolute;left:0;right:0;top:10px;height:8px;border-radius:4px;background:var(--line)}
.bar i{position:absolute;left:0;top:10px;height:8px;border-radius:4px;background:var(--accent)}
.light .v{font-weight:700;font-size:14px;min-width:42px;text-align:right}
.light .v.off{color:var(--muted);font-weight:600}

/* Vollbild */
.over{position:absolute;inset:0;background:#05080B;z-index:10;display:flex;flex-direction:column;padding:20px;gap:14px}
.over[hidden]{display:none}
.over .ohd{display:flex;align-items:center;gap:12px;color:#E8EEF2}
.over .ohd b{font-size:20px}
.over .ohd .mu{color:#9AA8B4;font-size:14px}
.over .x{margin-left:auto;height:48px;padding:0 18px;border-radius:10px;border:1.5px solid #33414D;background:#182028;color:#E8EEF2;display:flex;align-items:center;gap:8px;font-size:15px;font-weight:600}
.over .cam{cursor:default;background:#000}
.over .cam > .live, .over .cam > img{object-fit:contain}
`;

// Wie die webrtc-camera-Karte in unsere Felder passt: randlos, füllend.
const WEBRTC_STYLE = 'ha-card{border-radius:0;box-shadow:none;background:transparent;height:100%;overflow:hidden} .player,video-rtc{height:100%} video{width:100%;height:100%;object-fit:var(--cam-fit,cover)} .header{display:none}';

class HaCamCard extends HTMLElement {
  setConfig(config) {
    if (!config || !config.main || !(config.main.camera || config.main.stream)) {
      throw new Error('ha-cam-card: "main" braucht "camera" (Kamera-Entität) oder "stream" (go2rtc-Name)');
    }
    for (const k of ['cameras', 'sensors', 'buttons']) {
      const v = k === 'buttons' ? config.main.buttons : config[k];
      if (v !== undefined && !Array.isArray(v)) throw new Error(`ha-cam-card: "${k}" muss eine Liste sein`);
    }
    for (const c of [config.main, ...(config.cameras || [])]) {
      if (c && /:\/\/[^/@\s]+:[^/@\s]+@/.test(String(c.stream || ''))) {
        console.warn('ha-cam-card: In "stream" steht eine Adresse mit Zugangsdaten. Besser einen go2rtc-Namen eintragen, siehe README.');
      }
    }
    this._config = { theme: 'light', timeline: true, hold_ms: 1000, ...config };
    this._teardown();
    this._started = false;
    if (this._hass && this.isConnected) this._start();
  }

  set hass(hass) {
    const old = this._hass;
    this._hass = hass;
    if (!this._config) return;
    if (this.isConnected && !this._started) this._start();
    (this._lives || []).forEach((el) => { if (el.tagName === 'WEBRTC-CAMERA') el.hass = hass; });
    if (old && this._watch && this._watch.some((id) => old.states[id] !== hass.states[id])) {
      clearTimeout(this._histT);
      this._histT = setTimeout(() => this._loadHistory(), 4000);
    }
    this._queue();
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    if (this._hass && this._config && !this._started) this._start();
  }

  disconnectedCallback() {
    this._teardown();
    this._started = false;
  }

  _start() {
    this._started = true;
    const c = this._config;
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.style.height = String(c.height || 'calc(100vh - var(--header-height, 56px))');
    this.style.setProperty('--hold', `${Number(c.hold_ms) || 1000}ms`);
    const main = c.main;
    const cams = (c.cameras || []).slice(0, 2);
    this._floors = houseFloors(c.house);
    this._floor = 0;
    this._sensors = (c.sensors || defaultSensors(c)).slice(0, this._floors.length ? 6 : 11);
    const ring = c.doorbell || null;
    const mot = c.motion || null;
    rememberRingNav(c);
    const buttons = (main.buttons || []).map((b, i) => `<button class="btn${b.hold ? ' hold' : ''}${b.hold || b.primary ? ' primary' : ''}${i === 0 ? '' : ''}" data-btn="${i}">${icon(b.icon, b.hold ? I.unlock : I.moon)}${esc(b.name || b.entity)}${b.hold ? ` · ${(Number(c.hold_ms) || 1000) / 1000} s halten` : ''}</button>`);
    const normal = buttons.filter((_, i) => !(main.buttons[i].hold || main.buttons[i].primary));
    const right = buttons.filter((_, i) => main.buttons[i].hold || main.buttons[i].primary);
    const talk = main.talk ? `<button class="btn" data-talk="1">${svg(I.mic)}Gegensprechen</button>` : '';

    const camCard = (cls, cam, idx) => `<div class="card ${cls}">
        <div class="hd"><h2>${esc(cam.name || '')}</h2><span class="r" data-cpill="${idx}"></span></div>
        <div class="cam" data-cam="${idx}"><div class="tag"><i></i>LIVE</div><div class="fs">${svg(I.full)}</div></div>
        ${cam.light ? `<div class="light" data-light="${idx}"><button class="bulb" aria-label="Licht schalten">${svg(I.bulb)}</button><span class="n">${esc(cam.light_name || 'Licht')}</span><div class="bar"><i></i></div><span class="v num"></span></div>` : ''}
      </div>`;

    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage">
      <div class="card head" id="head"><div class="badge" id="badge"></div><div class="htxt"><div class="ttl" id="ttl"></div><div class="sub" id="sub"></div></div>
        ${c.timeline ? `<div class="today"><div class="hd"><h2>Heute</h2><span class="r" id="cnt"></span></div><div class="tl" id="tl"></div><div class="tlx num"><span>0 Uhr</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div>` : ''}
      </div>
      <div class="card main">
        <div class="hd"><h2>${svg(I.door)}${esc(main.name || 'Haustür')} · Live</h2><span class="r" id="mpill"></span></div>
        <div class="cam" data-cam="main"><div class="tag"><i></i>LIVE</div><div class="fs">${svg(I.full)}</div><div class="ts num" id="mclock"></div></div>
        <div class="row">${normal.join('')}${talk}<span class="hint">Antippen: Vollbild mit Ton</span><span class="sp"></span>${right.join('')}</div>
      </div>
      ${ring || mot ? `<div class="card ringc ev" id="ev" data-show="${ring ? 'ring' : 'motion'}"><div class="hd"><div class="tabs">${ring ? `<button class="tab ring${ring ? ' on' : ''}" data-ev="ring" id="rtab">${esc(ring.name || 'Klingel')}</button>` : ''}${mot ? `<button class="tab${ring ? '' : ' on'}" data-ev="motion" id="mtab">${esc(mot.name || 'Bewegung')}</button>` : ''}</div><span class="r num" id="evago"></span></div>
        ${ring ? `<div class="ringbox" data-pane="ring"><div class="cam" data-cam="ring"><div class="ts">Schnappschuss</div></div><div class="thumbs" id="thumbs"></div></div>` : ''}
        ${mot ? `<div class="ringbox" data-pane="motion"><div class="cam" data-cam="motion"><div class="ts">Bild · antippen für live</div></div><div class="thumbs" id="mthumbs"></div></div>` : ''}</div>` : ''}
      ${cams.map((cam, i) => camCard(`c${i + 1}`, cam, i)).join('')}
      <div class="card sens"><div class="hd"><h2>${this._floors.length ? esc((c.house && c.house.title) || 'Haus · wo ist was los') : 'Türen und Bewegung'}</h2><span class="r">${this._floors.length > 1 ? `<span class="tabs">${this._floors.map((f, i) => `<button class="tab${i ? '' : ' on'}" data-floor="${i}">${esc(f.name)}</button>`).join('')}</span>` : this._floors.length ? '' : 'Zustand · seit'}</span></div>
        ${this._floors.length ? '<div class="house" id="house"><img id="himg" alt=""><div class="hmiss" id="hmiss" hidden></div><svg class="cones" id="cones" preserveAspectRatio="none"></svg><div id="marks"></div><span class="hnote">Kamera antippen = live</span></div><div class="chips" id="srows"></div>' : '<div id="srows"></div>'}</div>
      <div class="over" id="over" hidden><div class="ohd"><b id="otitle"></b><span class="mu" id="osub"></span><button class="x" id="oclose">${svg(I.close)}Schließen</button></div><div class="cam" id="ocam"></div></div>
    </div>`;

    const root = this.shadowRoot;
    const $ = (id) => root.getElementById(id);
    this._el = { stage: root.querySelector('.stage'), head: $('head'), badge: $('badge'), ttl: $('ttl'), sub: $('sub'), cnt: $('cnt'), tl: $('tl'), mpill: $('mpill'), mclock: $('mclock'),
      ev: $('ev'), evago: $('evago'), rtab: $('rtab'), mtab: $('mtab'), thumbs: $('thumbs'), mthumbs: $('mthumbs'), himg: $('himg'), hmiss: $('hmiss'), cones: $('cones'), house: $('house'), marks: $('marks'), srows: $('srows'), over: $('over'), otitle: $('otitle'), osub: $('osub'), ocam: $('ocam') };
    this._cams = { main, ring: ring && { camera: ring.camera, image: ring.image, view: 'picture', name: ring.name || 'Letztes Klingeln' }, motion: mot && { ...mot, view: 'picture' } };
    cams.forEach((cam, i) => (this._cams[i] = cam));

    this._lives = [];
    this._pictures = [];
    // Die WebRTC-Karte wird von Home Assistant oft erst nach dieser Karte geladen: dann warten und neu aufbauen.
    this._noRtc = !customElements.get('webrtc-camera');
    if (this._noRtc && customElements.whenDefined) {
      const gen = (this._gen = (this._gen || 0) + 1);
      customElements.whenDefined('webrtc-camera').then(() => {
        if (gen !== this._gen || !this._started) return;
        this._teardown();
        this._start();
      });
      clearTimeout(this._rtcT);
      this._rtcT = setTimeout(() => { if (gen === this._gen && this._started) { this._rtcLate = true; this._queue(); this._noRtcText(); } }, 15000);
    }
    root.querySelectorAll('.stage > .card [data-cam]').forEach((box) => this._mount(box, this._cams[box.dataset.cam], { muted: true }));

    root.addEventListener('click', (ev) => this._onClick(ev));
    root.querySelectorAll('.btn.hold').forEach((b) => this._wireHold(b));
    root.querySelectorAll('.light').forEach((l) => this._wireLight(l));
    $('oclose').addEventListener('click', () => this._closeFull());
    if (this._el.himg) {
      const img = this._el.himg;
      img.addEventListener('load', () => { this._el.hmiss.hidden = true; img.style.visibility = ''; });
      img.addEventListener('error', () => {
        const src = img.dataset.src || '';
        const url = new URL(src, location.href).href;
        this._el.hmiss.hidden = false;
        img.style.visibility = 'hidden';
        this._el.hmiss.innerHTML = `<b>Hausbild lädt nicht</b><span>${esc(src)}</span><small>Zum Prüfen im Browser öffnen:<br>${esc(url)}<br>/local/… ist der Ordner /config/www.</small>`;
        // Später noch einmal versuchen, ohne Zwischenspeicher.
        clearTimeout(this._himgT);
        this._himgT = setTimeout(() => img.setAttribute('src', `${src}${src.includes('?') ? '&' : '?'}v=${Date.now()}`), 60000);
      });
    }

    this._snaps = { ring: this._loadSnaps('ring'), motion: this._loadSnaps('motion') };
    this._events = [];
    this._watch = [...this._sensors.map((s) => s.entity), ...(ring ? [ring.image || ring.camera] : [])].filter(Boolean);
    this._timers = [setInterval(() => this._queue(), 30000), setInterval(() => this._refreshPictures(), PICTURE_REFRESH_MS)];
    if (c.timeline) {
      this._loadHistory();
      this._timers.push(setInterval(() => this._loadHistory(), HISTORY_REFRESH_MS));
    }
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
    this._fit();
    this._queue();
  }

  /** Die Entwurfsfläche 1280 × 1024 als Ganzes auf die verfügbare Größe skalieren und mittig setzen. */
  _fit() {
    const stage = this._el && this._el.stage;
    if (!stage) return;
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    stage.style.transform = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
  }

  _teardown() {
    if (this._ro) this._ro.disconnect();
    this._ro = null;
    (this._timers || []).forEach(clearInterval);
    this._timers = [];
    clearTimeout(this._histT);
    clearTimeout(this._fullT);
    clearTimeout(this._evT);
    clearTimeout(this._rtcT);
    clearTimeout(this._himgT);
  }

  // ---------- Kamerabilder ----------

  /** Ein Livebild oder Standbild in ein Feld setzen. Livebild über webrtc-camera, sonst MJPEG über Home Assistant. */
  _mount(box, cam, { muted = true, ui = false, media } = {}) {
    if (!cam) return null;
    let el = null;
    const live = cam.view !== 'picture';
    if (live && customElements.get('webrtc-camera') && (cam.stream || cam.camera)) {
      el = document.createElement('webrtc-camera');
      try {
        el.setConfig({ ...webrtcConfig({ ...cam, ...(media ? { media } : {}) }, { muted, ui }), style: WEBRTC_STYLE });
        el.hass = this._hass;
        this._lives.push(el);
      } catch (e) {
        el = null;
      }
    }
    if (!el && (cam.camera || cam.image)) {
      el = document.createElement('img');
      el.alt = cam.name || '';
      el.dataset.entity = cam.image || cam.camera;
      el.dataset.mode = live ? 'stream' : 'still';
      this._pictures.push(el);
      this._setPicture(el, true);
    }
    if (!el) {
      const n = document.createElement('div');
      n.className = 'none';
      n.textContent = cam.stream ? (this._rtcLate ? 'WebRTC Camera nicht gefunden. In HACS installieren und als Ressource eintragen, dann Seite neu laden.' : 'Livebild wird geladen …') : 'Keine Kamera eingetragen';
      if (cam.stream) n.dataset.rtc = '1';
      box.prepend(n);
      return null;
    }
    el.classList.add('live');
    box.prepend(el);
    return el;
  }

  _noRtcText() {
    this.shadowRoot.querySelectorAll('.none[data-rtc]').forEach((n) => { n.textContent = 'WebRTC Camera nicht gefunden. In HACS installieren und als Ressource eintragen, dann Seite neu laden.'; });
  }

  _setPicture(img, force = false) {
    const st = this._hass && this._hass.states[img.dataset.entity];
    const pic = st && st.attributes && st.attributes.entity_picture;
    if (!pic) return;
    let url = pic;
    if (img.dataset.mode === 'stream' && pic.includes('/api/camera_proxy/')) url = pic.replace('/api/camera_proxy/', '/api/camera_proxy_stream/');
    else if (String(img.dataset.entity).startsWith('camera.') && !pic.startsWith('data:')) url = `${pic}${pic.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / PICTURE_REFRESH_MS)}`;
    if (force || img.dataset.url !== url) {
      img.dataset.url = url;
      img.src = url;
    }
  }

  _refreshPictures() {
    (this._pictures || []).forEach((img) => { if (img.dataset.mode === 'still') this._setPicture(img); });
  }

  _openFull(key, opts = {}) {
    const cam = this._cams[key];
    if (!cam) return;
    const o = this._el;
    o.ocam.innerHTML = '';
    this._lives = this._lives.filter((el) => el.isConnected);
    this._pictures = this._pictures.filter((el) => el.isConnected);
    const liveCam = key === 'ring' && cam.camera ? { ...cam, view: 'picture' } : { ...cam, view: key === 'ring' ? 'picture' : undefined };
    this._mount(o.ocam, liveCam, { muted: false, ui: true, media: opts.talk ? 'video,audio,microphone' : undefined });
    o.otitle.textContent = cam.name || (key === 'main' ? 'Haustür' : '');
    o.osub.textContent = opts.talk ? 'Gegensprechen: Mikrofon ist an' : key === 'ring' ? 'Schnappschuss' : 'Live mit Ton';
    o.over.hidden = false;
    clearTimeout(this._fullT);
    const secs = Number(this._config.fullscreen_seconds);
    this._fullT = setTimeout(() => this._closeFull(), (secs > 0 ? secs : FULLSCREEN_CLOSE_S) * 1000);
  }

  _closeFull() {
    clearTimeout(this._fullT);
    if (!this._el) return;
    this._el.over.hidden = true;
    this._el.ocam.innerHTML = '';
    goBackAfterRing();
    this._lives = this._lives.filter((el) => el.isConnected);
    this._pictures = this._pictures.filter((el) => el.isConnected);
  }

  // ---------- Bedienung ----------

  _onClick(ev) {
    const t = ev.target;
    const btn = t.closest && t.closest('button[data-btn]');
    if (btn && !btn.classList.contains('hold')) return this._press(btn, this._config.main.buttons[Number(btn.dataset.btn)]);
    if (t.closest && t.closest('button[data-talk]')) return this._openFull('main', { talk: true });
    const bulb = t.closest && t.closest('.bulb');
    if (bulb) {
      const cam = this._cams[bulb.closest('.light').dataset.light];
      return this._call('light', 'toggle', { entity_id: cam.light });
    }
    const evt = t.closest && t.closest('button[data-ev]');
    if (evt) {
      this._el.ev.dataset.show = evt.dataset.ev;
      this.shadowRoot.querySelectorAll('button[data-ev]').forEach((b) => b.classList.toggle('on', b === evt));
      clearTimeout(this._evT);
      this._evT = setTimeout(() => this._autoEv(true), 120000);
      return this._queue();
    }
    const fl = t.closest && t.closest('button[data-floor]');
    if (fl) {
      this._floor = Number(fl.dataset.floor);
      this.shadowRoot.querySelectorAll('button[data-floor]').forEach((b) => b.classList.toggle('on', b === fl));
      return this._queue();
    }
    const mk = t.closest && t.closest('.mk');
    if (mk) {
      if (mk.dataset.cam !== undefined && this._cams[mk.dataset.cam]) return this._openFull(mk.dataset.cam);
      return this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: mk.dataset.entity }, bubbles: true, composed: true }));
    }
    const box = t.closest && t.closest('.stage > .card [data-cam]');
    if (box) this._openFull(box.dataset.cam);
  }

  _wireHold(b) {
    const ms = Number(this._config.hold_ms) || 1000;
    let timer = null;
    const cancel = () => {
      clearTimeout(timer);
      timer = null;
      b.classList.remove('holding');
    };
    b.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      b.classList.add('holding');
      timer = setTimeout(() => {
        cancel();
        this._press(b, this._config.main.buttons[Number(b.dataset.btn)]);
      }, ms);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((e) => b.addEventListener(e, cancel));
    b.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }

  _wireLight(l) {
    const bar = l.querySelector('.bar');
    const cam = this._cams[l.dataset.light];
    let drag = null;
    const pct = (ev) => {
      const r = bar.getBoundingClientRect();
      return Math.round(Math.min(1, Math.max(0.01, (ev.clientX - r.left) / r.width)) * 100);
    };
    const show = (p) => {
      bar.querySelector('i').style.width = `${p}%`;
      l.querySelector('.v').textContent = `${p} %`;
    };
    bar.addEventListener('pointerdown', (ev) => {
      drag = pct(ev);
      bar.setPointerCapture(ev.pointerId);
      show(drag);
    });
    bar.addEventListener('pointermove', (ev) => {
      if (drag === null) return;
      drag = pct(ev);
      show(drag);
    });
    bar.addEventListener('pointerup', () => {
      if (drag === null) return;
      this._call('light', 'turn_on', { entity_id: cam.light, brightness_pct: drag });
      drag = null;
    });
  }

  async _press(btn, cfg) {
    if (!cfg || !cfg.entity) return;
    const [domain, service] = cfg.service ? cfg.service.split('.') : pressService(cfg.entity);
    const ok = await this._call(domain, service, { entity_id: cfg.entity, ...(cfg.data || {}) });
    btn.classList.add(ok ? 'done' : 'fail');
    setTimeout(() => btn.classList.remove('done', 'fail'), 1500);
  }

  async _call(domain, service, data) {
    try {
      await this._hass.callService(domain, service, data);
      return true;
    } catch (e) {
      console.warn('ha-cam-card:', domain, service, e);
      return false;
    }
  }

  // ---------- Daten ----------

  async _loadHistory() {
    const h = this._hass;
    if (!h || !h.callWS || !this._config.timeline) return;
    const kinds = {};
    for (const s of this._sensors) {
      const k = this._kind(s);
      const domain = String(s.entity).split('.')[0];
      if (k === 'motion') kinds[s.entity] = 'motion';
      // Ereignis- und Bild-Entitäten (z. B. event.…_motion oder image.…_letzte_bewegung der Türstation) tragen die Uhrzeit als Zustand: jede neue Uhrzeit = eine Bewegung.
      else if (k === 'event' && (domain === 'event' || domain === 'image')) kinds[s.entity] = 'stamp';
    }
    const ring = this._config.doorbell;
    if (ring && ring.image) kinds[ring.image] = 'ring';
    const ids = Object.keys(kinds);
    if (!ids.length) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    try {
      const res = await h.callWS({ type: 'history/history_during_period', start_time: start.toISOString(), entity_ids: ids, minimal_response: true, no_attributes: true, significant_changes_only: false });
      this._events = todayEvents(res, kinds, new Date());
      this._histErr = '';
      this._histOk = true;
    } catch (e) {
      console.warn('ha-cam-card: Verlauf nicht lesbar', e);
      this._histErr = (e && (e.message || e.code)) || 'Fehler';
    }
    this._queue();
  }

  _kind(s) {
    const st = this._hass && this._hass.states[s.entity];
    return sensorRow(s, st, new Date()).kind;
  }

  _ringTime() {
    const r = this._config.doorbell;
    if (!r) return null;
    const st = this._hass.states[r.image || r.camera];
    return eventTime(st);
  }

  /** Die letzten Klingel- und Bewegungsbilder am Gerät merken, weil Home Assistant nur das neueste Bild behält. */
  _loadSnaps(kind) {
    try {
      const v = JSON.parse(localStorage.getItem(SNAP_KEYS[kind]) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  async _remember(kind, t) {
    const r = kind === 'ring' ? this._config.doorbell : this._config.motion;
    const st = r && this._hass.states[r.image || r.camera];
    const pic = st && st.attributes && st.attributes.entity_picture;
    const list = this._snaps[kind];
    if (!pic || !t || list.some((x) => x.t === t)) return;
    try {
      const blob = await (await fetch(pic, { credentials: 'same-origin' })).blob();
      const bmp = await createImageBitmap(blob);
      const w = 240;
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = Math.round((bmp.height / bmp.width) * w);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      this._snaps[kind] = [{ t, src: cv.toDataURL('image/jpeg', 0.7) }, ...this._snaps[kind].filter((x) => x.t !== t)].sort((a, b) => b.t - a.t).slice(0, 3);
      localStorage.setItem(SNAP_KEYS[kind], JSON.stringify(this._snaps[kind]));
      this._queue();
    } catch (e) {
      /* Bild nicht lesbar: dann eben ohne Verlauf */
    }
  }

  // ---------- Zeichnen ----------

  _queue() {
    if (this._raf || !this._el) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      try {
        this._render();
      } catch (e) {
        console.error('ha-cam-card:', e);
      }
    });
  }

  _render() {
    const h = this._hass;
    const c = this._config;
    const e = this._el;
    if (!h || !e) return;
    const now = new Date();
    const dark = c.theme === 'dark' || (c.theme === 'auto' && h.themes && h.themes.darkMode);
    this.setAttribute('data-theme', dark ? 'dark' : 'light');
    (this._pictures || []).forEach((img) => this._setPicture(img));

    // Kopf
    const ring = this._ringTime();
    const ov = overview(this._sensors, h.states, now, ring, this._histOk ? this._events : null);
    e.head.dataset.level = ov.level;
    e.badge.innerHTML = svg(ov.level === 'good' ? I.shield : ov.level === 'bad' ? I.alert : I.walk);
    e.ttl.textContent = ov.title;
    e.sub.textContent = ov.sub;
    if (e.tl) {
      const evs = this._events.filter((x) => x.t >= new Date(now).setHours(0, 0, 0, 0));
      const nMot = evs.filter((x) => x.kind === 'motion').length;
      const nRing = evs.filter((x) => x.kind === 'ring').length;
      e.cnt.innerHTML = this._histErr ? `<span class="pill bad" title="${esc(this._histErr)}">Verlauf nicht lesbar</span>` : `<span class="pill motion"><i></i>${nMot} ${nMot === 1 ? 'Bewegung' : 'Bewegungen'}</span> ${c.doorbell && c.doorbell.image ? `<span class="pill ring">${svg(I.bell)}${nRing}× Klingel</span>` : ''}`;
      const bar = (x) => `<i class="${x.kind}" style="left:${(dayFraction(x.t, now) * 100).toFixed(2)}%"></i>`;
      // Klingeln zuletzt zeichnen, damit sie über den Bewegungen liegen.
      e.tl.innerHTML = evs.filter((x) => x.kind !== 'ring').map(bar).join('') + evs.filter((x) => x.kind === 'ring').map(bar).join('') + `<div class="now" style="left:${(dayFraction(now, now) * 100).toFixed(2)}%"></div>`;
      e.cnt.querySelectorAll('.ic').forEach((i) => { i.style.width = '13px'; i.style.height = '13px'; });
    }

    // Haustür
    const main = c.main;
    const mstate = main.contact && h.states[main.contact];
    if (mstate) {
      const r = sensorRow({ entity: main.contact }, mstate, now);
      e.mpill.innerHTML = `<span class="pill ${r.tone === 'bad' ? 'bad' : 'good'}"><i></i>Tür ${esc(r.word)}</span>`;
    } else if (main.motion && h.states[main.motion]) {
      const on = h.states[main.motion].state === 'on';
      e.mpill.innerHTML = `<span class="pill ${on ? 'motion' : ''}"><i></i>${on ? 'Bewegung' : 'ruhig'}</span>`;
    }
    e.mclock.textContent = `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][now.getDay()]} ${now.getDate()}.${now.getMonth() + 1}. ${clock(now, now)}`;

    // Klingel und letzte Bewegung
    if (e.ev) {
      if (e.rtab) e.rtab.textContent = `${c.doorbell.name || 'Klingel'}${ring ? ` ${clock(ring, now)}` : ''}`;
      const mt = c.motion ? eventTime(h.states[c.motion.image || c.motion.camera]) : null;
      if (e.mtab) e.mtab.textContent = `${c.motion.name || 'Bewegung'}${mt ? ` ${clock(mt, now)}` : ''}`;
      this._autoEv(false, ring, mt);
      const shown = e.ev.dataset.show === 'ring' ? ring : mt;
      e.evago.textContent = shown ? ago(shown, now) : '';
      if (ring && ring !== this._lastRing) {
        // Erster Durchlauf nach dem Hinspringen (Klingel-Wächter in einer anderen Ansicht): Vollbild trotzdem öffnen.
        const jumped = takeRingJump();
        if ((this._lastRing !== undefined || jumped) && c.doorbell.popup && Date.now() - ring < 90000) this._openFull('main');
        else if (jumped) forgetRingBack();
        this._lastRing = ring;
        this._remember('ring', ring);
      }
      // Bewegungsbilder nur merken, wenn sie aus einer Bild-Entität kommen (die Kamera-Entität ändert sich bei Bewegung nicht).
      if (mt && c.motion.image && mt !== this._lastMot) {
        this._lastMot = mt;
        this._remember('motion', mt);
      }
      const thumbs = (el, list, cur, empty) => {
        if (!el) return;
        const older = list.filter((x) => x.t !== cur).slice(0, 2);
        el.innerHTML = [0, 1].map((i) => (older[i] ? `<div class="thumb"><img src="${older[i].src}" alt=""><span>${esc(clock(older[i].t, now))}</span></div>` : `<div class="thumb"><div class="e">${empty}</div></div>`)).join('');
      };
      thumbs(e.thumbs, this._snaps.ring, ring, 'früheres Klingeln erscheint hier');
      thumbs(e.mthumbs, this._snaps.motion, mt, 'frühere Bewegung erscheint hier');
    }

    // Terrassen
    (c.cameras || []).slice(0, 2).forEach((cam, i) => {
      const pill = this.shadowRoot.querySelector(`[data-cpill="${i}"]`);
      const box = this.shadowRoot.querySelector(`.stage > .card [data-cam="${i}"]`);
      const ms = cam.motion && h.states[cam.motion];
      if (pill && ms) {
        const on = ms.state === 'on';
        const t = eventTime(ms);
        pill.innerHTML = `<span class="pill ${on ? 'motion' : ''}">${on ? '<i></i>Bewegung' : 'ruhig'} · ${esc(clock(t, now))}</span>`;
        if (box) box.classList.toggle('motion', on);
      }
      const l = this.shadowRoot.querySelector(`[data-light="${i}"]`);
      if (l) {
        const li = lightInfo(h.states[cam.light]);
        l.querySelector('.bulb').classList.toggle('on', li.on);
        l.querySelector('.bar').style.visibility = li.dimmable ? '' : 'hidden';
        l.querySelector('.bar i').style.width = `${li.pct}%`;
        const v = l.querySelector('.v');
        v.textContent = !li.ok ? '–' : li.on ? (li.dimmable ? `${li.pct} %` : 'an') : 'aus';
        v.classList.toggle('off', !li.on);
      }
    });

    // Haus und Sensoren
    const rows = this._sensors.map((sn) => {
      const st = h.states[sn.entity];
      return { sn, st, r: sensorRow(sn, st, now) };
    });
    if (this._floors.length) {
      const f = this._floors[Math.min(this._floor, this._floors.length - 1)];
      if (e.himg.dataset.src !== f.image) { e.himg.dataset.src = f.image; e.himg.setAttribute('src', f.image); }
      // Sichtkegel der Melder, die gerade Bewegung melden; verblasst vom Melder nach außen
      const box = e.house;
      const k = box && box.clientWidth ? box.clientHeight / box.clientWidth : 1;
      const active = f.markers.filter((m) => m.cone && markerState(m, h.states[m.entity], now).tone === 'motion');
      const html = active.map((m, i) => {
        const d = conePath(m, k);
        if (!d) return '';
        const r = Math.max(1, Number(m.cone.length ?? 20));
        return `<radialGradient id="cg${i}" gradientUnits="userSpaceOnUse" cx="${Number(m.x)}" cy="${Number(m.y) * k}" r="${r}"><stop offset="0" stop-color="#FF8A3D" stop-opacity=".6"/><stop offset=".7" stop-color="#FF8A3D" stop-opacity=".25"/><stop offset="1" stop-color="#FF8A3D" stop-opacity=".05"/></radialGradient><path d="${d}" style="fill:url(#cg${i})"/>`;
      }).join('');
      const key = `${k.toFixed(3)}|${html}`;
      if (e.cones.dataset.key !== key) {
        e.cones.dataset.key = key;
        e.cones.setAttribute('viewBox', `0 0 100 ${(100 * k).toFixed(2)}`);
        e.cones.innerHTML = html;
      }
      e.marks.innerHTML = f.markers.map((m) => {
        const st = h.states[m.entity];
        const mk = markerState(m, st, now);
        return `<button class="mk ${mk.tone}${m.label ? ` lb-${esc(m.label)}` : ''}" style="left:${m.x}%;top:${m.y}%" data-entity="${esc(m.entity)}"${m.camera !== undefined ? ` data-cam="${esc(m.camera)}"` : ''} title="${esc(m.name || '')}"><span class="pt">${m.icon ? icon(m.icon) : svg(kindIcon(mk.kind, m.entity))}</span>${mk.label ? `<span class="lb">${esc(mk.label)}</span>` : ''}</button>`;
      }).join('');
      e.srows.innerHTML = rows.map(({ sn, st, r }) => `<div class="chip ${r.tone === 'motion' ? 'motion' : r.tone === 'bad' ? 'bad' : ''}"><span class="si">${sn.icon ? icon(sn.icon) : svg(kindIcon(r.kind, sn.entity))}</span><div class="tx"><b>${esc(sn.name || (st && st.attributes.friendly_name) || sn.entity)}</b><small>${esc(r.kind === 'motion' && r.active ? `seit ${clock(eventTime(st), now)} · ${ago(eventTime(st), now)}` : r.sub)}</small></div><span class="st ${r.tone}">${esc(r.kind === 'motion' && r.active ? 'jetzt' : r.word)}</span></div>`).join('');
    } else {
      e.srows.innerHTML = rows.map(({ sn, st, r }) => {
        const cls = r.tone === 'motion' ? 'motion' : r.tone === 'bad' ? 'bad' : '';
        return `<div class="sr ${cls}"><div class="si">${sn.icon ? icon(sn.icon) : svg(kindIcon(r.kind, sn.entity))}</div><b>${esc(sn.name || (st && st.attributes.friendly_name) || sn.entity)}</b>
        <div class="st ${r.tone}">${esc(r.word)}<small>${esc(r.sub)}</small></div></div>`;
      }).join('');
    }
  }

  /** Klingel oder Bewegung zeigen: das jüngere Ereignis, solange niemand von Hand umgeschaltet hat. */
  _autoEv(reset, ring, mt) {
    const e = this._el;
    if (!e || !e.ev || !e.rtab || !e.mtab) return;
    if (reset) this._evT = null;
    if (this._evT) return;
    if (ring === undefined) { ring = this._ringTime(); mt = eventTime(this._hass.states[this._config.motion.image || this._config.motion.camera]); }
    const show = (mt || 0) > (ring || 0) && (Date.now() - mt) < 30 * 60000 ? 'motion' : 'ring';
    e.ev.dataset.show = show;
    e.rtab.classList.toggle('on', show === 'ring');
    e.mtab.classList.toggle('on', show === 'motion');
  }

  static getStubConfig(hass) {
    const cams = Object.keys((hass && hass.states) || {}).filter((e) => e.startsWith('camera.'));
    return { main: { name: 'Haustür', camera: cams[0] || 'camera.haustuer' }, cameras: cams.slice(1, 3).map((camera) => ({ name: camera.split('.')[1], camera })) };
  }
}

// ---------- Klingel in jeder Ansicht ----------
// Die Karte merkt sich beim Aufbau, in welcher Ansicht sie steht und an welcher Entität das Klingeln hängt.
// Ein Wächter (läuft, sobald die Karte geladen ist, also auf jeder Ansicht) springt beim Klingeln dorthin,
// die Karte öffnet dann das Vollbild und springt nach dem Schließen zurück.
const RING_NAV = 'ha-cam-card.ringnav';
const RING_JUMP = 'ha-cam-card.ringjump';
const RING_BACK = 'ha-cam-card.ringback';

function rememberRingNav(c) {
  try {
    const d = c.doorbell;
    const entity = d && d.popup && d.navigate !== false ? d.image || d.camera : null;
    if (entity) localStorage.setItem(RING_NAV, JSON.stringify({ entity, path: location.pathname }));
    else localStorage.removeItem(RING_NAV);
  } catch (e) { /* kein Speicher: dann eben nur in der Kamera-Ansicht */ }
}

function takeRingJump() {
  try {
    const t = Number(sessionStorage.getItem(RING_JUMP));
    sessionStorage.removeItem(RING_JUMP);
    return t > 0 && Date.now() - t < 90000;
  } catch (e) { return false; }
}

function forgetRingBack() {
  try { sessionStorage.removeItem(RING_BACK); } catch (e) { /* nichts */ }
}

function navigate(path) {
  history.pushState(null, '', path);
  window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }));
}

function goBackAfterRing() {
  try {
    const back = sessionStorage.getItem(RING_BACK);
    if (!back) return;
    sessionStorage.removeItem(RING_BACK);
    if (back !== location.pathname + location.search) navigate(back);
  } catch (e) { /* nichts */ }
}

function startRingWatch() {
  if (window.__haCamRingWatch) return;
  window.__haCamRingWatch = true;
  const tryConnect = () => {
    const ha = document.querySelector('home-assistant');
    const conn = ha && ha.hass && ha.hass.connection;
    if (!conn) return setTimeout(tryConnect, 2000);
    conn.subscribeEvents((ev) => {
      let cfg;
      try { cfg = JSON.parse(localStorage.getItem(RING_NAV) || 'null'); } catch (e) { cfg = null; }
      const d = ev && ev.data;
      if (!cfg || !d || d.entity_id !== cfg.entity || !d.new_state) return;
      const nv = d.new_state.state;
      const ov = d.old_state && d.old_state.state;
      if (!nv || nv === ov || nv === 'unavailable' || nv === 'unknown') return;
      if (ov === 'unavailable' || ov === 'unknown' || ov == null) return; // Neustart, kein Klingeln
      const t = Date.parse(nv);
      const when = Number.isFinite(t) ? t : Date.parse(d.new_state.last_changed);
      if (!(Date.now() - when < 90000)) return;
      if (location.pathname === cfg.path) return; // Kamera-Ansicht ist offen, die Karte macht es selbst
      // Nur im selben Dashboard springen (Handys auf anderen Dashboards bleiben in Ruhe).
      if (location.pathname.split('/')[1] !== cfg.path.split('/')[1]) return;
      try {
        sessionStorage.setItem(RING_BACK, location.pathname + location.search);
        sessionStorage.setItem(RING_JUMP, String(Date.now()));
      } catch (e) { /* nichts */ }
      navigate(cfg.path);
    }, 'state_changed');
  };
  tryConnect();
}

if (!customElements.get('ha-cam-card')) {
  customElements.define('ha-cam-card', HaCamCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-cam-card',
    name: 'ha-cam-card',
    description: 'Haustür live, Klingel, letzte Bewegung, zwei weitere Kameras mit Licht und alle Türen und Bewegungsmelder auf einer Seite.',
  });
  console.info(`%c ha-cam-card ${VERSION} `, 'background:#F2B544;color:#0F1418;border-radius:3px');
  startRingWatch();
}

})();
