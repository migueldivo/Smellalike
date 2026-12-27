export function decode([id, slug, name, brand, year, notes, accords, rating, people, longevity, sillage, value, seasons, reminds]) {
  return { id, slug, name, brand, year, notes, accords, rating, people, longevity, sillage, value, seasons, reminds };
}

// Fragrantica's regional sites use the same ids. The Arabic and Serbian ones have their own names.
const PERFUME_PAGE =
  /^https:\/\/www\.(?:fragrantica\.(?:com|com\.br|co\.il|asia|[a-z]{2})|fragranticarabia\.com|punmiris\.com)\/(?:perfumes?|perfumy|parfum|parfem)\/[^/?#]+\/[^/?#]+-(\d+)\.html/i;

export function perfumeIdFromUrl(url) {
  const match = PERFUME_PAGE.exec(url ?? "");
  return match && Number(match[1]);
}

const normalize = (text) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Fewest typos that turn `typed` into the start of `word`, or Infinity past `most`. A swapped pair of letters counts as one.
export function typosToPrefix(typed, word, most = Infinity) {
  let beforePrevious;
  let previous = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= word.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (typed[i - 1] === word[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1])
        row[j] = Math.min(row[j], beforePrevious[j - 2] + 1);
      best = Math.min(best, row[j]);
    }
    if (best > most) return Infinity;
    beforePrevious = previous;
    previous = row;
  }
  return Math.min(...previous);
}

// Below this, an exact name isn't put first. Otherwise a dozen unknown perfumes called "No 5" come before Chanel's.
const KNOWN_VOTERS = 100;
const typosAllowed = (word) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

// Returns a search function that lists the closest names first: exact, then starting with what was typed, then typos.
export function createSearch(perfumes, limit = 20) {
  const entries = perfumes.map((perfume) => {
    const name = normalize(perfume.name);
    const text = ` ${name} ${normalize(perfume.brand)}`;
    return { perfume, name, text, words: text.trim().split(" ") };
  });
  let vocabulary;
  const nearWords = new Map();
  // Remembered per word, because earlier words are looked up again on every keystroke.
  const findNear = (typed) => {
    if (nearWords.has(typed)) return nearWords.get(typed);
    vocabulary ??= [...new Set(entries.flatMap((entry) => entry.words))];
    const most = typosAllowed(typed);
    const near = new Map();
    for (const word of vocabulary) {
      // Letters past this point can't lower the count.
      const typos = word.startsWith(typed) ? 0 : typosToPrefix(typed, word.slice(0, typed.length + most), most);
      if (typos <= most) near.set(word, typos);
    }
    nearWords.set(typed, near);
    return near;
  };
  const top = (found, compare) =>
    found.sort((a, b) => compare(a, b) || b.perfume.people - a.perfume.people).slice(0, limit).map((entry) => entry.perfume);

  return (query) => {
    const wanted = normalize(query);
    if (!wanted) return [];
    const words = wanted.split(" ");
    const isMatch = (entry) => words.every((word) => entry.text.includes(` ${word}`));
    const isExact = (entry) => entry.name === wanted && entry.perfume.people >= KNOWN_VOTERS;
    const matches = top(entries.filter(isMatch), (a, b) => isExact(b) - isExact(a));
    if (matches.length >= 5 || words.every((word) => !typosAllowed(word))) return matches;

    const typos = words.map(findNear);
    const close = [];
    for (const entry of entries) {
      let total = 0;
      for (const near of typos) {
        let fewest = Infinity;
        for (const word of entry.words) fewest = Math.min(fewest, near.get(word) ?? Infinity);
        total += fewest;
        if (total === Infinity) break;
      }
      if (total > 0 && total < Infinity) close.push({ ...entry, total });
    }
    return [...matches, ...top(close, (a, b) => a.total - b.total)].slice(0, limit);
  };
}

// Both set by testing against dupes that Fragrantica's review summaries name. To test again, run scripts/check-ranking.mjs.
// Notes and accords count as this many votes, so real votes take over as they come in.
const PAPER_VOTES = 20;
// What a perfect notes and accords match is worth while nobody has voted on the smell.
const UNPROVEN = 0.5;
const NO_VOTES = [0, 0, 0];

// Pairs leftover notes from the same family, like Tahitian Vanilla and Vanilla. Each note is used once.
function pairRelated(targetNotes, notes, noteFamilies) {
  const pairs = [];
  const unused = [...notes];
  for (const wanted of targetNotes) {
    const family = noteFamilies[wanted];
    const at = family ? unused.findIndex((note) => noteFamilies[note] === family) : -1;
    if (at !== -1) pairs.push([wanted, unused.splice(at, 1)[0]]);
  }
  return pairs;
}

