import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'

/**
 * The Earth's surface, in one shader.
 *
 * It replaces a stock MeshPhongMaterial, which cannot do any of the things that
 * make a planet read as real from space:
 *
 *  - a TERMINATOR: day and night are mixed from dot(N, sun), with a thin warm band
 *    where the sun grazes the surface;
 *  - CITY LIGHTS only on the dark side, and hidden under cloud (the old emissive
 *    map glowed on the sunlit side too, which is physically absurd);
 *  - an OCEAN that glints: the specular map is a land/sea mask, and the sea gets a
 *    Fresnel-weighted sun highlight and a sky-tinted sheen near the limb;
 *  - CLOUD SHADOWS cast onto the surface: one extra fetch of the cloud map along
 *    the sun ray, which is what separates a cloud layer floating above the ground
 *    from a decal painted on it;
 *  - AERIAL HAZE that grows toward the limb, so the surface melts into the
 *    atmosphere shell with no hard seam.
 *
 * Output is LINEAR (the app's EffectComposer tone-maps the whole frame), and the
 * colour textures are decoded from sRGB by three because their colorSpace is set.
 *
 * The normal map is deliberately not used: from orbit real relief is nearly
 * invisible and the old 0.85 scale read as embossed.
 */
const EarthSurfaceMaterial = shaderMaterial(
  {
    uDay: null,
    uSpec: null,
    uLights: null,
    uClouds: null,
    // direction TO the sun, in world space
    uSunDir: new THREE.Vector3(0.6, 0.3, 0.8).normalize(),
    uOpacity: 1,
    uCloudHeight: 1.0035, // radius ratio of the low cloud layer, for the shadow ray
    uHaze: new THREE.Color('#7fb0ff')
  },
  /* glsl */ `
    varying vec3 vNormalW;
    varying vec3 vPosW;
    varying vec3 vDirObj;
    varying vec3 vCenterW;
    varying vec3 vSunObj;
    uniform vec3 uSunDir;
    void main(){
      vDirObj = normalize(position);
      // The sun in the planet's own (body) frame. modelMatrix is a rotation here (the
      // planet is only ever uniformly scaled and turned), so its inverse is its
      // transpose: transpose(M) * L == L * M. modelMatrix exists only in the vertex
      // stage, so this is computed here and passed down.
      vSunObj = normalize(vec3(
        dot(modelMatrix[0].xyz, uSunDir),
        dot(modelMatrix[1].xyz, uSunDir),
        dot(modelMatrix[2].xyz, uSunDir)));
      vNormalW = normalize(mat3(modelMatrix) * normal);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vPosW = wp.xyz;
      vCenterW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  /* glsl */ `
    uniform sampler2D uDay;
    uniform sampler2D uSpec;
    uniform sampler2D uLights;
    uniform sampler2D uClouds;
    uniform vec3 uSunDir;
    uniform float uOpacity;
    uniform float uCloudHeight;
    uniform vec3 uHaze;
    varying vec3 vNormalW;
    varying vec3 vPosW;
    varying vec3 vDirObj;
    varying vec3 vCenterW;
    varying vec3 vSunObj;

    const float PI = 3.14159265;

    // body-space direction -> equirectangular uv (u=0 at 180W, v=0 at the south pole),
    // the convention verified against the real textures (lib/siteQuat.ts)
    vec2 dirToUv(vec3 d){
      float lon = atan(-d.z, d.x);
      float lat = asin(clamp(d.y, -1.0, 1.0));
      return vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5);
    }

    float cloudCover(vec2 uv){
      // NASA cloud composite: remap so only real cloud counts, and fade the bright
      // smeared polar rows (an infrared-composite artefact in the source)
      float c = texture2D(uClouds, uv).r;
      c = smoothstep(0.22, 0.85, c);
      float polar = 1.0 - smoothstep(0.80, 0.97, abs(uv.y - 0.5) * 2.0);
      return c * mix(0.35, 1.0, polar);
    }

    void main(){
      vec3 N = normalize(vNormalW);
      vec3 L = normalize(uSunDir);
      vec3 V = normalize(cameraPosition - vPosW);
      float ndl = dot(N, L);

      vec2 uv = dirToUv(normalize(vDirObj));
      vec3 day = texture2D(uDay, uv).rgb;
      float sea = texture2D(uSpec, uv).r;            // 1 on open water
      float cover = cloudCover(uv);

      // ---- cloud shadow ------------------------------------------------------
      // Walk from this surface point toward the sun until the ray crosses the cloud
      // shell, and look up the cloud cover THERE. Done in body space so it follows the
      // planet when it spins.
      vec3 Lobj = normalize(vSunObj);                // the sun in the planet's own frame, from the vertex stage
      vec3 P = normalize(vDirObj);
      float b = dot(P, Lobj);
      float t = -b + sqrt(max(b * b + uCloudHeight * uCloudHeight - 1.0, 0.0));
      vec3 shadowDir = normalize(P + Lobj * t);
      float shadow = cloudCover(dirToUv(shadowDir));
      float lit = smoothstep(-0.05, 0.25, ndl);
      float shade = 1.0 - 0.55 * shadow * lit;

      // ---- day side ----------------------------------------------------------
      float wrap = smoothstep(-0.12, 0.55, ndl);      // soft terminator, not a hard Lambert edge
      vec3 col = day * (0.035 + 1.55 * wrap) * shade;

      // ocean glint: Blinn-Phong with a Fresnel-weighted sky sheen toward the limb
      vec3 H = normalize(L + V);
      // tight lobe, and capped: a Blinn-Phong peak at normal incidence on a 5 u planet
      // is a ~20% disc, which at this scale reads as a white stain, not a glint
      float spec = min(pow(max(dot(N, H), 0.0), 380.0), 0.7);
      float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
      col += sea * (1.0 - cover) * lit * (spec * 0.9 + fres * 0.14 * uHaze);

      // warm band where the sun just grazes the surface
      float graze = smoothstep(-0.06, 0.02, ndl) * (1.0 - smoothstep(0.02, 0.22, ndl));
      col = mix(col, col * vec3(1.35, 0.8, 0.5), graze * 0.7);

      // ---- night side --------------------------------------------------------
      float night = 1.0 - smoothstep(-0.14, 0.06, ndl);
      float city = texture2D(uLights, uv).r;
      // lights hide under cloud, and glow warm
      vec3 lights = city * vec3(1.0, 0.72, 0.42) * 2.4 * (1.0 - cover * 0.85);
      // the unlit surface is not pitch black: faint earthshine on the oceans and land
      vec3 earthshine = day * 0.018 + sea * vec3(0.004, 0.008, 0.02);
      col = mix(col, earthshine + lights, night);

      // ---- aerial haze toward the limb ---------------------------------------
      // the same blue in-scatter the atmosphere shell adds, so the surface and the
      // shell meet without a seam; stronger on the lit side
      float limb = pow(1.0 - max(dot(N, V), 0.0), 3.2);
      float sunSide = smoothstep(-0.25, 0.45, ndl);
      col += uHaze * limb * (0.04 + 0.40 * sunSide) * 0.7;

      gl_FragColor = vec4(col, uOpacity);
    }
  `
)

extend({ EarthSurfaceMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      earthSurfaceMaterial: any
    }
  }
}

export default EarthSurfaceMaterial
