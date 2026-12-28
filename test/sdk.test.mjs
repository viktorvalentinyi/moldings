import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { buildModel } from "../src/build.mjs";
import { loadScene } from "../src/scene.mjs";

const sdkDemo = resolve(import.meta.dirname, "..", "examples", "sdk-demo", "source.mjs");

function bbox(geometry) {
  geometry.computeBoundingBox();
  return {
    min: geometry.boundingBox.min.toArray().map((n) => Number(n.toFixed(4))),
    max: geometry.boundingBox.max.toArray().map((n) => Number(n.toFixed(4))),
  };
}

test("moldings/sdk resolves through the loader and helpers build exact geometry", async () => {
  const { root, THREE } = await loadScene(sdkDemo);
  assert.equal(root.name, "sdk-demo-lantern");
  const sdk = await import("../sdk/index.mjs");
  const { roundedBox, extrudeProfile, lathe, sphere, cylinder, torus, capsule } = sdk;

  const box = bbox(roundedBox({ width: 1, height: 1, depth: 1, radius: 0.1, bevel: 0.02 }));
  assert.deepEqual(box, { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });

  const shaped = bbox(
    extrudeProfile({
      points: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ],
      depth: 1,
      bevel: 0.02,
    }),
  );
  assert.deepEqual(shaped, { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });

  const vase = bbox(lathe({ points: [[0, 0], [0.3, 0.2], [0.15, 1], [0, 1]] }));
  assert.deepEqual(vase.min, [-0.3, 0, -0.3]);
  assert.deepEqual(vase.max, [0.3, 1, 0.3]);

  assert.deepEqual(bbox(sphere({ radius: 0.5 })), { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] });
  const cyl = bbox(cylinder({ radiusTop: 0.2, radiusBottom: 0.2, height: 2 }));
  assert.deepEqual(cyl.min, [-0.2, -1, -0.2]);
  assert.deepEqual(cyl.max, [0.2, 1, 0.2]);
  const ring = bbox(torus({ radius: 0.5, tube: 0.1 }));
  assert.equal(Number((ring.max[0] - 0.6).toFixed(3)), 0);
  assert.equal(Number((ring.max[2] - 0.1).toFixed(3)), 0);
  const cap = bbox(capsule({ radius: 0.25, length: 0.5 }));
  assert.ok(cap.max[1] > 0.45 && cap.max[1] < 0.55);

  // Multiple meshes, floor contact and centring hold for the assembled demo.
  const check = sdk.validateScene(root);
  assert.equal(check.ok, true, check.errors.join("; "));
  assert.ok(check.stats.meshes >= 10);
  assert.ok(check.stats.triangles > 3000);
  assert.ok(Math.abs(check.stats.bounds.min[1]) < 1e-6);
});