// Best match first. Notes count for 60% and accords for 40%, then votes on whether the two smell alike move the score up or down.
export function findSimilar(perfumes, { noteWeights, noteFamilies }, target) {
  const targetNotes = new Set(target.notes);
  const targetFamilies = new Set(target.notes.map((note) => noteFamilies[note]).filter(Boolean));
  const targetAccords = new Map(target.accords);
  const targetWeight = target.notes.reduce((sum, note) => sum + noteWeights[note], 0);
  const targetAccordTotal = target.accords.reduce((sum, [, strength]) => sum + strength, 0);
  const targetVotes = new Map(target.reminds.map((vote) => [vote[0], vote]));
  const findRelated = (perfume) =>
    pairRelated(
      target.notes.filter((note) => !perfume.notes.includes(note)),
      perfume.notes.filter((note) => !targetNotes.has(note)),
      noteFamilies,
    );

  const closest = [];
  const editions = [];
  // Plain loops, because this runs for every perfume. Lists of matching notes are only built for the ones returned.
  for (const perfume of perfumes) {
    if (perfume.id === target.id) continue;
    let noteTotal = targetWeight;
    let sharedWeight = 0;
    let sharedCount = 0;
    let hasFamily = false;
    for (const note of perfume.notes) {
      noteTotal += noteWeights[note];
      if (targetNotes.has(note)) {
        sharedWeight += noteWeights[note];
        sharedCount++;
      } else if (targetFamilies.has(noteFamilies[note])) hasFamily = true;
    }
    // A partial match counts for half of the more common note.
    if (hasFamily) for (const [a, b] of findRelated(perfume)) sharedWeight += Math.min(noteWeights[a], noteWeights[b]) / 2;
    // Shared notes out of all notes in either perfume, so one rare note in common can't outrank several.
    const noteMatch = sharedWeight / (noteTotal - sharedWeight) || 0;

    // The same for accords, by strength: strongly citrus and faintly citrus only partly match.
    let accordTotal = targetAccordTotal;
    let accordOverlap = 0;
    for (const [id, strength] of perfume.accords) {
      accordTotal += strength;
      accordOverlap += Math.min(strength, targetAccords.get(id) ?? 0);
    }
    const accordMatch = accordOverlap / (accordTotal - accordOverlap) || 0;

    // Fragrantica lists 20 lookalikes per perfume at most, so a popular perfume's dupes may only be listed on their own pages.
    const [, up, down] = targetVotes.get(perfume.id) ?? perfume.reminds.find((vote) => vote[0] === target.id) ?? NO_VOTES;
    const onPaper = 0.6 * noteMatch + 0.4 * accordMatch;
    const score = (up + PAPER_VOTES * UNPROVEN * onPaper) / (up + down + PAPER_VOTES);
    // Left out when most voters say the two don't smell alike.
    if (!score || down > up) continue;

    const exact = sharedCount > 0 && sharedCount === targetNotes.size && sharedCount === perfume.notes.length;
    // An edition people say smells alike belongs in the main list, as it may be the best match.
    (exact && perfume.brand === target.brand && !up ? editions : closest).push({ perfume, exact, accordMatch, up, down, score });
  }

  const addNotes = (match) => ({
    ...match,
    shared: match.perfume.notes.filter((note) => targetNotes.has(note)),
    related: findRelated(match.perfume),
  });
  closest.sort((a, b) => b.score - a.score);
  editions.sort((a, b) => b.perfume.people - a.perfume.people);
  return { closest: closest.slice(0, 100).map(addNotes), editions: editions.map(addNotes) };
}

// Sorts accords by how they compare. One that's less than half as strong in either perfume only partly matches.
export function compareAccords(target, perfume) {
  const theirs = new Map(perfume.accords);
  const wanted = new Set(target.accords.map(([id]) => id));
  const full = [];
  const partial = [];
  const missing = [];
  for (const [id, strength] of target.accords) {
    const other = theirs.get(id);
    if (!other) missing.push(id);
    else if (Math.min(strength, other) * 2 >= Math.max(strength, other)) full.push(id);
    else partial.push([id, other < strength ? "fainter" : "stronger"]);
  }
  return { full, partial, missing, extra: perfume.accords.map(([id]) => id).filter((id) => !wanted.has(id)) };
}

export function seasonsLabel(seasons) {
  const most = Math.max(...seasons);
  if (!most) return null;
  const popular = ["winter", "spring", "summer", "autumn"].filter((_, i) => seasons[i] >= most * 0.75);
  if (popular.length === 4) return "All year";
  const label = popular.join(", ");
  return label[0].toUpperCase() + label.slice(1);
}
