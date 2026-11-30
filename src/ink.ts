import * as THREE from 'three';

/**
 * Manga-ink post pass. The scene renders three times' worth of data:
 *   1. colour (toon lit) + depth
 *   2. view-space normals
 * then a fullscreen shader draws ink where normals or depth jump (silhouettes AND creases),
 * adds halftone screentone in the shade, and misregisters the colour plates toward the frame edge.
 */
const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const frag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tHeat;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uTime;
uniform float uLine;      // line width in px
uniform float uDot;       // halftone cell size in px
uniform float uThermal;   // 0..1 predator heat-vision blend
uniform vec3 uInk;
uniform vec3 uPaper;

float lin(float d) {
  float z = d * 2.0 - 1.0;
  return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec2 px = 1.0 / uRes;

  // hand-drawn wobble: re-rolled 10x/second
  float tick = floor(uTime * 10.0);
  vec2 wob = (vec2(hash(vUv * 91.0 + tick), hash(vUv * 57.0 - tick)) - 0.5) * px * 1.2;
  vec2 uv = vUv + wob;

  // --- ink lines: normal + depth discontinuities ---
  vec2 o = px * uLine;
  vec3 n0 = texture2D(tNormal, uv).rgb;
  vec3 n1 = texture2D(tNormal, uv + vec2( o.x, 0.0)).rgb;
  vec3 n2 = texture2D(tNormal, uv + vec2(-o.x, 0.0)).rgb;
  vec3 n3 = texture2D(tNormal, uv + vec2(0.0,  o.y)).rgb;
  vec3 n4 = texture2D(tNormal, uv + vec2(0.0, -o.y)).rgb;
  float d0 = lin(texture2D(tDepth, uv).r);
  float d1 = lin(texture2D(tDepth, uv + vec2( o.x, 0.0)).r);
  float d2 = lin(texture2D(tDepth, uv + vec2(-o.x, 0.0)).r);
  float d3 = lin(texture2D(tDepth, uv + vec2(0.0,  o.y)).r);
  float d4 = lin(texture2D(tDepth, uv + vec2(0.0, -o.y)).r);

  float eN = length(n1 - n0) + length(n2 - n0) + length(n3 - n0) + length(n4 - n0);
  // depth edge relative to distance so far things don't turn to soup
  float eD = (abs(d1 - d0) + abs(d2 - d0) + abs(d3 - d0) + abs(d4 - d0)) / max(d0, 0.5);
  float crease = smoothstep(0.35, 0.8, eN);          // folds >~ 40deg
  float sil    = smoothstep(0.025, 0.08, eD);         // silhouettes / occlusion
  float haze   = 1.0 - smoothstep(60.0, 160.0, d0);  // lines fade into the distance
  float line   = max(crease, sil) * mix(0.35, 1.0, haze);

  // --- colour with plate misregistration toward frame edges ---
  vec2 c = vUv - 0.5;
  float edge = dot(c, c) * 4.0;
  vec2 mis = c * edge * px * 6.0;
  vec3 col = vec3(
    texture2D(tColor, vUv + mis).r,
    texture2D(tColor, vUv).g,
    texture2D(tColor, vUv - mis).b
  );

  // --- halftone screentone in shadow ---
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float ca = 0.7071, sa = 0.7071; // 45 deg screen
  vec2 g = gl_FragCoord.xy / uDot;
  vec2 r = vec2(g.x * ca - g.y * sa, g.x * sa + g.y * ca);
  vec2 cell = fract(r) - 0.5;
  float dist = length(cell);
  float shade = 1.0 - smoothstep(0.12, 0.6, lum);     // 0 = lit, 1 = deep shade
  float radius = shade * 0.5;
  float dots = 1.0 - smoothstep(radius - 0.08, radius + 0.04, dist);
  dots *= step(0.02, shade);
  col = mix(col, col * 0.45 + uInk * 0.2, dots * 0.6);

  // paper tint + grain
  col = mix(col, col * uPaper, 0.35);
  col += (hash(gl_FragCoord.xy + tick) - 0.5) * 0.025;

  // ink on top
  col = mix(col, uInk, line);

  // vignette
  col *= 1.0 - smoothstep(0.35, 1.1, edge) * 0.35;

  // --- Predator-style Rat Vision (thermal heat signatures) ---
  if (uThermal > 0.001) {
    float cold = clamp(lum * 0.75 + (1.0 - smoothstep(4.0, 90.0, d0)) * 0.25, 0.0, 1.0);
    vec3 bg = mix(vec3(0.015, 0.03, 0.16), vec3(0.07, 0.11, 0.42), cold);
    bg = mix(bg, vec3(0.09, 0.38, 0.65), line * 0.65);
    bg *= 0.93 + 0.07 * sin(gl_FragCoord.y * 1.6);

    vec3 h0 = texture2D(tHeat, vUv).rgb;
    float hMask = step(0.02, dot(h0, h0));
    vec2 ho = px * 2.5;
    float halo =
      step(0.02, dot(texture2D(tHeat, vUv + vec2( ho.x, 0.0)).rgb, vec3(1.0))) +
      step(0.02, dot(texture2D(tHeat, vUv + vec2(-ho.x, 0.0)).rgb, vec3(1.0))) +
      step(0.02, dot(texture2D(tHeat, vUv + vec2(0.0,  ho.y)).rgb, vec3(1.0))) +
      step(0.02, dot(texture2D(tHeat, vUv + vec2(0.0, -ho.y)).rgb, vec3(1.0)));
    halo *= 0.25;

    float core = clamp(abs(h0.b * 2.0 - 1.0), 0.0, 1.0);
    vec3 hot = mix(vec3(0.88, 0.08, 0.18), vec3(1.0, 0.48, 0.05), smoothstep(0.0, 0.45, core));
    hot = mix(hot, vec3(1.0, 0.94, 0.28), smoothstep(0.45, 0.85, core));
    hot = mix(hot, vec3(1.0, 1.0, 0.94), smoothstep(0.85, 1.0, core));

    vec3 therm = bg + vec3(0.55, 0.06, 0.18) * halo * (1.0 - hMask);
    therm = mix(therm, hot, hMask);
    therm *= 1.0 - smoothstep(0.4, 1.15, edge) * 0.45;
    col = mix(col, therm, uThermal);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export const HEAT_LAYER = 1;

/** Marks an object (and its descendants) as warm-blooded so Rat Vision renders its heat signature. */
export function markHeat(obj: THREE.Object3D): void {
  obj.traverse((o) => o.layers.enable(HEAT_LAYER));
}

export class InkPipeline {
  private rtColor: THREE.WebGLRenderTarget;
  private rtNormal: THREE.WebGLRenderTarget;
  private rtHeat: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private normalMat = new THREE.MeshNormalMaterial();
  private heatMat = new THREE.MeshNormalMaterial({ depthTest: false, depthWrite: false });
  private mat: THREE.ShaderMaterial;
  private size = new THREE.Vector2();
  private thermalMix = 0;
  thermal = false;
  /** objects drawn in colour only (the sky, light beams): kept out of the normal pass so they don't get inked */
  readonly hide: THREE.Object3D[] = [];

  constructor(private renderer: THREE.WebGLRenderer) {
    const mk = () => {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
      rt.depthTexture = new THREE.DepthTexture(4, 4);
      rt.depthTexture.type = THREE.UnsignedIntType;
      rt.texture.minFilter = rt.texture.magFilter = THREE.NearestFilter;
      return rt;
    };
    this.rtColor = mk();
    this.rtNormal = mk();
    this.rtHeat = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.rtHeat.texture.minFilter = this.rtHeat.texture.magFilter = THREE.LinearFilter;
    this.rtColor.texture.minFilter = this.rtColor.texture.magFilter = THREE.LinearFilter;

    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rtColor.texture },
        tNormal: { value: this.rtNormal.texture },
        tDepth: { value: this.rtColor.depthTexture },
        tHeat: { value: this.rtHeat.texture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 300 },
        uTime: { value: 0 },
        uLine: { value: 1.2 },
        uDot: { value: 5 },
        uThermal: { value: 0 },
        uInk: { value: new THREE.Color(0x14121c) },
        uPaper: { value: new THREE.Color(0xf6ecd4) },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  resize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    const w = this.size.x, h = this.size.y;
    this.rtColor.setSize(w, h);
    this.rtNormal.setSize(w, h);
    this.rtHeat.setSize(w, h);
    this.mat.uniforms.uRes.value.set(w, h);
    // keep line weight visually constant across pixel ratios
    this.mat.uniforms.uLine.value = Math.max(1, h / 900);
    this.mat.uniforms.uDot.value = Math.max(4, Math.round(h / 190));
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number): void {
    const r = this.renderer;
    this.mat.uniforms.uNear.value = camera.near;
    this.mat.uniforms.uFar.value = camera.far;
    this.mat.uniforms.uTime.value = time;
    this.thermalMix += ((this.thermal ? 1 : 0) - this.thermalMix) * 0.22;
    if (Math.abs(this.thermalMix - (this.thermal ? 1 : 0)) < 0.005) this.thermalMix = this.thermal ? 1 : 0;
    this.mat.uniforms.uThermal.value = this.thermalMix;

    r.setRenderTarget(this.rtColor);
    r.render(scene, camera);

    const bg = scene.background;
    const fog = scene.fog;
    scene.background = null;
    scene.fog = null;
    for (const o of this.hide) o.visible = false;
    scene.overrideMaterial = this.normalMat;
    r.setRenderTarget(this.rtNormal);
    r.setClearColor(0x000000, 1);
    r.clear();
    // the normal pass never samples shadows: don't let three re-render the shadow map a second time this frame
    const shadowAuto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.render(scene, camera);
    r.shadowMap.autoUpdate = shadowAuto;
    scene.overrideMaterial = null;
    for (const o of this.hide) o.visible = true;
    scene.background = bg;
    scene.fog = fog;

    if (this.thermalMix > 0.001) {
      const prevMask = camera.layers.mask;
      camera.layers.set(HEAT_LAYER);
      scene.background = null;
      scene.fog = null;
      scene.overrideMaterial = this.heatMat;
      r.setRenderTarget(this.rtHeat);
      r.setClearColor(0x000000, 0);
      r.clear();
      r.shadowMap.autoUpdate = false;
      r.render(scene, camera);
      r.shadowMap.autoUpdate = shadowAuto;
      scene.overrideMaterial = null;
      scene.background = bg;
      scene.fog = fog;
      camera.layers.mask = prevMask;
    }

    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }
}
