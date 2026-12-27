import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { compareAccords, createSearch, decode, findSimilar, perfumeIdFromUrl, seasonsLabel, typosToPrefix } from "./extension/similar.js";
import { canonicalNote, noteFamily } from "./scripts/note-families.mjs";

const perfume = (id, name, brand, notes, extra = {}) => ({
  ...decode([id, `${brand}/${name}`, name, brand, 2020, notes, [[0, 100]], 4, 10, 3, 2, 3, [0, 0, 0, 0], []]),
  ...extra,
});
const weights = { noteWeights: [1, 1, 1, 5], noteFamilies: [] };
const names = (matches) => matches.map((match) => match.perfume.name);

test("ranks by notes and folds same-brand editions", () => {
  const target = perfume(1, "Target", "A", [0, 1, 3]);
  const all = [
    target,
    perfume(2, "Common notes", "B", [0, 1]),
    perfume(3, "Clone", "B", [3, 1, 0]),
    perfume(5, "Collector", "A", [0, 1, 3]),
    perfume(6, "Nothing shared", "D", [2], { accords: [[1, 100]] }),
    perfume(7, "Rare note", "D", [3]),
  ];
  const { closest, editions } = findSimilar(all, weights, target);
  assert.deepEqual(names(closest), ["Clone", "Rare note", "Common notes"]);
  assert.deepEqual(names(editions), ["Collector"]);
  assert.deepEqual(closest.map((match) => match.exact), [true, false, false]);
});

test("many votes outrank notes, few votes don't, and rejected perfumes are left out", () => {
  const target = perfume(1, "Target", "A", [0, 1], { reminds: [[2, 60, 10], [3, 1, 0], [4, 10, 90], [6, 5, 5], [99, 5, 0]] });
  const all = [
    target,
    perfume(2, "Smells alike", "B", [2]),
    perfume(3, "One vote", "B", [2]),
    perfume(4, "Voted down", "B", [0, 1]),
    perfume(5, "Same notes, no votes", "B", [0, 1]),
    perfume(6, "Split votes", "B", [2]),
  ];
  const { closest } = findSimilar(all, weights, target);
  assert.deepEqual(names(closest), ["Smells alike", "Same notes, no votes", "Split votes", "One vote"]);
  assert.deepEqual([closest[0].up, closest[0].down], [60, 10]);
});

test("an edition people say smells alike is ranked, not folded", () => {
  const target = perfume(1, "Target", "A", [0], { reminds: [[2, 30, 3]] });
  const all = [target, perfume(2, "Voted edition", "A", [0]), perfume(3, "Unvoted edition", "A", [0]), perfume(4, "Clone", "B", [0])];
  const { closest, editions } = findSimilar(all, weights, target);
  assert.deepEqual([names(closest), names(editions)], [["Voted edition", "Clone"], ["Unvoted edition"]]);
});

test("notes count for more than accords", () => {
  const target = perfume(1, "Target", "A", [0], { accords: [[0, 100]] });
  const all = [target, perfume(2, "Same accords", "B", [1], { accords: [[0, 100]] }), perfume(3, "Same notes", "B", [0], { accords: [[1, 100]] })];
  assert.deepEqual(names(findSimilar(all, weights, target).closest), ["Same notes", "Same accords"]);
});

test("counts votes listed only on the other perfume's page", () => {
  const target = perfume(1, "Target", "A", [0]);
  const all = [target, perfume(2, "Same notes", "B", [0]), perfume(3, "Dupe", "B", [2], { reminds: [[1, 40, 2]] })];
  assert.deepEqual(names(findSimilar(all, weights, target).closest), ["Dupe", "Same notes"]);
});

test("accords separate perfumes with the same notes, by strength", () => {
  const target = perfume(1, "Target", "A", [0], { accords: [[0, 100], [1, 50]] });
  const all = [
    target,
    perfume(2, "Other smell", "B", [0], { accords: [[2, 100]] }),
    perfume(3, "Fainter", "B", [0], { accords: [[0, 50], [1, 50]] }),
    perfume(4, "Same smell", "B", [0], { accords: [[1, 50], [0, 100]] }),
  ];
  const { closest } = findSimilar(all, weights, target);
  assert.deepEqual(names(closest), ["Same smell", "Fainter", "Other smell"]);
  assert.deepEqual(closest.map((match) => Math.round(match.accordMatch * 100)), [100, 67, 0]);
});

test("sorts accords by how close their strengths are", () => {
  const target = { accords: [[0, 100], [1, 60], [2, 20], [3, 40]] };
  const other = { accords: [[4, 100], [0, 50], [1, 29], [2, 41]] };
  assert.deepEqual(compareAccords(target, other), { full: [0], partial: [[1, "fainter"], [2, "stronger"]], missing: [3], extra: [4] });
});

test("several shared notes beat one rare note", () => {
  const target = perfume(1, "Target", "A", [0, 1, 2, 3]);
  const all = [target, perfume(2, "Only the rare one", "B", [3]), perfume(3, "Three shared", "B", [0, 1, 2])];
  assert.deepEqual(names(findSimilar(all, { noteWeights: [3, 3, 3, 6], noteFamilies: [] }, target).closest), ["Three shared", "Only the rare one"]);
});

test("a perfume without notes or accords still lists what people voted for", () => {
  const target = perfume(1, "Bare", "A", [], { accords: [], reminds: [[2, 3, 1]] });
  assert.deepEqual(names(findSimilar([target, perfume(2, "Other", "B", [0]), perfume(3, "No votes", "B", [0])], weights, target).closest), ["Other"]);
});

