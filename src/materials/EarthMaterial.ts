import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'
import { noiseGLSL, fresnelGLSL } from '../shaders/chunks'

/** Procedural Earth: noise-based continents on blue ocean, soft terminator, atmosphere rim. */
const EarthMaterial = shaderMaterial(
  { uTime: 0, uSunDir: new THREE.Vector3(1, 0.3, 0.4) },
  /* glsl */ `
    varying vec3 vNormal;
    varying vec3 vPos;
    varying vec3 vWorldPos;
    void main(){
      vNormal = normalize(mat3(modelMatrix) * normal);
      vPos = position;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  /* glsl */ `
    ${noiseGLSL}
    ${fresnelGLSL}
    uniform float uTime;
    uniform vec3 uSunDir;
    varying vec3 vNormal;
    varying vec3 vPos;
    varying vec3 vWorldPos;
    void main(){
      vec3 p = normalize(vPos);
      float land = fbm(p * 2.4 + vec3(4.0));
      float coast = smoothstep(0.02, 0.1, land);
      vec3 ocean = mix(vec3(0.02,0.08,0.28), vec3(0.04,0.18,0.42), 0.5 + 0.5*fbm(p*6.0));
      vec3 ground = mix(vec3(0.08,0.32,0.14), vec3(0.25,0.4,0.12), 0.5 + 0.5*fbm(p*5.0+9.0));
      vec3 surface = mix(ocean, ground, coast);

      // thin cloud veil
      float cloud = smoothstep(0.55, 0.85, fbm(p * 3.2 + uTime * 0.02));
      surface = mix(surface, vec3(0.96), cloud * 0.6);

      float ndl = max(0.0, dot(normalize(vNormal), normalize(uSunDir)));
      vec3 lit = surface * (0.15 + 0.95 * ndl);

      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float rim = fresnel(viewDir, normalize(vNormal), 2.5);
      lit += vec3(0.4, 0.6, 1.0) * rim * 0.5;

      gl_FragColor = vec4(lit, 1.0);
    }
  `
)
extend({ EarthMaterial })
declare global {
  namespace JSX {
    interface IntrinsicElements { earthMaterial: any }
  }
}
export default EarthMaterial
