import * as Parsers from "./parsers.js";
import {extractPdfText, ocrImage} from "./extractors.js";
import {CSConstants} from "../system/csConstants.js";
import {applySheetTheme} from "../utils/sheetUtils.js";
import LOGGER from "../utils/logger.js";
import {readFileToModel} from "./book/pdf-reader.js";
import {buildDocument} from "./book/layout.js";
import {identifyBook, parseBook, KINDS} from "./book/sifrp-book.js";
import {KIND_INFO, summarize} from "./book/book-documents.js";
import {BookWriter, systemItemIndex} from "./book/book-writer.js";

const {HandlebarsApplicationMixin, ApplicationV2} = foundry.applications.api;

const MODES = {
    auto: "CS.importer.modes.auto",
    statblock: "CS.importer.modes.statblock",
    table: "CS.importer.modes.table",
    json: "CS.importer.modes.json"
};

/**
 * Chronicle System importer.
 *
 * Book tab: read a SIFRP / Chronicle System PDF (or a page-model JSON) and import its benefits, drawbacks,
 * weapons, armor, goods, poisons, stat blocks and chapters into per-book compendiums.
 *
 * Text & Files tab: paste or load text, JSON, CSV/TSV tables, PDFs (text layer, with OCR fallback for scanned pages) or images (OCR),
 * preview what will be created, then import into the world or into an unlocked compendium.
 */
export class CSImporter extends HandlebarsApplicationMixin(ApplicationV2) {
    constructor(options = {}) {
        super(options);
        this.importState = {
            tab: options.tab ?? "book",
            mode: options.mode ?? "auto",
            text: options.text ?? "",
            actorType: "npc",
            itemType: "weapon",
            multiple: true,
            destination: "world",
            folder: "",
            source: "",
            pages: "",
            ocr: true,
            linkCompendium: true,
            parsed: null,
            progress: ""
        };
        this.bookState = {
            fileName: "", book: null, entries: [], excluded: new Set(), kinds: new Set(KINDS.filter((k) => k !== "journal")),
            from: "", to: "", target: "packs", skipExisting: false, linkItems: true, existing: null, open: new Set(), status: "", busy: false
        };
    }

