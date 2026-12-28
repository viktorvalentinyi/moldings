// Load an agent-written Three.js module (`source.mjs` / `parts/<name>.mjs`) into a
// normalized scene and analyze it. The module resolves `three` to vendor/three via the
// registered loader hook, so no npm install is needed.

import { register } from "node:module";
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let registered = false;

export function ensureThreeLoader() {
  if (registered) return;
  registered = true;
  register(pathToFileURL(join(here, "three-loader.mjs")).href);
}

/** GLTFExporter reads blobs through FileReader; Node has Blob but no FileReader. */
export function installFileReaderPolyfill() {
  if (typeof globalThis.FileReader !== "undefined") return;
  globalThis.FileReader = class FileReaderPolyfill {
    constructor() {
      this.result = null;
      this.onload = null;
      this.onloadend = null;
      this.onerror = null;
    }
    async readAsArrayBuffer(blob) {
      try {
        this.result = await blob.arrayBuffer();
        this.onload?.({ target: this });
        this.onloadend?.({ target: this });
      } catch (error) {
        this.onerror?.(error);
      }
    }
    async readAsDataURL(blob) {
      try {
        const buffer = Buffer.from(await blob.arrayBuffer());
        const mime = blob.type || "application/octet-stream";
        this.result = `data:${mime};base64,${buffer.toString("base64")}`;
        this.onload?.({ target: this });
        this.onloadend?.({ target: this });
      } catch (error) {
        this.onerror?.(error);
      }
    }
  };
}

export async function loadThree() {
  ensureThreeLoader();
  installFileReaderPolyfill();
  return await import("three");
}

/** Accepts a model directory (uses source.mjs) or a module file path. */
export function resolveEntryPath(input) {
  if (!input) throw new Error("missing entry (pass a model directory or a .mjs module)");
  const abs = resolve(input);
  if (!existsSync(abs)) throw new Error(`entry not found: ${input}`);
  if (statSync(abs).isDirectory()) {
    const candidate = join(abs, "source.mjs");
    if (!existsSync(candidate)) {
      throw new Error(`no source.mjs in directory: ${input}`);
    }
    return candidate;
  }
  return abs;
}

/**
 * Import a Three.js module and call its exported factory with THREE.
 * Supported exports: default | build | create | createAsset | make — a function
 * returning a THREE.Object3D (Group / Mesh / Scene) or { scene | object }.
 * Returns the normalized root Group with world matrices updated.
 */
export async function loadScene(entryInput, THREE) {
  ensureThreeLoader();
  installFileReaderPolyfill();
  const threeModule = THREE ?? (await import("three"));
  const entryPath = resolveEntryPath(entryInput);
  // Cache-bust so repeated loads inside one process (tests, orchestrators) re-evaluate.
  const href = pathToFileURL(entryPath).href;
  const url = `${href}?moldings=${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const mod = await import(url);
  const factory = mod.default ?? mod.build ?? mod.create ?? mod.createAsset ?? mod.make;
  if (typeof factory !== "function") {
    throw new Error(
      `entry must export a function (default | build | create | createAsset | make); got ${typeof factory} in ${entryPath}`,
    );
  }
  const built = await factory(threeModule);
  const candidate = built?.scene ?? built?.object ?? built;
  if (!candidate || typeof candidate !== "object" || !("isObject3D" in candidate)) {
    throw new Error(
      "entry function must return a THREE.Object3D (Group / Mesh / Scene) or { scene | object }",
    );
  }
  const root = new threeModule.Group();
  root.name = candidate.name || "asset";
  root.add(candidate);
  root.updateMatrixWorld(true);
  return { root, THREE: threeModule, entryPath };
}

function materialLabel(material) {
  return material?.name || material?.type || "Material";
}

/** Count triangles / meshes / materials and compute the world-space bounding box. */
export function analyzeScene(root, THREE) {
  let triangles = 0;
  let meshes = 0;
  const materials = new Set();
  const meshNames = [];
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    meshes += 1;
    if (node.name && meshNames.length < 200) meshNames.push(node.name);
    const geometry = node.geometry;
    const count = geometry.index
      ? geometry.index.count / 3
      : (geometry.attributes.position?.count ?? 0) / 3;
    triangles += Math.round(count);
    const material = node.material;
    if (Array.isArray(material)) {
      for (const item of material) if (item) materials.add(materialLabel(item));
    } else if (material) {
      materials.add(materialLabel(material));
    }
  });

  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (!Number.isFinite(size.x) || size.x <= 0 || size.y <= 0 || size.z <= 0) {
    throw new Error("asset has an empty or degenerate bounding box — nothing was built");
  }
  const round = (value) => Number(value.toFixed(5));
  return {
    triangles,
    meshes,
    materials: [...materials],
    meshNames,
    bounds: {
      min: [box.min.x, box.min.y, box.min.z].map(round),
      max: [box.max.x, box.max.y, box.max.z].map(round),
      size: [size.x, size.y, size.z].map(round),
      center: [center.x, center.y, center.z].map(round),
    },
    upAxis: "Y",
    unit: "m",
  };
}

/** Export the normalized root to binary glTF with the bundled GLTFExporter. */
export async function exportGlb(root, THREE) {
  ensureThreeLoader();
  installFileReaderPolyfill();
  const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
  const exporter = new GLTFExporter();
  const arrayBuffer = await exporter.parseAsync(root, { binary: true });
  return Buffer.from(arrayBuffer);
}
