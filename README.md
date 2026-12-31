# Is ADK In?

Yes or no for backcountry tours and ski areas in the Adirondacks and within about two hours of Schenectady. A sister site to [Is Tahoe In?](https://github.com/dillonmsmith17/is-tahoe-in), on the same engine.

## Spots

- **Lake Placid & the Loj:** Whiteface, Mt. Pisgah, Mt. Van Ho XC, Marcy Dam, Mt. Marcy Ski Trail, Wright Peak Ski Trail, Avalanche Pass, Whiteface Toll Road, Jackrabbit Trail
- **Keene Valley & Dix:** Gothics, Bennies Brook Slide, Dix Slides
- **Northern ADK:** Titus Mountain
- **I-87 & 9N:** West Mountain, Hoffman Notch, Saratoga Spa Park, Prospect Mountain, Boreas Ponds, Camp Santanoni, Owl Head Lookout, Poke-O-Moonshine
- **Southern ADK:** Gore, Oak Mountain, McCauley Mountain, Lapland Lake XC, Snowy Mountain, Raymond Brook, Botheration Pond
- **Capital Region & Mohawk:** Maple Ski Ridge, Royal Mountain, Willard Mountain
- **Catskills:** Windham, Hunter, Belleayre, Plattekill, Hunter Fire Tower
- **Berkshires & Taconics:** Jiminy Peak, Bousquet, Berkshire East, Catamount, Butternut, Thunderbolt Trail, Petersburg Pass
- **Southern Vermont:** Mount Snow, Stratton, Bromley, Magic Mountain, Dutch Hill Glades, Hogback / Mt. Olga

All of it lives in `config/locations.json` (coordinates, elevations, skin-track exposure, minimum base per tour). Elevations are approximate; tune them. `near: true` puts a spot under the "Near Schenectady" filter; share that view with `#near` on the end of the link.

## Data

```
config/locations.json     spots, elevations, per-tour minimum base, exposure, where each lift status comes from
config/region.json        timezone and Adirondack rules (treeline ~4,500 ft, exposure from 4,000 ft)
config/manual-status.json hand overrides, e.g. trail closures
src/sources/openmeteo.js  hourly + daily weather at two points per spot, incl. freezing level, wind and modeled snow depth
src/sources/dec.js        NYS DEC backcountry pages: Lake Colden stake, avalanche wording, advisories, trail notices
src/sources/snow.js       NOAA snow grid corrected to nearby observers
src/sources/avalanche.js  DEC avalanche center (avalanche.org)
src/sources/alerts.js     National Weather Service alerts
src/sources/resorts.js    iSkiNY regional snow reports (Adirondacks, Catskills, Hudson Valley)
src/sources/regional.js   Ski Vermont, Jiminy Peak, Berkshire East, Butternut, Bousquet
src/engine.js             the verdict rules, shared with Is Tahoe In
src/build.js              runs everything, writes public/data.json, copies the site
site/                     the page (index.html + app.js)
```

Differences from Tahoe:

- **Avalanche danger, in order.** (1) DEC's avalanche center (DECAF, a 2026-27 pilot, `NYSAC` on avalanche.org) when it has a live rating. (2) DEC's weekly notice: Considerable or higher is a NO in avalanche terrain, and "stay out of the backcountry" is a NO for remote tours. (3) Between those, a red-flag check on the weather: a big storm load, new snow plus wind, or rain and thaw is a NO in avalanche terrain. The red-flag check is this site's own rule of thumb, not a forecast; the thresholds are in `RULES` in the engine.
- **NWS alerts** are matched by zone and time. Blizzard, ice storm, high wind, extreme cold and avalanche warnings are a NO for tours; lesser ones are flags.
- **Snow depth is measured where possible.** NOAA's daily SNODAS grid, scaled to nearby co-op and CoCoRaHS observers, DEC's Lake Colden stake and ADK's trailhead reading (`src/sources/snow.js`). A tour's nearest readings are on its page. If the grid is down, depths fall back to Open-Meteo's model.
- **Ski areas without a base report** pass if 20% or more of their trails are open.
- **Whiteface and Gore** refuse automated requests on their own sites, so they come from iSkiNY.
- **No road checks.**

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
