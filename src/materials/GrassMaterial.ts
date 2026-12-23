import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'
import { noiseGLSL, fresnelGLSL, wrapLightGLSL } from '../shaders/chunks'

/**
 * Instanced fuzzy grass blade. Shares the creature's shading language (wrap
 * lighting + fresnel rim + noise) but is a single thin blade per instance
 * rather than full shell-stacking, so thousands can be instanced cheaply.
 * Blue-to-green gradient in shadow per CLAUDE.md "shared material language".
 */
const GrassMaterial = shaderMaterial(
  {
    uTime: 0,
    // Close to CLAUDE.md's palette (dark #1E7A3A / mid #3FA33A / light #B4D64A)
    // but with the contrast pulled in. At blade scale the previous pair —
    // near-black #123a2a at the root against #7cbf3e at the tip — read as
    // plastic: a saturated front face with a black side, no middle tones. Real
    // meadow grass at a metre or two is much lower contrast than that, because
    // every blade sits in the scattered light of its neighbours.
    uColorBase: new THREE.Color('#1f5236'),
    uColorTip: new THREE.Color('#86c14e'),
    uColorShadowTint: new THREE.Color('#2a5ba0'),
    uLightDir: new THREE.Vector3(0.4, 0.8, 0.3),
    uLightColor: new THREE.Color('#fff3d6'),
    uAmbient: new THREE.Color('#5b5aa8'),
    // In blade-local units. The blade is 0.24 tall, so anything near 0.3 whips
    // the tip further than the blade's own height.
    uWindStrength: 0.07
  },
  /* glsl */ `
    ${noiseGLSL}
    uniform float uTime;
    uniform float uWindStrength;
    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying float vHash;

    void main(){
      vUv = uv;
      vec4 instancePos = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      // Per-blade hash: without it every blade receives identical light and the
      // meadow reads as one flat sheet of green.
      vHash = fract(sin(dot(instancePos.xz, vec2(12.9898, 78.233))) * 43758.5453);
      float windPhase = uTime * 1.3 + instancePos.x * 1.3 + instancePos.z * 1.1 + vHash * 6.2831;
      float bendWeight = uv.y * uv.y; // bend more near the blade tip
      float sway = sin(windPhase) * uWindStrength * bendWeight;
      vec3 bent = position;
      bent.x += sway;
      bent.z += cos(windPhase * 0.7) * uWindStrength * 0.5 * bendWeight;

      // A single flat card, seen close enough, always eventually shows its
      // full broad face and reads as one big shard rather than a blade of
      // grass -- no geometry taper fixes that, because it is a viewing-angle
      // problem, not a silhouette problem. Collapse the blade toward its own
      // root as the camera closes within half a metre, so grass the lens is
      // practically standing inside fades out instead of filling the frame.
      vec4 instanceWorldPos = modelMatrix * instancePos;
      float distToCam = length(cameraPosition - instanceWorldPos.xyz);
      float campShrink = smoothstep(0.22, 0.6, distToCam);
      bent *= campShrink;

      vec4 world = modelMatrix * instanceMatrix * vec4(bent, 1.0);
      vWorldPos = world.xyz;
      vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  /* glsl */ `
    ${fresnelGLSL}
    ${wrapLightGLSL}
    uniform vec3 uColorBase;
    uniform vec3 uColorTip;
    uniform vec3 uColorShadowTint;
    uniform vec3 uLightDir;
    uniform vec3 uLightColor;
    uniform vec3 uAmbient;
    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying float vHash;

    void main(){
      // Tips are lighter, roots stay in the base colour. A smoothstep rather
      // than a linear ramp keeps more of the blade in the darker green.
      vec3 base = mix(uColorBase, uColorTip, smoothstep(0.25, 1.0, vUv.y));
      // Per-blade brightness drift. Kept narrow (-12%/+18% instead of the old
      // -38%/+22%): the wide swing was what made a field of blades look like
      // speckled confetti rather than one stand of grass with soft variation.
      base *= mix(0.88, 1.18, vHash);
      base.g *= mix(0.94, 1.08, fract(vHash * 7.13));

      vec3 N = normalize(vNormal);
      vec3 L = normalize(uLightDir);
      float wrap = wrapLight(N, L, 0.75);

      // Meadow depth: roots sit in shade, tips catch the key light. Without
      // this the field reads as one flat green plane. The floor is 0.55 rather
      // than 0.35 so the base of the stand stays green instead of going black
      // between blades.
      float ao = mix(0.55, 1.0, smoothstep(0.0, 0.55, vUv.y));

      vec3 shadow = mix(uColorShadowTint, base, wrap);
      vec3 color = shadow * (uAmbient * 0.55 + uLightColor * wrap) * ao;

      // Thin blades bleed light through near the tip -- the sunlit fuzz that
      // makes real grass read as soft rather than as painted card.
      float trans = pow(max(dot(-N, L), 0.0), 1.5) * smoothstep(0.4, 1.0, vUv.y);
      color += uLightColor * trans * 0.25 * uColorTip;

      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float rim = fresnel(viewDir, N, 2.5);
      color += rim * 0.12 * uColorTip;

      gl_FragColor = vec4(color, 1.0);
    }
  `
)

extend({ GrassMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      grassMaterial: any
    }
  }
}

export default GrassMaterial
