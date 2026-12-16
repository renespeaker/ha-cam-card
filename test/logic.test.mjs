import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clock,
  ago,
  kindOf,
  eventTime,
  sensorRow,
  overview,
  dayFraction,
  todayEvents,
  lightInfo,
  pressService,
  webrtcConfig,
  defaultSensors,
  hideCredentials,
  houseFloors,
  markerState,
  conePath,
} from '../src/logic.js';

const now = new Date('2026-12-16T07:44:00+01:00');
const min = (m) => new Date(now.getTime() - m * 60000).toISOString();
const st = (entity_id, state, changedMinAgo, attributes = {}) => ({ entity_id, state, last_changed: min(changedMinAgo), last_updated: min(changedMinAgo), attributes });

test('Uhrzeit mit Tagesangabe', () => {
  assert.equal(clock(min(32), now), '07:12');
  assert.equal(clock('2026-12-15T22:40:00+01:00', now), 'gestern 22:40');
  assert.equal(clock('2026-12-13T18:05:00+01:00', now), 'So 18:05');
  assert.equal(clock('2026-12-01T09:00:00+01:00', now), '1.12. 09:00');
  assert.equal(clock(null, now), '');
});

test('Abstand zu jetzt', () => {
  assert.equal(ago(min(0.2), now), 'gerade eben');
  assert.equal(ago(min(12), now), 'vor 12 Min.');
  assert.equal(ago(min(150), now), 'vor 2 Std.');
  assert.equal(ago(min(60 * 30), now), 'vor 1 Tag');
});

test('Art des Sensors aus device_class, Domain oder Name', () => {
  assert.equal(kindOf('binary_sensor.x', { attributes: { device_class: 'motion' } }), 'motion');
  assert.equal(kindOf('binary_sensor.tur_garage_contact', { attributes: {} }), 'opening');
  assert.equal(kindOf('binary_sensor.terrasse_links_bewegung', { attributes: {} }), 'motion');
  assert.equal(kindOf('camera.doorstation_letzte_bewegung', {}), 'event');
  assert.equal(kindOf('sensor.temp', {}), 'other');
  assert.equal(kindOf('sensor.temp', {}, 'motion'), 'motion');
});

test('Bild-Entität: Zeitpunkt steht im Zustand', () => {
  const s = { entity_id: 'image.klingel', state: '2026-12-16T06:58:00+01:00', last_changed: min(5) };
  assert.equal(eventTime(s), Date.parse('2026-12-16T06:58:00+01:00'));
  assert.equal(eventTime(st('binary_sensor.a', 'off', 10)), now.getTime() - 600000);
});

test('Zeilen der Sensorliste', () => {
  const m = sensorRow({ entity: 'binary_sensor.t' }, st('binary_sensor.t', 'on', 13, { device_class: 'motion' }), now);
  assert.deepEqual([m.word, m.tone, m.sub], ['Bewegung', 'motion', '07:31 · vor 13 Min.']);
  const d = sensorRow({ entity: 'binary_sensor.d' }, st('binary_sensor.d', 'off', 90, { device_class: 'door' }), now);
  assert.deepEqual([d.word, d.tone, d.sub], ['zu', 'good', 'seit 06:14']);
  const o = sensorRow({ entity: 'binary_sensor.d' }, st('binary_sensor.d', 'on', 5, { device_class: 'door' }), now);
  assert.deepEqual([o.word, o.tone], ['offen', 'bad']);
  const u = sensorRow({ entity: 'binary_sensor.d' }, st('binary_sensor.d', 'unavailable', 5), now);
  assert.equal(u.word, 'nicht erreichbar');
});

const items = [
  { entity: 'binary_sensor.tl', name: 'Terrasse links' },
  { entity: 'binary_sensor.tr', name: 'Terrasse rechts' },
  { entity: 'binary_sensor.tt', name: 'Tür Terrasse' },
];

