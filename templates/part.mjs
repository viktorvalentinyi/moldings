// Moldings part module — one independent sub-model owned by one worker.
//
// Contract:
//   - export default function build(THREE) returns a THREE.Group with ONE clear name.
//   - Build around a sensible local origin (document it below); units metres, +Y up.
//   - The orchestrator places the group with position / rotation / scale when assembling
//     source.mjs, so do NOT bake the final world position into this module unless the
//     part's placement is fixed and documented.
//   - Name key meshes so `preview --filter <name>` can inspect them in isolation.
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
