import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Group, Mesh, TextureLoader, type PointLight } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createHeartMaterial, createVesselMaterial } from './heartMaterial';
import { createSkinMaterial } from './skinMaterial';
import { revealHands, smoothstep } from './slides';

interface SceneProps {
  progress: MutableRefObject<number>;
  onReady: (slide: number) => void;
}

function setupLoader(loader: GLTFLoader) {
  loader.setMeshoptDecoder(MeshoptDecoder);
}

// Fetch the textures alongside the meshes instead of waiting for the geometry
// Suspense boundary to resolve before starting each request.
const skinMaps = ['/entrance/hand3d/skin-albedo.png', '/entrance/hand3d/normal_map.png'];
const tissueMap = '/entrance/heart-tissue.png';
useLoader.preload(TextureLoader, tissueMap);
useLoader.preload(TextureLoader, skinMaps);

function handScale(width: number, height: number) {
  return width * (width <= height * 0.98 ? 0.325 : 0.208);
}

function beatAt(seconds: number) {
  const phase = (seconds * 1.03) % 1;
  const wave = (center: number, width: number) => Math.exp(-(((phase - center) / width) ** 2));
  return wave(0.21, 0.064) + 0.47 * wave(0.43, 0.083);
}

function Heart({ progress, onReady }: SceneProps) {
  const { scene } = useLoader(GLTFLoader, '/entrance/heart.glb', setupLoader);
  const tissue = useLoader(TextureLoader, tissueMap);
  const root = useRef<Group>(null);
  const ready = useRef(false);
  const model = useMemo(() => {
    const heart = scene.clone();
    const muscle = createHeartMaterial(tissue);
    const arteries = createVesselMaterial(true);
    const veins = createVesselMaterial(false);
    heart.traverse((node) => {
      if (node instanceof Mesh) {
        node.material = node.name === 'Coronaries' ? arteries : node.name === 'Veins' ? veins : muscle;
      }
    });
    return { heart, muscle, arteries, veins };
  }, [scene, tissue]);
  useEffect(() => () => {
    model.muscle.dispose();
    model.arteries.dispose();
    model.veins.dispose();
  }, [model]);

  useFrame(({ clock, size }) => {
    const group = root.current!;
    const p = progress.current;
    const t = clock.elapsedTime;
    const appear = 1 - smoothstep(0.48, 0.79, p);
    group.visible = appear > 0.005;
    if (!group.visible) return;
    if (!ready.current) {
      ready.current = true;
      onReady(0);
    }
    const mobile = size.width <= size.height * 0.98;
    const scale = Math.min(size.width * (mobile ? 0.34 : 0.2), size.height * (mobile ? 0.197 : 0.255));
    const beat = beatAt(t);
    const radius = scale * appear;
    group.position.y = size.height * (mobile ? 0.007 : 0.048) + scale * (0.02 * Math.sin(t * 0.94) + 0.18 * (1 - appear));
    group.rotation.set(0.16 + Math.sin(t * 0.63) * 0.047, 0.09 + Math.sin(t * 0.51) * 0.145 - p * 7.8, -0.055 + Math.sin(t * 0.71) * 0.035 + beat * 0.012);
    group.scale.set(radius * (1 + 0.034 * beat), radius * (1 - 0.012 * beat), radius * (1 + 0.044 * beat));
    model.arteries.emissiveIntensity = 0.26 + beat * 0.52;
  });

  return <group ref={root}><primitive object={model.heart} /></group>;
}