test('Kopfzeile: alles ruhig', () => {
  const states = {
    'binary_sensor.tl': st('binary_sensor.tl', 'off', 40, { device_class: 'motion' }),
    'binary_sensor.tr': st('binary_sensor.tr', 'off', 12, { device_class: 'motion' }),
    'binary_sensor.tt': st('binary_sensor.tt', 'off', 600, { device_class: 'door' }),
  };
  const o = overview(items, states, now, Date.parse('2026-12-16T06:58:00+01:00'));
  assert.equal(o.level, 'good');
  assert.equal(o.title, 'Alles ruhig');
  assert.equal(o.sub, 'Alle Türen zu · letzte Bewegung Terrasse rechts vor 12 Min. · letzte Klingel 06:58');
});

test('Kopfzeile: Bewegung und offene Tür', () => {
  const states = {
    'binary_sensor.tl': st('binary_sensor.tl', 'on', 1, { device_class: 'motion' }),
    'binary_sensor.tr': st('binary_sensor.tr', 'off', 12, { device_class: 'motion' }),
    'binary_sensor.tt': st('binary_sensor.tt', 'off', 600, { device_class: 'door' }),
  };
  assert.equal(overview(items, states, now).title, 'Bewegung Terrasse links');
  states['binary_sensor.tt'] = st('binary_sensor.tt', 'on', 20, { device_class: 'door' });
  const o = overview(items, states, now);
  assert.equal(o.level, 'bad');
  assert.equal(o.title, 'Tür Terrasse offen');
  assert.match(o.sub, /^seit 07:24/);
});

test('Ereignisse von heute aus dem Verlauf', () => {
  const s = (iso) => Date.parse(iso) / 1000;
  const hist = {
    'binary_sensor.tl': [
      { s: 'on', lu: s('2026-12-15T23:50:00+01:00') },
      { s: 'off', lu: s('2026-12-16T00:01:00+01:00') },
      { s: 'on', lu: s('2026-12-16T06:10:00+01:00') },
      { s: 'on', lu: s('2026-12-16T06:11:00+01:00') },
      { s: 'off', lu: s('2026-12-16T06:12:00+01:00') },
      { s: 'on', lu: s('2026-12-16T07:31:00+01:00') },
    ],
    'image.klingel': [
      { s: '2026-12-15T18:21:00+01:00', lu: s('2026-12-16T00:00:00+01:00') },
      { s: '2026-12-16T06:58:00+01:00', lu: s('2026-12-16T06:58:02+01:00') },
    ],
  };
  const ev = todayEvents(hist, { 'binary_sensor.tl': 'motion', 'image.klingel': 'ring' }, now);
  assert.deepEqual(ev.map((e) => [e.kind, new Date(e.t).getHours(), new Date(e.t).getMinutes()]), [
    ['motion', 6, 10],
    ['ring', 6, 58],
    ['motion', 7, 31],
  ]);
  assert.ok(Math.abs(dayFraction(now, now) - (7 * 60 + 44) / 1440) < 1e-9);
});

test('Licht', () => {
  assert.deepEqual(lightInfo(st('light.a', 'on', 1, { brightness: 178 })), { on: true, pct: 70, ok: true, dimmable: true });
  assert.deepEqual(lightInfo(st('light.a', 'off', 1, { supported_color_modes: ['brightness'] })), { on: false, pct: 0, ok: true, dimmable: true });
  assert.equal(lightInfo(st('light.a', 'on', 1, { supported_color_modes: ['onoff'] })).dimmable, false);
  assert.equal(lightInfo(undefined).ok, false);
});

test('Dienst je Knopf', () => {
  assert.deepEqual(pressService('button.doorstation_relay'), ['button', 'press']);
  assert.deepEqual(pressService('lock.haustuer'), ['lock', 'unlock']);
  assert.deepEqual(pressService('switch.licht'), ['switch', 'toggle']);
});

