import { compareAccords, createSearch, decode, findSimilar, perfumeIdFromUrl, seasonsLabel } from "./similar.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};
const title = (perfume) => `${perfume.name} by ${perfume.brand}`;
const count = (number, noun) => `${number.toLocaleString()} ${noun}${number === 1 ? "" : "s"}`;

let data;
let perfumes;
let byId;
let saved = {};
let search;
let leaveSearch = () => showSaved();
let touring = false;

function show(heading, ...nodes) {
  $("view").replaceChildren(heading, ...nodes.filter(Boolean));
  const focusTarget = $("view").querySelector("h1") ?? heading;
  focusTarget.tabIndex = -1;
  // Focusing would otherwise scroll the title and search box out of view.
  focusTarget.focus({ preventScroll: true });
  scrollTo(0, 0);
}

// shortcut: saved perfumes stay in this browser, use storage.sync if they should follow the user's account
// One at a time, so two quick saves can't overwrite each other.
let saving = Promise.resolve();
function toggleSaved({ id, name, brand }) {
  saving = saving.then(async () => {
    try {
      const next = (await chrome.storage.local.get({ saved: {} })).saved;
      if (next[id]) delete next[id];
      else next[id] = { id, name, brand };
      await chrome.storage.local.set({ saved: next });
      saved = next;
      $("error").textContent = "";
    } catch {
      $("error").textContent = "Couldn't update your saved perfumes. Try again.";
    }
  });
  return saving;
}

function saveButton(perfume) {
  const button = el("button", { type: "button", className: "icon" }, $("bookmark").content.cloneNode(true));
  const update = () => {
    const isSaved = Boolean(saved[perfume.id]);
    button.ariaPressed = String(isSaved);
    button.title = isSaved ? "Remove from saved" : "Save";
    button.ariaLabel = `Save ${title(perfume)}`;
  };
  button.onclick = async () => {
    await toggleSaved(perfume);
    update();
  };
  update();
  return button;
}

const compareLink = (target, perfume) =>
  el("a", {
    className: "icon",
    href: `https://www.fragrantica.com/compare/?p=${target.id}&p=${perfume.id}`,
    target: "_blank",
    title: `Compare with ${target.name} on Fragrantica`,
    ariaLabel: `Compare ${title(perfume)} with ${title(target)} on Fragrantica`,
  }, $("compare").content.cloneNode(true));

const nameAndBrand = (perfume) => [
  el("span", { className: "name", textContent: perfume.name }),
  " ",
  el("span", { className: "brand", textContent: perfume.brand }),
];

const fragranticaLink = (perfume, ...content) =>
  el("a", {
    href: `https://www.fragrantica.com/perfume/${perfume.slug}-${perfume.id}.html`,
    target: "_blank",
    title: "Open on Fragrantica",
  }, ...content);

const pickItem = (perfume, extra) =>
  el("li", { className: "row pick-row" },
    el("button", { type: "button", className: "pick", onclick: () => showPerfume(perfume.id) },
      ...nameAndBrand(perfume),
      extra && el("span", { className: "meta", textContent: extra })),
    saveButton(perfume));

const MEANINGS = {
  Rating: "How much people like it overall, from 1 (worst) to 5 (best). Average of Fragrantica votes.",
  Value: "Whether people think it's worth the price, from 1 (overpriced) to 5 (great value).",
  Longevity: "How long it lasts on skin, from 1 (fades fast) to 5 (lasts longest).",
  Sillage: "How far the scent carries around you, from 1 (close to the skin) to 4 (very strong).",
};

function infoIcon(label) {
  const id = `about-${label.toLowerCase()}`;
  const button = el("button", { type: "button", className: "info", ariaLabel: `What ${label.toLowerCase()} means` }, $("info").content.cloneNode(true));
  button.setAttribute("aria-describedby", id);
  return [button, el("span", { id, className: "tip", role: "tooltip", textContent: MEANINGS[label] })];
}

function stats(perfume, { explain = false } = {}) {
  const scores = [["Rating", perfume.rating, 5], ["Value", perfume.value, 5], ["Longevity", perfume.longevity, 5], ["Sillage", perfume.sillage, 4]]
    .filter(([, score]) => score)
    .map(([label, score, outOf]) =>
      el("div", {},
        el("dt", {}, label, ...(explain ? infoIcon(label) : [])),
        el("dd", {}, score.toFixed(1), el("span", { className: "scale", textContent: `/${outOf}` }))));
  const seasons = seasonsLabel(perfume.seasons);
  const context = [perfume.people ? count(perfume.people, "voter") : "No ratings yet", seasons && `Worn: ${seasons.toLowerCase()}`];
  return [
    scores.length > 0 && el("dl", {}, ...scores),
    el("p", { className: "meta", textContent: context.filter(Boolean).join(" · ") }),
  ];
}

