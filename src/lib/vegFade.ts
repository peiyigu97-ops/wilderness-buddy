import * as THREE from 'three'

/**
 * Screen-door dissolve for the island's vegetation.
 *
 * The vegetation is dozens of independent InstancedMeshes with their own (mostly custom) materials, so it
 * cannot be faded by opacity as a group, and switching `visible` made the whole layer — trees, grass, flowers —
 * appear in one frame during the descent. Scaling it up out of the ground (tried first) reads as plants
 * *growing*, which is worse. Instead every fragment of every vegetation material is dithered against one shared
 * uniform: 0 = nothing drawn, 1 = everything. It reads as a fade, under the film grain, and costs one compare.
 *
 * The uniform is shared on purpose; only the descent drives it, and it rests at 1 (no discard at all).
 */
export const vegFade: { value: number } = { value: 1 }

const patched = new WeakSet<THREE.Material>()

const DITHER =
  'if (uVegFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uVegFade) discard;\n'

function patchMaterial(m: THREE.Material) {
  if (patched.has(m)) return
  patched.add(m)
  const prev = m.onBeforeCompile
  // three keys its program cache on onBeforeCompile.toString(); every wrapper has the same text, so the key must
  // carry the original's (otherwise two different materials could share one program)
  const prevKey = m.customProgramCacheKey()
  m.onBeforeCompile = function (shader, renderer) {
    prev.call(this, shader, renderer)
    shader.uniforms.uVegFade = vegFade
    shader.fragmentShader =
      'uniform float uVegFade;\n' + shader.fragmentShader.replace(/void\s+main\s*\(\s*\)\s*\{/, (s) => s + '\n' + DITHER)
  }
  m.customProgramCacheKey = () => prevKey + '|vegfade'
  m.needsUpdate = true
}

/** Patch every material under `root` that has not been patched yet. Cheap to call often. */
export function patchVegFade(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mat = mesh.material
    if (Array.isArray(mat)) mat.forEach(patchMaterial)
    else if (mat) patchMaterial(mat)
  })
}
