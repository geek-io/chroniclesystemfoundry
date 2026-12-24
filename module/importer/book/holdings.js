/**
 * House holdings, and the tables of the later Chronicle System supplements (Out of Strife, Prosperity; Spark to
 * Powder): black powder weapons and armor, explosives, cannons, and warfare units.
 *
 * Holdings go by wording: a heading, then a box naming the investment (or cost) and the time.
 * Tables go by position: every cell belongs to the column whose title it stands under.
 *
 * Pure ES module: no Foundry globals.
 */
import {cleanText, escapeHtml, fixSmallCaps} from "./layout.js";
import {dedupe, dehyphen, fixCase, isBody, isRunningHead, nameKey, pageRef, paragraphs, withChapters} from "./book-common.js";
import {gluedWords} from "./stat-blocks.js";

const letters = (t) => String(t).toLowerCase().replace(/[^a-z:]/g, "");
const RESOURCES = ["defense", "influence", "lands", "law", "population", "power", "wealth"];
const LABEL = /^(investment|cost|time|buildtime|requirements?):/;
const TAG = /\s+(ESTATE|LIFESTYLE|PERSONAGE|SETTLEMENT)$/i;

const isHeading = (doc, l) => l.fam !== doc.stats.bodyFamily && !/^JSL|dingbat/i.test(l.fam) && /[A-Za-z]{3}/.test(l.text);

