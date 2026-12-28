// Local workspace only. The protected build substitutes a procedural mesh.
import { useLoader } from '@react-three/fiber';
import { TextureLoader } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const tissueMap = '/entrance/heart-tissue.png';
useLoader.preload(TextureLoader, tissueMap);
function setupLoader(loader: GLTFLoader) {
  loader.setMeshoptDecoder(MeshoptDecoder);
}
export function useHeartSource() {
  const { scene } = useLoader(GLTFLoader, '/entrance/heart.glb', setupLoader);
  return { scene, tissue: useLoader(TextureLoader, tissueMap) };
}
