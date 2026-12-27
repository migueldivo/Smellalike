// Trims data/fragrantica/perfumes.jsonl into extension/perfumes.gz. Run: node scripts/build-data.mjs
import fs from "node:fs";
import zlib from "node:zlib";
import { canonicalNote, noteFamily } from "./note-families.mjs";

const root = new URL("..", import.meta.url);
const source = fs.readFileSync(new URL("data/fragrantica/perfumes.jsonl", root));

const noteIds = new Map();
const noteUses = [];
const accordIds = new Map();
const idFor = (ids, name) => {
  if (!ids.has(name)) ids.set(name, ids.size);
  return ids.get(name);
};
const average = (stat) => (stat.average ? Math.round(stat.average * 100) / 100 : null);

// Row layout must match decode() in extension/similar.js.
function toRow(p) {
  const { top, middle, base } = p.notes.tiered ?? {};
  const listed = [top, middle, base, p.notes.flat].flatMap((notes) => notes ?? []);
  const notes = [...new Set(listed.map((note) => idFor(noteIds, canonicalNote(note.name))))];
  for (const id of notes) noteUses[id] = (noteUses[id] ?? 0) + 1;
  const { winter = 0, spring = 0, summer = 0, autumn = 0 } = p.seasons;
  return [
    p.id, p.slug, p.name, p.brand, p.year, notes,
    p.accords.map((accord) => [idFor(accordIds, accord.name), accord.strength]),
    average(p.rating), p.people ?? 0, average(p.longevity), average(p.sillage), average(p.price_value),
    [winter, spring, summer, autumn],
    (p.similar.reminds_me_of ?? []).map((r) => [r.id, r.up_votes, r.down_votes]),
  ];
}

const perfumes = [];
let total = 0;
let captured = 0;
// Split on \n bytes: the file is too big for one string, and readline also splits on U+2028 inside descriptions.
for (let start = 0; start < source.length; ) {
  const newline = source.indexOf(10, start);
  const end = newline === -1 ? source.length : newline;
  if (end > start) {
    const p = JSON.parse(source.toString("utf8", start, end));
    total++;
    captured = Math.max(captured, p.meta.scraped_at ?? 0);
    const row = toRow(p);
    const [, , , , , notes, accords] = row;
    if (notes.length || accords.length || row.at(-1).length) perfumes.push(row);
  }
  start = end + 1;
}

const data = {
  captured: new Date(captured * 1000).toISOString().slice(0, 10),
  notes: [...noteIds.keys()],
  // Rare notes say more about a match than common ones like bergamot.
  noteWeights: noteUses.map((uses) => Number(Math.log(perfumes.length / uses).toFixed(3))),
  noteFamilies: [...noteIds.keys()].map(noteFamily),
  accords: [...accordIds.keys()],
  perfumes,
};
const packed = zlib.gzipSync(JSON.stringify(data), { level: 9 });
fs.writeFileSync(new URL("extension/perfumes.gz", root), packed);
console.log(`Kept ${perfumes.length} of ${total} perfumes, ${(packed.length / 1e6).toFixed(1)} MB, captured ${data.captured}`);
