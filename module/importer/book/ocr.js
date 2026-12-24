/**
 * OCR for the importer: pictures and scanned PDF pages become pages of the book reader's page model.
 * Tesseract ships with the system (lib/tesseract); nothing is downloaded and nothing leaves the browser.
 */
import {blocksToPage} from "./ocr-text.js";
import {SHEET_BOXES, looksLikeSheet} from "./sheets.js";

const LIB = "systems/chroniclesystem/lib/tesseract/";
/** Width in pixels at which book text is read best. */
const READ_WIDTH = 2550;

const PSM = {AUTO: "3", BLOCK: "6", LINE: "7"};

function url(path) {
    let p = `/${path}`;
    try {
        p = foundry.utils.getRoute(path);
    } catch {
        // outside Foundry
    }
    return new URL(p, globalThis.location.href).href;
}

let enginePromise = null;

/** Load the engine script once. */
function loadEngine() {
    if (globalThis.Tesseract?.createWorker) return Promise.resolve(globalThis.Tesseract);
    enginePromise ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = url(`${LIB}tesseract.min.js`);
        script.onload = () => (globalThis.Tesseract?.createWorker ? resolve(globalThis.Tesseract) : reject(new Error("The OCR engine did not start.")));
        script.onerror = () => {
            enginePromise = null;
            reject(new Error("The OCR engine is missing. Reinstall the Chronicle System (it belongs in systems/chroniclesystem/lib/tesseract/)."));
        };
        document.head.append(script);
    });
    return enginePromise;
}

async function newWorker() {
    const Tesseract = await loadEngine();
    const worker = await Tesseract.createWorker("eng", 1, {
        workerPath: url(`${LIB}worker.min.js`), corePath: url(`${LIB}tesseract-core-simd-lstm.wasm.js`), langPath: url(LIB).replace(/\/$/, ""),
        gzip: true, workerBlobURL: false, cacheMethod: "none", errorHandler: (err) => console.warn("chroniclesystem | OCR", err)
    });
    await worker.setParameters({tessedit_pageseg_mode: PSM.AUTO});
    return worker;
}

/** Draw a picture at reading size in grayscale. `area` is a part of it, in the picture's own pixels. */
function prepare(source, width, height, {area = {x: 0, y: 0, w: width, h: height}, scale = Math.max(1, Math.min(4, READ_WIDTH / width)), whiten = false} = {}) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(area.w * scale));
    canvas.height = Math.max(1, Math.round(area.h * scale));
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
        let v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (whiten) v = v > 165 ? 255 : v; // watermarks printed behind the answers
        d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
}

/** Share of dark pixels, to tell an empty box from a filled one. */
function ink(canvas) {
    const d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 130) dark++;
    return dark / (d.length / 4);
}

/** Read the official character sheet box by box: far surer than reading a form as if it were running text. */
async function readSheetBoxes(worker, source, width, height, side) {
    const fields = {};
    const [sx, sy] = [width / 603, height / 783];
    for (const [page, field, key, x0, y0, x1, y1] of SHEET_BOXES) {
        if (page !== side) continue;
        const area = {x: (x0 + 1.5) * sx, y: (y0 + 1.5) * sy, w: (x1 - x0 - 3) * sx, h: (y1 - y0 - 3) * sy};
        const number = /^rank:|^(age|intrigueDefense|combatDefense|composure|health|armorRating|armorPenalty)$/.test(key);
        const canvas = prepare(source, width, height, {area, scale: Math.max(1, Math.min(4, READ_WIDTH / width)), whiten: true});
        fields[`Text${field}`] = "";
        if (ink(canvas) < 0.0015) continue;
        await worker.setParameters({tessedit_pageseg_mode: number || /^(name|gender|house|dice|height|weight|eyeColor|hairColor)/.test(key) ? PSM.LINE : PSM.BLOCK, tessedit_char_whitelist: number ? "0123456789-" : ""});
        const {data} = await worker.recognize(canvas);
        fields[`Text${field}`] = data.text.replace(/[|_~]+/g, " ").replace(/[ \t]+/g, " ").trim();
    }
    await worker.setParameters({tessedit_pageseg_mode: PSM.AUTO, tessedit_char_whitelist: ""});
    return fields;
}

/** One picture (canvas or bitmap) to a page of the page model. */
async function readPicture(worker, source, width, height, n) {
    const canvas = prepare(source, width, height);
    const {data} = await worker.recognize(canvas, {}, {blocks: true});
    const page = blocksToPage(data.blocks, {width: canvas.width, height: canvas.height}, n);
    const side = looksLikeSheet(data.text, width / height);
    if (side) page.fields = await readSheetBoxes(worker, source, width, height, side);
    return page;
}

/**
 * Read pictures with OCR, several at a time.
 * @param {{n: number, load: () => Promise<{source: CanvasImageSource, width: number, height: number, close?: Function}>}[]} jobs
 * @param {(done: number, total: number) => void} [onProgress]
 * @returns {Promise<object[]>} pages, in the order of the jobs
 */
export async function ocrPages(jobs, onProgress = () => {}) {
    const out = new Array(jobs.length);
    const crew = Math.max(1, Math.min(jobs.length, 4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
    let next = 0;
    let done = 0;
    onProgress(0, jobs.length);
    const results = await Promise.allSettled(Array.from({length: crew}, async () => {
        const worker = await newWorker();
        try {
            while (next < jobs.length) {
                const at = next++;
                const picture = await jobs[at].load();
                try {
                    out[at] = await readPicture(worker, picture.source, picture.width, picture.height, jobs[at].n);
                } finally {
                    picture.close?.();
                }
                onProgress(++done, jobs.length);
            }
        } catch (err) {
            next = jobs.length;
            throw err;
        } finally {
            await worker.terminate();
        }
    }));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
    return out;
}

/** An image file as a job for ocrPages. */
export function imageJob(file, n) {
    return {n, load: async () => {
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
        } catch {
            throw new Error(`${file.name}: this picture can't be opened. Save it as PNG, JPG or WebP.`);
        }
        return {source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close()};
    }};
}

/** A pdf.js page as a job for ocrPages. */
export function pdfPageJob(pdf, n) {
    return {n, load: async () => {
        const page = await pdf.getPage(n);
        const base = page.getViewport({scale: 1});
        const viewport = page.getViewport({scale: READ_WIDTH / base.width});
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({canvas, canvasContext: canvas.getContext("2d"), viewport}).promise;
        page.cleanup();
        return {source: canvas, width: canvas.width, height: canvas.height};
    }};
}

/** Plain text of a picture, for the Text & Files tab. */
export async function ocrPlainText(jobs, onProgress) {
    const pages = await ocrPages(jobs, onProgress);
    const {buildDocument} = await import("./layout.js");
    return buildDocument({title: "", pages}).pages.map((p) => p.lines.map((l) => l.text).join("\n"));
}