/** A line of capitals in the text font ("MINE", "FALCON RIDGE") used as a title. */
const isPlainTitle = (doc, l) => l.fam === doc.stats.bodyFamily && l.size <= doc.stats.bodySize && /^[A-Z][A-Z '’&-]{2,40}$/.test(l.text.trim());

/**
 * The document's lines without running heads. Small capitals are sometimes set as two rows, the capitals a little
 * higher than the rest of each word ("i 10 Wealth t 2d6 months" over "nvestment: ime:"): those are joined again.
 */
function contentLines(doc) {
    const out = [];
    for (const l of withChapters(doc)) {
        if (isRunningHead(l)) continue;
        const p = out.at(-1);
        if (p && p.page === l.page && p.col === l.col && Math.abs(l.y - p.y) < 4 && Math.abs(l.size - p.size) > 0.9 && l.fam === p.fam) {
            const words = [...p.words, ...l.words].sort((a, b) => a.x - b.x);
            const joined = {...p, words, size: Math.max(p.size, l.size), x0: Math.min(p.x0, l.x0)};
            joined.text = fixSmallCaps(cleanText(gluedWords(joined, 0.16).map((w) => w.s).join(" ")));
            out[out.length - 1] = joined;
        } else out.push(l);
    }
    return out;
}

const boldStart = (l) => !!(l.bold || l.words?.[0]?.bold);

/** The labels in a line ("time: 2d6 months requirement: None"), each with its place and text. */
function labelsIn(l, rx = LABEL) {
    const words = gluedWords(l);
    const out = [];
    for (let i = 0; i < words.length; i++) {
        const one = letters(words[i].s);
        const two = letters(words[i].s + (words[i + 1]?.s ?? ""));
        const m = one.match(rx) ? [one, 1] : /^buildtime:/.test(two) ? [two, 2] : null;
        if (m) out.push({key: m[0].match(rx)[1].replace("buildtime", "time").replace("requirements", "requirement"), x: words[i].x, y: l.y, at: i, n: m[1]});
    }
    return {words, labels: out};
}

/** Read the box under a holding's title. Cells stand side by side and may wrap. */
function readBox(lines, rx = LABEL) {
    const rows = lines.map((l) => ({l, ...labelsIn(l, rx)}));
    const all = rows.flatMap((r) => r.labels);
    const cells = new Map(all.map((k) => [k, []]));
    const free = [];
    for (const r of rows) {
        // on a row without labels, each run of words belongs to one cell
        let at = -Infinity;
        let run = 0;
        r.words.forEach((w, i) => {
            if (w.x - at > w.size * 0.9) run = w.x;
            at = w.x1;
            if (r.labels.some((k) => i >= k.at && i < k.at + k.n)) return;
            if (/^[•❂·]$/.test(w.s)) return;
            const own = r.labels.filter((k) => w.x >= k.x - 1);
            if (own.length) return void cells.get(own.at(-1)).push(w.s);
            const above = all.filter((k) => k.y <= r.l.y + 3);
            if (!above.length) return void free.push(w.s);
            // labels printed at about the same height are neighbours
            const last = Math.max(...above.map((k) => k.y));
            const group = above.filter((k) => last - k.y < 11).sort((a, b) => a.x - b.x);
            const pick = [...group].reverse().find((k) => k.y !== r.l.y && run >= k.x - 42) ?? group[0];
            cells.get(pick).push(w.s);
        });
    }
    const out = {free: dehyphen(free.join(" "))};
    for (const [k, words] of cells) out[k.key] = dehyphen([out[k.key], ...words].filter(Boolean).join(" ")).replace(/[,;]$/, "");
    return out;
}

/** "1 Defense, 4 Wealth" -> which resource the holding belongs to and how much of it. */
function splitCost(text, fallback) {
    const parts = [...String(text).matchAll(/([+-]?\d+)(?:\s*(?:to|[-–])\s*\d+)?\s*(defense|influence|lands?|law|pop\w*|power|wea?l?th)/gi)]
        .map((m) => ({n: Number(m[1]), r: RESOURCES.find((x) => x.startsWith(m[2].toLowerCase().replace(/^wea.*/, "wealth").slice(0, 3)))}));
    const main = parts.find((p) => p.r === fallback) ?? parts.find((p) => p.r === "wealth") ?? parts[0];
    return {resource: main?.r ?? fallback, investment: main?.n ?? (Number(String(text).match(/\d+/)?.[0]) || 0)};
}

const IMPROVEMENT = /^([A-Za-z][A-Za-z'’ /&-]{3,48}?)\s*(?:\*|\([^)]*\)|\d)*\s*:\s*\+(\d+) (wealth|power|defense|influence|law|land|population)\b[;,]?\s*(?:\+?([\dD+ –-]+ months?|special))?/i;

/** Holdings of every kind that is printed as an entry. */
export function findHoldings(doc, book) {
    const L = contentLines(doc);
    const starts = [];
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        const {labels} = labelsIn(l);
        const money = labels.find((k) => k.key === "investment" || k.key === "cost");
        if (!money) continue;
        const near = L.slice(Math.max(0, i - 6), i + 5).filter((x) => x.page === l.page && x.col === l.col && Math.abs(x.y - l.y) < 70);
        if (!near.some((x) => labelsIn(x).labels.some((k) => k.key === "time"))) continue;
        let h = -1;
        for (let j = i - 1; j >= Math.max(0, i - 8); j--) if (isHeading(doc, L[j]) || (isPlainTitle(doc, L[j]) && !labelsIn(L[j]).labels.length)) {
            h = j;
            break;
        }
        if (h < 0 || starts.at(-1)?.h === h) continue;
        // the box ends after its last label, plus wrapped lines at normal line spacing
        let end = h + 1;
        let lastLabel = h;
        for (let j = h + 1; j < Math.min(L.length, h + 12) && L[j].page === L[h].page && L[j].col === L[h].col; j++) {
            if (isHeading(doc, L[j]) || (j > h + 1 && isPlainTitle(doc, L[j]))) break;
            if (labelsIn(L[j]).labels.length) lastLabel = j;
            else if (j > lastLabel + 6) break;
        }
        const pitch = doc.stats.bodySize * 1.32;
        end = lastLabel + 1;
        while (end < L.length && L[end].col === L[h].col && L[end].page === L[h].page && L[end].y - L[end - 1].y <= pitch && L[end].y > L[end - 1].y && !isHeading(doc, L[end]) && !isPlainTitle(doc, L[end])) end++;
        starts.push({h, end, beside: (x) => x.page === L[h].page && x.col === L[h].col && (x.x0 < L[h].x0 - 40 || x.x0 > L[h].x0 + 270)});
    }
    if (!starts.length) return findImprovements(doc, book, L, []);
    const heads = new Set(starts.map((s) => s.h));
    const out = [];
    const used = new Set();
    for (const s of starts) {
        const l = L[s.h];
        const box = readBox(L.slice(s.h + 1, s.end).filter((x) => !s.beside(x)));
        const body = [];
        for (let j = s.end; j < L.length && body.length < 140; j++) {
            const x = L[j];
            if (s.beside(x)) continue; // the neighbouring column, where a page's columns could not be told apart
            if (heads.has(j) || (x.chapterInfo?.title !== l.chapterInfo?.title)) break;
            // "Improvements" belongs to the holding; any other title of its size or larger does not
            if (isHeading(doc, x) && !/^(improvements|variants?|requirements?)$/i.test(x.text.trim()) && (x.size >= l.size - 0.1)) break;
            body.push(x);
            used.add(x);
        }
        used.add(l);
        const raw = fixSmallCaps(cleanText(l.text));
        const tag = raw.match(TAG)?.[1];
        const section = [...L.slice(Math.max(0, s.h - 500), s.h)].reverse().find((x) => isHeading(doc, x) && x.size >= l.size && /holdings/i.test(x.text) && RESOURCES.some((r) => letters(x.text).startsWith(r.slice(0, 4))));
        const paid = box.investment ?? box.cost ?? "";
        const chapterResource = section ? RESOURCES.find((r) => letters(section.text).startsWith(r.slice(0, 4))) : null;
        const {resource, investment} = splitCost(paid, /defense holding/i.test(box.free) ? "defense" : tag ? "wealth" : chapterResource ?? (/\b(castle|tower|hall|keep)\b/i.test(raw) && !box.requirement ? "defense" : "wealth"));
        const needs = fixCase(cleanText(box.requirement ?? box.free ?? ""));
        const text = body.map((x) => fixSmallCaps(x.text)).join(" ");
        const before = text.split(/\bImprovements\b/)[0];
        const bonus = before.match(/house fortunes? rolls?\s*:\s*([+-]\d+)(d6|D|B)?/i) ?? before.match(/([+-]\d+)(d6|D|B)? bonus (?:on|to) (?:all |any |your |the )*(?:results? of )?house fortunes?/i);
        const facts = [["Type", tag && fixCase(tag)], ["Requirement", needs && !/^none$/i.test(needs) && needs], ["Cost", /[a-z]/i.test(paid) && fixCase(paid)]].filter((f) => f[1]);
        out.push({
            kind: "holding", name: fixCase(raw.replace(TAG, "")), resource, investment, buildTime: cleanText(box.time ?? "").replace(/\bD(?=\d)/g, "d").toLowerCase(), requirement: needs,
            fortuneDice: bonus?.[2] ? bonus[1] + bonus[2].toUpperCase() : "", fortuneModifier: bonus && !bonus[2] ? Number(bonus[1]) : 0, page: l.printed, source: pageRef(book, l),
            description: [facts.length ? `<ul>${facts.map(([k, v]) => `<li><strong>${k}:</strong> ${escapeHtml(v)}</li>`).join("")}</ul>` : "", paragraphs(doc, body)].filter(Boolean).join("\n")
        });
    }
    return dedupe([...out, ...findImprovements(doc, book, L, used)]);
}

/** Improvements printed under the name of a holding from another book ("ANIMAL HUSBANDRY" / "Niter Beds: +10 Wealth"). */
function findImprovements(doc, book, L, used) {
    const taken = used instanceof Set ? used : new Set(used);
    const out = [];
    let owner = null;
    let cur = null;
    const finish = () => {
        if (cur) {
            cur.entry.description = `<ul><li><strong>Type:</strong> Improvement to ${escapeHtml(cur.entry.owner)}</li></ul>\n${paragraphs(doc, cur.body)}`;
            out.push(cur.entry);
        }
        cur = null;
    };
    for (const l of L) {
        if (taken.has(l)) {
            finish();
            owner = null;
            continue;
        }
        if (isHeading(doc, l)) {
            if (/^improvements$/i.test(l.text.trim())) continue;
            finish();
            const t = fixSmallCaps(cleanText(l.text));
            owner = l.size <= doc.stats.bodySize && t === t.toUpperCase() ? fixCase(t.replace(TAG, "")) : null;
            continue;
        }
        const m = owner && boldStart(l) && fixSmallCaps(l.text).match(IMPROVEMENT);
        if (m) {
            finish();
            cur = {body: [], entry: {kind: "holding", name: `${fixCase(m[1])} (${owner})`, owner, resource: splitCost(`${m[2]} ${m[3]}`, "wealth").resource, investment: Number(m[2]), buildTime: (m[4] ?? "").trim().toLowerCase(),
                requirement: owner, fortuneDice: "", fortuneModifier: 0, page: l.printed, source: pageRef(book, l)}};
        } else if (owner && boldStart(l) && cur && /^[A-Za-z' ]{4,30}:/.test(l.text) && !/^(unit|other|house|resource|new|purchase)/i.test(l.text)) finish();
        cur?.body.push(l);
    }
    finish();
    return out;
}

/** Drawbacks a domain can take for extra resource points ("Beast-Infested 2 points"). */
export function findDomainDrawbacks(doc, book) {
    const L = contentLines(doc);
    const out = [];
    const display = (w) => w.fam !== doc.stats.bodyFamily && /[A-Za-z]/.test(w.s);
    for (const page of doc.pages) {
        page.raw.forEach((row, i) => {
            const all = row.words.filter((w) => w.fam !== doc.stats.bodyFamily);
            // another title may stand on the same height in the other column
            const from = all.findLastIndex((w, k) => k > 0 && (w.x - all[k - 1].x1 > 30 || (w.x - all[k - 1].x1 > 6 && Math.abs(w.size - all[k - 1].size) > 3)) && !/^\d|^points/i.test(w.s));
            const title = all.slice(Math.max(0, from));
            const m = title.length && fixSmallCaps(cleanText(title.map((w) => w.s).join(" "))).match(/^([A-Za-z -]{5,30}?)\s*\(?(\d) points?\)?$/i);
            if (!m) return;
            // read down the column by position: a box above can keep the page's columns from being told apart
            const left = title[0].x - 12;
            const body = [];
            let last = row.y;
            for (const r of page.raw.slice(i + 1)) {
                const words = r.words.filter((w) => w.x >= left && w.x < left + 272);
                if (!words.length) continue;
                if (words.some(display) || r.y - last > 38 || r.y > page.h * 0.94) break;
                last = r.y;
                body.push(words.map((w) => w.s).join(" "));
            }
            let text = dehyphen(body.join(" "));
            // the entry may run on into the next column or page: reading order knows where
            const at = L.findIndex((l) => l.page === page.n && isHeading(doc, l) && l.text.toLowerCase().includes(m[1].toLowerCase().trim()));
            const flow = [];
            for (let j = at + 1; at >= 0 && j < L.length && flow.length < 30 && !isHeading(doc, L[j]); j++) flow.push(L[j].text);
            if (dehyphen(flow.join(" ")).length > text.length && !/[.!?]$/.test(text)) text = dehyphen(flow.join(" "));
            if (text.length < 80) return;
            const name = fixCase(m[1].replace(/\b([a-z]+)-?(infested|prowled|haunted)\b/i, "$1-$2"));
            out.push({kind: "holding", name: `Domain Drawback: ${name}`, resource: "lands", investment: 0, buildTime: "", requirement: "", fortuneDice: "",
                fortuneModifier: Number(text.match(/([-–]\d) to House Fortunes?/i)?.[1].replace("–", "-") ?? 0), page: page.printed, source: pageRef(book, {printed: page.printed, page: page.n}),
                description: `<p><strong>Grants ${m[2]} bonus points</strong> to other Resources when the domain is created.</p>\n<p>${escapeHtml(text)}</p>`});
        });
    }
    return dedupe(out);
}

/* ---------------------------------------------------------------- tables */

/** Runs of words with a clear gap between them, in one printed row. */
function runs(words, gap = 6) {
    const out = [];
    for (const w of [...words].sort((a, b) => a.x - b.x)) {
        const p = out.at(-1);
        if (p && w.x - p.x1 < gap) {
            p.s += w.x - p.x1 < w.size * 0.12 ? w.s : ` ${w.s}`;
            p.x1 = Math.max(p.x1, w.x1);
        } else out.push({s: w.s, x: w.x, x1: w.x1, y: w.y, size: w.size});
    }
    return out;
}

/**
 * Tables whose titles match `columns` (name -> pattern on the title's bare letters). Rows are told apart by their
 * first cell; cells that wrap are centred on it.
 */
export function gridTables(doc, columns) {
    const names = Object.keys(columns);
    const out = [];
    for (const page of doc.pages) {
        for (let r = 0; r < page.raw.length; r++) {
            const y0 = page.raw[r].y;
            // titles may be set on two or three lines
            const band = page.raw.filter((q) => q.y >= y0 && q.y < y0 + 13 && q.words.every((w) => w.size <= 10));
            const cells = [];
            for (const q of band) for (const c of runs(q.words)) {
                const same = cells.find((k) => c.x < k.x1 && c.x1 > k.x);
                if (same) Object.assign(same, {s: `${same.s} ${c.s}`, x: Math.min(same.x, c.x), x1: Math.max(same.x1, c.x1), y: Math.max(same.y, c.y)});
                else cells.push({...c});
            }
            const cols = cells.map((c) => ({...c, name: names.find((n) => columns[n].test(letters(c.s)))}));
            if (cols.filter((c) => c.name).length < names.length || cols.sort((a, b) => a.x - b.x)[0]?.name !== names[0]) continue;
            const top = Math.max(...cols.map((c) => c.y)) + 6;
            const right = Math.max(...cols.map((c) => c.x1)) + 45;
            const left = cols[0].x - 45;
            const data = [];
            let last = top;
            for (const q of page.raw.filter((x) => x.y > top)) {
                const words = q.words.filter((w) => w.x > left && w.x < right);
                if (!words.length) continue;
                if (q.y - last > 24 || words[0].size < 8 || words[0].size > 10 || (words[0].fam !== doc.stats.bodyFamily)) break;
                last = q.y;
                data.push(...runs(words));
            }
            const mid = (c) => (c.x + c.x1) / 2;
            for (const c of data) c.col = cols.reduce((a, b) => (Math.abs(mid(b) - mid(c)) < Math.abs(mid(a) - mid(c)) ? b : a));
            const rows = data.filter((c) => c.col === cols[0]).map((c) => ({y: c.y, cells: {[names[0]]: c.s}, parts: []}));
            for (const c of data.filter((x) => x.col !== cols[0])) rows.reduce((a, b) => (Math.abs(b.y - c.y) < Math.abs(a.y - c.y) ? b : a), rows[0])?.parts.push(c);
            for (const w of rows) for (const c of w.parts.sort((a, b) => a.y - b.y || a.x - b.x)) if (c.col.name) w.cells[c.col.name] = [w.cells[c.col.name], c.s].filter(Boolean).join(" ");
            if (rows.length > 1) out.push({page, y: y0, rows: rows.map((w) => w.cells)});
            r += band.length;
        }
    }
    return out;
}

/** Paragraphs that open with a bold name ("Caliver: A half-step up..."), and entries under a heading of that name. */
function descriptions(doc, name, page) {
    const key = nameKey(name);
    const stem = key.replace(/s$/, "");
    const L = (doc.contentLines ??= contentLines(doc));
    const i = L.findIndex((l) => Math.abs(l.page - page) < 8 && ((boldStart(l) && nameKey(fixSmallCaps(l.text).split(":")[0]).replace(/s$/, "") === stem && l.text.includes(":")) || (isHeading(doc, l) && nameKey(l.text).replace(/s$/, "") === stem)));
    if (i < 0) return "";
    const body = isHeading(doc, L[i]) ? [] : [L[i]];
    for (let j = i + 1; j < L.length && body.length < 60; j++) {
        if (isHeading(doc, L[j]) || (boldStart(L[j]) && /^[^.]{3,40}:/.test(L[j].text)) || !isBody(doc, L[j])) break;
        body.push(L[j]);
    }
    return paragraphs(doc, body).replace(/^<p><strong>[^<]{2,40}:<\/strong>\s*/, "<p>");
}

const dash = (t) => (/^[–—-]*$/.test(String(t ?? "").trim()) ? "" : String(t).trim());

/** Black powder weapons and armor, explosives, ammunition, cannons and warfare units. */
export function findGear(doc, book) {
    const out = [];
    const base = (t, name) => ({name, page: t.page.printed, source: pageRef(book, {printed: t.page.printed, page: t.page.n})});
    for (const t of gridTables(doc, {weapon: /^weapon$/, training: /^training$/, damage: /^damage$/, qualities: /^qualities$/, cost: /^cost$/})) {
        for (const r of t.rows) {
            const name = fixCase(r.weapon);
            // firing mechanisms are fitted to a gun
            if (!dash(r.damage)) {
                out.push({kind: "equipment", ...base(t, name), category: "Weapon Modification", cost: r.cost ?? "", weight: "", description: `<p>${dash(r.training) ? `Training ${escapeHtml(r.training)}. ` : ""}${escapeHtml(r.qualities ?? "")}.</p>`});
                continue;
            }
            out.push({kind: "weapon", ...base(t, name), ability: "Marksmanship", group: /longarm/i.test(r.qualities) || /pistol/i.test(name) ? "Longarms" : "", damage: r.damage, qualities: r.qualities ?? "", training: dash(r.training), cost: r.cost ?? "", weight: "", description: descriptions(doc, name, t.page.n)});
        }
    }
    for (const t of gridTables(doc, {weapon: /^weapon$/, detonation: /detonation|difficulty/, radius: /^radius$/, damage: /^damage$/, qualities: /^qualities$/, cost: /^cost$/})) {
        for (const r of t.rows) {
            const name = fixCase(r.weapon);
            const facts = [["Detonation Difficulty", dash(r.detonation)], ["Radius", dash(r.radius)]].filter((f) => f[1]).map(([k, v]) => `<li><strong>${k}:</strong> ${escapeHtml(v)}</li>`).join("");
            out.push({kind: "weapon", ...base(t, name), ability: "Warfare", group: "", damage: r.damage, qualities: r.qualities ?? "", training: "", cost: r.cost ?? "", weight: "",
                description: `${facts ? `<ul>${facts}</ul>` : ""}\n${descriptions(doc, name.split(",")[0], t.page.n)}`});
        }
    }
    for (const t of gridTables(doc, {armor: /^armor$/, rating: /^armorrating$/, penalty: /^armorpenalty$/, bulk: /^bulk$/, qualities: /^qualities$/, cost: /^cost$/})) {
        for (const r of t.rows) {
            const name = fixCase(r.armor);
            const q = dash(r.qualities);
            out.push({kind: "armor", ...base(t, name), rating: Number(r.rating) || 0, penalty: Number(String(r.penalty).replace(/[–−]/, "-")) || 0, bulk: Number(r.bulk) || 0, qualities: q, cost: r.cost ?? "", weight: "", description: `${q ? `<p><strong>Qualities:</strong> ${escapeHtml(q)}</p>` : ""}${descriptions(doc, name, t.page.n)}`});
        }
    }
    for (const t of gridTables(doc, {ammunition: /^ammunition$/, effects: /^effects$/, cost: /^cost$/})) {
        for (const r of t.rows) out.push({kind: "equipment", ...base(t, fixCase(r.ammunition)), category: "Ammunition", cost: r.cost ?? "", weight: "", description: dash(r.effects) ? `<p>${escapeHtml(r.effects)}</p>` : ""});
    }
    const unitColumns = {unit: /^unit$/, cost: /^cost$/, discipline: /^discipline$/, abilities: /^abilities$/, damage: /^damage/, armor: /arapbulk/, qualities: /^qualities$/, rate: /^rateof/};
    for (const t of gridTables(doc, unitColumns)) {
        for (const r of t.rows) {
            const name = fixCase(r.unit);
            const facts = [["Discipline Modifier", r.discipline], ["Abilities", r.abilities], ["Damage (upgraded)", r.damage], ["AR/AP/Bulk (upgraded)", r.armor], ["Qualities", r.qualities], ["Rate of Fire", r.rate]].filter((f) => f[1]);
            out.push({kind: "holding", ...base(t, `Unit: ${name}`), resource: "power", investment: Number(String(r.cost).match(/\d+/)?.[0]) || 0, buildTime: "", requirement: "", fortuneDice: "", fortuneModifier: 0,
                description: `<ul>${facts.map(([k, v]) => `<li><strong>${k}:</strong> ${escapeHtml(cleanText(v))}</li>`).join("")}</ul>\n${descriptions(doc, name, t.page.n)}`});
        }
    }
    out.push(...findCannons(doc, book));
    return dedupe(out);
}

/** Cannons: a title over "resources: 2 Wealth  move: 10 yards  AR: 1 / qualities / health / damage / range". */
function findCannons(doc, book) {
    const L = contentLines(doc);
    const out = [];
    for (let i = 1; i < L.length; i++) {
        const flat = (l) => fixSmallCaps(gluedWords(l).map((w) => w.s).join(" "));
        if (!/^resources:\d*wealth|^resources:$/.test(letters(flat(L[i])).replace(/(wealth).*/, "$1")) || !isHeading(doc, L[i - 1])) continue;
        const box = [];
        let j = i;
        while (j < L.length && L[j].col === L[i].col && L[j].size < doc.stats.bodySize - 0.5 && !isHeading(doc, L[j])) box.push(flat(L[j++]));
        const text = dehyphen(box.join(" "));
        const get = (k) => text.match(new RegExp(`\\b${k}:\\s*(.*?)(?=\\s+(?:resources|move|ar|qualities|health|damage|range):|$)`, "i"))?.[1]?.trim() ?? "";
        const body = [];
        for (; j < L.length && !isHeading(doc, L[j]) && body.length < 50; j++) body.push(L[j]);
        const l = L[i - 1];
        const gun = /smoke|treacherous|penetrat/i.test(get("qualities"));
        const facts = [["Move", get("move")], ["Armor Rating", get("ar")], ["Health", get("health")], ["Damage", get("damage")]].filter((f) => f[1]);
        out.push({kind: "weapon", name: fixCase(fixSmallCaps(l.text)), ability: gun ? "Warfare" : "Marksmanship", group: gun ? "Cannon" : "Siege", damage: get("damage").match(/^\d+/)?.[0] ?? "", qualities: get("qualities"), training: "", cost: get("resources"), weight: "", range: get("range"), page: l.printed, source: pageRef(book, l),
            description: `<ul>${facts.map(([k, v]) => `<li><strong>${k}:</strong> ${escapeHtml(v)}</li>`).join("")}</ul>\n${paragraphs(doc, body)}`});
    }
    return out;
}

/* --------------------------------------------------------------- venoms */

const VENOM_LABEL = /^(virulence|toxicity|diagnosis|frequency):/;

/** Poisons printed as a small box beside a creature ("Spider Venom Injected"). */
export function findVenoms(doc, book) {
    const L = contentLines(doc);
    const out = [];
    for (let i = 0; i < L.length; i++) {
        const l = L[i];
        const m = l.text.length < 60 && fixSmallCaps(cleanText(l.text)).match(/^(.{4,45}?)[\s-]+\(?(injected|inhaled|ingested|contact|injury)\)?$/i);
        if (!m || !(isHeading(doc, l) || boldStart(l))) continue;
        let last = -1;
        for (let j = i + 1; j < Math.min(L.length, i + 9); j++) if (labelsIn(L[j], VENOM_LABEL).labels.length) last = j;
        if (last < 0) continue;
        let end = last + 1;
        while (end < L.length && L[end].col === l.col && L[end].page === l.page && L[end].y - L[end - 1].y < 14 && L[end].size < doc.stats.bodySize - 0.6 && !/^recovery/i.test(L[end].text)) end++;
        const box = readBox(L.slice(i + 1, end), VENOM_LABEL);
        const text = [];
        for (let j = end; j < L.length && text.length < 40 && !isHeading(doc, L[j]) && L[j].size < doc.stats.bodySize - 0.6 && L[j].page === l.page; j++) text.push(L[j]);
        const at = text.findIndex((x) => /^recovery:/i.test(x.text));
        const small = {...doc, stats: {...doc.stats, bodySize: text[0]?.size ?? doc.stats.bodySize}};
        const recovery = at < 0 ? "" : paragraphs(small, text.slice(at)).replace(/<strong>\s*recovery:?\s*<\/strong>:?\s*/i, "");
        const effects = paragraphs(small, at < 0 ? text : text.slice(0, at));
        if (!effects) continue;
        const tidy = (t) => cleanText(t ?? "").replace(/\s+([,.)])/g, "$1");
        out.push({kind: "poison", name: fixCase(m[1]), delivery: fixCase(m[2]), virulence: tidy(box.virulence), toxicity: tidy(box.toxicity), diagnosis: tidy(box.diagnosis), frequency: tidy(box.frequency), effects, recovery, description: effects, cost: "",
            page: l.printed, source: pageRef(book, l)});
    }
    return dedupe(out);
}
