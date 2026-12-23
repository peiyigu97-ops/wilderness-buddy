import * as THREE from 'three'
import { shaderMaterial } from '@react-three/drei'
import { extend } from '@react-three/fiber'

/**
 * Atmospheric limb glow for the planet, as a shell slightly larger than the surface.
 *
 * The previous version lit the shell by a Fresnel term in the view/normal angle, which peaks exactly on the
 * shell's own silhouette and never returns to zero — so the glow was cut off by its own geometry in one step,
 * and the shell (1.6 % larger than the planet) left it only ~2 px of screen width at the opening framing.
 * Additively blended on black, that read as a hard bright hairline with a razor edge: the owner called it 太生硬.
 *
 * What replaces it is the shape a real limb actually has: the glow is a function of how far the view ray passes
 * ABOVE the planet's surface. For a ray through the shell at angle T to its centre, that height is
 * R·(sinT − 1/shell) of the planet radius, so it is zero at the planet's limb, maximal nowhere in particular and
 * — the point — EXACTLY zero again at the shell's own edge. The alpha therefore reaches zero before the geometry
 * ends, and no polygon silhouette can ever show.
 */
const AtmosphereMaterial = shaderMaterial(
  {
    uColor: new THREE.Color('#8fc4ff'),
    /** shell radius / planet radius; must match the mesh scale */
    uShell: 1.06,
    /** how fast the density decays with height above the limb */
    uFalloff: 2.2,
    uIntensity: 1.1
  },
  /* glsl */ `
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec3 vShellCenter;
    varying float vShellRadius;
    void main(){
      vNormal = normalize(mat3(modelMatrix) * normal);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vShellCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vShellRadius = length(mat3(modelMatrix) * position);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  /* glsl */ `
    uniform vec3 uColor;
    uniform float uShell;
    uniform float uFalloff;
    uniform float uIntensity;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec3 vShellCenter;
    varying float vShellRadius;

    void main(){
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      // BackSide geometry: interpolated normals point outward, flip so the dot is the cosine of the angle
      // between the view ray and the line to the shell's centre.
      vec3 N = -normalize(vNormal);
      float cosT = clamp(dot(viewDir, N), 0.0, 1.0);
      float sinT = sqrt(max(1.0 - cosT * cosT, 0.0));
      float inner = 1.0 / uShell;
      // 0 at the planet's limb, 1 at the shell's edge
      float t = clamp((sinT - inner) / max(1.0 - inner, 1e-4), 0.0, 1.0);
      // never zero inside the limb beyond a soft inner ramp, and exactly zero at the shell's edge
      float alpha = smoothstep(0.0, 0.10, t) * pow(1.0 - t, uFalloff) * uIntensity;
      // Late in the descent the planet is grown into the ground and the camera ends up INSIDE this shell,
      // where there is no limb to see: fade it out rather than wash the frame with a flat tint.
      alpha *= smoothstep(1.0, 1.02, length(cameraPosition - vShellCenter) / max(vShellRadius, 1e-4));
      gl_FragColor = vec4(uColor, alpha);
    }
  `
)

extend({ AtmosphereMaterial })

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      atmosphereMaterial: any
    }
  }
}

export default AtmosphereMaterial
