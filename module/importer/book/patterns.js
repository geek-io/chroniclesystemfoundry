/**
 * Content recognised by its wording rather than by one book's fonts: benefits and drawbacks, noble houses,
 * and sorcerous Works and Arts. Used for every book; parsers tuned on a specific layout run first and these
 * add what they missed.
 *
 * Pure ES module: no Foundry globals.
 */
import {cleanText, escapeHtml, fixSmallCaps} from "./layout.js";
import {dedupe, dehyphen, fixCase, isBody, isRunningHead, nameKey, pageRef, paragraphs, withChapters} from "./book-common.js";

const CATEGORY = "(?:Ability|Fate|Heritage|Martial|Social|Sorcerous|Stricture|Ancestry(?:\\s*\\([^)]*\\))?)";
const CATEGORY_RX = new RegExp(`\\s+\\(?(${CATEGORY}(?:\\s*,\\s*${CATEGORY})*)\\)?$`, "i");
const REQUIRES = /^\s*require(?:s|ments?)\b\s*:?\s*/i;

const styleOf = (l) => `${l.fam}|${l.size}|${l.bold ? "b" : ""}`;
const isDisplay = (doc, l) => l.fam !== doc.stats.bodyFamily && !/^JSL/i.test(l.fam);
const roman = (t) => t.replace(/\b(I{1,3}|IV|V)\b/gi, (m) => m.toUpperCase());

/** Lines of prose from `from` until `stop` says so. */
function collectBody(doc, L, from, stop, max = 90) {
    const out = [];
    for (let j = from; j < L.length && out.length < max; j++) {
        const l = L[j];
        if (isRunningHead(l)) continue;
        if (stop(l, j)) break;
        out.push(l);
    }
    return out;
}

/* ------------------------------------------------------ benefits, drawbacks */

/**
 * Benefits and drawbacks in any typography. A heading ending in a quality category ("Night Eyes Ability"),
 * or directly followed by a "Requires" line, sets the look of quality headings for that book; every heading
 * with that look inside a Benefits or Drawbacks section is then an entry.
 */
