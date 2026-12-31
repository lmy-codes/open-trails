const $ = id => document.getElementById(id);
const usgs = n => `https://basemap.nationalmap.gov/arcgis/rest/services/${n}/MapServer/tile/{z}/{y}/{x}`;
const SOURCES = {
  topo:    { url: usgs('USGSTopo'), max: 16, by: 'USGS The National Map' },
  sat:     { url: usgs('USGSImageryOnly'), max: 16, by: 'USGS The National Map' },
  sattopo: { url: usgs('USGSImageryTopo'), max: 16, by: 'USGS The National Map' },
  relief:  { url: usgs('USGSShadedReliefOnly'), max: 16, by: 'USGS 3DEP', opacity: .35 },
  lands:   { url: 'https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_Cached_with_PriUnk/MapServer/tile/{z}/{y}/{x}', max: 14, by: 'BLM', opacity: .5 },
  trails:  { url: 'https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', max: 17, by: '© OpenStreetMap contributors, Waymarked Trails' }
};
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', DEMZ = 13;
const fill = (u, z, x, y) => u.replace('{z}', z).replace('{x}', x).replace('{y}', y);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { say('Could not save on this device.'); return false; } }
};
const say = t => $('status').textContent = t;

const style = { version: 8, sources: {}, layers: [] };
for (const [id, s] of Object.entries(SOURCES)) {
  if (id === 'relief') addDetail(style); // detail sits above the base maps, below the overlays
  style.sources[id] = { type: 'raster', tiles: [s.url], tileSize: 256, maxzoom: s.max, attribution: s.by };
  style.layers.push({ id, type: 'raster', source: id, layout: { visibility: id === 'topo' ? 'visible' : 'none' }, paint: { 'raster-opacity': s.opacity ?? 1 } });
}
style.sources.route = { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Routing: BRouter, © OpenStreetMap contributors. Elevation: Mapzen Terrain Tiles' };
style.sources.preview = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
style.layers.push({ id: 'preview', type: 'line', source: 'preview', paint: { 'line-color': '#1c5fd4', 'line-width': 4, 'line-dasharray': [2, 1.5] } });
style.layers.push({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#d9480f', 'line-width': 5 } });

const map = new maplibregl.Map({ container: 'map', style, maxZoom: 19, attributionControl: false, center: store.get('center', [-119.55, 37.74]), zoom: store.get('zoom', 12) });
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
map.addControl(new maplibregl.NavigationControl(), 'top-right');
map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'top-right');
map.on('moveend', () => { store.set('center', map.getCenter().toArray()); store.set('zoom', map.getZoom()); });

// A route is a list of legs; each leg ends at a point the user tapped.
let legs = [], markers = [], line = [], elev = [], profileRun = 0, drawing = false, queue = Promise.resolve();

async function route(a, b, alt = 0) {
  const url = `https://brouter.de/brouter?lonlats=${a.join(',')}|${b.join(',')}&profile=hiking-mountain&alternativeidx=${alt}&format=geojson`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('route');
  return (await r.json()).features[0].geometry.coordinates.map(c => [c[0], c[1]]);
}
async function snapLeg(a, b) {
  if (!$('snap').checked) return [a, b];
  try { return await route(a, b); }
  catch { say('No trail route found (or no signal). Drew a straight line instead.'); return [a, b]; }
}
// Every change goes through here, one at a time, so Undo can step back through it.
const history = [];
function edit(change) {
  queue = queue.then(async () => {
    const before = legs.slice();
    say('');
    await change();
    history.push(before);
    refresh();
  }).catch(() => say('Could not change the route.'));
  return queue;
}
function addPoint(p) {
  edit(async () => {
    const last = legs.at(-1);
    legs = [...legs, last ? await snapLeg(last.at(-1), p) : [p]];
  });
}
// Move the point at the end of leg i, re-routing the legs on both sides.
function movePoint(i, leg, p) {
  edit(async () => {
    if (legs[i] !== leg) return;
    const next = legs.slice();
    if (i === 0) next[0] = [p];
    else next[i] = await snapLeg(legs[i-1].at(-1), p);
    if (legs[i+1]) {
      next[i+1] = await snapLeg(next[i].at(-1), legs[i+1].at(-1));
      if (i === 0) next[0] = [next[1][0]];
    }
    legs = next;
  });
}
// Pull the middle of a leg through a new point.
function bendLeg(leg, p) {
  edit(async () => {
    const i = legs.indexOf(leg);
    if (i < 1) return;
    const first = await snapLeg(legs[i-1].at(-1), p), second = await snapLeg(first.at(-1), leg.at(-1));
    legs = [...legs.slice(0, i), first, second, ...legs.slice(i + 1)];
  });
}
// Head back to the start, preferring the way that repeats the least of what's already walked.
function closeLoop() {
  if (legs.length < 2) return say('Add at least two points first.');
  edit(async () => {
    const from = legs.at(-1).at(-1), to = line[0];
    let best = [from, to];
    if ($('snap').checked) {
      say('Looking for a different way back…');
      const found = (await Promise.allSettled([0, 1, 2, 3].map(n => route(from, to, n)))).filter(r => r.status === 'fulfilled').map(r => r.value);
      const walked = Geo.resample(line, 20);
      const scored = found.map(c => ({ c, repeat: Geo.overlap(c, walked), len: Geo.length(c) })).sort((x, y) => x.repeat - y.repeat || x.len - y.len);
      if (!scored.length) say('No trail back found (or no signal). Drew a straight line instead.');
      else {
        best = scored[0].c;
        say(scored[0].repeat > .5 ? 'Mostly the same way back. Drag the line onto another trail.' : 'Loop closed. Drag the line to try other trails.');
      }
    }
    legs = [...legs, best];
  });
}

// Dragging the line.
let drag = null, justDragged = false;
function legAt(pt, reach) {
  let found = null, min = reach;
  for (let i = 1; i < legs.length; i++) {
    let a = map.project(legs[i][0]);
    for (const c of legs[i]) {
      const b = map.project(c), dx = b.x - a.x, dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(pt.x - a.x - t * dx, pt.y - a.y - t * dy);
      if (d < min) { min = d; found = legs[i]; }
      a = b;
    }
  }
  return found;
}
const setPreview = c => map.getSource('preview')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: c } });
async function preview() {
  if (!drag || drag.busy || !drag.moved) return;
  const d = drag, p = d.to, a = legs[legs.indexOf(d.leg) - 1]?.at(-1);
  if (!a) return;
  d.busy = true;
  let c = [a, p, d.leg.at(-1)];
  if ($('snap').checked) try { const one = await route(a, p); c = one.concat(await route(one.at(-1), d.leg.at(-1))); } catch {}
  if (drag !== d) return;
  setPreview(c);
  setTimeout(() => { d.busy = false; if (d.to !== p) preview(); }, 350);
}
// A dot and a hand cursor show where the line can be grabbed.
const handleEl = document.createElement('div'); handleEl.className = 'handle';
const handle = new maplibregl.Marker({ element: handleEl });
function hover(e) {
  if (e.points) return;
  const on = e.originalEvent.target === map.getCanvas() && legAt(e.point, 18);
  map.getCanvas().style.cursor = on ? 'grab' : '';
  if (on) handle.setLngLat(e.lngLat).addTo(map); else handle.remove();
}
function dragStart(e) {
  justDragged = false;
  if (e.points?.length > 1) { drag = null; handle.remove(); return setPreview([]); }
  if (e.originalEvent.button > 0 || e.originalEvent.target !== map.getCanvas()) return;
  const leg = legAt(e.point, e.points ? 28 : 18);
  if (!leg) return;
  e.preventDefault(); // keep the map still while the line is being pulled
  drag = { leg, from: e.point, moved: false };
}
function dragMove(e) {
  if (!drag) return hover(e);
  if (!drag.moved && Math.hypot(e.point.x - drag.from.x, e.point.y - drag.from.y) < 8) return;
  drag.moved = true; handle.setLngLat(e.lngLat).addTo(map); drag.to = [e.lngLat.lng, e.lngLat.lat]; preview();
}
function dragEnd() {
  if (!drag) return;
  const { leg, moved, to } = drag;
  drag = null; setPreview([]); handle.remove();
  if (moved) { justDragged = true; bendLeg(leg, to); }
}

