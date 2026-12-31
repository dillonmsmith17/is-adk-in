import { mkdir, writeFile } from "node:fs/promises"; await mkdir("snap",{recursive:true});
const UA={"user-agent":"IsTahoeIn/1.0 (+https://github.com/dillonmsmith17/is-tahoe-in; ski conditions aggregator)","content-type":"application/x-www-form-urlencoded"};
const Q={tahoe:["38.55,-120.55,39.5,-119.7","^(motorway|trunk|primary|secondary)$"],adk:["41.95,-75.15,44.95,-72.6","^(motorway|trunk|primary|secondary)$"]};
for(const [k,[b,h]] of Object.entries(Q)){const q=`[out:json][timeout:150];way["highway"~"${h}"]["ref"](${b});out tags geom qt;`;
for(const u of ["https://overpass-api.de/api/interpreter","https://overpass.kumi.systems/api/interpreter"])try{const r=await fetch(u,{method:"POST",headers:UA,body:"data="+encodeURIComponent(q),signal:AbortSignal.timeout(170000)});const t=await r.text();console.log("OUT",k,r.status,t.length);if(!r.ok)continue;
const E=JSON.parse(t).elements.map(e=>[e.tags.ref,e.tags.highway,e.geometry.map(p=>[+p.lon.toFixed(4),+p.lat.toFixed(4)])]);await writeFile(`snap/roads-${k}.json`,JSON.stringify(E));break}catch(e){console.log("OUT fail",k,e.message)}}
