// Shows how often dupes named in Fragrantica's review summaries, like "Accurate dupe for YSL Mon Paris", rank near the top.
// Run it after changing the ranking or the data: node scripts/check-ranking.mjs
import fs from "node:fs";
import readline from "node:readline";
import zlib from "node:zlib";
import { decode, findSimilar } from "../extension/similar.js";

const root = new URL("..", import.meta.url);
const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL("extension/perfumes.gz", root))));
const perfumes = data.perfumes.map(decode);
const byId = new Map(perfumes.map((perfume) => [perfume.id, perfume]));
const normalize = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Short names and everyday words match too much text that isn't about a perfume.
const TOO_COMMON = new Set(["original", "standard", "sweet", "classic", "fresh", "summer", "vanilla"]);
const byName = new Map();
const addName = (name, perfume) => {
  if (!(byName.get(name)?.people >= perfume.people)) byName.set(name, perfume);
};
for (const perfume of perfumes) {
  const name = normalize(perfume.name);
  if (TOO_COMMON.has(name)) continue;
  const brand = normalize(perfume.brand);
  addName(`${brand} ${name}`, perfume);
  addName(`${name} by ${brand}`, perfume);
  if (name.length >= 5 && perfume.people >= 300) addName(name, perfume);
}

const SAYS_DUPE = /\b(?:dupe|clone|identical|replica|indistinguishable|smells (?:just|exactly) like)\b(.+)$/i;
const SAYS_DIFFERENT = /lighter|softer|unique|different|darker|refined|smoother/i;
// The longest perfume name anywhere in the text.
function findNamed(text) {
  const words = normalize(text).split(" ");
  for (let size = words.length; size > 0; size--)
    for (let start = 0; start + size <= words.length; start++) {
      const perfume = byName.get(words.slice(start, start + size).join(" "));
      if (perfume) return perfume;
    }
}

const pairs = [];
for await (const line of readline.createInterface({ input: fs.createReadStream(new URL("data/fragrantica/perfumes.jsonl", root)) })) {
  if (!SAYS_DUPE.test(line)) continue;
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    continue; // readline also splits on U+2028 inside descriptions. Losing those few records doesn't matter here.
  }
  const dupe = byId.get(record.id);
  if (!dupe) continue;
  for (const { text, up_votes, down_votes } of record.ai_summary?.pros ?? []) {
    const named = SAYS_DUPE.exec(text)?.[1];
    if (!named || up_votes <= down_votes || SAYS_DIFFERENT.test(text)) continue;
    const original = findNamed(named);
    if (original && normalize(original.name) !== normalize(dupe.name)) pairs.push([original, dupe]);
  }
}

const results = new Map();
const positions = pairs.map(([original, dupe]) => {
  if (!results.has(original)) results.set(original, findSimilar(perfumes, data, original).closest);
  return results.get(original).findIndex((match) => match.perfume === dupe) + 1 || Infinity;
});
console.log(`${pairs.length} dupes named in reviews`);
for (const top of [1, 5, 10])
  console.log(`In the top ${top}: ${Math.round((100 * positions.filter((position) => position <= top).length) / pairs.length)}%`);
