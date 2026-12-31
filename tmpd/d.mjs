import { writeFile, mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
await mkdir("snap",{recursive:true});
const UA={ "user-agent":"IsADKIn/0.1 (+https://github.com/dillonmsmith17/is-adk-in; ski conditions aggregator)" };
const id=(x,y)=>`https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer/identify?geometry=${x},${y}&geometryType=esriGeometryPoint&sr=4326&layers=all:3,7&tolerance=1&mapExtent=-75,42,-73,45&imageDisplay=400,400,96&returnGeometry=false&f=json`;
const P={
 "nysac-map":"https://api.avalanche.org/v2/public/products/map-layer/NYSAC",
 "nysac-forecast":"https://api.avalanche.org/v2/public/product?type=forecast&center_id=NYSAC&zone_id=3017",
 "nysac-products":"https://api.avalanche.org/v2/public/products?avalanche_center_id=NYSAC&date_start=2026-12-01&date_end=2027-01-01",
 "nysac-warning":"https://api.avalanche.org/v2/public/product?type=warning&center_id=NYSAC&zone_id=3017",
 "nysac-center":"https://api.avalanche.org/v2/public/avalanche-center/NYSAC",
 "nohrsc-santanoni":id(-74.13,44.0),
 "nohrsc-colden":id(-73.985,44.122),
 "snodas-dir":"https://noaadata.apps.nsidc.org/NOAA/G02158/masked/2026/12_Dec/",
 "iem-coop":"https://mesonet.agron.iastate.edu/api/1/daily.geojson?date=2026-12-31&network=NY_COOP",
 "iem-coco":"https://mesonet.agron.iastate.edu/api/1/daily.geojson?date=2026-12-31&network=NYCOCORAHS",
 "iem-coco2":"https://mesonet.agron.iastate.edu/api/1/daily.geojson?date=2026-12-31&network=NY_COCORAHS",
 "iem-coco3":"https://mesonet.agron.iastate.edu/api/1/daily.geojson?date=2026-12-30&network=NY_COCORAHS",
 "iem-robots":"https://mesonet.agron.iastate.edu/robots.txt",
 "nws-alerts":"https://api.weather.gov/alerts/active?area=NY,VT,MA",
 "nohrsc-near":"https://www.nohrsc.noaa.gov/nearest/index.html?city=Newcomb%2CNY&county=&l=5&u=e&y=2026&m=12&d=31",
};
for(const [k,u] of Object.entries(P)){try{const r=await fetch(u,{headers:UA,signal:AbortSignal.timeout(40000)});const t=await r.text();await writeFile(`snap/${k}.txt`,t);console.log("GOT",k,r.status,t.length)}catch(e){console.log("FAIL",k,e.message,e.cause?.code)}}
for(const d of ["20261231","20261230"]){try{const t0=Date.now(),r=await fetch(`https://noaadata.apps.nsidc.org/NOAA/G02158/masked/2026/12_Dec/SNODAS_${d}.tar`,{headers:UA,signal:AbortSignal.timeout(120000)});const b=Buffer.from(await r.arrayBuffer());console.log("SNODAS",d,r.status,b.length,Date.now()-t0,"ms");if(r.ok){let o=0;while(o<b.length-512){const n=b.toString("latin1",o,o+100).replace(/\0.*/,"");if(!n)break;const s=parseInt(b.toString("latin1",o+124,o+136),8);console.log("  ",n,s);if(/1036.*\.txt/.test(n)){const z=await import("node:zlib");const raw=b.subarray(o+512,o+512+s);await writeFile("snap/snodas-hdr.txt",/gz$/.test(n)?z.gunzipSync(raw):raw)}o+=512+Math.ceil(s/512)*512}break}}catch(e){console.log("FAIL snodas",e.message,e.cause?.code)}}
