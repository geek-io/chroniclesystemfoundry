/**
 * Character creation rules for the Character Creator. No Foundry globals, so everything here runs under Node.
 *
 * Two rule sets: "sifrp" (A Song of Ice and Fire Roleplaying, chapter 3) and "sc" (Sword Chronicle, chapter 2).
 * They share their experience tables; Sword Chronicle adds ancestries and cumulative drawbacks.
 */

export const ABILITY_NAMES = Object.freeze(["Agility", "Animal Handling", "Athletics", "Awareness", "Cunning", "Deception", "Endurance",
    "Fighting", "Healing", "Knowledge", "Language", "Marksmanship", "Persuasion", "Status", "Stealth", "Survival", "Thievery", "Warfare", "Will"]);

/** Specialties by ability (SIFRP p. 53, Sword Chronicle p. 27). The Abilities compendium can add to these. */
export const SPECIALTIES = Object.freeze({
    "Agility": ["Acrobatics", "Balance", "Contortions", "Dodge", "Quickness"],
    "Animal Handling": ["Charm", "Drive", "Ride", "Train"],
    "Athletics": ["Climb", "Jump", "Run", "Strength", "Swim", "Throw"],
    "Awareness": ["Empathy", "Notice"],
    "Cunning": ["Decipher", "Logic", "Memory"],
    "Deception": ["Act", "Bluff", "Cheat", "Disguise"],
    "Endurance": ["Resilience", "Stamina"],
    "Fighting": ["Axes", "Bludgeons", "Brawling", "Fencing", "Long Blades", "Pole-Arms", "Shields", "Short Blades", "Spears"],
    "Healing": ["Diagnose", "Treat Ailment", "Treat Injury"],
    "Knowledge": ["Education", "Research", "Streetwise"],
    "Language": [],
    "Marksmanship": ["Bows", "Crossbows", "Siege", "Thrown"],
    "Persuasion": ["Bargain", "Charm", "Convince", "Incite", "Intimidate", "Seduce", "Taunt"],
    "Status": ["Breeding", "Reputation", "Stewardship", "Tournaments"],
    "Stealth": ["Blend In", "Sneak"],
    "Survival": ["Forage", "Hunt", "Orientation", "Track"],
    "Thievery": ["Pick Lock", "Sleight of Hand", "Steal"],
    "Warfare": ["Command", "Strategy", "Tactics"],
    "Will": ["Concentrate", "Coordinate", "Courage", "Dedication"]
});

/** Age categories: starting experience, highest starting rank (Status aside), Destiny Points and benefits. */
export const AGES = Object.freeze([
    {key: "youth", years: "0–9", xp: 120, max: 4, specialty: 40, destiny: 7, benefits: 3},
    {key: "adolescent", years: "10–13", xp: 150, max: 4, specialty: 40, destiny: 6, benefits: 3},
    {key: "youngAdult", years: "14–18", xp: 180, max: 5, specialty: 60, destiny: 5, benefits: 3},
    {key: "adult", years: "18–30", xp: 210, max: 7, specialty: 80, destiny: 4, benefits: 3},
    {key: "middleAge", years: "30–50", xp: 240, max: 6, specialty: 100, destiny: 3, benefits: 3},
    {key: "old", years: "50–70", xp: 270, max: 5, specialty: 160, destiny: 2, benefits: 2},
    {key: "veryOld", years: "70–80", xp: 330, max: 5, specialty: 200, destiny: 1, benefits: 1},
    {key: "venerable", years: "80+", xp: 360, max: 5, specialty: 240, destiny: 0, benefits: 0}
]);
/** Sword Chronicle: benefits that can be bought, on top of the two from ancestry. */
const SC_BENEFITS = {youth: 2, adolescent: 2, youngAdult: 2, adult: 2, middleAge: 2, old: 1, veryOld: 1, venerable: 0};
export const ANCESTRY_BENEFITS = 2;

export const RULES = Object.freeze({
    sifrp: {key: "sifrp", gold: 11760, silver: 56, units: ["gd", "ss", "cp"], ancestry: false},
    sc: {key: "sc", gold: 10000, silver: 50, units: ["gp", "sd", "cp"], ancestry: true}
});

export const ROLES = Object.freeze([
    {key: "expert", abilities: []},
    {key: "fighter", abilities: ["Agility", "Animal Handling", "Athletics", "Endurance", "Fighting", "Marksmanship", "Warfare"]},
    {key: "leader", abilities: ["Cunning", "Endurance", "Fighting", "Persuasion", "Status", "Warfare"]},
    {key: "rogue", abilities: ["Agility", "Awareness", "Cunning", "Fighting", "Marksmanship", "Persuasion", "Stealth", "Thievery"]},
    {key: "schemer", abilities: ["Awareness", "Cunning", "Deception", "Knowledge", "Language", "Persuasion", "Status", "Will"]},
    {key: "sorcerer", abilities: ["Cunning", "Endurance", "Will"], rules: "sc"}
]);

/** 2d6 tables, index 0 = a roll of 2 (SIFRP pp. 47–49). Sword Chronicle prints none, so there they are suggestions. */
export const TABLES = Object.freeze({
    event: ["You served another house (page, sworn sword).", "You had a torrid love affair.", "You fought or were involved in a battle.",
        "You were kidnapped and escaped, were ransomed, or rescued.", "You traveled across the narrow sea for a time.",
        "You achieved a significant deed, such as saving your lord's life or killing a giant boar.", "You kept the company of a famous individual.",
        "You were present at a significant tournament, competing or watching.", "You were involved in a villainous scandal.",
        "You were falsely accused of wrongdoing.", "You were held hostage by another house as a ward or prisoner."],
    goal: ["Enlightenment", "Skill", "Fame", "Knowledge", "Love", "Power", "Security", "Revenge", "Wealth", "Justice", "Good"],
    motivation: ["Charity", "Duty", "Fear", "Greed", "Love", "Hatred", "Lust", "Peace", "Stability", "Excellence", "Madness"],
    virtue: ["Charitable", "Chaste", "Courageous", "Devoted", "Honest", "Humble", "Just", "Magnanimous", "Merciful", "Pious", "Wise"],
    vice: ["Ambitious", "Arrogant", "Avaricious", "Cowardly", "Cruel", "Foolish", "Licentious", "Miserly", "Prejudiced", "Scheming", "Wrathful"]
});
export function tableFor(rules, name) {
    if (rules === "sc" && name === "event") return TABLES.event.map((t) => t.replace("the narrow sea", "the sea"));
    return TABLES[name] ?? [];
}
export const fromTable = (rules, name, total) => tableFor(rules, name)[int(total) - 2] ?? "";