function Hands({ progress, onReady }: SceneProps) {
  const { scene } = useLoader(GLTFLoader, '/entrance/hands.glb', setupLoader);
  const [skin, normal] = useLoader(TextureLoader, skinMaps);
  const root = useRef<Group>(null);
  const ready = useRef(false);
  // Pivot each posed mesh about its fingertip, preserving glTF's quantization transform.
  const hands = useMemo(() => ['Reach', 'Offer'].map((name, index) => {
    const mesh = scene.getObjectByName(name)!.clone() as Mesh;
    mesh.material = createSkinMaterial(skin, normal, index === 1);
    const pivot = new Group();
    pivot.add(mesh);
    return { pivot, material: mesh.material };
  }), [scene, skin, normal]);
  useEffect(() => () => hands.forEach(({ material }) => material.dispose()), [hands]);

  useFrame(({ clock, size }) => {
    const group = root.current!;
    const t = clock.elapsedTime;
    const p = progress.current;
    const enter = revealHands(p);
    const away = 1 - enter + smoothstep(1.41, 2, p);
    group.visible = enter > 0.002;
    if (!group.visible) return;
    if (!ready.current) {
      ready.current = true;
      onReady(1);
    }
    const mobile = size.width <= size.height * 0.98;
    const scale = handScale(size.width, size.height);
    group.scale.setScalar(scale);
    group.position.y = size.height * 0.016;
    group.rotation.z = (mobile ? -0.25 : 0.064) - 0.16 * smoothstep(1, 1.88, p);
    hands.forEach(({ pivot }, i) => {
      const side = i === 0 ? -1 : 1;
      const breath = Math.sin(t * 0.92 + i * 0.49);
      pivot.position.set(side * (away * 2.95 + breath * 0.019), -side * (0.018 * breath + away * 0.2), 0);
      pivot.rotation.set(0.04 * Math.sin(t * 0.7 + i) + away * 0.26, side * 0.055 * breath, 0.035 * Math.sin(t * 0.8 + i) - away * 0.12);
    });
  });
  return <group ref={root}>{hands.map(({ pivot }) => <primitive key={pivot.uuid} object={pivot} />)}</group>;
}

// Keep edge antialiasing, but spend fewer pixels on devices that struggle
// to present a frame. Average a full window so loading spikes don't count.
function ResolutionBudget() {
  const sample = useRef({ frames: 0, elapsed: 0 });
  useFrame(({ viewport, setDpr }, delta) => {
    if (viewport.dpr <= 1 || delta > 0.25) return;
    const window = sample.current;
    window.elapsed += delta;
    if (++window.frames < 45) return;
    if (window.elapsed > 1.35) setDpr(Math.max(1, viewport.dpr - 0.25));
    window.elapsed = 0;
    window.frames = 0;
  });
  return null;
}

function Lights({ progress }: Pick<SceneProps, 'progress'>) {
  const glow = useRef<PointLight>(null);
  useFrame(({ size, clock }) => {
    const intensity = revealHands(progress.current);
    const scale = handScale(size.width, size.height);
    glow.current!.position.set(0, size.height * 0.016, scale * 0.115);
    glow.current!.intensity = scale * scale * intensity * (0.155 + 0.021 * Math.sin(clock.elapsedTime * 1.4));
  });
  return (
    <>
      <hemisphereLight args={['#ffeaf4', '#b391ef', 1.12]} />
      <directionalLight position={[-3, 5, 4]} color="#ffe3ce" intensity={2.17} />
      <directionalLight position={[4, 1, 2]} color="#e0bcff" intensity={0.98} />
      <directionalLight position={[-4, 2, -2]} color="#b4c8ff" intensity={4.0} />
      <directionalLight position={[2, 3, -3]} color="#ffa4c1" intensity={4.5} />
      <pointLight ref={glow} color="#ffc5ac" intensity={0} />
    </>
  );
}

export default function EntranceScene(props: SceneProps) {
  return (
    <Canvas
      orthographic
      camera={{ position: [0, 0, 2000], near: 1, far: 4000, zoom: 1 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      dpr={[1, 1.6]}
    >
      <ResolutionBudget />
      <Lights progress={props.progress} />
      <Suspense fallback={null}><Heart {...props} /></Suspense>
      <Suspense fallback={null}><Hands {...props} /></Suspense>
    </Canvas>
  );
}
