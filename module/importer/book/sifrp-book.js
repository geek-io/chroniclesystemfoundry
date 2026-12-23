/**
 * Chronicle System book reader: finds rules content in a laid-out Green Ronin book (layout.buildDocument)
 * and returns plain entries. Tuned on A Song of Ice and Fire Roleplaying (A Game of Thrones Edition) and
 * written against the shared Chronicle System typography, so other SIFRP books read the same way.
 *
 * Pure ES module: no Foundry globals, so it runs in Node for testing.
 *
 * Entry kinds: benefit, drawback, weapon, armor, equipment, poison, npc, journal.
 */
import {cleanText, escapeHtml, linesToHtml, slugify} from "./layout.js";
import {parseStatBlock, ABILITIES} from "../parsers.js";

/* ------------------------------------------------------------------ books */

export const BOOKS = [
    {key: "sifrp-core", title: "SIFRP Core Rulebook", short: "SIFRP", test: /game of thrones edition|song of ice (and|&) fire role/i},
    {key: "sifrp-quickstart", title: "SIFRP Quickstart", short: "SIFRP Quickstart", test: /quick ?start/i},
    {key: "sifrp-nights-watch", title: "Night's Watch", short: "Night's Watch", test: /night'?s watch/i},
    {key: "sifrp-campaign-guide", title: "SIFRP Campaign Guide", short: "Campaign Guide", test: /campaign guide/i},
    {key: "sifrp-chronicle-of-sorcery", title: "Chronicle of Sorcery", short: "Chronicle of Sorcery", test: /chronicle of sorcery/i},
    {key: "sifrp-peril", title: "Peril at King's Landing", short: "Peril at King's Landing", test: /peril at king/i},
    {key: "sword-chronicle", title: "Sword Chronicle", short: "Sword Chronicle", test: /sword chronicle/i}
];

/** Recognise a book from its PDF title or file name; unknown books get a key made from the title. */
export function identifyBook(title = "", fileName = "") {
    const hay = `${title} ${fileName}`;
    const known = BOOKS.find((b) => b.test.test(hay));
    if (known) return {key: known.key, title: known.title, short: known.short};
    const t = cleanText(title || fileName.replace(/\.(pdf|json)$/i, "").replace(/[_-]+/g, " ")) || "Imported Book";
    return {key: slugify(t).slice(0, 40) || "book", title: t, short: t};
}

/* ---------------------------------------------------------------- helpers */

const SMALL_WORDS = new Set(["of", "the", "and", "or", "in", "on", "a", "an", "to", "for", "with", "by", "per"]);

/** Small-caps runs come out of PDFs in mixed case ("reQuireS fiGhtinG 3 (fenCinG 1B)"): set them in title case. */
export function fixCase(text) {
    return cleanText(text).split(" ").map((w, i) => {
        if (/^\(?\d+[bBdD]\)?[,.;:)]*$/.test(w)) return w.toUpperCase();
        if (/^\(?(i{1,3}|iv|v|vi{0,3})\)?[,.;:]*$/i.test(w) && i > 0) return w.toUpperCase();
        const core = w.replace(/^[^A-Za-z]+/, "");
        const lead = w.slice(0, w.length - core.length);
        const lower = core.toLowerCase();
        if (i > 0 && SMALL_WORDS.has(lower.replace(/[^a-z]/g, ""))) return lead + lower;
        return lead + lower.replace(/(^|[-/'’])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/'S\b/g, "'s");
    }).join(" ");
}

/** True when a word or line is set in small caps (mixed case inside a word, like "BludGeonS"). */
function oddCase(w) {
    return /[a-z][A-Z]/.test(w) || /^[a-z]+[A-Z]/.test(w);
}

/** Drop small-caps sub-headings that share a line with table cells ("BludGeonS Dirk 1 lb. 20 ss"). */
function stripSmallCaps(text) {
    const out = [];
    let dropped = false;
    for (const t of cleanText(text).split(" ")) {
        if (oddCase(t) || (dropped && /^Blade[sS]?$/.test(t))) {
            dropped = true;
            continue;
        }
        dropped = false;
        out.push(t);
    }
    return out.join(" ");
}

/** Order-free key for matching names across tables ("Spear, Boar" = "Boar Spear"). */
export function nameKey(name) {
    return cleanText(name).toLowerCase().replace(/(\w)-handed\b/g, "$1-hand").replace(/['’]s\b/g, "").replace(/[^a-z0-9 ]+/g, " ")
        .split(/\s+/).filter((w) => w && !["of", "the", "and", "or", "a"].includes(w))
        .map((w) => w.replace(/s$/, "")).sort().join(" ");
}

function dehyphen(t) {
    return cleanText(String(t).replace(/(\w)- (\w)/g, (m, a, b) => (/[a-z]/.test(b) ? a + b : `${a}-${b}`)));
}

const ABILITY_RX = ABILITIES.join("|");
const pageRef = (book, line) => `${book.short} p. ${line.printed ?? line.page}`;
const isBody = (doc, l) => l.fam === doc.stats.bodyFamily && Math.abs(l.size - doc.stats.bodySize) < 0.6;
const isEntryHeading = (doc, l, lo = 1.3, hi = 2.05) => l.size >= doc.stats.bodySize * lo && l.size <= doc.stats.bodySize * hi
    && l.fam !== doc.stats.bodyFamily && l.text.length < 70 && /[A-Za-z]{2}/.test(l.text);
const isChapterHeading = (doc, l) => l.size >= doc.stats.bodySize * 2.8;

/** Running head on a page ("CHAPTER 7: EQUIPMENT") -> "Chapter 7: Equipment". */
function runningHead(page) {
    for (const l of page.lines) {
        if (l.y > 30) continue;
        const m = l.text.match(/^CHAPTER\s+(\d+)\s*:\s*(.+)$/i);
        if (m) return {number: Number(m[1]), title: fixCase(m[2])};
    }
    return null;
}

/** Chapter for every page: the running head, or the next page's for a chapter opener. */
function chapterIndex(doc) {
    const heads = doc.pages.map(runningHead);
    const out = new Map();
    let cur = null;
    for (let i = 0; i < doc.pages.length; i++) {
        const opener = doc.pages[i].lines.some((l) => l.size >= doc.stats.bodySize * 4 && /CHAPTER/i.test(l.text));
        if (opener) cur = heads[i + 1] ?? heads[i + 2] ?? cur;
        else if (heads[i]) cur = heads[i];
        out.set(doc.pages[i].n, cur);
    }
    return out;
}

/** Lines in reading order with the chapter they belong to. */
function withChapters(doc) {
    const idx = chapterIndex(doc);
    for (const l of doc.lines) l.chapterInfo = idx.get(l.page) ?? null;
    return doc.lines;
}

const isFlavor = (doc, l) => l.fam !== doc.stats.bodyFamily && !l.bold && l.size > doc.stats.bodySize * 1.05 && l.size < doc.stats.bodySize * 1.4;
const isRunningHead = (l) => l.y < 30 && /^CHAPTER\s+\d+/i.test(l.text);
const chapterIs = (l, rx) => rx.test(l.chapterInfo?.title ?? "");

function paragraphs(doc, lines) {
    return linesToHtml(lines, doc.stats);
}

/* ------------------------------------------------------------- qualities */

const CATEGORY_RX = /\s+((?:(?:Ability|Fate|Heritage|Martial|Social|Sorcerous|Ancestry(?:\s*\([^)]*\))?)(?:\s*,\s*|\s+)?)+)$/;

/**
 * Benefits and drawbacks: a heading ("Accurate Martial"), an italic flavour line, a small-caps
 * "Requires ..." line and the rules text.
 */
export function parseQualities(doc, book) {
    const L = withChapters(doc);
    const out = [];
    let section = null;
    let cur = null;
    const finish = () => {
        if (!cur) return;
        cur.description = [cur.flavor.length ? `<p><em>${escapeHtml(dehyphen(cur.flavor.join(" ")))}</em></p>` : "", paragraphs(doc, cur.body)]
            .filter(Boolean).join("\n");
        delete cur.flavor;
        delete cur.body;
        out.push(cur);
        cur = null;
    };
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        if (isChapterHeading(doc, l)) {
            const t = l.text.toLowerCase().replace(/\s+/g, "");
            if (/benefits$/.test(t)) section = "benefit";
            else if (/drawbacks$/.test(t)) section = "drawback";
            else if (!/qualitytypes|destiny/.test(t)) {
                finish();
                section = null;
            }
            continue;
        }
        if (!section) continue;
        if (isEntryHeading(doc, l)) {
            const next = L.slice(i + 1, i + 5);
            const looksLikeEntry = isFlavor(doc, next[0] ?? {}) || next.some((n) => /^requires?\b/i.test(n.text));
            if (looksLikeEntry && l.col !== -1 && !isRunningHead(l)) {
                finish();
                const raw = cleanText(l.text);
                const m = raw.match(CATEGORY_RX);
                const name = fixCase(m ? raw.slice(0, m.index) : raw).replace(/\bIi\b/g, "II").replace(/\bIii\b/g, "III");
                cur = {kind: section, name, categories: m ? m[1].replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").trim().replace(/ (?=[A-Z])/g, ", ").replace(/,,/g, ",") : "",
                    requirements: "", page: l.printed, source: pageRef(book, l), flavor: [], body: []};
                continue;
            }
            // a sidebar title inside the section: skip its text until the next entry
            if (cur && l.size >= doc.stats.bodySize * 1.9) cur.skipping = true;
            continue;
        }
        if (!cur) continue;
        if (cur.skipping) {
            if (isBody(doc, l) && l.col !== -1 && cur.body.length && L[i - 1]?.col !== l.col) cur.skipping = false;
            else continue;
        }
        if (isRunningHead(l)) continue;
        if (isFlavor(doc, l) && !cur.body.length && !cur.requirements) {
            cur.flavor.push(l.text);
            continue;
        }
        if (/^requires?\b/i.test(l.text) && l.size < doc.stats.bodySize) {
            cur.requirements = fixCase(l.text.replace(/^requires?\s*:?\s*/i, ""));
            continue;
        }
        if (cur.requirements && !cur.body.length && l.size < doc.stats.bodySize && l.bold && !/[.]$/.test(cur.requirements)) {
            cur.requirements += " " + fixCase(l.text);
            continue;
        }
        if (isBody(doc, l) && l.col !== -1) cur.body.push(l);
    }
    finish();
    return dedupe(out);
}

function dedupe(entries) {
    const seen = new Map();
    for (const e of entries) {
        const k = `${e.kind}|${nameKey(e.name)}`;
        const prev = seen.get(k);
        if (!prev || (e.description?.length ?? 0) > (prev.description?.length ?? 0)) seen.set(k, e);
    }
    return [...seen.values()];
}

/* --------------------------------------------------------------- weapons */

const GROUPS = {
    axes: "Axes", axe: "Axes", bludgeon: "Bludgeons", bludgeons: "Bludgeons", brawling: "Brawling", fencing: "Fencing",
    "long blade": "Long Blades", "long blades": "Long Blades", "pole-arm": "Pole-arms", "pole-arms": "Pole-arms", polearm: "Pole-arms",
    shield: "Shields", shields: "Shields", "short blade": "Short Blades", "short blades": "Short Blades", spear: "Spears", spears: "Spears",
    bow: "Bows", bows: "Bows", crossbow: "Crossbows", crossbows: "Crossbows", thrown: "Thrown"
};
const MARKSMANSHIP = new Set(["Bows", "Crossbows", "Thrown"]);
const WEAPON_ROW = new RegExp(
    `^(?:(.+?)\\s+)?(Axes?|Bludgeons?|Brawling|Fencing|Long Blades?|Pole-?arms?|Shields?|Short Blades?|Spears?|Bows?|Crossbows?|Thrown)\\s+(—|-|\\dB)\\s+` +
    `(Athletics|Agility|Animal Handling|Awareness|None)\\s*([+–−-]\\s*\\d+)?(?:\\s+(.*))?$`, "i");

/** Rows of the weapons table (Table 9–3), names and qualities merged across wrapped lines. */
export function parseWeaponTable(doc) {
    const rows = [];
    for (const page of doc.pages) {
        const found = [];
        for (const r of page.raw) {
            const m = cleanText(r.text).match(WEAPON_ROW);
            if (!m) continue;
            const groupWord = m[1] ? r.words.find((w) => /^(axes?|bludgeons?|brawling|fencing|long|pole-?arms?|shields?|short|spears?|bows?|crossbows?|thrown)$/i.test(w.s) && w.x > r.words[0].x) : r.words[0];
            const dmgEnd = (() => {
                const k = r.words.findIndex((w) => /^(athletics|agility|animal|awareness|none)/i.test(w.s) && w.x > (groupWord?.x ?? 0));
                let j = k;
                while (j + 1 < r.words.length && /^([+–−-]?\d+|handling|[+–−-])$/i.test(r.words[j + 1].s)) j++;
                return r.words[j]?.x1 ?? Infinity;
            })();
            found.push({r, m, groupX: groupWord?.x ?? 0, qualX: dmgEnd + 2, names: [], quals: []});
        }
        if (!found.length) continue;
        // wrapped cells: lines between rows without the full pattern
        for (const r of page.raw) {
            if (found.some((f) => f.r === r)) continue;
            const near = found.map((f) => ({f, dy: Math.abs(f.r.y - r.y)})).sort((a, b) => a.dy - b.dy)[0];
            if (!near || near.dy > 11) continue;
            if (r.words.every((w) => w.size < near.f.r.size - 0.6)) continue;
            const {f} = near;
            const nameWords = r.words.filter((w) => w.x1 < f.groupX - 2);
            const qualWords = r.words.filter((w) => w.x >= f.qualX - 1);
            if (nameWords.length + qualWords.length !== r.words.length) continue; // body text beside the table
            if (nameWords.length) f.names.push({y: r.y, t: cleanText(nameWords.map((w) => w.s).join(" "))});
            if (qualWords.length) f.quals.push({y: r.y, t: cleanText(qualWords.map((w) => w.s).join(" "))});
        }
        for (const f of found) {
            const [, name0 = "", group, training, ability, mod, quals0 = ""] = f.m;
            const before = f.names.filter((n) => n.y < f.r.y).map((n) => n.t);
            const after = f.names.filter((n) => n.y > f.r.y).map((n) => n.t);
            const name = cleanText([...before, name0, ...after].join(" ")).replace(/\s*,\s*/g, ", ").replace(/,\s*$/, "");
            const qb = f.quals.filter((q) => q.y < f.r.y).map((q) => q.t);
            const qa = f.quals.filter((q) => q.y > f.r.y).map((q) => q.t);
            const quals = cleanText([...qb, quals0, ...qa].join(" ")).replace(/^—$/, "");
            const g = GROUPS[group.toLowerCase()] ?? group;
            if (!name) continue;
            rows.push({
                name: tidyWeaponName(name), group: g, ability: MARKSMANSHIP.has(g) ? "Marksmanship" : "Fighting",
                training: /^\d/.test(training) ? Number(training[0]) : 0,
                damageAbility: /none/i.test(ability) ? "" : fixCase(ability),
                damageMod: mod ? Number(mod.replace(/[–−]/g, "-").replace(/\s+/g, "")) : 0,
                qualities: quals, page: f.r.printed ?? page.printed
            });
        }
    }
    // The table is reprinted in the reference appendix: keep the first copy of each row.
    const seen = new Set();
    return rows.filter((r) => {
        const k = `${nameKey(r.name)}|${r.group}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
}

function tidyWeaponName(n) {
    return cleanText(n).replace(/\s*,\s*/g, ", ").replace(/\b(\w)/g, (m, c) => c).replace(/^Bow, Double- ?curved$/i, "Bow, Double-curved");
}

const COST_RX = /([A-Z][A-Za-z'’ ,()/\-]*?)\s+((?:\d+(?:-\d+\/\d+)?|\d+-\d\/\d)\s*lbs?\.)\s+((?:[\d,]+(?:–[\d,]+)?)\s*(?:ss|cp|gd)\*?|—)/g;

/** Weight and cost tables ("Battleaxe 7 lb. 50 ss Buckler 3 lb. 25 ss"). */
export function parseCostTables(doc) {
    const out = new Map();
    for (const page of doc.pages) {
        for (const r of page.raw) {
            const text = stripSmallCaps(r.text);
            for (const m of text.matchAll(COST_RX)) {
                const name = m[1].trim().replace(/^[—–-]\s*/, "");
                if (!name || name.length > 40) continue;
                if (out.has(nameKey(name))) continue; // first table wins (armor costs come before barding)
                out.set(nameKey(name), {name, weight: m[2].replace(/\s+/g, " "), cost: m[3].replace(/\*$/, ""), page: r.printed ?? page.printed});
            }
        }
    }
    return out;
}

/** "NAME: text" paragraphs (bold small-caps lead) within the chapters matching `chapterRx`. */
export function boldLeadEntries(doc, chapterRx, {from = null, until = null} = {}) {
    const L = withChapters(doc);
    const out = [];
    let on = !from;
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        if (from && isEntryHeadingOrChapter(doc, l) && from.test(l.text)) on = true;
        if (until && on && isEntryHeadingOrChapter(doc, l) && until.test(l.text) && (!from || !from.test(l.text))) on = false;
        if (!on || !chapterIs(l, chapterRx)) continue;
        if (!l.boldLead || !/:$/.test(l.boldLead.trim()) || l.boldLead.length > 50) continue;
        const lines = [l];
        for (let j = i + 1; j < L.length && lines.length < 40; j++) {
            const n = L[j];
            if (n.boldLead && /:$/.test(n.boldLead.trim()) && n.boldLead.length <= 50) break;
            if (n.size > doc.stats.bodySize * 1.25 && n.fam !== doc.stats.bodyFamily) break;
            if (!isBody(doc, n) || n.col === -1) continue;
            lines.push(n);
        }
        const lead = l.boldLead.trim().replace(/:$/, "");
        const first = {...l, text: l.text.slice(l.text.indexOf(l.boldLead) + l.boldLead.length).trim(), boldLead: null};
        out.push({name: fixCase(lead), lines: [first, ...lines.slice(1)], line: l, html: paragraphs(doc, [first, ...lines.slice(1)])});
    }
    return out;
}

function isEntryHeadingOrChapter(doc, l) {
    return l.size >= doc.stats.bodySize * 1.3 && l.fam !== doc.stats.bodyFamily;
}

export function parseWeapons(doc, book, costs = parseCostTables(doc)) {
    const rows = parseWeaponTable(doc);
    const descs = boldLeadEntries(doc, /equipment/i, {from: /weapon descriptions/i, until: /^armou?r$/i});
    const descByKey = new Map(descs.map((d) => [nameKey(d.name), d]));
    const seen = new Set();
    return rows.map((r) => {
        let name = r.name === "Improvised" ? "Improvised Weapon" : r.name;
        if (seen.has(nameKey(name))) name = `${name} (${r.group === "Thrown" ? "Thrown" : r.group})`;
        seen.add(nameKey(name));
        const key = nameKey(r.name);
        const desc = descByKey.get(key) ?? descByKey.get(nameKey(r.name.split(",")[0]));
        const cost = costs.get(key) ?? costs.get(nameKey(r.name.replace(/-handed/i, "-hand")).replace("handed", "hand"));
        const dmg = r.damageAbility ? `@${r.damageAbility}${r.damageMod > 0 ? `+${r.damageMod}` : r.damageMod < 0 ? r.damageMod : ""}` : "";
        return {
            kind: "weapon", name, group: r.group, ability: r.ability, training: r.training, damage: dmg, qualities: r.qualities,
            weight: cost?.weight ?? "", cost: cost?.cost ?? "", description: desc?.html ?? "", page: r.page, source: `${book.short} p. ${r.page}`
        };
    });
}

/* ----------------------------------------------------------------- armor */

const ARMOR_ROW = /^([A-Z][A-Za-z ,/'’-]+?)\s+(\d{1,2})\s+([–−-]?\d)\s+(\d)$/;

/** Armor cost rows use slightly different names ("Scale/Coin", "Plate" for full plate). */
function armorCost(key, costs) {
    if (costs.has(key)) return costs.get(key);
    const words = key.split(" ");
    let best = null;
    for (const [k, c] of costs) {
        const cw = k.split(" ");
        const shared = cw.filter((w) => words.includes(w)).length;
        if (!shared || (shared < cw.length && shared < words.length)) continue;
        if (!best || Math.abs(cw.length - words.length) < best.d) best = {c, d: Math.abs(cw.length - words.length)};
    }
    return best?.c;
}

export function parseArmor(doc, book, costs = parseCostTables(doc)) {
    const rows = [];
    for (const page of doc.pages) {
        if (!page.lines.some((l) => /table\s*\d+[–-]\d+:\s*armou?r\b/i.test(l.text) && !/barding|costs/i.test(l.text))) continue;
        for (const l of page.lines) {
            const m = cleanText(l.text).match(ARMOR_ROW);
            if (!m || l.size > doc.stats.bodySize) continue;
            rows.push({name: m[1].trim(), rating: Number(m[2]), penalty: Number(m[3].replace(/[–−]/, "-")), bulk: Number(m[4]), page: l.printed ?? page.printed});
        }
    }
    const descs = boldLeadEntries(doc, /equipment/i, {from: /^armou?r$/i, until: /mounts|domestic animals/i});
    const descByKey = new Map(descs.map((d) => [nameKey(d.name), d]));
    const out = [];
    const seen = new Set();
    for (const r of rows) {
        const key = nameKey(r.name);
        if (seen.has(key)) continue;
        seen.add(key);
        const desc = descByKey.get(key) ?? descByKey.get(nameKey(r.name.split(/[,/]/)[0])) ??
            descs.find((d) => nameKey(d.name).split(" ").some((w) => key.split(" ").includes(w) && w.length > 3));
        const cost = armorCost(key, costs);
        out.push({kind: "armor", ...r, weight: cost?.weight ?? "", cost: cost?.cost ?? "", description: desc?.html ?? "", source: `${book.short} p. ${r.page}`});
    }
    return out;
}

/* ------------------------------------------------------------- equipment */

/** Goods, clothing, mounts and services: "NAME:" paragraphs plus the goods and trade-goods price tables. */
export function parseEquipment(doc, book, {exclude = new Set()} = {}) {
    const L = withChapters(doc);
    const sections = [
        {rx: /^(personal )?equipment$/i, cat: "Personal Equipment"},
        {rx: /^clothing$/i, cat: "Clothing"},
        {rx: /mounts|domestic animals/i, cat: "Mounts & Animals"},
        {rx: /exotic|special items/i, cat: "Exotic & Special Items"}
    ];
    const out = new Map();
    // Section of each line inside the equipment chapter
    let cat = null;
    const catOf = new Map();
    for (const l of L) {
        if (!chapterIs(l, /equipment/i)) continue;
        if (l.size >= doc.stats.bodySize * 2.4 && l.fam !== doc.stats.bodyFamily) {
            const t = cleanText(l.text);
            const s = sections.find((x) => x.rx.test(t));
            if (s) cat = s.cat;
            else if (/weapon|armou?r|poison|money|trade goods|food/i.test(t)) cat = null;
        }
        catOf.set(l.idx, cat);
    }
    for (const d of boldLeadEntries(doc, /equipment/i)) {
        const c = catOf.get(d.line.idx);
        if (!c) continue;
        const key = nameKey(d.name);
        if (exclude.has(key)) continue;
        out.set(key, {kind: "equipment", name: d.name, category: c, cost: "", description: d.html, page: d.line.printed, source: pageRef(book, d.line)});
    }
    // Price tables: Goods & Services and Values of Trade Goods
    const addPrice = (name, cost, category, line) => {
        name = cleanText(name).replace(/,\s*1$/, "");
        if (!/[A-Za-z]{3}/.test(name) || name.length > 50) return;
        const key = nameKey(name);
        if (exclude.has(key)) return;
        const words = key.split(" ");
        const subset = (a, b) => a.every((w) => b.includes(w));
        const prev = out.get(key) ?? [...out.values()].find((e) => {
            const ew = nameKey(e.name).split(" ");
            return subset(ew, words) || subset(words, ew);
        });
        cost = cleanText(cost).replace(/\s*[–-]\s*/, "–");
        if (prev && !prev.cost) {
            prev.cost = cost;
            if (key !== nameKey(prev.name) && words.length > nameKey(prev.name).split(" ").length) prev.name = name;
            return;
        }
        if (prev && key === nameKey(prev.name)) return;
        out.set(key, {kind: "equipment", name, category: prev?.category ?? category, cost, description: prev?.description ?? "", page: line.printed,
            source: `${book.short} p. ${line.printed}`});
    };
    const PRICE = /^(.+?)\s+((?:[\d,]+(?:\s*[–-]\s*[\d,]+)?)\s*(?:cp|ss|gd)|—)$/;
    for (const page of doc.pages) {
        const tradeTitle = page.lines.find((l) => /table\s*\d+[–-]\d+:\s*values of trade goods/i.test(l.text));
        if (tradeTitle) {
            for (const l of page.lines) {
                if (l.col !== tradeTitle.col || l.y <= tradeTitle.y || l.size > doc.stats.bodySize) continue;
                const m = cleanText(l.text).match(PRICE);
                if (m) addPrice(m[1], m[2], "Trade Goods", l);
            }
        }
        const goodsTitle = page.lines.find((l) => /table\s*\d+[–-]\d+:\s*goods\s*&\s*services/i.test(l.text));
        if (goodsTitle) for (const cell of goodsCells(page, goodsTitle)) addPrice(cell.name, cell.cost, cell.category, cell.line);
    }
    return [...out.values()];
}

/**
 * Cells of a multi-column "Goods Cost | Goods Cost | …" table. Columns come from the header row;
 * names that wrap onto extra lines ("Craftsman's Tools / (Ordinary set)") are joined, and small-caps
 * sub-headings ("Mounts", "Clothing") set the category of the cells under them.
 */
function goodsCells(page, title) {
    const header = page.raw.find((r) => r.y > title.y && /good\s*s/i.test(r.text.replace(/\s+/g, " ")) && /co\s*s\s*t/i.test(r.text));
    if (!header) return [];
    const goods = header.words.filter((w) => /^good$/i.test(w.s));
    const costs = header.words.filter((w) => /^co$/i.test(w.s));
    if (!goods.length) return [];
    // boundary between columns: halfway from one column's Cost header to the next column's Goods header
    const starts = goods.map((g, i) => (i === 0 ? -Infinity : ((costs[i - 1]?.x ?? g.x - 60) + 25 + g.x) / 2));
    const colOf = (x) => starts.reduce((c, sx, i) => (x >= sx ? i : c), 0);
    const columns = starts.map(() => []);
    for (const r of page.raw) {
        if (r.y <= header.y || r.size > 9.5) continue;
        if (r.y > header.y + 400) break;
        const groups = starts.map(() => []);
        for (const w of r.words) groups[colOf(w.x)].push(w);
        groups.forEach((ws, i) => {
            if (!ws.length) return;
            // glue glyph runs that touch ("m"+"ount"+"S") so a small-caps word is one token
            const tokens = [];
            for (const w of ws) {
                const last = tokens.at(-1);
                if (last && w.x - last.x1 < 0.9) {
                    last.s += w.s;
                    last.x1 = w.x1;
                    last.small ||= w.size < 7;
                } else tokens.push({s: w.s, x1: w.x1, small: w.size < 7});
            }
            const head = tokens.filter((t) => t.small && /[a-z]/i.test(t.s));
            const cell = tokens.filter((t) => !head.includes(t));
            if (head.length) columns[i].push({y: r.y - 0.1, heading: true, text: head.map((t) => t.s).join(" "), line: r});
            if (cell.length) columns[i].push({y: r.y, text: cleanText(cell.map((t) => t.s).join(" ")), line: r});
        });
    }
    const cells = [];
    for (const col of columns) {
        let category = "Goods & Services";
        let cur = null;
        const push = () => {
            if (cur?.cost) cells.push({...cur, name: cleanText(cur.name.join(" "))});
            cur = null;
        };
        for (const frag of col.sort((a, b) => a.y - b.y)) {
            let t = frag.text;
            const words = t.split(" ");
            if (frag.heading || (words.some(oddCase) && !/\d/.test(t))) {
                push();
                category = fixCase(t).replace(/^Mounts$/, "Mounts & Animals");
                continue;
            }
            const m = t.match(/^(.*?)\s*((?:[\d,]+(?:\s*[–-]\s*[\d,]+)?)\s*(?:cp|ss|gd)|—)$/);
            const name = m ? m[1] : t;
            const cost = m ? m[2] : "";
            if (name && !name.startsWith("(") && cur?.cost) push();
            if (!cur) cur = {name: [], cost: "", category, line: frag.line};
            if (name) cur.name.push(name);
            if (cost) cur.cost = cost;
        }
        push();
    }
    return cells;
}

/* --------------------------------------------------------------- poisons */

const DELIVERY = "(?:Ingested|Inhaled|Contact|Injected|Injury|Wound)";
const PAIR_RX = new RegExp(`(.+?)\\s+(${DELIVERY}(?:,?\\s*(?:or|and)\\s*${DELIVERY})*)(?=\\s|$)`, "gi");
const POISON_STAT = /^(virulence|frequency|toxicity|diagnosis)\b/i;

/**
 * Poisons: "Name Delivery" heading, small bold Virulence/Frequency/Toxicity/Diagnosis lines, the
 * effects and a "Recovery:" paragraph. Dose variants (Mild/Strong, Pinch…) stay in one entry; their
 * prices from the poison table are listed together.
 */
export function parsePoisons(doc, book) {
    const L = withChapters(doc);
    const out = [];
    const prices = [];
    for (const page of doc.pages) {
        if (!page.lines.some((l) => /table\s*\d+[–-]\d+:\s*poisons/i.test(l.text))) continue;
        for (const l of page.lines) {
            for (const m of cleanText(l.text).matchAll(/([A-Z][A-Za-z'’ ,0-9]+?)\s+((?:[\d,]+(?:–[\d,]+)?)\s*(?:cp|ss|gd)|—)/g)) {
                const name = m[1].trim();
                const parts = name.split(/\s*,\s*/);
                // two table cells run together ("Milk of the Poppy, Tansy, Strong"): the last two parts are the row
                prices.push({name: parts.length > 2 ? parts.slice(-2).join(", ") : name, cost: m[2]});
            }
        }
    }
    const priceFor = (name) => {
        const k = nameKey(name);
        const exact = prices.find((p) => nameKey(p.name) === k);
        const variants = prices.filter((p) => p.name.includes(",") && nameKey(p.name.split(",")[0]) === k);
        if (exact && !variants.length) return exact.cost;
        const parts = [exact ? exact.cost : null, ...variants.map((v) => `${v.name.split(",").slice(1).join(",").trim()} ${v.cost}`)].filter(Boolean);
        return parts.join("; ");
    };
    let active = [];
    const finish = () => {
        for (const cur of active) {
            const recIdx = cur.body.findIndex((l) => /^recovery:?$/i.test(cleanText(l.boldLead ?? "")) || /^recovery:/i.test(l.text));
            const effects = recIdx >= 0 ? cur.body.slice(0, recIdx) : cur.body;
            const recovery = recIdx >= 0 ? cur.body.slice(recIdx).map((l, k) => (k === 0 ? {...l, text: l.text.replace(/^recovery:?\s*/i, ""), boldLead: null} : l)) : [];
            cur.effects = paragraphs(doc, effects);
            cur.recovery = paragraphs(doc, recovery);
            cur.description = cur.effects;
            const stats = fixCase(cur.stats.join(" "));
            const grab = (label) => (stats.match(new RegExp(`${label}:\\s*(.+?)(?=\\s+(?:Virulence|Frequency|Toxicity|Diagnosis):|$)`, "i"))?.[1] ?? "").trim();
            cur.virulence = grab("Virulence");
            cur.frequency = grab("Frequency");
            cur.toxicity = grab("Toxicity");
            cur.diagnosis = grab("Diagnosis");
            cur.cost = priceFor(cur.name);
            delete cur.stats;
            delete cur.body;
            delete cur.col;
            out.push(cur);
        }
        active = [];
    };
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        if (isRunningHead(l)) continue;
        if (!chapterIs(l, /equipment|poison/i) && !(active.length && l.page === active[0].lastPage)) {
            finish();
            continue;
        }
        if (isEntryHeading(doc, l, 1.5, 2.1)) {
            const text = cleanText(l.text).replace(/^known poisons\s+/i, "");
            const statsFollow = L.slice(i + 1, i + 6).some((n) => /virulen|frequen|toxici/i.test(n.text));
            const pairs = [...text.matchAll(PAIR_RX)];
            if (pairs.length && statsFollow) {
                finish();
                active = pairs.map((m, k) => ({kind: "poison", name: fixCase(m[1].trim()), delivery: fixCase(m[2]), page: l.printed, source: pageRef(book, l),
                    stats: [], body: [], col: pairs.length > 1 ? k : null, lastPage: l.page}));
                continue;
            }
            if (active.length) finish();
            continue;
        }
        if (!active.length) continue;
        if (isChapterHeading(doc, l)) {
            finish();
            continue;
        }
        const targets = active.filter((c) => c.col === null || c.col === l.col);
        if (!targets.length) continue;
        for (const cur of targets) {
            cur.lastPage = l.page;
            if (l.size < doc.stats.bodySize - 0.6 || (POISON_STAT.test(l.text) && !cur.body.length)) {
                if (!cur.body.length || POISON_STAT.test(l.text)) cur.stats.push(l.text);
                continue;
            }
            if (isBody(doc, l) && l.col !== -1) cur.body.push(l);
        }
    }
    finish();
    return dedupe(out);
}

/* ----------------------------------------------------------- stat blocks */

/** Merge a stat block's weapon rows that wrap over two or three lines ("War / 5D+2B 7 Damage / Lance ..."). */
function mergeAttackRows(lines) {
    const out = [];
    const rows = lines.filter((l) => /\b\d+D(\s*[+–-]\s*\d+[BD])?\b/.test(l.text) && /damage/i.test(l.text));
    const used = new Set();
    for (const l of lines) {
        if (rows.includes(l) || /❂/.test(l.text) || /:\s*AR\b/i.test(l.text)) continue;
        const near = rows.map((r) => ({r, dy: Math.abs(r.y - l.y)})).filter((x) => x.dy <= 8 && x.r.page === l.page && x.r.col === l.col).sort((a, b) => a.dy - b.dy)[0];
        if (!near) continue;
        used.add(l);
        (near.r.frags ??= []).push(l);
    }
    for (const l of lines) {
        if (used.has(l)) continue;
        if (!rows.includes(l) || !l.frags) {
            out.push(l.text);
            continue;
        }
        const diceX = l.words.find((w) => /^\d+D/.test(w.s))?.x ?? l.x0;
        const parts = [...l.frags, l].sort((a, b) => a.y - b.y);
        const names = [];
        const quals = [];
        for (const p of parts) {
            if (p === l) continue;
            const nw = p.words.filter((w) => w.x1 < diceX);
            const qw = p.words.filter((w) => w.x >= diceX);
            if (nw.length) names.push(nw.map((w) => w.s).join(" "));
            if (qw.length) quals.push(qw.map((w) => w.s).join(" "));
        }
        const own = l.text;
        const name = cleanText(names.join(" "));
        const q = cleanText(quals.join(" "));
        const m = own.match(/^(.*?)(\d+D.*)$/);
        const ownName = m ? m[1].trim() : "";
        const rest = m ? m[2] : own;
        out.push(cleanText(`${name || ownName} ${rest}${q ? `, ${q}` : ""}`));
    }
    return out;
}

const STAT_HINT = /❂|\b\d+D\b|\d+D\s*[+–-]|\bAR\s*\d|Defense\s+\d|Health\s+\d|Composure\s+\d|Movement/;
const isProse = (t) => !/damage|❂|:\s*AR/i.test(t) && t.split(" ").filter((w) => /^[a-z]/.test(w)).length >= 3;

/**
 * Stat blocks introduced by an "X statistics" heading. Two blocks can sit side by side under one
 * spanning line ("courtier statistics guard statistics"); each then reads its own column. The entry's
 * own heading and description are found by name nearby.
 */
export function parseStatBlocks(doc, book) {
    const L = withChapters(doc);
    const abilityRx = new RegExp(`\\b(${ABILITY_RX})\\s+\\d`, "i");
    const isStatLine = (n) => (n.size <= doc.stats.bodySize - 0.3 && n.size >= doc.stats.bodySize * 0.75) || STAT_HINT.test(n.text) || abilityRx.test(n.text);
    const headings = L.filter((l) => isEntryHeading(doc, l, 1.4, 2.4) && !/statistics/i.test(l.text));
    const out = [];
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        const text = cleanText(l.text);
        if (!/\bstatistics$/i.test(text) || l.size < doc.stats.bodySize * 1.4 || text.length > 90) continue;
        const names = text.split(/\s*statistics\s*/i).map((t) => t.trim()).filter(Boolean);
        const cols = names.length > 1 ? names.map((_, k) => k) : [l.col === -1 ? null : l.col];
        names.forEach((statName, k) => {
            const col = cols[k] ?? null;
            const block = [];
            const notes = [];
            for (let j = i + 1; j < L.length && j < i + 80; j++) {
                const n = L[j];
                if (n.page > l.page + 1) break;
                if (isRunningHead(n)) continue;
                if (col !== null && n.col !== col && n.col !== -1) continue;
                if (n.size >= doc.stats.bodySize * 1.3) break;
                if (!isStatLine(n)) {
                    if (block.length) break;
                    continue;
                }
                if ((isProse(n.text) || (notes.length && !/damage/i.test(n.text))) && block.length > 2 && !abilityRx.test(n.text)) notes.push(n.text);
                else block.push(n);
            }
            if (!block.some((b) => abilityRx.test(b.text))) return;
            // the entry heading: same name, within a page or two before
            const key = nameKey(statName);
            const near = headings.filter((h) => h.page >= l.page - 2 && h.page <= l.page + 1);
            const words = key.split(" ");
            const exact = near.find((h) => nameKey(h.text) === key) ?? near.find((h) => words.every((w) => nameKey(h.text).split(" ").includes(w)));
            // a broader heading ("Wights" over "human wight statistics") gives the text but not the name
            const head = exact ?? near.filter((h) => nameKey(h.text).split(" ").every((w) => words.includes(w)))
                .sort((a, b) => Math.abs(a.page - l.page) - Math.abs(b.page - l.page))[0];
            const desc = [];
            if (head) {
                const at = L.indexOf(head);
                for (let j = at + 1; j < L.length && desc.length < 60; j++) {
                    const n = L[j];
                    if (isRunningHead(n)) continue;
                    if (n.size >= doc.stats.bodySize * 1.3 && n.fam !== doc.stats.bodyFamily) break;
                    if (n.col !== head.col && head.col !== -1 && n.page === head.page) continue;
                    if (isBody(doc, n) && !isStatLine(n)) desc.push(n);
                    else if (desc.length) break;
                }
            }
            const name = exact ? fixCase(cleanText(exact.text)) : fixCase(statName);
            const statText = [name, ...mergeAttackRows(block).flatMap((t) => t.split(/\s*❂\s*/))].join("\n");
            const description = [desc.length ? paragraphs(doc, desc) : "", notes.length ? `<p>${escapeHtml(dehyphen(notes.join(" ")))}</p>` : ""].filter(Boolean).join("\n");
            out.push({kind: "npc", name, text: statText, description, page: l.printed, source: pageRef(book, l), chapter: l.chapterInfo?.title ?? ""});
        });
    }
    return dedupe(out);
}

const NAME_PREFIX = new Set(["SER", "LORD", "LADY", "MAESTER", "SEPTON", "SEPTA", "KING", "QUEEN", "PRINCE", "PRINCESS", "GRAND", "MAGISTER", "BROTHER", "SISTER", "OLD", "YOUNG", "LITTLE", "BIG"]);

/** Turn the boxed ability table and attribute grid of a major NPC into plain stat block lines. */
function boxLines(block) {
    const out = [];
    const abilities = [];
    let section = "abilities";
    let attr = [];
    let armor = null;
    const arms = [];
    for (const n of block) {
        const t = cleanText(n.text);
        const flat = t.toLowerCase().replace(/\s+/g, "");
        if (/^abilities$/.test(flat)) { section = "abilities"; continue; }
        if (/^attributes$/.test(flat)) { section = "attributes"; continue; }
        if (/^arms(&|and)armou?r$/.test(flat)) { section = "arms"; continue; }
        if (section === "abilities") {
            const m = t.match(new RegExp(`^(${ABILITY_RX})\\s+(\\d+)\\s*(.*)$`, "i"));
            if (m) abilities.push(`${m[1]} ${m[2]}${m[3] && !/^[—–-]$/.test(m[3].trim()) ? ` (${m[3].trim()})` : ""}`);
            else if (abilities.length && !/\d+D/.test(t)) abilities[abilities.length - 1] = abilities.at(-1).replace(/\)?$/, (x) => `, ${t}${x}`);
            continue;
        }
        if (section === "attributes") {
            if (/^(benefits?|drawbacks?|qualities)\s*:/i.test(t)) out.push(fixCase(t.split(":")[0]) + ":" + t.split(":").slice(1).join(":"));
            else attr.push(t);
            continue;
        }
        // arms & armor
        if (/:\s*AR\s*\d/i.test(t)) {
            armor = t.replace(/❂/g, " ");
            continue;
        }
        if (armor && /^bulk\s*\d/i.test(t)) {
            armor += " " + t.replace(/\(.*\)/, "");
            out.push(fixCase(armor.split(":")[0]) + ":" + armor.split(":").slice(1).join(":"));
            armor = null;
            continue;
        }
        arms.push(n);
    }
    if (armor) out.push(armor);
    out.push(...mergeAttackRows(arms));
    const a = attr.join(" ");
    const both = a.match(/Combat\s+Intrigue\s+(\d+)\s+(\d+)/i);
    const combat = both?.[1] ?? a.match(/Combat\s+(\d+)/i)?.[1];
    const intrigue = both?.[2] ?? a.match(/Intrigue\s+(\d+)/i)?.[1];
    const stats = [];
    if (combat) stats.push(`Combat Defense ${combat}`);
    if (intrigue) stats.push(`Intrigue Defense ${intrigue}`);
    for (const [label, rx] of [["Health", /Health\s+(\d+)/i], ["Composure", /Composure\s+(\d+)/i], ["Destiny Points", /Destiny\s+(\d+)/i]]) {
        const m = a.match(rx);
        if (m) stats.push(`${label} ${m[1]}`);
    }
    return [abilities.join(", "), ...stats, ...out];
}

/**
 * Adventure NPCs: an all-caps "NAME ROLE" header with either compact lines
 * ("Combat 9 / Health 12 ❂ Intrigue 7 / Composure 6") or a boxed Abilities / Attributes / Arms & Armor table.
 */
export function parseNpcBoxes(doc, book) {
    const L = withChapters(doc);
    const abilityRx = new RegExp(`\\b(${ABILITY_RX})\\s+\\d`, "i");
    const out = [];
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        const text = cleanText(l.text);
        if (l.fam === doc.stats.bodyFamily || l.size < doc.stats.bodySize * 1.2 || l.size > doc.stats.bodySize * 1.8) continue;
        if (!/^[A-Z][A-Z'’ ,.\-/()]+$/.test(text) || text.split(" ").length < 2) continue;
        const next = L.slice(i + 1, i + 4).filter((n) => n.col === l.col || l.col === -1);
        const boxed = next.some((n) => /^abilities$/i.test(n.text.replace(/\s+/g, "")));
        if (!boxed && !next.some((n) => abilityRx.test(n.text) && n.size < doc.stats.bodySize)) continue;
        const block = [];
        for (let j = i + 1; j < L.length && j < i + 70; j++) {
            const n = L[j];
            if (n.page > l.page + 1) break;
            if (isRunningHead(n)) continue;
            if (l.col !== -1 && n.col !== l.col && n.col !== -1) continue;
            if (n.size >= doc.stats.bodySize * 1.2 && n.fam !== doc.stats.bodyFamily) break;
            if (isBody(doc, n) && n.size >= doc.stats.bodySize - 0.2 && !/❂|\d+D\b/.test(n.text)) {
                if (block.length) break;
                continue;
            }
            block.push(n);
        }
        if (!block.some((b) => abilityRx.test(b.text))) continue;
        // name: a nearby heading that starts the header, else the first words
        const words = text.split(" ");
        const near = L.slice(Math.max(0, i - 25), i).filter((h) => isEntryHeading(doc, h, 1.4, 2.4)).reverse();
        const head = near.find((h) => text.toUpperCase().startsWith(cleanText(h.text).toUpperCase() + " "));
        let take = head ? cleanText(head.text).split(" ").length : NAME_PREFIX.has(words[0]) && words[2] !== "HOUSE" ? 3 : 2;
        if (!head && (words[1] === "AND" || /,$/.test(words[1]) || /,$/.test(words[2] ?? ""))) take = words.length - 1; // "WORT AND COLE BANDITS"
        else if (!head && words[1] === "THE") take = 3;
        const name = fixCase(words.slice(0, take).join(" "));
        const role = fixCase(words.slice(take).join(" "));
        const lines = boxed ? boxLines(block) : mergeAttackRows(block).flatMap((t) => t.split(/\s*❂\s*/)).map((t) => t
            .replace(/^Combat\s+(\d+)\s*\/\s*Health\s+(\d+)$/i, "Combat Defense $1\nHealth $2")
            .replace(/^Intrigue\s+(\d+)\s*\/\s*Composure\s+(\d+)$/i, "Intrigue Defense $1\nComposure $2"));
        // description: the body paragraphs that follow the box, up to the next heading
        const desc = [];
        for (let j = i + block.length + 1; j < L.length && desc.length < 40; j++) {
            const n = L[j];
            if (isRunningHead(n)) continue;
            if (n.size >= doc.stats.bodySize * 1.2 && n.fam !== doc.stats.bodyFamily) break;
            if (l.col !== -1 && n.col !== l.col && n.page === l.page) continue;
            if (isBody(doc, n) && !block.includes(n)) desc.push(n);
        }
        out.push({kind: "npc", name, role, text: [name, role, ...lines].filter(Boolean).join("\n"), description: desc.length ? paragraphs(doc, desc) : "",
            page: l.printed, source: pageRef(book, l), chapter: l.chapterInfo?.title ?? ""});
    }
    return dedupe(out);
}

/** Stat block text -> actor data using the system's stat block parser, with SIFRP armor lines read. */
export function statBlockActor(entry) {
    const {actor, warnings} = parseStatBlock(entry.text, {type: "npc", source: entry.source});
    if (!actor) return {actor, warnings};
    const armorLine = entry.text.split("\n").find((t) => /:\s*AR\s*\d/i.test(t));
    if (armorLine) {
        const m = armorLine.match(/^(.*?):\s*AR\s*(\d+)\s*,?\s*AP\s*([–−-]?\d+)\s*,?\s*Bulk\s*(\d+)/i);
        actor.items = actor.items.filter((it) => it.type !== "armor");
        if (m) {
            actor.items.push({name: cleanText(m[1]), type: "armor", system: {description: "", rating: Number(m[2]), penalty: Number(m[3].replace(/[–−]/, "-")), bulk: Number(m[4]),
                qualities: [], equipped: 1, weight: 0, quantity: 1, cost: ""}});
        }
    }
    const move = entry.text.match(/Movement:?\s*(\d+)/i);
    if (move) actor.flags.chroniclesystem.statBlock.movement = Number(move[1]);
    if (entry.description) actor.system.npcNotes = entry.description + (actor.system.npcNotes ? `\n${actor.system.npcNotes}` : "");
    actor.system.npcKind = /\bCunning 1\b/.test(entry.text) && !/\b(Status|Persuasion|Deception|Language)\s+\d/.test(entry.text) ? "animal" : "npc";
    if (entry.role) actor.system.npcNotes = `<p><em>${escapeHtml(entry.role)}</em></p>` + (actor.system.npcNotes ?? "");
    return {actor, warnings};
}

/* -------------------------------------------------------------- chapters */

/** Each chapter as a journal: one page per major heading, sub-headings inside. */
export function parseChapters(doc, book) {
    const L = withChapters(doc);
    const chapters = new Map();
    for (const l of L) {
        const ch = l.chapterInfo;
        if (!ch) continue;
        const key = `${ch.number}`;
        if (!chapters.has(key)) chapters.set(key, {number: ch.number, title: ch.title, lines: []});
        if (l.y < 30 && /^CHAPTER\s+\d+/i.test(l.text)) continue;
        chapters.get(key).lines.push(l);
    }
    const out = [];
    for (const ch of chapters.values()) {
        const pages = [];
        let cur = {name: ch.title, lines: [], page: ch.lines[0]?.printed};
        const isTitle = (l, f) => l.size >= doc.stats.bodySize * f && l.fam !== doc.stats.bodyFamily && /[A-Za-z]{3}/.test(l.text) && !/CHAPTER/i.test(l.text);
        for (const l of ch.lines) {
            if (isTitle(l, 3.5)) {
                if (cur.title && !cur.lines.length) {
                    cur.name = `${cur.name} ${fixCase(cleanText(l.text))}`.replace(/\s+/g, " "); // title set on two lines
                    continue;
                }
                if (cur.lines.some((x) => isBody(doc, x))) pages.push(cur);
                else if (pages.length && !cur.title) pages.at(-1).lines.push(...cur.lines);
                cur = {name: fixCase(cleanText(l.text)), lines: [], page: l.printed, title: true};
                continue;
            }
            cur.lines.push(l);
        }
        if (cur.lines.some((x) => isBody(doc, x))) pages.push(cur);
        // sections (headings too large for linesToHtml) become <h2>
        const render = (lines) => {
            const parts = [];
            let run = [];
            const flush = () => {
                if (run.length) parts.push(linesToHtml(run, doc.stats));
                run = [];
            };
            for (const l of lines) {
                if (isTitle(l, 2.2)) {
                    flush();
                    parts.push(`<h2>${escapeHtml(fixCase(cleanText(l.text)))}</h2>`);
                } else run.push(l);
            }
            flush();
            return parts.filter(Boolean).join("\n");
        };
        out.push({kind: "journal", name: `Chapter ${ch.number}: ${ch.title}`, number: ch.number, page: ch.lines[0]?.printed,
            source: `${book.short} p. ${ch.lines[0]?.printed}`,
            pages: pages.map((p) => ({name: p.name, page: p.page, html: render(p.lines)})).filter((p) => p.html)});
    }
    return out.sort((a, b) => a.number - b.number);
}

/* ------------------------------------------------------------------ book */

export const KINDS = ["benefit", "drawback", "weapon", "armor", "equipment", "poison", "npc", "journal"];

/**
 * Read everything a book offers.
 * @param {object} doc   layout.buildDocument() result
 * @param {object} book  identifyBook() result
 * @param {{kinds?: string[]}} [options]
 */
export function parseBook(doc, book, {kinds = KINDS} = {}) {
    const want = new Set(kinds);
    const costs = parseCostTables(doc);
    const out = [];
    if (want.has("benefit") || want.has("drawback")) out.push(...parseQualities(doc, book).filter((e) => want.has(e.kind)));
    const weapons = want.has("weapon") || want.has("equipment") ? parseWeapons(doc, book, costs) : [];
    const armor = want.has("armor") || want.has("equipment") ? parseArmor(doc, book, costs) : [];
    if (want.has("weapon")) out.push(...weapons);
    if (want.has("armor")) out.push(...armor);
    const poisons = want.has("poison") || want.has("equipment") ? parsePoisons(doc, book) : [];
    if (want.has("poison")) out.push(...poisons);
    if (want.has("equipment")) {
        const exclude = new Set([...weapons, ...armor, ...poisons].map((e) => nameKey(e.name)));
        out.push(...parseEquipment(doc, book, {exclude}));
    }
    if (want.has("npc")) out.push(...dedupe([...parseStatBlocks(doc, book), ...parseNpcBoxes(doc, book)]));
    if (want.has("journal")) out.push(...parseChapters(doc, book));
    return out;
}
