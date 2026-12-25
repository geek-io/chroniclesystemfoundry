/**
 * Character Creator: the nine steps of character creation in one window, opened from the Actors tab.
 *
 * Nothing is written to the world while a draft is being worked on. "Save to chat" puts the draft on a chat card whispered
 * to the GM and the player; the player or any GM can open it again from there. The player submits it, the GM returns it with
 * a note or approves it, and only approval makes an Actor.
 *
 * The approval flow follows geek-io/blackbirdsfoundry and geek-io/10kswordsfoundry.
 */
import * as R from "./creator-rules.js";
import {creatorCatalog, clearCreatorCatalog, GEAR_TYPES} from "./creator-catalog.js";
import {buildActor} from "./creator-export.js";
import {applySheetTheme} from "../utils/sheetUtils.js";

const {ApplicationV2, HandlebarsApplicationMixin, DialogV2} = foundry.applications.api;
const SYSTEM_ID = "chroniclesystem";
const FLAG = "characterCreator";
const TEMPLATES = `systems/${SYSTEM_ID}/templates/apps`;
const ICONS = `systems/${SYSTEM_ID}/assets/icons/game-icons`;
export const DEFAULT_PORTRAIT = `${ICONS}/cowled.svg`;
const LIMIT = 60;
const EDITABLE = ["draft", "review", "changes"];
const STEP_ICONS = {house: "ra-castle-flag", concept: "ra-player", abilities: "ra-muscle-up", specialties: "ra-archery-target", destiny: "ra-crowned-heart",
    drawbacks: "ra-bleeding-hearts", sorcery: "ra-crystal-ball", possessions: "ra-knight-helmet", details: "ra-feather-wing", review: "ra-scroll-unfurled"};
const STATUS_ICONS = {draft: "ra-quill-ink", review: "ra-hourglass", changes: "ra-cycle", created: "ra-crown"};
const ROLE_ICONS = {expert: "book-pile", fighter: "crossed-swords", leader: "crown", rogue: "hooded-assassin", schemer: "chess-king", sorcerer: "crystal-ball"};

const t = (key, data) => (data ? game.i18n.format(`CS.creator.${key}`, data) : game.i18n.localize(`CS.creator.${key}`));
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const option = (value, label, selected) => ({value, label, selected: String(value) === String(selected)});
const short = (text, n = 190) => (text.length > n ? `${text.slice(0, n).replace(/\s+\S*$/, "")}…` : text);

/** The flags a chat card carries. The draft is one JSON string, so saving replaces it whole. */
export const cardData = (message) => message?.flags?.[SYSTEM_ID]?.[FLAG] ?? null;
function readDraft(flags) {
    try { return R.normalizeDraft(JSON.parse(flags?.draftJSON ?? "null")); } catch { return R.emptyDraft(); }
}
export function canOpen(message, user = game.user) {
    const flags = cardData(message);
    return !!flags && (user.isGM || flags.ownerId === user.id || message.author?.id === user.id);
}
const issueText = (i) => t(`issue.${i.key}`, Object.fromEntries(Object.entries(i.data ?? {}).map(([k, v]) => [k, v ?? ""])));

