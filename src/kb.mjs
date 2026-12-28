// Local, per-device self-improvement knowledge base (RAG-lite, zero dependencies).
//
// Stored at ~/.moldings/kb/entries.jsonl (override with MOLDINGS_KB_DIR). Never uploaded.
// The orchestrator retrieves relevant lessons before planning and adds 0-3 distilled
// lessons after a finished task; duplicate/near-duplicate lessons are merged.

import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { writeFileAtomic } from "./util.mjs";

const STOPWORDS = new Set(
  (
    "a an the and or but if then else for of to in on at by with from as is are was were be been being " +
    "this that these those it its into out up down over under again more most very can will just " +
    "should now use used using make made get got do does did not no yes your you our we they them " +
    "model models part parts three js threejs mesh meshes thing things need needs want wants"
  ).split(/\s+/),
);


export function defaultKbDir() {
  const override = process.env.MOLDINGS_KB_DIR?.trim();
  if (override) return override;
  return join(homedir(), ".moldings", "kb");
}

function entriesPath(dir) {
  return join(dir, "entries.jsonl");
}

export function loadKb(dir = defaultKbDir()) {
  const path = entriesPath(dir);
  if (!existsSync(path)) return [];
  let raw = "";
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return [];
  }
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed.title === "string" && typeof parsed.text === "string") {
        entries.push(normalizeEntry(parsed));
      }
    } catch {
      // skip corrupt line
    }
  }
  return entries;
}

export function saveKb(entries, dir = defaultKbDir()) {
  mkdirSync(dir, { recursive: true });
  const body = entries.map((entry) => JSON.stringify(entry)).join("\n");
  writeFileAtomic(entriesPath(dir), body ? `${body}\n` : "");
}

function normalizeEntry(entry) {
  const now = new Date().toISOString();
  return {
    id: String(entry.id ?? `kb-${Date.now().toString(36)}`),
    title: String(entry.title ?? "").trim(),
    text: String(entry.text ?? "").trim(),
    tags: Array.isArray(entry.tags)
      ? [...new Set(entry.tags.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean))]
      : [],
    category: entry.category ? String(entry.category).trim() : undefined,
    modelFamily: entry.modelFamily ? String(entry.modelFamily).trim() : undefined,
    source: entry.source === "manual" ? "manual" : "agent",
    uses: Number.isFinite(entry.uses) ? Number(entry.uses) : 0,
    createdAt: entry.createdAt ?? now,
    updatedAt: entry.updatedAt ?? entry.createdAt ?? now,
    lastUsedAt: entry.lastUsedAt ?? undefined,
  };
}

export function normalizeKbText(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

/** Tokenizer: ASCII words (lowercase, >=2 chars, stopwords removed) + CJK unigrams/bigrams. */
export function tokenize(text) {
  const s = String(text ?? "").toLowerCase();
  const raw = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tokens = [];
  for (const word of raw) {
    if (/^[a-z0-9]+$/i.test(word)) {
      if (word.length >= 2 && !STOPWORDS.has(word)) tokens.push(word);
    } else if (/[\u3400-\u9fff]/u.test(word)) {
      const chars = [...word];
      for (let i = 0; i < chars.length; i += 1) {
        tokens.push(chars[i]);
        if (i + 1 < chars.length) tokens.push(chars[i] + chars[i + 1]);
      }
    } else if (word.length >= 2) {
      tokens.push(word);
    }
  }
  return tokens;
}

function countMap(tokens) {
  const map = new Map();
  for (const token of tokens) map.set(token, (map.get(token) ?? 0) + 1);
  return map;
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Rank KB entries against a free-text query.
 * Returns entries (with a `score` field) that matched, best first.
 */
export function searchKb(query, { dir = defaultKbDir(), k = 4, maxChars = 1200 } = {}) {
  const entries = loadKb(dir);
  if (entries.length === 0) return [];
  const qTokens = [...new Set(tokenize(query))];
  if (qTokens.length === 0) return [];

  const docs = entries.map((entry) => {
    const title = tokenize(entry.title);
    const tags = tokenize((entry.tags ?? []).join(" "));
    const category = tokenize(entry.category ?? "");
    const text = tokenize(entry.text);
    const all = new Set([...title, ...tags, ...category, ...text]);
    return {
      entry,
      titleCounts: countMap(title),
      tagCounts: countMap(tags),
      categoryCounts: countMap(category),
      textCounts: countMap(text),
      textLen: Math.max(1, text.length),
      all,
    };
  });

  const docFreq = new Map();
  for (const q of qTokens) {
    let df = 0;
    for (const doc of docs) if (doc.all.has(q)) df += 1;
    docFreq.set(q, df);
  }
  const total = docs.length;
  const avgLen = docs.reduce((sum, doc) => sum + doc.textLen, 0) / total;
  const k1 = 1.2;
  const b = 0.75;

  const scored = [];
  for (const doc of docs) {
    let score = 0;
    for (const q of qTokens) {
      const tfTitle = doc.titleCounts.get(q) ?? 0;
      const tfTags = doc.tagCounts.get(q) ?? 0;
      const tfCategory = doc.categoryCounts.get(q) ?? 0;
      const tfText = doc.textCounts.get(q) ?? 0;
      const tf = tfTitle * 3 + tfTags * 2.5 + tfCategory * 2 + tfText;
      if (tf === 0) continue;
      const df = docFreq.get(q) ?? 0;
      const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * doc.textLen) / avgLen)));
    }
    if (score > 0) {
      // gentle recency + usage tie-breaker
      const updated = Date.parse(doc.entry.updatedAt ?? doc.entry.createdAt ?? 0) || 0;
      const ageDays = Math.max(0, (Date.now() - updated) / 86_400_000);
      const boost = 1 / (1 + ageDays / 365) + Math.min(0.3, (doc.entry.uses ?? 0) * 0.01);
      scored.push({ ...doc.entry, score: Number((score * boost).toFixed(4)) });
    }
  }
  scored.sort((a, b2) => b2.score - a.score || String(b2.updatedAt).localeCompare(String(a.updatedAt)));

  const picked = [];
  let usedChars = 0;
  for (const entry of scored) {
    if (picked.length >= k) break;
    const cost = entry.title.length + entry.text.length + 16;
    if (picked.length > 0 && usedChars + cost > maxChars) continue;
    picked.push(entry);
    usedChars += cost;
  }
  return picked;
}