const noteNames = (notes) => notes.map((note) => data.notes[note]).join(", ");
const accordNames = (accords) => accords.map((id) => data.accords[id]).join(", ");

function matchSection(heading, result, bar, { full, partial, missing, extra }) {
  const line = (className, label, text) => text && el("span", { className: `line ${className}` }, el("b", { textContent: `${label} ` }), text);
  const view = el("span", { className: "view", textContent: `View ${heading.toLowerCase()}` });
  return el("details", { className: "match", ontoggle: (event) => { view.textContent = `${event.target.open ? "Hide" : "View"} ${heading.toLowerCase()}`; } },
    el("summary", {},
      el("span", { className: "match-head" }, el("b", { textContent: heading }), el("span", { textContent: result }), view),
      bar),
    line("full", "Same", full), line("partial", "Similar", partial), line("none", "Missing", missing), line("extra", "Extra", extra));
}

function noteSection(target, { perfume, shared, related, exact }) {
  if (!target.notes.length) return null;
  const partial = new Map(related);
  const usedByPartial = new Set(partial.values());
  const kind = (note) => (shared.includes(note) ? "full" : partial.has(note) ? "partial" : "none");
  const ofKind = (wanted) => noteNames(target.notes.filter((note) => kind(note) === wanted));

  let result = `${shared.length} of ${target.notes.length} the same`;
  if (exact) result = "Exactly the same";
  else if (!shared.length && !related.length) result = "None in common";
  else if (related.length) result += `, ${related.length} similar`;

  // Same order as the target's notes, so strips can be compared from one result to the next.
  const strip = el("span", { className: "strip", ariaHidden: "true" },
    ...target.notes.map((note) => el("span", { title: data.notes[note], className: kind(note) })));
  return matchSection("Notes", result, strip, {
    full: ofKind("full"),
    partial: related.map(([wanted, note]) => `${data.notes[note]} for ${data.notes[wanted]}`).join(", "),
    missing: ofKind("none"),
    extra: noteNames(perfume.notes.filter((note) => !shared.includes(note) && !usedByPartial.has(note))),
  });
}

function accordSection(target, { perfume, accordMatch }) {
  if (!target.accords.length) return null;
  const percent = `${Math.round(accordMatch * 100)}%`;
  const fill = el("span");
  fill.style.width = percent;
  const { full, partial, missing, extra } = compareAccords(target, perfume);
  return matchSection("Accords", `${percent} alike`, el("span", { className: "bar", ariaHidden: "true" }, fill), {
    full: accordNames(full),
    partial: partial.map(([id, how]) => `${data.accords[id]} (${how})`).join(", "),
    missing: accordNames(missing),
    extra: accordNames(extra),
  });
}

const matchItem = (target, match) =>
  el("li", {},
    el("div", { className: "row" }, fragranticaLink(match.perfume, ...nameAndBrand(match.perfume)), compareLink(target, match.perfume), saveButton(match.perfume)),
    el("p", {
      className: "detail",
      textContent: match.up + match.down
        ? `${match.up.toLocaleString()} say it smells alike, ${match.down.toLocaleString()} disagree`
        : "Nobody has voted on the smell yet",
    }),
    noteSection(target, match),
    accordSection(target, match),
    ...stats(match.perfume));

function closestMatches(target, matches) {
  const list = el("ul");
  const more = el("button", { type: "button", className: "more", textContent: "Show more" });
  const add = (amount) => {
    const start = list.children.length;
    list.append(...matches.slice(start, start + amount).map((match) => matchItem(target, match)));
    more.hidden = list.children.length >= matches.length;
  };
  more.onclick = () => add(10);
  add(10);
  return el("section", {}, el("h2", { textContent: "Closest matches" }),
    el("p", { className: "meta", textContent: matches.length ? "Based on smell votes, notes and accords" : "There's nothing to compare for this perfume yet." }),
    list, more);
}

const showLoading = () => $("view").replaceChildren(el("p", { className: "meta", textContent: "Loading perfumes…" }));

