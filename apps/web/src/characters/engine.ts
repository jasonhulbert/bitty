/**
 * The character renderer. One WebGL renderer draws every character. Each frame is handed to the
 * <canvas class="character"> elements on the page, so characters can appear anywhere in the
 * layout without each needing its own WebGL context. A canvas says what it shows through its
 * data attributes: form, hue and mood.
 *
 * Motion rules worth keeping:
 *  - Phases are integrated each frame (`phase += dt * speed`). Never compute `sin(time * speed)`
 *    with a speed that changes, because the phase jumps and the motion stutters.
 *  - Activity shows as light. A busy character has faster, brighter inner light.
 */
import * as THREE from "three";

export const FORMS = ["bean", "drop", "pebble", "sprout", "halo"] as const;
export type Form = (typeof FORMS)[number];

export const MOODS = ["idle", "thinking", "tool", "writing"] as const;
export type Mood = (typeof MOODS)[number];

export const SIZE = 400;

/** The material: mostly edge and light, with a see-through middle. */
const GLASS = {
  /** How much the body hides what is behind it. */
  fill: 0.08,
  /** Strength of the bands of light that circle inside the body. */
  ribbon: 1.5,
  /** Higher is a thinner bright edge. */
  rimPower: 4.5,
  /** How bright the middle of the body is compared with its edge. */
  core: 0.2,
  /** How many small lights rise inside the body. */
  motes: 64,
};

/** Shaders write straight to the screen, so these are display values with no conversion. */
function hsl(h: number, s: number, l: number) {
  const c = new THREE.Color().setHSL((((h % 360) + 360) % 360) / 360, s, l);
  return new THREE.Vector3(c.r, c.g, c.b);
}

const asColor = (v: THREE.Vector3) => new THREE.Color().setRGB(v.x, v.y, v.z, THREE.SRGBColorSpace);

/** One hue becomes a ramp from deep to pale, drifting toward cyan as it gets lighter. */
function palette(hue: number) {
  const pale = hsl(hue - 34, 0.8, 0.84);
  return {
    deep: hsl(hue + 8, 0.95, 0.16),
    mid: hsl(hue, 0.95, 0.5),
    light: hsl(hue - 20, 0.92, 0.6),
    pale,
  };
}

const NOISE = /* glsl */ `
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;

const BODY_VERTEX = /* glsl */ `
varying vec3 vN;varying vec3 vV;varying vec3 vP;
void main(){
  vP=position;
  vec4 mv=modelViewMatrix*vec4(position,1.);
  vN=normalize(normalMatrix*normal);
  vV=normalize(-mv.xyz);
  gl_Position=projectionMatrix*mv;
}`;

/**
 * Glass with light inside it. The middle of the body is dark and see-through, the edge is bright,
 * and tilted bands of light circle the shell. Colour is premultiplied, so light adds to the page.
 */
const BODY_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uPhase,uEnergy,uPulse,uFill,uRibbon,uRimPower,uCore;
uniform vec3 uDeep,uMid,uLight,uPale;
varying vec3 vN;varying vec3 vV;varying vec3 vP;
${NOISE}
void main(){
  vec3 n=normalize(vN);
  // The far side of the body is drawn by a back-facing material, which three.js marks this way.
  #ifdef FLIP_SIDED
  n=-n;
  #endif
  float f=1.-clamp(dot(n,normalize(vV)),0.,1.);
  vec3 d=normalize(vP);
  float w=noise(vP*1.6+vec3(0.,uPhase*.3,uPhase*.17))-.5;
  float rib=0.,hot=0.;
  for(int i=0;i<3;i++){
    float k=float(i);
    vec3 ax=normalize(vec3(sin(uPhase*.29+k*2.1),cos(uPhase*.21+k*1.3)*.8+.35,sin(uPhase*.17+k*4.2)));
    float dd=dot(d,ax)+w*.4;
    rib+=exp(-dd*dd/(.02+.022*k))*(1.-.22*k);
    hot+=exp(-dd*dd/.0022);
  }
  float shell=smoothstep(0.,.62,f);
  float rim=pow(f,uRimPower);
  float lift=.5+.75*uEnergy+.35*uPulse;

  vec3 col=uDeep*uFill*(uCore+(1.-uCore)*shell);
  col+=mix(uMid,uLight,clamp(rib*.6,0.,1.))*rib*shell*uRibbon*lift*1.5;
  col+=uPale*hot*shell*uRibbon*.55*lift;
  // The edge is brightest low and to the left, as if lit from there.
  float lit=.75+.45*clamp(dot(n,normalize(vec3(-.5,-.6,.3))),-1.,1.);
  col+=mix(uLight,uPale,rim)*rim*lit*(1.05+.45*uEnergy+.3*uPulse);
  // Light pools at the bottom of the body.
  col+=uMid*smoothstep(.15,-1.,vP.y)*(1.-f)*.45*lift;

  float a=clamp(uFill*(.6+.4*shell)+rib*shell*uRibbon*.5+rim,0.,1.);
  #ifdef FLIP_SIDED
  col*=.5;a*=.55;
  #endif
  gl_FragColor=vec4(col,a);
}`;

