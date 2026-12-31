// Pure helpers: distance, tiles, gain, GPX. Coordinates are [lon, lat].
const Geo = {
  meters(a, b) {
    const R = 6371008.8, r = Math.PI / 180;
    const h = Math.sin((b[1]-a[1])*r/2)**2 + Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((b[0]-a[0])*r/2)**2;
    return 2 * R * Math.asin(Math.sqrt(h));
  },
  length(line) { let d = 0; for (let i = 1; i < line.length; i++) d += Geo.meters(line[i-1], line[i]); return d; },
  resample(line, step) {
    if (line.length < 2) return line.slice();
    const out = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = line[i-1], b = line[i], n = Math.max(1, Math.ceil(Geo.meters(a, b) / step));
      for (let k = 1; k <= n; k++) out.push([a[0]+(b[0]-a[0])*k/n, a[1]+(b[1]-a[1])*k/n]);
    }
    return out;
  },
  // Share of `line` that runs within 20 m of the already-resampled `walked` points.
  overlap(line, walked) {
    const pts = Geo.resample(line, 20);
    return pts.filter(p => walked.some(w => Math.abs(w[1] - p[1]) < .0002 && Geo.meters(p, w) < 20)).length / pts.length;
  },
  // Cut a track into consecutive pieces of about `size` metres that share their end points.
  split(line, size) {
    const out = []; let start = 0, d = 0;
    for (let i = 1; i < line.length; i++) {
      d += Geo.meters(line[i-1], line[i]);
      if (d >= size || i === line.length - 1) { out.push(line.slice(start, i + 1)); start = i; d = 0; }
    }
    return out;
  },
  tileXY(lon, lat, z) {
    const n = 2**z, r = lat * Math.PI / 180;
    return [(lon + 180) / 360 * n, (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n];
  },
  tiles(b, minZ, maxZ) { // b = [west, south, east, north]
    const out = [];
    for (let z = minZ; z <= maxZ; z++) {
      const [x0, y0] = Geo.tileXY(b[0], b[3], z).map(Math.floor), [x1, y1] = Geo.tileXY(b[2], b[1], z).map(Math.floor);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y]);
    }
    return out;
  },
  // Ignore wiggles under `threshold` metres so noisy elevation data doesn't inflate the total.
  climb(elev, threshold = 3) {
    let gain = 0, loss = 0, ref = elev[0];
    for (const e of elev) {
      const d = e - ref;
      if (d >= threshold) { gain += d; ref = e; } else if (d <= -threshold) { loss -= d; ref = e; }
    }
    return { gain, loss };
  },
  toGPX(name, line, elev) {
    const esc = s => s.replace(/[<>&"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
    const pts = line.map((p, i) => `<trkpt lat="${p[1].toFixed(6)}" lon="${p[0].toFixed(6)}">${elev && elev.length === line.length ? `<ele>${elev[i].toFixed(1)}</ele>` : ''}</trkpt>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Open Trails" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name><trkseg>\n${pts}\n</trkseg></trk></gpx>\n`;
  }
};
if (typeof module !== 'undefined') module.exports = Geo;
