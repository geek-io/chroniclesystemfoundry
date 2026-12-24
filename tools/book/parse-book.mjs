// Run the book importer's parser outside Foundry and report what it finds:
//   node tools/book/parse-book.mjs <model.json> [out.json] [--kinds=benefit,weapon] [--show=weapon]
import fs from "node:fs";
import {buildDocument} from "../../module/importer/book/layout.js";
import {identifyBook, parseBook, KINDS} from "../../module/importer/book/sifrp-book.js";
import {summarize} from "../../module/importer/book/book-documents.js";
const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const [modelPath, out] = args.filter((a) => !a.startsWith("--"));
const model = JSON.parse(fs.readFileSync(modelPath, "utf8"));
const t0 = Date.now();
const doc = buildDocument(model);
const book = identifyBook(model.title, modelPath);
const entries = parseBook(doc, book, {kinds: opt("kinds")?.split(",") ?? KINDS});
console.log(book.title, `(${book.key})`, `${entries.length} entries in ${Date.now() - t0} ms`);
for (const k of KINDS) {
    const list = entries.filter((e) => e.kind === k);
    if (list.length) console.log(`  ${k.padEnd(10)} ${list.length}`);
}
const show = opt("show");
if (show) for (const e of entries.filter((x) => x.kind === show)) console.log(`${e.name} (p. ${e.page}) — ${summarize(e)}`);
if (out) fs.writeFileSync(out, JSON.stringify(entries, null, 1));