    static DEFAULT_OPTIONS = {
        id: "chronicle-importer",
        classes: ["chroniclesystem", "cs-importer"],
        tag: "form",
        window: {title: "CS.importer.title", icon: "fa-solid fa-file-import", resizable: true},
        position: {width: 760, height: 760},
        form: {handler: CSImporter.#onSubmit, submitOnChange: true, closeOnSubmit: false},
        actions: {
            setMode: CSImporter.#onSetMode,
            preview: CSImporter.#onPreview,
            import: CSImporter.#onImport,
            loadFile: CSImporter.#onLoadFile,
            clear: CSImporter.#onClear,
            example: CSImporter.#onExample,
            setTab: CSImporter.#onSetTab,
            loadBook: CSImporter.#onLoadBook,
            toggleKind: CSImporter.#onToggleKind,
            toggleEntry: CSImporter.#onToggleEntry,
            toggleOpen: CSImporter.#onToggleOpen,
            importBook: CSImporter.#onImportBook
        }
    };

    static PARTS = {
        main: {template: CSConstants.Templates.Apps.IMPORTER, scrollable: [".importer-body"]}
    };

    /** @inheritDoc */
    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        const s = this.importState;
        const itemTypes = Object.fromEntries(Parsers.ITEM_TYPES.map((t) => [t, `TYPES.Item.${t}`]));
        const packs = game.packs.filter((p) => !p.locked && ["Actor", "Item"].includes(p.documentName));
        const destinations = {world: "CS.importer.destinationWorld"};
        for (const p of packs) destinations[p.collection] = `${p.title} (${p.documentName})`;

        const parsed = s.parsed;
        return Object.assign(context, {
            state: s,
            tabs: [["book", "CS.importer.tabs.book", "fa-book"], ["text", "CS.importer.tabs.text", "fa-file-lines"]]
                .map(([id, label, icon]) => ({id, label, icon, active: id === s.tab})),
            isBook: s.tab === "book",
            bookView: this.#bookContext(),
            modes: Object.entries(MODES).map(([id, label]) => ({id, label, active: id === s.mode})),
            actorTypes: {npc: "TYPES.Actor.npc", character: "TYPES.Actor.character"},
            itemTypes,
            destinations,
            showActorOptions: ["auto", "statblock"].includes(s.mode),
            showItemOptions: ["auto", "table"].includes(s.mode),
            preview: parsed ? {
                actors: parsed.actors.map((a) => ({
                    name: a.name,
                    type: game.i18n.localize(`TYPES.Actor.${a.type}`),
                    summary: this.#summarize(a)
                })),
                items: parsed.items.map((i) => ({name: i.name, type: game.i18n.localize(`TYPES.Item.${i.type}`), summary: this.#summarizeItem(i)})),
                warnings: parsed.warnings,
                count: parsed.actors.length + parsed.items.length
            } : null
        });
    }

    #bookContext() {
        const b = this.bookState;
        const groups = [];
        for (const kind of KINDS) {
            const list = b.entries.filter((e) => e.kind === kind);
            if (!list.length) continue;
            const selected = list.filter((e) => !b.excluded.has(e.id)).length;
            groups.push({
                kind, label: game.i18n.localize(`CS.importer.book.kinds.${kind}`), count: list.length, selected,
                enabled: b.kinds.has(kind), open: b.open.has(kind),
                entries: b.open.has(kind) ? list.map((e) => ({
                    id: e.id, name: e.name, page: e.page, summary: summarize(e), checked: !b.excluded.has(e.id),
                    existing: b.existing?.has(`${KIND_INFO[e.kind].itemType ?? ""}|${e.name.toLowerCase()}`)
                })) : []
            });
        }
        const total = groups.filter((g) => g.enabled).reduce((n, g) => n + g.selected, 0);
        return {
            ...b, groups, total, hasBook: !!b.book,
            targets: {packs: "CS.importer.book.targetPacks", world: "CS.importer.book.targetWorld"},
            kindsAll: KINDS.map((k) => ({kind: k, label: `CS.importer.book.kinds.${k}`, checked: b.kinds.has(k)}))
        };
    }

    #summarize(actor) {
        const abilities = (actor.items ?? []).filter((i) => i.type === "ability")
            .map((a) => `${a.name} ${a.system.rating}`).join(", ");
        const other = (actor.items ?? []).filter((i) => i.type !== "ability").map((i) => i.name).join(", ");
        return [abilities, other].filter(Boolean).join(" · ");
    }

    #summarizeItem(item) {
        const s = item.system ?? {};
        switch (item.type) {
            case "weapon": return [s.specialty, s.damage, (s.qualities ?? []).map((q) => `${q.name} ${q.parameter}`.trim()).join(", ")].filter(Boolean).join(" · ");
            case "armor": return `AR ${s.rating} · AP ${s.penalty} · Bulk ${s.bulk}`;
            default: return String(s.description ?? "").replace(/<[^>]+>/g, " ").slice(0, 90);
        }
    }

    /** @inheritDoc */
    async _onRender(context, options) {
        await super._onRender(context, options);
        applySheetTheme(this);
        const file = this.element.querySelector("input.text-file");
        file?.addEventListener("change", (event) => this.#readFile(event.currentTarget.files?.[0]));
        const bookFile = this.element.querySelector("input.book-file");
        bookFile?.addEventListener("change", (event) => this.#readBook(event.currentTarget.files?.[0]));
    }

    /* -------------------------------------------- */
    /*  Form state                                  */
    /* -------------------------------------------- */

    static async #onSubmit(event, form, formData) {
        const data = formData.object;
        const s = this.importState;
        for (const key of ["text", "actorType", "itemType", "destination", "folder", "source", "pages"]) {
            if (key in data) s[key] = data[key];
        }
        for (const key of ["multiple", "ocr", "linkCompendium"]) if (key in data) s[key] = !!data[key];
        const b = this.bookState;
        if (b.book) {
            if (data["book.title"]) b.book.title = data["book.title"];
            if (data["book.short"]) b.book.short = data["book.short"];
        }
        for (const key of ["from", "to", "target"]) if (`book.${key}` in data) b[key] = data[`book.${key}`];
        for (const key of ["skipExisting", "linkItems"]) if (`book.${key}` in data) b[key] = !!data[`book.${key}`];
        // Re-render only when an option that changes the layout changed.
        if (event?.target?.name && ["destination", "book.target"].includes(event.target.name)) this.render();
    }

    _setProgress(message) {
        this.importState.progress = message;
        const el = this.element?.querySelector(".progress");
        if (el) el.textContent = message;
    }

    /* -------------------------------------------- */
    /*  Actions                                     */
    /* -------------------------------------------- */

    static #onSetTab(event, target) {
        this.importState.tab = target.dataset.tab;
        this.render();
    }

