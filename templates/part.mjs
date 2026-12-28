// Moldings part module — one independent sub-model owned by one worker.
//
// Contract:
//   - export default function build(THREE) returns a THREE.Group with ONE clear name.
//   - Build around a sensible local origin (document it below); units metres, +Y up.
//   - The orchestrator places the group with position / rotation / scale when assembling
//     source.mjs, so do NOT bake the final world position into this module unless the
//     part's placement is fixed and documented.
//   - Name key meshes so `preview --filter <name>` can inspect them in isolation.
//   - Tip: import SDK helpers for smooth geometry & exact placement:
//       import { roundedBox, cylinder, sphere, lathe, material, mesh, group,
//                placeOn, snapToFloor } from "moldings/sdk";
//   - Precision: use the exact dimensions / mate sizes from the shared dimension sheet.
//     Mating surfaces must match exactly (same radius / plane / axis); flush or a tiny
//     deliberate embed (2–5 mm), never hairline gaps or floating parts.
//   - Style: smooth, refined forms by default. No rigid low-poly / blocky primitives
//     unless the brief explicitly asks for that style; curved surfaces need 24–64
//     segments; bevel/chamfer hard edges.
//   - Painted finish: crisp colours/painted details only — no blurry or stretched textures.
//
// Self-check commands:
//   node bin/moldings.mjs preview parts/PART_NAME.mjs --views 2 --size 192 --out parts/PART_NAME.preview.png
//   node bin/moldings.mjs build parts/PART_NAME.mjs --out parts/build-PART_NAME

export default function build(THREE) {
  const group = new THREE.Group();
  group.name = "PART_NAME";

  // ...geometry, materials, sub-meshes...

  return group;
}
