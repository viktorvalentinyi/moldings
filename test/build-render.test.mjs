import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { buildModel } from "../src/build.mjs";
import { generateSpreadDirections, minPairwiseSeparationDeg } from "../src/angles.mjs";
import { renderContactSheet, prepareTriangles } from "../src/render.mjs";
import { analyzeScene, loadScene } from "../src/scene.mjs";

const lantern = resolve(import.meta.dirname, "..", "examples", "lantern", "source.mjs");

test("build exports a valid GLB and asset.json for the example lantern", async () => {
  const out = mkdtempSync(join(tmpdir(), "moldings-build-"));
  try {
    const result = await buildModel({ entry: lantern, outDir: out });
    const glbPath = join(out, "model.glb");
    const assetPath = join(out, "asset.json");
    assert.ok(existsSync(glbPath));
    assert.ok(existsSync(assetPath));
    const glb = readFileSync(glbPath);
    assert.equal(glb.subarray(0, 4).toString("ascii"), "glTF");
    assert.equal(glb.readUInt32LE(4), 2); // glTF version 2
    assert.equal(glb.readUInt32LE(8), glb.byteLength); // declared length matches
    const asset = JSON.parse(readFileSync(assetPath, "utf8"));
    assert.equal(asset.file, "model.glb");
    assert.ok(asset.triangles > 500);
    assert.ok(asset.meshes >= 5);
    assert.ok(Array.isArray(asset.materials) && asset.materials.includes("MeshStandardMaterial"));
    assert.ok(asset.bounds.size[1] > 0.5);
    assert.equal(asset.upAxis, "Y");
    assert.equal(asset.unit, "m");
    assert.equal(asset.bytes, glb.byteLength);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("degenerate or non-Object3D modules fail with clear errors", async () => {
  const dir = mkdtempSync(join(tmpdir(), "moldings-bad-"));
  try {
    const empty = join(dir, "empty.mjs");
    writeFileSync(
      empty,
      "export default function build(THREE) { return new THREE.Group(); }\n",
    );
    await assert.rejects(
      () => buildModel({ entry: empty, outDir: dir, write: false }),
      /empty or degenerate bounding box/,
    );

    const wrong = join(dir, "wrong.mjs");
    writeFileSync(wrong, "export default function build() { return 42; }\n");
    await assert.rejects(
      () => buildModel({ entry: wrong, outDir: dir, write: false }),
      /must return a THREE.Object3D/,
    );

    const noFn = join(dir, "nofn.mjs");
    writeFileSync(noFn, "export const answer = 42;\n");
    await assert.rejects(
      () => buildModel({ entry: noFn, outDir: dir, write: false }),
      /entry must export a function/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rasterizer renders a non-empty contact-sheet PNG from in-memory geometry", async () => {
  const { root, THREE } = await loadScene(lantern);
  const views = [
    [0.95, 0.5, 1.0],
    [-0.9, 0.42, -1.0],
    [0, 0.1, 1],
    [0.01, 1, 0.06],
  ];
  const sheet = renderContactSheet({ root, THREE, views, tileSize: 64, ssaa: 1 });
  assert.equal(sheet.cols, 2);
  assert.equal(sheet.rows, 2);
  assert.equal(sheet.width, 2 * 64 + 3 * 2);
  assert.equal(sheet.height, 2 * 64 + 3 * 2);
  assert.deepEqual([...sheet.buffer.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(sheet.buffer.byteLength > 1000, "PNG should contain real rendered pixels");

  // filter only the glass part: fewer triangles than the whole model
  const all = prepareTriangles(root, THREE);
  const glass = prepareTriangles(root, THREE, { filter: "glass" });
  assert.ok(glass.triangleCount > 0 && glass.triangleCount < all.triangleCount);
  assert.throws(() => prepareTriangles(root, THREE, { filter: "does-not-exist" }), /no triangles matched/);
});

test("verify-style random angles satisfy separation and analysis reports bounds", async () => {
  const { root, THREE } = await loadScene(lantern);
  const analysis = analyzeScene(root, THREE);
  assert.equal(analysis.triangles, 1280);
  assert.ok(Math.abs(analysis.bounds.min[1]) < 1e-6, "lantern rests on y=0");
  const dirs = generateSpreadDirections({ count: 6, minSepDeg: 45, seed: 123 }).map((v) => v.direction);
  assert.ok(minPairwiseSeparationDeg(dirs) >= 45);
  const sheet = renderContactSheet({ root, THREE, views: dirs, tileSize: 48, ssaa: 1 });
  assert.equal(sheet.views.length, 6);
  assert.equal(sheet.cols, 3);
  assert.equal(sheet.rows, 2);
});
