// Close-up layers. USGS tiles stop around zoom 15, so past that we draw from data that stays sharp:
// vector trails and labels (OpenFreeMap), contours built from elevation tiles, and 0.6 m aerial photos (NAIP).
const DETAIL_ZOOM = 15;
function addDetail(style) {
  if (!navigator.onLine) return;
  const contour = new mlcontour.DemSource({ url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', encoding: 'terrarium', maxzoom: 13, worker: false });
  contour.setupMaplibre(maplibregl);
  style.glyphs = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  Object.assign(style.sources, {
    osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors' },
    dem: { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 13 },
    contours: { type: 'vector', maxzoom: 16, tiles: [contour.contourProtocolUrl({ multiplier: 3.28084, thresholds: { 14: [40, 200] }, elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours' })] },
    naip: { type: 'raster', tileSize: 256, maxzoom: 19, attribution: 'USDA NAIP via USGS',
      tiles: ['https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=jpgpng&f=image'] }
  });
  const add = (id, type, rest) => style.layers.push({ id, type, minzoom: DETAIL_ZOOM, layout: {}, paint: {}, ...rest });
  const vec = (id, type, layer, rest) => add(id, type, { source: 'osm', 'source-layer': layer, ...rest });
  const label = { 'text-font': ['Noto Sans Regular'], 'text-size': 13 };
  const halo = color => ({ 'text-color': color, 'text-halo-color': '#fff', 'text-halo-width': 1.5 });
  add('naip', 'raster', { source: 'naip', layout: { visibility: 'none' } });
  add('d-bg', 'background', { paint: { 'background-color': '#f2efe6' } });
  vec('d-green', 'fill', 'landcover', { filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'wetland']]], paint: { 'fill-color': '#d3e3c2' } });
  vec('d-water', 'fill', 'water', { paint: { 'fill-color': '#a9cfe8' } });
  add('d-shade', 'hillshade', { source: 'dem', paint: { 'hillshade-exaggeration': .3 } });
  add('d-contour', 'line', { source: 'contours', 'source-layer': 'contours', paint: { 'line-color': '#a0794e', 'line-opacity': .55, 'line-width': ['match', ['get', 'level'], 1, 1.4, .6] } });
  add('d-contour-label', 'symbol', { source: 'contours', 'source-layer': 'contours', filter: ['==', ['get', 'level'], 1],
    layout: { ...label, 'text-size': 11, 'symbol-placement': 'line', 'text-field': ['concat', ['to-string', ['get', 'ele']], ' ft'] }, paint: halo('#7a5a35') });
  vec('d-stream', 'line', 'waterway', { paint: { 'line-color': '#5b9bc9', 'line-width': 1.5 } });
  vec('d-road', 'line', 'transportation', { filter: ['!', ['in', ['get', 'class'], ['literal', ['path', 'track', 'rail', 'ferry']]]],
    layout: { 'line-cap': 'round' }, paint: { 'line-color': '#8d8d8d', 'line-width': 4 } });
  vec('d-trail', 'line', 'transportation', { filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
    paint: { 'line-color': '#3b2a1a', 'line-width': 2, 'line-dasharray': [3, 1.5] } });
  vec('d-trail-name', 'symbol', 'transportation_name', { layout: { ...label, 'symbol-placement': 'line', 'text-field': ['get', 'name'] }, paint: halo('#3b2a1a') });
  vec('d-place', 'symbol', 'poi', { filter: ['has', 'name'], layout: { ...label, 'text-size': 12, 'text-field': ['get', 'name'] }, paint: halo('#444') });
  vec('d-peak', 'symbol', 'mountain_peak', { layout: { ...label, 'text-field': ['get', 'name'] }, paint: halo('#222') });
}
// The drawn map needs signal; offline we keep showing the downloaded USGS tiles.
function showDetail(map, base, on) {
  for (const layer of map.getStyle().layers) {
    const id = layer.id;
    const show = id === 'naip' ? base !== 'topo' && on
      : id.startsWith('d-') ? on && (base === 'topo' || (base === 'sattopo' && /contour|trail|stream|peak/.test(id)))
      : null;
    if (show !== null) map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
  }
}
