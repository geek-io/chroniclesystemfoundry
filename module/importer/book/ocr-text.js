/**
 * Turns OCR output into the page model the book reader uses, and repairs what OCR gets wrong.
 *
 * Chronicle System books set their statistics in small caps, which OCR reads as odd mixtures ("InTRIGUE
 * Derense"). The rules use a small, fixed vocabulary, so words on lines of statistics are matched to the
 * nearest rules word; ordinary prose is left as read.
 *
 * Pure ES module: no Foundry or browser globals, so it runs in Node for testing.
 */

const list = (t) => t.trim().split(/\s+/);

/** Words that only appear with a number: they mark a line of statistics. */
const STRONG = list(`agility handling athletics awareness cunning deception endurance fighting healing knowledge language marksmanship
    persuasion status stealth survival thievery warfare will defense health composure movement sprint destiny bulk`);

const WORDS = [...STRONG, ...list(`animal combat intrigue points armor damage benefits drawbacks requires qualities abilities attributes arms statistics personal gear other none move
    acrobatics balance contortions dodge quickness charm drive ride train climb jump run strength swim throw empathy notice decipher logic memory act bluff cheat disguise
    resilience stamina axes bludgeons brawling fencing long blades blade pole-arms shields short spears diagnose treat ailment injury education research streetwise bows crossbows
    siege thrown bargain convince incite intimidate seduce taunt breeding reputation stewardship tournaments blend-in sneak forage hunt hunting orientation track pick lock sleight hand
    steal command strategy tactics coordinate courage dedication common tongue
    adaptable close defensive entangling fast fragile grab impale mounted off-hand piercing powerful range reach reload lesser greater set charge shattering slow staggering two-handed
    unwieldy vicious yards
    sword longsword bastard greatsword dagger dirk stiletto knife spear shield large tower buckler battleaxe axe hatchet mace flail morningstar hammer warhammer maul club cudgel
    quarterstaff halberd poleaxe lance tourney war boar frog trident javelin sling longbow bow crossbow light medium heavy myrish arakh gauntlet fist left-hand small whip bite claws gore
    robes vestments padded leather soft hard bone wood ring ringmail mail hide breastplate scale splint brigandine half plate full clothing natural
    youth adolescent young adult middle-aged old venerable fighter leader schemer expert rogue warrior noble knight
    ability fate heritage martial social sorcerous flaw
    ranking minor major great landed castle lands motto virulence frequency toxicity diagnosis recovery mastery focus head house numbers dragons gold silver scabbard sheath signet ring courser destrier rouncey saddle quiver arrows bolts dice test rating penalty equipment weapons injuries hand ingested inhaled contact injury routine challenging formidable`)];
export const DICTIONARY = [...new Set(WORDS)];
const STRONG_SET = new Set([...STRONG, "combat", "intrigue", "animal"]);

/** Letters small-caps OCR confuses with each other. */
const LOOKALIKE = ["cegoqd", "frtpy", "iltrj1f", "hnmwbk", "uvnw", "sae8", "bdhp", "xkw", "szg5"];
const alike = (a, b) => LOOKALIKE.some((g) => g.includes(a) && g.includes(b));

/** Edit distance with cheap look-alike swaps. */
function distance(a, b, limit) {
    let prev = Array.from({length: b.length + 1}, (_, j) => j * 0.8);
    for (let i = 1; i <= a.length; i++) {
        const row = [i * 0.8];
        let best = row[0];
        for (let j = 1; j <= b.length; j++) {
            const swap = a[i - 1] === b[j - 1] ? 0 : alike(a[i - 1], b[j - 1]) ? 0.4 : 1;
            row[j] = Math.min(prev[j - 1] + swap, prev[j] + 0.8, row[j - 1] + 0.8);
            best = Math.min(best, row[j]);
        }
        if (best > limit) return Infinity;
        prev = row;
    }
    return prev[b.length];
}

/**
 * The entry of `words` closest to `word`, or null when nothing is close or two are equally close.
 * @param {number} [tolerance]  Allowed distance per letter.
 */
