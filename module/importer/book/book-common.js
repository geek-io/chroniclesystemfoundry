/**
 * Helpers shared by the book parsers: small-caps repair, name keys, chapters and running heads.
 * Pure ES module: no Foundry globals.
 */
import {cleanText, fixSmallCaps, linesToHtml} from "./layout.js";
import {ABILITIES} from "../parsers.js";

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
export function oddCase(w) {
    return /[a-z][A-Z]/.test(w) || /^[a-z]+[A-Z]/.test(w);
}

/** Drop small-caps sub-headings that share a line with table cells ("BludGeonS Dirk 1 lb. 20 ss"). */
export function stripSmallCaps(text) {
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

export function dehyphen(t) {
    return cleanText(String(t).replace(/(\w)- (\w)/g, (m, a, b) => (/[a-z]/.test(b) ? a + b : `${a}-${b}`)));
}

export const ABILITY_RX = ABILITIES.join("|");
export const pageRef = (book, line) => `${book.short} p. ${line.printed ?? line.page}`;
export const isBody = (doc, l) => l.fam === doc.stats.bodyFamily && Math.abs(l.size - doc.stats.bodySize) < 0.6;
export const isEntryHeading = (doc, l, lo = 1.3, hi = 2.05) => l.size >= doc.stats.bodySize * lo && l.size <= doc.stats.bodySize * hi
    && l.fam !== doc.stats.bodyFamily && l.text.length < 70 && /[A-Za-z]{2}/.test(l.text);
export const isChapterHeading = (doc, l) => l.size >= doc.stats.bodySize * 2.8;

/** "CHAPTER 7: EQUIPMENT", "CHAPTER5: THE NORTH" -> {number, title}. */
function chapterHead(text) {
    const m = partTitle(text).match(/^CHAPTER\s*(\d+)\s*:\s*(.+)$/i);
    return m ? {number: Number(m[1]), title: fixCase(fixSmallCaps(partTitle(m[2])))} : null;
}

/** Per-copy purchase stamps ("Name (Order #123)") printed in the margins: never content. */
const STAMP = /\(?order\s*#\s*\d+\)?|permission is granted|personal use only/i;

/** A running title without its page number, and with spaces lost in tight capitals put back. */
function partTitle(text) {
    return cleanText(text).replace(/^\d+\s+|\s+\d+$/g, "").replace(/'S(?=[A-Z]{3})/g, "'S ").replace(/^THE(?=[A-Z]{5})/, "THE ").replace(/^z\s+(?=chapter|appendix)|\s*z$/gi, "").replace(/\s*:$/, "");
}

const edgeKey = (t) => cleanText(t).toLowerCase().replace(/[^a-z]+/g, "");

/**
 * Mark running heads and page numbers (`line.running`) and find each page's chapter. A running head is a
 * line in the top or bottom margin that repeats on three or more pages. Books that print "CHAPTER n: TITLE"
 * give numbered chapters; books that print only the part title give numbered parts in page order. Books
 * without running heads are treated as one part.
 */
function chapterIndex(doc) {
    const counts = new Map();
    const inMargin = (p, l) => l.y < Math.max(30, p.h * 0.05) || l.y > p.h * 0.94;
    const count = (t) => counts.set(edgeKey(t), (counts.get(edgeKey(t)) ?? 0) + 1);
    for (const p of doc.pages) {
        for (const l of p.lines) if (inMargin(p, l)) count(l.text);
        for (const t of p.margins ?? []) count(t);
    }
    const titleKey = edgeKey(doc.title ?? "");
    const heads = doc.pages.map((p) => {
        let head = null;
        // headers and footers the layout engine already set aside, then lines still in the margins
        for (const l of [...(p.margins ?? []).map((text) => ({text})), ...p.lines.filter((x) => inMargin(p, x))]) {
            const key = edgeKey(l.text);
            const chap = chapterHead(l.text);
            if (STAMP.test(l.text)) {
                l.running = true;
                continue;
            }
            if (!key || chap || counts.get(key) >= 3) l.running = true;
            if (chap) head = chap;
            else if (key.length > 3 && !/[❍❏]|sprint|yards/i.test(l.text) && counts.get(key) >= 3 && key !== titleKey && !titleKey.includes(key)) head ??= {number: null, title: fixCase(fixSmallCaps(partTitle(l.text)))};
        }
        return head;
    });
    let part = 0;
    const parts = new Map();
    for (const h of heads) if (h && h.number === null) h.number = parts.get(h.title) ?? (parts.set(h.title, ++part), part), h.part = true;
    const out = new Map();
    let cur = heads.some(Boolean) ? null : {number: 1, title: "Contents", whole: true};
    for (let i = 0; i < doc.pages.length; i++) {
        const opener = doc.pages[i].lines.some((l) => l.size >= doc.stats.bodySize * 4 && /CHAPTER|PART|INTRODUCTION/i.test(l.text));
        if (opener) cur = heads[i + 1] ?? heads[i + 2] ?? cur;
        else if (heads[i]) cur = heads[i];
        out.set(doc.pages[i].n, cur);
    }
    return out;
}

/** Lines in reading order with the chapter they belong to. */
export function withChapters(doc) {
    if (doc.chaptered) return doc.lines;
    doc.chaptered = true;
    const idx = chapterIndex(doc);
    for (const l of doc.lines) l.chapterInfo = idx.get(l.page) ?? null;
    return doc.lines;
}

export const isFlavor = (doc, l) => l.fam !== doc.stats.bodyFamily && !l.bold && l.size > doc.stats.bodySize * 1.05 && l.size < doc.stats.bodySize * 1.4;
export const isRunningHead = (l) => !!l.running || (l.y < 30 && /^CHAPTER\s*\d+/i.test(l.text));
export const chapterIs = (l, rx) => rx.test(l.chapterInfo?.title ?? "");

export function paragraphs(doc, lines) {
    return linesToHtml(lines, doc.stats);
}

export function dedupe(entries) {
    const seen = new Map();
    for (const e of entries) {
        const k = `${e.kind}|${nameKey(e.name)}`;
        const prev = seen.get(k);
        if (!prev || (e.description?.length ?? 0) > (prev.description?.length ?? 0)) seen.set(k, e);
    }
    return [...seen.values()];
}
