// "Files" connector: documents the user adds, kept in this browser (IndexedDB).
// Only the extracted text is stored; files never leave the device except as
// tool results sent to the agent's AI provider.
import { createStore, del, entries, set } from "idb-keyval";

export interface StoredFile {
  name: string;
  size: number;
  type: string;
  text: string;
  addedAt: number;
}

const store = createStore("crewbit-files", "files");
const PAGE = 20_000;

export async function listFiles(): Promise<StoredFile[]> {
  try {
    return (await entries<string, StoredFile>(store)).map(([, f]) => f).sort((a, b) => b.addedAt - a.addedAt);
  } catch {
    return [];
  }
}

export async function removeFile(name: string): Promise<void> {
  await del(name, store);
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|html?|ya?ml|toml|ini|log|py|js|jsx|ts|tsx|java|kt|swift|go|rs|rb|php|c|h|cpp|cs|sql|sh)$/i;

/** Extract text from a picked file and store it. Throws for unsupported types. */
export async function addFile(file: File): Promise<StoredFile> {
  let text: string;
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    text = await pdfText(file);
  } else if (file.type.startsWith("text/") || file.type === "application/json" || TEXT_EXT.test(file.name)) {
    text = await file.text();
  } else {
    throw new Error(`${file.name}: only text-based files and PDFs can be added.`);
  }
  if (!text.trim()) throw new Error(`${file.name}: no readable text found (scanned PDFs aren't supported).`);
  const stored: StoredFile = { name: file.name, size: file.size, type: file.type, text, addedAt: Date.now() };
  await set(file.name, stored, store);
  return stored;
}

async function pdfText(file: File): Promise<string> {
  // Loaded only when a PDF is added; pdf.js is large.
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    const line = content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("");
    pages.push(`[Page ${i}]\n${line.trim()}`);
  }
  await doc.cleanup();
  return pages.join("\n\n");
}

// ---- tools ----------------------------------------------------------------

export async function filesTool(name: string, input: Record<string, unknown>): Promise<string> {
  const files = await listFiles();
  if (name === "files_list") {
    if (files.length === 0) return "The user hasn't added any files yet (Settings → Connectors → Files).";
    return JSON.stringify(files.map((f) => ({ name: f.name, characters: f.text.length, added: new Date(f.addedAt).toISOString().slice(0, 10) })));
  }
  if (name === "files_read") {
    const want = String(input.name).toLowerCase();
    const f = files.find((x) => x.name.toLowerCase() === want) ?? files.find((x) => x.name.toLowerCase().includes(want));
    if (!f) throw new Error(`No file named "${input.name}". Use files_list to see the names.`);
    const offset = Number(input.offset ?? 0);
    const part = f.text.slice(offset, offset + PAGE);
    const more = offset + PAGE < f.text.length;
    return (
      `File: ${f.name} (characters ${offset}-${offset + part.length} of ${f.text.length})\n\n${part}` +
      (more ? `\n\n[More follows: call files_read with offset ${offset + PAGE}]` : "")
    );
  }
  if (name === "files_search") {
    const q = String(input.query).toLowerCase();
    const hits: { file: string; line: number; text: string }[] = [];
    for (const f of files) {
      f.text.split("\n").forEach((line, i) => {
        if (hits.length < 50 && line.toLowerCase().includes(q)) hits.push({ file: f.name, line: i + 1, text: line.trim().slice(0, 300) });
      });
    }
    return hits.length ? JSON.stringify(hits) : `No matches for "${input.query}".`;
  }
  throw new Error(`Unknown files tool: ${name}`);
}