const MOTE_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uPhase,uEnergy,uSize;
varying float vA;
void main(){
  float life=fract(seed.x+uPhase*(.05+seed.y*.06));
  float ang=seed.z*6.2832+uPhase*.25*(seed.w-.5);
  float rad=(.08+.5*seed.w)*(1.-.45*life);
  vec3 p=vec3(cos(ang)*rad,mix(-.72,.5,life),sin(ang)*rad*.8);
  vA=sin(life*3.1416)*(.45+.55*sin(uPhase*2.5+seed.x*40.))*(.45+.55*uEnergy);
  vec4 mv=modelViewMatrix*vec4(p,1.);
  gl_PointSize=(1.5+seed.y*4.5)*uSize/-mv.z;
  gl_Position=projectionMatrix*mv;
}`;

const MOTE_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uPale;
varying float vA;
void main(){
  float r=length(gl_PointCoord-.5)*2.;
  float a=smoothstep(1.,0.,r);
  gl_FragColor=vec4(uPale*a*a*vA,0.);
}`;

type Anim = {
  seed: number;
  phase: number;
  breath: number;
  float: number;
  spin: number;
  blinkAt: number;
  blinkStart: number;
  lookX: number;
  lookY: number;
  energy: number;
  tool: number;
  write: number;
};

type Live = "uPhase" | "uEnergy" | "uPulse";
type Uniforms = Record<Live, THREE.IUniform> & Record<string, THREE.IUniform>;

type Character = {
  form: Form;
  root: THREE.Group;
  body: THREE.Group;
  face: THREE.Group;
  eyes: THREE.Group[];
  mouth: THREE.Mesh;
  accessory: THREE.Group;
  accessoryY: number;
  orbit: THREE.Group;
  aura: THREE.Sprite;
  flare: THREE.Sprite;
  uniforms: Uniforms;
  bottom: number;
};

type Surface = HTMLCanvasElement & { _bitmap?: ImageBitmapRenderingContext | null };

