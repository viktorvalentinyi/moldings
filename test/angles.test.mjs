import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSpreadDirections, minPairwiseSeparationDeg } from "../src/angles.mjs";

test("six final-check angles are random, unit length and well separated", () => {
  const signatures = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    const views = generateSpreadDirections({ count: 6, minSepDeg: 45, seed });
    assert.equal(views.length, 6);
    const dirs = views.map((v) => v.direction);
    for (const dir of dirs) {
      const len = Math.hypot(dir[0], dir[1], dir[2]);
      assert.ok(Math.abs(len - 1) < 1e-6, `direction not unit length: ${len}`);
    }
    const minSep = minPairwiseSeparationDeg(dirs);
    assert.ok(minSep >= 44.999, `seed ${seed}: min separation ${minSep} < 45°`);
    // Every view pair differs by a real amount, no near-duplicate tilt.
    assert.ok(views.every((v) => Number.isFinite(v.azimuthDeg) && Number.isFinite(v.elevationDeg)));
    signatures.add(dirs.map((d) => d.map((n) => n.toFixed(2)).join(",")).join("|"));
  }
  assert.ok(signatures.size > 30, "angles should vary across seeds");
});

test("current run's angles vary and elevations are mixed", () => {
  const views = generateSpreadDirections({ count: 6, minSepDeg: 45 });
  const elevations = views.map((v) => v.elevationDeg);
  assert.ok(Math.max(...elevations) > 25, "should include an upper view");
  assert.ok(Math.min(...elevations) < -25, "should include a lower view");
  assert.ok(minPairwiseSeparationDeg(views.map((v) => v.direction)) >= 45);
});

test("arbitrary view counts honour minimum separation", () => {
  for (const count of [4, 5, 8]) {
    const views = generateSpreadDirections({ count, minSepDeg: 30, seed: count });
    assert.equal(views.length, count);
    assert.ok(minPairwiseSeparationDeg(views.map((v) => v.direction)) >= 29.999);
  }
});

test("same seed reproduces the same view directions", () => {
  const a = generateSpreadDirections({ count: 6, seed: "fixed-seed" }).map((v) => v.direction);
  const b = generateSpreadDirections({ count: 6, seed: "fixed-seed" }).map((v) => v.direction);
  assert.deepEqual(a, b);
});
