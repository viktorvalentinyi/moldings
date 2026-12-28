// Moldings icon asset — glossy black cube with a white "M" on every face, wrapped by
// a white corner-bracket frame. Built with the Moldings SDK; rendered to icon.png with
// the rasterizer:
//
//   node bin/moldings.mjs preview examples/icon/source.mjs --angles "0,0" --size 900 \
//     --ssaa 2 --no-ground --no-labels --background "#07090d" --out icon.png

import {
  centerOn,
  group,
  material,
  mesh,
  roundedBox,
} from "moldings/sdk";

const CUBE = 1.04;
const HALF = CUBE / 2;
const LETTER_DEPTH = 0.05;
const LETTER_OFFSET = HALF + LETTER_DEPTH / 2 - 0.012;

const blackGloss = material({ color: 0x101318, roughness: 0.2, metalness: 0.14 });
const whiteGloss = material({ color: 0xf4f7fc, roughness: 0.18, metalness: 0.1 });

function letterM() {
  const g = group("M");
  const stroke = 0.185;
  const height = 0.68;
  const depth = LETTER_DEPTH;
  const radius = 0.07;

  const legGeometry = roundedBox({
    width: stroke,
    height,
    depth,
    radius,
    bevel: 0.022,
    segments: 6,
  });
  const leftLeg = mesh("leg-left", legGeometry, whiteGloss);
  leftLeg.position.set(-0.205, 0, 0);
  const rightLeg = mesh("leg-right", legGeometry.clone(), whiteGloss);
  rightLeg.position.set(0.205, 0, 0);
  g.add(leftLeg, rightLeg);

  // Two diagonal bars meet at the bottom centre to form the inner V of the M.
  const x0 = 0.205;
  const y0 = 0.27;
  const y1 = -0.085;
  const dx = x0;
  const dy = y0 - y1;
  const length = Math.hypot(dx, dy) + stroke * 0.7;
  const angle = Math.atan2(dy, dx);
  const diagGeometry = roundedBox({
    width: stroke * 0.92,
    height: length,
    depth,
    radius,
    bevel: 0.022,
    segments: 6,
  });

  const rightDiag = mesh("diag-right", diagGeometry, whiteGloss);
  rightDiag.position.set(x0 / 2, (y0 + y1) / 2, 0);
  rightDiag.rotation.z = angle - Math.PI / 2; // local +Y along the bar direction
  const leftDiag = mesh("diag-left", diagGeometry.clone(), whiteGloss);
  leftDiag.position.set(-x0 / 2, (y0 + y1) / 2, 0);
  leftDiag.rotation.z = Math.PI / 2 - angle;
  g.add(rightDiag, leftDiag);
  return g;
}

function faceLetter(name, position, rotation) {
  const holder = group(name);
  const letter = letterM();
  holder.position.set(...position);
  holder.rotation.set(...rotation);
  holder.add(letter);
  return holder;
}

function cornerBracket(name, sx, sy, cornerX, cornerY) {
  const g = group(name);
  const arm = 0.46;
  const thickness = 0.2;
  const depth = 0.22;
  const radius = 0.085;
  const bevel = 0.035;

  const horizontal = mesh(
    `${name}-h`,
    roundedBox({ width: arm, height: thickness, depth, radius, bevel, segments: 8 }),
    whiteGloss,
  );
  horizontal.position.set(cornerX - sx * (arm / 2), cornerY, 0);

  const vertical = mesh(
    `${name}-v`,
    roundedBox({ width: thickness, height: arm, depth, radius, bevel, segments: 8 }),
    whiteGloss,
  );
  vertical.position.set(cornerX, cornerY - sy * (arm / 2), 0);

  g.add(horizontal, vertical);
  return g;
}

export default function build(THREE) {
  const root = group("moldings-icon");

  // Rotated cube: three faces visible from the front (+Z) camera.
  const cube = group("cube");
  const body = mesh(
    "cube-body",
    roundedBox({ width: CUBE, height: CUBE, depth: CUBE, radius: 0.1, bevel: 0.03, segments: 8 }),
    blackGloss,
  );
  cube.add(body);

  const faces = [
    ["M-front", [0, 0, LETTER_OFFSET], [0, 0, 0]],
    ["M-back", [0, 0, -LETTER_OFFSET], [0, Math.PI, 0]],
    ["M-right", [LETTER_OFFSET, 0, 0], [0, Math.PI / 2, 0]],
    ["M-left", [-LETTER_OFFSET, 0, 0], [0, -Math.PI / 2, 0]],
    ["M-top", [0, LETTER_OFFSET, 0], [-Math.PI / 2, 0, 0]],
    ["M-bottom", [0, -LETTER_OFFSET, 0], [Math.PI / 2, 0, 0]],
  ];
  for (const [name, position, rotation] of faces) {
    cube.add(faceLetter(name, position, rotation));
  }
  cube.rotation.set(0.43, -0.6, 0.03);
  root.add(cube);

  // Corner-bracket frame around the cube (white, like the letters).
  const frame = group("frame");
  frame.add(
    cornerBracket("frame-tl", -1, 1, -0.98, 0.93),
    cornerBracket("frame-tr", 1, 1, 0.98, 0.93),
    cornerBracket("frame-bl", -1, -1, -0.98, -0.93),
    cornerBracket("frame-br", 1, -1, 0.98, -0.93),
  );
  root.add(frame);

  centerOn(root, { x: 0, z: 0 });
  return root;
}
