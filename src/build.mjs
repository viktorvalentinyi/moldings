// Build a model folder: source.mjs -> model.glb + asset.json.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { analyzeScene, exportGlb, loadScene } from "./scene.mjs";

/**
 * Build a scene from `entry` (module path or model directory).
 * With `write: false` no files are written (used for fast in-progress previews).
 */
export async function buildModel({
  entry,
  outDir,
  fileName = "model.glb",
  write = true,
} = {}) {
  if (!entry) throw new Error("buildModel: entry is required");
  const { root, THREE, entryPath } = await loadScene(entry);
  const analysis = analyzeScene(root, THREE);
  const glb = await exportGlb(root, THREE);
  const targetDir = outDir ? resolve(outDir) : dirname(entryPath);
  const asset = {
    file: fileName,
    bytes: glb.byteLength,
    triangles: analysis.triangles,
    meshes: analysis.meshes,
    materials: analysis.materials,
    bounds: analysis.bounds,
    upAxis: "Y",
    unit: "m",
  };
  if (write) {
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(join(targetDir, fileName), glb);
    writeFileSync(join(targetDir, "asset.json"), `${JSON.stringify(asset, null, 2)}\n`);
  }
  return { entryPath, outDir: targetDir, fileName, glb, analysis, asset };
}

/** Also write GLB + asset.json from an already loaded scene (used by preview --export). */
export async function writeSceneArtifacts({ root, THREE, outDir, fileName = "model.glb" }) {
  const analysis = analyzeScene(root, THREE);
  const glb = await exportGlb(root, THREE);
  const dir = resolve(outDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fileName), glb);
  const asset = {
    file: fileName,
    bytes: glb.byteLength,
    triangles: analysis.triangles,
    meshes: analysis.meshes,
    materials: analysis.materials,
    bounds: analysis.bounds,
    upAxis: "Y",
    unit: "m",
  };
  writeFileSync(join(dir, "asset.json"), `${JSON.stringify(asset, null, 2)}\n`);
  return { analysis, asset, glb };
}

export function modelFolderSummary(entryPath) {
  const dir = dirname(entryPath);
  return {
    dir,
    source: basename(entryPath),
    hasModelJson: existsSync(join(dir, "model.json")),
    hasPreview: existsSync(join(dir, "preview.png")),
  };
}
