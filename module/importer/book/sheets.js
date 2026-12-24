/**
 * Player character sheets: the pre-made characters printed as sheets, and the official two-page A Song of Ice
 * and Fire Roleplaying character sheet, filled in on screen, printed and flattened, or scanned.
 *
 * Sheets are read by position: every box of the form is a region of the page, and what stands in it is its value.
 *
 * Pure ES module: no Foundry globals.
 */
import {cleanText, escapeHtml, fixSmallCaps} from "./layout.js";
import {dehyphen, fixCase, pageRef, withChapters} from "./book-common.js";
import {abilityText, attackLines, gluedWords} from "./stat-blocks.js";

/** Boxes of the official sheet: page, form field number, meaning, left, top, right, bottom (page 603 x 783). */
export const SHEET_BOXES = [
    [1, 1, "name", 94, 22, 462, 43],
    [1, 2, "age", 94, 46, 139, 67],
    [1, 3, "gender", 214, 46, 273, 68],
    [1, 4, "house", 344, 46, 462, 67],
    [1, 5, "rank:Agility", 22, 111, 66, 135],
    [1, 6, "spec:Agility", 133, 111, 299, 135],
    [1, 7, "rank:Animal Handling", 22, 138, 66, 163],
    [1, 8, "spec:Animal Handling", 133, 137, 299, 164],
    [1, 9, "rank:Athletics", 22, 166, 66, 192],
    [1, 10, "spec:Athletics", 133, 167, 299, 192],
    [1, 11, "rank:Awareness", 21, 196, 66, 222],
    [1, 12, "spec:Awareness", 133, 196, 298, 221],
    [1, 13, "rank:Cunning", 21, 224, 66, 251],
    [1, 14, "spec:Cunning", 133, 224, 298, 250],
    [1, 15, "rank:Deception", 21, 254, 65, 279],
    [1, 16, "spec:Deception", 132, 254, 298, 280],
    [1, 17, "rank:Endurance", 21, 283, 66, 308],
    [1, 18, "spec:Endurance", 133, 283, 298, 308],
    [1, 19, "rank:Fighting", 22, 311, 66, 337],
    [1, 20, "spec:Fighting", 133, 312, 299, 337],
    [1, 21, "rank:Healing", 21, 340, 66, 365],
    [1, 22, "spec:Healing", 132, 341, 298, 365],
    [1, 23, "rank:Language", 20, 369, 65, 394],
    [1, 24, "spec:Language", 132, 369, 582, 394],
    [1, 25, "rank:Knowledge", 304, 111, 349, 135],
    [1, 26, "spec:Knowledge", 416, 112, 582, 134],
    [1, 27, "rank:Marksmanship", 304, 138, 349, 163],
    [1, 28, "spec:Marksmanship", 416, 137, 582, 164],
    [1, 29, "rank:Persuasion", 305, 166, 349, 193],
    [1, 30, "spec:Persuasion", 416, 167, 582, 193],
    [1, 31, "rank:Status", 305, 196, 349, 221],
    [1, 32, "spec:Status", 416, 195, 582, 221],
    [1, 33, "rank:Stealth", 304, 224, 349, 251],
    [1, 34, "spec:Stealth", 416, 224, 582, 250],
    [1, 35, "rank:Survival", 305, 253, 349, 278],
    [1, 36, "spec:Survival", 416, 253, 582, 280],
    [1, 37, "rank:Thievery", 304, 282, 349, 307],
    [1, 38, "spec:Thievery", 416, 282, 582, 307],
    [1, 39, "rank:Warfare", 305, 311, 349, 337],
    [1, 40, "spec:Warfare", 416, 311, 582, 337],
    [1, 41, "rank:Will", 305, 340, 349, 365],
    [1, 42, "spec:Will", 416, 340, 582, 364],
    [1, 43, "qualities", 22, 418, 298, 536],
    [1, 44, "intrigueDefense", 305, 438, 442, 469],
    [1, 45, "combatDefense", 446, 438, 580, 470],
    [1, 46, "composure", 305, 517, 442, 549],
    [1, 47, "health", 446, 517, 580, 549],
    [1, 48, "attack:0", 22, 608, 135, 625],
    [1, 49, "dice:0", 138, 608, 220, 625],
    [1, 50, "damage:0", 223, 608, 442, 625],
    [1, 51, "attack:1", 22, 627, 135, 644],
    [1, 52, "dice:1", 138, 627, 220, 644],
    [1, 53, "damage:1", 223, 627, 442, 644],
    [1, 54, "attack:2", 21, 646, 135, 662],
    [1, 55, "dice:2", 138, 646, 220, 662],
    [1, 56, "damage:2", 223, 646, 442, 662],
    [1, 57, "attack:3", 21, 666, 135, 683],
    [1, 58, "dice:3", 138, 666, 220, 683],
    [1, 59, "damage:3", 223, 666, 442, 683],
    [1, 60, "attack:4", 21, 684, 134, 701],
    [1, 61, "dice:4", 137, 684, 220, 701],
    [1, 62, "damage:4", 223, 684, 442, 701],
    [1, 63, "armor", 446, 589, 582, 654],
    [1, 64, "armorRating", 445, 676, 581, 708],
    [1, 65, "armorPenalty", 446, 730, 581, 762],
    [2, 66, "wound1", 21, 43, 298, 59],
    [2, 67, "wound2", 21, 62, 298, 78],
    [2, 68, "wound3", 21, 81, 298, 97],
    [2, 69, "wound4", 21, 100, 298, 115],
    [2, 70, "equipment", 21, 140, 298, 310],
    [2, 71, "height", 373, 43, 437, 59],
    [2, 72, "weight", 514, 43, 583, 60],
    [2, 73, "eyeColor", 373, 63, 437, 80],
    [2, 74, "hairColor", 514, 63, 582, 80],
    [2, 75, "mannerisms", 306, 100, 583, 133],
    [2, 76, "distinguishingFeatures", 306, 153, 583, 185],
    [2, 77, "retainers", 306, 209, 583, 311],
    [2, 78, "personalHistory", 21, 338, 583, 457],
    [2, 79, "allies", 21, 482, 207, 571],
    [2, 80, "enemies", 209, 482, 394, 572],
    [2, 81, "oaths", 397, 482, 583, 571],
    [2, 82, "heraldry", 21, 596, 206, 760],
    [2, 83, "portrait", 209, 596, 395, 761],
    [2, 84, "motto", 397, 596, 583, 761]
];

