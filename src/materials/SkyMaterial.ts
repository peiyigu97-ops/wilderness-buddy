import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'
import { noiseGLSL } from '../shaders/chunks'

/**
 * Procedural sky dome: vertical gradient, a soft sun/moon disc with glow,
 * a star field that fades in at night, and layered fbm cloud bands that
 * drift slowly. Cheap stand-in for raymarched volumetrics.
 */
const SkyMaterial = shaderMaterial(
  {
    uTime: 0,
    uTop: new THREE.Color('#1f2fa3'),
    uBottom: new THREE.Color('#ffcf9e'),
    uSunColor: new THREE.Color('#ffe6b0'),
    uSunDir: new THREE.Vector3(0.3, 0.35, -0.6).normalize(),
    uStarAmount: 0.0,
    uStarClear: 1.0,
    uCloudCoverage: 0.45,
    // the scene's fog colour (App.tsx): the sky's horizon haze must be exactly this so far ground and sky meet without a line
    uFog: new THREE.Color('#cfe6f4'),
    // 1 = the layered, perspective sky; 0 = the original (?sky=old)
    uSkyNew: 1.0,
    uCirrus: 0.55,
    // 1 = the whole sky, 0 = black. SessionStage ramps it with the island's handover, so the sky leaves and returns smoothly
    uAmount: 1.0,
    // 0..1 strength of the aurora (night, high latitudes only: islandProfile.ts `aurora`)
    uAurora: 0.0
  },
  /* glsl */ `
    varying vec3 vDir;
    void main(){
      vDir = normalize(position);
      vec4 pos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = pos.xyww;
    }
  `,
  /* glsl */ `
    ${noiseGLSL}
    uniform float uTime;
    uniform vec3 uTop;
    uniform vec3 uBottom;
    uniform vec3 uSunColor;
    uniform vec3 uSunDir;
    uniform float uStarAmount;
    uniform float uStarClear;
    uniform float uCloudCoverage;
    uniform vec3 uFog;
    uniform float uSkyNew;
    uniform float uCirrus;
    uniform float uAmount;
    uniform float uAurora;
    varying vec3 vDir;

    float hash(vec3 p){
      p = fract(p * 0.3183099 + 0.1);
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }

    float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
    // smooth 1-D value noise, 0..1
    float n1(float x){ float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }

    void main(){
      vec3 d = normalize(vDir);
      float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 col = mix(uBottom, uTop, pow(h, 0.55));

      // sun / moon glow
      float sunAmt = max(0.0, dot(d, normalize(uSunDir)));
      col += uSunColor * pow(sunAmt, 420.0) * 3.0; // tight disc
      col += uSunColor * pow(sunAmt, 6.0) * 0.35;  // soft halo

      // stars (only visible where uStarAmount > 0 and above horizon)
      if (uStarAmount > 0.001 && d.y > 0.02) {
        float star = hash(floor(d * 400.0));
        float twinkle = 0.5 + 0.5 * sin(uTime * 3.0 + star * 50.0);
        float starMask = step(0.9975, star) * twinkle;
        // uStarClear = 1 is the original sky, byte for byte. Above 1 (a clear, dark place): the pinpricks brighten,
        // a sparser second layer of larger, soft, slightly warm-or-cool stars appears, and a faint Milky Way band.
        float clear = max(0.0, uStarClear - 1.0);
        col += vec3(starMask) * uStarAmount * (1.0 + 0.6 * clear);
        if (clear > 0.0) {
          // fade toward the horizon, where the real sky's extinction eats the faint ones
          float alt = smoothstep(0.02, 0.28, d.y);
          // larger stars: a coarser grid, a soft round falloff inside each cell, slow twinkle
          vec3 g = d * 150.0;
          vec3 cell = floor(g);
          float s2 = hash(cell + 7.31);
          float r = length(fract(g) - 0.5);
          float big = step(0.9935, s2) * smoothstep(0.42, 0.0, r);
          float tw2 = 0.75 + 0.25 * sin(uTime * 1.7 + s2 * 80.0);
          vec3 tint = mix(vec3(0.78, 0.86, 1.0), vec3(1.0, 0.9, 0.76), hash(cell + 3.7));
          col += tint * big * tw2 * uStarAmount * clear * 0.9 * alt;
          // the Milky Way: a soft band of very fine dust-stars and a faint glow, broken by noise. The band is the great circle
          // perpendicular to n; n is chosen nearly perpendicular to the arrival camera's view, so the band crosses the
          // visible sky as a tilted diagonal instead of running round behind the viewer.
          float band = exp(-pow(dot(d, normalize(vec3(0.9, 0.4, 0.12))) / 0.14, 2.0));
          float dust = step(0.985, hash(floor(d * 900.0))) * 0.55;
          float glow = 0.05 + 0.05 * n1(d.x * 9.0 + d.z * 7.0);
          col += vec3(0.82, 0.86, 1.0) * band * (dust + glow) * uStarAmount * clear * 0.6 * alt;
        }
      }

      // ---- aurora: one curtain hung in the north ------------------------------------------------------------------
      // A curtain is a vertical sheet some way off, so it is drawn on a PLANE in front of the viewer (px = d.x/-d.z,
      // py = d.y/-d.z), not as rings of azimuth: rays at constant px are parallel verticals that only converge by
      // perspective, as in a photograph. (Azimuth rays made a Saturn-like ring around the zenith.) The lower edge is a
      // few slow sines plus one fold; above it the light breaks into many thin rays of very different brightness and
      // length; the curtain ends sideways, so most of the sky is left dark.
      float pz = -d.z;
      if (uAurora > 0.001 && pz > 0.12 && d.y > 0.0) {
        float px = d.x / pz;
        float py = d.y / pz;
        float tt = uTime * 0.025;
        float fold = exp(-pow((px - 0.5 - 0.6 * sin(tt)) * 1.3, 2.0));
        float base = 0.12 + 0.06 * sin(px * 0.9 + 0.8 + tt) + 0.025 * sin(px * 2.3 - tt * 1.3) + 0.11 * fold;
        float u = py - base;
        float x = (px + fold * u * 0.7) * 11.0;
        float ray = 0.6 * n1(x) + 0.4 * n1(x * 2.7 + 5.0);
        ray = pow(clamp(ray, 0.0, 1.0), 1.7) * 1.9;
        float rh = 0.10 + 0.45 * n1(x * 0.4 + 3.0);
        float along = smoothstep(0.34, 0.7, n1(px * 0.8 + 1.0 + tt * 2.0) * 0.65 + n1(px * 2.1 + 9.0) * 0.35);
        float ends = smoothstep(2.6, 1.0, abs(px)) * smoothstep(0.12, 0.34, pz);
        // The lower edge belongs to each ray, not to the whole curtain: every ray hangs to its own height and ends in a soft
        // fade, so the hem is ragged and glowing instead of one straight cut across the sky.
        float hem = (n1(x * 0.9 + 17.0) - 0.5) * 0.12 + (n1(x * 3.1 + 2.0) - 0.5) * 0.04;
        float ub = u - hem;
        float up = max(ub, 0.0);
        float edge = smoothstep(-0.10, 0.02, ub);
        float body = ray * exp(-up / rh * 2.2);
        float fringe = 0.55 * exp(-up * 13.0);
        float a = edge * (body + fringe * (0.35 + 0.65 * along)) * along * ends;
        vec3 aGreen = vec3(0.2, 1.0, 0.5);
        vec3 aTeal = vec3(0.1, 0.8, 0.8);
        vec3 aViolet = vec3(0.6, 0.3, 1.0);
        vec3 aCol = mix(mix(aGreen, aTeal, 0.3), aViolet, smoothstep(0.04, 0.4, up) * 0.9);
        col += aCol * a * uAurora * 0.5 * smoothstep(0.0, 0.04, d.y);
      }

      // ---- clouds -------------------------------------------------------------------------------------
      if (uSkyNew < 0.5) {
        // the original sky (?sky=old): layered drifting fbm on the view direction, no perspective
        vec3 cp = d * 2.2 + vec3(uTime * 0.012, 0.0, uTime * 0.007);
        float c1 = fbm(cp);
        float c2 = fbm(cp * 2.3 + 7.0);
        float clouds = smoothstep(1.0 - uCloudCoverage, 1.0 - uCloudCoverage + 0.35, (c1 * 0.6 + c2 * 0.4) + h * 0.3);
        vec3 cloudColor = mix(vec3(1.0), uSunColor, 0.25 + 0.5 * pow(sunAmt, 3.0));
        col = mix(col, cloudColor, clouds * clamp(d.y * 2.0, 0.0, 0.9));
      } else {
        float el = max(d.y, 0.0);
        // Horizon haze in the SCENE's fog colour: the far ground fades into uFog (the fog in App.tsx), so the sky must
        // arrive at the same colour at the horizon or a pale line is left between them.
        float haze = exp(-el * 6.5);
        col = mix(col, uFog, haze * 0.9);

        // Clouds live on a flat layer far above: projecting the view direction onto it gives real perspective, so they
        // are big and loose overhead and shrink into dense bands toward the horizon.
        vec2 pl = d.xz / (el + 0.075);
        vec2 wind = vec2(uTime * 0.010, uTime * 0.004);
        vec3 q = vec3(pl * 0.22 + wind, 3.1);
        float shape = fbm(q) * 0.62 + fbm(q * 2.6 + 9.0) * 0.38;
        float thr = mix(0.42, -0.14, clamp(uCloudCoverage / 0.6, 0.0, 1.0));
        float dens = smoothstep(thr, thr + 0.36, shape);

        // Lighting without a ray march: sample the same field a step toward the sun. More cloud that way = this spot
        // is in shadow; less = the sun-facing edge. Thick middles go darker, thin edges catch the light.
        vec2 toSun = normalize(uSunDir.xz + vec2(1e-4)) * 0.4;
        float shape2 = fbm(vec3((pl + toSun) * 0.22 + wind, 3.1)) * 0.62 + fbm(vec3((pl + toSun) * 0.22 * 2.6 + wind * 2.6 + 9.0, 3.1)) * 0.38;
        float thick = smoothstep(thr, thr + 0.8, shape);
        float lit = clamp(0.66 - (shape2 - shape) * 3.2, 0.12, 1.0);
        lit = clamp(lit * mix(1.0, 0.7, thick) + (1.0 - dens) * 0.22, 0.0, 1.0);

        float skyLuma = dot(uBottom, vec3(0.299, 0.587, 0.114));
        vec3 litCol = mix(vec3(1.0), uSunColor, 0.22 + 0.55 * pow(sunAmt, 3.0)) * clamp(skyLuma * 1.6 + 0.12, 0.18, 1.0);
        vec3 shadeCol = mix(uTop, vec3(0.62, 0.70, 0.82), 0.45) * 0.92;
        vec3 cloudCol = mix(shadeCol, litCol, lit);
        // distant clouds take on the haze, and none are drawn right at the horizon where the layer is edge-on
        float vis = dens * smoothstep(0.0, 0.07, el);
        col = mix(col, mix(cloudCol, uFog, haze * 0.65), vis * 0.96);

        // a thin high veil of streaks (cirrus), stretched along the wind, only well above the horizon
        vec2 ci = vec2(pl.x * 0.10 + pl.y * 0.03, pl.y * 0.55);
        float cs = fbm(vec3(ci * vec2(1.0, 3.2) + wind * 0.4, 11.0));
        float cir = smoothstep(0.08, 0.52, cs) * smoothstep(0.16, 0.5, el) * uCirrus;
        col = mix(col, litCol, cir * 0.32);

        // a wider glow around the sun, scattered through the haze
        col += uSunColor * pow(sunAmt, 14.0) * 0.10 * (1.0 - 0.5 * haze);
      }

      // sub-quantisation dither: a smooth sky gradient shows bands in 8 bits without it
      col += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;

      gl_FragColor = vec4(col * uAmount, 1.0);
    }
  `
)

extend({ SkyMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      skyMaterial: any
    }
  }
}

export default SkyMaterial