function refresh() {
  line = legs.flatMap((l, i) => i ? l.slice(1) : l);
  map.getSource('route')?.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: line.length > 1 ? line : [] } });
  markers.forEach(m => m.remove());
  markers = legs.map((l, i) => {
    const el = document.createElement('div'); el.className = 'pin'; el.append(document.createElement('i'));
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(l.at(-1)).addTo(map);
    m.on('dragend', () => { const p = m.getLngLat(); movePoint(i, l, [p.lng, p.lat]); });
    return m;
  });
  $('dist').textContent = (Geo.length(line) / 1609.344).toFixed(2);
  updateProfile();
}

const demCache = new Map();
function demTile(x, y) {
  const key = x + '/' + y;
  if (!demCache.has(key)) demCache.set(key, (async () => {
    const r = await fetch(fill(DEM, DEMZ, x, y));
    if (!r.ok) throw new Error('elevation');
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' });
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    return g.getImageData(0, 0, 256, 256).data;
  })().catch(e => { demCache.delete(key); throw e; }));
  return demCache.get(key);
}
async function elevationAt(p) {
  const [x, y] = Geo.tileXY(p[0], p[1], DEMZ), d = await demTile(Math.floor(x), Math.floor(y));
  const i = (Math.floor((y % 1) * 256) * 256 + Math.floor((x % 1) * 256)) * 4;
  return d[i] * 256 + d[i+1] + d[i+2] / 256 - 32768;
}
async function updateProfile() {
  const run = ++profileRun, c = $('profile'), g = c.getContext('2d');
  c.width = c.clientWidth; g.clearRect(0, 0, c.width, c.height);
  elev = []; $('gain').textContent = $('loss').textContent = '0';
  if (line.length < 2) return;
  try {
    const pts = Geo.resample(line, Math.max(25, Geo.length(line) / 1500));
    const e = await Promise.all(pts.map(elevationAt));
    if (run !== profileRun) return;
    const { gain, loss } = Geo.climb(e);
    $('gain').textContent = Math.round(gain * 3.28084); $('loss').textContent = Math.round(loss * 3.28084);
    const lo = Math.min(...e), span = Math.max(Math.max(...e) - lo, 30);
    g.beginPath(); g.moveTo(0, c.height);
    e.forEach((v, i) => g.lineTo(i / (e.length - 1) * c.width, c.height - 4 - (v - lo) / span * (c.height - 10)));
    g.lineTo(c.width, c.height); g.fillStyle = '#24533b55'; g.fill();
    elev = await Promise.all(line.map(elevationAt));
  } catch { if (run === profileRun) { $('gain').textContent = $('loss').textContent = '–'; say('Elevation unavailable here without signal.'); } }
}

