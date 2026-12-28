import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Group, Mesh, TextureLoader, SRGBColorSpace, type DirectionalLight, type PointLight, PCFShadowMap } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { animateTissue, createHeartMaterial, createVesselMaterial } from './heartMaterial';
import { buildReliefs } from './handPose';
import { ContactLight, Motes } from './Atmosphere';
import { beatAt, CONTACT, HOLD, reach, revealHands, smoothstep, turn } from './slides';

interface SceneProps {
  progress: MutableRefObject<number>;
  onReady: (slide: number) => void;
}

function setupLoader(loader: GLTFLoader) {
  loader.setMeshoptDecoder(MeshoptDecoder);
}

// Fetch the textures alongside the meshes instead of waiting for the geometry
// Suspense boundary to resolve before starting each request.
const plate = '/entrance/reaching.webp';
const tissueMap = '/entrance/heart-tissue.png';
useLoader.preload(TextureLoader, tissueMap);
useLoader.preload(TextureLoader, plate);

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
    const pulse = { value: 0 };
    heart.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const material = node.name === 'Coronaries' ? arteries : node.name === 'Veins' ? veins : muscle;
      animateTissue(node, material, pulse);
      node.material = material;
      node.castShadow = node.receiveShadow = true;
    });
    return { heart, muscle, arteries, veins, pulse };
  }, [scene, tissue]);
  useEffect(() => () => {
    model.muscle.dispose();
    model.arteries.dispose();
    model.veins.dispose();
  }, [model]);

  useFrame(({ size }) => {
    const group = root.current!;
    const p = progress.current;
    const t = performance.now() / 1000;
    const appear = 1 - smoothstep(0.43, 0.815, p);
    group.visible = appear > 0.002;
    if (!group.visible) return;
    if (!ready.current) {
      ready.current = true;
      onReady(0);
    }
    const mobile = size.width <= size.height * 0.98;
    const scale = Math.min(size.width * (mobile ? 0.38 : 0.228), size.height * (mobile ? 0.202 : 0.276));
    const beat = beatAt(t);
    const rotation = turn(p);
    const orbit = Math.sin(rotation * Math.PI);
    const radius = scale * appear;
    group.position.set(-0.09 * scale * orbit,
      size.height * (mobile ? 0.006 : 0.048) * appear + scale * (0.018 * Math.sin(t * 0.94) + orbit * 0.08),
      scale * (0.14 + orbit * 0.95));
    group.rotation.set(0.14 + Math.sin(t * 0.63) * 0.05 + orbit * 0.37,
      0.075 - rotation * 6.28 + 0.14 * Math.sin(t * 0.52),
      -0.1 + orbit * 0.38 + 0.03 * Math.sin(t * 0.71));
    group.scale.setScalar(radius * (1 + 0.047 * beat));
    model.pulse.value = beat;
    model.arteries.emissiveIntensity = 0.15 + beat * 0.81;
    model.muscle.emissive.setRGB(0.078 * beat, 0.006 * beat, 0.002 * beat);
  });
  return <group ref={root}><primitive object={model.heart} /></group>;
}

function handScale(width: number, height: number) {
  const portrait = width <= height * 0.98;
  return Math.max(width * 0.18, Math.min(width * (portrait ? 0.368 : 0.211), height * 0.322));
}

function Hands({ progress, onReady }: SceneProps) {
  const texture = useLoader(TextureLoader, plate);
  const root = useRef<Group>(null);
  const ready = useRef(false);
  const reliefs = useMemo(() => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return buildReliefs(texture);
  }, [texture]);
  useEffect(() => () => reliefs.forEach(geo => geo.dispose()), [reliefs]);
  useFrame(({ clock, size }) => {
    const group = root.current!;
    const t = clock.elapsedTime;
    const p = progress.current;
    const enter = revealHands(p);
    const close = reach(p);
    group.visible = enter > 0.001;
    if (!group.visible) return;
    if (!ready.current) {
      ready.current = true;
      onReady(1);
    }
    const mobile = size.width <= size.height * 0.98;
    const scale = size.width / 1380 * (mobile ? 1.58 : 1);
    group.scale.setScalar(scale);
    group.rotation.z = (mobile ? 0.27 : 0.023) + 0.045 * close - 0.16 * (1 - enter);
    group.children.forEach((mesh, i) => {
      const side = i ? 1 : -1;
      const breath = Math.sin(t * 0.77 + i * 0.5);
      const gap = (mobile ? 41 : 35) * (1 - close);
      const away = (1 - enter) * size.width * 0.58 / scale;
      mesh.position.set(side * (away + gap * (1 + 0.037 * breath)),
        side * (gap * (0.19 + 0.065 * breath) + away * 0.12), -away * 0.4);
      mesh.rotation.set(0.017 * breath + 0.09 * (1 - enter),
        side * (0.033 + 0.085 * (1 - close) + 0.24 * (1 - enter)),
        (i ? 0.034 : 0.06) + 0.012 * breath - 0.061 * close, 'ZXY');
    });
  });
  return (
    <group ref={root}>
      {reliefs.map(geo => <mesh key={geo.uuid} geometry={geo}>
        <meshStandardMaterial map={texture} transparent alphaTest={0.02} roughness={0.92}
          color="#fff8f4" emissiveMap={texture} emissive="#938697" emissiveIntensity={0.68} />
      </mesh>)}
    </group>
  );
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
    if (window.elapsed > 1.9) setDpr(Math.max(1, viewport.dpr - 0.25));
    window.elapsed = 0;
    window.frames = 0;
  });
  return null;
}

