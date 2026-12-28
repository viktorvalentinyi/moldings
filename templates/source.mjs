// Moldings source module — one 3D asset, written as Three.js code.
//
// Contract:
//   - export default function build(THREE) returns a THREE.Group (or Mesh / Scene).
//   - Units are metres, +Y is up, the model rests on y = 0 and is centred on x/z.
//   - Name important nodes (groups / meshes) so reviews and edits are precise.
//   - Art style comes from the prompt / reference image only.
//
// Fast loop:
//   node bin/moldings.mjs preview . --views 4 --size 256
//   node bin/moldings.mjs build . --out .
//   node bin/moldings.mjs verify . --out previews/final-6.png

export default function build(THREE) {
  const group = new THREE.Group();
  group.name = "asset";

  // Example placeholder — replace with the real geometry.
  const material = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.7 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.name = "placeholder";
  mesh.position.y = 0.5;
  group.add(mesh);

  return group;
}
