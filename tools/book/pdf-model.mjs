// Make a page model JSON from a PDF with the same reader Foundry uses:
//   node tools/book/pdf-model.mjs <book.pdf> <out.json> [fromPage] [toPage]
// The JSON can be loaded in the importer's Book tab instead of the PDF (handy for very large books).
// Needs pdfjs-dist for Node (npm i pdfjs-dist); PDFJS overrides the path to its legacy build.
import fs from "node:fs";
globalThis.foundry = {utils: {getRoute: (p) => p}};
const pdfjs = await import(process.env.PDFJS || "pdfjs-dist/legacy/build/pdf.mjs");
const {readPdf} = await import("../../module/importer/book/pdf-reader.js");
const [,, src, out, from = "1", to = "99999"] = process.argv;
if (!src || !out) {
    console.error("usage: node tools/book/pdf-model.mjs <book.pdf> <out.json> [fromPage] [toPage]");
    process.exit(1);
}
const t0 = Date.now();
const model = await readPdf(fs.readFileSync(src).buffer, {from: +from, to: +to, pdfjs, onProgress: (d, t) => d % 50 === 0 && console.error(d, "/", t)});
model.title ||= src.replace(/^.*[\\/]/, "").replace(/\.pdf$/i, "");
fs.writeFileSync(out, JSON.stringify(model));
console.log("pages", model.pages.length, "secs", (Date.now() - t0) / 1000);
