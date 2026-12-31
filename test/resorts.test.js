// iSkiNY parser, checked against a real snapshot of the Adirondack snow report taken 2026-12-31.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseIskiny, cardToStatus } from "../src/sources/resorts.js";

const html = gunzipSync(readFileSync(new URL("./fixtures/iskiny.html.gz", import.meta.url))).toString("utf8");
const cards = parseIskiny(html);
const { locations } = JSON.parse(readFileSync(new URL("./regions/is-adk-in/locations.json", import.meta.url)));
const resorts = locations.filter(l => l.operator === "iskiny");
const page = f => parseIskiny(gunzipSync(readFileSync(new URL(`./fixtures/${f}.html.gz`, import.meta.url))).toString("utf8"));
const byPage = { undefined: cards, "catskills-region": page("iskiny-catskills"), "hudson-valley-region": page("iskiny-hudson") };

test("every configured resort has a card on the page", () => {
  for (const l of resorts) assert.ok(byPage[l.iskinyPage][l.iskiny], `${l.name} (${l.iskiny}) missing`);
});

test("open resorts: lifts, trails and the top of the reported base range", () => {
  const w = cardToStatus(cards["whiteface-mt"], resorts.find(l => l.id === "whiteface"));
  assert.equal(w.liftsOpen, 6); assert.equal(w.trailsOpen, 48); assert.equal(w.reportedBase, 46);
  assert.equal(w.terrainPct, Math.round(100 * 48 / 87)); assert.equal(w.notOpenYet, false);
  const g = cardToStatus(cards["gore-mt"], resorts.find(l => l.id === "gore"));
  assert.equal(g.liftsOpen, 8); assert.equal(g.reportedBase, 15);
});

test("'Plan to open' resorts read as not open, with the plan as the note", () => {
  const w = cardToStatus(cards["west-mountain"], resorts.find(l => l.id === "west"));
  assert.equal(w.liftsOpen, 0); assert.equal(w.notOpenYet, true); assert.match(w.note, /January 3rd/);
});

test("machine-groomed-only surface reports mark groomers only", () => {
  assert.equal(cardToStatus(cards["titus-mt"]).groomersOnly, true);
  assert.equal(cardToStatus(cards["whiteface-mt"]).groomersOnly, null);
});

test("a page with no cards throws instead of reporting everything closed", () => {
  assert.throws(() => parseIskiny("<html></html>"), /no resort cards/);
  assert.throws(() => cardToStatus(undefined, { iskiny: "nope" }), /not on the iSkiNY page/);
});