const characters = new Map<string, Character>();
const anims = new WeakMap<HTMLCanvasElement, Anim>();
const pointer = { x: 0, y: 0 };
let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let glowMap: THREE.Texture;
let started = false;
let lastTime = 0;
let lastDraw = 0;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function init() {
  const target = new OffscreenCanvas(SIZE, SIZE);
  renderer = new THREE.WebGLRenderer({ canvas: target, alpha: true, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
  camera.position.set(0, 0.3, 7.4);
  camera.lookAt(0, 0.22, 0);

  // A soft round glow, used for auras, eye halos and the light on the floor.
  const dot = document.createElement("canvas");
  dot.width = dot.height = 128;
  const ctx = dot.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.25, "rgba(255,255,255,.45)");
    gradient.addColorStop(0.6, "rgba(255,255,255,.1)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  }
  glowMap = new THREE.CanvasTexture(dot);
}

function glow(color: THREE.Vector3, opacity: number) {
  const material = new THREE.SpriteMaterial({
    map: glowMap,
    color: asColor(color),
    opacity,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Sprite(material);
}

/** A unit sphere reshaped per form. */
function bodyGeometry(form: Form) {
  const geometry = new THREE.SphereGeometry(1, 72, 54);
  geometry.rotateY(-Math.PI / 2);
  const p = geometry.attributes.position as THREE.BufferAttribute;
  let lo = 9;
  let hi = -9;
  const boxy = (v: number) => Math.sign(v) * Math.abs(v) ** 0.66;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    if (form === "bean") {
      const k = 1.02 - 0.24 * ((y + 1) / 2);
      x *= k;
      z *= k * 0.94;
      y *= 1.14;
    } else if (form === "drop") {
      if (y > 0) {
        const m = (1 - y) ** 0.34;
        x *= m;
        z *= m;
        y *= 1 + 0.55 * y;
      } else {
        x *= 1.04;
        z *= 1.04;
      }
      y -= 0.12;
    } else if (form === "pebble") {
      x = boxy(x) * 1.02;
      y = boxy(y) * 0.94;
      z = boxy(z) * 0.9;
    } else if (form === "sprout") {
      y *= 0.94;
      x *= 1.04;
    } else {
      y *= 1.04;
      x *= 0.97;
      z *= 0.95;
    }
    p.setXYZ(i, x, y, z);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  geometry.computeVertexNormals();
  return { geometry, bottom: lo, top: hi };
}

function build(form: Form, hue: number): Character {
  const colors = palette(hue);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const uniforms: Uniforms = {
    uPhase: { value: 0 },
    uEnergy: { value: 0.3 },
    uPulse: { value: 0 },
    uFill: { value: GLASS.fill },
    uRibbon: { value: GLASS.ribbon },
    uRimPower: { value: GLASS.rimPower },
    uCore: { value: GLASS.core },
    uSize: { value: 13 },
    uDeep: { value: colors.deep },
    uMid: { value: colors.mid },
    uLight: { value: colors.light },
    uPale: { value: colors.pale },
  };
  const glass = (side: THREE.Side) =>
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: BODY_VERTEX,
      fragmentShader: BODY_FRAGMENT,
      side,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
  const front = glass(THREE.FrontSide);
  const back = glass(THREE.BackSide);

  const { geometry, bottom, top } = bodyGeometry(form);
  const far = new THREE.Mesh(geometry, back);
  far.renderOrder = 1;
  const near = new THREE.Mesh(geometry, front);
  near.renderOrder = 5;
  body.add(far, near);

  // Small lights that rise inside the body.
  const count = GLASS.motes;
  const seeds = new Float32Array(count * 4).map(() => Math.random());
  const moteGeometry = new THREE.BufferGeometry();
  moteGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  moteGeometry.setAttribute("seed", new THREE.BufferAttribute(seeds, 4));
  const motes = new THREE.Points(
    moteGeometry,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: MOTE_VERTEX,
      fragmentShader: MOTE_FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    }),
  );
  motes.frustumCulled = false;
  motes.renderOrder = 2;
  body.add(motes);

  // Features are placed by casting a ray at the body, so they sit on the surface whatever the shape.
  near.updateMatrixWorld(true);
  front.side = THREE.DoubleSide;
  const ray = new THREE.Raycaster();
  const surface = (x: number, y: number) => {
    ray.set(new THREE.Vector3(x, y, 6), new THREE.Vector3(0, 0, -1));
    return ray.intersectObject(near)[0]?.point.z ?? 0.85;
  };
  const face = new THREE.Group();
  body.add(face);
  const eyeY = form === "drop" ? -0.02 : form === "bean" ? 0.3 : 0.16;
  const eyeX = form === "pebble" ? 0.34 : 0.29;
  const ink = new THREE.MeshBasicMaterial({ color: asColor(hsl(hue - 34, 0.5, 0.95)) });
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Group();
    eye.position.set(side * eyeX, eyeY, surface(side * eyeX, eyeY) - 0.012);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 18), ink);
    ball.scale.set(0.92, 1.12, 0.34);
    ball.renderOrder = 3;
    eye.add(ball);
    const halo = glow(colors.light, 0.75);
    halo.scale.setScalar(0.62);
    halo.renderOrder = 3;
    eye.add(halo);
    face.add(eye);
    return eye;
  });
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), ink);
  mouth.position.set(0, eyeY - 0.21, surface(0, eyeY - 0.21) - 0.008);
  mouth.scale.set(1, 0.5, 0.3);
  mouth.renderOrder = 3;
  face.add(mouth);
  front.side = THREE.FrontSide;

  // Each shape wears something different.
  const lit = new THREE.MeshBasicMaterial({ color: asColor(colors.pale) });
  const accessory = new THREE.Group();
  accessory.position.y = top;
  body.add(accessory);
  const bulb = (radius: number, halo: number) => {
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), lit);
    core.renderOrder = 6;
    const shine = glow(colors.light, 0.9);
    shine.scale.setScalar(halo);
    shine.renderOrder = 6;
    group.add(core, shine);
    return group;
  };
  if (form === "bean") {
    const stalk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.02, 0.46, 8),
      new THREE.MeshBasicMaterial({ color: asColor(colors.mid), transparent: true, opacity: 0.7 }),
    );
    stalk.position.y = 0.2;
    stalk.renderOrder = 6;
    const tip = bulb(0.075, 0.7);
    tip.position.y = 0.46;
    accessory.add(stalk, tip);
    accessory.position.y = top - 0.04;
  } else if (form === "halo") {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.03, 12, 64), lit);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.3;
    ring.renderOrder = 6;
    const shine = glow(colors.mid, 0.5);
    shine.scale.set(1.9, 0.7, 1);
    shine.position.y = 0.3;
    shine.renderOrder = 6;
    accessory.add(ring, shine);
  } else if (form === "sprout") {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.rotation.z = -side * 0.55;
      pivot.userData.side = side;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glass(THREE.FrontSide));
      leaf.scale.set(0.15, 0.34, 0.07);
      leaf.position.y = 0.3;
      leaf.renderOrder = 6;
      pivot.add(leaf);
      accessory.add(pivot);
    }
    accessory.position.y = top - 0.08;
  } else if (form === "drop") {
    const moon = bulb(0.09, 0.8);
    moon.position.x = 1.32;
    accessory.add(moon);
    accessory.position.y = 0.1;
  } else {
    for (const side of [-1, 1]) {
      const nub = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), glass(THREE.FrontSide));
      nub.position.set(side * 0.46, -0.1, 0);
      nub.renderOrder = 6;
      accessory.add(nub);
    }
  }

  // Lights that circle the character while it uses a tool.
  const orbit = new THREE.Group();
  orbit.rotation.x = 0.35;
  root.add(orbit);
  for (let i = 0; i < 3; i++) {
    const light = bulb(0.045, 0.55);
    const angle = i * 2.094;
    light.position.set(Math.cos(angle) * 1.42, Math.sin(angle * 2) * 0.15, Math.sin(angle) * 1.42);
    orbit.add(light);
  }

  const aura = glow(colors.mid, 0.3);
  aura.scale.setScalar(4.4);
  aura.renderOrder = 0;
  root.add(aura);

  // Light spilling onto the floor, in place of a shadow.
  const flare = glow(colors.light, 0.8);
  flare.position.y = bottom - 0.1;
  flare.renderOrder = 0;
  const pool = glow(colors.mid, 0.55);
  pool.position.y = bottom - 0.16;
  pool.scale.set(4.6, 0.75, 1);
  pool.renderOrder = 0;
  root.add(flare, pool);

  scene.add(root);
  return {
    form,
    root,
    body,
    face,
    eyes,
    mouth,
    accessory,
    accessoryY: accessory.position.y,
    orbit,
    aura,
    flare,
    uniforms,
    bottom,
  };
}

