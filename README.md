# Is ADK In?

Is it worth skiing in the Adirondacks today? A yes or no for the tours, ski areas and Nordic trails from Lake Placid to the Catskills, with the reasons.

**Live: https://dillonmsmith17.github.io/is-adk-in/** · Sister site: [Is Tahoe In?](https://dillonmsmith17.github.io/is-tahoe-in/)

## Spots

- **Lake Placid & the Loj:** Whiteface, Mt. Pisgah, Marcy Dam, Mt. Marcy Ski Trail, Wright Peak Ski Trail, Avalanche Pass, Whiteface Toll Road
- **Keene Valley & Dix:** Gothics, Bennies Brook Slide, Dix Slides
- **Northern ADK:** Titus Mountain
- **I-87 & 9N:** West Mountain, Prospect Mountain, Owl Head Lookout, Poke-O-Moonshine
- **Southern ADK:** Gore, Oak Mountain, McCauley Mountain, Snowy Mountain, Raymond Brook
- **Capital Region & Mohawk:** Maple Ski Ridge, Royal Mountain, Willard Mountain
- **Catskills:** Windham, Hunter, Belleayre, Plattekill, Hunter Fire Tower
- **Berkshires & Taconics:** Jiminy Peak, Bousquet, Berkshire East, Catamount, Butternut, Thunderbolt Trail, Petersburg Pass
- **Southern Vermont:** Mount Snow, Stratton, Bromley, Magic Mountain, Dutch Hill Glades, Hogback / Mt. Olga
- **Nordic:** Mt. Van Ho XC, Jackrabbit Trail, Dewey Mountain XC, Paul Smith's VIC, Hoffman Notch, Saratoga Spa Park, Boreas Ponds, Camp Santanoni, Lapland Lake XC, Botheration Pond, Garnet Hill XC, Notchview XC

Everything about a spot is in `config/locations.json`. Elevations and coordinates are approximate.

## How it fits together

```
sources  ->  engine  ->  report  ->  pages
src/sources/  src/engine.js  src/report.js  src/pages.js + site/render.js
```

- **Sources** each fetch and parse one thing. Any of them can fail: the build carries on, says so on the site, and falls back to the last good reading where that's safe.
- **The engine** is a pure function: one spot's data in, a verdict for today and the next two days out, with every check it ran.
- **Pages** are pre-rendered at build time by the same `render.js` the browser uses, so they work without JavaScript, share well and stay in step. The browser then refreshes the data, rolls the day over at midnight and runs the filters. A service worker keeps the last copy for the trailhead.

| | |
|---|---|
| Weather | Open-Meteo, hourly at two elevations per spot |
| Snow depth | NOAA SNODAS grid, corrected to nearby co-op and CoCoRaHS observers, DEC's Lake Colden stake and ADK's trailhead reading |
| Avalanche | DEC's avalanche center (avalanche.org, `NYSAC`), then DEC's weekly notice, then a weather red-flag check |
| Lifts | iSkiNY, Ski Vermont, Jiminy Peak, Berkshire East, Butternut, Bousquet |
| Alerts | National Weather Service, by zone |

Rules worth knowing:

- Lift boards read "closed" all night. Off-hours the site uses the last daytime reading and marks it unconfirmed.
- If something that matters can't be read, the answer is never YES.
- At Considerable, a tour can be a YES with the advice to keep it low-angle or do a snow test. High and Extreme are a NO.

## One codebase, two sites

Both sites share everything except `config/`, `site/theme.css`, `site/assets/` and this file. Edit shared code in either checkout, then:

```
npm run sync -- ../is-tahoe-in
```

That copies it across and stamps `core.lock` in both. Tests fail if shared code changes without a sync.

## Run it

Node 20+, no dependencies.

```
npm test          # engine, every parser against real saved pages, and the pages themselves
npm run demo      # build public/ from sample weather, offline
npm run build     # real build
npm run serve     # preview public/
```

GitHub Actions builds and deploys on every push and on a schedule. GitHub runs schedules late when it's busy, so updates can be hours apart. The page always shows its age.
