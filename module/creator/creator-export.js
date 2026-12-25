/** Turn an approved draft into a character Actor with its Items. */
import {ABILITY_NAMES, SPECIALTIES, actorSystem, allSpecialties, baseName, isFlaw, nameKey} from "./creator-rules.js";

const SYSTEM_ID = "chroniclesystem";
const WEARING = 1;

export async function actorData(draft, catalog, {ownerId = "", portrait = ""} = {}) {
    const missing = [];
    const copy = async (pick, type) => {
        const entry = catalog.find(pick, type, draft);
        const doc = entry ? await fromUuid(entry.uuid) : null;
        if (!doc) {
            missing.push(pick.name);
            return null;
        }
        const data = game.items.fromCompendium(doc, {clearFolder: true, keepId: false});
        delete data._id;
        // Imported entries carry their book's key; on a character it would only mark them for the importer.
        delete data.flags?.[SYSTEM_ID]?.bookKey;
        delete data.ownership;
        return data;
    };
    const items = [];
    const add = async (pick, type, change = () => {}) => {
        const data = await copy(pick, type);
        if (!data) return null;
        change(data);
        items.push(data);
        return data;
    };

    // All 19 abilities with their specialties, then other languages.
    const dice = allSpecialties(draft);
    const ability = async (name) => {
        const doc = catalog.rows.find((r) => r.type === "ability" && r.sourceId === `${SYSTEM_ID}.abilities` && nameKey(r.name) === nameKey(name));
        const data = (doc && await copy(doc, "ability")) ?? {name, type: "ability", system: {description: "", modifier: 0, specialties: SPECIALTIES[name].map((s) => ({name: s, rating: 0, modifier: 0}))}};
        const list = Array.isArray(data.system.specialties) ? data.system.specialties : Object.values(data.system.specialties ?? {});
        for (const [k, n] of Object.entries(dice)) {
            const [a, ...rest] = k.split(":"), own = rest.join(":");
            if (a !== name) continue;
            const row = list.find((s) => nameKey(s.name) === nameKey(own));
            if (row) row.rating = n;
            else list.push({name: own, rating: n, modifier: 0});
        }
        data.system.rating = draft.abilities[name];
        data.system.specialties = list;
        return data;
    };
    for (const name of ABILITY_NAMES) items.push(await ability(name));
    for (const l of draft.languages.filter((x) => x.name.trim())) items.push({name: `Language (${l.name.trim()})`, type: "ability", img: items.find((i) => i.name === "Language")?.img, system: {description: "", rating: l.rank, modifier: 0, specialties: []}});

    for (const n of draft.ancestries.filter(Boolean)) await add({name: n}, "ancestry");
    const detailed = (data, detail) => { if (detail.trim()) data.name = `${baseName(data.name) === nameKey(data.name) ? data.name : data.name.replace(/\s*\([^)]*\)\s*$/, "")} (${detail.trim()})`; };
    for (const b of draft.benefits) await add(b, "benefit", (data) => detailed(data, b.detail));
    for (const b of draft.drawbacks) await add(b, "drawback", (data) => {
        if (isFlaw(b)) { data.system.isAFlaw = true; data.system.flawAttribute = b.ability; }
        detailed(data, isFlaw(b) ? b.ability : b.detail);
    });
    if (draft.sorcery.tradition) await add(draft.sorcery.tradition, "tradition");
    for (const a of draft.sorcery.arts) await add(a, "art");
    for (const w of draft.sorcery.works) await add(w, "work");

    // What everyone starts with (SIFRP p. 52, Sword Chronicle p. 23), then what was bought.
    const given = (key) => items.push({name: game.i18n.localize(`CS.creator.given.${key}`), type: "equipment", img: `systems/${SYSTEM_ID}/assets/icons/equipment.png`, system: {description: "", quantity: 1, cost: "", source: ""}});
    given("clothes");
    given("boots");
    await add({name: "Dagger"}, "weapon");
    if (draft.benefits.some((b) => baseName(b.name) === "heir")) given("ring");
    for (const g of draft.gear) {
        const data = await add(g, g.type, (d) => {
            if (g.type === "armor" || g.type === "weapon") d.system.equipped = g.type === "armor" && g.equipped ? WEARING : 0;
        });
        if (!data || g.qty < 2) continue;
        if ("quantity" in data.system) data.system.quantity = Math.max(1, Number(data.system.quantity) || 1) * g.qty;
        else for (let i = 1; i < g.qty; i++) items.push(foundry.utils.deepClone(data));
    }

    const name = draft.name.trim() || game.i18n.localize("CS.creator.unnamed");
    const ownership = {default: 0};
    if (ownerId && game.users.get(ownerId)) ownership[ownerId] = 3;
    return {missing, data: {name, type: "character", img: portrait, system: actorSystem(draft), items, ownership, prototypeToken: {name, actorLink: true, disposition: 1, texture: {src: portrait}}, flags: {[SYSTEM_ID]: {createdWith: "characterCreator"}}}};
}

export async function buildActor(draft, catalog, options) {
    const {data, missing} = await actorData(draft, catalog, options);
    return {actor: await Actor.implementation.create(data), missing};
}
