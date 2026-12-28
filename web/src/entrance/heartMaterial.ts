import { MeshPhysicalMaterial, RepeatWrapping, Vector3, type Mesh, type Texture } from 'three';

// The sculpt has baked crevice shading, but no UVs. Sample in local space so
// the fine muscle fibres stay fixed to the surface through the whole turn.
export function createHeartMaterial(tissue: Texture) {
  tissue.wrapS = tissue.wrapT = RepeatWrapping;
  const material = new MeshPhysicalMaterial({
    color: '#b92b43', vertexColors: true, roughness: 0.445,
    clearcoat: 0.32, clearcoatRoughness: 0.24, specularIntensity: 0.78,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTissue = { value: tissue };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLocal; varying vec3 vAxis;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLocal = position; vAxis = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vLocal; varying vec3 vAxis;
        uniform sampler2D uTissue;
        float fibres(vec3 point) {
          vec3 w = pow(abs(normalize(vAxis)), vec3(4.0));
          w /= max(dot(w, vec3(1.0)), 0.001);
          return dot(w, vec3(texture2D(uTissue, point.yz).r,
                             texture2D(uTissue, point.zx).r,
                             texture2D(uTissue, point.xy).r));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float grain = fibres(vLocal * 1.25);
        float striation = fibres(vLocal * vec3(3.4, 1.8, 2.1) + 0.45);
        float relief = 0.62 * grain + 0.38 * striation;
        diffuseColor.rgb *= mix(vec3(0.32, 0.24, 0.49), vec3(1.42, 1.57, 1.1), relief);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 0.72, 1.38), smoothstep(0.12, 0.76, vLocal.y));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Screen-space derivatives give the small ridges a soft specular response.
        vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition);
        vec3 r1 = cross(dp2, normal), r2 = cross(normal, dp1);
        float det = dot(dp1, r1);
        vec3 grad = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);
        normal = normalize(max(abs(det), 1e-8) * normal - 0.012 * grad);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
        totalEmissiveRadiance += edge * mix(vec3(0.33, 0.08, 0.18), vec3(1.0, 0.52, 0.31), normal.y * .5 + .5);
        totalEmissiveRadiance += diffuseColor.rgb * 0.13;`);
  };
  return material;
}

export function createVesselMaterial(artery: boolean) {
  return new MeshPhysicalMaterial({
    color: artery ? '#e87568' : '#814673', vertexColors: true,
    emissive: artery ? '#ff7652' : '#ae4985',
    emissiveIntensity: artery ? 0.26 : 0.13,
    roughness: 0.32, clearcoat: 0.32, clearcoatRoughness: 0.25,
  });
}

// Work in the original sculpt's coordinates across all three quantized meshes.
// The apex twists and the ventricular walls contract while the vessel roots stay anchored.
export function animateTissue(mesh: Mesh, material: MeshPhysicalMaterial, pulse: { value: number }) {
  const prepare = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    prepare.call(this, shader, renderer);
    shader.uniforms.uPulse = pulse;
    shader.uniforms.uOrigin = { value: new Vector3().copy(mesh.position) };
    shader.uniforms.uScale = { value: mesh.scale.x };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uPulse, uScale;
        uniform vec3 uOrigin;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 body = position * uScale + uOrigin;
        float flex = (1.0 - smoothstep(-0.74, 0.68, body.y)) * uPulse;
        float angle = 0.112 * flex;
        mat2 twist = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
        body.xz = twist * body.xz * (1.0 - 0.074 * flex);
        body.y += 0.093 * flex;
        transformed = (body - uOrigin) / uScale;`);
  };
  material.customProgramCacheKey = () => mesh.name;
}
