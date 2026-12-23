import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'
import { noiseGLSL, fresnelGLSL, wrapLightGLSL } from '../shaders/chunks'

/**
 * Shell-texturing fur material shared by the creature and the fuzzy grass/plants
 * (CLAUDE.md: "the grass and plants ... share the same fuzzy fur-strand look").
 *
 * Usage: render N copies of the same geometry, each shifted outward along its
 * normal by `shellIndex/shellCount * furLength`, with this material bound and
 * `uShell` set to shellIndex/shellCount (0 = skin, 1 = outer tip).
 * Density/strand masking comes from 3D noise so the fur reads as strands, not a sphere.
 */
const FurMaterial = shaderMaterial(
  {
    uTime: 0,
    uShell: 0,
    uShellCount: 16,
    uFurLength: 0.08,
    uColorBase: new THREE.Color('#d9668f'),
    uColorTip: new THREE.Color('#ff9fc0'),
    uRim: new THREE.Color('#ffe6d8'),
    uRimIntensity: 1.2,
    uLightDir: new THREE.Vector3(0.4, 0.8, 0.3),
    uLightColor: new THREE.Color('#fff3d6'),
    uAmbient: new THREE.Color('#5b5aa8'),
    uWind: new THREE.Vector2(0.3, 0.1),
    uWindStrength: 0.12,
    // 18 put one noise feature roughly every 5 cm across the body, which at the
    // creature's size is a handful of chunky blobs per shell — stacked over a
    // dozen shells that reads as crumpled pink paper rather than fur. Finer
    // fibres (1.7 cm) plus the softer cut below are what make it read as fuzz.
    uStrandScale: 42.0,
    uGravity: 0.35,
    uAlphaCut: 0.30,
    // Clearings: up to 3 elliptical spots (object space, from the shell geometry's centre) where
    // the fur parts down to the skin — like a plush toy's sewn-on eyes nestled in the felt. Without
    // them the creature's eyes and mouth sit *under* a dozen opaque shells and read as specks up close.
    // uClearDir = centre direction; uClearAxes = (half-width, half-height) in unit-sphere tangent
    // units, z = feather (fraction of the ellipse). Count 0 (the default, the grass) changes nothing.
    uClearCount: 0,
    uClearDir: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)],
    uClearAxes: [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0)]
  },
  // vertex
  /* glsl */ `
    uniform float uTime;
    uniform float uShell;
    uniform float uFurLength;
    uniform vec2 uWind;
    uniform float uWindStrength;
    uniform float uGravity;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec2 vUv;
    varying float vShell;
    varying vec3 vObjDir;

    void main(){
      vUv = uv;
      vShell = uShell;
      vObjDir = normalize(position);
      vec3 n = normalize(mat3(modelMatrix) * normal);
      vNormal = n;

      // sway increases toward the fur tip, gentle low-frequency wind
      float swayAmount = uShell * uShell * uWindStrength;
      float phase = uTime * 1.3 + position.x * 2.0 + position.z * 2.0;
      vec3 displaced = position + normal * (uShell * uFurLength);
      displaced.x += sin(phase) * swayAmount * uWind.x;
      displaced.z += cos(phase * 0.8) * swayAmount * uWind.y;
      // slight gravity droop at the tip so fur doesn't look rigid
      displaced.y -= uShell * uShell * uGravity * uFurLength;

      vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
      vWorldPos = worldPos.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `,
  // fragment
  /* glsl */ `
    ${noiseGLSL}
    ${fresnelGLSL}
    ${wrapLightGLSL}
    uniform float uShellCount;
    uniform vec3 uColorBase;
    uniform vec3 uColorTip;
    uniform vec3 uRim;
    uniform float uRimIntensity;
    uniform vec3 uLightDir;
    uniform vec3 uLightColor;
    uniform vec3 uAmbient;
    uniform float uStrandScale;
    uniform float uAlphaCut;
    uniform int uClearCount;
    uniform vec3 uClearDir[3];
    uniform vec3 uClearAxes[3];
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec2 vUv;
    varying float vShell;
    varying vec3 vObjDir;

    void main(){
      // Clearings (eyes, mouth): the fur is cut exactly around the feature, with a short
      // feathered edge — the felt around it stays full, so no bald patch shows (a round
      // patch twice the feature's size read as a blush: smooth skin against grainy fur).
      float allow = 1.0;
      vec3 v = normalize(vObjDir);
      for (int i = 0; i < 3; i++) {
        if (i >= uClearCount) break;
        vec3 d = uClearDir[i];
        if (dot(v, d) <= 0.0) continue;
        vec3 e1 = normalize(cross(vec3(0.0, 1.0, 0.0), d));
        vec3 e2 = cross(d, e1);
        vec2 q = vec2(dot(v, e1), dot(v, e2)) / max(uClearAxes[i].xy, vec2(1e-4));
        allow = min(allow, smoothstep(1.0, 1.0 + uClearAxes[i].z, length(q)));
      }
      if (vShell > 0.02 && vShell > allow) discard;

      // Strand mask: 3D noise sampled in local-ish space gives thin fibre
      // clusters. The cut has to taper across the shell stack: inner shells are
      // nearly solid (they are the body), outer shells keep only the sparse
      // fibres, so the silhouette frays instead of ending on a clean sphere
      // edge. A single flat threshold — the earlier version — cut every shell
      // at the same place, which is what produced the layered flake look.
      float n = fbm(vWorldPos * uStrandScale);
      float threshold = mix(uAlphaCut - 0.16, uAlphaCut + 0.30, vShell);
      float strand = smoothstep(threshold - 0.10, threshold + 0.22, n);
      if (vShell > 0.02 && strand < 0.34) discard;

      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      vec3 N = normalize(vNormal);
      vec3 L = normalize(uLightDir);

      float wrap = wrapLight(N, L, 0.55);
      // In a clearing the skin shows; give it the colour the fur surface reads as from a distance
      // (mid-ramp, slightly occluded) so the parting reads as short, smooth felt — not a darker bald
      // patch (first try: skin colour, a dark ring) and not a pale blush (second try: tip colour, +30 brighter).
      float lift = 1.0 - allow;
      vec3 base = mix(uColorBase, uColorTip, max(vShell, 0.42 * lift));
      vec3 diffuse = base * (uAmbient * 0.6 + uLightColor * wrap);

      float rim = fresnel(viewDir, N, 2.2);
      vec3 rimLight = uRim * rim * uRimIntensity * (0.4 + 0.6 * vShell);

      // Shallow depth gradient: a deep one turns the gaps between fibres into
      // dark speckles, which read as dirt on the fur rather than as shadow
      // between strands.
      float ao = mix(0.88, 1.0, vShell) * mix(0.86, 1.0, strand);
      ao = mix(ao, 0.90, lift);
      vec3 color = diffuse * ao + rimLight;

      gl_FragColor = vec4(color, 1.0);
    }
  `
)

extend({ FurMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      furMaterial: any
    }
  }
}

export default FurMaterial
