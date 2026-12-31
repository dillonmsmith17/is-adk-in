import { mkdir, writeFile, readFile, cp } from "node:fs/promises"; import { gunzipSync } from "node:zlib"; import { execSync } from "node:child_process";
import * as S from "../src/sources/snow.js"; await mkdir("snap",{recursive:true});
for(let i=0;i<2;i++){const t=Date.now();const o=execSync("node src/build.js",{encoding:"utf8"});for(const l of o.split("\n"))console.log("OUT "+l);console.log("OUT ms",Date.now()-t)}
const c=JSON.parse(await readFile(".cache/snow.json","utf8")); console.log("OUT cache KB",Math.round(JSON.stringify(c).length/1024),Object.keys(c.grids),c.hpic);
const un=s=>{const b=gunzipSync(Buffer.from(s,"base64"));return new Int16Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))};const G=Object.fromEntries(Object.entries(c.grids).map(([d,s])=>[d,un(s)]));
const last={};for(const o of c.obs)if(!last[o.id]||o.date>last[o.id].date)last[o.id]=o;
await writeFile("snap/observers.json",JSON.stringify(Object.values(last).map(o=>({...o,grid:G[o.date]?S.depthAt(G[o.date],o.lat,o.lon):null})).filter(o=>o.grid!=null).map(o=>({id:o.id,lat:o.lat,lon:o.lon,date:o.date,depth:o.depth,grid:Math.round(o.grid*10)/10}))));
await writeFile("snap/decaf.json",await(await fetch("https://api.avalanche.org/v2/public/product?type=forecast&center_id=NYSAC&zone_id=3017")).text());
await cp("public/data.json","snap/data.json");