export function findQualities(doc, book) {
    const L = withChapters(doc);
    const ok = (l) => !isRunningHead(l) && l.text.length < 75 && !(isBody(doc, l) && !l.bold) && !/^table\b|[.!?:]$|\.{4}/i.test(l.text) && /[A-Za-z]{3}/.test(l.text) && !REQUIRES.test(l.text);
    const follows = (i, rx, n) => L.slice(i + 1, i + 1 + n).some((x) => rx.test(x.text));
    const tally = new Map();
    const cand = new Map();
    L.forEach((l, i) => {
        if (!ok(l)) return;
        const cat = CATEGORY_RX.test(fixSmallCaps(l.text));
        const next = L[i + 1];
        if (!next || (!cat && !follows(i, REQUIRES, 3))) return;
        // rows of a summary table look like headings with a category, but no text follows them
        if (cat && next && CATEGORY_RX.test(fixSmallCaps(next.text)) && styleOf(next) === styleOf(l)) return;
        cand.set(l, cat);
        if (cat) tally.set(styleOf(l), (tally.get(styleOf(l)) ?? 0) + 1);
    });
    const styles = new Set([...tally].filter(([, n]) => n >= 2).map(([k]) => k));
    // supplements that leave the category out: titles followed by a line of flavor and a "Requirements" line
    const plainTitles = !styles.size;
    if (plainTitles) {
        const plain = new Map();
        for (const [l] of cand) if (isDisplay(doc, l) && /^JSL/i.test(L[L.indexOf(l) + 1]?.fam ?? "")) plain.set(styleOf(l), (plain.get(styleOf(l)) ?? 0) + 1);
        for (const [k, n] of plain) if (n >= 3) styles.add(k);
    }
    if (!styles.size) return [];
    const inSection = new Set();
    const maxSize = Math.max(...[...styles].map((k) => Number(k.split("|")[1])));

    let section = null;
    const starts = [];
    let chapter = null;
    L.forEach((l, i) => {
        if (l.chapterInfo?.title !== chapter) {
            chapter = l.chapterInfo?.title;
            section = null;
        }
        if (isRunningHead(l) || l.text.length > 60) return;
        const flat = l.text.toLowerCase().replace(/[^a-z]/g, "");
        const bigger = (isDisplay(doc, l) || l.bold) && l.size > maxSize * 1.15;
        if (bigger) {
            // "Desert Terrain / Qualities", "Weapon Qualities": not qualities of a character
            const whole = `${(L[i - 1]?.size === l.size ? L[i - 1].text : "")}${l.text}`.toLowerCase().replace(/[^a-z]/g, "");
            if (/(terrain|weapons?|armou?r|units?|cannon|domain)(qualities|drawbacks|benefits)$/.test(whole)) section = null;
            else if (/drawbacks$/.test(flat)) section = {kind: "drawback", size: l.size};
            else if (/(benefits|qualities)$/.test(flat)) section = {kind: "benefit", size: l.size};
            else if (section && l.size >= section.size - 0.1) section = null;
            return;
        }
        if (!styles.has(styleOf(l)) || !ok(l)) return;
        if (/\b(qualities|benefits|drawbacks|strictures|types)$|:|^(determine|selects?)\b/i.test(l.text) || /^(common|sorcerous|heritage|ability|fate|martial|social)$/i.test(l.text)) return;
        if (plainTitles && !/^JSL/i.test(L[i + 1]?.fam ?? "")) return;
        if (section) inSection.add(styleOf(l));
        if (cand.has(l) || section) starts.push({i, kind: section?.kind ?? "benefit", style: styleOf(l)});
    });
    // a look that never appears under a Benefits or Drawbacks title belongs to something else (actions, spells)
    if (inSection.size || !L.some((l) => l.fam === "OcrBody")) starts.splice(0, starts.length, ...starts.filter((s) => inSection.has(s.style)));

    const startSet = new Set(starts.map((s) => s.i));
    const out = [];
    for (const {i, kind} of starts) {
        const l = L[i];
        const raw = fixSmallCaps(cleanText(l.text));
        const m = raw.match(CATEGORY_RX);
        const lines = collectBody(doc, L, i + 1, (x, j) => startSet.has(j) || (isDisplay(doc, x) && x.size >= l.size - 0.1 && x.size > doc.stats.bodySize * 0.85));
        const flavor = [];
        const body = [];
        let requirements = "";
        let inReq = false;
        let lastReq = null;
        for (const x of lines) {
            const t = fixSmallCaps(x.text);
            if (!requirements && !body.length && REQUIRES.test(t)) {
                requirements = t.replace(REQUIRES, "");
                inReq = styleOf(x);
                lastReq = x;
                continue;
            }
            if (inReq && !body.length && ((lastReq.col === x.col && lastReq.page === x.page && x.y - lastReq.y < x.size * 1.36) || (styleOf(x) === inReq && !isBody(doc, x)))) {
                requirements += ` ${t}`;
                lastReq = x;
                continue;
            }
            inReq = false;
            if (!body.length && /^JSL/i.test(x.fam)) flavor.push(t);
            else if (x.fam === doc.stats.bodyFamily) body.push(x);
        }
        if (!body.length) continue;
        out.push({
            kind, name: roman(fixCase(m ? raw.slice(0, m.index) : raw)), categories: m ? m[1].split(/\s*,\s*/).map(fixCase).join(", ") : "",
            requirements: fixCase(requirements), page: l.printed, source: pageRef(book, l),
            description: [flavor.length ? `<p><em>${escapeHtml(dehyphen(flavor.join(" ")))}</em></p>` : "", paragraphs(doc, body)].filter(Boolean).join("\n")
        });
    }
    return dedupe(out);
}

/* ---------------------------------------------------------------- houses */

const HOUSE_LABEL = /^(ranking|lands?|castles?|seat|arms|motto|words|sworn to|liege|holdings?)\b\s*:?\s*(.*)$/i;

