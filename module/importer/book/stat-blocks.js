/**
 * Universal Chronicle System stat block reader.
 *
 * Every book sets its stat blocks differently (fonts, boxed tables, one-line summaries, small caps), but the
 * vocabulary is the same: ability names with ranks, Combat/Intrigue Defense, Health, Composure, AR/AP/Bulk,
 * test dice and damage. This reader finds runs of lines made of that vocabulary, whatever their typography,
 * and takes the name from the heading above. The result is a plain-text stat block in one canonical layout.
 *
 * Pure ES module: no Foundry globals.
 */
import {cleanText, fixSmallCaps} from "./layout.js";
import {ABILITY_RX, dehyphen, fixCase, isBody, isRunningHead, nameKey, pageRef, paragraphs, withChapters} from "./book-common.js";

const DICE = /(?<![\w+–-])(\d+)D(?!\w)((?:\s*[+–−-]\s*\d+[BD])*)(\s*\([^)]*\))?/i;
const ABILITY = new RegExp(`\\b(${ABILITY_RX})\\s*(?:\\([^)]*\\)?\\s*)?(\\d+)\\b`, "i");
const STAT = {
    combat: /\bCombat(?:\s+Defen[cs]e)?\s*:?\s+(\d+)/i,
    intrigue: /\bIntrigue(?:\s+Defen[cs]e)?\s*:?\s+(\d+)/i,
    health: /\bHealth\s*:?\s+(\d+)/i,
    composure: /\bComposure\s*:?\s+(\d+)/i
};
const OTHER = /\bAR\s*\d|\bAP\s*[–−-]?\d|\bMove(?:ment)?\s*:?\s*\d|\bSprint\s*\d|\bDestiny(?:\s+Points?)?\s*:?\s+\d|\bBulk\s+\d|\bArmou?r\s*:\s*(?:None|varies)|\bDefen[cs]e\s+(?:\(.*\)\s*)?Defen[cs]e/i;
const LABEL = /^(benefits?|drawbacks?|qualities|(?:other|personal)\s+gear|gear|equipment|possessions|other)\s*:|^(personal)\s+(?=[a-z])(?!gear\b)/i;
const HEAD = {abilities: /^abilities$/, attributes: /^attributes$/, arms: /^(arms|weapons)(&|and)?(armou?r)?$/, qualities: /^qualities$/};
/** Lower-case words that belong in stat blocks; anything else in quantity means running prose. */
const VOCAB = new Set(("agility animal handling athletics awareness cunning deception endurance fighting healing knowledge language marksmanship persuasion status " +
    "stealth survival thievery warfare will combat intrigue defense health composure damage armor armour with without in and or of the to per yards yard large small shield w " +
    "movement move sprint ar ap bulk destiny points point benefits benefit drawbacks drawback left right hand handed dagger knife sword spear axe bow long short " +
    "mail plate leather soft hard ring scale none other gear fast powerful slow vicious piercing reach range close mounted impale defensive off adaptable reload lesser greater").split(" "));

const flatten = (t) => t.toLowerCase().replace(/[^a-z&]/g, "");

/** What a line looks like: a section head, or stat vocabulary; null for anything else. */
function classify(text) {
    const t = cleanText(text);
    const flat = flatten(t);
    for (const [k, rx] of Object.entries(HEAD)) if (rx.test(flat)) return `head-${k}`;
    if (LABEL.test(t)) return "label";
    const strange = t.replace(/\([^)]*\)/g, " ").split(/\s+/).filter((w) => /^[a-z]{2,}[a-z',.;-]*$/.test(w) && !VOCAB.has(w.replace(/[^a-z]/g, ""))).length;
    if (strange > 3) return null;
    if (Object.values(STAT).some((r) => r.test(t))) return "stat";
    if (DICE.test(t)) return "attack";
    if (OTHER.test(t)) return "stat";
    if (ABILITY.test(t)) return "ability";
    return null;
}

const isProse = (t) => t.replace(/\([^)]*\)/g, " ").split(/\s+/).filter((w) => /^[a-z]{2,}/.test(w) && !VOCAB.has(w.replace(/[^a-z]/g, ""))).length >= 4;

