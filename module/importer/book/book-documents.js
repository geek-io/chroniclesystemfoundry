/**
 * Turns book entries (sifrp-book.js) into Chronicle System document data.
 * Pure ES module so it can be tested in Node; the Foundry side lives in book-writer.js.
 */
import {buildItem} from "../parsers.js";
import {statBlockActor} from "./sifrp-book.js";
import {escapeHtml} from "./layout.js";

export const SYSTEM_ID = "chroniclesystem";

/** Kind -> labels, document type and the default icon. */
export const KIND_INFO = {
    benefit: {label: "Benefits", docType: "Item", itemType: "benefit", img: "icons/svg/upgrade.svg"},
    drawback: {label: "Drawbacks", docType: "Item", itemType: "drawback", img: "icons/svg/downgrade.svg"},
    weapon: {label: "Weapons", docType: "Item", itemType: "weapon", img: "icons/svg/sword.svg"},
    armor: {label: "Armor", docType: "Item", itemType: "armor", img: "icons/svg/shield.svg"},
    equipment: {label: "Equipment", docType: "Item", itemType: "equipment", img: "icons/svg/item-bag.svg"},
    poison: {label: "Poisons", docType: "Item", itemType: "poison", img: "icons/svg/poison.svg"},
    npc: {label: "Characters & Creatures", docType: "Actor", img: "icons/svg/mystery-man.svg"},
    journal: {label: "Rules", docType: "JournalEntry", img: "icons/svg/book.svg"}
};

const firstNumber = (t) => {
    const m = String(t ?? "").match(/\((\d+)\)|\b(\d+)\b/);
    return m ? Number(m[1] ?? m[2]) : 0;
};

function flags(book, entry) {
    return {[SYSTEM_ID]: {bookKey: book.key, bookTitle: book.title, kind: entry.kind, page: entry.page ?? null}};
}

/** Item data for an entry, or null for actors/journals. */
export function itemData(entry, book) {
    const info = KIND_INFO[entry.kind];
    if (!info || info.docType !== "Item") return null;
    const record = {...entry, source: entry.source};
    switch (entry.kind) {
        case "weapon":
            record.specialty = `${entry.ability}:${entry.group}`;
            record.damage = entry.damage ? entry.damage.replace(/^@/, "") : "";
            break;
        case "poison":
            record.toxicity = firstNumber(entry.toxicity);
            break;
        default:
    }
    const doc = buildItem(info.itemType, record, [], entry.source);
    doc.name = entry.name;
    doc.img = info.img;
    if (entry.kind === "weapon" && !entry.damage) doc.system.damage = "";
    if (entry.kind === "poison") {
        Object.assign(doc.system, {
            virulence: entry.virulence ?? "", frequency: entry.frequency ?? "", toxicity: firstNumber(entry.toxicity), diagnosis: firstNumber(entry.diagnosis),
            effects: entry.effects ?? "", recovery: entry.recovery ?? "", delivery: entry.delivery ?? ""
        });
    }
    if (entry.kind === "equipment" && entry.category) doc.system.type = entry.category;
    if (entry.kind === "benefit") doc.system.categories = entry.categories ?? "";
    doc.flags = flags(book, entry);
    return doc;
}

/** Actor data for a stat block entry. */
export function actorData(entry, book) {
    const {actor, warnings} = statBlockActor(entry);
    if (!actor) return {actor: null, warnings};
    actor.name = entry.name;
    actor.system.source = entry.source;
    actor.prototypeToken = {name: entry.name, actorLink: false, disposition: actor.system.npcKind === "animal" ? 0 : -1};
    actor.flags = foundryMerge(actor.flags ?? {}, flags(book, entry));
    return {actor, warnings};
}

/** JournalEntry data for a chapter entry. */
export function journalData(entry, book) {
    return {
        name: entry.name,
        pages: entry.pages.map((p, i) => ({
            name: p.name, type: "text", sort: (i + 1) * 100,
            text: {format: 1, content: `${p.html}\n<p class="cs-source"><em>${escapeHtml(book.short)} p. ${p.page ?? ""}</em></p>`}
        })),
        flags: flags(book, entry)
    };
}

function foundryMerge(a, b) {
    const out = {...a};
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) ? foundryMerge(out[k] ?? {}, v) : v;
    return out;
}

/** One line describing an entry for previews and the browser. */
export function summarize(entry) {
    switch (entry.kind) {
        case "benefit": return [entry.categories, entry.requirements && `Requires ${entry.requirements}`].filter(Boolean).join(" · ");
        case "drawback": return entry.requirements ? `Requires ${entry.requirements}` : "";
        case "weapon": return [`${entry.ability}: ${entry.group}`, entry.training ? `${entry.training}B training` : "", entry.damage, entry.qualities, entry.cost].filter(Boolean).join(" · ");
        case "armor": return `AR ${entry.rating} · AP ${entry.penalty} · Bulk ${entry.bulk}${entry.cost ? ` · ${entry.cost}` : ""}`;
        case "equipment": return [entry.category, entry.cost].filter(Boolean).join(" · ");
        case "poison": return [entry.delivery, entry.virulence && `Virulence ${entry.virulence}`, entry.cost].filter(Boolean).join(" · ");
        case "npc": return [entry.role, entry.text.split("\n").slice(entry.role ? 2 : 1, entry.role ? 3 : 2).join("")].filter(Boolean).join(" · ").slice(0, 140);
        case "journal": return `${entry.pages.length} pages`;
        default: return "";
    }
}