export function ageFromRoll(total) {
    const t = int(total);
    if (t <= 3) return "youth";
    if (t === 4) return "adolescent";
    if (t <= 6) return "youngAdult";
    if (t <= 11) return "adult";
    if (t <= 15) return "middleAge";
    return {16: "old", 17: "veryOld"}[t] ?? "venerable";
}

/** Starting Status by 2d6, counted down from the highest Status the house allows (6 in the Corebook's table). */
export function statusFromRoll(total, houseMax = 6) {
    const t = int(total);
    const below = t <= 2 ? 4 : t <= 4 ? 3 : t <= 9 ? 2 : t <= 11 ? 1 : 0;
    return Math.max(2, int(houseMax) - below);
}

/** Highest Status in a house by its Influence (SIFRP p. 108, Sword Chronicle p. 79). */
export function statusCap(influence) {
    const v = int(influence);
    return v <= 10 ? 2 : v <= 20 ? 3 : v <= 40 ? 4 : v <= 50 ? 5 : v <= 60 ? 6 : v <= 70 ? 7 : 8;
}

/** Kurgulan (Sword Chronicle p. 205) are the one people with their own starting ranks and fixed choices. */
export const SPECIAL_ANCESTRIES = Object.freeze({
    Kurgulan: {
        ranks: {Athletics: 4, Survival: 3, Agility: 1, Stealth: 1, Thievery: 1},
        specialties: {"Athletics:Run": 1, "Athletics:Strength": 1, "Endurance:Resilience": 1, "Survival:Hunt": 1},
        barred: ["Agility:Contortions", "Animal Handling:Drive", "Animal Handling:Ride", "Fighting:Fencing", "Status:Breeding", "Stealth:Blend In", "Thievery:Sleight of Hand"],
        benefits: ["Kurgulan Swiftness", "Kurgulan Toughness"],
        drawbacks: ["Kurgulan Form", "Non-Person"],
        requirements: {"cadre": "Persuasion 3 or Warfare 2 (Command 1B)", "danger sense": "Awareness 2"}
    }
});

/* ------------------------------------------------------------------ helpers */

