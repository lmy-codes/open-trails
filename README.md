# Open Trails (first version)

Free trail map and route planner: USGS topo and satellite, layers, trail-snapping routes,
Drag the line or a point to switch trails; "Close loop" returns by a different way.
elevation, GPX import/export, offline area downloads. US only.

## Run it
    python3 -m http.server 8000
Open http://localhost:8000. To use it on a phone, put this folder on any https host
(GitHub Pages, Netlify, Cloudflare Pages), open it, and "Add to Home Screen".

## Limits
- Sharp close-up maps need signal; offline shows the downloaded USGS tiles, which soften when zoomed far in.
- Offline: maps, saved routes and elevation for downloaded areas work. Snapping to trails needs signal.
- Routing uses the free public brouter.de server. For many users, run your own BRouter.
- Public map servers are shared. Before a wide launch, host your own tiles (e.g. Protomaps).
- "Marked hiking routes" covers signed routes, not every trail, and is not downloaded.
- Browsers can evict offline data, especially on iPhone. Check it before you leave signal.

## Credits
USGS The National Map; USDA NAIP; OpenFreeMap / OpenMapTiles; maplibre-contour; BLM; OpenStreetMap contributors (ODbL); BRouter; Waymarked Trails;
Mapzen Terrain Tiles (see https://github.com/tilezen/joerd/blob/master/docs/attribution.md); MapLibre GL JS.
