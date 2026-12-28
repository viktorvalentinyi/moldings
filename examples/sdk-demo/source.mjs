// SDK demo asset — a small tabletop lantern built with the Moldings SDK helpers.
// Shows roundedBox, lathe, cylinder, sphere, torus, material/mesh/group, stack,
// radialArray, placeOn, snapToFloor, centerOn and validateScene.

import {
  centerOn,
  cylinder,
  group,
  lathe,
  material,
  mesh,
  placeOn,
  radialArray,
  roundedBox,
  snapToFloor,
  sphere,
  stack,
  torus,
  validateScene,
} from "moldings/sdk";

export default function build(THREE) {
  const root = group("sdk-demo-lantern");

  const darkMetal = material({ color: 0x2e3440, roughness: 0.45, metalness: 0.65 });
  const bronze = material({ color: 0xb9854a, roughness: 0.4, metalness: 0.55 });
  const ceramic = material({ color: 0xd9a45b, roughness: 0.35, metalness: 0.25 });

  const base = mesh(
    "base",
    roundedBox({ width: 1.1, height: 0.12, depth: 1.1, radius: 0.2, bevel: 0.025 }),
    darkMetal,
  );
  const tier = mesh(
    "tier",
    roundedBox({ width: 0.78, height: 0.1, depth: 0.78, radius: 0.14, bevel: 0.02 }),
    bronze,
  );
  const pillar = mesh(
    "pillar",
    lathe({
      points: [
        [0, 0],
        [0.16, 0.015],
        [0.23, 0.16],
        [0.13, 0.34],
        [0.1, 0.5],
        [0.2, 0.68],
        [0.24, 0.8],
        [0.17, 0.9],
        [0.11, 0.96],
        [0, 0.97],
      ],
      segments: 56,
    }),
    ceramic,
  );

  stack([base, tier, pillar], { gap: 0 });

  // Six little finial posts around the pillar, arranged with radialArray.
  const post = group("post");
  const stemGeometry = cylinder({ radiusTop: 0.032, radiusBottom: 0.042, height: 0.42, segments: 20 });
  stemGeometry.translate(0, 0.21, 0); // origin at bottom centre
  post.add(mesh("stem", stemGeometry, darkMetal));
  const knob = mesh("knob", sphere({ radius: 0.055, widthSegments: 24, heightSegments: 16 }), bronze);
  knob.position.y = 0.44;
  post.add(knob);

  const posts = radialArray(post, { count: 6, radius: 0.36, startAngle: Math.PI / 6 });
  posts.name = "posts";
  placeOn(posts, tier, { gap: 0 });

  // Halo ring + finial stacked on the pillar top.
  const halo = mesh(
    "halo",
    torus({ radius: 0.17, tube: 0.02, tubularSegments: 64, radialSegments: 12 }),
    bronze,
  );
  halo.rotation.x = Math.PI / 2;
  placeOn(halo, pillar, { gap: 0.02 });

  const finial = mesh("finial", sphere({ radius: 0.09, widthSegments: 32, heightSegments: 20 }), darkMetal);
  placeOn(finial, halo, { gap: 0.01 });

  root.add(base, tier, pillar, posts, halo, finial);
  snapToFloor(root);
  centerOn(root, { x: 0, z: 0 });

  const check = validateScene(root);
  if (!check.ok) throw new Error(`SDK demo validation failed: ${check.errors.join("; ")}`);

  return root;
}
