import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'
import { noiseGLSL } from '../shaders/chunks'
import { WIND_GLSL } from '../lib/wind'

/**
 * Diorama sea.
 *
 * The important change from the first version: "how far is this point from the
 * shore" no longer comes from the water mesh's UVs (which only encoded radius
 * from the island centre, so the foam and the shallow gradient were drawn on a
 * circle while the coast is an irregular contour). It comes from `uShore`, a
 * signed distance field baked on the CPU from the very same `heightAt` the
 * terrain mesh uses — see src/lib/coastline.ts for why that beat a per-vertex
 * attribute and a shader-side height reconstruction.
 *
 * Everything is in world space, so the mesh itself can be any shape at all.
 *
 * Colour note: the material writes *linear* colour. The app's effect composer
 * runs ACES tone mapping over the whole frame, so values above 1.0 (foam,
 * sun glint) are allowed and will roll off instead of clipping.
 */
const WaterMaterial = shaderMaterial(
  {
    uTime: 0,
    // the shared wind (lib/wind.ts), copied in every frame by Water.tsx
    uWindTime: 0,
    uWindBase: 0.6,
    uWindDir: new THREE.Vector2(1, 0),
    // the session's light, on the sea (see shaders/palette.ts)
    uTint: new THREE.Color('#ffffff'),
    uShallow: new THREE.Color('#a8eedd'),
    uMid: new THREE.Color('#3fc6b8'),
    uDeep: new THREE.Color('#123f8f'),
    uFoam: new THREE.Color('#f2ffff'),
    uHorizon: new THREE.Color('#bfe3ff'),
    uZenith: new THREE.Color('#4a7fd6'),
    uSunColor: new THREE.Color('#fff3d6'),
    uSunDir: new THREE.Vector3(0.4, 0.8, 0.3).normalize(),
    uSunPower: 1,
    uFogColor: new THREE.Color('#bcd4e8'),
    uFogNear: 4,
    uFogFar: 26,
    uShore: null,
    uShoreExtent: 4.6,
    uSeabedHalf: 5.0,
    uRimStart: 15,
    uRimEnd: 25,
    uWaveAmp: 1,
    /**
     * Uniform scale currently applied to the water's parent group. The shore
     * field, the foam and the rim are all authored in the island's own
     * coordinates, but vWorldPos is in *scaled* world space, so a group that
     * shrinks (the wilderness hands over by shrinking into the map card) would
     * otherwise compress every world-space lookup toward the origin: the whole
     * sea lands on "inland", the foam mask saturates, and the disc renders as a
     * flat white plate. Dividing by this restores the authored coordinates.
     */
    uShrink: 1,
    /** Overall opacity multiplier, 0..1. The descent holds the sea at 0 until the cloud deck has covered it. */
    uFade: 1,
    /**
     * The key light's shadow map and world→shadow matrix, copied in every frame by Water.tsx from the scene's own
     * DirectionalLight. The sea is a hand-written shader, so it does not sample three's shadow pipeline by itself: without
     * these the trees cast onto the lawn but not onto the water beside it, which is exactly where a low sun throws them.
     */
    uShadowMap: null,
    uShadowMatrix: new THREE.Matrix4(),
    uShadowOn: 0,
    /** 1 = draw the shadow mask itself (?seashadow=debug), for checking the map/sampling path */
    uShadowDebug: 0
  },

  /* glsl */ `
    uniform mat4 uShadowMatrix;
    varying vec3 vWorldPos;
    varying float vViewZ;
    varying vec4 vShadowCoord;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      // world space, not authored space: the shadow map is rendered from the same scaled world, and uShrink is a
      // coordinate trick for the shore field only. w stays 1 (orthographic shadow camera).
      vShadowCoord = uShadowMatrix * wp;
      vec4 vp = viewMatrix * wp;
      // the same depth measure three's own fog uses, so the water foggs
      // identically to the island
      vViewZ = -vp.z;
      gl_Position = projectionMatrix * vp;
    }
  `,

  /* glsl */ `
    #include <packing>
    ${noiseGLSL}
    ${WIND_GLSL}

    uniform float uTime;
    uniform vec3 uShallow;
    uniform vec3 uMid;
    uniform vec3 uDeep;
    uniform vec3 uFoam;
    uniform vec3 uHorizon;
    uniform vec3 uZenith;
    uniform vec3 uSunColor;
    uniform vec3 uSunDir;
    uniform float uSunPower;
    uniform vec3 uFogColor;
    uniform vec3 uTint;
    uniform float uFogNear;
    uniform float uFogFar;
    uniform sampler2D uShore;
    uniform float uShoreExtent;
    uniform float uSeabedHalf;
    uniform float uRimStart;
    uniform float uRimEnd;
    uniform float uWaveAmp;
    uniform float uShrink;
    uniform float uFade;
    uniform sampler2D uShadowMap;
    uniform float uShadowOn;
    uniform float uShadowDebug;

    varying vec3 vWorldPos;
    varying float vViewZ;
    varying vec4 vShadowCoord;

    // Two octaves. The capillary detail and the foam grain sit near the pixel
    // scale at diorama distance; four octaves would cost double for detail
    // that never resolves.
    float fbm2(vec2 p){
      return 0.58 * snoise(vec3(p, 0.0)) + 0.30 * snoise(vec3(p * 2.03 + 19.7, 5.0));
    }

    // Metres from the sea surface to the real waterline: positive offshore,
    // negative inland. Baked on the CPU from the terrain's own heightAt.
    // Outside the baked square the lookup clamps and the remaining outward
    // distance is added, which keeps the value monotonic (and the colour
    // saturated) all the way to the horizon without a second texture.
    float shoreDistance(vec2 p){
      vec2 half_ = vec2(uShoreExtent, uShoreExtent);
      vec2 q = clamp(p, -half_, half_);
      float inside = texture2D(uShore, q / (uShoreExtent * 2.0) + 0.5).r;
      return inside + length(p - q);
    }

    // Analytic gradient of three travelling swells. Three cos() calls give an
    // exact normal, where finite differences would need six more noise samples.
    vec2 swellGrad(vec2 p, float t){
      vec2 d0 = vec2(0.86, 0.51);
      vec2 d1 = vec2(-0.42, 0.91);
      vec2 d2 = vec2(0.33, -0.94);
      vec2 g = vec2(0.0);
      g += d0 * 0.115 * cos(dot(d0, p) * 2.10 + t * 0.75);
      g += d1 * 0.082 * cos(dot(d1, p) * 3.60 - t * 0.95 + 1.70);
      g += d2 * 0.055 * cos(dot(d2, p) * 6.10 + t * 1.30 + 4.10);
      return g;
    }

    // Capillary ripples: small-scale roughness that breaks the sun glint into
    // glitter instead of one plastic highlight.
    vec2 fineGrad(vec2 p, float t){
      float e = 0.045;
      float h0 = fbm2(p * 11.0 + vec2(0.0, t * 0.24));
      float hx = fbm2((p + vec2(e, 0.0)) * 11.0 + vec2(0.0, t * 0.24));
      float hz = fbm2((p + vec2(0.0, e)) * 11.0 + vec2(0.0, t * 0.24));
      return vec2(hx - h0, hz - h0) / e * 0.010;
    }

    // The scene's sky, from the grade's horizon/zenith pair plus the sun. The
    // first version reflected a hard-coded ice blue, which is simply wrong
    // under the sunset and night grades; this follows the light grade.
    vec3 skySample(vec3 dir){
      float up = clamp(dir.y, 0.0, 1.0);
      vec3 c = mix(uHorizon, uZenith, pow(up, 0.55));
      // Clamped, not just max(): the sun term below is raised to the 1400th power, so a direction vector that is even
      // slightly longer than 1 (SUN_BY_GRADE.day was, at 1.0288) makes it 1e17 — Inf in the half-float HDR buffer,
      // which tone-maps to a flat clipped region. The caller normalizes too; this is the guard that keeps any future
      // hand-typed vector from doing it again.
      float sd = clamp(dot(dir, normalize(uSunDir)), 0.0, 1.0);
      c += uSunColor * (pow(sd, 1400.0) * 12.0 + pow(sd, 14.0) * 0.30);
      return c;
    }

    // Caustic net: three crossing sine fields, kept only where they cancel.
    // 1-|v| puts a ridge where the sum crosses zero; the power sharpens the
    // ridge into a filament instead of a blob.
    float causticNet(vec2 p, float t){
      // warped first: the plain three-field net tiles visibly into big rings at lagoon scale
      vec2 q = p + vec2( sin( p.y * 1.9 + t * 0.13 ), cos( p.x * 1.4 - t * 0.11 ) ) * 0.55;
      float v = 0.0;
      v += sin(q.x * 8.1 + t * 0.85) * sin(q.y * 7.3 - t * 0.62);
      q = mat2(0.8, -0.6, 0.6, 0.8) * q;
      v += sin(q.x * 9.4 - t * 0.55) * sin(q.y * 6.7 + t * 0.78);
      q = mat2(0.6, 0.8, -0.8, 0.6) * q;
      v += sin(q.x * 7.9 + t * 0.62) * sin(q.y * 8.6 - t * 0.48);
      v /= 3.0;
      return pow(1.0 - abs(v), 7.0);
    }

    // Foam. Both layers ride the baked shore distance, so they follow the real
    // contour rather than a circle:
    //  * a lace band welded to the waterline, whose reach breathes in and out
    //    by a few centimetres so the coast never looks like a decal;
    //  * a thinner breaker arc a few tens of centimetres out, present only
    //    where a slow surge phase says a wave is arriving at that stretch of
    //    coast right now. This is the layer that stops the foam from being a
    //    uniform ribbon: it appears in patches and travels outward.
    float foamMask(float d, vec2 p, float t){
      float lace  = fbm2(p * 7.5 + vec2(t * 0.020, -t * 0.014));
      float lace2 = fbm2(p * 18.0 - vec2(t * 0.032, t * 0.026));
      float grain = smoothstep(-0.24, 0.44, lace * 0.85 + lace2 * 0.55);

      float breath = 0.5 + 0.5 * sin(t * 0.50 + fbm2(p * 1.05) * 5.0);
      float reach = mix(0.022, 0.085, breath);
      float line = 1.0 - smoothstep(-0.012, reach, d);

      float phase = fbm2(p * 0.75 + vec2(11.3, 4.1)) * 6.2831;
      float surge = 0.5 + 0.5 * sin(t * 0.80 + phase);
      float centre = 0.30 + 0.10 * fbm2(p * 0.5 - vec2(7.1, 2.3));
      float off = d - centre;
      float band = exp(-off * off / 0.0060);
      float breaker = band * smoothstep(0.62, 1.0, surge) * grain;

      return clamp(max(line * grain, breaker * 0.8), 0.0, 1.0);
    }

    // The key light's shadow, sampled by hand (see uShadowMap). The shadow camera is a narrow +-7 m box around the island,
    // so the mask fades out over the last two metres of that radius instead of going abruptly lit — and the map edge
    // itself is feathered, so a lookup that just misses the box never draws a hard line across the sea.
    float sunShadow( vec2 p ){
      if ( uShadowOn < 0.5 ) return 1.0;
      vec4 sc = vShadowCoord;
      if ( sc.w <= 0.0 ) return 1.0;
      vec3 s = sc.xyz / sc.w;
      float inX = smoothstep( 0.01, 0.06, s.x ) * smoothstep( 0.01, 0.06, 1.0 - s.x );
      float inY = smoothstep( 0.01, 0.06, s.y ) * smoothstep( 0.01, 0.06, 1.0 - s.y );
      float edge = inX * inY;
      if ( edge <= 0.0 || s.z > 1.0 ) return 1.0;
      float d = unpackRGBAToDepth( texture2D( uShadowMap, s.xy ) );
      // The water surface lies within centimetres of the sand at the waterline, and the packed depth comparison turns that
      // near-coplanarity into a speckled false-shadow band along the shore. The bias is deliberately generous (about 9 cm
      // over the 23.5 m shadow range): a tree crown a metre up is still far outside it, while the beach acne goes.
      float lit = step( s.z - 0.004, d );
      float reach = 1.0 - smoothstep( 5.0, 7.0, length( p ) );
      return mix( 1.0, lit, edge * reach );
    }

    void main(){
      // Authored island coordinates: undo whatever uniform scale the parent
      // group is under (see uShrink). Everything below this line — the shore
      // field, the foam, the rim — then behaves identically at any scale.
      vec2 p = vWorldPos.xz / max(uShrink, 1e-4);
      float t = uTime;
      float d = shoreDistance(p);

      // ---- body colour: light through water, not painted bands --------------
      // The first version mixed shallow -> mid -> deep by distance from shore with two smoothsteps, which
      // drew concentric rings around the coast and read as painted rather than lit (the owner called it
      // stiff, and was right). What actually sets the colour of shallow water is that you are looking
      // THROUGH it at the sand, so the colour is a transmission problem:
      //
      //   - distance from shore is only a proxy for depth, so it is broken up by two noise fields: broad
      //     sandbars and narrow channels. The shelf then has its own shape instead of following the coast.
      //   - Beer-Lambert per channel: red is absorbed first, so a thin film over pale sand reads pale cyan
      //     and the same water two metres deeper reads blue. Per channel means the transition is a
      //     gradient, not a band.
      //   - a light side and a dark side, from which way the water sits relative to the sun: the lit half
      //     of the sea is brighter, and the island throws its own shade band onto the water away from the
      //     sun. This is the part the reference image has and the old version did not.
      float shelf = fbm2(p * 0.55 + 3.7);
      float channel = fbm2(p * 1.7 - 1.3);
      float depth = max(0.0, d) * (0.78 + 0.50 * (0.5 + 0.5 * shelf)) + 0.30 * channel + 0.05;

      vec2 radial = normalize(p + vec2(1e-5));
      float sunSide = dot(radial, normalize(uSunDir.xz + vec2(1e-5)));   // +1 lit side, -1 the shade side

      // Absorption is per channel (red goes first, blue survives): see trans below.
      // The turquoise shelf used to hit deep blue within ~2 m of depth and read from above as a hard rim round the
      // island (the owner: sea colour good, shallows' hand-off stiff; reference = a clear teal shelf that goes
      // teal -> cerulean -> navy over a long run, broken up by dark rock/sand patches on the bed). So:
      //  * the depth ramp is an exponential (1 - e^-kd), not a smoothstep: no plateau followed by a drop, a long
      //    soft tail instead;
      //  * a middle stop, cerulean, that stays saturated (a straight mix of turquoise and navy goes grey-teal);
      //  * the bed shows through further out, and carries dark patches (weed / rock) that interrupt the gradient
      //    so its edge is never one clean contour.
      float kd = 1.0 - exp(-depth * (0.62 + 0.14 * max(0.0, -sunSide)));
      vec3 azure = mix(uMid, uDeep, 0.55) * vec3(0.6, 1.0, 1.6);
      vec3 body = mix(mix(uMid, azure, smoothstep(0.0, 0.55, kd)), uDeep, smoothstep(0.35, 1.0, kd));
      vec3 trans = exp(-depth * vec3(2.8, 1.4, 0.9));
      vec3 bed = uShallow;
      float rockN = fbm2(p * 2.3 + vec2(9.1, -4.2)) * 0.7 + fbm2(p * 5.1 + vec2(-3.3, 6.7)) * 0.3;
      float rocks = smoothstep(-0.02, 0.30, rockN) * smoothstep(0.12, 0.6, d) * (1.0 - smoothstep(1.6, 3.6, d));
      bed = mix(bed, bed * vec3(0.22, 0.52, 0.80), rocks * 0.85);
      vec3 col = mix(body, bed, trans);

      // the island's own shade on the water, on the side turned away from the sun
      col *= mix(1.0, 0.84, smoothstep(0.35, 1.0, -sunSide) * (1.0 - smoothstep(0.1, 1.8, d)));
      // and the whole sea has a lit half and a cooler half
      col *= 0.94 + 0.12 * sunSide;

      // ---- the key light's shadow on the water ------------------------------
      // A tree on the shore throws its shadow out over the shallows. The sea is a hand-written shader and does not see
      // three's shadow map by itself, so the body colour is darkened here by hand. Deliberately before the sky
      // reflection: a shadow on water does not stop it reflecting the sky, it only removes the direct sun.
      float sunVis = sunShadow( p );
      if ( uShadowDebug > 0.5 ) { gl_FragColor = vec4( vec3( 1.0 - sunVis ), 1.0 ); return; }
      col *= mix( 1.0, 0.52, 1.0 - sunVis );

      // ---- surface normal -------------------------------------------------
      // The sea answers the same wind as the meadow:
      //  - swells arrive in GROUPS (a few big ones, then a quieter spell) instead of a steady train,
      //    and the whole sea is livelier in a blow than in a lull;
      //  - the small ripples are strongest exactly where a gust is crossing (the dark, rough patches
      //    sailors call cat's paws), and nearly glassy in the lulls between.
      float wg = windGust(p);
      float along = dot(p, uWindDir);
      float groups = 0.55 + 0.45 * (0.6 * sin(along * 0.42 - uWindTime * 0.50) + 0.4 * sin(along * 0.97 - uWindTime * 0.80 + 2.0));
      float swellAmp = mix(0.55, 1.15, groups) * (0.70 + 0.60 * uWindBase);
      vec2 g = swellGrad(p, t) * uWaveAmp * swellAmp + fineGrad(p, t) * (0.35 + 1.40 * wg);
      // the seabed damps the swell in the shallows
      g *= mix(0.30, 1.0, smoothstep(0.0, 1.10, d));
      // Distance fade: swellGrad is three exact cos() waves, not noise. Up
      // close that reads as travelling swells, but far from the camera —
      // where many wave periods land inside one screen pixel — the same
      // exact periodicity aliases into hard horizontal bands (a textbook
      // water-shader artefact at grazing viewing angles, confirmed by
      // disabling g entirely: the banding vanished). Real-time ocean shaders
      // handle this by rolling off high-frequency normal detail with
      // distance, the same idea as a mip chain, done here as a plain fade
      // since the frequencies are already known in closed form.
      g *= 1.0 - smoothstep(4.0, 13.0, vViewZ);
      vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
      vec3 V = normalize(cameraPosition - vWorldPos);
      float ndv = max(dot(N, V), 0.0);

      // ---- sky reflection (Schlick, F0 = 0.02 for water) ------------------
      vec3 R = reflect(-V, N);
      R.y = abs(R.y) + 0.04;
      vec3 sky = skySample(R);
      float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
      col = mix(col, sky, clamp(F * 0.92, 0.0, 0.90));

      // ---- sun glint ------------------------------------------------------
      vec3 H = normalize(V + uSunDir);
      float nh = max(dot(N, H), 0.0);
      float sparkle = smoothstep(0.25, 0.80, fbm2(p * 21.0 + vec2(t * 0.05, -t * 0.04)));
      col += uSunColor * pow(nh, 300.0) * (0.35 + 2.8 * sparkle) * uSunPower * sunVis;

      // ---- caustics, shallows only ---------------------------------------
      float causBand = smoothstep(-0.02, 0.12, d) * (1.0 - smoothstep(0.15, 2.20, d));
      col += vec3(0.60, 1.0, 0.94) * causticNet(p, t) * causBand * 0.055;

      // ---- foam -----------------------------------------------------------
      float foam = foamMask(d, p, t);
      vec3 foamCol = mix(uFoam, uHorizon, 0.18);
      col = mix(col, foamCol, foam * 0.94);

      // ---- transparency ---------------------------------------------------
      // Shallow water lets the sand seabed through; that transmission is what
      // makes a real shallow look luminous rather than painted. Foam is opaque.
      // Opaque from about a metre offshore. The seabed is only worth seeing where it is actually shallow,
      // and the remaining 3 % of a bright sand floor vs. empty sky behind was enough to draw the terrain
      // mesh's square boundary as two hard straight lines across the sea: the mix happens in linear light,
      // where a dark water body multiplied by 0.97 barely differs but a bright bed behind it does.
      float alpha = mix(0.80, 1.0, smoothstep(0.02, 1.0, d));
      alpha = mix(alpha, 0.99, foam);
      // The real seabed is a square and stops dead at uSeabedHalf (ISLAND_GRID). The body colour above already
      // models the bed analytically, so past the square nothing needs to show through: turn opaque on the way to
      // the edge (Chebyshev distance, to match the square), 0.25 m before it. Needed on top of the shelf ramp
      // because the coast lobe reaches r~4.2, so on two sides the edge is only ~0.8 m from the shore.
      float edgeSq = max(abs(p.x), abs(p.y));
      alpha = mix(alpha, 1.0, smoothstep(uSeabedHalf - 1.35, uSeabedHalf - 0.25, edgeSq));

      // ---- fog + horizon fade ---------------------------------------------
      // The same linear fog the scene uses (<fog> in App.tsx), so the water
      // fogs exactly like the island. Beyond it, a radial fade takes the disc
      // into the fog colour and then to zero alpha: the hard circular edge of
      // the water mesh is never visible, there is only water dissolving into
      // the sky.
      // the grade's light on the water (warm at sunset, blue at night)
      col *= uTint;
      // Haze is air along the path, and the sea is looked at from above: the path to a patch of water
      // 20 m away and 13 m down is 13 m of air, not 24. Fogging by the 3D view distance made the
      // descent's sea mix 10-15 % of the grade's warm haze into water that is nearly black in linear
      // light, which lifted the red channel ~40x and turned the whole sea violet. Horizontal distance
      // is the length of the air column actually crossed; at eye level it equals the view distance,
      // so the arrival framing is unchanged.
      float fogDist = length(vWorldPos.xz - cameraPosition.xz);
      float fogF = clamp((fogDist - uFogNear) / max(uFogFar - uFogNear, 1e-3), 0.0, 1.0);
      float rim = smoothstep(uRimStart, uRimEnd, length(p));
      col = mix(col, uFogColor, max(fogF, rim));
      alpha *= 1.0 - rim;

      gl_FragColor = vec4(col, alpha * uFade);
    }
  `
)

extend({ WaterMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      waterMaterial: any
    }
  }
}

export default WaterMaterial
