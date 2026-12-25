/**
 * Everything the Character Creator can offer: the system's compendiums, compendiums made by the importer, compendiums
 * from modules, and Items and Houses in the world. The same entry found in several places is offered once.
 */
import {baseName, nameKey, parseCost, plain, ancestryTags} from "./creator-rules.js";

const SYSTEM_ID = "chroniclesystem";
export const GEAR_TYPES = ["weapon", "armor", "equipment", "poison"];
const TYPES = ["ability", "ancestry", "benefit", "drawback", "art", "work", "tradition", ...GEAR_TYPES];
const FIELDS = ["type", "img", "system.source", "system.description", "system.categories", "system.requirements", "system.sorcerousArtAccess",
    "system.requireSorcerousArt", "system.isAStricture", "system.benefitList", "system.rules", "system.ages", "system.specialties", "system.cost",
    "system.specialty", "system.damage", "system.training", "system.qualities", "system.rating", "system.penalty", "system.bulk", "system.art",
    "system.workType", "system.arts", "system.workList", `flags.${SYSTEM_ID}.bookKey`, `flags.${SYSTEM_ID}.bookTitle`];
const HOUSE_FIELDS = ["type", "img", "system.realm", "system.influence", `flags.${SYSTEM_ID}.bookKey`, `flags.${SYSTEM_ID}.bookTitle`];
/** Benefits that open an Art whatever their entry says. */
const ACCESS = ["blood of the sorcerers", "blood of the far isles", "natural sorcerer", "sorcerous initiation"];
const REPEATABLE = /(more than once|multiple times|several times|quality again|take this (quality|benefit) (twice|again))/i;

/** Which game an entry belongs to: "sifrp", "sc", or "any" for homebrew that names no book. */
export function lineOf(entry, collection = "") {
    const key = String(entry.flags?.[SYSTEM_ID]?.bookKey ?? "");
    if (collection.startsWith(`${SYSTEM_ID}.`)) return collection.startsWith(`${SYSTEM_ID}.sc-`) ? "sc" : "sifrp";
    if (key === "sword-chronicle" || key.startsWith("cs-")) return "sc";
    if (key.startsWith("sifrp-") || key === "agot-d20") return "sifrp";
    const source = `${entry.system?.source ?? ""} ${entry.flags?.[SYSTEM_ID]?.bookTitle ?? ""}`;
    if (/sword chronicle/i.test(source)) return "sc";
    if (/sifrp|song of ice/i.test(source)) return "sifrp";
    return "any";
}

const qualities = (q) => (Array.isArray(q) ? q : Object.values(q ?? {})).map((x) => `${x?.name ?? ""} ${x?.parameter ?? ""}`.trim()).filter(Boolean).join(", ");
const names = (v) => (Array.isArray(v) ? v : Object.values(v ?? {})).map((x) => String(x?.name ?? x ?? "").trim()).filter(Boolean);
const signed = (n) => String(n ?? 0).replace("-", "–");

function facts(type, s) {
    if (type === "weapon") return [String(s.specialty ?? "").replace(":", ": "), Number(s.training) ? `Training ${s.training}B` : "", String(s.damage ?? "").replace(/@/g, ""), qualities(s.qualities)].filter(Boolean).join(" · ");
    if (type === "armor") return [`AR ${s.rating ?? 0}`, `AP ${signed(s.penalty)}`, `Bulk ${s.bulk ?? 0}`].join(" · ");
    if (type === "work") return [s.art, s.workType ? String(s.workType).charAt(0) + String(s.workType).slice(1).toLowerCase() : ""].filter(Boolean).join(" · ");
    if (type === "tradition") return String(s.arts ?? "");
    return "";
}

function row(entry, {uuid, sourceId, source, weight, line}) {
    const s = entry.system ?? {};
    const text = plain(s.description);
    let requirements = plain(s.requirements);
    if (!requirements || /^[—–-]+$/.test(requirements)) requirements = s.requireSorcerousArt || s.isAStricture ? "Knowledge of a sorcerous Art" : "";
    return {
        uuid, name: entry.name, type: entry.type, img: entry.img || "", line, sourceId, source, weight,
        book: entry.flags?.[SYSTEM_ID]?.bookTitle || String(s.source ?? "") || source, text, requirements,
        categories: String(s.categories ?? ""), artAccess: !!s.sorcerousArtAccess || (entry.type === "benefit" && ACCESS.includes(baseName(entry.name))), stricture: !!s.isAStricture, repeatable: REPEATABLE.test(text),
        cost: String(s.cost ?? ""), facts: facts(entry.type, s), art: String(s.art ?? ""), workType: String(s.workType ?? ""),
        benefitList: names(s.benefitList), specialties: names(s.specialties), rules: plain(s.rules), ages: s.ages ?? null
    };
}

/** Copies of one entry fill in each other's gaps: an imported book has the full text, the system's own packs the checked requirements. */
function merge(group) {
    group.sort((a, b) => b.weight - a.weight || b.text.length - a.text.length);
    const curated = group.find((r) => r.sourceId.startsWith(`${SYSTEM_ID}.`));
    for (const r of group) {
        if (curated && r.sourceId.startsWith("world.")) r.requirements = curated.requirements;
        for (const k of ["requirements", "categories", "text", "cost", "facts", "art", "workType"]) if (!r[k] || /^[—–-]+$/.test(r[k])) r[k] = group.find((x) => x[k] && !/^[—–-]+$/.test(x[k]))?.[k] ?? r[k];
        for (const k of ["benefitList", "specialties"]) if (!r[k].length) r[k] = group.find((x) => x[k].length)?.[k] ?? [];
        for (const k of ["artAccess", "stricture", "repeatable"]) r[k] = group.some((x) => x[k]);
        r.ages = Object.values(r.ages ?? {}).some(Boolean) ? r.ages : group.find((x) => Object.values(x.ages ?? {}).some(Boolean))?.ages ?? null;
    }
    group.forEach((r, i) => { r.main = i === 0; });
}