    static #onLoadBook() {
        this.element.querySelector("input.book-file")?.click();
    }

    static #onToggleKind(event, target) {
        const kind = target.dataset.kind;
        const b = this.bookState;
        if (target.checked ?? !b.kinds.has(kind)) b.kinds.add(kind);
        else b.kinds.delete(kind);
        this.render();
    }

    static #onToggleEntry(event, target) {
        const id = Number(target.dataset.id);
        if (target.checked) this.bookState.excluded.delete(id);
        else this.bookState.excluded.add(id);
        this.render();
    }

    static #onToggleOpen(event, target) {
        const kind = target.closest("[data-kind]").dataset.kind;
        const open = this.bookState.open;
        if (open.has(kind)) open.delete(kind);
        else open.add(kind);
        this.render();
    }

    /** Read a book PDF (or page model JSON) and find its content. */
    async #readBook(file) {
        if (!file) return;
        const b = this.bookState;
        b.busy = true;
        b.fileName = file.name;
        const status = (msg) => {
            b.status = msg;
            const el = this.element?.querySelector(".book-status");
            if (el) el.textContent = msg;
        };
        this.render();
        try {
            const from = parseInt(b.from) || 1;
            const to = parseInt(b.to) || Infinity;
            const model = await readFileToModel(file, {from, to, onProgress: (done, total) => status(game.i18n.format("CS.importer.book.reading", {done, total}))});
            status(game.i18n.localize("CS.importer.book.analysing"));
            await new Promise((r) => setTimeout(r, 0));
            const doc = buildDocument(model);
            const book = identifyBook(model.title, file.name);
            const entries = parseBook(doc, book, {kinds: KINDS});
            entries.forEach((e, i) => (e.id = i));
            Object.assign(b, {book, entries, excluded: new Set(), open: new Set()});
            b.existing = new Set((await systemItemIndex()).keys());
            const counts = KINDS.map((k) => [k, entries.filter((e) => e.kind === k).length]).filter(([, n]) => n);
            status(game.i18n.format("CS.importer.book.found", {
                count: entries.length,
                details: counts.map(([k, n]) => `${n} ${game.i18n.localize(`CS.importer.book.kinds.${k}`)}`).join(", ")
            }));
            if (!entries.length) status(game.i18n.localize("CS.importer.book.nothingFound"));
        } catch (err) {
            LOGGER.error("Book import failed", err);
            status(game.i18n.format("CS.importer.failed", {error: err.message}));
        }
        b.busy = false;
        this.render();
    }

    static async #onImportBook() {
        this.#syncFormState();
        const b = this.bookState;
        if (!b.book || b.busy) return;
        const entries = b.entries.filter((e) => b.kinds.has(e.kind) && !b.excluded.has(e.id));
        if (!entries.length) {
            ui.notifications.warn("CS.importer.nothingToImport", {localize: true});
            return;
        }
        b.busy = true;
        const status = (msg) => {
            b.status = msg;
            const el = this.element?.querySelector(".book-status");
            if (el) el.textContent = msg;
        };
        try {
            const writer = new BookWriter(b.book, {target: b.target, skipExisting: b.skipExisting, linkItems: b.linkItems, onProgress: status});
            const summary = await writer.write(entries);
            const msg = game.i18n.format("CS.importer.book.done", {created: summary.created, skipped: summary.skipped, packs: [...summary.packs].join(", ") || "—"});
            status(msg);
            ui.notifications.info(msg);
            for (const w of summary.warnings) LOGGER.warn(w);
        } catch (err) {
            LOGGER.error("Book import failed", err);
            status(game.i18n.format("CS.importer.failed", {error: err.message}));
            ui.notifications.error(game.i18n.format("CS.importer.failed", {error: err.message}));
        }
        b.busy = false;
        this.render();
    }

    static #onSetMode(event, target) {
        this.importState.mode = target.dataset.mode;
        this.importState.parsed = null;
        this.render();
    }

    static #onClear() {
        Object.assign(this.importState, {text: "", parsed: null, progress: ""});
        this.render();
    }

    static #onExample(event, target) {
        this.importState.text = EXAMPLES[target.dataset.example] ?? "";
        this.importState.mode = target.dataset.mode ?? this.importState.mode;
        this.importState.parsed = null;
        this.render();
    }

    static #onLoadFile() {
        this.element.querySelector("input.text-file")?.click();
    }

    static async #onPreview() {
        this.#syncFormState();
        try {
            this.importState.parsed = this.parse(this.importState.text);
        } catch (err) {
            LOGGER.error("Importer parse failed", err);
            this.importState.parsed = {actors: [], items: [], warnings: [err.message]};
        }
        this.render();
    }

    static async #onImport() {
        this.#syncFormState();
        if (!this.importState.parsed) this.importState.parsed = this.parse(this.importState.text);
        const {actors, items} = this.importState.parsed;
        if (!actors.length && !items.length) {
            ui.notifications.warn("CS.importer.nothingToImport", {localize: true});
            return;
        }
        try {
            const created = await CSImporter.createDocuments({actors, items}, {
                pack: this.importState.destination === "world" ? null : this.importState.destination,
                folder: this.importState.folder,
                linkCompendium: this.importState.linkCompendium,
                onProgress: (msg) => this._setProgress(msg)
            });
            ui.notifications.info(game.i18n.format("CS.importer.done", {count: created.length}));
            this._setProgress(game.i18n.format("CS.importer.done", {count: created.length}));
        } catch (err) {
            LOGGER.error("Import failed", err);
            ui.notifications.error(game.i18n.format("CS.importer.failed", {error: err.message}));
        }
    }

    #syncFormState() {
        const form = this.form ?? this.element;
        if (!form) return;
        const data = new foundry.applications.ux.FormDataExtended(form).object;
        CSImporter.#onSubmit.call(this, null, form, {object: data});
    }

    /* -------------------------------------------- */
    /*  Parsing                                     */
    /* -------------------------------------------- */

    /**
     * Parse text according to the current mode.
     * @param {string} text
     * @returns {{actors: object[], items: object[], warnings: string[]}}
     */
    parse(text) {
        const s = this.importState;
        let mode = s.mode;
        if (mode === "auto") mode = Parsers.detectFormat(text);
        const source = s.source;
        switch (mode) {
            case "json":
                return Parsers.parseJSON(text);
            case "table": {
                const {items, warnings} = Parsers.parseItemTable(text, s.itemType, {source});
                return {actors: [], items, warnings};
            }
            case "statblock": {
                const blocks = s.multiple ? Parsers.splitStatBlocks(text) : [text];
                const actors = [];
                const warnings = [];
                for (const block of blocks) {
                    const result = Parsers.parseStatBlock(block, {type: s.actorType, source});
                    if (result.actor) actors.push(result.actor);
                    warnings.push(...result.warnings);
                }
                return {actors, items: [], warnings};
            }
            default:
                return {actors: [], items: [], warnings: [game.i18n.localize("CS.importer.unknownFormat")]};
        }
    }

    async #readFile(file) {
        if (!file) return;
        const name = file.name.toLowerCase();
        try {
            if (name.endsWith(".pdf")) {
                this._setProgress(game.i18n.localize("CS.importer.readingPdf"));
                const text = await extractPdfText(await file.arrayBuffer(), {
                    pages: this.importState.pages,
                    ocr: this.importState.ocr,
                    language: game.settings.get(CSConstants.Settings.SYSTEM_NAME, CSConstants.Settings.OCR_LANGUAGE),
                    onProgress: (msg) => this._setProgress(msg)
                });
                this.importState.text = text;
            } else if (/\.(png|jpe?g|webp|gif|bmp|tiff?)$/.test(name)) {
                this._setProgress(game.i18n.localize("CS.importer.runningOcr"));
                this.importState.text = await ocrImage(file, {
                    language: game.settings.get(CSConstants.Settings.SYSTEM_NAME, CSConstants.Settings.OCR_LANGUAGE),
                    onProgress: (msg) => this._setProgress(msg)
                });
            } else {
                this.importState.text = await file.text();
                if (name.endsWith(".json")) this.importState.mode = "json";
                else if (/\.(csv|tsv)$/.test(name)) this.importState.mode = "table";
            }
            this.importState.parsed = null;
            this.importState.progress = game.i18n.format("CS.importer.loaded", {name: file.name});
        } catch (err) {
            LOGGER.error("Could not read file", err);
            this.importState.progress = game.i18n.format("CS.importer.failed", {error: err.message});
        }
        this.render();
    }

    /* -------------------------------------------- */
    /*  Document creation (also usable from macros) */
    /* -------------------------------------------- */

    /**
     * Create parsed documents.
     * @param {{actors?: object[], items?: object[]}} data
     * @param {object} [options]
     * @param {string|null} [options.pack]          Compendium collection id, or null for the world.
     * @param {string} [options.folder]             Folder name to create/put world documents in.
     * @param {boolean} [options.linkCompendium]    Replace embedded items with matching system compendium entries.
     * @param {Function} [options.onProgress]
     * @returns {Promise<Document[]>}
     */
    static async createDocuments({actors = [], items = []} = {}, {pack = null, folder = "", linkCompendium = true, onProgress = () => {}} = {}) {
        const created = [];
        const validItemTypes = new Set(game.documentTypes?.Item ?? Parsers.ITEM_TYPES);
        const clean = (list) => list.filter((d) => d && validItemTypes.has(d.type));
        const lookup = linkCompendium ? await CSImporter.#compendiumLookup() : null;

        const folderFor = async (type) => {
            if (!folder || pack) return null;
            const existing = game.folders.find((f) => f.type === type && f.name === folder);
            return (existing ?? await Folder.implementation.create({name: folder, type})).id;
        };

        if (items.length) {
            onProgress(game.i18n.format("CS.importer.creating", {count: items.length, type: game.i18n.localize("DOCUMENT.Items")}));
            const folderId = await folderFor("Item");
            const data = clean(items).map((i) => ({...i, folder: folderId}));
            created.push(...await Item.implementation.createDocuments(data, {pack}));
        }

        if (actors.length) {
            onProgress(game.i18n.format("CS.importer.creating", {count: actors.length, type: game.i18n.localize("DOCUMENT.Actors")}));
            const folderId = await folderFor("Actor");
            const data = [];
            for (const actor of actors) {
                const embedded = [];
                for (const item of clean(actor.items ?? [])) embedded.push(lookup ? await lookup(item) : item);
                data.push({...actor, items: embedded, folder: folderId});
            }
            created.push(...await Actor.implementation.createDocuments(data, {pack}));
        }
        return created;
    }

    /**
     * Build a function that swaps parsed items for the system compendium version (keeping parsed ratings).
     */
    static async #compendiumLookup() {
        const index = new Map();
        for (const pack of game.packs.filter((p) => p.metadata.packageName === CSConstants.SYSTEM_ID && p.documentName === "Item")) {
            for (const entry of await pack.getIndex({fields: ["type"]})) {
                index.set(`${entry.type}|${entry.name.toLowerCase()}`, {pack, id: entry._id});
            }
        }
        return async (item) => {
            const hit = index.get(`${item.type}|${String(item.name).toLowerCase()}`);
            if (!hit) return item;
            const doc = await hit.pack.getDocument(hit.id);
            if (!doc) return item;
            const data = doc.toObject();
            delete data._id;
            data._stats = {compendiumSource: doc.uuid};
            if (item.type === "ability") {
                data.system.rating = item.system.rating;
                const specialties = Array.isArray(data.system.specialties) ? data.system.specialties : Object.values(data.system.specialties ?? {});
                for (const spec of item.system.specialties ?? []) {
                    const match = specialties.find((s) => s.name.toLowerCase() === spec.name.toLowerCase());
                    if (match) match.rating = spec.rating;
                    else specialties.push(spec);
                }
                data.system.specialties = specialties;
            } else if (["weapon", "armor"].includes(item.type)) {
                data.system.equipped = item.system.equipped ?? data.system.equipped;
            }
            return data;
        };
    }
}

