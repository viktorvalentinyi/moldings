import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  addKbEntry,
  deleteKbEntry,
  formatKbForPrompt,
  kbStats,
  loadKb,
  pruneKb,
  searchKb,
} from "../src/kb.mjs";

test("knowledge base add, dedupe/merge, search and delete", () => {
  const dir = mkdtempSync(join(tmpdir(), "moldings-kb-"));
  try {
    const a = addKbEntry(
      {
        title: "Round parts need more segments",
        text: "Cylinders and spheres look polygonal at low segment counts; use 24-32 segments for round silhouettes.",
        tags: "cylinder, sphere, silhouette",
        category: "geometry",
      },
      { dir },
    );
    assert.equal(a.action, "added");
    const b = addKbEntry(
      {
        title: "UV textures are ignored in previews",
        text: "The fast rasterizer only uses material.color; bake important color into material colors or vertex colors for preview parity.",
        tags: "materials, preview",
        category: "materials",
      },
      { dir },
    );
    assert.equal(b.action, "added");

    // duplicate/near-duplicate merges instead of adding another row
    const dup = addKbEntry(
      {
        title: "Round parts need more segments",
        text: "Cylinders and spheres look polygonal at low segment counts; use 24-32 segments for round silhouettes.",
        tags: "smooth",
      },
      { dir },
    );
    assert.equal(dup.action, "merged");
    assert.ok(dup.entry.tags.includes("smooth"));
    assert.equal(loadKb(dir).length, 2);

    const hits = searchKb("my cylinder silhouettes look too polygonal, how many segments?", { dir, k: 2 });
    assert.ok(hits.length >= 1);
    assert.match(hits[0].title, /Round parts/);
    assert.ok(typeof hits[0].score === "number" && hits[0].score > 0);

    const noHits = searchKb("zzzxxyy unrelated gibberish", { dir });
    assert.equal(noHits.length, 0);

    const prompt = formatKbForPrompt(hits);
    assert.match(prompt, /Moldings lessons/);
    assert.match(prompt, /Round parts/);

    const stats = kbStats(dir);
    assert.equal(stats.count, 2);
    assert.ok(stats.tags.cylinder >= 1);

    const removed = deleteKbEntry(b.entry.id, { dir });
    assert.equal(removed, true);
    assert.equal(loadKb(dir).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("prune keeps newest/most used entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "moldings-kb-prune-"));
  try {
    for (let i = 0; i < 8; i += 1) {
      addKbEntry({ title: `lesson ${i} unique${i}`, text: `topic${i} detail${i} extra${i}` }, { dir, maxEntries: 100 });
    }
    assert.equal(loadKb(dir).length, 8);
    const result = pruneKb({ dir, maxEntries: 3 });
    assert.equal(result.removed, 5);
    assert.equal(loadKb(dir).length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("add validates required fields", () => {
  const dir = mkdtempSync(join(tmpdir(), "moldings-kb-invalid-"));
  try {
    assert.throws(() => addKbEntry({ title: "", text: "x" }, { dir }), /needs a title/);
    assert.throws(() => addKbEntry({ title: "x", text: "  " }, { dir }), /needs text/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
