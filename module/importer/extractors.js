/**
 * Text extraction for the Text & Files tab: PDF text layers (pdf.js) and OCR (Tesseract). Both ship with the
 * system and run in the browser of the user doing the import. Nothing is uploaded anywhere.
 */
import {imageJob, ocrPlainText, pdfPageJob} from "./book/ocr.js";
import {loadPdfJs as loadBundledPdfJs} from "./book/pdf-reader.js";

export const PDFJS_VERSION = "4.10.38";
const PDFJS_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

/** pdf.js ships with the system (lib/pdfjs); the jsDelivr copy is only a fallback. */
export async function loadPdfJs() {
    try {
        return await loadBundledPdfJs();
    } catch (err) {
        console.warn("chroniclesystem | bundled pdf.js unavailable, using jsDelivr", err);
    }
    if (globalThis.pdfjsLib?.getDocument) return globalThis.pdfjsLib;
    const lib = await import(PDFJS_URL);
    lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    return lib;
}

/**
 * Parse "1-5, 9, 12-14" into a sorted list of page numbers (1-based) within [1, max].
 */
export function parsePageRange(range, max) {
    const pages = new Set();
    const text = String(range ?? "").trim();
    if (!text) {
        for (let i = 1; i <= max; i++) pages.add(i);
        return [...pages];
    }
    for (const part of text.split(/[,;\s]+/)) {
        const m = part.match(/^(\d+)(?:-(\d+))?$/);
        if (!m) continue;
        const a = Math.max(1, parseInt(m[1], 10));
        const b = Math.min(max, parseInt(m[2] ?? m[1], 10));
        for (let i = a; i <= b; i++) pages.add(i);
    }
    return [...pages].sort((x, y) => x - y);
}

/**
 * Rebuild reading-order lines from pdf.js text items.
 * Two-column layouts are handled by splitting at the page's horizontal middle when both halves have text.
 */
export function textItemsToLines(items, pageWidth) {
    const rows = [];
    for (const item of items) {
        if (!item.str?.trim()) continue;
        const [, , , , x, y] = item.transform;
        rows.push({x, y: Math.round(y), str: item.str, w: item.width ?? 0, h: item.height ?? 10});
    }
    if (!rows.length) return "";

    const mid = pageWidth / 2;
    const left = rows.filter((r) => r.x < mid - 10);
    const right = rows.filter((r) => r.x >= mid - 10);
    const twoColumns = left.length > 10 && right.length > 10 && !rows.some((r) => r.x < mid - 10 && r.x + r.w > mid + 10 && r.w > pageWidth * 0.6);
    const columns = twoColumns ? [left, right] : [rows];

    const out = [];
    for (const column of columns) {
        column.sort((a, b) => (b.y - a.y) || (a.x - b.x));
        let lastY = null;
        let line = [];
        const flush = () => {
            if (line.length) out.push(line.sort((a, b) => a.x - b.x).map((r) => r.str).join(" ").replace(/\s+/g, " ").trim());
            line = [];
        };
        for (const r of column) {
            if (lastY !== null && Math.abs(r.y - lastY) > Math.max(2, r.h * 0.4)) {
                flush();
                if (lastY - r.y > r.h * 1.8) out.push("");
            }
            line.push(r);
            lastY = r.y;
        }
        flush();
        out.push("");
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

/**
 * Extract text from a PDF.
 * @param {ArrayBuffer} buffer
 * @param {object} [options]
 * @param {string} [options.pages]     Page range, e.g. "120-135".
 * @param {boolean} [options.ocr]      Run OCR on pages with no text layer.
 * @param {Function} [options.onProgress]
 * @returns {Promise<string>}
 */
export async function extractPdfText(buffer, {pages = "", ocr = true, onProgress = () => {}} = {}) {
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({data: new Uint8Array(buffer)}).promise;
    const pageNumbers = parsePageRange(pages, pdf.numPages);
    const chunks = [];
    const textless = [];
    try {
        for (const [i, n] of pageNumbers.entries()) {
            onProgress(game.i18n.format("CS.importer.book.reading", {done: i + 1, total: pageNumbers.length}));
            const page = await pdf.getPage(n);
            const viewport = page.getViewport({scale: 1});
            const content = await page.getTextContent();
            const text = textItemsToLines(content.items, viewport.width);
            if (text.replace(/\s/g, "").length < 40 && ocr) textless.push({at: chunks.length, n});
            chunks.push(text);
        }
        if (textless.length) {
            const read = await ocrPlainText(textless.map((t) => pdfPageJob(pdf, t.n)), (done, total) => onProgress(game.i18n.format("CS.importer.book.readingOcr", {done, total})));
            textless.forEach((t, i) => (chunks[t.at] = read[i]));
        }
    } finally {
        await pdf.destroy?.();
    }
    return chunks.map((text, i) => `\n--- page ${pageNumbers[i]} ---\n${text}`).join("\n").replace(/^\n--- page \d+ ---\n/, "");
}

/** OCR an image file to text. */
export async function ocrImage(file, {onProgress = () => {}} = {}) {
    const [text] = await ocrPlainText([imageJob(file, 1)], (done, total) => onProgress(game.i18n.format("CS.importer.book.readingOcr", {done, total})));
    return text;
}
