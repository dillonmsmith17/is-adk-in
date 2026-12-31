# Is ADK In?

Yes or no for Adirondack backcountry tours and ski areas. A sister site to [Is Tahoe In?](https://github.com/dillonmsmith17/is-tahoe-in), on the same engine.

## Spots

- **Tours:** Marcy Dam, Mt. Marcy Ski Trail, Wright Peak Ski Trail, Avalanche Pass, Whiteface Toll Road, Jackrabbit Trail, Gothics, Bennies Brook Slide, Dix Slides, Snowy Mountain
- **Ski areas:** Whiteface, Gore, West Mountain, Titus, Oak Mountain, McCauley, Mt. Pisgah

All of it lives in `config/locations.json` (coordinates, elevations, skin-track exposure, minimum base per tour). Elevations are approximate; tune them.

## Data

```
config/locations.json     spots, elevations, per-tour minimum base, skin-track exposure, iSkiNY slugs
config/region.json        timezone and Adirondack rules (treeline ~4,500 ft, exposure from 4,000 ft)
config/manual-status.json hand overrides, e.g. trail closures (Avalanche Pass, closed since the July 2025 slide)
src/sources/openmeteo.js  hourly + daily weather at two points per spot, incl. freezing level, wind and modeled snow depth
src/sources/resorts.js    iSkiNY Adirondack snow report: open status, lifts and trails open, base depth, surface
src/engine.js             the verdict rules, shared with Is Tahoe In
src/build.js              runs everything, writes public/data.json, copies the site
site/                     the page (index.html + app.js)
```

Differences from Tahoe:

- **No avalanche center.** avalanche.org doesn't cover the Adirondacks, so tours carry a DEC note instead of a danger rating. Slides and summit snowfields do avalanche: make your own call.
- **No SNOTEL.** Snow depth on tours is Open-Meteo's modeled depth at the core of each route. Ski areas use their own reported base when it's higher.
- **No chain controls** in New York, so there are no road checks.
- **Trail tours vs. slides.** Trail tours (Marcy Dam, Avalanche Pass, the Toll Road, the Jackrabbit) need about a foot of snow; slides and summit routes need 20".

## Run it

Node 20+, no dependencies.

```
npm test          # engine, iSkiNY parser and ADK rules (offline)
npm run demo      # build public/ from sample weather + a saved iSkiNY report
npm run probe     # check the live sources
npm run build     # real build
npm run serve     # preview public/
```

GitHub Actions builds and deploys to Pages on every push and on a schedule, keeping the last good weather if Open-Meteo doesn't answer.