function animFor(canvas: HTMLCanvasElement): Anim {
  let s = anims.get(canvas);
  if (!s) {
    s = {
      seed: Math.random() * 6,
      phase: Math.random() * 40,
      breath: 0,
      float: 0,
      spin: 0,
      blinkAt: 1 + Math.random() * 3,
      blinkStart: -9,
      lookX: 0,
      lookY: 0,
      energy: 0.3,
      tool: 0,
      write: 0,
    };
    anims.set(canvas, s);
  }
  return s;
}

const ENERGY: Record<Mood, number> = { idle: 0.25, thinking: 1, tool: 0.7, writing: 0.6 };

/** Advance one canvas's motion by dt seconds. */
function step(s: Anim, mood: Mood, rect: DOMRect, t: number, dt: number) {
  const ease = (rate: number) => 1 - Math.exp(-rate * dt);
  s.energy += (ENERGY[mood] - s.energy) * ease(3);
  s.tool += ((mood === "tool" ? 1 : 0) - s.tool) * ease(5);
  s.write += ((mood === "writing" ? 1 : 0) - s.write) * ease(5);
  s.phase += dt * (0.5 + 2.6 * s.energy);
  s.breath += dt * 1.9;
  s.float += dt * 1.5;
  s.spin += dt * (0.6 + 2.6 * s.energy);

  let tx: number;
  let ty: number;
  if (mood === "thinking") {
    tx = Math.sin(t * 1.1 + s.seed) * 0.55;
    ty = 0.5 + Math.sin(t * 1.7) * 0.2;
  } else {
    tx = clamp((pointer.x - (rect.left + rect.width / 2)) / 380, -1, 1);
    ty = clamp((rect.top + rect.height / 2 - pointer.y) / 380, -1, 1);
  }
  s.lookX += (tx - s.lookX) * ease(8);
  s.lookY += (ty - s.lookY) * ease(8);

  if (t > s.blinkAt) {
    s.blinkStart = t;
    s.blinkAt = t + 1.8 + Math.random() * 4.2;
  }
}

