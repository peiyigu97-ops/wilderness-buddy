import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'

/**
 * One layer of the planet's cloud cover, as a lit, shaded shell.
 *
 * The old cloud was a single flat alpha shell: a 1024-wide map with 10% mean cover
 * ("isolated cotton balls"), lit by a stock standard material with no terminator
 * and no sense of thickness. This shades the NASA cloud composite instead:
 *
 *  - coverage remapped so real structure (storm spirals, frontal bands) shows;
 *  - a bump normal from the coverage gradient, so thick cloud has a lit side, a
 *    shadowed side and a self-shadow gradient instead of a flat grey fill;
 *  - lit with wrap lighting and darkened on the night side with a thin warm edge;
 *  - fine detail injected at close range, because the 2048 map is ~19 km per texel
 *    at the equator and would blur as the camera gets low.
 *
 * Two of these are stacked at different heights and drift at different rates, so
 * the camera's motion produces parallax between them — the cue that says "these
 * are layers in a volume", not a texture.
 */
const EarthCloudMaterial = shaderMaterial(
  {
    uClouds: null,
    uSunDir: new THREE.Vector3(0.6, 0.3, 0.8).normalize(),
    uOpacity: 1,
    uCoverage: 1.0,
    uUvOffset: new THREE.Vector2(0, 0),
    uUvScale: 1.0,
    uDetail: 0.0
  },
  /* glsl */ `
    varying vec3 vNormalW;
    varying vec3 vPosW;
    varying vec3 vDirObj;
    void main(){
      vDirObj = normalize(position);
      vNormalW = normalize(mat3(modelMatrix) * normal);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vPosW = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  /* glsl */ `
    uniform sampler2D uClouds;
    uniform vec3 uSunDir;
    uniform float uOpacity;
    uniform float uCoverage;
    uniform vec2 uUvOffset;
    uniform float uUvScale;
    uniform float uDetail;
    varying vec3 vNormalW;
    varying vec3 vPosW;
    varying vec3 vDirObj;

    const float PI = 3.14159265;

    vec2 dirToUv(vec3 d){
      float lon = atan(-d.z, d.x);
      float lat = asin(clamp(d.y, -1.0, 1.0));
      return vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5);
    }

    // cheap value-noise fbm for close-range detail (kept to 3 octaves)
    float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vnoise(vec3 x){
      vec3 i = floor(x), f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
    }
    float fbm(vec3 p){ return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 5.2) + 0.15 * vnoise(p * 4.3 + 11.7); }

    float coverAt(vec2 uv, vec3 dir){
      float c = texture2D(uClouds, uv * uUvScale + uUvOffset).r;
      c = smoothstep(0.22, 0.85, c);
      float polar = 1.0 - smoothstep(0.80, 0.97, abs(uv.y - 0.5) * 2.0);
      c *= mix(0.35, 1.0, polar);
      // close-range breakup: carve the soft map edges into wispy detail
      c *= mix(1.0, 0.55 + 0.9 * fbm(dir * 90.0), uDetail);
      return clamp(c * uCoverage, 0.0, 1.0);
    }

    void main(){
      vec3 N = normalize(vNormalW);
      vec3 L = normalize(uSunDir);
      vec3 V = normalize(cameraPosition - vPosW);
      vec3 dir = normalize(vDirObj);
      vec2 uv = dirToUv(dir);

      float c = coverAt(uv, dir);
      if (c < 0.01) discard;

      // bump from the coverage gradient, in uv space: thick cloud is a raised dome
      vec2 e = vec2(1.0 / 2048.0, 0.0);
      float cx = coverAt(uv + e.xy, dir) - coverAt(uv - e.xy, dir);
      float cy = coverAt(uv + e.yx, dir) - coverAt(uv - e.yx, dir);
      // tangent frame at the sphere point
      vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N) + 1e-5);
      vec3 B = cross(N, T);
      vec3 Nb = normalize(N - (T * cx + B * cy) * 6.0);

      float ndl = dot(Nb, L);
      float ndlGeo = dot(N, L);
      float lit = smoothstep(-0.12, 0.5, ndl);           // wrap: soft rolloff into shadow
      float day = smoothstep(-0.10, 0.12, ndlGeo);       // the planet-scale terminator

      // thick cloud is brighter and has a blue-grey underside; thin cloud is whiter
      vec3 sunlit = vec3(1.0, 0.99, 0.97) * (0.45 + 1.25 * lit);
      vec3 under = vec3(0.34, 0.40, 0.52);
      vec3 col = mix(under, sunlit, lit) * mix(0.82, 1.0, c);

      // night side: dark, with a faint blue earthshine
      vec3 nightCol = vec3(0.012, 0.016, 0.03) * (0.5 + c);
      col = mix(nightCol, col, day);

      // warm rim where the sun is just setting on the cloud tops
      float graze = smoothstep(-0.08, 0.0, ndlGeo) * (1.0 - smoothstep(0.0, 0.2, ndlGeo));
      col = mix(col, col * vec3(1.45, 0.85, 0.55), graze * 0.8);

      // limb: clouds seen edge-on are denser along the line of sight
      float edge = pow(1.0 - max(dot(N, V), 0.0), 2.0);
      float alpha = clamp(c * (0.82 + 0.3 * edge), 0.0, 1.0);
      gl_FragColor = vec4(col, alpha * uOpacity);
    }
  `
)

extend({ EarthCloudMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      earthCloudMaterial: any
    }
  }
}

export default EarthCloudMaterial