test('webrtc-camera bekommt Name oder Entität, nie mehr', () => {
  assert.deepEqual(webrtcConfig({ stream: 'terrasse_links', camera: 'camera.terrasse_links' }), {
    type: 'custom:webrtc-camera', muted: true, ui: false, intersection: 0, url: 'terrasse_links', entity: 'camera.terrasse_links', poster: 'camera.terrasse_links',
  });
  assert.equal(webrtcConfig({ camera: 'camera.haustur' }, { muted: false, ui: true }).muted, false);
});

test('Sensorliste aus den Kameras ableiten', () => {
  const s = defaultSensors({
    main: { name: 'Haustür', camera: 'camera.haustur' },
    motion: { camera: 'camera.letzte_bewegung' },
    cameras: [{ name: 'Terrasse links', motion: 'binary_sensor.tl' }, { name: 'Terrasse rechts', motion: 'binary_sensor.tr', contact: 'binary_sensor.tt' }],
  });
  assert.deepEqual(s.map((x) => x.entity), ['camera.letzte_bewegung', 'binary_sensor.tl', 'binary_sensor.tr', 'binary_sensor.tt']);
});

test('Zugangsdaten in Adressen ausblenden', () => {
  assert.equal(hideCredentials('rtsp://user:geheim@10.0.0.5:554/x'), 'rtsp://***@10.0.0.5:554/x');
});

test('Hausansicht: Ebenen und Punkte', () => {
  const f = houseFloors({ image: '/local/haus.png', markers: [{ entity: 'binary_sensor.a', x: 20, y: 120 }, { entity: 'x' }, { entity: 'camera.c', x: '50', y: 5, camera: 0 }] });
  assert.equal(f.length, 1);
  assert.equal(f[0].name, 'EG');
  assert.deepEqual(f[0].markers.map((m) => [m.x, m.y, m.camera]), [[20, 100, undefined], [50, 5, '0']]);
  assert.deepEqual(houseFloors({ floors: [{ name: 'OG', image: 'a.png' }, { name: 'leer' }] }).map((x) => x.name), ['OG']);
  assert.deepEqual(houseFloors(undefined), []);
});

test('Punkt in der Hausansicht', () => {
  const m = markerState({ entity: 'binary_sensor.tl' }, st('binary_sensor.tl', 'on', 13, { device_class: 'motion' }), now);
  assert.deepEqual(m, { kind: 'motion', tone: 'motion', label: 'Bewegung 07:31' });
  assert.equal(markerState({ entity: 'binary_sensor.d', name: 'Tor' }, st('binary_sensor.d', 'on', 3, { device_class: 'garage_door' }), now).label, 'Tor offen');
  assert.equal(markerState({ entity: 'binary_sensor.d' }, st('binary_sensor.d', 'off', 3, { device_class: 'door' }), now).tone, 'good');
  const cam = (m) => ({ entity_id: 'camera.letzte_bewegung', state: 'idle', last_changed: min(m), last_updated: min(m), attributes: {} });
  assert.deepEqual(markerState({ entity: 'camera.letzte_bewegung' }, cam(1), now), { kind: 'motion', tone: 'motion', label: 'Bewegung 07:43' });
  assert.equal(markerState({ entity: 'camera.letzte_bewegung' }, cam(5), now).tone, '');
  const o = overview([{ entity: 'camera.letzte_bewegung', name: 'Haustür' }], { 'camera.letzte_bewegung': cam(1) }, now);
  assert.equal(o.title, 'Bewegung Haustür');
});

test('0.1.2: fehlende, offline und leere Sensoren unterscheiden', () => {
  assert.equal(sensorRow({ entity: 'binary_sensor.x' }, undefined, now).word, 'fehlt');
  assert.equal(sensorRow({ entity: 'binary_sensor.x' }, st('binary_sensor.x', 'unavailable', 3), now).word, 'nicht erreichbar');
  assert.equal(sensorRow({ entity: 'binary_sensor.x' }, st('binary_sensor.x', 'unknown', 3), now).word, 'kein Wert');
});

