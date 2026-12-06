// Coordinates are in model metres. The avenue runs west to east along X.
import * as T from "three";

const smooth = (a, b, t) => T.MathUtils.smoothstep(t, a, b);
const mix = T.MathUtils.lerp;

export function createFilm(canvas) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(1152, 576, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new T.Scene();
  renderer.setClearColor(0x000000, 0);
  scene.fog = new T.FogExp2(0x101920, 0.005);
  const camera = new T.PerspectiveCamera(32, 2, 0.1, 300);
  scene.add(new T.HemisphereLight(0xe3f5ff, 0x7d7d70, 1.65));
  const sun = new T.DirectionalLight(0xffe2bd, 3.15);
  sun.position.set(-23, 40, 18);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -49,
    right: 49,
    top: 33,
    bottom: -33,
    near: 0.5,
    far: 115,
  });
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  const cube = new T.BoxGeometry();
  const cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 12);
  const crown = new T.IcosahedronGeometry(0.64, 0);
  const paint = new Map();
  function material(hex) {
    if (!paint.has(hex))
      paint.set(
        hex,
        new T.MeshStandardMaterial({
          color: hex,
          roughness: 0.85,
          flatShading: true,
        }),
      );
    return paint.get(hex);
  }
  const batches = new Map();
  const pose = new T.Object3D();
  function part(geo, color, x, y, z, w, h, d, ry = 0) {
    const key = geo.uuid + color;
    if (!batches.has(key)) batches.set(key, { geo, color, matrices: [] });
    pose.position.set(x, y, z);
    pose.rotation.set(0, ry, 0);
    pose.scale.set(w, h, d);
    pose.updateMatrix();
    batches.get(key).matrices.push(pose.matrix.clone());
  }
  function box(color, x, y, z, w, h, d) {
    part(cube, color, x, y, z, w, h, d);
  }
  const base = 0x38474b,
    road = 0x394349,
    curb = 0xafb5aa,
    ivory = 0xe3dfca,
    brass = 0xb6a481;
  box(0x182327, 0, -1.3, 0, 77, 1.6, 30);
  box(base, 0, -0.5, 0, 77, 0.65, 30);
  box(road, 0, -0.11, 0, 77, 0.18, 29.8);
  const blocks = [
    [-38, -14],
    [-7, 7],
    [14, 38],
  ];
  for (const [l, r] of blocks) {
    for (const side of [-1, 1]) {
      const mid = (l + r) / 2,
        z = side * 9.75;
      box(curb, mid, 0.07, z, r - l, 0.28, 10.4);
      box(0x858f85, mid, 0.215, z, r - l - 0.45, 0.05, 10);
      for (let x = l + 2; x < r - 1; x += 4.2) {
        box(ivory, x, 0.023, 0.12, 1.8, 0.04, 0.11);
        box(ivory, x, 0.023, -2.2, 1.35, 0.04, 0.085);
      }
      for (let x = l + 1.8; x < r - 1; x += 4.5) {
        part(cylinder, 0x61584b, x, 0.85, side * 5.6, 0.22, 1.6, 0.22);
        part(crown, 0x62887b, x, 2.2, side * 5.6, 1.75, 2.35, 1.5, x);
        part(crown, 0x739484, x + 0.28, 2.85, side * 5.6, 1.15, 1.3, 1.15, x);
      }
      // Keep the foreground central block open as a pocket park.
      if (side === 1 && mid === 0) {
        box(0x769081, 0, 0.25, 10, 11, 0.1, 5);
        for (const x of [-3, 1, 4]) box(brass, x, 0.65, 10, 1.6, 0.25, 0.55);
        continue;
      }
      const count = r - l > 17 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const width = (r - l - 2) / count - 1.1,
          x = l + 1 + ((i + 0.5) * (r - l - 2)) / count;
        const h =
          side > 0 ? 2.3 + (i % 2) * 0.85 : 4.4 + ((i * 7 + Math.abs(l)) % 6);
        const depth = 4.7,
          zBuilding = side * 10.8;
        const stone = [0xacb8b3, 0xc2bcaa, 0x899d9e][
          (i + (side > 0 ? 1 : 0)) % 3
        ];
        box(stone, x, h / 2 + 0.23, zBuilding, width, h, depth);
        for (let y = 1.15; y < h - 0.35; y += 1.55) {
          box(
            0x50666a,
            x,
            y,
            zBuilding - side * 2.36,
            width - 0.45,
            0.72,
            0.08,
          );
          for (let dx = -width / 2 + 0.75; dx < width / 2; dx += 1.22)
            box(stone, x + dx, y, zBuilding - side * 2.42, 0.15, 0.8, 0.12);
        }
        box(ivory, x, h + 0.28, zBuilding, width + 0.26, 0.22, depth + 0.25);
        box(0x94a4a1, x + 0.35, h + 0.73, zBuilding, width * 0.48, 0.7, 2);
        part(cylinder, base, x - 1, h + 0.68, zBuilding + 0.7, 0.72, 0.6, 0.72);
      }
    }
  }
  for (const x of [-10.5, 10.5]) {
    for (const edge of [-1, 1])
      for (let z = -3.7; z <= 4; z += 0.88)
        box(ivory, x + edge * 3.8, 0.035, z, 1.25, 0.04, 0.48);
    box(ivory, x - 5, 0.04, 2.3, 0.18, 0.055, 3.7);
  }
  // Brass survey marks set the scale along the cut edge of the model.
  for (let i = -37; i <= 37; i++)
    box(brass, i, -0.65, 15.02, 0.06, i % 5 === 0 ? 0.45 : 0.2, 0.035);
  for (const x of [-10.5, 10.5]) {
    part(cylinder, 0x465456, x, 2.5, 4.8, 0.22, 4.7, 0.22);
    box(base, x, 4.74, 2.65, 0.19, 0.19, 4.35);
    box(0x263338, x, 4.42, 1, 0.67, 1.18, 0.49);
  }
  for (const { geo, color, matrices } of batches.values()) {
    const group = new T.InstancedMesh(geo, material(color), matrices.length);
    matrices.forEach((m, i) => group.setMatrixAt(i, m));
    group.castShadow = true;
    group.receiveShadow = true;
    scene.add(group);
  }
  const wirePositions = [];
  const edges = new T.EdgesGeometry(cube).attributes.position;
  const vertex = new T.Vector3();
  for (const { geo, matrices } of batches.values())
    if (geo === cube)
      for (const m of matrices) {
        for (let j = 0; j < edges.count; j++) {
          vertex.fromBufferAttribute(edges, j).applyMatrix4(m);
          wirePositions.push(vertex.x, vertex.y + 0.015, vertex.z);
        }
      }
  const wireGeometry = new T.BufferGeometry();
  wireGeometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(wirePositions, 3),
  );
  const wireMat = new T.LineBasicMaterial({
    color: 0x70dfcf,
    transparent: true,
    depthWrite: false,
  });
  const wire = new T.LineSegments(wireGeometry, wireMat);
  scene.add(wire);
  function mesh(parent, g, m, x, y, z, w, h, d) {
    const obj = new T.Mesh(g, m);
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.castShadow = true;
    parent.add(obj);
    return obj;
  }
  const lamps = [-10.5, 10.5].map((x) => {
    const mat = new T.MeshBasicMaterial();
    mesh(scene, crown, mat, x - 0.34, 4.48, 1, 0.29, 0.49, 0.42);
    mesh(scene, crown, mat, x, 4.48, 1.25, 0.35, 0.49, 0.13);
    return mat;
  });
  // Trapezoidal greenhouse, sloped glass, wheel arches suggested by four separate tires.
  const cabinShape = new T.Shape();
  cabinShape.moveTo(-0.75, 0);
  cabinShape.lineTo(-0.48, 0.44);
  cabinShape.lineTo(0.32, 0.44);
  cabinShape.lineTo(0.76, 0);
  cabinShape.closePath();
  const cabin = new T.ExtrudeGeometry(cabinShape, {
    depth: 0.84,
    bevelEnabled: false,
  });
  const colors = [0x38b8a7, 0xe0ceab, 0x8dabb7, 0xdfded1, 0x667e8d, 0xc69c6f];
  const cars = Array.from({ length: 12 }, (_, i) => {
    const car = new T.Group();
    scene.add(car);
    const body = material(colors[i % colors.length]);
    mesh(car, cube, body, 0, 0.39, 0, 2.36, 0.45, 1.06);
    mesh(car, cabin, material(0x304950), -0.04, 0.61, -0.42, 1, 1, 1);
    mesh(car, cube, body, -0.12, 1.055, 0, 0.82, 0.065, 0.87);
    for (const dx of [-0.74, 0.74])
      for (const dz of [-0.53, 0.53]) {
        const wheel = mesh(
          car,
          cylinder,
          material(0x202729),
          dx,
          0.26,
          dz,
          0.49,
          0.13,
          0.49,
        );
        wheel.rotation.x = Math.PI / 2;
        const hub = mesh(
          car,
          cylinder,
          material(0x9aa6a5),
          dx,
          0.26,
          dz * 1.12,
          0.23,
          0.04,
          0.23,
        );
        hub.rotation.x = Math.PI / 2;
      }
    for (const dz of [-0.36, 0.36])
      mesh(car, cube, material(ivory), 1.19, 0.42, dz, 0.05, 0.12, 0.25);
    return car;
  });
  const cameraTarget = new T.Vector3(),
    eye = new T.Vector3();
  function shot(from, to, aim, end, u) {
    eye.fromArray(from).lerp(new T.Vector3(...to), u);
    cameraTarget.fromArray(aim).lerp(new T.Vector3(...end), u);
    camera.position.copy(eye);
    camera.lookAt(cameraTarget);
  }
  return function draw(t) {
    const opening = t < 2,
      jam = t >= 2 && t < 5,
      rewind = t >= 5 && t < 8;
    const construction = opening
      ? 1 - smooth(0.25, 1.65, t)
      : rewind
        ? 0.78 * smooth(5.35, 6.8, t)
        : 1 - smooth(8, 8.85, t);
    const wireAmount = jam ? 0 : construction;
    wireMat.opacity = wireAmount * 0.88;
    wire.visible = wireAmount > 0.001;
    for (const { color } of batches.values())
      material(color)
        .color.setHex(color)
        .lerp(new T.Color(0x16262c), wireAmount * 0.93);
    lamps[0].color.setHex(0x48ebbc);
    lamps[1].color.setHex(jam || rewind ? 0xff453e : 0x48ebbc);
    cars.forEach((car, i) => {
      const start = -14 - i * 2.95,
        atGreen = start + 10;
      const stopped = i < 4 ? 44 + (3 - i) * 3 : 8 - (i - 4) * 2.94;
      const end = i < 11 ? 42 + (10 - i) * 2.95 : 7.8;
      const x = opening
        ? mix(start, atGreen, smooth(0.15, 1.9, t))
        : jam
          ? mix(atGreen, stopped, smooth(2, 4.48, t))
          : rewind
            ? mix(stopped, atGreen, smooth(5.28, 7.48, t))
            : mix(atGreen, end, smooth(8.1, 11.64, t));
      car.position.set(x, 0.03, 1.65);
      car.visible = x <= 38 && x >= -38;
    });
    if (opening)
      shot(
        [-39, 38, 47],
        [-30, 31, 38],
        [-4, 1, 0],
        [-4, 1, 0],
        smooth(0, 2, t),
      );
    else if (jam)
      shot(
        [-13, 16, 24],
        [-13, 20, 31],
        [3, 1.4, 1],
        [0, 1, 1],
        smooth(2, 4.8, t),
      );
    else if (rewind)
      shot(
        [-13, 20, 31],
        [-23, 43, 29],
        [0, 1, 1],
        [-5, 0, 0],
        smooth(5, 7.7, t),
      );
    else
      shot(
        [-24, 20, 30],
        [-6, 24, 38],
        [-3, 1, 0],
        [8, 1, 0],
        smooth(8, 11.8, t),
      );
    renderer.render(scene, camera);
  };
}