/** Apply a motion state to a character. */
function pose(ch: Character, s: Anim, t: number) {
  const since = t - s.blinkStart;
  const blink = since < 0.17 ? Math.sin((since / 0.17) * Math.PI) : 0;
  const pulse = s.write * (0.5 + 0.5 * Math.sin(t * 7)) + s.tool * (0.5 + 0.5 * Math.sin(t * 3.2));
  ch.uniforms.uPhase.value = s.phase;
  ch.uniforms.uEnergy.value = s.energy;
  ch.uniforms.uPulse.value = pulse;

  const sy = 1 + Math.sin(s.breath + s.seed) * 0.018;
  const sxz = 1 - (sy - 1) * 0.55;
  ch.body.scale.set(sxz, sy, sxz);
  const lift = Math.sin(s.float + s.seed) * 0.05 + 0.04 * s.energy;
  ch.body.position.y = (sy - 1) * -ch.bottom + lift;
  ch.root.rotation.set(-s.lookY * 0.24, s.lookX * 0.44, Math.sin(t * 0.9 + s.seed) * 0.025);
  ch.face.position.set(s.lookX * 0.065, s.lookY * 0.045, 0);
  const open = Math.max(0.07, 1 - blink);
  for (const eye of ch.eyes) eye.scale.set(1, open, 1);
  ch.mouth.scale.set(1, 0.45 + s.write * 0.5 * Math.abs(Math.sin(t * 9)), 0.3);

  const acc = ch.accessory;
  if (ch.form === "bean") {
    acc.rotation.z = -s.lookX * 0.25 + Math.sin(t * 2.2 + s.seed) * 0.07;
    acc.children[1]?.scale.setScalar(1 + 0.35 * s.energy * Math.abs(Math.sin(t * 5)));
  } else if (ch.form === "halo") {
    acc.position.y = ch.accessoryY + Math.sin(t * 1.8 + s.seed) * 0.05;
    acc.rotation.z = Math.sin(t * 1.1) * 0.08;
  } else if (ch.form === "sprout") {
    for (const pivot of acc.children) {
      pivot.rotation.z = -pivot.userData.side * (0.55 + Math.sin(t * 2 + s.seed) * 0.08);
    }
  } else if (ch.form === "drop") {
    acc.rotation.y = s.spin * 1.4;
    acc.rotation.z = 0.3;
  }
  ch.orbit.rotation.y = t * 2.6;
  ch.orbit.scale.setScalar(0.001 + s.tool);
  ch.orbit.visible = s.tool > 0.03;

  ch.aura.material.opacity = 0.07 + 0.13 * s.energy + 0.05 * pulse;
  const spread = 1 - lift * 0.6;
  ch.flare.scale.set(2.3 * spread, 0.24 * spread, 1);
  ch.flare.material.opacity = 0.45 + 0.45 * s.energy;
}

function frame(now: number) {
  requestAnimationFrame(frame);
  if (document.hidden || !renderer) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced && now - lastDraw < 500) return;
  lastDraw = now;
  const t = now / 1000;
  const dt = reduced ? 0.016 : clamp(t - lastTime || 0.016, 0.001, 0.08);
  lastTime = t;

  for (const canvas of document.querySelectorAll<Surface>("canvas.character")) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.bottom < 0 || rect.top > window.innerHeight) continue;
    const { form, hue, mood } = canvas.dataset as { form: Form; hue: string; mood: Mood };
    const key = `${form}|${hue}`;
    let ch = characters.get(key);
    if (!ch) {
      ch = build(form, Number(hue));
      characters.set(key, ch);
    }
    for (const other of characters.values()) other.root.visible = other === ch;

    const s = animFor(canvas);
    step(s, mood, rect, t, dt);
    pose(ch, s, t);
    renderer.render(scene, camera);
    if (canvas._bitmap === undefined) canvas._bitmap = canvas.getContext("bitmaprenderer");
    const bitmap = (renderer.domElement as unknown as OffscreenCanvas).transferToImageBitmap();
    canvas._bitmap?.transferFromImageBitmap(bitmap);
  }
}

/** Start the render loop. Safe to call more than once. */
export function startCharacters() {
  if (started) return;
  started = true;
  try {
    init();
  } catch {
    renderer = null;
    return;
  }
  window.addEventListener("pointermove", (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  });
  requestAnimationFrame(frame);
}