map.on('click', e => {
  if (justDragged) { justDragged = false; return; }
  if (drawing && e.originalEvent.target === map.getCanvas()) addPoint([e.lngLat.lng, e.lngLat.lat]);
});
map.on('mousedown', dragStart); map.on('touchstart', dragStart);
map.on('mousemove', dragMove); map.on('touchmove', dragMove);
for (const t of ['mouseup', 'touchend', 'touchcancel']) document.addEventListener(t, dragEnd);
$('loop').onclick = closeLoop;
$('draw').onclick = () => {
  drawing = !drawing; $('draw').setAttribute('aria-pressed', drawing);
  say(drawing ? 'Tap to add points. Drag the line or a point to change trails.' : '');
};
$('undo').onclick = () => queue = queue.then(() => { if (history.length) { legs = history.pop(); refresh(); } });
$('clear').onclick = () => { if (legs.length) edit(() => { legs = []; }); };
$('more').onclick = () => { $('menu').hidden = !$('menu').hidden; $('more').setAttribute('aria-expanded', !$('menu').hidden); };

const base = () => document.querySelector('[name=base]:checked').value;
let detailFailed = false; // weak signal: fall back to the USGS tiles rather than a blank close-up
const refreshDetail = () => showDetail(map, base(), navigator.onLine && $('sharp').checked && !detailFailed);
$('sharp').onchange = () => { detailFailed = false; refreshDetail(); };
map.on('error', e => { if (e.sourceId === 'osm' && !detailFailed) { detailFailed = true; refreshDetail(); } });
document.querySelectorAll('[name=base]').forEach(r => r.onchange = () => {
  ['topo', 'sat', 'sattopo'].forEach(id => map.setLayoutProperty(id, 'visibility', id === r.value ? 'visible' : 'none'));
  refreshDetail();
});
map.once('styledata', refreshDetail);
addEventListener('online', () => { detailFailed = false; refreshDetail(); }); addEventListener('offline', refreshDetail);
document.querySelectorAll('[data-layer]').forEach(c => c.onchange = () =>
  map.setLayoutProperty(c.dataset.layer, 'visibility', c.checked ? 'visible' : 'none'));

