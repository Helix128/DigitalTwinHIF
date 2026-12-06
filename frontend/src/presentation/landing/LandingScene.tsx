import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import flowNetwork from "./flow-network.svg?raw";
import { anchors, base, blocks, cameraPose, deck, decisions, proposal, selectedArea, streets, trace } from "./flow-geometry.js";

export type LandingStep = "definir" | "comparar" | "rastrear" | "decidir";

type SceneState = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  host: HTMLDivElement;
  groups: Record<LandingStep, THREE.Group>;
  frame: number;
  renderStep?: (step: LandingStep, animate: boolean) => void;
  dispose: () => void;
};

function color(host: HTMLElement, token: string, fallback: string) {
  return getComputedStyle(host).getPropertyValue(token).trim() || fallback;
}

function point([x, z]: readonly number[], y = 0.09) {
  return new THREE.Vector3(x, y, z);
}

function polyline(points: readonly (readonly number[])[], material: THREE.Material, y = 0.1, radius = 0.025) {
  const path = new THREE.CatmullRomCurve3(points.map(([x, z]) => point([x, z], y)), false, "catmullrom", 0.12);
  return new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(24, points.length * 9), radius, 5, false), material);
}

function dashedLine(points: readonly (readonly number[])[], material: THREE.Material, y = 0.12) {
  const path = new THREE.CatmullRomCurve3(points.map(([x, z]) => point([x, z], y)), false, "catmullrom", 0.12);
  const length = path.getLength();
  const group = new THREE.Group();
  for (let offset = 0; offset < length; offset += 0.34) {
    const start = path.getPointAt(offset / length);
    const end = path.getPointAt(Math.min(1, (offset + 0.21) / length));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(start, end), 1, 0.025, 5, false), material));
  }
  return group;
}

function ring(radius: number, material: THREE.Material, position: readonly number[], tube = 0.018) {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 32), material);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(position[0], position[1], position[2]);
  return mesh;
}

function addPin(group: THREE.Group, position: readonly number[], material: THREE.Material) {
  group.add(ring(0.17, material, [position[0], 0.14, position[1]], 0.022));
  group.add(ring(0.27, material, [position[0], 0.13, position[1]], 0.012));
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.22, 8), material);
  pin.position.set(position[0], 0.28, position[1]);
  group.add(pin);
}

function makeScene(host: HTMLDivElement, canvas: HTMLCanvasElement): SceneState | null {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: "low-power" });
  if (!gl) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 80);
  camera.up.set(0, 1, 0);
  camera.position.set(...cameraPose.position);
  camera.lookAt(...cameraPose.target);

  const boardMaterial = new THREE.MeshStandardMaterial({ color: color(host, "--surface-sunken", "#0F0F13"), roughness: 0.92 });
  const roadMaterial = new THREE.MeshStandardMaterial({ color: color(host, "--surface-hover", "#1B1B21"), roughness: 0.86 });
  const edgeMaterial = new THREE.LineBasicMaterial({ color: color(host, "--border-strong", "#3F3F46"), transparent: true, opacity: 0.65 });
  const landmarkMaterial = new THREE.MeshStandardMaterial({ color: color(host, "--border-strong", "#3F3F46"), roughness: 0.76 });

  scene.add(new THREE.HemisphereLight(0xdce8f5, 0x343a44, 2.15));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(-3, 8, 5);
  scene.add(key);

  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(deck.width, deck.thickness, deck.depth), boardMaterial);
  deckMesh.position.y = -deck.thickness / 2;
  scene.add(deckMesh);
  scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(deckMesh.geometry), edgeMaterial));

  const roadGroup = new THREE.Group();
  for (const street of streets) roadGroup.add(polyline(street.points, roadMaterial, 0.035, street.width / 2));
  scene.add(roadGroup);

  const lowBuildings: number[][] = [];
  const tallBuildings: number[][] = [];
  for (const block of blocks) (block[3] > 0.8 ? tallBuildings : lowBuildings).push(block);
  const addBuildings = (items: number[][], material: THREE.Material) => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const meshes = new THREE.InstancedMesh(geometry, material, items.length);
    const transform = new THREE.Object3D();
    items.forEach(([x, z, width, height, depth, yaw], index) => {
      transform.position.set(x, height / 2, z);
      transform.scale.set(width, height, depth);
      transform.rotation.y = yaw;
      transform.updateMatrix();
      meshes.setMatrixAt(index, transform.matrix);
    });
    scene.add(meshes);
  };
  addBuildings(lowBuildings, landmarkMaterial);
  addBuildings(tallBuildings, new THREE.MeshStandardMaterial({ color: color(host, "--chart-base", "#94A3B8"), roughness: 0.78 }));

  const groups = Object.fromEntries(["definir", "comparar", "rastrear", "decidir"].map((step) => [step, new THREE.Group()])) as Record<LandingStep, THREE.Group>;
  Object.values(groups).forEach((group) => scene.add(group));

  const definingMaterial = new THREE.LineBasicMaterial({ color: color(host, "--accent", "#2DD4BF"), transparent: true, opacity: 0.9, linewidth: 1 });
  const perimeterPoints = selectedArea.map(([x, z]) => point([x, z], 0.08));
  perimeterPoints.push(perimeterPoints[0].clone());
  const perimeter = new THREE.Line(new THREE.BufferGeometry().setFromPoints(perimeterPoints), definingMaterial);
  groups.definir.add(perimeter);
  groups.definir.add(polyline([anchors.start, anchors.cross], definingMaterial, 0.105));

  const baseLine = new THREE.MeshStandardMaterial({ color: color(host, "--chart-base", "#94A3B8"), transparent: true, opacity: 0.9, roughness: 0.48 });
  const proposalLine = new THREE.MeshStandardMaterial({ color: color(host, "--accent", "#2DD4BF"), transparent: true, opacity: 0.92, roughness: 0.45 });
  groups.comparar.add(polyline(base, baseLine, 0.095));
  groups.comparar.add(dashedLine(proposal, proposalLine, 0.125));

  const traceMaterial = new THREE.MeshStandardMaterial({ color: color(host, "--accent", "#2DD4BF"), transparent: true, opacity: 0.95, roughness: 0.42 });
  groups.rastrear.add(polyline(trace, traceMaterial, 0.13));
  addPin(groups.rastrear, anchors.upstream, traceMaterial);

  const decisionMaterial = new THREE.MeshStandardMaterial({ color: color(host, "--accent", "#2DD4BF"), transparent: true, opacity: 0.95, roughness: 0.42 });
  for (const branch of decisions) groups.decidir.add(polyline(branch, decisionMaterial, 0.14));
  for (const terminal of [anchors.cost, anchors.evidence]) {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.07, 0.19), decisionMaterial);
    marker.position.set(terminal[0], 0.18, terminal[1]);
    groups.decidir.add(marker);
  }

  const anchorMaterial = new THREE.MeshStandardMaterial({ color: color(host, "--chart-base", "#94A3B8"), roughness: 0.45 });
  for (const name of ["start", "cross", "end"] as const) groups.comparar.add(ring(name === "cross" ? 0.28 : 0.11, anchorMaterial, [anchors[name][0], name === "cross" ? 0.17 : 0.13, anchors[name][1]], name === "cross" ? 0.025 : 0.015));

  const resize = () => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    const aspect = width / height;
    const mobileFrustumScale = Math.max(1.02, Math.min(1.24, 1.24 - (width - 320) * 0.003));
    const frustum = width < 700 ? cameraPose.frustum * mobileFrustumScale : cameraPose.frustum;
    camera.left = -frustum * aspect / 2;
    camera.right = frustum * aspect / 2;
    camera.top = frustum / 2;
    camera.bottom = -frustum / 2;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  return {
    renderer, scene, camera, host, groups, frame: 0,
    dispose: () => {
      observer.disconnect();
      renderer.dispose();
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.LineSegments) {
          geometries.add(object.geometry);
          const material = object.material;
          (Array.isArray(material) ? material : [material]).forEach((item) => materials.add(item));
        }
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}