test('0.1.2: Ereignis-Entität zählt als Bewegung, Neustart zählt nicht als Klingeln', () => {
  const sec = (h, m) => new Date(`2026-12-16T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+01:00`).getTime() / 1000;
  const iso = (h, m) => new Date(sec(h, m) * 1000).toISOString();
  const hist = {
    'event.tuer_motion': [{ s: iso(5, 0), lu: sec(0, 0) }, { s: iso(6, 20), lu: sec(6, 20) }, { s: iso(7, 2), lu: sec(7, 2) }],
    'image.klingel': [{ s: iso(6, 0), lu: sec(0, 0) }, { s: 'unavailable', lu: sec(7, 10) }, { s: iso(6, 0), lu: sec(7, 11) }],
  };
  const ev = todayEvents(hist, { 'event.tuer_motion': 'stamp', 'image.klingel': 'ring' }, now);
  assert.deepEqual(ev.map((e) => [e.kind, new Date(e.t).getHours(), new Date(e.t).getMinutes()]), [['motion', 6, 20], ['motion', 7, 2]]);
});

test('0.1.2: Kopfzeile nimmt die letzte Bewegung aus dem Verlauf', () => {
  const items = [{ entity: 'binary_sensor.garage', name: 'Garage', kind: 'motion' }];
  const states = { 'binary_sensor.garage': st('binary_sensor.garage', 'off', 1) };
  assert.match(overview(items, states, now, null, [{ t: now.getTime() - 40 * 60000, kind: 'motion', entity: 'binary_sensor.garage' }]).sub, /letzte Bewegung Garage vor 40 Min\./);
  assert.doesNotMatch(overview(items, states, now, null, []).sub, /letzte Bewegung/);
  assert.match(overview(items, states, now, null, null).sub, /letzte Bewegung Garage vor 1 Min\./);
});

test('0.1.3: Sichtkegel als SVG-Pfad', () => {
  assert.equal(conePath({ x: 50, y: 50 }, 1), '');
  const d = conePath({ x: 50, y: 60, cone: { direction: 90, spread: 90, length: 20 } }, 0.5);
  // Spitze am Melder (y in Flächeneinheiten: 60 × 0,5 = 30), Bogen 20 Einheiten weiter unten
  assert.match(d, /^M50\.00 30\.00 L64\.14 44\.14 A20 20 0 0 1 35\.86 44\.14 Z$/);
  assert.match(conePath({ x: 0, y: 0, cone: { spread: 270 } }, 1), / 0 1 1 /);
});

test('0.1.4: y aus Home-Assistant-YAML (wird zu true) und pos', () => {
  const f = houseFloors({ image: '/local/h.png', markers: [{ entity: 'a', x: 10, true: 20 }, { entity: 'b', pos: [30, 40] }, { entity: 'c', left: 5, top: 6 }] });
  assert.deepEqual(f[0].markers.map((m) => [m.x, m.y]), [[10, 20], [30, 40], [5, 6]]);
});

test('todayEvents: Bild-Entität als stamp zählt jede neue Uhrzeit, Neustart nicht', () => {
  const now = new Date('2026-12-16T18:00:00+01:00');
  const h = { 'image.x': [
    { s: '2026-12-15T20:00:00+00:00', lu: Date.parse('2026-12-16T00:00:00+01:00') / 1000 },
    { s: '2026-12-16T15:30:00+00:00', lu: Date.parse('2026-12-16T16:30:00+01:00') / 1000 },
    { s: 'unavailable', lu: Date.parse('2026-12-16T16:40:00+01:00') / 1000 },
    { s: '2026-12-16T15:30:00+00:00', lu: Date.parse('2026-12-16T16:41:00+01:00') / 1000 },
  ] };
  const ev = todayEvents(h, { 'image.x': 'stamp' }, now);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, 'motion');
});
