import { writeFile, mkdir, readFile } from "node:fs/promises";
await mkdir("snap",{recursive:true});
const UA={ "user-agent":"IsADKIn/0.1 (+https://github.com/dillonmsmith17/is-adk-in; ski conditions aggregator)" };
for(const [k,u] of Object.entries({"adk-robots":"https://adk.org/robots.txt","adk-report":"https://adk.org/explore/high-peaks-conditions-report/"}))try{const r=await fetch(u,{headers:UA});const t=await r.text();await writeFile(`snap/${k}.txt`,t);console.log("GOT",k,r.status,t.length)}catch(e){console.log("FAIL",k,e.message)}
for(const c of ["NYSAC"]){try{const r=await fetch("https://api.avalanche.org/obs/v1/public/graphql",{method:"POST",headers:{...UA,"content-type":"application/json"},body:JSON.stringify({query:`query { getObservationList(centerId: "${c}", startDate: "2026-12-01", endDate: "2026-12-31") { id startDate locationName locationPoint { lat lng } instability { avalanchesObserved } avalanches { trigger dSize } } }`})});const t=await r.text();await writeFile("snap/obs.txt",t);console.log("GOT obs",r.status,t.length)}catch(e){console.log("FAIL obs",e.message)}}
const {locations}=JSON.parse(await readFile("config/locations.json","utf8"));const z={};
for(const l of locations){try{const r=await fetch(`https://api.weather.gov/points/${l.lat},${l.lon}`,{headers:UA});const p=(await r.json()).properties;z[l.id]=[p.forecastZone,p.county].map(x=>x?.split("/").pop());}catch(e){console.log("FAIL",l.id,e.message)}}
await writeFile("snap/zones.json",JSON.stringify(z));console.log("OUT zones",Object.keys(z).length);
const a=await(await fetch("https://api.weather.gov/alerts/active?area=NY,VT,MA",{headers:UA})).text();await writeFile("snap/alerts.json",a);
