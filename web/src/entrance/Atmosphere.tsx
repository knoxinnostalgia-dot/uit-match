import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type MutableRefObject } from 'react';
import { AdditiveBlending, Color, Mesh, Vector2 } from 'three';
import { beatPeriod, CONTACT, revealHands, smoothstep } from './slides';

type Playhead = { progress: MutableRefObject<number> };

// The ring is a thin edge of scattered light, not a full-screen postprocess pass.
const glowFragment = `
  varying vec2 v;
  uniform vec3 tint;
  uniform float age, energy, star;
  void main(){
    float d = length(v);
    float wave = exp(-abs(d - mix(.09,.97,age))*92.) * (1.-age) * smoothstep(0.,.09,age);
    float halo = exp(-d*4.4) * .8 + exp(-d*11.) * .47;
    vec2 q = abs(v);
    float flare = exp(-q.x*5.-q.y*198.) + .48*exp(-q.y*16.-q.x*220.);
    float light = halo + .48*wave + star * (flare + 2.5*exp(-d*42.));
    gl_FragColor = vec4(tint, energy*light*(1.-smoothstep(.78,1.,d)));
  }
`;

export function Aura({ progress, heart = false }: Playhead & { heart?: boolean }) {
  const ref = useRef<Mesh>(null);
  const began = useRef(-1);
  const uniforms = useMemo(() => ({
    tint: { value: new Color(heart ? '#ff7359' : '#ffbb63') },
    age: { value: 0 }, energy: { value: 0 }, star: { value: heart ? 0 : 1 },
  }), [heart]);

  useFrame(({ size }) => {
    const t = performance.now() / 1000;
    const p = progress.current;
    if (heart) {
      const age = ((t) / beatPeriod + 0.79) % 1;
      uniforms.age.value = age;
      uniforms.energy.value = (0.58 + 0.39 * Math.exp(-age * 4)) * (1 - smoothstep(0.46, 0.74, p));
    } else {
      if (p < CONTACT) began.current = -1;
      else if (began.current < 0) began.current = t;
      const age = began.current < 0 ? 1 : Math.min(1, (t - began.current) / 1.45);
      const flash = (1 - age) ** 3;
      ref.current!.scale.setScalar(Math.min(size.width * 0.91, size.height * 1.18) * (0.57 + 0.6 * flash));
      uniforms.age.value = age;
      uniforms.energy.value = (0.29 * smoothstep(1.41, CONTACT, p) + flash * 0.5) * smoothstep(1.2, CONTACT, p);
    }
    ref.current!.visible = uniforms.energy.value > 0.001;
  });
  return (
    <mesh ref={ref} position-z={heart ? -1.4 : 0} scale={heart ? 3.15 : 1} renderOrder={heart ? 0 : 3}>
      <planeGeometry />
      <shaderMaterial uniforms={uniforms} blending={AdditiveBlending} transparent depthWrite={false}
        depthTest={!!heart} fragmentShader={glowFragment}
        vertexShader={`varying vec2 v;
          void main(){ v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`} />
    </mesh>
  );
}

export function Motes({ progress }: Playhead) {
  const { positions, uniforms } = useMemo(() => {
    // A stable distribution avoids re-seeding the sky during resizes or React renders.
    const positions = new Float32Array(480 * 3);
    let seed = 501;
    for (let i = 0; i < positions.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      positions[i] = seed / 4294967296;
    }
    return { positions, uniforms: {
      rect: { value: new Vector2() }, time: { value: 0 }, scroll: { value: 0 },
      daylight: { value: 0 }, ratio: { value: 1 }, burst: { value: 1 },
    } };
  }, []);
  const contactTime = useRef(-1);
  useFrame(({ clock, size, viewport }) => {
    const p = progress.current;
    if (p < CONTACT) contactTime.current = -1;
    else if (contactTime.current < 0) contactTime.current = clock.elapsedTime;
    uniforms.burst.value = contactTime.current < 0 ? 1 : Math.min(1, (clock.elapsedTime - contactTime.current) / 1.6);
    uniforms.time.value = clock.elapsedTime;
    uniforms.scroll.value = p;
    uniforms.daylight.value = revealHands(p);
    uniforms.rect.value.set(size.width, size.height);
    uniforms.ratio.value = viewport.dpr;
  });
  return (
    <points frustumCulled={false} renderOrder={2}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <shaderMaterial transparent depthWrite={false} blending={AdditiveBlending} uniforms={uniforms}
        vertexShader={`
          uniform float time, scroll, daylight, ratio, burst;
          uniform vec2 rect;
          varying float alpha, sparkle;
          void main(){
            float z = position.z;
            float phase = position.x * 151. + position.y * 56.;
            float depth = .22 + z*z;
            float t = time * .45 + phase;
            vec2 pos = position.xy + vec2(.017*sin(t*.81)+scroll*.047, time*.011-scroll*.21)*depth;
            pos = (fract(pos)-.5) * rect * 1.12;
            float size = 1.4 + z*z*3.7 + smoothstep(.95,1.,z)*11.;
            alpha = (.29+.26*sin(t*2.7))*(1.-.82*smoothstep(.93,1.,z));
            sparkle = 0.;
            if (position.y > .91) {
              float a = phase + time * .19 + scroll*3.3;
              float rise = sin(t*2.2)*.02;
              float w = min(rect.y*.37,rect.x*.33);
              float beat = sin(time*6.411);
              vec2 arc = vec2(cos(a)*w, sin(a)*w*(.43+rise));
              pos = mat2(.917,.399,-.399,.917) * arc;
              pos.y += rect.y * .04;
              z = .5 + .49*sin(a);
              alpha = (1.-smoothstep(.33,.75,scroll))*(.42+.38*sin(t*2.7));
              size = 2.6+beat*.65+1.4*z;
            }
            if (position.x > .958 && position.y > .19) {
              sparkle = .5+.5*sin(phase+time*1.4);
              alpha = (.24+sparkle*.68) * (1.-.64*daylight);
              size = 8.+sparkle*17.;
            }
            if (position.y < .19) {
              float angle = phase + burst*.28;
              float radius = (1.-pow(1.-burst,3.))*(.09+position.z*.46)*min(rect.x,rect.y);
              pos = vec2(cos(angle),sin(angle)*.78)*radius;
              alpha = (1.-burst)*.96;
              sparkle = step(.82,z);
              size = 2.+z*5.+sparkle*11.;
            }
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,(z-.5)*650.,1.);
            gl_PointSize = size * ratio * min(1.,rect.x/650.+.23);
          }`}
        fragmentShader={`
          varying float alpha, sparkle;
          uniform float daylight;
          void main(){
            float r = length(gl_PointCoord-.5)*2.;
            vec2 q = abs(gl_PointCoord - .5);
            float streak = exp(-150.*q.x*q.y - 3.5*r) + .24*exp(-5.*r);
            float profile = mix(1.-smoothstep(.0,1.,r),streak*(1.-smoothstep(.7,1.,r)),step(.001,sparkle));
            gl_FragColor = vec4(mix(vec3(1.,.78,.66),vec3(1.,.81,.48),daylight),alpha*profile);
          }`} />
    </points>
  );
}
