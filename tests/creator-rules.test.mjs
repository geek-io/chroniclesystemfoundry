/** Character creation rules. Run with: npm test */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as R from "../module/creator/creator-rules.js";

const ROOT = new URL("../packs/_source/", import.meta.url);
const pack = (name) => fs.readdirSync(new URL(`${name}/`, ROOT)).map((f) => JSON.parse(fs.readFileSync(new URL(`${name}/${f}`, ROOT)))).filter((d) => d.system);
const entry = (d) => ({name: d.name, type: d.type, uuid: d._id, requirements: d.system.requirements, categories: d.system.categories, artAccess: d.system.sorcerousArtAccess,
    art: d.system.art, workType: d.system.workType, cost: d.system.cost, repeatable: /more than once/.test(d.system.description), benefitList: (d.system.benefitList ?? []).map((b) => b.name), ages: d.system.ages});
function tools(rules, draft) {
    const sc = rules === "sc" ? "sc-" : "";
    const rows = [...["benefits", "drawbacks", "weapons", "armor", "equipment"].map((p) => sc + p), ...(sc ? ["sc-sorcery", "sc-ancestries"] : [])].flatMap(pack).map(entry);
    const names = new Set(rows.filter((r) => ["benefit", "drawback"].includes(r.type)).map((r) => R.baseName(r.name)));
    return {rows, find: (p, type) => rows.find((r) => r.type === type && R.baseName(r.name) === R.baseName(p.name)) ?? null, known: (n) => names.has(n),
        ancestries: draft.ancestries.filter(Boolean).map((n) => rows.find((r) => r.type === "ancestry" && r.name === n))};
}
const keys = (list, level = "error") => list.filter((i) => i.level === level).map((i) => `${i.step}.${i.key}`);

/** Tom, the Corebook's worked example (SIFRP pp. 48–52). */
function tom() {
    const d = R.emptyDraft("sifrp");
    Object.assign(d, {name: "Tom", ageKey: "adult", goal: "Fame", motivation: "Fear", virtue: "Honest", vice: "Arrogant", events: ["Sang for the lord."], statusMax: 5});
    Object.assign(d.abilities, {Agility: 3, Awareness: 3, Cunning: 3, Endurance: 3, Fighting: 3, Knowledge: 4, Language: 3, Persuasion: 5, Status: 3, Survival: 3, Thievery: 3, Will: 3});
    d.specialties = {"Fighting:Short Blades": 1, "Knowledge:Streetwise": 1, "Persuasion:Bargain": 1, "Persuasion:Charm": 1, "Persuasion:Seduce": 1, "Persuasion:Convince": 1, "Stealth:Sneak": 2};
    d.benefits = [{name: "Mummer", detail: ""}, {name: "Favored of Nobles", detail: ""}];
    d.drawbacks = [{name: "Outcast", detail: "", ability: ""}];
    d.coin = {total: 10, rank: 3, dice: [3, 3, 4]};
    d.gear = [{name: "Small Sword", type: "weapon", price: 300 * 56, qty: 4}];
    return d;
}

test("the Corebook's example character adds up", () => {
    const d = tom();
    assert.equal(R.abilityBudget(d).left, 0);
    assert.equal(R.specialtyBudget(d).left, 0);
    assert.equal(R.destinyBudget(d).left, 2);
    const s = R.derive(d);
    assert.deepEqual([s.intrigueDefense.total, s.composure.total, s.combatDefense.total, s.health.total], [9, 9, 8, 9]);
    assert.deepEqual(keys(R.checkDraft(d, tools("sifrp", d))), []);
});

test("an empty draft lists what is missing, and a draft survives being saved", () => {
    const list = keys(R.checkDraft(R.emptyDraft()));
    for (const k of ["concept.name", "concept.age", "possessions.coin"]) assert.ok(list.includes(k), k);
    assert.deepEqual(R.normalizeDraft(JSON.parse(JSON.stringify(R.normalizeDraft(tom())))), R.normalizeDraft(tom()));
    const forged = R.normalizeDraft({abilities: {Agility: 99, Magic: 4}, coin: {total: 1e9}, gear: "x", benefits: [{detail: 1}], specialties: {"Fighting:Axes": 50, "Nope:X": 2}});
    assert.equal(forged.abilities.Agility, 9);
    assert.equal(forged.coin.total, 200);
    assert.deepEqual(forged.specialties, {"Fighting:Axes": 9});
});