export const int = (v, fallback = 0) => {
    const n = Math.trunc(Number(v));
    return Number.isFinite(n) ? n : fallback;
};
const str = (v, max = 400) => String(v ?? "").slice(0, max);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const nameKey = (s) => String(s ?? "").toLowerCase().replace(/[’`]/g, "'").replace(/[†*]/g, "").replace(/\s+/g, " ").trim();
/** "Weapon Mastery (Longsword)" -> "weapon mastery" */
export const baseName = (s) => nameKey(s).replace(/\s*\([^)]*\)\s*$/, "");
export const plain = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
export const ageOf = (key) => AGES.find((a) => a.key === key) ?? null;
const ageIndex = (key) => AGES.findIndex((a) => a.key === key);
export const specialAncestry = (draft) => (draft.rules === "sc" ? draft.ancestries.map((a) => SPECIAL_ANCESTRIES[a]).find(Boolean) : null) ?? null;

/* ------------------------------------------------------------------ the draft */

export function emptyDraft(rules = "sifrp") {
    return {
        version: 1, rules: RULES[rules] ? rules : "sifrp", allBooks: false,
        name: "", img: "", gender: "", age: "", ageKey: "", house: {uuid: "", name: ""}, statusMax: 6,
        ancestries: ["", ""], roles: [], events: [""], goal: "", motivation: "", virtue: "", vice: "",
        abilities: Object.fromEntries(ABILITY_NAMES.map((n) => [n, 2])), languages: [], specialties: {},
        benefits: [], drawbacks: [], sorcery: {tradition: null, arts: [], works: []},
        coin: null, gear: [], invest: 0,
        details: {height: "", weight: "", eyeColor: "", hairColor: "", mannerisms: "", distinguishingFeatures: "", allies: "", enemies: "", oaths: "", heraldry: "", motto: "", history: ""}
    };
}

const pick = (e, extra = () => ({})) => (e && typeof e === "object" && e.name ? {uuid: str(e.uuid, 200), name: str(e.name, 200), ...extra(e)} : null);
const list = (v, fn, max = 60) => (Array.isArray(v) ? v : []).slice(0, max).map(fn).filter(Boolean);

/** Read a draft back from a chat card. Anything unknown or out of range is dropped, since a card can be edited by its author. */
export function normalizeDraft(input) {
    const src = input && typeof input === "object" ? input : {};
    const d = emptyDraft(src.rules);
    d.allBooks = !!src.allBooks;
    for (const k of ["name", "img", "gender", "goal", "motivation", "virtue", "vice"]) d[k] = str(src[k]);
    d.age = src.age === "" || src.age === undefined || src.age === null ? "" : clamp(int(src.age), 0, 9999);
    d.ageKey = ageOf(src.ageKey) ? src.ageKey : "";
    d.house = {uuid: str(src.house?.uuid, 200), name: str(src.house?.name, 200)};
    d.statusMax = clamp(int(src.statusMax, 6), 2, 9);
    d.ancestries = [str(src.ancestries?.[0], 80), str(src.ancestries?.[1], 80)];
    d.roles = list(src.roles, (r) => (ROLES.some((x) => x.key === r) ? r : null));
    d.events = list(src.events, (e) => ({t: str(e, 1000)}), 12).map((e) => e.t);
    if (!d.events.length) d.events = [""];
    for (const n of ABILITY_NAMES) d.abilities[n] = clamp(int(src.abilities?.[n], startRank(d, n)), 1, 9);
    d.languages = list(src.languages, (l) => ({name: str(l?.name, 80), rank: clamp(int(l?.rank, 1), 1, 7)}), 12);
    for (const [k, v] of Object.entries(src.specialties ?? {}).slice(0, 120)) {
        const [ability, ...rest] = k.split(":");
        if (ABILITY_NAMES.includes(ability) && rest.join(":").trim() && int(v) > 0) d.specialties[`${ability}:${str(rest.join(":"), 60)}`] = clamp(int(v), 1, 9);
    }
    d.benefits = list(src.benefits, (b) => pick(b, (e) => ({detail: str(e.detail, 200), ancestry: d.rules === "sc" && !!e.ancestry})));
    d.drawbacks = list(src.drawbacks, (b) => pick(b, (e) => ({detail: str(e.detail, 200), ability: ABILITY_NAMES.includes(e.ability) ? e.ability : ""})));
    d.sorcery = {tradition: pick(src.sorcery?.tradition), arts: list(src.sorcery?.arts, (e) => pick(e)), works: list(src.sorcery?.works, (e) => pick(e))};
    if (src.coin && int(src.coin.total) > 0) {
        d.coin = {total: clamp(int(src.coin.total), 1, 200), rank: clamp(int(src.coin.rank, 2), 1, 9), dice: list(src.coin.dice, (n) => ({n: clamp(int(n), 1, 6)}), 9).map((x) => x.n), by: str(src.coin.by, 80)};
    }
    d.gear = list(src.gear, (g) => pick(g, (e) => ({type: str(e.type, 20), price: clamp(int(e.price), 0, 1e9), qty: clamp(int(e.qty, 1), 1, 999), equipped: !!e.equipped})), 100);
    d.invest = clamp(int(src.invest), 0, 200);
    for (const k of Object.keys(d.details)) d.details[k] = str(src.details?.[k], k === "history" ? 20000 : 2000);
    return d;
}

/* ------------------------------------------------------------------ abilities and specialties */

/** The rank an ability starts at before any Experience is spent. */
export const startRank = (draft, ability) => specialAncestry(draft)?.ranks[ability] ?? 2;
const COSTS = [0, 10, 40, 70, 100, 130, 160, 190, 220];
/** Total Experience for a rank, counted in steps above the starting rank. One step below gives 50 back. */
export const rankCost = (from, to) => (to < from ? -50 * (from - to) : COSTS[to - from] ?? 9999);

export function abilityBudget(draft) {
    const age = ageOf(draft.ageKey);
    const costs = Object.fromEntries(ABILITY_NAMES.map((n) => [n, rankCost(startRank(draft, n), draft.abilities[n])]));
    const languages = draft.languages.reduce((n, l) => n + rankCost(0, l.rank), 0);
    const lowered = ABILITY_NAMES.filter((n) => draft.abilities[n] < startRank(draft, n));
    const spent = Object.values(costs).reduce((a, b) => a + b, 0) + languages;
    const total = age?.xp ?? 0;
    return {total, spent, left: total - spent, costs, lowered, max: age?.max ?? 0};
}

export const abilityCap = (draft, ability) => (ability === "Status" ? draft.statusMax : ageOf(draft.ageKey)?.max ?? 2);

/** Bonus dice in a specialty, counting any that come with the ancestry. */
export const specialtyDice = (draft, key) => int(draft.specialties[key]) + int(specialAncestry(draft)?.specialties[key]);
export const barredSpecialty = (draft, key) => !!specialAncestry(draft)?.barred.includes(key);

export function specialtyBudget(draft) {
    const total = ageOf(draft.ageKey)?.specialty ?? 0;
    const spent = Object.values(draft.specialties).reduce((n, v) => n + int(v) * 10, 0);
    return {total, spent, left: total - spent};
}

/** Every specialty with bonus dice: {"Fighting:Long Blades": 2}. */
export function allSpecialties(draft) {
    const keys = new Set([...Object.keys(draft.specialties), ...Object.keys(specialAncestry(draft)?.specialties ?? {})]);
    return Object.fromEntries([...keys].map((k) => [k, specialtyDice(draft, k)]).filter(([, n]) => n > 0));
}

/* ------------------------------------------------------------------ ancestry */

/** Ancestries named in a benefit's categories: "Ancestry (Elf, Ogre), Martial" -> ["elf", "ogre"]. */
export function ancestryTags(categories) {
    const m = String(categories ?? "").match(/ancestry\s*\(([^)]*)\)/i);
    return m ? m[1].split(/,|\bor\b|\*/).map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
}

/**
 * Which of the character's ancestries can give this benefit for free. `ancestries` are catalog entries with a `benefitList`.
 * Humans may take any benefit that belongs to no ancestry (Sword Chronicle p. 15).
 */
export function ancestrySources(benefit, ancestries) {
    const tags = ancestryTags(benefit.categories);
    return ancestries.filter((a) => {
        const own = a.name.toLowerCase();
        if (tags.includes("any") || tags.includes(own)) return true;
        if ((a.benefitList ?? []).some((b) => baseName(b) === baseName(benefit.name))) return true;
        return own === "human" && !tags.length;
    }).map((a) => a.name);
}

/** The years an age category covers. Mixed ancestry averages the first and last years of both (Sword Chronicle p. 15). */
export function ageYears(key, ancestries = []) {
    const spans = ancestries.map((a) => String(a?.ages?.[key] ?? "").match(/(\d+)\s*(?:[–-]\s*(\d+))?/)).filter(Boolean);
    if (!spans.length) return ageOf(key)?.years ?? "";
    const mean = (i) => Math.round(spans.reduce((n, m) => n + int(m[i]), 0) / spans.length);
    return spans.every((m) => m[2]) ? `${mean(1)}–${mean(2)}` : `${mean(1)}+`;
}

/* ------------------------------------------------------------------ requirements */

const NONE = /^(|[—–-]+|none\.?|n\/a)$/i;
const ABILITY_RX = new RegExp(`^(${ABILITY_NAMES.join("|")}|Warcraft)\\s+(\\d+)\\s*(?:\\(([^)]*)\\))?$`, "i");
const canonical = (n) => (/^warcraft$/i.test(n) ? "Warfare" : ABILITY_NAMES.find((a) => a.toLowerCase() === n.toLowerCase()));

/** Split at a separator, leaving parentheses whole. */
function split(text, rx) {
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === "(") depth++;
        else if (text[i] === ")") depth = Math.max(0, depth - 1);
        if (depth) continue;
        rx.lastIndex = i;
        const m = rx.exec(text);
        if (m && m[0].length) {
            out.push(text.slice(start, i));
            i += m[0].length - 1;
            start = i + 1;
        }
    }
    out.push(text.slice(start));
    return out.map((s) => s.trim()).filter(Boolean);
}

function diceMet(text, ability, ctx) {
    // "Long Blades 2B" or "2B in Long Blades"
    const m = text.trim().match(/^(.+?)\s+\+?(\d+)\s*B$/i);
    const n = m ? null : text.trim().match(/^(\d+)\s*B\s+in\s+(.+)$/i);
    if (!m && !n) return null;
    const [name, need] = m ? [m[1], int(m[2])] : [n[2], int(n[1])];
    return Object.entries(ctx.specialties).some(([k, v]) => {
        const [a, s] = k.split(":");
        return (!ability || a === ability) && nameKey(s) === nameKey(name) && v >= need;
    });
}

/** One requirement: true, false, or null when only the Narrator can tell. */
function atom(text, ctx) {
    const t = text.replace(/^(requires?|and|or)\s+/i, "").replace(/\.$/, "").trim();
    if (NONE.test(t)) return true;
    const ab = t.match(ABILITY_RX);
    if (ab) {
        const ability = canonical(ab[1]);
        if ((ctx.abilities[ability] ?? 0) < int(ab[2])) return false;
        const specs = (ab[3] ?? "").split(/,|\band\b/).map((s) => s.trim()).filter(Boolean).map((s) => diceMet(s, ability, ctx));
        return specs.includes(false) ? false : specs.includes(null) ? null : true;
    }
    const dice = diceMet(t, "", ctx);
    if (dice !== null) return dice;
    const anc = t.match(/^(\w[\w' -]*?)\s+ancestry$/i) ?? t.match(/^(\w+)\s+only\b/i);
    if (anc && !/^male|^female/i.test(anc[1])) return ctx.ancestries.some((a) => a.toLowerCase() === anc[1].toLowerCase());
    if (/\bold( age)? or older\b/i.test(t)) return ctx.age >= 5;
    if (/^(adult) or older/i.test(t)) return ctx.age >= 3;
    if (/no sorcerous (qualit|benefit)/i.test(t)) return !ctx.sorcerous;
    if (/ritual (work|technique)/i.test(t) && /knowledge/i.test(t)) return ctx.works.some((w) => /ritual|both/i.test(w.workType));
    if (/spell (work|technique)/i.test(t) && /knowledge/i.test(t)) return ctx.works.some((w) => !/^ritual$/i.test(w.workType));
    if (/\b(sorcerous works?|any (work|technique))\b/i.test(t)) return ctx.works.length > 0;
    if (/\bsorcerous (arts?|lores?)\b/i.test(t)) return ctx.artAccess;
    if (/two stricture/i.test(t)) return ctx.strictures >= 2;
    const times = t.match(/^(.*?)\s*\(?[x×]\s*(\d)\)?$/i);
    const name = baseName(times ? times[1] : t);
    if (ctx.known(name)) return ctx.owned.filter((n) => n === name).length >= (times ? int(times[2]) : 1);
    return null;
}

/**
 * Check a requirement line such as "Fighting 5 (Axes 3B), Axe Fighter I" or
 * "Marksmanship 4, or Elf Ancestry and Marksmanship 2".
 * @returns {{state: "ok"|"no"|"ask", missing: string[]}} what is missing, or what to ask the Narrator about
 */
export function checkRequirement(text, ctx) {
    const line = plain(text).replace(/^requires?:?\s+/i, "");
    if (NONE.test(line)) return {state: "ok", missing: []};
    const results = split(line, /,\s*or\s+/yi).map((alternative) => {
        const no = [], ask = [];
        for (const clause of split(alternative, /\s*(?:[,;]|\band\b)\s*/yi)) {
            let options = split(clause, /\s+or\s+(?!older)/yi);
            // "Dwarf or Elf Ancestry" names two ancestries.
            if (options.length > 1 && /ancestry$/i.test(options.at(-1))) options = options.map((o) => (/ancestry$/i.test(o) ? o : `${o} Ancestry`));
            const states = options.map((o) => atom(o, ctx));
            if (states.includes(true)) continue;
            (states.includes(null) ? ask : no).push(clause);
        }
        return no.length ? {state: "no", missing: no} : ask.length ? {state: "ask", missing: ask} : {state: "ok", missing: []};
    });
    const best = results.find((r) => r.state === "ok") ?? results.find((r) => r.state === "ask");
    return best ?? {state: "no", missing: results.length > 1 ? [line] : results[0].missing};
}

/** What the requirement checks look at. `find` turns a pick into its catalog entry; `known` says if a name is a benefit or drawback. */
export function requirementContext(draft, {find = () => null, known = () => false} = {}, without = null) {
    const benefits = draft.benefits.filter((b) => b !== without);
    const entries = benefits.map((b) => find(b, "benefit") ?? {name: b.name});
    return {
        abilities: draft.abilities, specialties: allSpecialties(draft), age: ageIndex(draft.ageKey),
        ancestries: draft.ancestries.filter(Boolean),
        owned: [...benefits, ...draft.drawbacks].map((b) => baseName(b.name)),
        sorcerous: entries.some((e) => /sorcerous/i.test(e.categories ?? "") || e.artAccess),
        artAccess: entries.some((e) => e.artAccess),
        works: draft.sorcery.works.map((w) => find(w, "work") ?? {name: w.name, workType: ""}),
        strictures: draft.drawbacks.filter((x) => find(x, "drawback")?.stricture).length,
        known
    };
}

export function requirementOf(entry, draft) {
    return specialAncestry(draft)?.requirements[baseName(entry.name)] ?? entry.requirements ?? "";
}

/* ------------------------------------------------------------------ destiny, benefits, drawbacks */

export const isFlaw = (e) => /^flaw\b/i.test(String(e?.name ?? ""));
const BODY = ["Agility", "Athletics", "Endurance"];
const BODY_AND_MIND = ["Agility", "Athletics", "Awareness", "Cunning", "Endurance", "Fighting", "Marksmanship"];
const NEEDS = {
    adult: {any: 1, flaws: 0, from: []}, middleAge: {any: 0, flaws: 1, from: BODY}, old: {any: 1, flaws: 1, from: BODY_AND_MIND},
    veryOld: {any: 1, flaws: 2, from: BODY_AND_MIND}, venerable: {any: 1, flaws: 3, from: BODY_AND_MIND}
};

/** Drawbacks an age must take. Sword Chronicle adds up every category from Adult to the character's own (p. 22). */
export function requiredDrawbacks(rules, ageKey) {
    const at = ageIndex(ageKey);
    if (at < 3) return [];
    const ages = rules === "sc" ? AGES.slice(3, at + 1).map((a) => a.key) : [ageKey];
    return ages.map((key) => ({age: key, ...NEEDS[key]}));
}

/** Drawbacks that come with an ancestry; they fill no slot and earn nothing. */
export const forcedDrawback = (draft, d) => !!specialAncestry(draft)?.drawbacks.some((n) => baseName(n) === baseName(d.name));

/**
 * Sort the chosen drawbacks into the slots the age asks for. What is left over was taken voluntarily, and gives a Destiny Point each.
 */
export function allocateDrawbacks(draft) {
    const needs = requiredDrawbacks(draft.rules, draft.ageKey);
    const chosen = draft.drawbacks.filter((d) => !forcedDrawback(draft, d));
    const flaws = {};
    for (const d of chosen) if (isFlaw(d) && d.ability) flaws[d.ability] = (flaws[d.ability] ?? 0) + 1;
    const groups = needs.filter((n) => n.flaws).sort((a, b) => a.from.length - b.from.length || a.flaws - b.flaws);
    // Try the ways to share the flaws out (each group wants different abilities) and keep the fullest.
    let best = {n: -1, taken: []};
    const want = groups.reduce((n, g) => n + g.flaws, 0);
    const walk = (gi, taken, n) => {
        if (best.n === want) return;
        if (gi === groups.length) { if (n > best.n) best = {n, taken: [...taken]}; return; }
        const g = groups[gi];
        const choose = (from, left, got) => {
            if (!left || from >= g.from.length) { walk(gi + 1, [...taken, got], n + got.length); return; }
            const a = g.from[from];
            if (flaws[a] > 0) {
                flaws[a]--;
                choose(from + 1, left - 1, [...got, a]);
                flaws[a]++;
            }
            choose(from + 1, left, got);
        };
        choose(0, g.flaws, []);
    };
    walk(0, [], 0);
    const filled = new Map(groups.map((g, i) => [g.age, best.taken[i] ?? []]));
    const rest = [...chosen];
    for (const ability of best.taken.flat()) rest.splice(rest.findIndex((d) => isFlaw(d) && d.ability === ability), 1);
    // Feeble stands in for up to three required flaws of a venerable character.
    let feeble = 0;
    const at = rest.findIndex((d) => baseName(d.name) === "feeble");
    if (draft.ageKey === "venerable" && at >= 0 && best.n < want) {
        feeble = Math.min(3, want - best.n);
        rest.splice(at, 1);
    }
    let anyLeft = needs.reduce((n, g) => n + g.any, 0);
    const anyWanted = anyLeft;
    while (anyLeft && rest.length) { rest.shift(); anyLeft--; }
    let spare = feeble;
    const slots = needs.map((g) => {
        const have = filled.get(g.age) ?? [];
        const cover = Math.min(spare, g.flaws - have.length);
        spare -= Math.max(0, cover);
        return {...g, have, met: have.length + Math.max(0, cover) >= g.flaws};
    });
    return {slots, any: {want: anyWanted, have: anyWanted - anyLeft}, flaws: {want, have: Math.max(0, best.n) + feeble}, voluntary: rest,
        missing: anyLeft + Math.max(0, want - Math.max(0, best.n) - feeble)};
}

export function destinyBudget(draft) {
    const age = ageOf(draft.ageKey);
    const bought = draft.benefits.filter((b) => !b.ancestry).length;
    const voluntary = allocateDrawbacks(draft).voluntary.length;
    const start = age?.destiny ?? 0;
    const max = age ? (draft.rules === "sc" ? SC_BENEFITS[age.key] : age.benefits) : 0;
    return {start, bought, voluntary, left: start + voluntary - bought, max, ancestry: draft.benefits.length - bought, ancestryMax: draft.rules === "sc" ? ANCESTRY_BENEFITS : 0};
}

/** Arts and Works that the chosen benefits teach outright (Sword Chronicle chapter 4). */
export function sorceryGrants(draft) {
    const n = (name) => draft.benefits.filter((b) => baseName(b.name) === name).length;
    const blood = n("blood of the sorcerers"), isles = n("blood of the far isles"), natural = n("natural sorcerer");
    const initiation = n("sorcerous initiation"), works = n("sorcerous works"), proclivity = n("sorcerous proclivity");
    return {arts: blood + isles + initiation, works: natural + initiation + 2 * works, points: blood + natural + initiation + 2 * proclivity};
}

/* ------------------------------------------------------------------ money */

const UNIT = [[/^(gd|gp|gold|dragons?)/i, "gold"], [/^(ss|sd|sp|silver|stags?|drachmas?)/i, "silver"], [/^(cp|copper|penn)/i, "copper"], [/^(sm|moons?)/i, "moon"], [/^(cs|stars?)/i, "star"]];

/** Read a price such as "1,200 ss" or "10–100 sd" into copper pennies. A line without a number has no price. */
export function parseCost(text, rules = "sifrp") {
    const R = RULES[rules] ?? RULES.sifrp;
    const worth = {gold: R.gold, silver: R.silver, copper: 1, moon: 7 * R.silver, star: 8};
    let min = 0, max = 0, found = false;
    for (const m of plain(text).replace(/(\d),(?=\d{3})/g, "$1").matchAll(/(\d+(?:\.\d+)?)(?:\s*[–—-]\s*(\d+(?:\.\d+)?))?\s*([a-z]+)?/gi)) {
        const unit = worth[UNIT.find(([rx]) => rx.test(m[3] ?? ""))?.[1] ?? "silver"];
        found = true;
        min += Math.round(Number(m[1]) * unit);
        max += Math.round(Number(m[2] ?? m[1]) * unit);
    }
    return found ? {min, max: Math.max(min, max)} : null;
}

export function splitMoney(copper, rules = "sifrp") {
    const R = RULES[rules] ?? RULES.sifrp;
    let left = Math.max(0, int(copper));
    const golds = Math.floor(left / R.gold);
    left -= golds * R.gold;
    const silvers = Math.floor(left / R.silver);
    return {golds, silvers, coppers: left - silvers * R.silver};
}

export function formatMoney(copper, rules = "sifrp") {
    const units = (RULES[rules] ?? RULES.sifrp).units;
    const m = splitMoney(Math.abs(int(copper)), rules);
    const parts = [m.golds, m.silvers, m.coppers].map((n, i) => (n ? `${n.toLocaleString("en-US")} ${units[i]}` : "")).filter(Boolean);
    return `${copper < 0 ? "–" : ""}${parts.join(" ") || `0 ${units[1]}`}`;
}

/** Debt doubles everything; a kurgulan's armor costs twice as much. */
export function priceOf(draft, row) {
    let price = int(row.price);
    if (draft.drawbacks.some((d) => baseName(d.name) === "debt")) price *= 2;
    if (row.type === "armor" && draft.drawbacks.some((d) => baseName(d.name) === "kurgulan form")) price *= 2;
    return price;
}

export function purse(draft) {
    const gold = RULES[draft.rules].gold;
    const total = int(draft.coin?.total) * gold;
    const spent = draft.gear.reduce((n, g) => n + priceOf(draft, g) * g.qty, 0);
    const invest = Math.min(int(draft.invest) * gold, Math.max(0, total - spent));
    return {total, spent, invest, left: total - spent - invest, half: total / 2, stale: !!draft.coin && draft.coin.rank !== draft.abilities.Status};
}

/* ------------------------------------------------------------------ derived statistics */

/** Lasting changes to the printed statistics from qualities. Conditional ones stay with the player. */
function qualityEffects(draft) {
    const m = {intrigueDefense: 0, composure: 0, combatDefense: 0, health: 0, movement: 0, sorceryDefense: 0};
    const add = (k, n, count) => { m[k] += n * count; };
    const count = (list, ...names) => list.filter((e) => names.includes(baseName(e.name))).length;
    const has = (list, ...names) => Math.min(1, count(list, ...names));
    const B = draft.benefits, D = draft.drawbacks;
    add("health", 2, has(B, "blood of the first men", "blood of the ancient ones"));
    add("health", specialtyDice(draft, "Endurance:Resilience"), has(B, "tough"));
    add("health", draft.abilities.Endurance, has(B, "kurgulan toughness"));
    add("health", -2, has(D, "childhood disease", "childhood ailment"));
    add("composure", specialtyDice(draft, "Will:Dedication"), has(B, "stubborn"));
    add("combatDefense", 2, has(B, "blood of the rhoyne"));
    add("combatDefense", 2, has(B, "blood of the heroes"));
    add("combatDefense", 2, has(B, "blood of the wood"));
    add("sorceryDefense", 2, has(B, "blood of the mountains"));
    add("movement", 1, has(B, "fast"));
    add("movement", 2, has(B, "kurgulan swiftness"));
    add("movement", -1, has(D, "dwarf", "small"));
    add("movement", -1, has(D, "impaired sense"));
    add("movement", -2, has(D, "crippled"));
    // Each flaw lowers the statistics built on that ability by 1.
    for (const f of D.filter((d) => isFlaw(d) && d.ability)) {
        if (["Awareness", "Cunning", "Status"].includes(f.ability)) m.intrigueDefense--;
        if (["Agility", "Athletics", "Awareness"].includes(f.ability)) m.combatDefense--;
        if (["Cunning", "Endurance", "Will"].includes(f.ability)) m.sorceryDefense--;
        if (f.ability === "Will") m.composure--;
        if (f.ability === "Endurance") m.health--;
    }
    return m;
}

export function derive(draft) {
    const a = draft.abilities, mod = qualityEffects(draft);
    const run = Math.floor(specialtyDice(draft, "Athletics:Run") / 2);
    const base = {intrigueDefense: a.Awareness + a.Cunning + a.Status, composure: 3 * a.Will, combatDefense: a.Agility + a.Athletics + a.Awareness, health: 3 * a.Endurance,
        movement: 4 + run, sorceryDefense: a.Cunning + a.Endurance + a.Will};
    return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, {base: v, mod: mod[k], total: Math.max(k === "movement" ? 1 : 0, v + mod[k])}]));
}

/* ------------------------------------------------------------------ steps and checks */

export const STEPS = Object.freeze(["house", "concept", "abilities", "specialties", "destiny", "drawbacks", "sorcery", "possessions", "details", "review"]);

/** Sorcery only appears once a benefit opens it. */
export function stepsFor(draft) {
    const g = sorceryGrants(draft);
    const open = g.arts + g.works > 0 || draft.sorcery.arts.length + draft.sorcery.works.length > 0;
    return STEPS.filter((s) => s !== "sorcery" || open);
}

/**
 * Everything still to do, by step. Errors break a rule or leave a step unfinished; warnings need the Narrator's word.
 * Each is {step, level, key, data} with `key` under CS.creator.issue.
 */
export function checkDraft(draft, tools = {}) {
    const out = [];
    const bad = (step, key, data = {}) => out.push({step, level: "error", key, data});
    const ask = (step, key, data = {}) => out.push({step, level: "warning", key, data});
    const find = tools.find ?? (() => null);
    const sc = draft.rules === "sc", special = specialAncestry(draft);

    // Concept
    if (!draft.name.trim()) bad("concept", "name");
    if (!draft.ageKey) bad("concept", "age");
    if (sc && !draft.ancestries[0]) bad("concept", "ancestry");
    if (special && draft.ancestries.filter(Boolean).length > 1) bad("concept", "loneAncestry", {name: draft.ancestries.find((a) => SPECIAL_ANCESTRIES[a])});
    if (!draft.events.some((e) => e.trim())) bad("concept", "event");
    for (const k of ["goal", "motivation", "virtue", "vice"]) if (!draft[k].trim()) bad("concept", k);

    // Abilities
    const xp = abilityBudget(draft);
    if (draft.ageKey) {
        if (xp.left > 0) bad("abilities", "xpLeft", {n: xp.left});
        if (xp.left < 0) bad("abilities", "xpOver", {n: -xp.left});
        for (const n of ABILITY_NAMES) if (draft.abilities[n] > Math.max(abilityCap(draft, n), startRank(draft, n))) bad("abilities", n === "Status" ? "statusCap" : "rankCap", {name: n, n: abilityCap(draft, n)});
        for (const l of draft.languages) if (l.rank > xp.max) bad("abilities", "rankCap", {name: l.name, n: xp.max});
    }
    if (xp.lowered.length > 1) bad("abilities", "loweredMany");
    if (ABILITY_NAMES.some((n) => draft.abilities[n] < 1 || startRank(draft, n) - draft.abilities[n] > 1)) bad("abilities", "tooLow");
    else if (xp.lowered.length === 1) ask("abilities", "lowered", {name: xp.lowered[0]});
    if (draft.languages.some((l) => !l.name.trim())) bad("abilities", "languageName");

    // Specialties
    const sp = specialtyBudget(draft);
    if (draft.ageKey && sp.left > 0) bad("specialties", "xpLeft", {n: sp.left});
    if (sp.left < 0) bad("specialties", "xpOver", {n: -sp.left});
    for (const [k, n] of Object.entries(allSpecialties(draft))) {
        const [ability, name] = k.split(":");
        if (n > draft.abilities[ability]) bad("specialties", "diceCap", {name, ability, n: draft.abilities[ability]});
        if (barredSpecialty(draft, k)) bad("specialties", "barred", {name});
        if (!SPECIALTIES[ability].some((s) => nameKey(s) === nameKey(name)) && !tools.knownSpecialty?.(ability, name)) ask("specialties", "ownSpecialty", {name});
    }

    // Destiny and benefits
    const destiny = destinyBudget(draft);
    if (destiny.left < 0) bad("destiny", "destinyOver", {n: -destiny.left});
    if (destiny.bought > destiny.max) bad("destiny", "benefitsOver", {n: destiny.max});
    if (sc && draft.ancestries[0]) {
        if (destiny.ancestry < ANCESTRY_BENEFITS) bad("destiny", "ancestryLeft", {n: ANCESTRY_BENEFITS - destiny.ancestry});
        if (destiny.ancestry > ANCESTRY_BENEFITS) bad("destiny", "ancestryOver");
        const own = (tools.ancestries ?? []).filter((a) => draft.ancestries.includes(a.name));
        const sources = draft.benefits.filter((b) => b.ancestry).map((b) => ({b, from: ancestrySources(find(b, "benefit") ?? b, own)}));
        if (own.length) for (const s of sources) if (!s.from.length) bad("destiny", "notAncestry", {name: s.b.name});
        if (own.length === 2 && sources.length === 2 && !own.every((a) => sources.some((s) => s.from.includes(a.name)))) bad("destiny", "bothAncestries");
        // A bought benefit that belongs to a people still needs that people's blood.
        for (const b of draft.benefits.filter((x) => !x.ancestry)) {
            const e = find(b, "benefit");
            if (e && onlyAncestry(e) && own.length && !ancestrySources(e, own).length) bad("destiny", "notAncestry", {name: b.name});
        }
    }
    const seen = new Set();
    let heritage = 0;
    for (const b of draft.benefits) {
        const e = find(b, "benefit");
        if (!e && tools.find) bad("destiny", "gone", {name: b.name});
        if (/heritage/i.test(e?.categories ?? "")) heritage++;
        const id = `${baseName(b.name)}|${nameKey(b.detail)}`;
        // Each Sorcerous Initiation is told apart by its Art, in the Sorcery step.
        const initiation = baseName(b.name) === "sorcerous initiation";
        if (seen.has(id) && !initiation) bad("destiny", "twice", {name: b.name});
        seen.add(id);
        if (e?.repeatable && !initiation && !b.detail.trim()) bad("destiny", "detail", {name: b.name});
        if (e) {
            const r = checkRequirement(requirementOf(e, draft), requirementContext(draft, tools, b));
            if (r.state === "no") bad("destiny", "requires", {name: b.name, what: r.missing.join(", ")});
            if (r.state === "ask") ask("destiny", "askRequires", {name: b.name, what: r.missing.join(", ")});
        }
        if (["head of house", "heir"].includes(baseName(b.name))) ask("destiny", "permission", {name: b.name});
    }
    if (!sc && heritage > 1) bad("destiny", "heritage");

    // Drawbacks
    const alloc = allocateDrawbacks(draft);
    if (alloc.missing) bad("drawbacks", "drawbacksLeft", {n: alloc.missing});
    if (alloc.voluntary.length && draft.drawbacks.filter((d) => !forcedDrawback(draft, d)).length > draft.benefits.length) bad("drawbacks", "moreDrawbacks");
    const once = new Set();
    for (const d of draft.drawbacks) {
        const e = find(d, "drawback");
        if (!e && tools.find) bad("drawbacks", "gone", {name: d.name});
        if (isFlaw(d)) {
            if (!d.ability) bad("drawbacks", "flawAbility");
            continue;
        }
        const id = `${baseName(d.name)}|${nameKey(d.detail)}`;
        if (once.has(id)) bad("drawbacks", "twice", {name: d.name});
        once.add(id);
        if (e) {
            const r = checkRequirement(e.requirements, requirementContext(draft, tools));
            if (r.state === "no") bad("drawbacks", "requires", {name: d.name, what: r.missing.join(", ")});
            if (r.state === "ask") ask("drawbacks", "askRequires", {name: d.name, what: r.missing.join(", ")});
        }
    }
    for (const n of ABILITY_NAMES) {
        const flaws = draft.drawbacks.filter((d) => isFlaw(d) && d.ability === n).length;
        if (flaws > Math.max(0, draft.abilities[n] - 1)) bad("drawbacks", "flawCap", {name: n, n: Math.max(0, draft.abilities[n] - 1)});
    }

    // Sorcery
    const grants = sorceryGrants(draft);
    if (stepsFor(draft).includes("sorcery")) {
        const {arts, works} = draft.sorcery;
        // A book without Arts (Chronicle of Sorcery) can only offer Works.
        const available = tools.available ?? {art: Infinity, work: Infinity};
        const wantArts = Math.min(grants.arts, available.art), wantWorks = Math.min(grants.works, available.work);
        if (arts.length < wantArts) bad("sorcery", "artsLeft", {n: wantArts - arts.length});
        if (arts.length > grants.arts) bad("sorcery", "artsOver", {n: grants.arts});
        if (works.length < wantWorks) bad("sorcery", "worksLeft", {n: wantWorks - works.length});
        if (works.length > grants.works) bad("sorcery", "worksOver", {n: grants.works});
        // Natural Sorcerer knows one Work without its Art.
        const free = draft.benefits.some((b) => baseName(b.name) === "natural sorcerer") ? 1 : 0;
        const known = new Set(arts.map((a) => nameKey(a.name)));
        const strays = works.filter((w) => { const art = find(w, "work")?.art; return art && !known.has(nameKey(art)); });
        if (available.art && strays.length > free) bad("sorcery", "strayWork", {name: strays.at(-1).name});
    }

    // Possessions
    const p = purse(draft);
    if (!draft.coin) bad("possessions", "coin");
    else {
        if (p.stale) bad("possessions", "coinStale", {n: draft.coin.rank});
        if (p.spent > p.total) bad("possessions", "coinOver");
        else if (p.spent < p.half) bad("possessions", "coinHalf");
    }
    for (const g of draft.gear) {
        const e = find(g, g.type);
        if (!e && tools.find) bad("possessions", "gone", {name: g.name});
        if (e && !e.cost) ask("possessions", "noPrice", {name: g.name});
    }
    return out;
}

/** True when a benefit belongs to ancestries and to nothing else, so no one outside them may buy it. */
export function onlyAncestry(entry) {
    const tags = ancestryTags(entry.categories);
    return tags.length > 0 && !tags.includes("any") && !String(entry.categories).replace(/ancestry\s*\([^)]*\)/i, "").replace(/[,\s]/g, "");
}

/** Keep fixed choices in step with the ancestry: a kurgulan's benefits and drawbacks, and ranks that never fall below the start. */
export function applySpecialAncestry(draft, entries) {
    const own = specialAncestry(draft);
    const fixed = Object.values(SPECIAL_ANCESTRIES);
    const same = (names, e) => names.some((n) => baseName(n) === baseName(e.name));
    for (const s of fixed) if (s !== own) {
        draft.benefits = draft.benefits.filter((b) => !same(s.benefits, b));
        draft.drawbacks = draft.drawbacks.filter((b) => !same(s.drawbacks, b));
    }
    if (!own) return;
    draft.benefits = draft.benefits.filter((b) => !b.ancestry || same(own.benefits, b));
    const missing = (names, have) => names.filter((n) => !have.some((e) => baseName(e.name) === baseName(n)));
    for (const n of missing(own.benefits, draft.benefits)) draft.benefits.unshift({uuid: entries.benefit?.(n)?.uuid ?? "", name: n, detail: "", ancestry: true});
    for (const n of missing(own.drawbacks, draft.drawbacks)) draft.drawbacks.unshift({uuid: entries.drawback?.(n)?.uuid ?? "", name: n, detail: "", ability: ""});
    for (const k of own.barred) delete draft.specialties[k];
}

/** Move ranks that were never bought when the ancestry (and so the starting ranks) changes. */
export function changeAncestry(draft, ancestries) {
    const before = Object.fromEntries(ABILITY_NAMES.map((n) => [n, startRank(draft, n)]));
    draft.ancestries = ancestries;
    for (const n of ABILITY_NAMES) draft.abilities[n] = clamp(draft.abilities[n] + startRank(draft, n) - before[n], 1, 9);
}

/* ------------------------------------------------------------------ the finished character */

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const para = (s) => String(s ?? "").split(/\n+/).map((x) => x.trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join("");

/** The Actor's system data. Its Items are added by the Foundry side. */
export function actorSystem(draft) {
    const d = derive(draft), destiny = destinyBudget(draft), money = splitMoney(Math.max(0, purse(draft).left), draft.rules), t = draft.details;
    const points = sorceryGrants(draft).points;
    const stat = (k) => ({modifier: d[k].mod});
    const history = [draft.events.some((e) => e.trim()) ? `<ul>${draft.events.filter((e) => e.trim()).map((e) => `<li>${esc(e.trim())}</li>`).join("")}</ul>` : "", para(t.history)].join("");
    return {
        age: int(draft.age), gender: draft.gender, house: draft.house.name, ancestries: draft.ancestries.filter(Boolean).join(" / "),
        goal: draft.goal, motivation: draft.motivation, virtue: draft.virtue, vice: draft.vice,
        height: t.height, weight: t.weight, eyeColor: t.eyeColor, hairColor: t.hairColor, mannerisms: t.mannerisms, distinguishingFeatures: t.distinguishingFeatures,
        allies: para(t.allies), enemies: para(t.enemies), oaths: para(t.oaths), heraldry: t.heraldry, motto: para(t.motto), personalHistory: history,
        destinyPoints: {current: Math.max(0, destiny.left), max: Math.max(0, destiny.left)}, sorceryPoints: {current: points, max: points},
        coins: money, movement: {modifier: d.movement.mod},
        derivedStats: Object.fromEntries(["intrigueDefense", "composure", "combatDefense", "health", "sorceryDefense"].map((k) => [k, stat(k)]))
    };
}
