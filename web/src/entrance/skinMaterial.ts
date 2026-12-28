import { MeshPhysicalMaterial, SRGBColorSpace, Vector2, type Texture } from 'three';

export function createSkinMaterial(albedo: Texture, normal: Texture, palm: boolean) {
  albedo.colorSpace = SRGBColorSpace;
  albedo.flipY = normal.flipY = false;
  albedo.anisotropy = normal.anisotropy = 4;
  const material = new MeshPhysicalMaterial({
    map: albedo, normalMap: normal, vertexColors: true,
    normalScale: new Vector2(0.55, 0.55),
    color: palm ? '#fff0e9' : '#ffdbe3',
    roughness: 0.49, specularIntensity: 0.48, ior: 1.4,
    sheen: 0.48, sheenColor: '#ffc2d9', sheenRoughness: 0.7,
  });
  material.onBeforeCompile = (shader) => {
    // A warm, light-scattering edge where the fingers meet the sky.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.2);
      totalEmissiveRadiance += rim * mix(vec3(0.18, 0.05, 0.14), vec3(0.64, 0.25, 0.29), 0.5 + normal.y * 0.5);`,
    );
  };
  return material;
}