/**
 * Add a lesson. Identical or near-duplicate text (token Jaccard > 0.75) is merged into
 * the existing entry instead of duplicated. Returns { action, entry }.
 */
export function addKbEntry(input, { dir = defaultKbDir(), maxEntries = 2000 } = {}) {
  const title = normalizeKbText(input?.title);
  const text = normalizeKbText(input?.text);
  if (!title) throw new Error("kb entry needs a title");
  if (!text) throw new Error("kb entry needs text");
  const tags = Array.isArray(input?.tags)
    ? input.tags
    : typeof input?.tags === "string"
      ? input.tags.split(",")
      : [];
  const normalizedTags = tags.map((tag) => normalizeKbText(tag).toLowerCase()).filter(Boolean);
  const entries = loadKb(dir);
  const now = new Date().toISOString();
  const incomingTokens = new Set(tokenize(`${title} ${text}`));

  let merged = null;
  for (const existing of entries) {
    const same =
      normalizeKbText(existing.text).toLowerCase() === text.toLowerCase() &&
      normalizeKbText(existing.title).toLowerCase() === title.toLowerCase();
    const existingTokens = new Set(tokenize(`${existing.title} ${existing.text}`));
    const near = jaccard(incomingTokens, existingTokens) > 0.75;
    if (!same && !near) continue;
    existing.updatedAt = now;
    existing.uses = (existing.uses ?? 0) + 1;
    if (text.length > existing.text.length && !same) existing.text = text;
    existing.tags = [...new Set([...(existing.tags ?? []), ...normalizedTags])];
    if (input?.category) existing.category = normalizeKbText(input.category);
    if (input?.modelFamily) existing.modelFamily = normalizeKbText(input.modelFamily);
    merged = existing;
    break;
  }

  if (merged) {
    saveKb(entries, dir);
    return { action: "merged", entry: merged };
  }

  const entry = normalizeEntry({
    id: `kb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    text,
    tags: normalizedTags,
    category: input?.category ? normalizeKbText(input.category) : undefined,
    modelFamily: input?.modelFamily ? normalizeKbText(input.modelFamily) : undefined,
    source: input?.source === "manual" ? "manual" : "agent",
    uses: 0,
    createdAt: now,
    updatedAt: now,
  });
  entries.push(entry);
  if (entries.length > maxEntries) {
    // Keep the most useful / recent entries.
    entries.sort((a, b) => {
      const scoreOf = (e) =>
        (e.uses ?? 0) * 2 + (Date.parse(e.updatedAt ?? e.createdAt ?? 0) || 0) / 1e12;
      return scoreOf(b) - scoreOf(a);
    });
    entries.splice(maxEntries);
  }
  saveKb(entries, dir);
  return { action: "added", entry };
}

export function deleteKbEntry(id, { dir = defaultKbDir() } = {}) {
  const entries = loadKb(dir);
  const next = entries.filter((entry) => entry.id !== id);
  if (next.length === entries.length) return false;
  saveKb(next, dir);
  return true;
}

export function pruneKb({ dir = defaultKbDir(), maxEntries = 2000 } = {}) {
  const entries = loadKb(dir);
  if (entries.length <= maxEntries) return { removed: 0, kept: entries.length };
  const sorted = [...entries].sort((a, b) => {
    const scoreOf = (e) =>
      (e.uses ?? 0) * 3 + (Date.parse(e.updatedAt ?? e.createdAt ?? 0) || 0) / 1e12;
    return scoreOf(b) - scoreOf(a);
  });
  const kept = sorted.slice(0, maxEntries);
  saveKb(kept, dir);
  return { removed: entries.length - kept.length, kept: kept.length };
}

export function kbStats(dir = defaultKbDir()) {
  const entries = loadKb(dir);
  const tags = new Map();
  const categories = new Map();
  for (const entry of entries) {
    for (const tag of entry.tags ?? []) tags.set(tag, (tags.get(tag) ?? 0) + 1);
    const category = entry.category ?? "(none)";
    categories.set(category, (categories.get(category) ?? 0) + 1);
  }
  let bytes = 0;
  try {
    bytes = statSync(entriesPath(dir)).size;
  } catch {
    bytes = 0;
  }
  return {
    dir,
    path: entriesPath(dir),
    count: entries.length,
    bytes,
    tags: Object.fromEntries([...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)),
    categories: Object.fromEntries(categories),
    newest: entries.map((e) => e.updatedAt).sort().at(-1) ?? null,
  };
}

/** Remove the whole local KB (irreversible; only when explicitly requested). */
export function resetKb(dir = defaultKbDir()) {
  try {
    rmSync(entriesPath(dir), { force: true });
    return true;
  } catch {
    return false;
  }
}

/** Compact markdown block for prompt injection. */
export function formatKbForPrompt(entries) {
  if (!entries || entries.length === 0) return "";
  const lines = ["Moldings lessons from local knowledge base (apply only if relevant):"];
  for (const entry of entries) {
    const tags = entry.tags?.length ? ` (${entry.tags.join(", ")})` : "";
    lines.push(`- **${entry.title}**${tags}: ${entry.text}`);
  }
  return lines.join("\n");
}