const REALMS = [
    [/iron islands?/i, "The Iron Islands"], [/riverlands?/i, "The Riverlands"], [/vale of arryn|mountains of the moon/i, "The Vale of Arryn"], [/westerlands?/i, "The Westerlands"],
    [/storm ?lands?/i, "The Stormlands"], [/\bdorne\b/i, "Dorne"], [/\bthe reach\b/i, "The Reach"], [/dragonstone|crownlands?|crackclaw point|king'?s ?landing/i, "The Crownlands"], [/\bthe north\b/i, "The North"]
];

/** The realm a house belongs to: the chapter when it covers one realm, else a realm its description names. */
function realmOf(chapter, text) {
    const find = (t) => REALMS.find(([rx]) => rx.test(t))?.[1] ?? "";
    // adventure chapters name a place without being about its houses
    return (/peril|journey|appendix|introduction/i.test(chapter) ? "" : find(chapter)) || find(text);
}

/** Noble houses: a heading, a small table (Ranking, Lands, Castle, Arms, Motto) and a description. */
export function findHouses(doc, book) {
    const L = withChapters(doc);
    const out = [];
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        if (isRunningHead(l) || !isDisplay(doc, l) || l.text.length > 60) continue;
        if (!/^(ranking|lands?|castle|seat|arms)\b/i.test(L[i + 1]?.text ?? "") && !/^(ranking|lands?|castle|arms)\b/i.test(L[i + 2]?.text ?? "")) continue;
        const fields = {};
        const labels = [];
        let j = i + 1;
        for (; j < L.length && j < i + 20; j++) {
            const m = fixSmallCaps(L[j].text).match(HOUSE_LABEL);
            const isLabel = m && L[j].text.length < 95 && (m[1].toLowerCase() in fields === false);
            if (isLabel) {
                labels.push({key: m[1].toLowerCase(), line: L[j], parts: [{y: L[j].y, t: m[2]}]});
                fields[m[1].toLowerCase()] = labels.at(-1);
                continue;
            }
            // a value set over two lines is centred on its label
            const near = [...labels, ...L.slice(j + 1, j + 3).filter((x) => HOUSE_LABEL.test(fixSmallCaps(x.text))).map((x) => ({line: x, pending: true}))]
                .find((x) => x.line.page === L[j].page && x.line.col === L[j].col && Math.abs(x.line.y - L[j].y) < 8);
            if (!near) break;
            if (near.pending) (fields.pending ??= []).push({y: L[j].y, t: L[j].text, line: near.line});
            else near.parts.push({y: L[j].y, t: L[j].text});
        }
        for (const p of fields.pending ?? []) labels.find((x) => x.line === p.line)?.parts.push(p);
        const above = L[i - 1];
        const joined = above && isDisplay(doc, above) && above.size === l.size && above.col === l.col && l.y > above.y && l.y - above.y < l.size * 1.5 ? `${above.text} ${l.text}` : l.text;
        if (!labels.length || !(fields.ranking || (labels.length >= 2 && /\bhouse\b/i.test(joined)))) continue;
        const get = (...keys) => {
            const f = keys.map((k) => fields[k]).find(Boolean);
            return f ? cleanText(f.parts.sort((a, b) => a.y - b.y).map((p) => p.t).join(" ")) : "";
        };
        const body = collectBody(doc, L, j, (x) => (isDisplay(doc, x) && x.size >= l.size - 0.1) || HOUSE_LABEL.test(fixSmallCaps(x.text)) && x.text.length < 40 && !isBody(doc, x), 120)
            .filter((x) => x.fam === doc.stats.bodyFamily);
        const name = fixCase(fixSmallCaps(joined)).replace(/\s*notable members$/i, "");
        out.push({
            kind: "house", name, ranking: get("ranking"), lands: get("lands", "land"), castle: get("castle", "castles", "seat"), arms: get("arms"), motto: get("motto", "words"),
            liege: get("sworn to", "liege"), realm: realmOf(l.chapterInfo?.title ?? "", body.map((x) => x.text).join(" ")), description: paragraphs(doc, body), page: l.printed, source: pageRef(book, l)
        });
    }
    return dedupe(out);
}

/* --------------------------------------------------------------- sorcery */

const WORK_LABELS = ["common sorcerous arts", "type", "test", "scale", "learning", "destiny", "price", "resonances"];
const WORK_SPLIT = new RegExp(`(?:^|\\s)(${WORK_LABELS.join("|")})\\s*:\\s*`, "gi");

