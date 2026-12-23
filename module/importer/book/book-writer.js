/**
 * Writes book entries into world compendiums: one compendium per book and kind, grouped in a Compendium
 * sidebar folder named after the book. Re-importing the same book replaces its earlier documents.
 *
 * Adapted from geek-io/rqgimporterfoundry (MIT).
 */
import {KIND_INFO, SYSTEM_ID, actorData, houseData, itemData, journalData} from "./book-documents.js";
import {slugify} from "./layout.js";

const CHUNK = 40;

const CC = () => foundry.documents?.collections?.CompendiumCollection ?? globalThis.CompendiumCollection;
const keyOf = (type, name) => `${type}|${String(name).toLowerCase().trim()}`;

export class BookWriter {
    /**
     * @param {{key: string, title: string, short: string}} book
     * @param {object} [options]
     * @param {"packs"|"world"} [options.target]   World compendiums per kind, or world folders.
     * @param {boolean} [options.skipExisting]      Leave out entries the system compendiums already have.
     * @param {boolean} [options.linkItems]         Give NPCs the full items (weapons, armor, qualities) from compendiums.
     * @param {Function} [options.onProgress]       (message) => void
     */
    constructor(book, {target = "packs", skipExisting = false, linkItems = true, onProgress = () => {}} = {}) {
        this.book = book;
        this.target = target;
        this.skipExisting = skipExisting;
        this.linkItems = linkItems;
        this.onProgress = onProgress;
        this.summary = {created: 0, replaced: 0, skipped: 0, packs: new Set(), warnings: []};
    }

    /* ------------------------------------------------------------ targets */