test("experience limits", () => {
    const d = tom();
    d.abilities.Will = 5;
    assert.ok(keys(R.checkDraft(d)).includes("abilities.xpOver"));
    d.abilities.Will = 3; d.abilities.Healing = 1;
    assert.equal(R.abilityBudget(d).left, 50);
    d.abilities.Healing = 2; d.ageKey = "youth";
    assert.ok(keys(R.checkDraft(d)).includes("abilities.rankCap"));
    d.specialties["Stealth:Sneak"] = 3;
    assert.ok(keys(R.checkDraft(d)).includes("specialties.diceCap"));
    assert.equal(R.rankCost(0, 1), 10);
    assert.equal(R.rankCost(2, 7), 130);
});

test("requirement lines", () => {
    const base = {abilities: {Fighting: 4, Marksmanship: 2, Persuasion: 3, Will: 4, Survival: 3}, specialties: {"Fighting:Axes": 2, "Status:Reputation": 2}, ancestries: [], owned: [], works: [], age: 3, known: (n) => ["axe fighter i", "attractive", "charismatic", "knowledge focus"].includes(n)};
    const state = (t, x = {}) => R.checkRequirement(t, {...base, ...x}).state;
    assert.equal(state("—"), "ok");
    assert.equal(state("Fighting 4 (Axes 2B)"), "ok");
    assert.equal(state("Fighting 5 (Axes 3B), Axe Fighter I"), "no");
    assert.equal(state("Fighting 4 (Axes 2B), Axe Fighter I"), "no");
    assert.equal(state("Fighting 4 (Axes 2B), Axe Fighter I", {owned: ["axe fighter i"]}), "ok");
    assert.equal(state("Marksmanship 4, or Elf Ancestry and Marksmanship 2"), "no");
    assert.equal(state("Marksmanship 4, or Elf Ancestry and Marksmanship 2", {ancestries: ["Elf"]}), "ok");
    assert.equal(state("Survival 4, or Dwarf or Elf Ancestry and Survival 3", {ancestries: ["Dwarf"]}), "ok");
    assert.equal(state("Reputation 2B"), "ok");
    assert.equal(state("Attractive or Charismatic"), "no");
    assert.equal(state("Attractive or Charismatic", {owned: ["charismatic"]}), "ok");
    assert.equal(state("Knowledge Focus (x2)", {owned: ["knowledge focus"]}), "no");
    assert.equal(state("Persuasion 5 or Warfare 4 (Command 2B)"), "no");
    assert.equal(state("Old or older"), "no");
    assert.equal(state("A sorcerer has cast a Vision ritual for you"), "ask");
    assert.equal(state("Will 4, a Benefit that grants access to a sorcerous Art"), "no");
    assert.equal(state("Will 4, a Benefit that grants access to a sorcerous Art", {artAccess: true}), "ok");
});

test("every requirement in the system's compendiums is understood", () => {
    const ask = new Set();
    for (const rules of ["sifrp", "sc"]) {
        const d = R.emptyDraft(rules);
        const t = tools(rules, d);
        for (const r of t.rows.filter((x) => ["benefit", "drawback"].includes(x.type))) if (R.checkRequirement(r.requirements, R.requirementContext(d, t)).state === "ask") ask.add(r.requirements);
    }
    assert.deepEqual([...ask].sort(), ["A sorcerer has cast a Vision ritual for you", "A sorcerer has cast the Warding Marks ritual on you", "Male (once)"]);
});

