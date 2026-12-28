// Demo asset used by tests and as a style/scale reference: a small stylised desk
// lantern, built only from Three.js primitives.

export default function build(THREE) {
  const group = new THREE.Group();
  group.name = "lantern";

  const metal = new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.55, metalness: 0.6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08d57, roughness: 0.45, metalness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xffc66b, roughness: 0.25, metalness: 0.05 });

  // Base disc (rests on y = 0)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.08, 24), metal);
  base.name = "base";
  base.position.y = 0.04;
  group.add(base);

  // Short neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.12, 16), brass);
  neck.name = "neck";
  neck.position.y = 0.14;
  group.add(neck);

  // Glass body
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.52, 20), glass);
  body.name = "glass";
  body.position.y = 0.46;
  group.add(body);

  // Four brass ribs around the glass
  const ribGeometry = new THREE.BoxGeometry(0.035, 0.56, 0.035);
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const rib = new THREE.Mesh(ribGeometry, brass);
    rib.name = `rib-${i + 1}`;
    rib.position.set(Math.cos(angle) * 0.25, 0.46, Math.sin(angle) * 0.25);
    group.add(rib);
  }

  // Top cap
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.27, 0.1, 20), metal);
  cap.name = "cap";
  cap.position.y = 0.77;
  group.add(cap);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), brass);
  knob.name = "knob";
  knob.position.y = 0.85;
  group.add(knob);

  // Carry handle arch
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 10, 28, Math.PI), metal);
  handle.name = "handle";
  handle.position.set(0, 0.86, 0);
  group.add(handle);

  return group;
}
