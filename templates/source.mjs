// Moldings source module — one 3D asset, written as Three.js code.
//
// Contract:
//   - export default function build(THREE) returns a THREE.Group (or Mesh / Scene).
//   - Units are metres, +Y is up, the model rests on y = 0 and is centred on x/z.
//   - Use the Moldings SDK helpers (`import ... from "moldings/sdk"`) for smooth /
//     rounded primitives and exact placement; raw THREE.* still works anywhere.
//   - Style: no rigid low-poly / blocky shapes unless the user explicitly asked for
//     that style. Name important nodes so reviews and `preview --filter` work.
//
// Fast loop:
//   node bin/moldings.mjs preview . --views 4 --size 256
//   node bin/moldings.mjs verify . --out previews/final-6.png
//   node bin/moldings.mjs build . --out .

import { group, material, mesh, roundedBox, snapToFloor, validateScene } from "moldings/sdk";

export default function build(THREE) {
  const root = group("asset");
  const body = mesh(
    "body",
    roundedBox({ width: 1, height: 1, depth: 1, radius: 0.14, bevel: 0.025 }),
    material({ color: 0x9aa4b2 }),
  );
  root.add(body);
  snapToFloor(root);
  // validateScene(root) -> { ok, errors, warnings, stats } — catches off-floor,
  // off-centre, unnamed or degenerate geometry before you render.
  return root;
}
