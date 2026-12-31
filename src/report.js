// The written call for each spot: two or three plain sentences, built from the same numbers as the verdict.
const n = x => Math.round(x);
const snowLead = d => d.overnight >= 3 && d.s72 >= d.overnight + 4 ? `${n(d.overnight)}″ overnight, ${n(d.s72)}″ in three days`
  : d.overnight >= 3 ? `${n(d.overnight)}″ overnight` : d.s72 >= 4 ? `${n(d.s72)}″ in the last three days` : d.s72 >= 1 ? `Only ${n(d.s72)}″ new in three days` : "Nothing new in three days";
const SURFACE = {
  "Powder": "It has stayed cold, so it should still be soft.",
  "Settled powder": "It has settled, but it has stayed cold.",
  "Packed powder": "Expect packed powder, with the soft stuff along the edges.",
  "Packed groomers": "Stick to the groomers. That's where the cover is.",
  "Dust on crust": "That's sitting on a firm crust, so you'll feel the bottom.",
  "Corn cycle": "Hard freeze, warm afternoon. Time it for when the top inch softens."
};
const list = a => a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0] || "";
export function report(loc, d) {
  const L = d.lifts || {}, w = d.wind, out = [];
  const base = d.depth >= 12 ? ` on a ${n(d.depth)}″ base` : "";
  const surf = d.surface === "Wind-affected" ? (w.loaded.length ? `Wind has moved a lot of it. Look for soft snow on ${list(w.loaded)} aspects and in the trees.` : "Wind has moved a lot of it. Look in the trees.") : SURFACE[d.surface] || "";
  if (d.yes) {
    out.push(`${snowLead(d)}${base}.`, surf);
    if (loc.kind === "resort" && !loc.nordic && L.liftsTotal && L.liftsOpen != null) out.push(`${L.liftsOpen} of ${L.liftsTotal} lifts${L.terrainPct != null ? ` and ${L.terrainPct}% of the terrain` : ""}${L.unconfirmed ? (L.unconfirmed === "scheduled" ? " are scheduled" : `, as of ${L.unconfirmed}`) : " open"}.`);
    if (loc.kind === "resort" && loc.nordic) out.push(L.manualOpen ? (L.trailsOpen ? `${L.trailsOpen}${L.trailsTotal ? ` of ${L.trailsTotal}` : ""} trails ${L.assume ? "were open before it closed" : "open"}.` : "") : "The site can't see their grooming report, so check it first.");
    if (w.top.gust >= 35 && !loc.nordic) out.push(`Gusts to ${w.top.gust} mph up top.`);
    return out.filter(Boolean).join(" ");
  }
  const good = d.s72 >= 6 && d.depth >= 14 && !["Rain crust", "Rain-soaked", "Wet / mank", "Thin coverage"].includes(d.surface);
  if (good) out.push(`The snow isn't the problem: ${snowLead(d).toLowerCase()}${base}.`);
  const why = d.why, lvl = (why.match(/^(\w+) avy danger/) || [])[1];
  if (/red flag/i.test(why)) out.push(`${good ? "It's what that snow is sitting on. " : ""}${d.trace.find(t => /^Avalanche red flag/.test(t.t))?.t.replace(/^Avalanche red flag: /, "") || "The weather"} is an avalanche red flag.`);
  else if (/avy danger|avalanche/i.test(why)) out.push(`${good ? "Avalanches are. " : ""}${lvl ? `The danger is ${lvl}${{ atl: " above treeline", ntl: " near treeline", btl: " below treeline" }[d.band]}.` : "An avalanche warning is in effect."}`);
  else if (/Warning$/.test(why)) out.push(`${/^[AEIOU]/.test(why) ? "An" : "A"} ${why} is in effect.`);
  else if (/stay out/i.test(why)) out.push("DEC is asking people to stay out of the backcountry until trailheads and roads are cleared.");
  else if (/closed$/i.test(why)) out.push(`${why === "Trail closed" ? "The trail is closed." : `${why.replace(/ closed$/, "")} is closed on the way in.`}`);
  else if (why === "Lifts on hold") out.push("Lifts are on hold and none are turning.");
  else if (why === "Lifts not spinning" || why === "Not open") out.push(L.note && /open/i.test(L.note) && L.note.length < 110 ? `It isn't open. The hill says: “${L.note.replace(/[.!]*$/, "")}.”` : "It isn't running today.");
  else if (why === "Too early to call") out.push("The lift board hasn't come up yet this morning.");
  else if (/^Lift status/.test(why)) out.push("The lift report didn't load, so there's no honest way to call it a YES.");
  else if (why === "Barely open") out.push(`Only ${L.liftsOpen ?? 0} lift${L.liftsOpen === 1 ? "" : "s"}${L.terrainPct != null ? ` and ${L.terrainPct}% of the terrain` : ""} open.`);
  else if (/^Base/.test(why)) out.push(`There's about ${n(d.depth)}″ on the ground, which isn't enough here.`);
  else if (/wind|blowing/i.test(why)) out.push(`Gusts to ${w.top.gust} mph up top.`);
  else out.push(d.surfWhy);
  if (!good || /^Base|coverage/i.test(why)) out.push(d.fc5 >= 4 ? `About ${n(d.fc5)}″ is in the five-day forecast.` : d.fc5 >= 1 ? "Not much in the forecast." : "Nothing in the forecast.");
  return out.filter(Boolean).join(" ");
}
