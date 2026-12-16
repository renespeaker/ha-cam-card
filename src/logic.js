// Reine Logik der Kamerakarte, ohne Zugriff auf Browser oder Home Assistant.

const pad = (n) => String(n).padStart(2, '0');
export const hhmm = (d) => {
  const x = new Date(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
};

const dayStart = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};

/** Uhrzeit mit Tagesangabe: „07:12“, „gestern 22:40“, „Mo 18:05“, „12.12. 09:00“. */
export function clock(t, now) {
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
export function ago(t, now) {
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
export function kindOf(entityId, state, override) {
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
export function eventTime(state) {
  if (!state) return null;
  const domain = String(state.entity_id || '').split('.')[0];
  if ((domain === 'image' || domain === 'event') && state.state && !Number.isNaN(Date.parse(state.state))) {
    return Date.parse(state.state);
  }
  const t = Date.parse(state.last_changed || state.last_updated);
  return Number.isNaN(t) ? null : t;
}

/** Eine Zeile der Sensorliste: Zustandswort, Farbe, Zeitangaben. */
export function sensorRow(item, state, now) {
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
export function overview(items, states, now, ring = null, events = null) {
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
export function dayFraction(t, now) {
  const s = dayStart(now);
  return Math.min(1, Math.max(0, (new Date(t).getTime() - s) / 86400000));
}

/**
 * Ereignisse von heute aus der Verlaufsantwort (history/history_during_period, minimal_response).
 * kinds: { entity_id: 'motion' | 'ring' }. Liefert [{ t, kind, entity }] sortiert.
 */
export function todayEvents(history, kinds, now) {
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
export function lightInfo(state) {
  if (!state || state.state === 'unavailable') return { on: false, pct: 0, ok: false, dimmable: false };
  const on = state.state === 'on';
  const b = state.attributes && state.attributes.brightness;
  const modes = (state.attributes && state.attributes.supported_color_modes) || [];
  const dimmable = b !== undefined || modes.some((m) => m !== 'onoff');
  const pct = on ? (b === undefined || b === null ? 100 : Math.max(1, Math.round((Number(b) / 255) * 100))) : 0;
  return { on, pct, ok: true, dimmable };
}

/** Welcher Dienst löst einen Knopf aus? */
export function pressService(entityId) {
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
export function webrtcConfig(cam, { muted = true, ui = false } = {}) {
  const c = { type: 'custom:webrtc-camera', muted, ui, intersection: 0 };
  if (cam.stream) c.url = cam.stream;
  if (cam.camera) c.entity = cam.camera;
  if (cam.camera && cam.stream) c.poster = cam.camera;
  if (cam.mode) c.mode = cam.mode;
  if (cam.media) c.media = cam.media;
  return c;
}

/** Aus den Kameras der Konfiguration eine Sensorliste ableiten, wenn keine angegeben ist. */
export function defaultSensors(config) {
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
export function hideCredentials(url) {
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

export function houseFloors(house) {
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
export function conePath(marker, aspect) {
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
export function markerState(marker, state, now) {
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