/** Sorcerous Works: a heading and a block of labels (Type, Test, Learning, Price, Resonances), then the text. */
export function findWorks(doc, book) {
    const L = withChapters(doc);
    const heads = [];
    for (let i = 1; i < L.length; i++) {
        const t = fixSmallCaps(L[i].text);
        if (!/^(common sorcerous arts|type|test)\s*:/i.test(t)) continue;
        const block = L.slice(i, i + 12).map((x) => fixSmallCaps(x.text)).join(" ");
        if (!/\btest\s*:/i.test(block) || !/\blearning\s*:/i.test(block)) continue;
        let h = i - 1;
        let type = "";
        if (/^(spell|ritual)\b/i.test(L[h].text) && L[h].text.length < 30) type = L[h--].text;
        const head = L[h];
        if (!head || !(isDisplay(doc, head) || head.bold) || /sorcerous/i.test(fixSmallCaps(head.text)) || heads.some((x) => i - x.i < 6)) continue;
        heads.push({i, h, head, type});
    }
    let art = "";
    const out = [];
    for (const [n, w] of heads.entries()) {
        for (const l of L.slice(heads[n - 1]?.i ?? Math.max(0, w.h - 80), w.h)) {
            const m = fixSmallCaps(l.text).match(/^(?:the\s+)?art of (\w+)$/i);
            if (m && !isBody(doc, l)) art = fixCase(m[1]);
        }
        // the label block ends at the first wider gap
        let j = w.i;
        const labels = [];
        for (; j < L.length; j++) {
            const prev = labels.at(-1);
            if (prev && prev.page === L[j].page && prev.col === L[j].col && L[j].y - prev.y > L[j].size * 1.7) break;
            if (labels.length > 14) break;
            labels.push(L[j]);
        }
        const text = dehyphen(labels.map((x) => fixSmallCaps(x.text)).join(" "));
        const parts = text.split(WORK_SPLIT);
        const f = {};
        for (let k = 1; k < parts.length; k += 2) f[parts[k].toLowerCase()] = parts[k + 1].trim();
        const stopAt = heads[n + 1]?.h ?? Infinity;
        const body = collectBody(doc, L, j, (x, k) => k >= stopAt || (isDisplay(doc, x) && x.size > w.head.size + 0.1 && x.size > doc.stats.bodySize * 1.2) ||
            (!isBody(doc, x) && /^(the )?art of \w+$/i.test(x.text)), 400);
        const lead = (rx) => {
            const k = body.findIndex((x) => rx.test(fixSmallCaps(x.text)));
            if (k < 0) return "";
            const got = [body[k]];
            for (let q = k + 1; q < body.length && got.length < 16; q++) {
                if (/^(alignment|invocation|unleashing)\b/i.test(fixSmallCaps(body[q].text)) || (body[q].col === got.at(-1).col && body[q].y - got.at(-1).y > body[q].size * 1.7)) break;
                got.push(body[q]);
            }
            return dehyphen(got.map((x) => fixSmallCaps(x.text)).join(" ")).replace(/^\w+\s*:\s*/, "");
        };
        const learn = (f.learning ?? "").match(/^(.*?)\s*((?:Automatic|Easy|Routine|Challenging|Formidable|Hard|Very Hard|Heroic)\s*\((\d+)\))?$/i);
        const arts = [...(f["common sorcerous arts"] ?? "").matchAll(/Art of (\w+)/gi)].map((m) => m[1]).join(", ");
        out.push({
            kind: "work", name: fixCase(fixSmallCaps(w.head.text)), art: arts || art, workType: w.type || f.type || (lead(/^invocation\b/i) ? "Ritual" : "Spell"),
            test: f.test ?? "", scale: f.scale ?? "", learning: (learn?.[1] ?? f.learning ?? "").trim(), learningDifficulty: learn?.[3] ?? "", price: f.price ?? f.destiny ?? "",
            resonances: f.resonances ?? "", alignment: lead(/^alignment\b/i), invocation: lead(/^invocation\b/i), unleashing: lead(/^unleashing\b/i),
            description: [f.scale ? `<p><strong>Scale:</strong> ${escapeHtml(f.scale)}</p>` : "", paragraphs(doc, body)].filter(Boolean).join("\n"),
            page: w.head.printed, source: pageRef(book, w.head)
        });
    }
    return dedupe(out);
}

/** Sorcerous Arts: "The Art of X" with Tools and Initiation paragraphs. */
export function findArts(doc, book, works = []) {
    const L = withChapters(doc);
    const out = [];
    L.forEach((l, i) => {
        const m = fixSmallCaps(l.text).match(/^(?:the\s+)?art of (\w+)$/i);
        if (!m || isBody(doc, l)) return;
        const body = collectBody(doc, L, i + 1, (x) => (isDisplay(doc, x) && x.size >= doc.stats.bodySize) || (!isBody(doc, x) && /^(the )?art of/i.test(x.text)), 60).filter((x) => x.fam === doc.stats.bodyFamily);
        const text = dehyphen(body.map((x) => fixSmallCaps(x.text)).join(" "));
        if (!/\binitiation\s*:/i.test(text)) return;
        const name = fixCase(m[1]);
        out.push({
            kind: "art", name: `Art of ${name}`, description: paragraphs(doc, body), tools: text.match(/\btools\s*:\s*(.*?)(?=\s+initiation\s*:|$)/i)?.[1] ?? "",
            initiation: text.match(/\binitiation\s*:\s*(.*)$/i)?.[1] ?? "", works: works.filter((w) => w.art.split(", ").includes(name)).map((w) => w.name),
            page: l.printed, source: pageRef(book, l)
        });
    });
    return dedupe(out);
}

/** Entries of `extra` whose name is not in `base` already. */
export function addMissing(base, extra) {
    const have = new Set(base.map((e) => `${e.kind}|${nameKey(e.name)}`));
    return [...base, ...extra.filter((e) => !have.has(`${e.kind}|${nameKey(e.name)}`))];
}
