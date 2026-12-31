import { mkdir, writeFile, readFile } from "node:fs/promises"; await mkdir("snap",{recursive:true});
const UA={"user-agent":"IsTahoeIn/1.0 (+https://github.com/dillonmsmith17/is-tahoe-in; ski conditions aggregator)"};
const N=JSON.parse(await readFile("tmpd/ns.json")),K=Object.keys(N);
const e=await (await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${K.map(k=>N[k][0])}&longitude=${K.map(k=>N[k][1])}`,{headers:UA})).json();
const out={};for(const [i,k] of K.entries()){let p;for(let t=0;t<3&&!p?.properties;t++)p=await (await fetch(`https://api.weather.gov/points/${N[k][0]},${N[k][1]}`,{headers:UA})).json().catch(()=>null);
out[k]={ft:Math.round(e.elevation[i]*3.28084),z:[p?.properties?.forecastZone,p?.properties?.county].map(x=>x?.split("/").pop())};console.log("OUT",k,JSON.stringify(out[k]))}
await writeFile("snap/ns.json",JSON.stringify(out));