    async #compendiumFolder() {
        if (this._folder) return this._folder;
        let f = game.folders.find((x) => x.type === "Compendium" && x.name === this.book.title);
        f ??= await Folder.implementation.create({name: this.book.title, type: "Compendium", sorting: "a", color: "#24496e"});
        return (this._folder = f);
    }

    async #worldFolder(docType, kind) {
        const name = this.book.title;
        let parent = game.folders.find((f) => f.type === docType && f.name === name && !f.folder);
        parent ??= await Folder.implementation.create({name, type: docType, sorting: "a"});
        const label = KIND_INFO[kind].label;
        let sub = game.folders.find((f) => f.type === docType && f.name === label && f.folder?.id === parent.id);
        sub ??= await Folder.implementation.create({name: label, type: docType, sorting: "a", folder: parent.id});
        return sub;
    }

    /** The world compendium for a kind, created on first use. */
    async packFor(kind) {
        const info = KIND_INFO[kind];
        const name = `cs-${slugify(this.book.key)}-${slugify(info.label)}`.slice(0, 60);
        let pack = game.packs.get(`world.${name}`);
        if (!pack) {
            pack = await CC().createCompendium({label: `${this.book.title}: ${info.label}`, name, type: info.docType, system: SYSTEM_ID});
        }
        if (pack.locked) await pack.configure({locked: false});
        const folder = await this.#compendiumFolder();
        try {
            if (pack.folder?.id !== folder.id) await (pack.setFolder ? pack.setFolder(folder) : pack.configure({folder: folder.id}));
        } catch (err) {
            console.warn(`${SYSTEM_ID} | could not move ${pack.collection} into its folder`, err);
        }
        this.summary.packs.add(pack.metadata.label);
        return pack;
    }

    /* -------------------------------------------------------------- write */

    /** Replace this book's documents of one kind with `datas`. */
    async #replace(kind, datas) {
        const info = KIND_INFO[kind];
        const cls = CONFIG[info.docType].documentClass;
        datas.sort((a, b) => a.name.localeCompare(b.name, undefined, {sensitivity: "base", numeric: true}));
        datas.forEach((d, i) => (d.sort = (i + 1) * 100));
        let pack = null;
        let old = [];
        if (this.target === "packs") {
            pack = await this.packFor(kind);
            const index = await pack.getIndex({fields: [`flags.${SYSTEM_ID}.bookKey`]});
            old = index.filter((i) => i.flags?.[SYSTEM_ID]?.bookKey === this.book.key).map((i) => i._id);
        } else {
            const folder = await this.#worldFolder(info.docType, kind);
            datas.forEach((d) => (d.folder = folder.id));
            old = game.collections.get(info.docType).filter((d) => d.getFlag(SYSTEM_ID, "bookKey") === this.book.key && d.getFlag(SYSTEM_ID, "kind") === kind)
                .map((d) => d.id);
        }
        const opts = pack ? {pack: pack.collection} : {};
        for (let i = 0; i < old.length; i += CHUNK) await cls.deleteDocuments(old.slice(i, i + CHUNK), opts);
        this.summary.replaced += Math.min(old.length, datas.length);
        const created = [];
        for (let i = 0; i < datas.length; i += CHUNK) {
            created.push(...await cls.createDocuments(datas.slice(i, i + CHUNK), opts));
            this.onProgress(game.i18n.format("CS.importer.book.writing", {label: info.label, done: Math.min(i + CHUNK, datas.length), total: datas.length}));
        }
        this.summary.created += created.length;
        return created;
    }

    /**
     * Write entries from sifrp-book.parseBook().
     * @param {object[]} entries
     */
    async write(entries) {
        const existing = this.skipExisting || this.linkItems ? await systemItemIndex() : new Map();
        const byKind = new Map();
        for (const e of entries) {
            if (!byKind.has(e.kind)) byKind.set(e.kind, []);
            byKind.get(e.kind).push(e);
        }
        const bookItems = new Map(); // type|name -> data, for NPC embeds
        for (const [kind, list] of byKind) {
            const info = KIND_INFO[kind];
            if (info?.docType !== "Item") continue;
            const datas = [];
            for (const e of list) {
                const d = itemData(e, this.book);
                if (!d) continue;
                bookItems.set(keyOf(d.type, d.name), d);
                if (this.skipExisting && existing.has(keyOf(d.type, d.name))) {
                    this.summary.skipped++;
                    continue;
                }
                datas.push(d);
            }
            if (datas.length) await this.#replace(kind, datas);
        }
        if (byKind.has("npc")) {
            const datas = [];
            for (const e of byKind.get("npc")) {
                const {actor, warnings} = actorData(e, this.book);
                if (!actor) {
                    this.summary.warnings.push(`${e.name}: ${warnings.join("; ")}`);
                    continue;
                }
                if (this.linkItems) actor.items = await Promise.all(actor.items.map((it) => linkItem(it, bookItems, existing)));
                datas.push(actor);
            }
            if (datas.length) await this.#replace("npc", datas);
        }
        if (byKind.has("house")) await this.#replace("house", byKind.get("house").map((e) => houseData(e, this.book)));
        if (byKind.has("journal")) {
            const datas = byKind.get("journal").map((e) => journalData(e, this.book));
            if (datas.length) await this.#replace("journal", datas);
        }
        return this.summary;
    }
}

/* ------------------------------------------------------------------ linking */

/** Index of the system's own Item compendiums: type|name -> {pack, id}. */
export async function systemItemIndex() {
    const index = new Map();
    for (const pack of game.packs.filter((p) => p.metadata.packageName === SYSTEM_ID && p.documentName === "Item")) {
        for (const entry of await pack.getIndex({fields: ["type"]})) index.set(keyOf(entry.type, entry.name), {pack, id: entry._id});
    }
    return index;
}

/**
 * Swap a stat block's bare item for the full one (book first, then system compendium), keeping what the
 * stat block says about ratings and equipped state.
 */
async function linkItem(item, bookItems, systemIndex) {
    if (item.type === "ability") return item;
    let base = bookItems.get(keyOf(item.type, item.name));
    if (!base) {
        const hit = systemIndex.get(keyOf(item.type, item.name));
        const doc = hit ? await hit.pack.getDocument(hit.id) : null;
        if (doc) {
            base = doc.toObject();
            delete base._id;
            base._stats = {compendiumSource: doc.uuid};
        }
    }
    if (!base) return item;
    const data = foundry.utils.deepClone(base);
    delete data.flags?.[SYSTEM_ID]?.bookKey;
    data.flags = foundry.utils.mergeObject(data.flags ?? {}, item.flags ?? {}, {inplace: false});
    if (["weapon", "armor"].includes(item.type)) data.system.equipped = item.system.equipped ?? data.system.equipped;
    return data;
}