test("drawbacks by age", () => {
    const d = R.emptyDraft("sifrp");
    const flaw = (ability) => ({name: "Flaw", ability, detail: ""});
    d.ageKey = "adult";
    assert.equal(R.allocateDrawbacks(d).missing, 1);
    d.drawbacks = [flaw("Will")];
    assert.equal(R.allocateDrawbacks(d).missing, 0);
    d.ageKey = "middleAge";
    assert.equal(R.allocateDrawbacks(d).missing, 1);
    d.drawbacks = [flaw("Endurance")];
    assert.equal(R.allocateDrawbacks(d).missing, 0);
    d.ageKey = "veryOld";
    d.drawbacks = [flaw("Endurance"), flaw("Endurance"), flaw("Cunning"), flaw("Agility")];
    assert.deepEqual([R.allocateDrawbacks(d).missing, R.allocateDrawbacks(d).voluntary.length], [0, 1]);
    d.ageKey = "venerable";
    d.drawbacks = [{name: "Feeble"}, {name: "Haunted"}];
    assert.equal(R.allocateDrawbacks(d).missing, 0);
    // Sword Chronicle adds up the categories below.
    d.rules = "sc"; d.ageKey = "old"; d.drawbacks = [flaw("Agility"), flaw("Awareness"), {name: "Fear"}, {name: "Debt"}];
    assert.deepEqual([R.allocateDrawbacks(d).missing, R.allocateDrawbacks(d).voluntary.length], [0, 0]);
    // A voluntary drawback earns a Destiny Point, but never more drawbacks than benefits.
    const t = tom();
    t.drawbacks.push({name: "Fear", detail: "", ability: ""});
    assert.equal(R.destinyBudget(t).left, 3);
    t.drawbacks.push({name: "Haunted", detail: "", ability: ""});
    assert.ok(keys(R.checkDraft(t)).includes("drawbacks.moreDrawbacks"));
});

test("Sword Chronicle ancestry benefits are free, and must come from the ancestry", () => {
    const d = R.emptyDraft("sc");
    Object.assign(d, {ageKey: "adult", ancestries: ["Dwarf", ""], benefits: [{name: "Armor Mastery", detail: "", ancestry: true}, {name: "Night Eyes", detail: "", ancestry: true}, {name: "Fast", detail: "", ancestry: false}]});
    assert.deepEqual([R.destinyBudget(d).left, R.destinyBudget(d).max], [3, 2]);
    assert.ok(!keys(R.checkDraft(d, tools("sc", d))).some((k) => k.startsWith("destiny")));
    d.benefits[1] = {name: "Lucky", detail: "", ancestry: true};
    assert.ok(keys(R.checkDraft(d, tools("sc", d))).includes("destiny.notAncestry"));
    d.ancestries = ["Dwarf", "Human"];
    assert.ok(!keys(R.checkDraft(d, tools("sc", d))).some((k) => k.startsWith("destiny")));
    assert.equal(R.ageYears("adult", tools("sc", d).ancestries), "23–40");
});

test("kurgulan start apart", () => {
    const d = R.emptyDraft("sc");
    d.ageKey = "adult";
    R.changeAncestry(d, ["Kurgulan", ""]);
    R.applySpecialAncestry(d, {});
    assert.deepEqual([d.abilities.Athletics, d.abilities.Agility, R.abilityBudget(d).spent], [4, 1, 0]);
    assert.deepEqual(d.benefits.map((b) => b.name).sort(), ["Kurgulan Swiftness", "Kurgulan Toughness"]);
    assert.equal(R.derive(d).health.total, 8);
    assert.equal(R.derive(d).movement.total, 6);
    assert.equal(R.allocateDrawbacks(d).missing, 1);
    assert.equal(R.specialtyDice(d, "Athletics:Run"), 1);
    R.changeAncestry(d, ["Elf", ""]);
    R.applySpecialAncestry(d, {});
    assert.deepEqual([d.abilities.Athletics, d.benefits.length, d.drawbacks.length], [2, 0, 0]);
});

test("money", () => {
    assert.deepEqual(R.parseCost("1,200 ss"), {min: 67200, max: 67200});
    assert.deepEqual(R.parseCost("10–100 ss"), {min: 560, max: 5600});
    assert.deepEqual(R.parseCost("1 gp", "sc"), {min: 10000, max: 10000});
    assert.equal(R.parseCost("—"), null);
    assert.deepEqual(R.splitMoney(11760 + 56 * 3 + 5), {golds: 1, silvers: 3, coppers: 5});
    const d = tom();
    assert.equal(R.formatMoney(R.purse(d).left), "4 gd 60 ss");
    d.drawbacks = [{name: "Debt"}];
    assert.equal(R.purse(d).spent, 2 * 1200 * 56);
});