const ABILITY_WORDS = "Agility|Handling|Athletics|Awareness|Cunning|Deception|Endurance|Fighting|Healing|Language|Knowledge|Marksmanship|Persuasion|Status|Stealth|Survival|Thievery|Warfare|Will";

/** Rows of words (top to bottom, left to right) inside a region, as line-like objects. */
function regionLines(page, x0, y0, x1, y1) {
    const rows = [];
    for (const w of page.raw.flatMap((r) => r.words).filter((v) => v.x >= x0 && v.x < x1 && v.y >= y0 && v.y < y1).sort((a, b) => a.y - b.y || a.x - b.x)) {
        // small capitals sit a little lower than the capital they follow: compare the feet of the letters
        const foot = w.y + w.size * 0.78;
        const row = rows.find((r) => Math.abs(r.foot - foot) < 3.2);
        if (row) row.words.push(w);
        else rows.push({foot, y: w.y, words: [w]});
    }
    return rows.sort((a, b) => a.foot - b.foot).map((r) => {
        r.words.sort((a, b) => a.x - b.x);
        const line = {page: page.n, col: 0, y: r.y, x0: r.words[0].x, size: Math.max(...r.words.map((w) => w.size)), words: r.words};
        line.text = fixSmallCaps(cleanText(gluedWords(line).map((w) => w.s).join(" ")));
        return line;
    });
}

const textOf = (lines) => dehyphen(lines.map((l) => l.text).join(" "));

/** Where a printed title stands on the page. */
function find(page, rx, {minSize = 0, after = -1, right = false} = {}) {
    for (const r of page.raw) {
        if (r.y <= after) continue;
        // OCR can't tell heading sizes reliably
        const words = gluedWords(r).filter((w) => page.ocr || w.size >= minSize).map((w) => (page.ocr ? {...w, s: w.s.replace(/^\W+|\W+$/g, "")} : w));
        const w = (right ? words.reverse() : words).find((x) => rx.test(x.s));
        if (w) return {x: w.x, x1: w.x1, y: r.y, mid: (w.x + w.x1) / 2};
    }
    return null;
}

function entry(book, page, name, lines, extra = {}) {
    return {kind: "pc", name, role: "", text: [name, ...lines].filter(Boolean).join("\n"), description: "", page: page.printed, source: pageRef(book, {printed: page.printed, page: page.n}), chapter: "", ...extra};
}