export class CSCharacterCreator extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
        classes: ["chroniclesystem", "cs-creator"],
        window: {title: "CS.creator.title", icon: "ra ra-quill-ink", resizable: true},
        position: {width: 1040, height: 800},
        actions: {
            goto: CSCharacterCreator.#onGoto, turn: CSCharacterCreator.#onTurn, setRules: CSCharacterCreator.#onSetRules,
            role: CSCharacterCreator.#onRole, roll: CSCharacterCreator.#onRoll, addEvent: CSCharacterCreator.#onAddEvent, removeEvent: CSCharacterCreator.#onRemoveEvent,
            pickImage: CSCharacterCreator.#onPickImage, rank: CSCharacterCreator.#onRank, addLanguage: CSCharacterCreator.#onAddLanguage,
            removeLanguage: CSCharacterCreator.#onRemoveLanguage, languageRank: CSCharacterCreator.#onLanguageRank, dice: CSCharacterCreator.#onDice,
            addSpecialty: CSCharacterCreator.#onAddSpecialty, add: CSCharacterCreator.#onAdd, remove: CSCharacterCreator.#onRemove,
            clearCoin: CSCharacterCreator.#onClearCoin, quantity: CSCharacterCreator.#onQuantity, inspect: CSCharacterCreator.#onInspect, refresh: CSCharacterCreator.#onRefresh,
            save: CSCharacterCreator.#onSave, submitDraft: CSCharacterCreator.#onSubmit, withdraw: CSCharacterCreator.#onWithdraw,
            sendBack: CSCharacterCreator.#onSendBack, approve: CSCharacterCreator.#onApprove, openActor: CSCharacterCreator.#onOpenActor
        }
    };

    static PARTS = {main: {template: `${TEMPLATES}/creator.hbs`, scrollable: [".cc-steps", ".cc-main", ".cc-ledger", ".cc-library"]}};

    static #windows = new Map();
    static forMessage(id) { return this.#windows.get(id); }

    /** Open a new draft, or the one on a chat card. One window per card. */
    static open({messageId = null} = {}) {
        const message = messageId ? game.messages.get(messageId) : null;
        if (messageId && !message) return ui.notifications.warn(t("warn.gone"));
        if (message && !canOpen(message)) return ui.notifications.warn(t("warn.notYours"));
        const open = message ? this.#windows.get(message.id) : null;
        if (open?.rendered) return open.render({force: true});
        const app = new this({message});
        if (message) this.#windows.set(message.id, app);
        return app.render({force: true});
    }

    constructor({message = null, ...options} = {}) {
        super({...options, id: `cs-creator-${message?.id ?? foundry.utils.randomID()}`});
        this.messageId = message?.id ?? null;
        this.#load(message);
        this.step = message ? "review" : "house";
        this.filters = {};
        this.unmet = false;
        this.dirty = false;
    }

    #load(message) {
        const flags = cardData(message);
        this.draft = flags ? readDraft(flags) : R.emptyDraft();
        this.ownerId = flags?.ownerId ?? game.user.id;
        this.status = STATUS_ICONS[flags?.status] ? flags.status : "draft";
        this.note = String(flags?.note ?? "");
        this.revision = Number(flags?.revision) || 0;
        this.actorUuid = flags?.actorUuid ?? "";
    }

    get message() { return this.messageId ? game.messages.get(this.messageId) : null; }
    get ownerName() { return game.users.get(this.ownerId)?.name ?? t("unknownPlayer"); }
    get canEdit() { return EDITABLE.includes(this.status) && (game.user.isGM || this.ownerId === game.user.id); }
    get title() { return `${t("title")}${this.draft?.name?.trim() ? `: ${this.draft.name.trim()}` : ""}${this.dirty ? " •" : ""}`; }

    touch(render = true) {
        this.dirty = true;
        return render ? this.render() : null;
    }

    /* -------------------------------------------- drawing */

    async _prepareContext() {
        const cat = this.catalog = await creatorCatalog();
        const d = this.draft;
        const tools = this.tools = cat.tools(d);
        if (this.canEdit) R.applySpecialAncestry(d, {benefit: (n) => cat.named("benefit", n, d), drawback: (n) => cat.named("drawback", n, d)});
        this.issues = R.checkDraft(d, tools);
        const keys = R.stepsFor(d);
        if (!keys.includes(this.step)) this.step = "destiny";
        const at = keys.indexOf(this.step);
        const steps = keys.map((key, i) => {
            const n = key === "review" ? this.issues.filter((x) => x.level === "error").length : this.issues.filter((x) => x.step === key && x.level === "error").length;
            return {key, n: i + 1, label: t(`step.${key}.label`), icon: STEP_ICONS[key], active: key === this.step, count: n, done: !n && (!!d.ageKey || ["house", "details"].includes(key))};
        });
        const own = this.issues.filter((x) => x.step === this.step);
        const context = {
            d, steps, canEdit: this.canEdit, locked: !this.canEdit, isGM: game.user.isGM, sc: d.rules === "sc", is: {[this.step]: true},
            heading: t(`step.${this.step}.heading`), intro: t(`step.${this.step}.intro${d.rules === "sc" && ["destiny", "drawbacks"].includes(this.step) ? "Sc" : ""}`), stepNumber: at + 1, stepIcon: STEP_ICONS[this.step],
            errors: own.filter((x) => x.level === "error").map(issueText), warnings: own.filter((x) => x.level === "warning").map(issueText),
            hasBack: at > 0, hasNext: at < keys.length - 1, dirty: this.dirty, saved: !!this.messageId,
            status: this.status, statusLabel: t(`status.${this.status}`), statusIcon: STATUS_ICONS[this.status], note: this.status === "changes" ? this.note : "",
            can: {
                submit: this.canEdit && ["draft", "changes"].includes(this.status) && !(game.user.isGM && this.ownerId === game.user.id),
                withdraw: this.status === "review" && this.ownerId === game.user.id && !game.user.isGM,
                sendBack: game.user.isGM && this.status === "review", approve: game.user.isGM && this.canEdit, actor: this.status === "created"
            },
            failures: cat.failures.join(", ")
        };
        Object.assign(context, this[`_${this.step}Context`](d, cat, tools));
        context.ledger = this.#ledger(d);
        return context;
    }

    /** The running totals down the side. */
    #ledger(d) {
        const xp = R.abilityBudget(d), sp = R.specialtyBudget(d), destiny = R.destinyBudget(d), p = R.purse(d), s = R.derive(d);
        const pct = (spent, total) => (total ? Math.min(100, Math.round((spent / total) * 100)) : 0);
        const stats = ["intrigueDefense", "composure", "combatDefense", "health", "movement", ...(d.rules === "sc" ? ["sorceryDefense"] : [])];
        return {
            portrait: d.img || DEFAULT_PORTRAIT, name: d.name || t("unnamed"),
            line: [d.ancestries.filter(Boolean).join(" / "), d.ageKey ? t(`age.${d.ageKey}`) : "", d.house.name].filter(Boolean).join(" · "),
            roles: d.roles.map((r) => t(`role.${r}.label`)).join(" / "),
            meters: d.ageKey ? [
                {label: t("ledger.abilities"), left: xp.left, total: xp.total, pct: pct(xp.spent, xp.total), over: xp.left < 0, done: xp.left === 0},
                {label: t("ledger.specialties"), left: sp.left, total: sp.total, pct: pct(sp.spent, sp.total), over: sp.left < 0, done: sp.left === 0}
            ] : [],
            destiny: d.ageKey ? destiny : null, destinyOver: destiny.left < 0,
            money: d.coin ? {left: R.formatMoney(p.left, d.rules), over: p.spent > p.total} : null,
            stats: stats.map((k) => ({label: t(`stat.${k}`), value: s[k].total, tip: s[k].mod ? t("stat.changed", {base: s[k].base, mod: s[k].mod > 0 ? `+${s[k].mod}` : String(s[k].mod).replace("-", "–")}) : t(`stat.${k}Tip`)}))
        };
    }

    _houseContext(d, cat) {
        const houses = cat.houses.filter((h) => d.allBooks || h.line === "any" || h.line === d.rules);
        const groups = new Map();
        for (const h of houses) {
            if (!groups.has(h.source)) groups.set(h.source, []);
            groups.get(h.source).push(option(h.uuid, h.realm ? `${h.name} (${h.realm})` : h.name, d.house.uuid));
        }
        const own = cat.houses.find((h) => h.uuid === d.house.uuid);
        const count = (rules) => cat.rows.filter((r) => r.main && r.line === rules && r.type !== "ability").length;
        return {
            ruleSets: ["sifrp", "sc"].map((key) => ({key, label: t(`rules.${key}`), hint: t(`rules.${key}Hint`), count: t("rules.count", {n: count(key)}), icon: `${ICONS}/${key === "sc" ? "wax-seal" : "castle"}.svg`, selected: d.rules === key})),
            houseGroups: [...groups].map(([label, options]) => ({label, options})), noHouse: !d.house.uuid,
            influence: own?.influence ? t("houseInfluence", {n: own.influence, status: R.statusCap(own.influence)}) : "",
            statusCaps: [2, 3, 4, 5, 6, 7, 8].map((n) => option(n, String(n), d.statusMax)),
            owners: game.user.isGM ? game.users.filter(() => true).map((u) => option(u.id, u.isGM ? `${u.name} (GM)` : u.name, this.ownerId)) : null
        };
    }

    _conceptContext(d, cat, tools) {
        const ancestries = cat.list("ancestry", d).map((a) => ({name: a.name, text: a.text, short: short(a.text, 230), uuid: a.uuid, selected: d.ancestries.includes(a.name)}));
        const names = ancestries.map((a) => a.name);
        const people = tools.ancestries;
        const table = (name) => ({name, label: t(`concept.${name}`), hint: t(`concept.${name}Hint`), value: d[name], choices: R.tableFor(d.rules, name)});
        return {
            ages: R.AGES.map((a) => ({key: a.key, label: t(`age.${a.key}`), years: R.ageYears(a.key, people), xp: a.xp, specialty: a.specialty, destiny: a.destiny, benefits: R.destinyBudget({...d, ageKey: a.key}).max, max: a.max, selected: d.ageKey === a.key,
                tip: t(`age.${a.key}Tip`)})),
            ageHint: d.ageKey ? R.ageYears(d.ageKey, people) : "",
            ancestries, first: [option("", "—", d.ancestries[0]), ...names.map((n) => option(n, n, d.ancestries[0]))],
            second: [option("", t("concept.noSecond"), d.ancestries[1]), ...names.filter((n) => n !== d.ancestries[0] && !R.SPECIAL_ANCESTRIES[n]).map((n) => option(n, n, d.ancestries[1]))],
            lone: !!R.SPECIAL_ANCESTRIES[d.ancestries[0]],
            people: people.map((a) => ({name: a.name, uuid: a.uuid, text: a.text, rules: a.rules})),
            statuses: Array.from({length: Math.max(1, d.statusMax - 1)}, (_, i) => i + 2).map((n) => ({n, selected: d.abilities.Status === n, cost: R.rankCost(R.startRank(d, "Status"), n), example: t(`position.${Math.min(4, d.statusMax - n)}`)})),
            roles: R.ROLES.filter((r) => !r.rules || r.rules === d.rules).map((r) => ({key: r.key, label: t(`role.${r.key}.label`), text: t(`role.${r.key}.text`), abilities: r.abilities.join(", ") || t("role.any"), icon: `${ICONS}/${ROLE_ICONS[r.key]}.svg`, selected: d.roles.includes(r.key)})),
            events: d.events.map((text, i) => ({i, text, only: d.events.length === 1})), eventChoices: R.tableFor(d.rules, "event"),
            eventHint: t("concept.eventHint", {n: Math.max(1, R.AGES.findIndex((a) => a.key === d.ageKey))}),
            traits: ["goal", "motivation", "virtue", "vice"].map(table), portrait: d.img || DEFAULT_PORTRAIT
        };
    }

    _abilitiesContext(d) {
        const b = R.abilityBudget(d), key = new Set(R.ROLES.filter((r) => d.roles.includes(r.key)).flatMap((r) => r.abilities));
        const rows = R.ABILITY_NAMES.map((name) => {
            const rank = d.abilities[name], start = R.startRank(d, name), cap = Math.max(start, R.abilityCap(d, name));
            const next = R.rankCost(start, rank + 1) - b.costs[name];
            const canLower = rank > Math.max(1, start - 1) && (rank > start || !b.lowered.length || b.lowered[0] === name);
            return {name, rank, cost: b.costs[name], key: key.has(name), tip: t(`ability.${name}`), pips: Array.from({length: 7}, (_, i) => ({on: i < rank, cap: i >= cap})), next,
                up: this.canEdit && !!d.ageKey && rank < cap && next <= b.left, down: this.canEdit && canLower, lowered: rank < start, status: name === "Status"};
        });
        const status = rows.find((r) => r.status);
        return {noAge: !d.ageKey, budget: b, over: b.left < 0, rows: [status, ...rows.filter((r) => !r.status)], hasRole: key.size > 0,
            languages: d.languages.map((l, i) => ({...l, i, cost: R.rankCost(0, l.rank), up: this.canEdit && l.rank < b.max && R.rankCost(0, l.rank + 1) - R.rankCost(0, l.rank) <= b.left, down: this.canEdit && l.rank > 1})),
            canLearn: this.canEdit && !!d.ageKey && b.left >= 10};
    }

    _specialtiesContext(d, cat) {
        const b = R.specialtyBudget(d), roles = new Set(R.ROLES.filter((r) => d.roles.includes(r.key)).flatMap((r) => r.abilities));
        const groups = R.ABILITY_NAMES.map((ability) => {
            const listed = cat.specialties(ability);
            const names = [...(listed.length ? listed : R.SPECIALTIES[ability]), ...(d.rules === "sc" && ability === "Will" ? ["Concentrate"] : [])];
            for (const k of Object.keys(R.allSpecialties(d))) { const [a, n] = k.split(":"); if (a === ability && !names.some((x) => R.nameKey(x) === R.nameKey(n))) names.push(n); }
            const rows = [...new Set(names)].filter((n) => !R.barredSpecialty(d, `${ability}:${n}`) || d.specialties[`${ability}:${n}`]).map((name) => {
                const id = `${ability}:${name}`, dice = R.specialtyDice(d, id);
                return {id, name, dice, up: this.canEdit && dice < d.abilities[ability] && b.left >= 10, down: this.canEdit && (d.specialties[id] ?? 0) > 0};
            });
            return {ability, rank: d.abilities[ability], key: roles.has(ability), rows, tip: t(`ability.${ability}`)};
        }).filter((g) => g.rows.length);
        return {noAge: !d.ageKey, budget: b, over: b.left < 0, groups, abilityChoices: R.ABILITY_NAMES.map((n) => option(n, n, this._ownAbility ?? "Knowledge"))};
    }

    /** One page of a library list, after the search box and menus. */
    #library(kind, types, rows, {categories = null} = {}) {
        const f = this.filters[kind] ??= {q: "", source: "", cat: ""};
        const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
        const hits = rows.filter((r) => (!f.cat || (categories ? categories(r).includes(f.cat) : r.type === f.cat)) && words.every((w) => `${r.name} ${r.categories} ${r.requirements} ${r.facts} ${r.text}`.toLowerCase().includes(w)));
        // Names that match come before entries that only mention the words.
        const named = (r) => (words.every((w) => r.name.toLowerCase().includes(w)) ? 0 : 1);
        if (words.length) hits.sort((a, b) => named(a) - named(b));
        const cats = categories ? [...new Set(rows.flatMap(categories))].sort() : [];
        return {
            kind, q: f.q, unmet: this.unmet, count: hits.length, shown: Math.min(LIMIT, hits.length), more: hits.length > LIMIT,
            rows: hits.slice(0, LIMIT).map((r) => ({...r, short: short(r.text)})),
            sources: [option("", t("anySource"), f.source), ...this.catalog.sources(types, this.draft).map((s) => option(s.id, s.label, f.source))],
            cats: categories ? [option("", t("anyKind"), f.cat), ...cats.map((c) => option(c, c, f.cat))] : null
        };
    }

    _destinyContext(d, cat, tools) {
        const b = R.destinyBudget(d), people = tools.ancestries;
        const f = this.filters.benefit ??= {q: "", source: "", cat: ""};
        const have = (e) => d.benefits.some((x) => R.baseName(x.name) === R.baseName(e.name));
        const heritage = !b.ancestryMax && d.benefits.some((x) => /heritage/i.test(tools.find(x, "benefit")?.categories ?? ""));
        const context = R.requirementContext(d, tools);
        const rows = cat.list("benefit", d, f.source).filter((e) => !have(e) || e.repeatable).map((e) => {
            const r = R.checkRequirement(R.requirementOf(e, d), context);
            const blood = b.ancestryMax ? R.ancestrySources(e, people) : [];
            const foreign = b.ancestryMax > 0 && R.onlyAncestry(e) && !blood.length;
            const blocked = r.state === "no" || foreign || (heritage && /heritage/i.test(e.categories));
            const why = foreign ? t("needsBlood", {name: e.categories}) : heritage && /heritage/i.test(e.categories) ? t("issue.heritage") : r.missing.join(", ");
            return {...e, blocked, ask: !blocked && r.state === "ask" ? r.missing.join(", ") : "", why: blocked ? why : "",
                free: !blocked && blood.length > 0 && b.ancestry < b.ancestryMax ? blood.join(", ") : "", buy: !blocked && b.left > 0 && b.bought < b.max};
        });
        const chosen = d.benefits.map((x, i) => {
            const e = tools.find(x, "benefit");
            return {...x, i, uuid: e?.uuid ?? x.uuid, text: e ? short(e.text, 260) : t("notFound"), repeatable: !!e?.repeatable, asks: !/^sorcerous initiation/i.test(x.name) && (!!x.detail || !!e?.repeatable || /\b(choose|select|chosen)\b/i.test(e?.text ?? "")), fixed: R.specialAncestry(d)?.benefits.some((n) => R.baseName(n) === R.baseName(x.name))};
        });
        return {noAge: !d.ageKey, budget: b, over: b.left < 0, needAncestry: d.rules === "sc" && !d.ancestries[0], free: chosen.filter((x) => x.ancestry), bought: chosen.filter((x) => !x.ancestry), ancestryLeft: Math.max(0, b.ancestryMax - b.ancestry),
            library: this.#library("benefit", "benefit", rows.filter((r) => this.unmet || !r.blocked), {categories: (r) => r.categories.split(/,(?![^(]*\))/).map((c) => c.trim()).filter(Boolean)})};
    }

    _drawbacksContext(d, cat, tools) {
        const alloc = R.allocateDrawbacks(d), f = this.filters.drawback ??= {q: "", source: "", cat: ""};
        const context = R.requirementContext(d, tools);
        const owned = d.drawbacks.filter((x) => !R.forcedDrawback(d, x)).length;
        const voluntary = !alloc.missing;
        const have = (e) => d.drawbacks.some((x) => R.baseName(x.name) === R.baseName(e.name));
        const rows = cat.list("drawback", d, f.source).filter((e) => R.isFlaw(e) || e.repeatable || !have(e)).map((e) => {
            const r = R.checkRequirement(e.requirements, context);
            return {...e, blocked: r.state === "no", why: r.state === "no" ? r.missing.join(", ") : "", ask: r.state === "ask" ? r.missing.join(", ") : "", take: r.state !== "no" && (alloc.missing > 0 || owned < d.benefits.length)};
        });
        const flaws = (n) => d.drawbacks.filter((x) => R.isFlaw(x) && x.ability === n).length;
        const chosen = d.drawbacks.map((x, i) => {
            const e = tools.find(x, "drawback");
            return {...x, i, uuid: e?.uuid ?? x.uuid, text: e ? short(e.text, 260) : t("notFound"), flaw: R.isFlaw(x), fixed: R.forcedDrawback(d, x), extra: alloc.voluntary.includes(x), asks: !!x.detail || /\b(choose|select|chosen|afraid|rival|enemy|nemesis|habit|sense|guardian|owe)\b/i.test(`${x.name} ${e?.text ?? ""}`),
                abilities: [option("", t("chooseAbility"), x.ability), ...R.ABILITY_NAMES.filter((n) => n === x.ability || flaws(n) < d.abilities[n] - 1).map((n) => option(n, n, x.ability))]};
        });
        const slots = alloc.slots.filter((s) => s.flaws).map((s) => ({met: s.met, text: t(s.flaws === 1 ? "slot.flaw" : "slot.flaws", {n: s.flaws, list: s.from.join(", ")})}));
        if (alloc.any.want) slots.unshift({met: alloc.any.have >= alloc.any.want, text: t(alloc.any.want === 1 ? "slot.any" : "slot.anyMany", {n: alloc.any.want, have: alloc.any.have})});
        return {noAge: !d.ageKey, slots, chosen, voluntary: alloc.voluntary.length, canVolunteer: voluntary && owned < d.benefits.length, fullUp: voluntary && owned >= d.benefits.length,
            library: this.#library("drawback", "drawback", rows.filter((r) => this.unmet || !r.blocked))};
    }

    _sorceryContext(d, cat, tools) {
        const g = R.sorceryGrants(d), s = d.sorcery;
        const natural = d.benefits.some((b) => R.baseName(b.name) === "natural sorcerer");
        const arts = new Set(s.arts.map((a) => R.nameKey(a.name)));
        const strays = s.works.filter((w) => { const e = tools.find(w, "work"); return e?.art && !arts.has(R.nameKey(e.art)); }).length;
        const card = (list, max, allowed = () => true) => (e) => {
            const at = list.findIndex((x) => R.nameKey(x.name) === R.nameKey(e.name));
            return {...e, short: short(e.text, 240), selected: at >= 0, i: at, open: at < 0 && list.length < max && allowed(e)};
        };
        const inArt = (e) => !e.art || !tools.available.art || arts.has(R.nameKey(e.art)) || (natural && !strays);
        return {grants: {arts: Math.min(g.arts, tools.available.art), works: g.works}, artsHave: s.arts.length, worksHave: s.works.length,
            arts: cat.list("art", d).map(card(s.arts, g.arts)),
            works: cat.list("work", d).map(card(s.works, g.works, inArt)).filter((e) => e.selected || inArt(e)),
            traditions: [option("", "—", s.tradition?.name ?? ""), ...cat.list("tradition", d).map((e) => option(e.name, e.name, s.tradition?.name ?? ""))],
            tradition: s.tradition ? tools.find(s.tradition, "tradition")?.text : ""};
    }

    _possessionsContext(d, cat, tools) {
        const p = R.purse(d), f = this.filters.gear ??= {q: "", source: "", cat: "weapon"};
        const money = (n) => R.formatMoney(n, d.rules);
        const heir = d.benefits.some((b) => R.baseName(b.name) === "heir");
        const rows = cat.list(GEAR_TYPES, d, f.source).map((e) => {
            const c = cat.cost(e, d.rules), price = R.priceOf(d, {price: c?.min ?? 0, type: e.type});
            return {...e, priceText: c ? (c.max > c.min ? t("priceRange", {min: money(c.min), max: money(c.max)}) : money(price)) : t("noPrice"), dear: price > p.total - p.spent, buy: !!d.coin && price <= p.total - p.spent, facts: e.facts || ""};
        });
        const gear = d.gear.map((g, i) => {
            const e = tools.find(g, g.type), c = cat.cost(e, d.rules);
            return {...g, i, uuid: e?.uuid ?? g.uuid, facts: e?.facts ?? "", total: money(R.priceOf(d, g) * g.qty), armor: g.type === "armor", open: !c || c.max > c.min, silver: Math.round((g.price / R.RULES[d.rules].silver) * 100) / 100,
                range: c && c.max > c.min ? `${money(c.min)} – ${money(c.max)}` : ""};
        });
        const lib = this.#library("gear", GEAR_TYPES, rows);
        return {coin: d.coin ? {...d.coin, dice: d.coin.dice.join(" + "), text: money(p.total), spent: money(p.spent), left: money(p.left), half: money(p.half), halfMet: p.spent >= p.half, over: p.spent > p.total,
            pct: Math.min(100, Math.round((p.spent / (p.total || 1)) * 100)), stale: p.stale} : null, unit: R.RULES[d.rules].units[1], goldUnit: R.RULES[d.rules].units[0],
            status: d.abilities.Status, head: d.benefits.some((b) => R.baseName(b.name) === "head of house"), given: [t("given.clothes"), t("given.boots"), t("given.dagger"), ...(heir ? [t("given.ring")] : [])].join(", "), gear,
            debt: d.drawbacks.some((x) => R.baseName(x.name) === "debt"),
            library: {...lib, tabs: GEAR_TYPES.map((k) => ({key: k, label: t(`gear.${k}`), active: f.cat === k}))}};
    }

    _detailsContext(d) {
        const line = (k) => ({name: `details.${k}`, label: t(`detail.${k}`), value: d.details[k]});
        return {lines: ["height", "weight", "eyeColor", "hairColor", "mannerisms", "distinguishingFeatures", "heraldry", "motto"].map(line), areas: ["allies", "enemies", "oaths"].map(line), history: line("history")};
    }

    _reviewContext(d) {
        const by = (level) => R.stepsFor(d).map((s) => ({key: s, label: t(`step.${s}.label`), items: this.issues.filter((i) => i.step === s && i.level === level).map(issueText)})).filter((g) => g.items.length);
        const titled = (x) => (x.ability ? `${x.name} (${x.ability})` : x.detail ? `${x.name} (${x.detail})` : x.name);
        const specs = R.allSpecialties(d);
        const abilities = R.ABILITY_NAMES.filter((n) => d.abilities[n] !== 2 || Object.keys(specs).some((k) => k.startsWith(`${n}:`)))
            .map((n) => ({name: n, rank: d.abilities[n], specs: Object.entries(specs).filter(([k]) => k.startsWith(`${n}:`)).map(([k, v]) => `${k.split(":")[1]} ${v}B`).join(", ")}));
        return {problems: by("error"), asks: by("warning"), clean: !this.issues.some((i) => i.level === "error"), abilities,
            sheet: [
                [t("concept.goal"), d.goal], [t("concept.motivation"), d.motivation], [t("concept.virtue"), d.virtue], [t("concept.vice"), d.vice],
                [t("step.destiny.label"), d.benefits.map(titled).join(", ")], [t("step.drawbacks.label"), d.drawbacks.map(titled).join(", ")],
                [t("languages"), d.languages.map((l) => `${l.name} ${l.rank}`).join(", ")],
                [t("step.sorcery.label"), [...d.sorcery.arts, ...d.sorcery.works].map((x) => x.name).join(", ")],
                [t("step.possessions.label"), d.gear.map((g) => (g.qty > 1 ? `${g.qty} × ${g.name}` : g.name)).join(", ")]
            ].filter(([, v]) => v).map(([label, value]) => ({label, value})), ownerName: this.ownerName};
    }

    async _onRender(context, options) {
        await super._onRender(context, options);
        applySheetTheme(this);
        if (this.window?.title) this.window.title.textContent = this.title;
        this._listeners?.abort();
        this._listeners = new AbortController();
        const signal = this._listeners.signal;
        for (const input of this.element.querySelectorAll("[data-field]")) input.addEventListener("change", () => {
            if (!this.canEdit) return;
            this.setField(input.dataset.field, input.type === "checkbox" ? input.checked : input.value);
            this.touch();
        }, {signal});
        for (const input of this.element.querySelectorAll("[data-filter]")) {
            const live = input.type === "search";
            input.addEventListener(live ? "input" : "change", () => {
                const {kind, filter} = input.dataset;
                if (filter === "unmet") this.unmet = input.checked;
                else (this.filters[kind] ??= {q: "", source: "", cat: ""})[filter] = input.value;
                if (!live) return this.render();
                this._cursor = input.selectionStart;
                clearTimeout(this._timer);
                this._timer = setTimeout(() => { this._refocus = true; this.render(); }, 220);
            }, {signal});
        }
        if (this._refocus) {
            const input = this.element.querySelector('[data-filter="q"]');
            input?.focus();
            input?.setSelectionRange(this._cursor, this._cursor);
            this._refocus = false;
        }
    }

    /* -------------------------------------------- editing */

    /** Write one form field into the draft. Only the names below are accepted. */
    setField(path, value) {
        const d = this.draft, text = String(value ?? "");
        const [head, ...rest] = path.split(".");
        const i = Number(rest[0]);
        switch (head) {
            case "name": case "gender": case "goal": case "motivation": case "virtue": case "vice": d[head] = text.slice(0, 400); break;
            case "age": d.age = text === "" ? "" : Math.max(0, R.int(value)); break;
            case "allBooks": d.allBooks = !!value; break;
            case "houseName": d.house = {uuid: "", name: text}; break;
            case "house": {
                const h = this.catalog.houses.find((x) => x.uuid === value);
                d.house = h ? {uuid: h.uuid, name: h.name} : {uuid: "", name: ""};
                if (h?.influence) d.statusMax = R.statusCap(h.influence);
                break;
            }
            case "statusMax": d.statusMax = Math.min(9, Math.max(2, R.int(value, 6))); break;
            case "owner": if (game.user.isGM && game.users.get(value)) this.ownerId = value; break;
            case "ageKey": if (R.ageOf(value)) d.ageKey = value; break;
            case "status": d.abilities.Status = Math.min(9, Math.max(1, R.int(value, 2))); break;
            case "ancestry": {
                const next = [...d.ancestries];
                next[i ? 1 : 0] = text;
                if (next[0] === next[1] || R.SPECIAL_ANCESTRIES[next[0]] || !next[0]) next[1] = "";
                R.changeAncestry(d, next);
                break;
            }
            case "events": if (i in d.events) d.events[i] = text.slice(0, 1000); break;
            case "languages": if (d.languages[i]) d.languages[i].name = text.slice(0, 80); break;
            case "benefits": case "drawbacks": if (d[head][i] && ["detail", "ability"].includes(rest[1])) d[head][i][rest[1]] = text.slice(0, 200); break;
            case "tradition": d.sorcery.tradition = value ? {uuid: this.catalog.named("tradition", text, d)?.uuid ?? "", name: text} : null; break;
            case "coin": if (game.user.isGM && d.coin) d.coin.total = Math.min(200, Math.max(1, R.int(value, d.coin.total))); break;
            case "invest": d.invest = Math.max(0, R.int(value)); break;
            case "gear": {
                const g = d.gear[i];
                if (!g) break;
                if (rest[1] === "equipped") { for (const other of d.gear) if (other.type === "armor") other.equipped = false; g.equipped = !!value; }
                if (rest[1] === "price") {
                    const c = this.catalog.cost(this.tools.find(g, g.type), d.rules), price = Math.round((Number(value) || 0) * R.RULES[d.rules].silver);
                    g.price = c ? Math.min(c.max, Math.max(c.min, price)) : Math.max(0, price);
                }
                break;
            }
            case "details": if (rest[0] in d.details) d.details[rest[0]] = text; break;
        }
    }

    static #onGoto(event, target) { this.step = target.dataset.step; return this.#turned(); }
    static #onTurn(event, target) {
        const keys = R.stepsFor(this.draft);
        this.step = keys[keys.indexOf(this.step) + Number(target.dataset.dir)] ?? this.step;
        return this.#turned();
    }
    async #turned() {
        await this.render();
        const main = this.element?.querySelector(".cc-main");
        if (main) main.scrollTop = 0;
    }

    static async #onSetRules(event, target) {
        const rules = target.dataset.rules, d = this.draft;
        if (!this.canEdit || rules === d.rules) return;
        const chosen = d.benefits.length + d.drawbacks.length + d.gear.length + d.sorcery.arts.length + d.ancestries.filter(Boolean).length;
        if (chosen && !(await DialogV2.confirm({window: {title: t("rules.change")}, content: `<p>${t("rules.changeText")}</p>`}))) return;
        R.changeAncestry(d, ["", ""]);
        Object.assign(d, {rules, benefits: [], drawbacks: [], gear: [], sorcery: {tradition: null, arts: [], works: []}, roles: d.roles.filter((r) => r !== "sorcerer")});
        return this.touch();
    }

    static #onRole(event, target) {
        if (!this.canEdit) return;
        const k = target.dataset.role, list = this.draft.roles;
        this.draft.roles = list.includes(k) ? list.filter((r) => r !== k) : [...list, k];
        return this.touch();
    }

    /** Roll in the open, so the table sees it. */
    async #dice(formula, label) {
        const roll = await new Roll(formula).evaluate();
        try {
            await roll.toMessage({flavor: `<strong>${t("title")}</strong> · ${esc(label)}`, speaker: {alias: this.draft.name.trim() || game.user.name}});
        } catch (err) { console.warn(`${SYSTEM_ID} | the roll was not posted`, err); }
        return roll;
    }

    static async #onRoll(event, target) {
        if (!this.canEdit) return;
        const d = this.draft, what = target.dataset.table;
        if (what === "age") {
            d.ageKey = R.ageFromRoll((await this.#dice("3d6", t("concept.ageCategory"))).total);
        } else if (what === "status") {
            d.abilities.Status = R.statusFromRoll((await this.#dice("2d6", t("concept.status"))).total, d.statusMax);
        } else if (what === "coin") {
            if (d.coin && !game.user.isGM && d.coin.rank === d.abilities.Status) return ui.notifications.warn(t("warn.rolled"));
            const bonus = d.benefits.some((b) => R.baseName(b.name) === "head of house") ? " + 2" : "";
            const roll = await this.#dice(`${d.abilities.Status}d6${bonus}`, t("startingCoin"));
            d.coin = {total: roll.total, rank: d.abilities.Status, dice: roll.dice.flatMap((x) => x.results.map((r) => r.result)), by: game.user.name};
        } else {
            const text = R.fromTable(d.rules, what, (await this.#dice("2d6", t(`concept.${what}`))).total);
            if (what === "event") d.events[Number(target.dataset.index)] = text;
            else d[what] = text;
        }
        return this.touch();
    }

    static #onAddEvent() { if (this.canEdit && this.draft.events.length < 12) { this.draft.events.push(""); return this.touch(); } }
    static #onRemoveEvent(event, target) {
        if (!this.canEdit) return;
        this.draft.events.splice(Number(target.dataset.index), 1);
        if (!this.draft.events.length) this.draft.events = [""];
        return this.touch();
    }

    static #onPickImage() {
        if (!this.canEdit) return;
        if (!game.user.can("FILES_BROWSE")) return ui.notifications.warn(t("warn.noFiles"));
        const FilePicker = foundry.applications.apps.FilePicker.implementation;
        return new FilePicker({type: "image", current: this.draft.img, callback: (path) => { this.draft.img = path; this.touch(); }}).browse();
    }

    static #onRank(event, target) {
        if (!this.canEdit) return;
        const {ability, dir} = target.dataset;
        this.draft.abilities[ability] = Math.max(1, this.draft.abilities[ability] + Number(dir));
        return this.touch();
    }

    static #onAddLanguage() { if (this.canEdit) { this.draft.languages.push({name: "", rank: 1}); return this.touch(); } }
    static #onRemoveLanguage(event, target) { if (this.canEdit) { this.draft.languages.splice(Number(target.dataset.index), 1); return this.touch(); } }
    static #onLanguageRank(event, target) {
        const l = this.draft.languages[Number(target.dataset.index)];
        if (!this.canEdit || !l) return;
        l.rank = Math.max(1, l.rank + Number(target.dataset.dir));
        return this.touch();
    }

    static #onDice(event, target) {
        if (!this.canEdit) return;
        const {id, dir} = target.dataset, n = (this.draft.specialties[id] ?? 0) + Number(dir);
        if (n > 0) this.draft.specialties[id] = n;
        else delete this.draft.specialties[id];
        return this.touch();
    }

    static #onAddSpecialty(event, target) {
        if (!this.canEdit) return;
        const box = target.closest(".cc-own"), ability = this._ownAbility = box.querySelector("select").value, name = box.querySelector("input").value.replace(/:/g, "").trim();
        if (!name || !R.ABILITY_NAMES.includes(ability)) return ui.notifications.warn(t("warn.specialtyName"));
        if (R.specialtyBudget(this.draft).left < 10) return ui.notifications.warn(t("warn.noDice"));
        this.draft.specialties[`${ability}:${name}`] = Math.max(1, this.draft.specialties[`${ability}:${name}`] ?? 0);
        return this.touch();
    }

    /** Take something from a library list. */
    static #onAdd(event, target) {
        if (!this.canEdit) return;
        const {uuid, kind} = target.dataset, e = this.catalog.byUuid.get(uuid), d = this.draft;
        if (!e) return;
        const pick = {uuid: e.uuid, name: e.name};
        if (kind === "ancestry" || kind === "benefit") d.benefits.push({...pick, detail: "", ancestry: kind === "ancestry"});
        else if (kind === "drawback") d.drawbacks.push({...pick, detail: "", ability: ""});
        else if (kind === "art" || kind === "work") d.sorcery[`${kind}s`].push(pick);
        else if (kind === "gear") {
            const same = d.gear.find((g) => g.uuid === e.uuid);
            if (same) same.qty++;
            else d.gear.push({...pick, type: e.type, price: this.catalog.cost(e, d.rules)?.min ?? 0, qty: 1, equipped: e.type === "armor" && !d.gear.some((g) => g.equipped)});
        }
        return this.touch();
    }

    static #onRemove(event, target) {
        if (!this.canEdit) return;
        const {list, index} = target.dataset;
        const from = {benefits: this.draft.benefits, drawbacks: this.draft.drawbacks, gear: this.draft.gear, arts: this.draft.sorcery.arts, works: this.draft.sorcery.works}[list];
        from?.splice(Number(index), 1);
        return this.touch();
    }

    static #onQuantity(event, target) {
        const g = this.draft.gear[Number(target.dataset.index)];
        if (!this.canEdit || !g) return;
        g.qty = Math.min(999, Math.max(1, g.qty + Number(target.dataset.dir)));
        return this.touch();
    }

    static #onClearCoin() { if (game.user.isGM && this.canEdit) { this.draft.coin = null; return this.touch(); } }

    static async #onInspect(event, target) {
        const doc = target.dataset.uuid ? await fromUuid(target.dataset.uuid) : null;
        if (doc?.testUserPermission(game.user, "OBSERVER")) return doc.sheet.render({force: true});
        ui.notifications.warn("CS.browser.unavailable", {localize: true});
    }

    static #onRefresh() { clearCreatorCatalog(); return this.render(); }

    /* -------------------------------------------- saving and approval */

    async save(status = this.status, {note = this.note, actorUuid = this.actorUuid} = {}) {
        let message = this.message;
        const flags0 = cardData(message);
        if (flags0?.status === "created" && status !== "created") {
            ui.notifications.warn(t("warn.created"));
            return null;
        }
        if (flags0 && (Number(flags0.revision) || 0) !== this.revision && status !== "created") {
            const ok = await DialogV2.confirm({window: {title: t("overwrite.title")}, content: `<p>${t("overwrite.text")}</p>`});
            if (!ok) return null;
        }
        const catalog = this.catalog ?? await creatorCatalog();
        const draft = R.normalizeDraft(this.draft);
        const errors = R.checkDraft(draft, catalog.tools(draft)).filter((i) => i.level === "error").length;
        const flags = {draftJSON: JSON.stringify(draft), ownerId: this.ownerId, status, note, revision: this.revision + 1, actorUuid};
        const content = await foundry.applications.handlebars.renderTemplate(`${TEMPLATES}/creator-card.hbs`, {
            img: draft.img || DEFAULT_PORTRAIT, name: draft.name || t("unnamed"), status, statusLabel: t(`status.${status}`), statusIcon: STATUS_ICONS[status],
            line: [draft.ancestries.filter(Boolean).join(" / "), draft.ageKey ? t(`age.${draft.ageKey}`) : "", draft.roles.map((r) => t(`role.${r}.label`)).join(" / ")].filter(Boolean).join(" · "),
            house: draft.house.name, rules: t(`rules.${draft.rules}`), owner: this.ownerName, todo: status === "created" ? "" : errors ? t("card.todo", {n: errors}) : t("card.ready"), errors, note: status === "changes" ? note : "", created: status === "created"
        });
        // Set first, so that the update this causes is not taken for someone else's.
        this.revision = flags.revision;
        const whisper = [...new Set([...game.users.filter((u) => u.isGM).map((u) => u.id), this.ownerId, game.user.id])];
        if (message && (game.user.isGM || message.isAuthor)) await message.update({content, whisper, [`flags.${SYSTEM_ID}.${FLAG}`]: flags});
        else {
            message = await ChatMessage.implementation.create({content, whisper, speaker: {alias: draft.name.trim() || t("title")}, flags: {[SYSTEM_ID]: {[FLAG]: flags}}});
            if (this.messageId) CSCharacterCreator.#windows.delete(this.messageId);
            this.messageId = message.id;
            CSCharacterCreator.#windows.set(message.id, this);
        }
        Object.assign(this, {status, note, actorUuid, dirty: false});
        this.render();
        return message;
    }

    /** Follow a card that someone else saved, unless there are unsaved changes here. */
    follow() {
        const flags = cardData(this.message);
        if (!flags || (Number(flags.revision) || 0) === this.revision) return;
        if (this.dirty) {
            this.status = STATUS_ICONS[flags.status] ? flags.status : this.status;
            this.note = String(flags.note ?? "");
            ui.notifications.warn(t("warn.savedElsewhere"));
        } else this.#load(this.message);
        this.render();
    }

    static async #onSave() {
        if (!this.canEdit) return;
        if (await this.save(this.status === "changes" ? "draft" : this.status)) ui.notifications.info(t("info.saved"));
    }

    static async #onSubmit() {
        if (!this.canEdit) return;
        const n = this.issues.filter((i) => i.level === "error").length;
        if (n && !(await DialogV2.confirm({window: {title: t("submit")}, content: `<p>${t("submitTodo", {n})}</p>`}))) return;
        if (await this.save("review", {note: ""})) ui.notifications.info(t("info.submitted"));
    }

    static async #onWithdraw() { if (this.ownerId === game.user.id && this.status === "review") await this.save("draft"); }

    static async #onSendBack() {
        if (!game.user.isGM) return;
        const note = await DialogV2.prompt({
            window: {title: t("sendBack")}, classes: ["chroniclesystem", "cs-dialog"], content: `<p>${t("sendBackText")}</p><textarea name="note" rows="5">${esc(this.note)}</textarea>`,
            ok: {label: t("sendBack"), callback: (event, button) => button.form.elements.note.value.trim()}, rejectClose: false
        });
        if (typeof note === "string") await this.save("changes", {note});
    }

    /** The GM's approval: check the draft against the compendiums once more, then make the Actor. */
    static async #onApprove() {
        if (!game.user.isGM || !this.canEdit || this._approving) return;
        const live = cardData(this.message)?.status;
        if (live === "created") return ui.notifications.warn(t("warn.created"));
        if (live && live !== this.status) { this.follow(); return ui.notifications.warn(t("warn.savedElsewhere")); }
        this._approving = true;
        try {
            clearCreatorCatalog();
            const catalog = this.catalog = await creatorCatalog();
            const changed = [];
            for (const g of this.draft.gear) {
                const c = catalog.cost(catalog.find(g, g.type, this.draft), this.draft.rules);
                if (c && (g.price < c.min || g.price > c.max)) { g.price = Math.min(c.max, Math.max(c.min, g.price)); changed.push(t("priceFixed", {name: g.name})); }
            }
            if (changed.length) this.touch();
            const issues = R.checkDraft(this.draft, catalog.tools(this.draft));
            const items = (level) => issues.filter((i) => i.level === level).map((i) => `<li>${esc(t(`step.${i.step}.label`))}: ${esc(issueText(i))}</li>`).join("");
            const waiting = this.status !== "review" && this.ownerId !== game.user.id ? `<p class="cc-warn">${t("notSubmitted")}</p>` : "";
            const users = game.users.filter((u) => !u.isGM).map((u) => `<option value="${u.id}" ${u.id === this.ownerId ? "selected" : ""}>${esc(u.name)}</option>`).join("");
            const owner = await DialogV2.prompt({
                window: {title: t("approve")}, classes: ["chroniclesystem", "cs-dialog"], position: {width: 480},
                content: `<p>${t("approveText", {name: esc(this.draft.name || t("unnamed"))})}</p>${waiting}<label>${t("owner")} <select name="owner"><option value="">${t("noOwner")}</option>${users}</select></label>
                    ${changed.length ? `<ul>${changed.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}${items("error") ? `<p><strong>${t("stillOpen")}</strong></p><ul>${items("error")}</ul>` : ""}${items("warning") ? `<p><strong>${t("yourWord")}</strong></p><ul>${items("warning")}</ul>` : ""}`,
                ok: {label: items("error") ? t("approveAnyway") : t("approve"), callback: (event, button) => button.form.elements.owner.value}, rejectClose: false
            });
            if (typeof owner !== "string") return;
            if (cardData(this.message)?.status === "created") return ui.notifications.warn(t("warn.created"));
            const {actor, missing} = await buildActor(this.draft, catalog, {ownerId: owner, portrait: this.draft.img || DEFAULT_PORTRAIT});
            if (!actor) return;
            if (owner) this.ownerId = owner;
            await this.save("created", {actorUuid: actor.uuid, note: ""});
            if (missing.length) ui.notifications.warn(t("warn.leftOut", {names: missing.join(", ")}));
            ui.notifications.info(t("info.created", {name: actor.name}));
            actor.sheet.render({force: true});
        } finally { this._approving = false; }
    }

    static #onOpenActor() { return openActor(this.actorUuid); }

    /** Unsaved work is lost on closing, so ask first. */
    async close(options = {}) {
        if (this.dirty && this.canEdit && !options.force) {
            const choice = await DialogV2.wait({
                window: {title: t("close.title")}, content: `<p>${t("close.text")}</p>`, rejectClose: false,
                buttons: [{action: "save", label: t("save"), icon: "ra ra-quill-ink", default: true}, {action: "discard", label: t("close.discard"), icon: "ra ra-fire"}, {action: "stay", label: t("close.stay"), icon: "ra ra-feather-wing"}]
            });
            if (!choice || choice === "stay") return this;
            if (choice === "save" && !(await this.save(this.status === "changes" ? "draft" : this.status))) return this;
        }
        clearTimeout(this._timer);
        this._listeners?.abort();
        if (this.messageId) CSCharacterCreator.#windows.delete(this.messageId);
        return super.close(options);
    }
}

async function openActor(uuid) {
    const actor = uuid ? await fromUuid(uuid) : null;
    if (!actor) return ui.notifications.warn(t("warn.noActor"));
    if (!actor.testUserPermission(game.user, "OBSERVER")) return ui.notifications.warn(t("warn.hidden"));
    return actor.sheet.render({force: true});
}

/** Start a new character, or go back to a saved one. */
export async function openCharacterCreator({messageId = null} = {}) {
    if (messageId) return CSCharacterCreator.open({messageId});
    const drafts = game.messages.filter((m) => canOpen(m) && cardData(m).status !== "created").sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)).slice(0, 30);
    if (!drafts.length) return CSCharacterCreator.open();
    const rows = drafts.map((m) => {
        const flags = cardData(m), d = readDraft(flags), status = STATUS_ICONS[flags.status] ? flags.status : "draft";
        return `<li><button type="button" data-draft="${m.id}"><img src="${esc(d.img || DEFAULT_PORTRAIT)}" alt=""><span><strong>${esc(d.name || t("unnamed"))}</strong><small>${esc(game.users.get(flags.ownerId)?.name ?? "")}</small></span><em class="cc-status ${status}"><i class="ra ${STATUS_ICONS[status]}"></i> ${t(`status.${status}`)}</em></button></li>`;
    }).join("");
    return DialogV2.wait({
        window: {title: t("title"), icon: "ra ra-quill-ink"}, classes: ["chroniclesystem", "cs-dialog", "cc-launcher"], position: {width: 460},
        content: `<p>${t("launcher")}</p><ol>${rows}</ol>`, rejectClose: false,
        buttons: [{action: "new", label: t("startNew"), icon: "ra ra-quill-ink", default: true, callback: () => { CSCharacterCreator.open(); }}],
        render: (event, dialog) => {
            for (const b of dialog.element.querySelectorAll("[data-draft]")) b.addEventListener("click", () => {
                CSCharacterCreator.open({messageId: b.dataset.draft});
                dialog.close();
            });
        }
    });
}

/** The chat card's buttons, and keeping open windows in step with it. */
export function registerCharacterCreator() {
    Hooks.on("renderChatMessageHTML", (message, html) => {
        const flags = cardData(message);
        if (!flags) return;
        for (const button of html.querySelectorAll("[data-cs-creator]")) {
            if (!canOpen(message)) { button.remove(); continue; }
            button.addEventListener("click", (event) => {
                event.preventDefault();
                return button.dataset.csCreator === "actor" ? openActor(flags.actorUuid) : CSCharacterCreator.open({messageId: message.id});
            });
        }
    });
    Hooks.on("updateChatMessage", (message) => { if (cardData(message)) CSCharacterCreator.forMessage(message.id)?.follow(); });
    for (const hook of ["createItem", "updateItem", "deleteItem", "createActor", "updateActor", "deleteActor", "updateCompendium", "createCompendium", "deleteCompendium"]) {
        Hooks.on(hook, (doc) => { if (!doc?.parent && (hook.endsWith("Compendium") || doc?.documentName === "Item" || doc?.type === "house")) clearCreatorCatalog(); });
    }
}
