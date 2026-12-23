import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'
import { noiseGLSL, wrapLightGLSL } from '../shaders/chunks'

/**
 * Color-blocked diorama terrain: height/slope-driven bands between the
 * palette's dark/mid/light greens, a warm-beige shoreline ring, soft crevice
 * AO from curvature, and the same wrap lighting as the creature/grass so the
 * whole island reads as one lit world.
 */
const TerrainMaterial = shaderMaterial(
  {
    uTime: 0,
    uGrassDark: new THREE.Color('#1e7a3a'),
    uGrassMid: new THREE.Color('#3fa33a'),
    uGrassLight: new THREE.Color('#b4d64a'),
    uBeach: new THREE.Color('#d8d5c6'),
    uLightDir: new THREE.Vector3(0.4, 0.8, 0.3),
    uLightColor: new THREE.Color('#fff3d6'),
    uAmbient: new THREE.Color('#5b5aa8'),
    uMaxHeight: 1.0
  },
  /* glsl */ `
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying float vHeight;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vNormal = normalize(mat3(modelMatrix) * normal);
      vHeight = position.y;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  /* glsl */ `
    ${noiseGLSL}
    ${wrapLightGLSL}
    uniform vec3 uGrassDark;
    uniform vec3 uGrassMid;
    uniform vec3 uGrassLight;
    uniform vec3 uBeach;
    uniform vec3 uLightDir;
    uniform vec3 uLightColor;
    uniform vec3 uAmbient;
    uniform float uMaxHeight;
    varying vec3 vWorldPos;
    varying vec3 vNormal;
    varying float vHeight;

    void main(){
      float hNorm = clamp(vHeight / uMaxHeight, 0.0, 1.0);
      float n = fbm(vWorldPos * 0.6) * 0.08;

      vec3 color;
      float shoreline = smoothstep(0.02, 0.09, hNorm);
      vec3 landColor = mix(uGrassDark, uGrassMid, smoothstep(0.1, 0.5, hNorm + n));
      landColor = mix(landColor, uGrassLight, smoothstep(0.55, 0.95, hNorm + n));
      color = mix(uBeach, landColor, shoreline);

      vec3 N = normalize(vNormal);
      vec3 L = normalize(uLightDir);
      float wrap = wrapLight(N, L, 0.35);
      vec3 lit = color * (uAmbient * 0.55 + uLightColor * wrap);

      // crevice AO approximation: darken where normal tilts away from up
      float ao = mix(0.75, 1.0, clamp(N.y, 0.0, 1.0));
      lit *= ao;

      gl_FragColor = vec4(lit, 1.0);
    }
  `
)

extend({ TerrainMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      terrainMaterial: any
    }
  }
}

export default TerrainMaterial
