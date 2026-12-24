/**
 * Chronicle System book reader: finds rules content in a laid-out Green Ronin book (layout.buildDocument)
 * and returns plain entries. The table parsers here were tuned on A Song of Ice and Fire Roleplaying; stat
 * blocks (stat-blocks.js), qualities, houses and sorcery (patterns.js) go by wording, so any book in the
 * line reads the same way.
 *
 * Pure ES module: no Foundry globals, so it runs in Node for testing.
 *
 * Entry kinds: see KINDS.
 */
import {cleanText, escapeHtml, linesToHtml, slugify} from "./layout.js";
import {parseStatBlock} from "../parsers.js";
import {
    chapterIs, dedupe, dehyphen, fixCase, isBody, isChapterHeading, isEntryHeading, isFlavor, isRunningHead, nameKey, oddCase, pageRef,
    paragraphs, stripSmallCaps, withChapters
} from "./book-common.js";

import {findStatBlocks} from "./stat-blocks.js";
import {findSheets} from "./sheets.js";
import {findDomainDrawbacks, findGear, findHoldings, findVenoms} from "./holdings.js";
import {addMissing, findArts, findHouses, findQualities, findWorks} from "./patterns.js";

export {fixCase, nameKey};

/* ------------------------------------------------------------------ books */

export const BOOKS = [
    {key: "cs-woodland-creatures", title: "Woodland Creatures", short: "Woodland Creatures", test: /woodland creatures/i},
    {key: "cs-desert-threats", title: "Desert Threats", short: "Desert Threats", test: /desert threats/i},
    {key: "cs-alpingast", title: "Mountain Terrors: Alpingast", short: "Alpingast", test: /alpingast/i},
    {key: "cs-mountain-terrors", title: "Mountain Terrors", short: "Mountain Terrors", test: /mountain terrors/i},
    {key: "cs-great-white-shark", title: "Coastal Creatures: Great White Shark", short: "Great White Shark", test: /great white shark/i},
    {key: "cs-spark-to-powder", title: "Spark to Powder", short: "Spark to Powder", test: /spark to powder/i},
    {key: "cs-out-of-strife", title: "Out of Strife, Prosperity", short: "Out of Strife", test: /out of strife/i},
    {key: "sifrp-campaign-guide", title: "SIFRP Campaign Guide", short: "Campaign Guide", test: /campaign guide/i},
    {key: "sifrp-wedding-knight", title: "Wedding Knight", short: "Wedding Knight", test: /wedding knight/i},
    {key: "sifrp-dragons-hoard", title: "Dragon's Hoard", short: "Dragon's Hoard", test: /dragon['’]?s hoard/i},
    {key: "sifrp-peril", title: "Peril at King's Landing", short: "Peril at King's Landing", test: /peril at king/i},
    {key: "sifrp-chronicle-of-sorcery", title: "Chronicle of Sorcery", short: "Chronicle of Sorcery", test: /chronicle of sorcery/i},
    {key: "sifrp-quickstart", title: "SIFRP Quickstart", short: "SIFRP Quickstart", test: /quick ?-?start/i},
    {key: "sifrp-nights-watch", title: "Night's Watch", short: "Night's Watch", test: /night['’]?s watch/i},
    {key: "sword-chronicle", title: "Sword Chronicle", short: "Sword Chronicle", test: /sword[ -]?chronicle/i},
    {key: "agot-d20", title: "A Game of Thrones (d20)", short: "AGoT d20", test: /^\s*thrones\b|game of thrones.*d20|d20.*game of thrones/i},
    {key: "sifrp-core", title: "SIFRP Core Rulebook", short: "SIFRP", test: /game of thrones edition|song of ice (and|&) fire role/i}
];

/** Recognise a book from its PDF title or file name; unknown books get a key made from the title. */
export function identifyBook(title = "", fileName = "") {
    const hay = `${title} ${fileName}`.replace(/_+/g, " ");
    const known = BOOKS.find((b) => b.test.test(hay));
    if (known) return {key: known.key, title: known.title, short: known.short};
    const t = cleanText(title || fileName.replace(/\.(pdf|json)$/i, "").replace(/[_-]+/g, " ")) || "Imported Book";
    return {key: slugify(t).slice(0, 40) || "book", title: t, short: t};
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

const COST_RX = /([A-Z][A-Za-z'’ ,()/\-]*?)\s+((?:\d+(?:-\d+\/\d+)?|\d+-\d\/\d)\s*lbs?\.)\s+((?:[\d,]+(?:–[\d,]+)?)\s*(?:ss|cp|gd|sd|gp|sp)\*?|—)/g;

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
        const titled = page.lines.some((l) => /table\s*\d+[–-]\d+:\s*armou?r\b/i.test(l.text) && !/barding|costs/i.test(l.text));
        const rowsHere = page.lines.map((l) => cleanText(l.text).match(ARMOR_ROW)?.[1]).filter(Boolean);
        if (!titled && !(rowsHere.length >= 6 && rowsHere.filter((n) => /mail|plate|leather|scale|padded|robes/i.test(n)).length >= 3)) continue;
        for (const l of page.lines) {
            const m = cleanText(l.text).match(ARMOR_ROW);
            if (!m || l.size > doc.stats.bodySize + 0.1) continue;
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
    if ([...out.values()].filter((e) => e.cost).length < 10) looseGoods(doc, book, exclude, out);
    return [...out.values()];
}

/** Price lists in any layout: rows of "Name [weight] price", one or more pairs to a line, under a heading. */
function looseGoods(doc, book, exclude, out) {
    const PAIR = /([A-Z][A-Za-z'’ ,()\/\-]*?(?:\([^)]*\))?)(?:,\s*1)?\s+(?:([\d/–-]+\s*lbs?\.?)\s+)?([\d,]+(?:\s*[–-]\s*[\d,]+)?\s*(?:cp|ss|sd|gd|gp|sp))(?=\s|$)/g;
    for (const page of doc.pages) {
        const rows = page.lines.filter((l) => l.size <= doc.stats.bodySize + 0.1 && /\d\s*(?:cp|ss|sd|gd|gp|sp)$/.test(cleanText(l.text)) && l.text.length < 90);
        if (rows.length < 5) continue;
        for (const l of rows) {
            const head = page.lines.filter((h) => h.col === l.col && h.y < l.y && h.size >= doc.stats.bodySize * 1.5).at(-1);
            const category = head ? fixCase(cleanText(head.text)).replace(/^Table [\d–-]+:\s*/i, "").replace(/ Costs?$/i, "") : "Goods & Services";
            if (/weapon|armou?r|poison|coin/i.test(category) && !/barding/i.test(category)) continue;
            for (const m of cleanText(l.text).matchAll(PAIR)) {
                const name = /barding/i.test(category) ? `Barding, ${m[1].trim()}` : m[1].trim().replace(/[\s,]+$/, "");
                const key = nameKey(name);
                if (name.length < 3 || name.length > 45 || exclude.has(key) || /^(a|an|the|for|of) /i.test(name)) continue;
                const prev = out.get(key) ?? [...out.values()].find((e) => !e.cost && nameKey(e.name).split(" ")[0] === key.split(" ")[0]);
                if (prev) {
                    prev.cost ||= m[3];
                    prev.weight ||= m[2] ?? "";
                    continue;
                }
                out.set(key, {kind: "equipment", name, category, cost: m[3], weight: m[2] ?? "", description: "", page: l.printed, source: `${book.short} p. ${l.printed}`});
            }
        }
    }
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
        if (!page.lines.some((l) => /table\s*\d+[–-]\d+:\s*poisons/i.test(l.text) || (/^poisons$/i.test(l.text) && l.size > doc.stats.bodySize * 1.5))) continue;
        for (const l of page.lines) {
            for (const m of cleanText(l.text).matchAll(/([A-Z][A-Za-z'’ ,0-9]+?)\s+((?:[\d,]+(?:–[\d,]+)?)\s*(?:cp|ss|gd|sd|gp|sp)|—)/g)) {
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
        if (!chapterIs(l, /equipment|poison/i) && !/virulen/i.test(L.slice(i + 1, i + 6).map((n) => n.text).join(" ")) && !(active.length && l.page === active[0].lastPage)) {
            finish();
            continue;
        }
        if (isEntryHeading(doc, l, 1.5, 2.1) || (!isBody(doc, l) && new RegExp(`\\s${DELIVERY}$`, "i").test(l.text) && /^[A-Z][A-Z ,'’()-]+$/.test(l.text))) {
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

/** Stat block text -> actor data using the system's stat block parser, with SIFRP armor lines read. */
export function statBlockActor(entry) {
    const {actor, warnings} = parseStatBlock(entry.text, {type: entry.kind === "pc" ? "character" : "npc", source: entry.source});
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
    for (const it of actor.items) it.name = it.name.replace(/(?<=[a-z]['’])S\b/g, "s");
    if (entry.kind === "pc") return {actor: playerCharacter(actor, entry), warnings};
    if (entry.description) actor.system.npcNotes = entry.description + (actor.system.npcNotes ? `\n${actor.system.npcNotes}` : "");
    actor.system.npcKind = /\bCunning 1\b/.test(entry.text) && !/\b(Status|Persuasion|Deception|Language)\s+\d/.test(entry.text) ? "animal" : "npc";
    if (entry.role) actor.system.npcNotes = `<p><em>${escapeHtml(entry.role)}</em></p>` + (actor.system.npcNotes ?? "").replace(`<p>${escapeHtml(entry.role)}</p>`, "");
    return {actor, warnings};
}

/** Poisons with a page of their own, and venoms in a box beside a creature. */
function readPoisons(doc, book) {
    const listed = parsePoisons(doc, book);
    return addMissing(addMissing(listed.filter((e) => e.effects), findVenoms(doc, book)), listed);
}

/** Move what a character sheet says into the fields a player character has. */
function playerCharacter(actor, entry) {
    const s = actor.system;
    const d = entry.details ?? {};
    const text = (t) => String(t).split(/\n+/).map((p) => `<p>${escapeHtml(p)}</p>`).join("");
    const age = {youth: 10, adolescent: 15, "young adult": 20, adult: 30, "middle-aged": 45, old: 60, venerable: 80}[entry.role?.match(/youth|adolescent|young adult|middle-aged|adult|old|venerable/i)?.[0].toLowerCase()];
    delete s.npcNotes;
    delete s.npcKind;
    s.age = Number(String(d.age ?? "").match(/\d+/)?.[0]) || age || s.age || 0;
    for (const k of ["gender", "house", "height", "weight", "eyeColor", "hairColor"]) if (d[k]) s[k] = d[k];
    for (const k of ["mannerisms", "distinguishingFeatures", "allies", "enemies", "oaths", "heraldry", "portrait", "motto"]) if (d[k]) s[k] = text(d[k]);
    s.personalHistory = [entry.role && `<p><em>${escapeHtml(entry.role)}</em></p>`, entry.description, d.retainers && `<p><strong>Retainers:</strong> ${escapeHtml(d.retainers)}</p>`,
        `<p><em>${escapeHtml(entry.source)}</em></p>`].filter(Boolean).join("\n");
    const coins = entry.text.match(/^Equipment: .*$/m)?.[0] ?? "";
    const purse = (rx) => Number(coins.match(rx)?.[1]?.replace(",", "") ?? 0);
    // carried weapons, armor and coins have places of their own
    const placed = new Set(actor.items.filter((i) => i.type === "weapon" || i.type === "armor").map((i) => i.name.toLowerCase()));
    actor.items = actor.items.filter((i) => i.type !== "equipment" || !(placed.has(i.name.toLowerCase()) || /^[\d,]+ (gold|silver|copper)/i.test(i.name)));
    s.coins = {coppers: purse(/([\d,]+) copper/i), silvers: purse(/([\d,]+) silver/i), golds: purse(/([\d,]+) gold/i)};
    return actor;
}

/* -------------------------------------------------------------- chapters */

/**
 * Each chapter (or part) as a journal: one page per major heading, sub-headings inside. Books differ in how
 * large their section titles are, so the page break size steps down until a long chapter divides sensibly.
 */
export function parseChapters(doc, book) {
    const L = withChapters(doc);
    const chapters = new Map();
    for (const l of L) {
        const ch = l.chapterInfo;
        if (!ch || isRunningHead(l) || /\.{5,}/.test(l.text)) continue;
        const key = ch.part ? ch.title : `${ch.number}`;
        if (!chapters.has(key)) chapters.set(key, {...ch, lines: []});
        chapters.get(key).lines.push(l);
    }
    const isTitle = (l, f) => l.size >= doc.stats.bodySize * f && (l.fam !== doc.stats.bodyFamily || l.bold) && !/^JSL/i.test(l.fam) && /[A-Za-z]{3}/.test(l.text) &&
        l.text.length < 80 && !/CHAPTER/i.test(l.text);
    const divide = (ch, factor) => {
        const pages = [];
        let cur = {name: ch.whole ? book.title : ch.title, lines: [], page: ch.lines[0]?.printed};
        for (const l of ch.lines) {
            if (isTitle(l, factor)) {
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
        return pages;
    };
    // section headings too large for linesToHtml become <h2>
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
    const out = [];
    for (const ch of chapters.values()) {
        let pages = divide(ch, 3.5);
        for (const factor of [2.6, 2.1, 1.7]) {
            if (pages.length >= 3 || ch.lines.length < 350 * pages.length) break;
            pages = divide(ch, factor);
        }
        const name = ch.whole ? book.title : ch.part ? ch.title : `Chapter ${ch.number}: ${ch.title}`;
        const rendered = pages.map((p) => ({name: p.name.slice(0, 120), page: p.page, html: render(p.lines)})).filter((p) => p.html);
        if (rendered.length) out.push({kind: "journal", name, page: ch.lines[0]?.printed, source: `${book.short} p. ${ch.lines[0]?.printed}`, pages: rendered});
    }
    return out;
}

/* ---------------------------------------------------------------- report */

/**
 * What the reader could not use, so nobody has to guess: pages without a text layer, pages that hold stat
 * blocks or poisons no entry came from, and books written for other rules.
 * @returns {{scanned: number[], missed: {page: number, what: string}[], otherRules: boolean}}
 */
export function bookReport(doc, entries) {
    const count = (rx) => doc.lines.reduce((n, l) => n + (rx.test(l.text) ? 1 : 0), 0);
    const d20 = count(/\b(Hit Dice|hit points?|Armor Class|Fort(itude)? sav|Will sav|Reflex sav|base attack|DC \d+|feats?\b)/i);
    const ours = count(/\b(Intrigue Defense|Combat Defense|Composure|bonus dice|test dice|degrees? of success|Destiny Points?|Animal Handling \d)/i);
    const have = (kind) => new Set(entries.filter((e) => e.kind === kind).map((e) => e.page));
    const npc = new Set([...have("npc"), ...have("pc")]);
    const poison = have("poison");
    const missed = [];
    const scanned = [];
    for (const p of doc.pages) {
        if (!p.lines.some((l) => /[A-Za-z]{3}/.test(l.text))) scanned.push(p.n);
        const text = p.lines.map((l) => l.text).filter((t) => t.length < 90);
        const near = (set) => set.has(p.printed) || set.has(p.printed - 1);
        const stats = text.filter((t) => /\bHealth\s+\d+|\bComposure\s+\d+|(Combat|Intrigue) Defense\s+\d+/i.test(t) && t.split(" ").length < 12).length;
        if (stats >= 2 && !near(npc)) missed.push({page: p.printed, what: "npc"});
        if (text.some((t) => /^virulence\s*:/i.test(t)) && !near(poison)) missed.push({page: p.printed, what: "poison"});
    }
    return {scanned, missed, blankSheets: doc.blankSheets ?? 0, otherRules: d20 > 60 && d20 > ours * 3};
}

/* ------------------------------------------------------------------ book */

export const KINDS = ["benefit", "drawback", "weapon", "armor", "equipment", "poison", "work", "art", "holding", "pc", "npc", "house", "journal"];

/**
 * Read everything a book offers.
 * @param {object} doc   layout.buildDocument() result
 * @param {object} book  identifyBook() result
 * @param {{kinds?: string[]}} [options]
 */
export function parseBook(doc, book, {kinds = KINDS} = {}) {
    withChapters(doc);
    // a book written for other rules (the d20 "A Game of Thrones") has nothing to convert: keep its text only
    const want = new Set(bookReport(doc, []).otherRules ? kinds.filter((k) => k === "journal" || k === "house") : kinds);
    const costs = parseCostTables(doc);
    const out = [];
    if (want.has("benefit") || want.has("drawback")) out.push(...addMissing(parseQualities(doc, book), findQualities(doc, book)).filter((e) => want.has(e.kind)));
    const gear = findGear(doc, book);
    const gearOf = (kind) => gear.filter((e) => e.kind === kind);
    const weapons = want.has("weapon") || want.has("equipment") ? addMissing(parseWeapons(doc, book, costs), gearOf("weapon")) : [];
    const armor = want.has("armor") || want.has("equipment") ? addMissing(parseArmor(doc, book, costs), gearOf("armor")) : [];
    if (want.has("holding")) out.push(...addMissing(findHoldings(doc, book), [...findDomainDrawbacks(doc, book), ...gearOf("holding")]));
    if (want.has("weapon")) out.push(...weapons);
    if (want.has("armor")) out.push(...armor);
    const poisons = want.has("poison") || want.has("equipment") ? readPoisons(doc, book) : [];
    if (want.has("poison")) out.push(...poisons);
    if (want.has("equipment")) {
        const exclude = new Set([...weapons, ...armor, ...poisons].map((e) => nameKey(e.name)));
        // tables already read cell by cell are not read again as lists of goods
        const tables = new Set(gear.map((e) => e.page));
        out.push(...addMissing(gearOf("equipment"), parseEquipment(doc, book, {exclude}).filter((e) => !tables.has(e.page))));
    }
    if (want.has("work") || want.has("art")) {
        const works = findWorks(doc, book);
        if (want.has("work")) out.push(...works);
        if (want.has("art")) out.push(...findArts(doc, book, works));
    }
    if (want.has("house")) out.push(...findHouses(doc, book));
    if (want.has("npc") || want.has("pc")) {
        const sheets = findSheets(doc, book);
        out.push(...[...sheets.entries, ...findStatBlocks(doc, book, sheets.pages)].filter((e) => want.has(e.kind)));
        doc.blankSheets = sheets.blank;
    }
    if (want.has("journal")) out.push(...parseChapters(doc, book));
    return out;
}