/* ----------------------------------------------- pre-made characters, form */

/** "Lord Rhys" and company in the Corebook: a story on the left, boxes on the right and along the bottom. */
function printedForm(page, book) {
    let ab = find(page, /^abilities$/i, {minSize: 14, right: true});
    const qu = find(page, /^qualities$/i, {minSize: 14, after: ab?.y, right: true});
    if (page.ocr && qu && !ab) {
        // the heading was not read: the list starts at the first ability with a rank in the same column
        const row = page.raw.find((r) => r.y < qu.y && r.words.some((w, i) => w.x > page.w * 0.45 && new RegExp(`^(${ABILITY_WORDS})$`, "i").test(w.s) && /^[1-8]$/.test(r.words[i + 1]?.s)));
        if (row) ab = {...qu, y: row.y - 14};
    }
    const wp = find(page, /^weapons$/i, {minSize: 14, after: page.ocr ? page.h * 0.6 : qu?.y});
    const dice = find(page, /^dice$/i, {minSize: 12}) ?? (page.ocr && wp ? {y: wp.y + 26} : null);
    if (!ab || !qu || !dice || !wp) return null;
    const left = 2 * ab.mid - (page.w - 20) - 4;
    const destiny = find(page, /^destiny$/i, {minSize: 12, after: qu.y}) ?? {y: qu.y + 80};
    const damage = (page.ocr ? null : find(page, /^damage$/i, {minSize: 16, after: dice.y + 40})) ?? {y: dice.y + 125};
    const eq = find(page, /^equipment$/i, {minSize: 14, after: qu.y}) ?? {y: wp.y - 86};
    const arm = find(page, /^armor$/i, {minSize: 16, after: wp.y - 4, right: true}) ?? {mid: page.w * 0.85};
    const armLeft = 2 * arm.mid - (page.w - 20) - 2;
    const numbers = (x0, y0, x1, y1) => page.raw.flatMap((r) => r.words).filter((w) => (page.ocr || w.size >= 20) && w.x >= x0 && w.x < x1 && w.y >= y0 && w.y < y1)
        .map((w) => ({x: w.x, y: w.y, v: w.s.replace(/^B(?=-?\d)/, "")})).filter((w) => /^-?\d{1,2}$/.test(w.v));
    const totals = numbers(left, destiny.y + 20, page.w, wp.y);
    const top = totals.filter((t) => t.y < destiny.y + 88).sort((a, b) => a.x - b.x);
    const low = totals.filter((t) => t.y >= destiny.y + 88).sort((a, b) => a.x - b.x);
    const mid = (left + page.w) / 2;
    const side = (list, right) => list.find((t) => (right ? t.x > mid : t.x <= mid))?.v;
    const armorNumbers = numbers(armLeft, dice.y, page.w, page.h).sort((a, b) => a.y - b.y);
    const armorName = textOf(regionLines(page, armLeft, dice.y - 4, page.w, dice.y + 14)).replace(/\s*armou?r$/i, "");
    const quality = textOf(regionLines(page, left, qu.y + 12, page.w, destiny.y - 2));
    const labels = quality.split(/\b(Benefits|Drawbacks)\s*:\s*/i);
    const move = textOf(regionLines(page, armLeft, damage.y + 8, page.w, page.h)).match(/(\d+)\s*yards/i)?.[1];
    const title = page.raw.filter((r) => r.y < 60).flatMap((r) => r.words).filter((w) => w.size > 24);
    const name = title.length && !page.ocr ? fixCase(cleanText(title.map((w) => w.s).join(" "))) : page.ocr ? "Unnamed character" : "";
    if (!name) return null;
    const lines = [
        abilityText(regionLines(page, left, ab.y + 12, page.w, qu.y - 1)),
        side(top, true) && `Combat Defense ${side(top, true)}`, side(top, false) && `Intrigue Defense ${side(top, false)}`,
        side(low, true) && `Health ${side(low, true)}`, side(low, false) && `Composure ${side(low, false)}`, move && `Movement ${move}`,
        armorName && (page.ocr || Number(armorNumbers[0]?.v) > 0) && `${fixCase(armorName)}: AR ${armorNumbers[0]?.v ?? 0} AP ${-Math.abs(Number(armorNumbers[1]?.v ?? 0))} Bulk 0`,
        ...attackLines(regionLines(page, 0, dice.y + 10, armLeft, damage.y - 14))
    ];
    for (let i = 1; i < labels.length; i += 2) if (labels[i + 1]?.trim() && !/^none/i.test(labels[i + 1].trim())) lines.push(`${fixCase(labels[i])}: ${labels[i + 1].trim().replace(/[.,]$/, "")}`);
    const gear = textOf(regionLines(page, 0, eq.y + 24, left, wp.y - 4));
    if (gear) lines.push(`Equipment: ${gear}`);
    const story = [...regionLines(page, 0, 55, page.w, ab.y - 4), ...regionLines(page, 0, ab.y - 4, left, eq.y - 2)].filter((l) => l.size < 13);
    return entry(book, page, name, lines, {description: story.length ? `<p>${escapeHtml(textOf(story))}</p>` : ""});
}

