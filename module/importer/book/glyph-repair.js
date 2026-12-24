/**
 * Some PDFs carry a font whose letters come out as other characters ("N+6/)*" for "Notice"), because the file does
 * not say which character each glyph stands for. Capitals usually survive, and rules text uses a small vocabulary, so
 * the key can be worked out: each scrambled word is compared with the rules words that have its shape.
 *
 * Pure ES module: no Foundry globals.
 */
import {DICTIONARY} from "./ocr-text.js";

const WORDS = [...new Set([...DICTIONARY, "claws", "talons", "beak", "bite", "gore", "hooves", "powerful", "venomous", "poison", "yards", "yard", "flying", "courage", "memory", "trainable", "grapple", "tail", "trample",
    "animal", "attack", "normal", "deadly", "large", "small", "snake", "wounds", "victim"])];
// a hyphen is itself one of the characters used for a letter, so hyphenated words teach nothing
const LETTERS = WORDS.filter((w) => /^[a-z]+$/.test(w));
const SCRAMBLED = /^\(?[A-Z](?=[^\s]*[&*+;/()'.,])[^A-Za-z\s]{2,}$/;
const core = (s) => s.replace(/^\(/, "");

/** Work out the key of one font from its scrambled words, or null when they are not a simple swap of letters. */
export function solveKey(tokens) {
    const words = [...new Set(tokens.map(core).flatMap((t) => (t.endsWith(":") && t.length > 6 ? [t.slice(0, -1)] : [t])))];
    const key = new Map();
    const fits = (token, word) => {
        if (token.length !== word.length || token[0].toLowerCase() !== word[0]) return null;
        const add = new Map();
        for (let i = 1; i < token.length; i++) {
            const c = token[i];
            const have = key.get(c) ?? add.get(c);
            if (have ? have !== word[i] : [...key.values(), ...add.values()].includes(word[i])) return null;
            if (!have) add.set(c, word[i]);
        }
        return add;
    };
    for (let round = 0; round < 12; round++) {
        let learned = false;
        for (const token of [...words].sort((a, b) => b.length - a.length)) {
            const options = LETTERS.map((w) => fits(token, w)).filter(Boolean);
            // long words settle their letters at once; short ones only when little is left open
            if (options.length !== 1 || !options[0].size || (token.length < 6 && options[0].size > (round < 2 ? 0 : 2))) continue;
            for (const [c, v] of options[0]) key.set(c, v);
            learned = true;
        }
        if (!learned && round > 2) break;
    }
    const solved = words.filter((t) => [...t.slice(1)].every((c) => key.has(c)));
    return key.size >= 6 && solved.length >= words.length * 0.6 ? key : null;
}

/** Repair the words of a page model in place. Returns how many were changed. */
export function repairGlyphs(model) {
    const fonts = new Map();
    for (const p of model.pages) for (const it of p.items) if (SCRAMBLED.test(it[0])) fonts.set(it[7], [...(fonts.get(it[7]) ?? []), it[0]]);
    let changed = 0;
    for (const [font, tokens] of fonts) {
        if (new Set(tokens).size < 12) continue;
        const key = solveKey(tokens);
        if (!key) continue;
        const known = new Set(WORDS);
        const hyphen = key.get("-");
        const read = (s) => {
            const t = [...s].map((c) => key.get(c) ?? c).join("");
            const real = hyphen && !known.has(t.toLowerCase()) && [...t].map((c, i) => t.slice(0, i) + (c === hyphen && s[i] === "-" ? "-" : c) + t.slice(i + 1)).find((v) => v !== t && known.has(v.toLowerCase()));
            return real || t;
        };
        const pages = new Set(model.pages.filter((p) => p.items.some((it) => it[7] === font && SCRAMBLED.test(it[0]))));
        for (const p of pages) for (const it of p.items) {
            if (it[7] !== font) continue;
            const [, open, text] = it[0].match(/^(\(?)(.*)$/);
            let out = null;
            if (SCRAMBLED.test(it[0])) {
                // a closing colon or bracket may be real
                const tail = text.match(/[:)]$/)?.[0] ?? "";
                const whole = read(text);
                const cut = tail && read(text.slice(0, -1)) + tail;
                out = tail && !known.has(whole.toLowerCase()) && (known.has(cut.slice(0, -1).toLowerCase()) || !key.has(tail)) ? cut : whole;
            } else if (/[&*]/.test(text) && !/[A-Za-z]/.test(text) && known.has(read(text))) out = read(text);
            if (out && open + out !== it[0]) {
                it[0] = open + out;
                changed++;
            }
        }
    }
    return changed;
}