export function nearest(word, words = DICTIONARY, tolerance = 0.3) {
    const w = word.toLowerCase();
    if (w.length < 3) return null;
    let best = null;
    let second = Infinity;
    for (const cand of words) {
        const c = cand.toLowerCase();
        if (c === w) return cand;
        if (Math.abs(c.length - w.length) > 3) continue;
        const limit = Math.max(c.length, 4) * tolerance;
        const d = distance(w, c, limit);
        if (d > limit) continue;
        if (!best || d < best.d) {
            second = best?.d ?? Infinity;
            best = {cand, d};
        } else second = Math.min(second, d);
    }
    return best && best.d < second - 0.05 ? best.cand : null;
}

const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const SECTIONS = ["abilities", "qualities", "attributes", "benefits", "drawbacks"];
const CATEGORIES = ["ability", "fate", "heritage", "martial", "social", "sorcerous"];
/** Short words that belong on lines of statistics; other scraps are specks of artwork. */
const LITTLE = new Set(list("ar ap of in or to and the w/ with all i ii iii iv v a an ser cp ss gd sd gp lb lbs per by at on for none bow axe war"));
const isMixed = (w) => /[a-z][A-Z]|[A-Z]{2}[a-z]/.test(w);
const digitOf = (c) => ({O: "0", o: "0", S: "5", s: "5", I: "1", l: "1", "|": "1", i: "1", Z: "2", z: "2", B: "8", G: "6", A: "4"})[c] ?? c;

/** Split run-together statistics ("AR4", "AP-2", "Bulk0", "DEFENSE7") into separate words. */
function splitWord(s) {
    let m = s.match(/^(AR|AP)([-–—]?)([0-9OSIlo]{1,2})([,.;:)]*)$/);
    if (m) return [m[1], `${m[2] ? "-" : ""}${[...m[3]].map(digitOf).join("")}${m[4]}`];
    m = s.match(/^([A-Za-z]{3,}:?)([-–—]?\d{1,2}[,.;)]*)$/);
    if (m) return [m[1], m[2]];
    m = s.match(/^([A-Za-z]{3,}),([A-Za-z(].*)$/);
    if (m) return [`${m[1]},`, m[2]];
    return [s];
}

/** Dice and bonus dice: "SD+1B" -> "5D+1B", "(… 18)" -> "1B". */
function fixDice(s, statLine) {
    let t = s.replace(/^([(]?)([SIlZ|A])(D(?:[+]\w{2})?)/, (m, p, d, rest) => p + digitOf(d) + rest)
        .replace(/([+-])([SIlZ|])([BD])\b/g, (m, sign, d, k) => sign + digitOf(d) + k)
        .replace(/^(\d[Dd])[+*t](\d)[B8]/, "$1+$2B").replace(/^(\d)d/, "$1D");
    if (statLine) t = t.replace(/^[(]?[IlSZ|]B(?=[,;.)]*$)/, (m) => m.replace(/[IlSZ|](?=B)/, digitOf)).replace(/^(\d)[8b](?=[,;.)]*$)/, "$1B");
    return t;
}

/**
 * Correct one OCR line. Words keep their boxes; a word split in two shares its box.
 * @param {{s: string, x: number, x1: number, conf: number}[]} words
 */
