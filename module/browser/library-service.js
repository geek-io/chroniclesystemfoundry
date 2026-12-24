/**
 * Index of everything the Compendium Browser can show: world Items and Actors plus every visible Item
 * and Actor compendium. Compendium indexes are cached per pack until Refresh.
 *
 * Adapted from geek-io/10kswordsfoundry.
 */
const SYSTEM_ID = "chroniclesystem";
const cache = new Map();

/** Index fields read from compendiums. */
const FIELDS = [
    "type", "img", "system.source", "system.categories", "system.requirements", "system.specialty", "system.damage",
    "system.training", "system.qualities", "system.rating", "system.penalty", "system.bulk", "system.cost", "system.delivery",
    "system.virulence", "system.type", "system.npcKind", "system.description", `flags.${SYSTEM_ID}.bookTitle`
];

export function clearLibraryCache() {
    cache.clear();
}

const plain = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const qualityText = (q) => (Array.isArray(q) ? q : Object.values(q ?? {})).map((x) => `${x.name ?? ""} ${x.parameter ?? ""}`.trim()).join(", ");

/** Book name from a source line ("SIFRP p. 76" -> "SIFRP"). */
export function bookOf(source, fallback = "") {
    const m = String(source ?? "").match(/^(.*?)\s*,?\s*p(?:g|age)?\.?\s*\d/i);
    return (m ? m[1] : source || fallback || "").trim();
}

/** One browser row from a document or a compendium index entry. */
function row(entry, docName, {uuid, source, sourceId, packLabel}) {
    const s = entry.system ?? {};
    const book = entry.flags?.[SYSTEM_ID]?.bookTitle ?? bookOf(s.source, packLabel);
    const details = detailsFor(entry.type, s);
    return {
        uuid, docName, name: entry.name, type: entry.type, img: entry.img || (docName === "Actor" ? "icons/svg/mystery-man.svg" : "icons/svg/item-bag.svg"),
        source, sourceId, book, page: s.source ?? "", details,
        cat: s.categories ?? s.type ?? (docName === "Actor" ? s.npcKind ?? "" : ""), req: s.requirements ?? "", spec: s.specialty ?? "",
        quality: qualityText(s.qualities), cost: s.cost ?? "", description: plain(s.description)
    };
}

function detailsFor(type, s) {
    switch (type) {
        case "weapon": return [String(s.specialty ?? "").replace(":", ": "), s.training ? `${s.training}B` : "", s.damage, qualityText(s.qualities)].filter(Boolean).join(" · ");
        case "armor": return `AR ${s.rating ?? 0} · AP ${s.penalty ?? 0} · Bulk ${s.bulk ?? 0}`;
        case "benefit": return [s.categories, s.requirements && `Requires ${s.requirements}`].filter(Boolean).join(" · ");
        case "holding": return [s.resource && `${s.resource.charAt(0).toUpperCase()}${s.resource.slice(1)} ${s.investment ?? 0}`, s.buildTime].filter(Boolean).join(" · ");
        case "drawback": return s.requirements ? `Requires ${s.requirements}` : "";
        case "poison": return [s.delivery, s.virulence && `Virulence ${s.virulence}`].filter(Boolean).join(" · ");
        case "equipment": return [s.type, s.cost].filter(Boolean).join(" · ");
        default: return "";
    }
}

/**
 * @returns {Promise<{rows: object[], failures: string[]}>}
 */
export async function libraryEntries() {
    const rows = [];
    const failures = [];
    for (const docName of ["Item", "Actor"]) {
        const world = game.collections.get(docName)?.contents ?? [];
        for (const doc of world) {
            if (!doc.testUserPermission(game.user, "OBSERVER")) continue;
            rows.push(row(doc, docName, {uuid: doc.uuid, source: game.i18n.localize(`CS.browser.world.${docName}`), sourceId: `world-${docName}`}));
        }
    }
    for (const pack of game.packs) {
        if (!["Item", "Actor"].includes(pack.documentName) || !pack.visible) continue;
        try {
            let index = cache.get(pack.collection);
            if (!index) {
                index = await pack.getIndex({fields: FIELDS});
                cache.set(pack.collection, index);
            }
            for (const entry of index) {
                rows.push(row(entry, pack.documentName, {uuid: entry.uuid ?? `Compendium.${pack.collection}.${pack.documentName}.${entry._id}`,
                    source: pack.metadata.label, sourceId: pack.collection, packLabel: pack.metadata.label}));
            }
        } catch (err) {
            console.warn(`${SYSTEM_ID} | browser could not index ${pack.collection}`, err);
            failures.push(pack.metadata.label);
        }
    }
    rows.sort((a, b) => a.name.localeCompare(b.name, undefined, {sensitivity: "base", numeric: true}));
    return {rows, failures};
}

const TAGS = {
    type: "type", book: "book", cat: "cat", category: "cat", req: "req", requires: "req", spec: "spec", specialty: "spec",
    quality: "quality", q: "quality", source: "source", pack: "source", cost: "cost"
};

/**
 * Filter rows. The query matches names, details and descriptions; `key:value` terms (type:, book:, cat:,
 * req:, spec:, quality:, source:, cost:) match one field. Quote values with spaces: book:"night's watch".
 */
export function filterLibrary(rows, {query = "", docName = "", type = "", source = "", book = ""} = {}) {
    const terms = [...String(query).toLowerCase().matchAll(/(\w+):"([^"]+)"|(\w+):(\S+)|"([^"]+)"|(\S+)/g)].map((m) => {
        const key = m[1] ?? m[3];
        if (key && TAGS[key]) return {key: TAGS[key], value: m[2] ?? m[4]};
        return {value: m[5] ?? m[6] ?? `${key}:${m[2] ?? m[4]}`};
    });
    return rows.filter((r) => (!docName || r.docName === docName) && (!type || r.type === type) && (!source || r.sourceId === source) && (!book || r.book === book)
        && terms.every(({key, value}) => {
            if (key) return String(r[key] ?? "").toLowerCase().includes(value);
            return `${r.name} ${r.details} ${r.book} ${r.cat} ${r.req} ${r.spec} ${r.quality} ${r.description}`.toLowerCase().includes(value);
        }));
}