let cached = null;
export function clearCreatorCatalog() { cached = null; }
export const creatorCatalog = () => (cached ??= build().catch((err) => { cached = null; throw err; }));

async function build() {
    const rows = [], houses = [], failures = [];
    const house = (entry, uuid, source, line) => {
        const inf = entry.system?.influence ?? {};
        houses.push({uuid, name: entry.name, source, line, realm: entry.system?.realm ?? "", influence: Math.max(Number(inf.total) || 0, Number(inf.startingValue) || 0)});
    };
    const world = (c) => (game.collections.get(c)?.contents ?? []).filter((d) => d.testUserPermission(game.user, "OBSERVER"));
    for (const i of world("Item")) if (TYPES.includes(i.type)) rows.push(row(i, {uuid: i.uuid, sourceId: "world", source: game.i18n.localize("CS.creator.world"), weight: 3, line: lineOf(i)}));
    for (const a of world("Actor")) if (a.type === "house") house(a, a.uuid, game.i18n.localize("CS.creator.world"), "any");
    for (const pack of game.packs) {
        if (!["Item", "Actor"].includes(pack.documentName) || pack.visible === false) continue;
        try {
            const index = await pack.getIndex({fields: pack.documentName === "Item" ? FIELDS : HOUSE_FIELDS});
            const own = pack.collection.startsWith(`${SYSTEM_ID}.`);
            for (const e of index) {
                const uuid = e.uuid ?? `Compendium.${pack.collection}.${pack.documentName}.${e._id}`;
                if (pack.documentName === "Actor") { if (e.type === "house") house(e, uuid, pack.metadata.label, lineOf(e, pack.collection)); continue; }
                if (TYPES.includes(e.type)) rows.push(row(e, {uuid, sourceId: pack.collection, source: pack.metadata.label, weight: own ? 1 : 2, line: lineOf(e, pack.collection)}));
            }
        } catch (err) {
            console.warn(`${SYSTEM_ID} | the character creator could not read ${pack.collection}`, err);
            failures.push(pack.metadata.label);
        }
    }
    const groups = new Map();
    for (const r of rows) {
        const k = `${r.line}|${r.type}|${nameKey(r.name)}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(r);
    }
    for (const g of groups.values()) merge(g);
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: "base"});
    rows.sort(byName);
    houses.sort(byName);
    return new Catalog(rows, houses, failures);
}

class Catalog {
    constructor(rows, houses, failures) {
        Object.assign(this, {rows, houses, failures});
        this.byUuid = new Map(rows.map((r) => [r.uuid, r]));
    }

    /** Entries of the given types for a draft: one per name, from its own game (or every game), or all of one source. */
    list(types, draft, source = "") {
        const want = [types].flat();
        return this.rows.filter((r) => want.includes(r.type) && (draft.allBooks || r.line === "any" || r.line === draft.rules) && (source ? r.sourceId === source : r.main));
    }

    named(type, name, draft) {
        const hits = this.rows.filter((r) => r.type === type && r.main && baseName(r.name) === baseName(name));
        const exact = hits.filter((r) => nameKey(r.name) === nameKey(name));
        const pool = exact.length ? exact : hits;
        return pool.find((r) => r.line === draft.rules) ?? pool.find((r) => r.line === "any") ?? pool[0] ?? null;
    }

    /** The entry behind something in a draft. A compendium that was rebuilt since is matched by name. */
    find(pick, type, draft) {
        const hit = this.byUuid.get(pick?.uuid);
        return hit?.type === type ? hit : pick?.name ? this.named(type, pick.name, draft) : null;
    }

    /** What the rules file needs to check a draft. */
    tools(draft) {
        const known = new Set(this.rows.filter((r) => r.type === "benefit" || r.type === "drawback").map((r) => baseName(r.name)));
        return {
            find: (pick, type) => this.find(pick, type, draft),
            known: (name) => known.has(name),
            available: {art: this.list("art", draft).length, work: this.list("work", draft).length},
            ancestries: draft.ancestries.filter(Boolean).map((n) => this.named("ancestry", n, draft)).filter(Boolean),
            knownSpecialty: (ability, name) => this.specialties(ability).some((s) => nameKey(s) === nameKey(name))
        };
    }

    specialties(ability) {
        return [...new Set(this.rows.filter((r) => r.type === "ability" && r.name.toLowerCase() === ability.toLowerCase()).flatMap((r) => r.specialties))];
    }

    sources(types, draft) {
        const out = new Map();
        for (const r of this.rows) if ([types].flat().includes(r.type) && (draft.allBooks || r.line === "any" || r.line === draft.rules)) out.set(r.sourceId, r.source);
        return [...out].map(([id, label]) => ({id, label})).sort((a, b) => a.label.localeCompare(b.label));
    }

    cost(entry, rules) { return entry ? parseCost(entry.cost, rules) : null; }
    ancestryLabel(entry) { return ancestryTags(entry.categories).join(", "); }
}