export function correctLine(words) {
    if (words.length <= 4) words = words.map((w, i) => (i && /^\+[1-8]$/.test(w.s) && nearest(words[i - 1].s, STRONG) ? {...w, s: w.s.slice(1)} : w));
    let out = words.flatMap((w) => {
        const parts = splitWord(w.s);
        if (parts.length === 1) return [{...w}];
        const total = w.s.length;
        let at = 0;
        return parts.map((s) => {
            const x = w.x + ((w.x1 - w.x) * at) / total;
            at += s.length;
            return {...w, s, x, x1: w.x + ((w.x1 - w.x) * at) / total};
        });
    });
    const parse = (s) => s.match(/^([^A-Za-z]*)([A-Za-z][A-Za-z'’-]*?)([^A-Za-z]*)$/);
    const guess = out.map((w) => {
        const m = parse(w.s);
        return m ? {m, word: nearest(m[2])} : null;
    });
    // a line of statistics: a rules word directly before a number, or several rules words in small caps
    const number = (w) => w && /^[-–(]?[0-9OSIl]{1,2}[,.;)*]*$/.test(w.s);
    const marks = guess.filter((g, i) => g?.word && STRONG_SET.has(g.word) && (number(out[i + 1]) || (/^defense$/.test(g.word) && /combat|intrigue/.test(guess[i - 1]?.word ?? "")))).length;
    const labels = guess.filter((g, i) => i === 0 && g?.word && /^(benefits|drawbacks|requires|ranking|castle|virulence|toxicity)$/.test(g.word) && (/:$/.test(out[i].s) || isMixed(g.m[2]) || /^[A-Z]{4,}$/.test(g.m[2]))).length;
    const known = guess.filter((g) => g?.word).length;
    const dice = out.some((w) => /^[(]?[\dSIl]D([+]\w[B8])?/.test(w.s)) && guess.some((g) => g?.word === "damage" || g?.word);
    const armor = out.some((w, i) => w.s === "AR" && number(out[i + 1]));
    const small = out.filter((w) => isMixed(w.s) || /^[^a-z]*[A-Z]{3,}[^a-z]*$/.test(w.s)).length;
    const stat = marks > 0 || labels > 0 || dice || armor || (known >= 1 && known >= out.length * 0.6 && small >= known * 0.5) || /\d[B8][,)]/.test(out.map((w) => w.s).join(" "));

    out = out.map((w, i) => {
        const g = guess[i];
        let s = w.s;
        // the first word before a rank or total can only be a few things: accept a rougher match
        if (stat && g && !g.word && number(out[i + 1]) && (i === 0 || /[,❂©&@]$|\d$/.test(out[i - 1].s))) g.word = nearest(g.m[2], STRONG, 0.43) ?? g.word;
        if (stat && g && /^ma[il]{1,2}$/i.test(g.m[2]) && (/:/.test(g.m[3]) || out[i + 1]?.s === "AR")) g.word = "mail";
        if (stat && /^[©®@&¢€£%°®]{1,3}$|^[&@©]{1,2}$/.test(s)) return {...w, s: "❂"};
        if (g) {
            const [, pre, core, post] = g.m;
            const mixed = isMixed(core);
            const upper = /^[A-Z'’-]{2,}$/.test(core);
            if (g.word && (stat ? /^[A-Z]/.test(core) || mixed || core.toLowerCase() === g.word : mixed || (upper && core.length > 3))) s = `${pre}${capital(g.word)}${post}`;
            else if (mixed && !/^(Mc|Mac|O')[A-Z]/.test(core)) s = `${pre}${capital(core)}${post}`;
        }
        s = fixDice(s, stat);
        // a lone letter where a rank belongs
        if (stat && guess[i - 1]?.word && STRONG_SET.has(guess[i - 1].word) && /^[OSIl|ZAgB][,.;*]*$/.test(s)) s = (/[gB]/.test(s[0]) ? "8" : digitOf(s[0])) + s.slice(1);
        return {...w, s};
    });
    if (stat) {
        out = out.filter((w, i) => {
            const core = w.s.replace(/[^A-Za-z/]/g, "").toLowerCase();
            if (/\d/.test(w.s) || w.s === "❂" || /^[—–-]$/.test(w.s)) return true;
            if (/^[^A-Za-z]*$/.test(w.s) || /[\\_~=]/.test(w.s)) return false;
            return core.length > 3 || LITTLE.has(core) || (core.length === 3 && (guess[i]?.word || w.conf > 75));
        });
    }
    return {words: out, stat};
}

/**
 * Headings set in ornamental capitals pick up stray brackets and strokes ("[DEADLYASHOT. (Martial"). Returns
 * the cleaned words and a heading level, or null when the line is not one of the headings the reader needs.
 */
function ornateHeading(words) {
    const text = words.map((w) => w.s).join(" ");
    if (text.length > 60) return null;
    const make = (t, level) => ({level, words: t.split(" ").map((s, i, all) => {
        const [a, b] = [words[0].x, words.at(-1).x1];
        const step = (b - a) / t.length;
        const at = all.slice(0, i).join(" ").length + (i ? 1 : 0);
        return {...words[0], s, x: a + at * step, x1: a + (at + s.length) * step};
    })});
    const clean = (t) => t.replace(/^[^A-Za-z"'“]*(?:\d(?=[A-Z]))?/, "").replace(/[[\]{}|~!_\\/<>;:.({]+/g, " ").replace(/\s+/g, " ").trim();
    const stats = text.match(/^(.*?)[^A-Za-z]*[Il1]?STATIS\w{2,6}\W*$/i) ?? text.match(/^(.*?)[^A-Za-z]*S?TATI[SC]T\w{2,4}\W*$/i);
    if (stats && clean(stats[1]).length > 2) return make(`${clean(stats[1])} statistics`, 18);
    const first = text.match(/[A-Za-z]{5,}/)?.[0];
    const section = first && !/:/.test(text) && words.length <= 4 && text.indexOf(first) < 3 ? nearest(first, SECTIONS, 0.25) : null;
    if (section && !/\dB|,/.test(text)) return make(capital(section), 18);
    if (/^\W*ARMS/i.test(text) && /ARMOU?R/i.test(text) && words.length <= 5) return make("Arms & Armor", 18);
    const last = words.length > 1 && words.at(-1).s.replace(/[^A-Za-z]/g, "");
    const category = last && last.length > 3 && nearest(last, CATEGORIES, 0.2);
    const rest = clean(words.slice(0, -1).map((w) => w.s).join(" "));
    if (category && words.length <= 9 && /^[A-Z]/.test(rest) && rest.split(" ").every((w) => /^[A-Z('’]|^(of|the|and|in|to|a)$/i.test(w)) && !/[,\d]/.test(rest)) return make(`${rest} ${capital(category)}`, 14);
    return null;
}

const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);

/**
 * Convert Tesseract blocks to one page of the page model.
 * @param {object[]} blocks   data.blocks from recognize()
 * @param {{width: number, height: number}} image
 * @param {number} n          Page number
 */
export function blocksToPage(blocks, image, n = 1) {
    // scale to an ordinary book page so sizes and gaps mean what they do in a PDF
    const scale = 612 / image.width;
    const lines = [];
    for (const block of blocks ?? []) {
        for (const par of block.paragraphs ?? []) {
            for (const line of par.lines ?? []) {
                const words = (line.words ?? []).map((w) => ({s: w.text.trim(), x: w.bbox.x0 * scale, x1: w.bbox.x1 * scale, y: w.bbox.y0 * scale, y1: w.bbox.y1 * scale, conf: w.confidence}))
                    .filter((w) => w.s && !(/^[^A-Za-z0-9©®@&—–-]+$/.test(w.s)) && !(w.conf < 30 && w.s.length <= 2 && !/\d/.test(w.s)) && !(/^[^A-Za-z0-9]{2,}$/.test(w.s) && !/^[©®@&]{1,2}$/.test(w.s)) && w.x1 - w.x < 500);
                if (!words.length) continue;
                const conf = median(words.map((w) => w.conf));
                if (conf < 25 && words.length < 3) continue; // marks in the artwork
                // height of capitals and digits; lines without any fall back to the tallest letter box
                const tall = words.filter((w) => /[A-Z0-9bdfhklt]/.test(w.s)).map((w) => w.y1 - w.y - (/[gjpqy,;(]/.test(w.s) ? (w.y1 - w.y) * 0.2 : 0));
                lines.push({words, cap: median(tall.length ? tall : words.map((w) => w.y1 - w.y)), y: Math.min(...words.map((w) => w.y)), base: median(words.map((w) => w.y1))});
            }
        }
    }
    const long = lines.filter((l) => l.words.length >= 7).map((l) => l.cap);
    const body = median(long.length >= 3 ? long : lines.map((l) => l.cap)) || 6;
    const items = [];
    for (const l of lines) {
        const ornate = ornateHeading(l.words);
        const {words, stat} = ornate ? {words: ornate.words, stat: false} : correctLine(l.words);
        if (!words.length) continue;
        const text = words.map((w) => w.s).join(" ");
        const letters = text.replace(/[^A-Za-z]/g, "");
        const caps = letters.length > 3 && letters === letters.toUpperCase();
        const ratio = l.cap / body;
        const heading = !!ornate || !stat && words.length <= 9 && (ratio > 1.28 || (caps && ratio > 0.95 && !/\d/.test(text)));
        // body text varies by a pixel or two from line to line: give it one size
        const size = stat && ratio < 2 ? 9 : ornate ? ornate.level : heading ? Math.max(12, Math.round(ratio * 9 * 2) / 2) : ratio > 0.72 && ratio < 1.28 ? 9 : Math.round(ratio * 9 * 2) / 2;
        const top = l.base - size;
        for (const w of words) items.push([w.s, round(w.x), round(top), round(w.x1 - w.x), size, 0, 0, heading ? "OcrDisplay" : "OcrBody", 1]);
    }
    return {n, w: 612, h: round(image.height * scale), items, ocr: true};
}

const round = (v) => Math.round(v * 10) / 10;

/** Match comma-separated names ("Nigar Eves, Great Hunter") to known item names. */
export function correctNames(text, names) {
    if (!names?.length) return text;
    return text.split(/\s*,\s*/).map((part) => {
        const m = part.match(/^([^(]+?)(\s*\(.*)?$/);
        const hit = m && nearest(m[1].trim(), names, 0.3);
        return hit ? `${hit}${m[2] ?? ""}` : part;
    }).join(", ");
}

/** The specialties of each ability, to put back together lists that OCR read out of order. */
const SPECIALTIES = Object.fromEntries(`Agility: Acrobatics, Balance, Contortions, Dodge, Quickness
Animal Handling: Charm, Drive, Ride, Train
Athletics: Climb, Jump, Run, Strength, Swim, Throw
Awareness: Empathy, Notice
Cunning: Decipher, Logic, Memory
Deception: Act, Bluff, Cheat, Disguise
Endurance: Resilience, Stamina
Fighting: Axes, Bludgeons, Brawling, Fencing, Long Blades, Pole-Arms, Shields, Short Blades, Spears
Healing: Diagnose, Treat Ailment, Treat Injury
Knowledge: Education, Research, Streetwise
Language: Common Tongue
Marksmanship: Bows, Crossbows, Siege, Thrown
Persuasion: Bargain, Convince, Incite, Intimidate, Seduce, Taunt
Status: Breeding, Reputation, Stewardship, Tournaments
Stealth: Blend-In, Sneak
Survival: Forage, Hunt, Orientation, Track
Thievery: Pick Lock, Sleight of Hand, Steal
Warfare: Command, Strategy, Tactics
Will: Coordinate, Courage, Dedication`.split("\n").map((l) => l.split(": ")).map(([a, b]) => [a, b.split(", ")]));
const OWNER = new Map(Object.entries(SPECIALTIES).flatMap(([a, all]) => all.map((x) => [x, a])));

/**
 * Rebuild an ability list read by OCR: an ability that ended up among another's specialties becomes its own
 * entry, specialties go to the ability they belong to, and stray marks are dropped. Ranks that could not be
 * read are set to 2, the untrained rank, and reported as unread.
 */
export function regroupAbilities(text) {
    const found = new Map();
    const unread = [];
    const add = (name, rank) => {
        if (!found.has(name)) found.set(name, {rank: rank ?? "2", specs: []});
        else if (rank && found.get(name).rank !== rank && unread.includes(name)) found.get(name).rank = rank;
        if (!rank) unread.push(name);
    };
    const NAMES = Object.keys(SPECIALTIES).join("|");
    const spec = (raw, current) => {
        const part = raw.replace(/[—–_~]+/g, " ").replace(/\s+/g, " ").replace(/^[^A-Za-z(]+|[^A-Za-z0-9)]+$/g, "").trim();
        if (!part || /^all other/i.test(part) || !/[A-Za-z]{3}/.test(part)) return;
        const own = part.match(new RegExp(`^(${NAMES})\\b(?: ([1-8])\\b(?!B))?\\s*(.*)$`));
        if (own) {
            add(own[1], own[2]);
            if (own[3]) spec(own[3], own[1]);
            return;
        }
        const m = part.match(/^(.*?)(?: (\d)B?\b.*)?$/);
        const known = nearest(m[1], [...OWNER.keys()], 0.36);
        const to = found.get(known ? (/^(Charm)$/.test(known) && current === "Persuasion" ? current : OWNER.get(known)) : current) ?? found.get(current);
        const label = `${known ?? m[1]}${m[2] ? ` ${m[2]}B` : ""}`;
        if (to && !to.specs.includes(label)) to.specs.push(label);
    };
    for (const m of text.matchAll(new RegExp(`(${NAMES}) (\\d)(?: \\(([^)]*)\\))?`, "g"))) add(m[1], m[2]);
    for (const m of text.matchAll(new RegExp(`(${NAMES}) (\\d)(?: \\(([^)]*)\\))?`, "g"))) {
        for (const part of (m[3] ?? "").replace(/(\d ?B) (?=[A-Z])/g, "$1, ").split(/\s*,\s*/)) spec(part, m[1]);
    }
    if (!found.size) return {text, unread: []};
    const missing = [...new Set(unread)].filter((a) => found.get(a).rank === "2");
    return {text: [...found].map(([a, f]) => `${a} ${f.rank}${f.specs.length ? ` (${f.specs.join(", ")})` : ""}`).join(", "), unread: missing};
}

const NPC_NAMES = ["Assassin", "Courtier", "Guard", "Footpad", "Gold Cloak", "Hedge Knight", "Knight", "Landed Knight", "Landless Knight", "Maester", "Septon", "Septa", "Sellsword", "Peasant", "Merchant", "Bandit", "Noble", "Squire", "Scout", "Hunter"];
const WEAPON_WORDS = ["Adaptable", "Bulk", "Close Range", "Long Range", "Defensive", "Entangling", "Fast", "Fragile", "Grab", "Impale", "Mounted", "Off-Hand", "Piercing", "Powerful", "Reach", "Reload Lesser", "Reload Greater",
    "Set for Charge", "Shattering", "Slow", "Staggering", "Two-Handed", "Unwieldy", "Vicious"];

/** Weapon qualities after the damage: match each to the rules' list and drop scraps. */
function correctWeapon(line, weapons) {
    const m = line.match(/^(.+?) (\d+D[^ ]*)(?: (\d+) (?:damage|pa?mace)[.,]?)?(.*)$/i);
    if (!m) return line;
    const name = nearest(m[1], weapons, 0.33) ?? m[1].split(" ").map((w) => (nearest(w, DICTIONARY, 0.36) ? capital(nearest(w, DICTIONARY, 0.36)) : w)).join(" ");
    const parts = m[4].split(/\s*,\s*/).map((q) => {
        const k = q.trim().match(/^(.*?)(\s*[+-]?\d+)?$/);
        const hit = nearest(k[1], WEAPON_WORDS, 0.36);
        return hit ? `${hit}${(k[2] ?? "").replace(/^\s*/, k[2] ? " " : "")}` : k[1].length > 3 ? q.trim() : "";
    }).filter(Boolean);
    return `${name} ${m[2]}${m[3] ? ` ${m[3]} damage` : ""}${parts.length ? ` ${parts.join(", ")}` : ""}`;
}

/** "Captured poacher.jpg" -> "Captured Poacher"; "" for camera and scan names ("IMG_2041", "page 12", "3"). */
export function nameFromFile(fileName) {
    const t = String(fileName).replace(/\.\w+$/, "").replace(/[_-]+/g, " ").replace(/\s*\(\d+\)$|\s+copy$/i, "").replace(/(?<=[A-Za-z]{3}) \d{1,3}$/, "").trim();
    if (!/^[A-Za-z' ]{3,40}$/.test(t) || /^(img|image|scan|page|photo|screenshot|untitled|picture|dsc|unnamed)\b/i.test(t)) return "";
    return t.split(/\s+/).map((w, i) => (i && /^(of|the|and|in)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

/**
 * Tidy entries that came from OCR: known names are spelled as in the compendiums, a picture of a single
 * character takes the picture's name, and abilities whose rank could not be read are listed for checking.
 * @param {object[]} entries
 * @param {{names?: Record<string, string[]>, files?: string[], pages?: {n: number, ocr?: boolean, lines: {text: string}[]}[]}} [options]
 *        `files` holds the file name of each page when the pages are pictures; `refs` maps source labels to pages.
 */
export function repairEntries(entries, {names = {}, files = null, pages = [], refs = new Map()} = {}) {
    const read = new Map(pages.filter((p) => p.ocr).map((p) => [p.n, p]));
    const pageOf = (e) => refs.get(e.source) ?? e.page;
    const isCharacter = (e) => e.kind === "npc" || e.kind === "pc";
    for (const e of entries) {
        if (!files && !read.has(pageOf(e))) continue;
        e.ocr = true;
        if (["benefit", "drawback", "weapon", "armor", "poison"].includes(e.kind)) e.name = nearest(e.name, names[e.kind] ?? [], 0.22) ?? e.name;
        const requires = e.kind === "benefit" && !e.requirements && e.description?.match(/<p>(?:<em>)?Requires:? ([^<]{3,120})(?:<\/em>)?<\/p>\s*/);
        if (requires) {
            e.requirements = requires[1].trim();
            e.description = e.description.replace(requires[0], "");
        }
        if (!isCharacter(e)) continue;
        e.unread = [];
        // a running head read as the name
        if (/^ch\w{3,6}\s*\d*\s*:|\n/i.test(e.name)) {
            const rest = e.text.slice(e.text.startsWith(e.name) ? e.name.length : e.text.indexOf("\n"));
            e.name = `Unnamed (p. ${pageOf(e)})`;
            e.text = `${e.name}${rest}`;
        }
        const known = nearest(e.name, names.npc ?? [], 0.3) ?? nearest(e.name, NPC_NAMES, 0.3);
        if (known) e.name = known;
        e.text = e.text.split("\n").map((t, i) => {
            if (!i) return known ?? t;
            const m = t.match(/^(Benefits|Drawbacks): (.*)$/);
            if (m) return `${m[1]}: ${correctNames(m[2], names[m[1] === "Benefits" ? "benefit" : "drawback"])}`;
            if (/^[A-Z][A-Za-z]+(?: Handling)? \d/.test(t) && new RegExp(`^(${Object.keys(SPECIALTIES).join("|")}) \\d`).test(t)) {
                const r = regroupAbilities(t);
                e.unread.push(...r.unread);
                return r.text;
            }
            const armor = t.match(/^(.+?)(: AR \d.*)$/);
            if (armor) return `${nearest(armor[1].replace(/ armou?r$/i, ""), names.armor ?? [], 0.33) ?? armor[1].split(" ").map((w) => (nearest(w, DICTIONARY, 0.36) ? capital(nearest(w, DICTIONARY, 0.36)) : w)).join(" ")}${armor[2]}`;
            return / \d+D/.test(t) ? correctWeapon(t, names.weapon ?? []) : t;
        }).join("\n");
    }
    for (const [n, page] of read) {
        const here = entries.filter((e) => isCharacter(e) && pageOf(e) === n);
        if (here.length !== 1) continue;
        const [e] = here;
        const lines = page.lines.map((l) => l.text);
        if (!page.fields) {
            const title = files ? nameFromFile(files[n - 1] ?? "") : "";
            if (title) {
                e.text = [title, ...e.text.split("\n").slice(1)].join("\n");
                e.name = title;
            }
            // one character filling a picture is someone's character
            if (files) e.kind = "pc";
        }
        e.unread = [...new Set([...e.unread, ...STRONG.slice(0, 19).filter((a) => a !== "handling" && !page.fields && lines.some((t) => new RegExp(`^${a}\\b(?! \\d)`, "i").test(t)) && !new RegExp(`\\b${a} \\d`, "i").test(e.text)).map(capital)])];
    }
    if (files) {
        for (const e of entries) {
            const n = pageOf(e);
            const file = String(files[n - 1] ?? "").replace(/\.\w+$/, "");
            e.page = n;
            if (file) e.source = file;
        }
    }
    return entries;
}
