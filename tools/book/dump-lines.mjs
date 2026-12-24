// Print the laid-out lines of a page model, to see how a book is set:
//   node tools/book/dump-lines.mjs <model.json> <fromPdfPage> <toPdfPage>
// Columns: column (-1 spans both), y, font family, size, B(old), [bold lead], text.
import fs from "node:fs";
import {buildDocument} from "../../module/importer/book/layout.js";
const [,, modelPath, from = "1", to = "99999"] = process.argv;
const model = JSON.parse(fs.readFileSync(modelPath, "utf8"));
const doc = buildDocument(model, {firstPage: Number(from), lastPage: Number(to)});
console.log(doc.stats);
for (const p of doc.pages) {
    console.log(`=== pdf ${p.n} printed ${p.printed} gutter ${p.gutter}`);
    for (const l of p.lines) {
        console.log(`${l.col} ${l.y.toFixed(0).padStart(4)} ${l.fam.slice(0, 10).padEnd(10)} ${l.size} ${l.bold ? "B" : " "} ${l.boldLead ? `[${l.boldLead}]` : ""} ${l.text.slice(0, 100)}`);
    }
}