/* -------------------------------------------- */

const EXAMPLES = {
    statblock: `SER EXAMPLE OF HOUSE PLACEHOLDER
Knight of a minor house
Agility 3, Animal Handling 3 (Ride 1B), Athletics 4 (Strength 1B), Awareness 3, Endurance 4, Fighting 5 (Long Blades 2B, Shields 1B), Status 4 (Tournaments 1B), Warfare 3, Will 3
Combat Defense 8 Health 12 Armor Rating 9 Armor Penalty -5 Movement 3
Intrigue Defense 10 Composure 9
Longsword 5D+2B, 6 damage, Adaptable
Lance (Fighting 5D): 9 damage, Bulk 1, Impale, Mounted, Powerful, Reach, Slow
Benefits: Armor Mastery, Shield Mastery
Equipment: Plate armor, shield, longsword, lance, warhorse`,
    table: `Name,Specialty,Training,Damage,Qualities,Cost,Weight
Example Blade,Fighting:Long Blades,,Athletics+2,Adaptable,100,4
Example Bow,Marksmanship:Bows,1,Agility+2,"Long Range, Two-Handed",50,2`,
    json: JSON.stringify({
        name: "Example Sellsword",
        kind: "npc",
        abilities: {Agility: 3, Athletics: 3, Endurance: 3, Fighting: {rating: 4, specialties: {Axes: 1}}},
        weapons: [{name: "Example Axe", specialty: "Fighting:Axes", damage: "Athletics+1", qualities: "Adaptable"}],
        benefits: ["Fearsome"],
        notes: "Paid in advance, loyal until the coin runs out."
    }, null, 2)
};
