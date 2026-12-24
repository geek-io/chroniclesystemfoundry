/**
 * Turns book entries (sifrp-book.js) into Chronicle System document data.
 * Pure ES module so it can be tested in Node; the Foundry side lives in book-writer.js.
 */
import {buildItem, canonicalAbility} from "../parsers.js";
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
    work: {label: "Sorcerous Works", docType: "Item", itemType: "work", img: "icons/svg/book.svg"},
    art: {label: "Sorcerous Arts", docType: "Item", itemType: "art", img: "icons/svg/aura.svg"},
    holding: {label: "Holdings", docType: "Item", itemType: "holding", img: "icons/svg/house.svg"},
    house: {label: "Houses", docType: "Actor", img: "icons/svg/castle.svg"},
    pc: {label: "Player Characters", docType: "Actor", img: "icons/svg/mystery-man.svg"},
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
    if (entry.kind === "work") {
        const kind = String(entry.workType).toUpperCase();
        Object.assign(doc.system, {
            art: entry.art ?? "", workType: /RITUAL/.test(kind) && /SPELL/.test(kind) ? "BOTH" : /RITUAL/.test(kind) ? "RITUAL" : "SPELL", test: entry.test ?? "",
            testAbility: canonicalAbility(String(entry.test ?? "").split(/[ ,(]/)[0]) ?? "", learningTime: entry.learning ?? "", learningDifficulty: Number(entry.learningDifficulty) || 9,
            price: entry.price ?? "", resonances: entry.resonances ?? ""
        });
        Object.assign(doc.system.ritual, {alignment: entry.alignment ?? "", invocation: entry.invocation ?? "", unleashing: entry.unleashing ?? ""});
    }
    if (entry.kind === "art") Object.assign(doc.system, {tools: entry.tools ?? "", initiation: entry.initiation ?? "", workList: (entry.works ?? []).map((name) => ({name}))});
    if (entry.kind === "holding") Object.assign(doc.system, {fortuneDice: entry.fortuneDice ?? "", fortuneModifier: entry.fortuneModifier ?? 0});
    if (entry.kind === "weapon" && entry.range) doc.system.range = entry.range;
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
    actor.prototypeToken = entry.kind === "pc" ? {name: entry.name, actorLink: true, disposition: 1} : {name: entry.name, actorLink: false, disposition: actor.system.npcKind === "animal" ? 0 : -1};
    actor.flags = foundryMerge(actor.flags ?? {}, flags(book, entry));
    return {actor, warnings};
}

/** House actor data: the printed facts and history; resources are left for the Narrator. */
export function houseData(entry, book) {
    const row = (label, value) => (value ? `<li><strong>${label}:</strong> ${escapeHtml(value)}</li>` : "");
    const facts = [row("Ranking", entry.ranking), row("Lands", entry.lands), row("Castle", entry.castle), row("Arms", entry.arms), row("Motto", entry.motto)].join("");
    const resource = () => ({startingValue: 0, description: "", total: 0});
    return {
        name: entry.name, type: "house", img: KIND_INFO.house.img,
        system: {
            realm: entry.realm ?? "", liege: entry.liege ?? "", motto: entry.motto ?? "",
            history: `${facts ? `<ul>${facts}</ul>` : ""}\n${entry.description}\n<p><em>${escapeHtml(entry.source)}</em></p>`,
            defense: resource(),
            influence: resource(), lands: resource(), law: resource(), population: resource(), power: resource(), wealth: resource()
        },
        prototypeToken: {name: entry.name, actorLink: true, disposition: 0},
        flags: flags(book, entry)
    };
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
        case "work": return [entry.art, entry.workType, entry.test, entry.learning].filter(Boolean).join(" · ");
        case "art": return entry.works?.join(", ") ?? "";
        case "holding": return [entry.resource && `${entry.resource.charAt(0).toUpperCase()}${entry.resource.slice(1)} ${entry.investment}`, entry.buildTime, entry.requirement && !/^none$/i.test(entry.requirement) && `Requires ${entry.requirement}`].filter(Boolean).join(" · ").slice(0, 140);
        case "house": return [entry.ranking, entry.castle, entry.arms, entry.motto && `“${entry.motto}”`].filter(Boolean).join(" · ").slice(0, 140);
        case "pc":
        case "npc": return [entry.role, entry.text.split("\n").find((t, i) => i && /[a-z] \d/i.test(t)) ?? ""].filter(Boolean).join(" · ").slice(0, 140);
        case "journal": return `${entry.pages.length} pages`;
        default: return "";
    }
}