/** The Quickstart's pre-made characters: one column of statistics with "Attack Longsword 3+1B (3 damage)" rows. */
function quickstartForm(page, book) {
    const ab = find(page, /^abilities$/i);
    if (!ab) return null;
    const half = page.w / 2 - 4;
    // the statistics stand in the outer column, which is the right one on even pages
    const [x0, x1] = ab.x < half ? [0, half] : [half, page.w];
    const all = regionLines(page, x0, ab.y + 6, x1, page.h - 40);
    if (page.ocr) for (const l of all) l.text = l.text.replace(/^\W*a?[tr]{1,2}ac?k+\w*\b/i, "attack").replace(/^\W*arrack\w*/i, "attack").replace(/\barmou?r ranking\b/i, "armor rating");
    const at = all.findIndex((l) => /^attributes$/i.test(l.text));
    const qu = all.findIndex((l) => /^qualities$/i.test(l.text));
    if (at < 0 || !all.some((l) => /^attack\b/i.test(l.text))) return null;
    const stats = all.slice(at + 1, qu > at ? qu : undefined);
    const text = textOf(stats);
    const get = (rx) => text.match(rx)?.[1];
    const gear = (text.match(/\bpersonal\s+(.*)$/i)?.[1] ?? "").replace(/\bgear\s+/i, "");
    const attacks = [...text.matchAll(/attack\s+(.+?)\s+(\d+)D?((?:[+-]\d[BD])*)\s*\(\s*(\d+) damage[;,]?\s*([^)]*)\)/gi)]
        .map((m) => `${fixCase(m[1])} ${m[2]}D${m[3].toUpperCase()} ${m[4]} damage${m[5] ? ` ${fixCase(m[5])}` : ""}`);
    const qualities = qu > at ? all.slice(qu + 1).map((l) => l.text.match(/^([a-z][a-z' -]{2,40}(?:\([^)]*\))?):\s+[A-Z]/i)?.[1]).filter((n) => n && !/^destiny/i.test(n)).map((n) => fixCase(n.toLowerCase())) : [];
    const drawbacks = qualities.filter((n) => /^(flaw|bastard|haughty|craven|marked|outcast|poor health|lascivious|naïve|supreme arrogance)/i.test(n));
    const benefits = qualities.filter((n) => !drawbacks.includes(n));
    const armor = gear.match(/^((?:\w+ )?\w+)(?: armou?r)?\s*,/i)?.[1];
    const ar = get(/armou?r rating\s*(\d+)/i);
    const title = page.raw.filter((r) => r.y < 70).flatMap((r) => r.words).filter((w) => w.size > 18);
    const name = page.ocr ? "Unnamed character" : fixCase(cleanText(title.map((w) => w.s).join(" ")));
    if (!name) return null;
    const lines = [
        abilityText(all.slice(0, at)).replace(/\s+\/\s+/g, ", ").replace(/\(:\s*/g, "("), get(/combat defense\s*(\d+)/i) && `Combat Defense ${get(/combat defense\s*(\d+)/i)}`,
        get(/intrigue defense\s*(\d+)/i) && `Intrigue Defense ${get(/intrigue defense\s*(\d+)/i)}`, get(/health\s*(\d+)/i) && `Health ${get(/health\s*(\d+)/i)}`,
        get(/composure\s*(\d+)/i) && `Composure ${get(/composure\s*(\d+)/i)}`, get(/move\s*(\d+)/i) && `Movement ${get(/move\s*(\d+)/i)}`,
        Number(ar) > 0 && `${fixCase(armor ?? "Armor")}: AR ${ar} AP 0 Bulk 0`, ...attacks, benefits.length && `Benefits: ${benefits.join(", ")}`, drawbacks.length && `Drawbacks: ${drawbacks.join(", ")}`, gear && `Equipment: ${gear.replace(/\.$/, "")}`
    ];
    const story = [...regionLines(page, 0, 66, half, x0 ? page.h - 60 : ab.y - 4), ...regionLines(page, half, 66, page.w, x0 ? ab.y - 4 : page.h - 60)].filter((l) => l.size < 11);
    return entry(book, page, name, lines, {description: story.length ? `<p>${escapeHtml(textOf(story))}</p>` : ""});
}

/* -------------------------------------------------------- official sheet */

/** Values of the official sheet's boxes on one page, from form fields or from the words printed inside them. */
function boxValues(page, side) {
    const out = {};
    const [sx, sy] = [page.w / 603, page.h / 783];
    for (const [p, field, key, x0, y0, x1, y1] of SHEET_BOXES) {
        if (p !== side) continue;
        const typed = page.fields?.[`Text${field}`];
        if (typed !== undefined) out[key] = String(typed).trim();
        // OCR boxes are a few points off; the printed titles stand outside the boxes
        else out[key] = regionLines(page, (x0 - 3) * sx, (y0 - 5) * sy, x1 * sx, (y1 - 3) * sy).map((l) => l.text).join(/^(rank|dice|age)/.test(key) ? " " : "\n").trim();
    }
    return out;
}

function sheetSide(page) {
    if (page.fields && "Text43" in page.fields) return 1;
    if (page.fields && "Text78" in page.fields) return 2;
    return sheetText(page.raw.map((r) => gluedWords(r).map((w) => w.s).join(" ")).join(" "));
}

function sheetText(raw) {
    const text = raw.toLowerCase();
    if (/rating/.test(text) && /specialties/.test(text) && /abilit/.test(text) && /injuries|destiny/.test(text) && /armor (rating|penalty)|test dice/.test(text)) return 1;
    if (/personal history/.test(text) && /(allies|enemies|oaths|retainers)/.test(text)) return 2;
    return 0;
}

/** Is a scanned page one side of the official sheet? Its headings are ornamental, so OCR gets only some of them. */
export function looksLikeSheet(text, aspect) {
    if (Math.abs(aspect - 603 / 783) > 0.06) return 0;
    const count = (words) => words.filter((w) => new RegExp(w, "i").test(text)).length;
    // the pre-made characters share the other labels, but not these
    const own = ["awareness . cunning", "agility . athletics", "defensive bonus", "ranks? . ?3", "specialties", "weapon damage$"];
    if (count(own) >= 2) return 1;
    return count(["personal use only", "distinguishing", "mannerisms", "personal history", "allies", "enemies", "oaths", "heraldry", "portrait", "motto", "retainers", "eye color"]) >= 5 ? 2 : 0;
}

function officialSheet(page, next, book) {
    const v = {...boxValues(page, 1), ...(next && sheetSide(next) === 2 ? boxValues(next, 2) : {})};
    const digit = (t) => String(t ?? "").replace(/[Il|]/g, "1").match(/-?\d+/)?.[0];
    const abilities = SHEET_BOXES.filter((b) => b[2].startsWith("rank:")).map((b) => b[2].slice(5)).map((a) => {
        const rank = digit(v[`rank:${a}`]);
        const specs = (v[`spec:${a}`] ?? "").replace(/[()]/g, "").replace(/\b([1-7]) ?[8b]B\b/g, "$1B").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)
            .map((s) => s.replace(/^\+?(\d)\s*[Bb8]?\s+(.+)$/, "$2 $1B").replace(/\s*\+?(\d)\s*[bB]?$/, " $1B"));
        return rank || specs.length ? `${a} ${rank ?? 2}${specs.length ? ` (${specs.join(", ")})` : ""}` : "";
    }).filter(Boolean);
    const ranked = abilities.filter((a) => /^[A-Za-z ]+ \d/.test(a)).length;
    const ranks = SHEET_BOXES.filter((b) => b[2].startsWith("rank:")).map((b) => v[b[2]]).filter(Boolean);
    // a blank sheet, or a page that only mentions the same words: rank boxes hold single numbers and nothing else
    if (!ranked || ((page.ocr || !page.fields) && ranks.filter((r) => /^\W?\d\W?$/.test(r)).length < Math.max(3, ranks.length * 0.6))) return null;
    const attacks = [0, 1, 2, 3, 4].map((i) => {
        const dice = (v[`dice:${i}`] ?? "").replace(/\s+/g, "").match(/^(\d+)D?((?:[+-]\d[BD]?)*)/i);
        const dmg = (v[`damage:${i}`] ?? "").replace(/\n/g, " ");
        if (!v[`attack:${i}`]) return "";
        const n = dmg.match(/\d+/)?.[0];
        const rest = dmg.replace(/^\s*\d+\s*(damage|dmg)?[\s,;]*/i, "");
        return `${v[`attack:${i}`]}${dice ? ` ${dice[1]}D${dice[2].replace(/\d$/, "$&B").toUpperCase()}` : ""}${n ? ` ${n} damage` : ""}${rest ? ` ${rest}` : ""}`;
    });
    const qualities = (v.qualities ?? "").split(/\n|[,;](?![^(]*\))/).map((s) => s.trim().replace(/\.$/, "")).filter(Boolean);
    const benefits = [];
    const drawbacks = [];
    let into = benefits;
    for (let q of qualities) {
        const m = q.match(/^(benefits?|drawbacks?)\s*:?\s*(.*)$/i);
        if (m) {
            into = /^d/i.test(m[1]) ? drawbacks : benefits;
            q = m[2];
        }
        if (q) (/^flaw\b/i.test(q) ? drawbacks : into).push(q);
    }
    const oneLine = (t) => (t ?? "").replace(/\s*\n\s*/g, ", ").replace(/,\s*,/g, ",");
    const name = v.name?.replace(/\s*\n\s*/g, " ") || "Unnamed character";
    const total = (label, key) => digit(v[key]) && `${label} ${digit(v[key])}`;
    const boxes = page.fields ? Object.entries(page.fields).filter(([k, x]) => /^Check Box[1-8]$/.test(k) && x && x !== "Off").length : 0;
    return entry(book, page, name, [
        abilities.join(", "), total("Combat Defense", "combatDefense"), total("Intrigue Defense", "intrigueDefense"), total("Health", "health"), total("Composure", "composure"),
        boxes && `Destiny Points ${boxes}`,
        (v.armor || digit(v.armorRating)) && `${oneLine(v.armor) || "Armor"}: AR ${digit(v.armorRating) ?? 0} AP ${-Math.abs(Number(digit(v.armorPenalty) ?? 0))} Bulk 0`,
        ...attacks, benefits.length && `Benefits: ${benefits.join(", ")}`, drawbacks.length && `Drawbacks: ${drawbacks.join(", ")}`, v.equipment && `Equipment: ${oneLine(v.equipment)}`
    ], {
        details: Object.fromEntries(["age", "gender", "house", "height", "weight", "eyeColor", "hairColor", "mannerisms", "distinguishingFeatures", "allies", "enemies", "oaths", "heraldry", "portrait", "motto", "retainers"]
            .filter((k) => v[k]).map((k) => [k, k === "weight" ? v[k].replace(/\bIb/, "lb") : v[k]])),
        description: v.personalHistory ? v.personalHistory.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p.replace(/\n/g, " "))}</p>`).join("\n") : ""
    });
}

/** A file that is a character sheet, not a book. Its PDF title can still be that of the Corebook it came from. */
export const isSheetFile = (doc) => doc.pages.length <= 4 && doc.pages.some((p) => sheetSide(p) > 0);

/** Every character sheet in the document. `pages` lists the PDF pages they fill, so stat block search can skip them. */
export function findSheets(doc, book) {
    withChapters(doc);
    const entries = [];
    const pages = new Set();
    let blank = 0;
    for (const [i, page] of doc.pages.entries()) {
        const side = sheetSide(page);
        let found = null;
        if (side === 1) {
            found = officialSheet(page, doc.pages[i + 1], book);
            if (!found) blank++;
        } else if (side === 0) {
            const text = page.raw.map((r) => r.text).join("\n");
            const form = page.ocr ? /armor (penalty|rat|rank)/i.test(text) && /^\W*weapons\b/im.test(text) && /injuries|personal use only/i.test(text) : /test dice/i.test(text) && /armor penalty/i.test(text);
            if (form) found = printedForm(page, book);
            else if (find(page, /^abilities$/i) && find(page, /^attributes$/i)) found = quickstartForm(page, book);
        }
        if (side === 2) pages.add(page.n);
        if (found) {
            entries.push(found);
            pages.add(page.n);
        }
    }
    return {entries, pages, blank};
}