function Studio({ progress }: Pick<SceneProps, 'progress'>) {
  const key = useRef<DirectionalLight>(null);
  const glow = useRef<PointLight>(null);
  const start = useRef(-1);
  useFrame(({ size, camera, clock }) => {
    const p = progress.current;
    const t = clock.elapsedTime;
    const enter = revealHands(p);
    if (p < CONTACT) start.current = -1;
    else if (start.current < 0) start.current = t;
    const flash = start.current < 0 ? 0 : Math.exp(-(t - start.current) * 4.1);
    const scale = handScale(size.width, size.height);
    const dolly = Math.sin(turn(p) * Math.PI);
    const beat = beatAt(performance.now() / 1000);
    const zoom = 1 + 0.094 * dolly + 0.09 * reach(p) + 0.24 * smoothstep(HOLD, 2, p);
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
    camera.position.set(136 * dolly, 54 * dolly - 46 * enter, 2000);
    camera.lookAt(0, 0, 0);
    const sun = key.current!;
    sun.position.set(-2.1 + 2.7 * dolly, 3.7, 1.75).multiplyScalar(scale);
    const shadow = sun.shadow.camera;
    if (shadow.right !== 1.56 * scale) {
      shadow.right = shadow.top = 1.56 * scale;
      shadow.left = shadow.bottom = -shadow.right;
      shadow.far = 8 * scale;
      sun.shadow.normalBias = 0.005 * scale;
      shadow.updateProjectionMatrix();
    }
    glow.current!.position.set(0, 0, scale * (1.22 - 1.075 * enter));
    glow.current!.intensity = scale * scale * (
      (1 - enter) * (0.15 + 0.55 * beat + 0.48 * dolly) +
      enter * (0.019 + 0.023 * reach(p) + 0.056 * flash));
  });
  return (
    <>
      <hemisphereLight args={['#e9f3ff', '#c194a4', 1.2]} />
      <directionalLight ref={key} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.00018} shadow-radius={3} color="#ffe5cc" intensity={2.13} />
      <directionalLight position={[4, 1, 3]} color="#c1d8ff" intensity={0.8} />
      <directionalLight position={[-4, 2, -3]} color="#ffd58e" intensity={3.3} />
      <directionalLight position={[2, 3, -4]} color="#ffcc89" intensity={4.6} />
      <pointLight ref={glow} color="#ffb365" intensity={0} />
    </>
  );
}

// Idle motion can run at film cadence on a phone. Gestures still get one
// render per display frame, and a hidden document schedules no new frames.
function FrameBudget({ progress }: Pick<SceneProps, 'progress'>) {
  const invalidate = useThree(state => state.invalidate);
  useEffect(() => {
    const coarse = window.matchMedia('(pointer: coarse), (max-width: 760px)');
    let frame = 0;
    let last = 0;
    let previous = progress.current;
    let activeUntil = 0;
    function tick(now: number) {
      if (document.hidden) return;
      if (progress.current !== previous) {
        previous = progress.current;
        activeUntil = now + 420;
      }
      const fps = now < activeUntil ? 60 : coarse.matches ? 30 : 48;
      if (now - last >= 1000 / fps - 1) {
        last = now;
        invalidate();
      }
      frame = requestAnimationFrame(tick);
    }
    function resume() {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(tick);
    }
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [invalidate, progress]);
  return null;
}

export default function EntranceScene(props: SceneProps) {
  return (
    <Canvas
      frameloop="demand"
      shadows={{ type: PCFShadowMap }}
      orthographic
      camera={{ position: [0, 0, 2000], near: 1, far: 4000, zoom: 1 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'default' }}
      dpr={[1, window.matchMedia('(pointer: coarse)').matches ? 1.35 : 1.6]}
    >
      <FrameBudget progress={props.progress} />
      <ResolutionBudget />
      <Studio progress={props.progress} />
      <Motes progress={props.progress} />
      <ContactLight progress={props.progress} />
      <Suspense fallback={null}><Heart {...props} /></Suspense>
      <Suspense fallback={null}><Hands {...props} /></Suspense>
    </Canvas>
  );
}