function opacity(group: THREE.Group, value: number) {
  group.traverse((object) => {
    const material = (object as THREE.Mesh).material;
    if (!material) return;
    const materials = Array.isArray(material) ? material : [material];
    materials.forEach((item) => { item.transparent = true; item.opacity = value; item.depthWrite = value > 0.9; });
  });
}

function observeTheme(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

export default function LandingScene({ step }: { step: LandingStep }) {
  const theme = useSyncExternalStore(observeTheme, () => document.documentElement.dataset.theme);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SceneState | null>(null);
  const stepRef = useRef(step);
  const [webglReady, setWebglReady] = useState(false);
  stepRef.current = step;

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    let scene: SceneState | null = null;
    try { scene = makeScene(host, canvas); } catch { setWebglReady(false); }
    if (!scene) { setWebglReady(false); return; }
    sceneRef.current = scene;
    setWebglReady(true);

    const renderStep = (active: LandingStep, animate: boolean) => {
      const targets = Object.fromEntries(Object.keys(scene.groups).map((key) => [key, key === active ? 0.96 : 0.23])) as Record<LandingStep, number>;
      if (scene.frame) cancelAnimationFrame(scene.frame);
      const start = performance.now();
      const initial = Object.fromEntries(Object.entries(scene.groups).map(([key, group]) => [key, (group.userData.opacity as number | undefined) ?? 0.28])) as Record<LandingStep, number>;
      const draw = (progress: number) => {
        Object.entries(scene.groups).forEach(([key, group]) => {
          const value = initial[key as LandingStep] + (targets[key as LandingStep] - initial[key as LandingStep]) * progress;
          opacity(group, value);
          group.userData.opacity = value;
        });
        scene.renderer.render(scene.scene, scene.camera);
      };
      if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        draw(1);
        return;
      }
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 320);
        draw(t * t * (3 - 2 * t));
        if (t < 1) scene.frame = requestAnimationFrame(tick);
      };
      scene.frame = requestAnimationFrame(tick);
    };
    renderStep(stepRef.current, false);

    const handleLost = (event: Event) => {
      event.preventDefault();
      if (scene.frame) cancelAnimationFrame(scene.frame);
      setWebglReady(false);
    };
    canvas.addEventListener("webglcontextlost", handleLost);
    scene.renderStep = renderStep;
    return () => {
      canvas.removeEventListener("webglcontextlost", handleLost);
      if (scene.frame) cancelAnimationFrame(scene.frame);
      scene.dispose();
      sceneRef.current = null;
    };
  }, [theme]);

  useEffect(() => {
    sceneRef.current?.renderStep?.(step, true);
  }, [step]);

  return (
    <div className="landing-scene" ref={hostRef} data-step={step} aria-hidden="true">
      <canvas className="landing-webgl" ref={canvasRef} aria-hidden="true" />
      <div className="landing-scene-fallback" data-step={step} hidden={webglReady} dangerouslySetInnerHTML={{ __html: flowNetwork }} />
    </div>
  );
}