function showPerfume(id) {
  leaveSearch = () => showPerfume(id);
  $("query").value = "";
  // Saved perfumes can be clicked before the data is ready. start() opens this one once it is.
  if (!perfumes) return showLoading();
  const target = byId.get(id);
  if (!target) {
    show(el("h1", { textContent: "Not in your data" }),
      el("p", { textContent: `This perfume isn't in the data from ${data.captured}, or has no notes to compare.` }));
    return;
  }
  const { closest, editions } = findSimilar(perfumes, data, target);
  show(
    el("header", {},
      el("p", { className: "meta", textContent: "Perfumes similar to" }),
      el("div", { className: "row" }, el("h1", {}, fragranticaLink(target, target.name)), saveButton(target)),
      el("p", { className: "brand", textContent: target.brand }),
      ...stats(target, { explain: true }),
      target.notes.length > 0 && el("p", { className: "own-notes" }, el("b", { textContent: "Notes " }), noteNames(target.notes)),
      target.accords.length > 0 && el("p", { className: "own-notes" }, el("b", { textContent: "Accords " }), accordNames(target.accords.map(([id]) => id)))),
    closestMatches(target, closest),
    editions.length > 0 &&
      el("details", { className: "editions" },
        el("summary", { textContent: `${count(editions.length, "other edition")} by ${target.brand} with the same notes` }),
        el("ul", {}, ...editions.map((match) => matchItem(target, match)))),
  );
}

function showSaved() {
  leaveSearch = showSaved;
  $("query").value = "";
  const list = Object.values(saved).sort((a, b) => a.name.localeCompare(b.name));
  if (list.length) show(el("h1", { textContent: "Saved perfumes" }), el("ul", {}, ...list.map((perfume) => pickItem(perfume))));
  else show(el("p", { textContent: "Search for a perfume, or open one on Fragrantica and click the Smellalike button in your toolbar." }));
}

function showResults() {
  // Built on first use, so opening a perfume page doesn't wait for it.
  search ??= createSearch(perfumes);
  const found = search($("query").value);
  const nothing = `Nothing close to that name. Perfumes added since ${data.captured} aren't included.`;
  // Not show(): focus has to stay in the search box while typing.
  $("view").replaceChildren(
    found.length
      ? el("ul", { ariaLabel: "Search results" }, ...found.map((perfume) =>
        pickItem(perfume, [perfume.year, count(perfume.people, "voter")].filter(Boolean).join(" · "))))
      : el("p", { textContent: nothing }),
  );
  scrollTo(0, 0);
}

function start() {
  if ($("query").value.trim()) showResults();
  else leaveSearch();
}

function showTour(step = 0) {
  touring = true;
  $("search").hidden = $("show-tour").hidden = $("credit").hidden = true;
  const steps = $("tour").content.children;
  const isLast = step === steps.length - 1;
  const button = (textContent, onclick, className = "") => el("button", { type: "button", textContent, onclick, className });
  show(steps[step].cloneNode(true),
    el("nav", { className: "tour-nav", ariaLabel: "Tour" },
      el("span", { className: "meta", textContent: `${step + 1} of ${steps.length}` }),
      !isLast && button("Skip", endTour, "quiet"),
      step > 0 && button("Back", () => showTour(step - 1)),
      button(isLast ? "Start" : "Next", isLast ? endTour : () => showTour(step + 1), "primary")));
}

function endTour() {
  touring = false;
  $("search").hidden = $("show-tour").hidden = $("credit").hidden = false;
  chrome.storage.local.set({ toured: true }).catch(console.error);
  if (perfumes) start();
  else showLoading();
}

async function loadData() {
  const { body } = await fetch("perfumes.gz");
  return new Response(body.pipeThrough(new DecompressionStream("gzip"))).json();
}

$("query").oninput = () => {
  if (!perfumes) return;
  if ($("query").value.trim()) showResults();
  else {
    leaveSearch();
    $("query").focus();
  }
};
$("search").onsubmit = (event) => {
  event.preventDefault();
  if (perfumes && $("query").value.trim()) document.querySelector(".pick")?.click();
};
document.onkeydown = (event) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const stops = [$("query"), ...document.querySelectorAll(".pick")];
  const at = stops.indexOf(document.activeElement);
  if (!step || at === -1 || !stops[at + step]) return;
  event.preventDefault();
  stops[at + step].focus();
};
$("show-tour").onclick = () => showTour();
$("show-saved").onclick = showSaved;

try {
  const loading = loadData();
  const [tabs, stored] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get({ saved: {}, toured: false }),
  ]);
  saved = stored.saved;
  const id = perfumeIdFromUrl(tabs[0]?.url);
  if (id) leaveSearch = () => showPerfume(id);
  // The first tour also covers the time the data takes to load.
  if (!stored.toured) showTour();

  data = await loading;
  data.accords = data.accords.map((name) => name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()));
  data.captured = new Date(data.captured).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  const decoded = data.perfumes.map(decode);
  byId = new Map(decoded.map((perfume) => [perfume.id, perfume]));
  perfumes = decoded;
  if (!touring) {
    start();
    if (!id) $("query").focus();
  }
} catch (error) {
  console.error(error);
  $("search").hidden = $("show-tour").hidden = true;
  $("view").replaceChildren();
  $("error").textContent = "Couldn't load the perfumes. Close this and open it again.";
}