function item(list, label, actions) {
  const li = document.createElement('li'), s = document.createElement('span');
  s.textContent = label; li.append(s);
  for (const [t, fn] of actions) { const b = document.createElement('button'); b.textContent = t; b.onclick = fn; li.append(b); }
  list.append(li);
}
function show(newLegs) {
  edit(() => { legs = newLegs; }).then(() => {
    if (line.length) map.fitBounds(line.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(line[0], line[0])), { padding: 60, maxZoom: 15 });
  });
}
function listRoutes() {
  $('routes').replaceChildren();
  store.get('routes', []).forEach((r, i) => item($('routes'), r.name, [
    ['Open', () => show(r.legs.slice())],
    ['Delete', () => { const a = store.get('routes', []); a.splice(i, 1); store.set('routes', a); listRoutes(); }]
  ]));
}
$('save').onclick = () => {
  if (line.length < 2) return say('Draw a route first.');
  const name = $('rname').value.trim() || 'Route ' + new Date().toLocaleDateString();
  if (store.set('routes', [...store.get('routes', []), { name, legs }])) { listRoutes(); say('Saved.'); }
};
$('export').onclick = () => {
  if (line.length < 2) return say('Draw a route first.');
  const name = $('rname').value.trim() || 'route', a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([Geo.toGPX(name, line, elev)], { type: 'application/gpx+xml' }));
  a.download = name.replace(/[^\p{L}\p{N} _-]/gu, '') + '.gpx'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('import').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const doc = new DOMParser().parseFromString(await f.text(), 'application/xml');
  let pts = [...doc.querySelectorAll('trkpt')]; if (!pts.length) pts = [...doc.querySelectorAll('rtept')];
  const c = pts.map(p => [+p.getAttribute('lon'), +p.getAttribute('lat')]).filter(p => p.every(Number.isFinite));
  e.target.value = '';
  if (c.length < 2) return say('No route found in that file.');
  show([[c[0]], ...Geo.split(c, 1000)]);
};

// Offline areas: tiles go in Cache Storage, served by sw.js.
const MAXTILES = 6000;
function areaUrls(b) {
  const urls = [];
  for (const id of ['topo', 'sat']) for (const t of Geo.tiles(b, 8, 16)) urls.push(fill(SOURCES[id].url, ...t));
  for (const t of Geo.tiles(b, DEMZ, DEMZ)) urls.push(fill(DEM, ...t));
  return urls;
}
function listAreas() {
  $('areas').replaceChildren();
  store.get('areas', []).forEach((a, i) => item($('areas'), `${a.name} (${a.count} tiles)`, [
    ['View', () => map.fitBounds([[a.b[0], a.b[1]], [a.b[2], a.b[3]]])],
    ['Delete', async () => {
      const all = store.get('areas', []); all.splice(i, 1); store.set('areas', all);
      const keep = new Set(all.flatMap(x => areaUrls(x.b))), cache = await caches.open('tiles');
      await Promise.all(areaUrls(a.b).filter(u => !keep.has(u)).map(u => cache.delete(u)));
      listAreas();
    }]
  ]));
}
$('download').onclick = async () => {
  if (!('caches' in window)) return say('Offline download needs the app opened over https.');
  const bb = map.getBounds(), b = [bb.getWest(), bb.getSouth(), bb.getEast(), bb.getNorth()];
  if (map.getZoom() < 10) return say('Zoom in further, then download.');
  const urls = areaUrls(b);
  if (urls.length > MAXTILES) return say(`That area is too big (${urls.length} tiles). Zoom in.`);
  $('download').disabled = true;
  try {
    await navigator.storage?.persist?.();
    const cache = await caches.open('tiles');
    let done = 0, failed = 0, next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < urls.length) {
        const u = urls[next++];
        try { if (!await cache.match(u)) await cache.add(u); } catch { failed++; }
        if (++done % 20 === 0) say(`Downloading ${done} of ${urls.length}…`);
      }
    }));
    store.set('areas', [...store.get('areas', []), { name: $('rname').value.trim() || 'Area ' + (store.get('areas', []).length + 1), b, count: urls.length - failed }]);
    listAreas();
    say(failed ? `Saved, but ${failed} tiles failed. Delete and retry for full coverage.` : 'Area saved for offline use.');
  } catch { say('Download failed. The device may be out of space.'); }
  $('download').disabled = false;
};

listRoutes(); listAreas();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