/** A heading: set in another family or clearly larger than body text, or a short line in capitals. */
function isHeading(doc, l) {
    if (l.text.length > 80 || !/[A-Za-z]{2}/.test(l.text)) return false;
    if (/^JSL/i.test(l.fam) || l.italic) return false; // epigraphs and flavour text
    if (/^["“”'‘—–]/.test(l.text) && !/^["“][^"”]+["”] [A-Z]/.test(l.text)) return false;
    const other = l.fam !== doc.stats.bodyFamily && !/^JSL/i.test(l.fam);
    if (l.size >= doc.stats.bodySize * 1.25 && !l.italic) return true;
    if (other && !l.italic) return true;
    return /^[A-Z][A-Z '’.,&()\-\d]{3,}$/.test(l.text) && l.text.length < 50 && l.size !== doc.stats.bodySize;
}

/** Find runs of stat lines: {start, end, lines} with at least one ability and two derived statistics. */
function findRuns(doc, L) {
    const kinds = L.map((l) => (isRunningHead(l) ? "skip" : classify(fixSmallCaps(l.text))));
    const runs = [];
    let i = 0;
    while (i < L.length) {
        if (!kinds[i] || kinds[i] === "skip") {
            i++;
            continue;
        }
        const lines = [];
        let last = i;
        let sawStats = false;
        for (let j = i; j < L.length && j < i + 110; j++) {
            const l = L[j];
            const k = kinds[j];
            if (k === "skip") continue;
            const prev = lines.at(-1);
            if (prev && l.page > prev.page + 1) break;
            if (k === "head-abilities" && sawStats) break;
            // a second Combat Defense line belongs to the next block (two blocks can meet at a column break)
            if (k === "stat" && /combat\s+defen/i.test(l.text) && lines.some((x) => /combat\s+defen/i.test(x.text) && (x.page !== l.page || x.col !== l.col))) break;
            if (k) {
                // a fresh list of abilities after a full block belongs to the next character
                if (k === "stat") sawStats = true;
                lines.push(l);
                last = j;
                continue;
            }
            if (sawStats && l.fam !== doc.stats.bodyFamily && isHeading(doc, l) && kinds[j + 1] === "ability" && lines.some((x) => DICE.test(x.text))) break;
            if (isHeading(doc, l) && !(prev && l.size <= prev.size + 0.1)) break;
            const sameFlow = prev && prev.page === l.page && prev.col === l.col;
            const gap = sameFlow ? l.y - prev.y : 0;
            const prevKind = prev && kinds[prev.idx];
            const wrapped = sameFlow && gap < l.size * 1.4 && (/^gear\b/i.test(l.text) || (prevKind === "label" && !isBody(doc, l)));
            if (wrapped) {
                lines.push(l);
                last = j;
                continue;
            }
            if (isProse(l.text) || gap > l.size * (prevKind?.startsWith("head-") ? 3.6 : 2.6)) break;
            // wrapped cells and list continuations: keep only when more stat lines follow, or close below the last one
            const more = kinds.slice(j + 1, j + 4).some((x, n) => x && x !== "skip" && !isProse(L[j + 1 + n].text));
            const tail = sameFlow && gap < l.size * 1.75 && Math.abs(l.size - prev.size) < 1.1 && j - last <= 3;
            if (!more && !tail) break;
            if (!more && isBody(doc, l) && !isBody(doc, prev) && l.text.split(" ").length > 6) break;
            lines.push(l);
        }
        const text = lines.map((l) => fixSmallCaps(l.text)).join("\n");
        const stats = Object.values(STAT).filter((r) => r.test(text.replace(/\n/g, " "))).length;
        const abilities = (text.match(new RegExp(ABILITY.source, "gi")) ?? []).length;
        const attacks = lines.filter((l) => DICE.test(l.text) && /damage/i.test(text)).length;
        if ((abilities && stats >= 2) || (abilities >= 4 && (stats || attacks)) || (stats >= 3 && attacks)) {
            runs.push({start: i, end: last, lines});
            i = last + 1;
        } else i++;
    }
    return joinSplitRuns(doc, L, kinds, runs);
}

/**
 * A sidebar across the page can separate a block's abilities from its statistics. Pair each run that has no
 * abilities with the list of abilities printed just above it in the same column.
 */
function joinSplitRuns(doc, L, kinds, runs) {
    const used = new Set(runs.flatMap((r) => r.lines));
    for (let i = 0; i < L.length; i++) {
        if (used.has(L[i]) || kinds[i] !== "stat" || !STAT.combat.test(fixSmallCaps(L[i].text))) continue;
        const first = L[i];
        const above = L.filter((l) => l.page === first.page && l.col === first.col && l.y < first.y && l.y > first.y - 70 && kinds[l.idx] === "ability" && !used.has(l));
        if (above.length < 2) continue;
        const lines = [...above, first];
        let end = i;
        for (let j = i + 1; j < L.length && kinds[j] && kinds[j] !== "skip" && L[j].col === first.col; j++) {
            lines.push(L[j]);
            end = j;
        }
        runs.push({start: above[0].idx, end, lines});
        for (const l of lines) used.add(l);
    }
    return runs.sort((a, b) => a.start - b.start);
}

/* ------------------------------------------------------------ canonical text */

const sameCell = (a, b) => a.page === b.page && a.col === b.col;

/** Attach wrapped cell fragments to the nearest row of `rows` (tables centre multi-line cells on the row). */
function attachFragments(rows, frags, maxDy) {
    const out = new Map(rows.map((r) => [r, []]));
    for (const f of frags) {
        const near = rows.filter((r) => sameCell(r, f)).map((r) => ({r, dy: Math.abs(r.y - f.y)})).filter((x) => x.dy <= maxDy).sort((a, b) => a.dy - b.dy)[0];
        if (near) out.get(near.r).push(f);
    }
    return out;
}

const joinCells = (parts) => parts.map((p) => cleanText(p)).filter(Boolean).reduce((a, b) => {
    if (!a) return b;
    if (/[A-Za-z]-$/.test(a)) return a + b;
    return /[,;(]$/.test(a) || /^[a-z(+]/.test(b) || /\b(Long|Close|Reload)$/.test(a) ? `${a} ${b}` : `${a}, ${b}`;
}, "");

/** "Agility 3 (Quickness 1B)", with specialties from parentheses or from a table's second column. */
export function abilityText(lines) {
    const rows = lines.filter((l) => ABILITY.test(l.text));
    const oneEach = rows.filter((l) => (l.text.match(new RegExp(ABILITY.source, "gi")) ?? []).length === 1 && !/\(.*\dB/.test(l.text)).length;
    const table = rows.length >= 3 && oneEach >= rows.length * 0.75;
    let joined;
    if (table) {
        const frags = attachFragments(rows, lines.filter((l) => !rows.includes(l)), 16);
        joined = rows.map((r) => {
            const parts = [...frags.get(r), r].sort((a, b) => a.y - b.y);
            const own = r.text.match(new RegExp(`^(.*?\\b(?:${ABILITY_RX})\\s*(?:\\([^)]*\\)\\s*)?\\d+)\\s*(.*)$`, "i"));
            const specs = joinCells(parts.map((p) => (p === r ? own?.[2] ?? "" : p.text))).replace(/^[—–-]+$/, "").replace(/^[—–]\s*,?\s*/, "");
            const plain = specs.replace(/^\(|\)$/g, "").trim();
            return `${own?.[1] ?? r.text}${plain ? ` (${plain})` : ""}`;
        }).join(", ");
    } else joined = dehyphen(lines.map((l) => l.text).join(" "));
    joined = fixSmallCaps(joined);
    // misprints: "Agility 4, (Dodge 2B)" and a list of specialties that is never closed before the next ability
    joined = joined.replace(/\(\s*,\s*/g, "(").replace(/(\d),\s*\(/g, "$1 (").replace(new RegExp(`(\\([^()]*\\dB)\\s*,\\s*(?=(?:${ABILITY_RX})\\s+\\d)`, "gi"), "$1), ");
    const out = [];
    const rx = new RegExp(`\\b(${ABILITY_RX})\\s*(?:\\(([^)]*)\\)\\s*)?(\\d+)\\s*(?:\\(((?:[^()]|\\([^()]*\\))*)\\)?)?`, "gi");
    for (const m of joined.matchAll(rx)) {
        const specs = [m[2], m[4]].filter(Boolean).join(", ").replace(/[()]/g, "").replace(/[\s,]+$/, "");
        out.push(`${fixCase(m[1])} ${m[3]}${specs ? ` (${fixCase(specs)})` : ""}`);
    }
    return out.join(", ");
}

/** One line per attack: "Longsword 4D+1B 5 damage Fast, Reach 1". */
export function attackLines(lines) {
    const rows = lines.filter((l) => DICE.test(l.text));
    const frags = attachFragments(rows, lines.filter((l) => !rows.includes(l)), 15);
    return rows.map((r) => {
        const own = fixSmallCaps(r.text);
        const m = own.match(DICE);
        const diceX = r.words?.find((w) => /^\d+D/i.test(w.s))?.x ?? r.x0;
        const parts = [...frags.get(r), r].sort((a, b) => a.y - b.y || a.x0 - b.x0);
        const names = [];
        const right = [];
        for (const p of parts) {
            if (p === r) {
                names.push(own.slice(0, m.index));
                right.push(own.slice(m.index + m[0].length));
                continue;
            }
            const nw = (p.words ?? []).filter((w) => w.x1 < diceX);
            const rw = (p.words ?? []).filter((w) => w.x1 >= diceX);
            if (nw.length) names.push(fixSmallCaps(nw.map((w) => w.s).join(" ")));
            if (rw.length) right.push(fixSmallCaps(rw.map((w) => w.s).join(" ")));
        }
        let quals = joinCells(right.map((t) => t.replace(/^[\s,;:]+/, "")));
        const dmg = quals.match(/(\d+)\s*damage/i);
        if (dmg) quals = `${quals.slice(0, dmg.index)}, ${quals.slice(dmg.index + dmg[0].length)}`;
        quals = quals.split(/\s*[,;]\s*/).filter((q) => q && !/^[—–.-]+$/.test(q)).join(", ");
        const name = fixCase(cleanText(names.join(" ")).replace(/[:,]\s*$/, "").replace(/^h eavy/i, "Heavy"));
        if (!name && !dmg) return null;
        return `${name || "Attack"} ${m[1]}D${m[2].replace(/\s+/g, "").replace(/[–−]/g, "-").toUpperCase()}${dmg ? ` ${dmg[1]} damage` : ""}${quals ? ` ${fixCase(quals)}` : ""}`;
    }).filter(Boolean);
}

/** Turn a run into the canonical stat block text (without the name). */
function canonical(run) {
    const zones = {abilities: [], stats: [], arms: [], labels: []};
    let zone = "abilities";
    let label = null;
    for (const l of run.lines) {
        const t = fixSmallCaps(cleanText(l.text));
        const k = classify(t);
        if (/^all others \d$/i.test(t)) continue;
        if (k?.startsWith("head-")) {
            zone = {"head-abilities": "abilities", "head-attributes": "stats", "head-arms": "arms", "head-qualities": "abilities"}[k];
            label = null;
            continue;
        }
        if (k === "label") {
            const m = t.match(LABEL);
            label = {name: (m[1] ?? m[2]).toLowerCase(), text: [t.replace(LABEL, "").trim()], last: l};
            zones.labels.push(label);
            continue;
        }
        if (k === "stat" || k === "attack") label = null;
        if (label && !k) {
            if (!sameCell(label.last, l) || l.y - label.last.y < l.size * 1.9) {
                label.text.push(label.name === "personal" ? t.replace(/^gear\s+/i, "") : t);
                label.last = l;
                continue;
            }
            label = null;
        }
        if (k === "stat" && zone === "arms" && /\bBulk\s+\d/i.test(t) && !/\bAR\b|Move|Sprint|Health|Defen[cs]e \d/i.test(t)) {
            zones.arms.push(l); // the wrapped qualities of a heavy weapon ("Bulk 2, Impale, Mounted,")
            continue;
        }
        if (k === "attack") zone = "arms";
        else if (k === "stat") zone = "stats";
        else if (k === "ability" && zone !== "arms") zone = zone === "stats" && zones.stats.length ? "stats" : "abilities";
        zones[zone].push(l);
    }
    // armor lines sit with the weapons in some books and with the attributes in others
    const armsText = zones.arms.filter((l) => !DICE.test(l.text) && /\bAR\s*\d/i.test(l.text));
    zones.stats.push(...armsText);
    zones.arms = zones.arms.filter((l) => !armsText.includes(l));
    const firstRow = zones.arms.find((l) => DICE.test(l.text));
    // cell fragments just above the first weapon row were read as part of the attributes
    if (firstRow) {
        const stray = zones.stats.filter((l) => sameCell(l, firstRow) && !classify(fixSmallCaps(l.text)) && firstRow.y - l.y < 26 && firstRow.y > l.y);
        const bulk = zones.stats.filter((l) => sameCell(l, firstRow) && /\b(Bulk \d|Damage)\b/i.test(l.text) && !/\bAR\b|Movement|Sprint/i.test(l.text) && Math.abs(firstRow.y - l.y) < 15);
        for (const l of [...stray, ...bulk]) {
            zones.stats = zones.stats.filter((x) => x !== l);
            if (!zones.arms.includes(l)) zones.arms.push(l);
        }
    }
    const stats = fixSmallCaps(zones.stats.map((l) => l.text).join(" ")).replace(/[❂•]/g, " ").replace(/[–−]/g, "-").replace(/\s+/g, " ");
    const both = stats.match(/Combat Intrigue (\d+)\*? (\d+)/i);
    const value = (k) => stats.match(STAT[k])?.[1];
    const out = [abilityText(zones.abilities)];
    const cd = both?.[1] ?? value("combat");
    const id = both?.[2] ?? value("intrigue");
    if (cd) out.push(`Combat Defense ${cd}`);
    if (id) out.push(`Intrigue Defense ${id}`);
    if (value("health")) out.push(`Health ${value("health")}`);
    if (value("composure")) out.push(`Composure ${value("composure")}`);
    const move = stats.match(/\bMove(?:ment)?\s*:?\s*(\d+)/i)?.[1];
    if (move) out.push(`Movement ${move}`);
    const destiny = stats.match(/\bDestiny(?:\s+Points?)?\s*:?\s+(\d+)/i)?.[1];
    if (destiny) out.push(`Destiny Points ${destiny}`);
    const ar = stats.match(/\bAR\s*:?\s*(\d+)\s*(?:\(([^)]+)\))?/i);
    if (ar && Number(ar[1]) > 0) {
        const named = zones.stats.map((l) => fixSmallCaps(cleanText(l.text)).match(/^(?:.*❂\s*)?([A-Za-z][A-Za-z ,'’/()-]+?)\s*:\s*AR\s*\d/i)?.[1]).find(Boolean);
        const ap = stats.match(/\bAP\s*:?\s*(-?\d+)/i)?.[1] ?? "0";
        const bulk = stats.match(/\bAR\s*:?\s*\d.{0,40}?\bBulk\s*:?\s*(\d+)/i)?.[1] ?? "0";
        out.push(`${fixCase(named ?? ar[2] ?? "Natural Armor")}: AR ${ar[1]} AP ${ap} Bulk ${bulk}`);
    }
    out.push(...attackLines(zones.arms));
    for (const l of zones.labels) {
        const text = fixSmallCaps(dehyphen(l.text.join(" "))).replace(/\s*,(\s*,)+/g, ",").replace(/[\s,.]+$/, "");
        if (!text || /^none$/i.test(text)) continue;
        const kind = /^benefit|^qualit/.test(l.name) ? "Benefits" : /^drawback/.test(l.name) ? "Drawbacks" : "Equipment";
        out.push(`${kind}: ${text}`);
    }
    return out.filter(Boolean);
}

/* ----------------------------------------------------------------- names */

const ROLE_SUFFIX = /\s+((?:primary|secondary|tertiary)\s+character)(?:s|[a-z]*)$/i;
const NOT_A_NAME = /^(abilities|attributes|arms|statistics|qualities|equipment|weapons|setup|example|specialty|quality|table\b|other gear|combat\b|intrigue\b)/i;
const CLASS = "(?:Fighter|Leader|Schemer|Expert|Rogue|Warrior|Noble|Knight|Godsworn)";
const AGE_ROLE = new RegExp(`\\s*\\b((?:Youth|Adolescent|Young Adult|Adult|Middle-?Aged?|Very Old|Old|Venerable)(?:\\s+${CLASS}(?:\\s*/\\s*${CLASS})?)?)$`, "i");
const ROLE_WORD = /^(heir|maester|squire|retainer|anointed|godsworn|knight|captain|guard|innkeeper|merchant|sellsword|noble|beast|rogue|eldest|middle|youngest|young|maid|servant|bandits?|drunken|serving|stable|septon|septa|lord|lady|steward|castellan|master-at-arms)$/i;
const PREFIX = new Set(["ser", "lord", "lady", "maester", "septon", "septa", "king", "queen", "prince", "princess", "grand", "magister", "brother", "sister", "old", "young", "little", "big"]);

/** The whole book in one string, for checking which words of a header are a name. */
function corpus(doc) {
    return (doc.corpus ??= ` ${doc.lines.filter((l) => isBody(doc, l)).map((l) => l.text).join(" ").replace(/(\w)- (?=[a-z])/g, "$1").replace(/[’]/g, "'")} `);
}

/**
 * Split "DAG MOLESKIN INNKEEPER" into name and role: the name is the longest start of the header that the
 * running text uses as a name ("Dag Moleskin is a fat, ruddy...").
 */
function splitName(doc, header) {
    let text = cleanText(header).replace(/\s*\bstatistics$/i, "").replace(/\s*\(\d+\)$/, "").replace(/[:.]$/, "");
    const suffix = text.match(ROLE_SUFFIX);
    if (suffix) return {name: fixCase(text.slice(0, suffix.index)), role: fixCase(suffix[1])};
    const small = /[a-z]/.test(text) && !/[a-z][A-Z]/.test(text) && !/[A-Z]{2}/.test(text);
    // "NAME ROLE ❂ AGE"
    const [main, ...extra] = text.split(/\s*❂\s*/);
    text = fixCase(main);
    const tail = extra.map(fixCase).join(", ");
    const withTail = (r) => [r, tail].filter(Boolean).join(", ");
    const age = text.match(AGE_ROLE);
    if (age && age.index > 0) {
        const name = text.slice(0, age.index).trim().split(" ");
        const more = [];
        while (name.length > 2 && ROLE_WORD.test(name.at(-1))) more.unshift(name.pop());
        return {name: name.join(" "), role: withTail([...more, age[1]].join(" "))};
    }
    const words = text.split(" ");
    if (small || words.length < 2 || (/^["“]/.test(text) && words.length <= 3)) return {name: text, role: tail};
    const body = corpus(doc);
    const seen = (start) => body.split(new RegExp(`(?<=\\W)${start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=\\W)`)).length - 1;
    let take = 0;
    for (let n = words.length; n >= 1 && !take; n--) {
        const start = words.slice(0, n).join(" ");
        if (n === 1 && (PREFIX.has(start.toLowerCase()) || words.length > 2)) break;
        // creatures are named in lower case in running text ("a wild boar")
        const hits = seen(start) + (n > 1 ? seen(start.charAt(0) + start.slice(1).toLowerCase()) + seen(start.toLowerCase()) : 0);
        if (hits && !(n === 1 && !ROLE_WORD.test(words[1]))) take = n;
    }
    if (!take) {
        const cut = words.findIndex((w, i) => i > 0 && ROLE_WORD.test(w));
        take = /^(the|and|of)$/i.test(words[1]) ? 3 : cut > 0 && !(cut === 1 && PREFIX.has(words[0].toLowerCase())) ? cut : PREFIX.has(words[0].toLowerCase()) ? 3 : words.length > 2 ? 2 : words.length;
        if (PREFIX.has(words[0].toLowerCase())) take = Math.min(take, 3);
        if (/^the$/i.test(words[0]) && words.length <= 3) take = words.length;
    }
    // "Michael Kraft & Thomas Hen Hired Swords": the second name belongs to the name as well
    if (/^(&|and)$/i.test(words[take - 1])) take--;
    if (/^(&|and)$/i.test(words[take] ?? "") && take + 1 < words.length) {
        const rest = words.slice(take + 1);
        const second = rest.length === 3 && !PREFIX.has(rest[0].toLowerCase()) && !corpus(doc).includes(rest.slice(0, 2).join(" ")) ? {name: rest[0], role: rest.slice(1).join(" ")} : splitName(doc, rest.join(" ").toUpperCase());
        return {name: `${words.slice(0, take + 1).join(" ")} ${second.name}`, role: withTail(second.role)};
    }
    while (take > 1 && /^(of|to|the|&|and|from)$/i.test(words[take - 1])) take--;
    return {name: words.slice(0, take).join(" ").replace(/,$/, ""), role: withTail(words.slice(take).join(" "))};
}

/** A wrapped header whose name continues on the second line ("IRIS PROSTITUTE/ | DANNETT DAUGHTER OF..."). */
function wrappedName(doc, a, b) {
    const body = corpus(doc);
    const [aw, bw] = [a, b].map((l) => fixCase(gluedWords(l).map((w) => w.s).join(" ")).split(" "));
    for (let i = aw.length; i >= 1; i--) {
        for (let j = Math.min(2, bw.length); j >= 1; j--) {
            const name = [...aw.slice(0, i), ...bw.slice(0, j)].join(" ");
            if (body.includes(` ${name}`)) return {name, role: [...aw.slice(i), ...bw.slice(j)].join(" ")};
        }
    }
    return headerCells(a, b);
}

/** Words of a line with touching fragments joined (small caps are often set as separate runs). */
export function gluedWords(l, gap = 0.12) {
    const out = [];
    for (const w of l.words ?? []) {
        const p = out.at(-1);
        if (p && w.x - p.x1 < Math.max(w.size, p.size) * gap) {
            p.s += w.s;
            p.x1 = w.x1;
        } else out.push({s: w.s, x: w.x, x1: w.x1, size: w.size});
    }
    return out;
}

/** A header set as two wrapped cells side by side (name on the left, role on the right). */
function headerCells(a, b) {
    const aw = gluedWords(a);
    const bw = gluedWords(b);
    for (const w of bw.slice(1)) {
        const twin = aw.slice(1).find((x) => Math.abs(x.x - w.x) < 4);
        if (!twin) continue;
        const cell = (l, x, left) => l.filter((q) => (left ? q.x < x - 1 : q.x >= x - 1)).map((q) => q.s).join(" ");
        const name = `${cell(aw, twin.x, true)} ${cell(bw, w.x, true)}`;
        const role = `${cell(aw, twin.x, false)} ${cell(bw, w.x, false)}`;
        return {name: fixCase(name), role: fixCase(role)};
    }
    return null;
}

/** Text of a line, with letters that were set one by one put back together ("L I G Ht" -> "Light"). */
function lineText(l) {
    if (!/(^| )[A-Za-z] [A-Za-z]{1,2} |\b[a-z]{2,} ?[A-Z] /.test(`${l.text} `) || (l.words ?? []).length < 2) return l.text;
    return cleanText(gluedWords(l, 0.2).map((w) => w.s).join(" "));
}

/**
 * Every stat block in the book.
 * @returns {object[]} npc and pc entries {kind, name, role, text, description, page, source, chapter}
 */
export function findStatBlocks(doc, book, skipPages = new Set()) {
    const L = withChapters(doc);
    const original = new Map();
    for (const l of L) {
        const t = lineText(l);
        if (t !== l.text) {
            original.set(l, l.text);
            l.text = t;
        }
    }
    const runs = findRuns(doc, L);
    const inRun = new Set(runs.flatMap((r) => r.lines));
    const headings = L.filter((l) => !inRun.has(l) && !isRunningHead(l) && isHeading(doc, l) && !NOT_A_NAME.test(fixSmallCaps(l.text)));
    const forms = new Set(L.filter((l) => /^(weapon )?test dice\b|weapon damage & qualities/i.test(l.text)).map((l) => l.page));
    const out = [];
    for (const run of runs) {
        // name: the nearest heading above in reading order
        let head = null;
        for (let k = run.start - 1; k >= 0 && k > run.start - 70; k--) {
            const l = L[k];
            if (inRun.has(l)) break;
            if (headings.includes(l)) {
                head = l;
                break;
            }
        }
        // a header that wraps: join the line above when it is set the same way and sits right on top
        let headText = head?.text ?? "";
        let cells = null;
        const above = head && L[head.idx - 1];
        if (above && headings.includes(above) && above.fam === head.fam && Math.abs(above.size - head.size) < 0.2 && sameCell(above, head) && head.y - above.y < head.size * 1.45) {
            headText = `${above.text} ${headText}`;
            cells = wrappedName(doc, above, head);
        }
        // a sheet whose subtitle is only an age and role ("Adolescent Rogue"): the name is the title above it
        const title = head && AGE_ROLE.exec(fixCase(headText))?.index === 0 && headings.filter((h) => h.idx < head.idx && h.idx > head.idx - 4 && h.size >= head.size).at(-1);
        const {name, role} = title ? {name: fixCase(title.text), role: fixCase(headText)} : cells ?? (head ? splitName(doc, headText) : {name: "", role: ""});
        const lines = canonical(run);
        if (!/^[A-Z][A-Za-z ]+ \d/.test(lines[0] ?? "") || !new RegExp(`^(${ABILITY_RX}) \\d`).test(lines[0])) continue; // no abilities: a ship, a unit or an example
        // fillable character sheets are laid out as forms; the same characters appear as plain blocks elsewhere
        if (forms.has(run.lines[0].page) || skipPages.has(run.lines[0].page)) continue;
        const finalName = repairName(name, headings, run) || `Unnamed (p. ${run.lines[0].printed})`;
        const key = nameKey(finalName);
        // description: text under the character's own heading nearby, or the paragraphs right after the block
        const own = headings.filter((h) => h !== head && Math.abs(h.page - run.lines[0].page) <= 2 && nameKey(h.text) === key)
            .sort((a, b) => Math.abs(a.idx - run.start) - Math.abs(b.idx - run.start))[0];
        const collect = (from, size) => {
            const got = [];
            for (let j = from; j < L.length && got.length < 70; j++) {
                const l = L[j];
                if (isRunningHead(l) || run.lines.includes(l)) continue;
                if (inRun.has(l)) break;
                if (headings.includes(l) && l.size >= size - 0.1) break;
                if (isBody(doc, l) || headings.includes(l)) got.push(l);
            }
            return got;
        };
        let desc = own ? collect(own.idx + 1, own.size) : [];
        if (!desc.length && head && run.start - head.idx > 1) desc = L.slice(head.idx + 1, run.start).filter((l) => isBody(doc, l));
        if (!desc.length) desc = collect(run.end + 1, doc.stats.bodySize * 1.1);
        out.push({
            // archetype sheets and characters with an age line of their own are made for players
            kind: title || /❂/.test(headText) || /pre-?generated|archetypes/i.test(run.lines[0].chapterInfo?.title ?? "") ? "pc" : "npc", name: finalName, role, text: [finalName, role, ...lines].filter(Boolean).join("\n"),
            description: desc.length ? paragraphs(doc, desc) : "", page: run.lines[0].printed, source: pageRef(book, run.lines[0]),
            chapter: run.lines[0].chapterInfo?.title ?? "", span: [run.start, run.end]
        });
    }
    return uniqueNames(out);
}

/** A header that lost its first letter to a decorative initial ("eor Mormont"): use the full heading nearby. */
function repairName(name, headings, run) {
    if (!name) return "";
    const low = name.toLowerCase();
    const full = headings.find((h) => Math.abs(h.page - run.lines[0].page) <= 2 && h.text.length === name.length + 1 && h.text.toLowerCase().endsWith(low));
    return full ? fixCase(full.text) : name;
}

/** Identical blocks are merged; different characters sharing a name get their page number. */
function uniqueNames(entries) {
    const byName = new Map();
    const out = [];
    for (const e of entries) {
        const key = nameKey(e.name);
        const same = byName.get(key);
        if (!same) {
            byName.set(key, [e]);
            out.push(e);
            continue;
        }
        const body = (x) => x.text.split("\n").slice(x.role ? 2 : 1).join("\n");
        const twin = same.find((x) => body(x) === body(e));
        if (twin) {
            if (e.description.length > twin.description.length) twin.description = e.description;
            continue;
        }
        const plain = e.name;
        // "Sand Manta, Sow" and "Sand Manta, Bull": told apart by what follows the name
        const label = (x) => x.role && x.role.split(" ").length <= 2 && x.role !== (x === e ? same[0] : e).role;
        if (same.length === 1 && label(e) && label(same[0]) && same[0].name === plain) {
            same[0].text = same[0].text.replace(plain, `${plain}, ${same[0].role}`);
            same[0].name = `${plain}, ${same[0].role}`;
            e.name = `${plain}, ${e.role}`;
        } else e.name = `${plain} (p. ${e.page})`;
        if (same.some((x) => x.name === e.name)) e.name = `${plain} (p. ${e.page}, ${same.length + 1})`;
        e.text = e.text.replace(plain, e.name);
        same.push(e);
        out.push(e);
    }
    return out;
}
