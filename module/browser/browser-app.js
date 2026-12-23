import {libraryEntries, filterLibrary, clearLibraryCache} from "./library-service.js";
import {CSConstants} from "../system/csConstants.js";
import {applySheetTheme} from "../utils/sheetUtils.js";

const {HandlebarsApplicationMixin, ApplicationV2} = foundry.applications.api;
const PAGE = 60;

/**
 * Compendium Browser: search world and compendium Items and Actors, view them, drag them onto sheets,
 * the sidebar or the canvas, or copy them into the world.
 */
export class CSCompendiumBrowser extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
        id: "chronicle-compendium-browser",
        classes: ["chroniclesystem", "cs-browser"],
        window: {title: "CS.browser.title", icon: "fa-solid fa-book-atlas", resizable: true},
        position: {width: 820, height: 720},
        actions: {
            inspect: CSCompendiumBrowser.#onInspect,
            importDoc: CSCompendiumBrowser.#onImport,
            refresh: CSCompendiumBrowser.#onRefresh,
            more: CSCompendiumBrowser.#onMore,
            setDoc: CSCompendiumBrowser.#onSetDoc,
            clearFilters: CSCompendiumBrowser.#onClear
        }
    };

    static PARTS = {
        main: {template: CSConstants.Templates.Apps.BROWSER, scrollable: [".browser-results"]}
    };

    filters = {query: "", docName: "", type: "", source: "", book: ""};
    limit = PAGE;

    /** @inheritDoc */
    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        const {rows, failures} = await libraryEntries();
        this.rows = rows;
        const scoped = rows.filter((r) => !this.filters.docName || r.docName === this.filters.docName);
        const filtered = filterLibrary(rows, this.filters);
        const typeLabel = (r) => game.i18n.localize(`TYPES.${r.docName}.${r.type}`);
        const types = {};
        for (const r of scoped) types[r.type] ??= typeLabel(r);
        const sources = {};
        for (const r of scoped) sources[r.sourceId] ??= r.source;
        const books = {};
        for (const r of scoped) if (r.book) books[r.book] ??= r.book;
        const sortObj = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => a[1].localeCompare(b[1])));
        return Object.assign(context, {
            filters: this.filters,
            docTabs: [["", "CS.browser.all"], ["Item", "DOCUMENT.Items"], ["Actor", "DOCUMENT.Actors"]]
                .map(([id, label]) => ({id, label, active: id === this.filters.docName})),
            types: sortObj(types), sources: sortObj(sources), books: sortObj(books),
            rows: filtered.slice(0, this.limit).map((r) => ({...r, typeLabel: typeLabel(r), inWorld: r.sourceId.startsWith("world-")})),
            count: filtered.length,
            shown: Math.min(this.limit, filtered.length),
            more: filtered.length > this.limit,
            failures: failures.join(", "),
            canCreate: game.user.isGM || game.user.can("ITEM_CREATE")
        });
    }

    /** @inheritDoc */
    async _onRender(context, options) {
        await super._onRender(context, options);
        applySheetTheme(this);
        this._listeners?.abort();
        this._listeners = new AbortController();
        const signal = this._listeners.signal;
        for (const input of this.element.querySelectorAll("[data-filter]")) {
            const live = input.tagName === "INPUT";
            input.addEventListener(live ? "input" : "change", () => {
                this._focus = {filter: input.dataset.filter, cursor: input.selectionStart ?? null};
                this.filters[input.dataset.filter] = input.value;
                this.limit = PAGE;
                clearTimeout(this._timer);
                this._timer = setTimeout(() => this.render(), live ? 200 : 0);
            }, {signal});
        }
        if (this._focus) {
            const input = this.element.querySelector(`[data-filter="${this._focus.filter}"]`);
            input?.focus();
            if (input?.type === "search" && this._focus.cursor !== null) input.setSelectionRange(this._focus.cursor, this._focus.cursor);
            this._focus = null;
        }
        this.element.addEventListener("dragstart", (event) => {
            const li = event.target.closest?.("[data-uuid]");
            if (!li) return;
            event.dataTransfer.setData("text/plain", JSON.stringify({type: li.dataset.doc, uuid: li.dataset.uuid}));
        }, {signal});
    }

    /** @inheritDoc */
    async close(options) {
        clearTimeout(this._timer);
        this._listeners?.abort();
        return super.close(options);
    }

    static async #onInspect(event, target) {
        const doc = await fromUuid(target.closest("[data-uuid]").dataset.uuid);
        if (doc?.testUserPermission(game.user, "OBSERVER")) doc.sheet.render({force: true});
        else ui.notifications.warn("CS.browser.unavailable", {localize: true});
    }

    /** Copy a compendium entry into the world (into a folder named after its compendium). */
    static async #onImport(event, target) {
        const li = target.closest("[data-uuid]");
        const doc = await fromUuid(li.dataset.uuid);
        if (!doc?.pack) return;
        const collection = game.collections.get(doc.documentName);
        const pack = game.packs.get(doc.pack);
        let folder = game.folders.find((f) => f.type === doc.documentName && f.name === pack.metadata.label);
        folder ??= await Folder.implementation.create({name: pack.metadata.label, type: doc.documentName});
        const created = await collection.importFromCompendium(pack, doc.id, {folder: folder.id});
        ui.notifications.info(game.i18n.format("CS.browser.imported", {name: created?.name ?? doc.name}));
    }

    static async #onRefresh() {
        clearLibraryCache();
        this.limit = PAGE;
        await this.render();
    }

    static async #onMore() {
        this.limit += PAGE;
        await this.render();
    }

    static async #onSetDoc(event, target) {
        this.filters.docName = target.dataset.doc;
        this.filters.type = "";
        this.limit = PAGE;
        await this.render();
    }

    static async #onClear() {
        this.filters = {query: "", docName: this.filters.docName, type: "", source: "", book: ""};
        this.limit = PAGE;
        await this.render();
    }
}

let browser;

/** Open the shared browser, optionally on one document kind ("Item" or "Actor"). */
export function openCompendiumBrowser({docName} = {}) {
    browser ??= new CSCompendiumBrowser();
    if (docName !== undefined) browser.filters.docName = docName;
    return browser.render({force: true});
}

/** Clear cached indexes when compendium contents change. */
Hooks.on("updateCompendium", () => clearLibraryCache());
let refreshTimer;
for (const hook of ["createItem", "deleteItem", "createActor", "deleteActor"]) {
    Hooks.on(hook, (doc) => {
        if (doc.pack) clearLibraryCache();
        if (!browser?.rendered) return;
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => browser.render(), 500);
    });
}