test("related notes are partial matches, used once, and worth less than full ones", () => {
  const data = { noteWeights: [2, 2, 2, 2], noteFamilies: ["vanilla", "vanilla", "vanilla", null] };
  const target = perfume(1, "Target", "A", [0, 1, 3]);
  const all = [target, perfume(2, "One relative", "B", [2, 3]), perfume(3, "Full", "B", [0, 3]), perfume(4, "Unrelated", "B", [])];
  const { closest, editions } = findSimilar(all, data, target);
  assert.deepEqual(names(closest), ["Full", "One relative", "Unrelated"]);
  assert.deepEqual(closest[1].related, [[0, 2]]);
  assert.deepEqual(closest[1].shared, [3]);
  assert.deepEqual(editions, []);
});

test("groups note names", () => {
  assert.equal(canonicalNote("Agarwood (Oud)"), "Oud");
  assert.equal(canonicalNote("Violet Leaves"), "Violet Leaf");
  for (const [name, family] of [["Tahitian Vanilla", "vanilla"], ["Laotian Oud", "oud"], ["Orange Blossom", "orange blossom"], ["Orange", "orange"],
    ["Rose Geranium", "geranium"], ["Violet Leaf", "violet leaf"], ["Lemon Verbena", null], ["Baie Rose", null],
    ["Champagne Rosé", null], ["Siam Benzoin", "benzoin"], ["Sea Salt", "salt"], ["Star Anise", "anise"]])
    assert.equal(noteFamily(name), family, name);
});

test("search matches as you type, ignores accents and puts exact names first", () => {
  const search = createSearch([
    perfume(1, "Le Male Le Parfum", "JPG", [], { people: 900 }), perfume(2, "Le Mâle", "JPG", [], { people: 100 }), perfume(3, "Female", "X", []), perfume(4, "Her", "Burberry", []),
    perfume(5, "No 5", "Unknown", []), perfume(6, "Chanel No 5 Parfum", "Chanel", [], { people: 900 }),
  ]);
  const ids = (found) => found.map((p) => p.id);
  assert.deepEqual(ids(search("le male")), [2, 1]);
  assert.deepEqual(ids(search("no 5")), [6, 5]);
  assert.deepEqual(ids(search("parfum jp")), [1]);
  assert.deepEqual(ids(search("burb")), [4]);
  assert.deepEqual(ids(search("buberry he")), [4]);
  assert.deepEqual(ids(search("femal")), [3]);
  assert.deepEqual(ids(search("mael")), [1, 2]);
  assert.deepEqual(search(" !"), []);
});

test("counts typos against the start of a word", () => {
  assert.equal(typosToPrefix("savage", "sauvage"), 1);
  assert.equal(typosToPrefix("sauav", "sauvage"), 1);
  assert.equal(typosToPrefix("sauv", "sauvage"), 0);
});

test("reads the id from perfume pages only", () => {
  assert.equal(perfumeIdFromUrl("https://www.fragrantica.com/perfume/Dior/Sauvage-31861.html?x=1#a"), 31861);
  for (const url of [undefined, "https://www.fragrantica.com/search/", "https://www.fragrantica.fr/news/Dior-Sauvage-2295.html", "https://www.fragrantica.evil.com/perfume/A/B-1.html", "https://www.punmiris.com.evil.com/parfem/A/B-1.html", "https://evil.com/https://www.fragrantica.com/perfume/A/B-1.html"])
    assert.equal(perfumeIdFromUrl(url), null);
});

test("reads the id on every regional site", () => {
  for (const site of [
    "fragrantica.de/Parfum", "fragrantica.com/perfume", "fragrantica.es/perfume", "fragrantica.fr/parfum", "fragrantica.it/perfume", "fragrantica.hu/perfumes",
    "fragrantica.nl/parfum", "fragrantica.pl/perfumy", "fragrantica.com.br/perfume", "fragrantica.ro/parfum", "punmiris.com/parfem", "fragrantica.se/perfumes",
    "fragrantica.tr/perfumes", "fragrantica.cz/perfume", "fragrantica.gr/perfume", "fragrantica.mn/perfumes", "fragrantica.ru/perfume", "fragrantica.ua/perfumes",
    "fragrantica.co.il/perfumes", "fragranticarabia.com/perfumes", "fragrantica.jp/perfume", "fragrantica.asia/perfume", "fragrantica.kr/perfumes",
  ])
    assert.equal(perfumeIdFromUrl(`https://www.${site}/Dior/Sauvage-31861.html`), 31861, site);
});

test("names the popular seasons", () => {
  assert.equal(seasonsLabel([0, 0, 0, 0]), null);
  assert.equal(seasonsLabel([9, 8, 8, 10]), "All year");
  assert.equal(seasonsLabel([10, 2, 1, 8]), "Winter, autumn");
});

// Catches the build script and decode() disagreeing about the order of a row.
test("the shipped data reads correctly", () => {
  const data = JSON.parse(gunzipSync(readFileSync(new URL("extension/perfumes.gz", import.meta.url))));
  const sauvage = data.perfumes.map(decode).find(({ id }) => id === 31861);
  assert.deepEqual([sauvage.name, sauvage.brand, sauvage.year, sauvage.slug], ["Sauvage", "Dior", 2015, "Dior/Sauvage"]);
  assert.ok(sauvage.notes.some((note) => data.notes[note].toLowerCase().includes("bergamot")));
  assert.equal(data.accords[sauvage.accords[0][0]], "fresh spicy");
  assert.ok(sauvage.people > 1000 && sauvage.reminds.length > 0 && sauvage.seasons.length === 4);
  for (const score of ["rating", "longevity", "sillage", "value"]) assert.ok(sauvage[score] >= 1 && sauvage[score] <= 5, score);
  assert.equal(data.noteWeights.length, data.notes.length);
  assert.equal(data.noteFamilies.length, data.notes.length);
});
