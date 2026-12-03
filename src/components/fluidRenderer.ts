// The WebGL half of FluidHeroBackground, in its own module so Three.js (several hundred KB) is
// loaded only after the page is on screen, never in the bundle a visitor waits for.
import * as THREE from 'three'
import { fluidPixelRatio, frameDue, stepSeconds } from './fluidSchedule'

// Cursor-reactive WebGL background: a domain-warped simplex-noise flow field, in the klnda
// rose/coral palette, with a swirl distortion centered on the pointer — no camera/scene graph,
// just a full-screen shader quad (position is used directly as clip-space coordinates).

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform vec2 uResolution;
  uniform float uDark;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                        -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(i);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
      value += amplitude * snoise(p);
      p *= 2.0;
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    // Clamp the aspect correction: in a short, wide band (e.g. a slim content section) the raw
    // ratio can be 5-6:1, which stretches the noise field into one big blurry streak. Capping it
    // keeps the flow pattern's scale reasonable regardless of the section's shape.
    vec2 aspect = vec2(clamp(uResolution.x / uResolution.y, 1.0, 2.2), 1.0);
    vec2 p = (vUv - 0.5) * aspect;
    vec2 mouse = (uMouse - 0.5) * aspect;

    vec2 q = vec2(fbm(p + uTime * 0.05), fbm(p + vec2(5.2, 1.3) + uTime * 0.05));
    vec2 r = vec2(
      fbm(p + q + vec2(1.7, 9.2) + uTime * 0.08),
      fbm(p + q + vec2(8.3, 2.8) + uTime * 0.08)
    );

    float d = distance(p, mouse);
    float swirlAmount = smoothstep(0.7, 0.0, d) * 2.6;
    vec2 toMouse = p - mouse;
    float s = sin(swirlAmount);
    float c = cos(swirlAmount);
    vec2 rotated = mat2(c, s, -s, c) * toMouse + mouse;
    float f = fbm(rotated + r * 1.6);

    vec3 base = mix(vec3(0.976, 0.976, 0.984), vec3(0.055, 0.055, 0.067), uDark);
    // Light mode's "soft" was too close to base (barely-there off-white) to read as color at
    // all once the vignette faded it further — pushed to a clearly pink rose-200-ish tone so
    // the base swirl itself is visible, not just the cursor-triggered accent pop.
    vec3 soft = mix(vec3(1.0, 0.741, 0.827), vec3(0.173, 0.059, 0.11), uDark);
    vec3 accent = mix(vec3(1.0, 0.239, 0.467), vec3(1.0, 0.416, 0.541), uDark);

    float t1 = smoothstep(-0.25, 0.55, f);
    vec3 color = mix(base, soft, t1);
    float pop = smoothstep(0.35, 0.95, r.x) * smoothstep(0.55, 0.0, d);
    color = mix(color, accent, pop * 0.6);

    // Distance in plain (non-aspect-stretched) UV space, so the vignette keeps the same shape
    // relative to the box regardless of how wide or short that box is — the aspect-corrected
    // p would otherwise blow the vignette radius past the visible area on a wide, short
    // section and wash the whole thing out to the base color. Widened from 0.85: the old radius
    // faded to near-pure-base by the time it reached a box's corners (max UV-space distance is
    // ~0.71), which combined with light mode's subtle palette made the whole effect vanish
    // everywhere except a small halo near the center.
    float vignette = smoothstep(1.05, 0.0, length(vUv - 0.5));
    color = mix(base, color, vignette);

    gl_FragColor = vec4(color, 1.0);
  }
`


/**
 * Starts the animated background inside `container`. Returns the function that stops it and frees
 * the GPU resources, or undefined when WebGL is unavailable (the plain background then shows).
 */
export function startFluid(container: HTMLDivElement, themeRef: { current: string }): (() => void) | undefined {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const testCanvas = document.createElement('canvas')
  const hasWebGL = !!(testCanvas.getContext('webgl2') ?? testCanvas.getContext('webgl'))
  if (!hasWebGL) return undefined

  let renderer: THREE.WebGLRenderer
  try {
    // No antialiasing: a full-screen quad has no edges to smooth, and MSAA multiplies the cost of
    // every pixel of a shader that is already the most expensive thing on the page.
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power' })
  } catch {
    return undefined
  }

  // Drawn at reduced resolution and stretched by the browser (see FLUID_RENDER_SCALE). At full
  // device resolution the shader's 25 noise evaluations per pixel made mid-range phones drop
  // frames across the whole page, not just in the hero.
  renderer.setPixelRatio(fluidPixelRatio(window.devicePixelRatio))
  container.appendChild(renderer.domElement)
  renderer.domElement.className = 'absolute inset-0 size-full'

  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const geometry = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uDark: { value: themeRef.current === 'dark' ? 1 : 0 },
    },
  })
  scene.add(new THREE.Mesh(geometry, material))

  const target = new THREE.Vector2(0.5, 0.5)
  const current = new THREE.Vector2(0.5, 0.5)

  function resize() {
    if (!container) return
    const { clientWidth, clientHeight } = container
    renderer.setSize(clientWidth, clientHeight, false)
    material.uniforms.uResolution.value.set(clientWidth, clientHeight)
  }
  resize()
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(container)

  function onPointerMove(event: PointerEvent) {
    const rect = container!.getBoundingClientRect()
    target.set((event.clientX - rect.left) / rect.width, 1 - (event.clientY - rect.top) / rect.height)
  }
  container.addEventListener('pointermove', onPointerMove)

  let frameId = 0
  let time = 0
  let lastDrawn: number | null = null
  // Only a background the visitor can see is animated. The landing page has three of them; all
  // three used to run at once, forever, even scrolled away or in a background tab.
  let onScreen = true

  function draw(now: number) {
    const delta = stepSeconds(now, lastDrawn)
    lastDrawn = now
    time += reducedMotion ? delta * 0.05 : delta
    material.uniforms.uTime.value = time
    // Twice the old 0.06 per frame: half as many frames, the cursor swirl follows as fast as before.
    current.lerp(target, reducedMotion ? 1 : 0.12)
    material.uniforms.uMouse.value.copy(current)
    material.uniforms.uDark.value = themeRef.current === 'dark' ? 1 : 0
    renderer.render(scene, camera)
  }

  function tick(now: number) {
    frameId = 0
    if (!onScreen || document.hidden) return
    if (frameDue(now, lastDrawn)) draw(now)
    frameId = requestAnimationFrame(tick)
  }

  function resume() {
    if (frameId || !onScreen || document.hidden) return
    // The pause is not animation time: restart the step from now.
    lastDrawn = null
    frameId = requestAnimationFrame(tick)
  }

  const visibility = new IntersectionObserver((entries) => {
    onScreen = entries.some((entry) => entry.isIntersecting)
    resume()
  })
  visibility.observe(container)
  document.addEventListener('visibilitychange', resume)

  // One frame straight away, so the section never shows blank while the observer reports.
  draw(performance.now())
  resume()

  return () => {
    cancelAnimationFrame(frameId)
    visibility.disconnect()
    document.removeEventListener('visibilitychange', resume)
    resizeObserver.disconnect()
    container.removeEventListener('pointermove', onPointerMove)
    geometry.dispose()
    material.dispose()
    renderer.dispose()
    renderer.domElement.remove()
  }
}