test("placement, arrays, mirror and validation helpers", async () => {
  const { THREE } = await loadScene(sdkDemo);
  const sdk = await import("../sdk/index.mjs");
  const { roundedBox, material, mesh, group, placeOn, stack, snapToFloor, centerOn, bounds, mirror, radialArray, linearArray, measure } = sdk;

  const mat = material({ color: 0x888888 });
  const base = mesh("base", roundedBox({ width: 1, height: 0.2, depth: 1 }), mat);
  const middle = mesh("middle", roundedBox({ width: 0.5, height: 0.3, depth: 0.5 }), mat);
  const top = mesh("top", roundedBox({ width: 0.2, height: 0.1, depth: 0.2 }), mat);
  const root = group("stack-test", [base, middle, top]);
  stack([base, middle, top], { gap: 0 });
  snapToFloor(root);
  centerOn(root);

  const b = bounds(root);
  assert.ok(Math.abs(b.min[1]) < 1e-6, "root sits on floor");
  assert.ok(Math.abs(b.size[1] - 0.6) < 1e-6, `stack height ${b.size[1]}`);
  assert.ok(Math.abs(b.center[0]) < 1e-6 && Math.abs(b.center[2]) < 1e-6);
  const mid = bounds(middle);
  assert.ok(mid.min[1] > b.min[1] && mid.max[1] < b.max[1], "middle sits inside the stack");
  assert.ok(measure(root).triangles > 0);

  // placeOn a plane and another object
  const podium = mesh("podium", roundedBox({ width: 1, height: 0.2, depth: 1 }), mat);
  const ornament = mesh("ornament", roundedBox({ width: 0.3, height: 0.3, depth: 0.3 }), mat);
  const holder = group("holder", [podium, ornament]);
  snapToFloor(podium, 0);
  placeOn(ornament, podium, { gap: 0.05 });
  const ob = bounds(ornament);
  const pb = bounds(podium);
  assert.ok(Math.abs(ob.min[1] - (pb.max[1] + 0.05)) < 1e-6);
  assert.ok(Math.abs((ob.center[0] + ob.center[2]) - (pb.center[0] + pb.center[2])) < 1e-6);
  assert.ok(holder !== null);

  // mirror + arrays
  const arm = mesh("arm", roundedBox({ width: 0.2, height: 0.2, depth: 0.2 }), mat);
  arm.position.set(0.5, 0, 0);
  const mirrored = mirror(arm, "x");
  assert.equal(mirrored.name, "arm-mirror");
  assert.equal(mirrored.position.x, -0.5);
  assert.equal(mirrored.scale.x, -1);

  const ring = radialArray(mesh("peg", new THREE.CylinderGeometry(0.05, 0.05, 0.2, 12), mat), {
    count: 4,
    radius: 0.5,
  });
  assert.equal(ring.children.length, 4);
  assert.equal(ring.children[0].children[0].name, "peg-1");
  const row = linearArray(arm, { count: 3, step: [0.1, 0, 0] });
  assert.equal(row.children.length, 3);
  assert.ok(Math.abs(row.children[2].position.x - 0.7) < 1e-6);

  // validation catches off-floor & empty scenes
  const loose = group("loose", [mesh("float", roundedBox({ width: 0.2, height: 0.2, depth: 0.2 }), mat)]);
  loose.children[0].position.y = 1;
  const warn = sdk.validateScene(loose);
  assert.equal(warn.ok, true);
  assert.ok(warn.warnings.some((w) => /off the floor/.test(w)));
  const empty = sdk.validateScene(group("empty"));
  assert.equal(empty.ok, false);
  assert.ok(empty.errors.some((e) => /no meshes/.test(e)));
});

test("SDK demo builds a valid GLB with the expected bounds", async () => {
  const out = mkdtempSync(join(tmpdir(), "moldings-sdk-"));
  try {
    const result = await buildModel({ entry: sdkDemo, outDir: out });
    assert.equal(result.asset.file, "model.glb");
    assert.ok(result.asset.triangles > 3000);
    assert.ok(result.asset.meshes >= 10);
    assert.ok(Math.abs(result.asset.bounds.min[1]) < 1e-6, "model rests on y=0");
    assert.equal(readFileSync(join(out, "model.glb")).subarray(0, 4).toString("ascii"), "glTF");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("agent module can import from 'moldings/sdk' via the engine loader", async () => {
  const dir = mkdtempSync(join(tmpdir(), "moldings-sdk-import-"));
  try {
    const source = join(dir, "source.mjs");
    writeFileSync(
      source,
      `import { roundedBox, material, mesh, group } from "moldings/sdk";
export default function build(THREE) {
  return group("import-test", [mesh("box", roundedBox({ width: 0.4, height: 0.4, depth: 0.4 }), material({ color: 0x336699 }))]);
}
`,
    );
    const { root, THREE } = await loadScene(source);
    const sdk = await import("../sdk/index.mjs");
    const v = sdk.validateScene(root);
    assert.equal(v.ok, true, v.errors.join("; "));
    assert.equal(v.stats.meshes, 1);
    assert.equal(v.stats.triangles > 0, true);
    assert.ok(THREE);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
