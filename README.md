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
src/sources/resorts.js    iSkiNY regional snow reports (Adirondacks, Catskills, Hudson Valley)
src/sources/regional.js   Ski Vermont, Jiminy Peak, Berkshire East, Butternut, Bousquet
src/engine.js             the verdict rules, shared with Is Tahoe In
src/build.js              runs everything, writes public/data.json, copies the site
site/                     the page (index.html + app.js)
```

Differences from Tahoe:

- **DEC instead of an avalanche center.** DEC posts about weekly. When it words the danger as Considerable or higher, tours in avalanche terrain are a NO. A "stay out of the backcountry" notice is a NO for High Peaks and other remote tours, and a flag on easy-access trails. If the page can't be read, or is over 9 days old, avalanche-terrain tours can't be a YES. A storm between updates won't be in DEC's wording yet, so make your own call.
- **Snow depth.** High Peaks tours start from DEC's Lake Colden stake (~2,750 ft), carried forward by modeled snow and melt. Everything else uses Open-Meteo's modeled depth, or the ski area's own base when it's higher.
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
