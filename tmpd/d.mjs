import { writeFile, mkdir, readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
await mkdir("snap",{recursive:true});
const UA={ "user-agent":"IsADKIn/0.1 (+https://github.com/dillonmsmith17/is-adk-in; ski conditions aggregator)" };
async function grid(d){const [y,m]=[d.slice(0,4),d.slice(4,6)],mon=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m-1];
 const r=await fetch(`https://noaadata.apps.nsidc.org/NOAA/G02158/masked/${y}/${m}_${mon}/SNODAS_${d}.tar`,{headers:UA});if(!r.ok)throw new Error("HTTP "+r.status);const b=Buffer.from(await r.arrayBuffer());let o=0;while(o<b.length-512){const n=b.toString("latin1",o,o+100).replace(/\0.*/,"");if(!n)break;const s=parseInt(b.toString("latin1",o+124,o+136),8);if(/11036tS.*\.dat\.gz$/.test(n))return gunzipSync(b.subarray(o+512,o+512+s));o+=512+Math.ceil(s/512)*512}}
const at=(g,lat,lon)=>{const c=Math.round((lon+124.729166666662)*120),r=Math.round((52.8708333333312-lat)*120);const v=g.readInt16BE((r*6935+c)*2);return v===-9999?null:v/25.4};
const G={};for(const d of ["20261227","20261229","20261230","20261231"])try{G[d]=await grid(d);console.log("OUT grid",d,G[d]?.length)}catch(e){console.log("FAIL",d,e.message)}
const st=[];for(const net of ["NY_COOP","NY_COCORAHS","VT_COOP","VT_COCORAHS","MA_COOP","MA_COCORAHS"])for(const d of ["2026-12-29","2026-12-30","2026-12-31"])try{const j=await(await fetch(`https://mesonet.agron.iastate.edu/api/1/daily.geojson?date=${d}&network=${net}`,{headers:UA})).json();for(const f of j.features){const p=f.properties,[lon,lat]=f.geometry.coordinates;if(p.snowd!=null&&lat>42&&lat<44.8&&lon>-75.2&&lon<-72.5)st.push({d,id:p.id,name:p.name,lat,lon,snowd:p.snowd,snow:p.snow,g:G[d.replace(/-/g,"")]?at(G[d.replace(/-/g,"")],lat,lon):null})}}catch(e){console.log("FAIL",net,d,e.message)}
await writeFile("snap/st.json",JSON.stringify(st));
const {locations}=JSON.parse(await readFile("config/locations.json","utf8"));
await writeFile("snap/loc.json",JSON.stringify(locations.map(l=>{const n=[];for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)n.push(at(G["20261231"],l.lat+a/120,l.lon+b/120));return {id:l.id,v:Object.fromEntries(Object.keys(G).map(d=>[d,at(G[d],l.lat,l.lon)])),min:Math.min(...n),max:Math.max(...n)}})));
