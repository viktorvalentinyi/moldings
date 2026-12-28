// Node module resolve hook: point bare "three" / "three/addons/*" imports from any
// agent-written module at the bundled Three.js r187 in vendor/three.

import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const threeRoot = pathToFileURL(join(here, "..", "vendor", "three") + "/");
const sdkEntry = pathToFileURL(join(here, "..", "sdk", "index.mjs")).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "moldings/sdk" || specifier === "moldings-sdk") {
    return { url: sdkEntry, shortCircuit: true };
  }
  if (specifier === "three") {
    return {
      url: new URL("build/three.module.js", threeRoot).href,
      shortCircuit: true,
    };
  }
  if (specifier.startsWith("three/addons/")) {
    const sub = specifier.slice("three/addons/".length);
    return { url: new URL(`examples/jsm/${sub}`, threeRoot).href, shortCircuit: true };
  }
  if (specifier.startsWith("three/examples/jsm/")) {
    const sub = specifier.slice("three/examples/jsm/".length);
    return { url: new URL(`examples/jsm/${sub}`, threeRoot).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export function threeRootDir() {
  return fileURLToPath(threeRoot);
}
