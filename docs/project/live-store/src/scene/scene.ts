import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import * as SK from "three/examples/jsm/utils/SkeletonUtils.js";
import { NavGrid, seeded, type Box, type Pt } from "./crowd";
import DATA from "./scene.json";

const W = 1920, H = 1080;
type Dept = { n: string; c: number[]; spots: Pt[]; staff: Pt; staff2?: Pt; look: Pt };
export const DEPT: Record<string, Dept> = {
  tv: { n: "Телевизоры", c: [-8.6, 1.6, -7], spots: [[-11.6, -5.3], [-9.2, -5.0], [-8.4, -5.3], [-5.2, -5.9]], staff: [-4.9, -4.7], look: [0, -1] },
  pc: { n: "Ноутбуки и ПК", c: [0.2, 1.3, -5.8], spots: [[-2.4, -3.4], [-0.8, -3.4], [1, -3.4], [2.8, -3.4]], staff: [-3.9, -4.6], look: [0, -1] },
  big: { n: "Бытовая техника", c: [8.4, 1.8, -6.6], spots: [[5.4, -5.1], [7, -5.0], [8.8, -5.1], [10.6, -5.0]], staff: [4.1, -5.0], look: [0, -1] },
  ph: { n: "Смартфоны", c: [-8.2, 1.1, 1.2], spots: [[-10.4, 3.1], [-8.9, 3.1], [-6.8, 3.1], [-9.6, -0.8], [-7.4, -0.8]], staff: [-4.7, 1.3], look: [0, -1] },
  acc: { n: "Аксессуары", c: [0.2, 1.6, 1.4], spots: [[-2.2, 0.4], [-2.2, 2.4], [2.7, 0.4], [2.7, 2.4], [0.4, 4.2]], staff: [0.25, -1.1], look: [1, 0] },
  cash: { n: "Касса", c: [8.4, 1.2, 1], spots: [[7.4, 2.2], [6.6, 2.75], [5.7, 3.1], [4.8, 3.5], [4.0, 4.0], [3.2, 4.5], [2.5, 5.1]], staff: [7.78, 0], staff2: [10.18, 0], look: [0, -1] },
  out: { n: "Выдача заказов", c: [8.8, 1.4, 6.2], spots: [[6.5, 5.7], [6.4, 6.8], [5.5, 7.5]], staff: [8.35, 6.9], look: [1, 0] },
  wh: { n: "Склад", c: [16, 2, 0], spots: [[14, 4]], staff: [15.6, 1.4], look: [0, -1] },
};
export const DOOR: Pt = [-8.2, 7.9];
const STAFF = ["Female_Adult_01s", "Male_Adult_08", "Female_Adult_15", "Male_Adult_16", "Male_Adult_08w", "Male_Adult_16"]; // s и w: та же модель, другая ткань; w: складская форма
const GUEST = ["Male_Adult_02", "Female_Adult_05", "Male_Adult_07", "Female_Adult_07", "Male_Adult_10", "Female_Adult_14", "Male_Adult_13", "Female_Adult_09", "Male_Adult_06", "Female_Adult_01", "Male_Adult_12", "Female_Adult_04", "Male_Adult_05", "Male_Adult_14", "Female_Adult_13", "Male_Adult_11", "Male_Adult_09"];
type Clip = "walk" | "idle" | "look" | "talk" | "listen" | "sit";
type V3 = [number, number, number];
type Side = "R" | "L";
type Hand = { to: T.Vector3; goal?: V3; on: boolean; w: number };
type Prop = "box" | "card" | "note" | "slip" | "pos";
type Person = { g: T.Group; name: string; x: number; z: number; path: Pt[]; face: Pt | null; ry: number; want: number | null; sp: number; talk: number; staff: boolean; am: number; mood: Clip; mt: number; mix?: T.AnimationMixer; act?: Record<Clip, T.AnimationAction>; seen: boolean; was: boolean; am0: number; sit: boolean; sw: number; sdy: number; seat: number; body?: T.Object3D; bones?: Record<string, T.Object3D>; hands: Record<Side, Hand>; props: Map<Side | "both", T.Object3D>; shift: Pt; sh: Pt; stool?: T.Object3D };

export function make(canvas: HTMLCanvasElement, o: { keep?: boolean; base?: string; seed?: string } = {}) {
  const base = o.base ?? "a/m/", rnd = seeded(o.seed ?? "смена"), grid = new NavGrid(DATA.occ as unknown as Box[]);
  let R: T.WebGLRenderer | null = null;
  try { R = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: !!o.keep }); } catch { /* 3D недоступно: страница покажет картинку */ }
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, W / H, 0.3, 80), back = new T.Scene(), flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const errors: string[] = []; let dead = false;
  if (R) { R.autoClear = false; R.toneMapping = T.AgXToneMapping; R.toneMappingExposure = 1.18; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; }

  /* фон из Blender: уже готовая картинка, тон не меняем */
  const quad = (tex: T.Texture | null) => new T.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    uniforms: { t: { value: tex }, a: { value: 1 }, u: { value: new T.Vector4(0, 0, 1, 1) }, k: { value: new T.Color(1, 1, 1) } },
    vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: "uniform sampler2D t;uniform float a;uniform vec4 u;uniform vec3 k;varying vec2 v;void main(){gl_FragColor=vec4(texture2D(t,u.xy+v*u.zw).rgb*k,a);}",
  });
  const plane = new T.PlaneGeometry(2, 2), bgM = quad(null), snapM = quad(null), bg = new T.Mesh(plane, bgM), snap = new T.Mesh(plane, snapM), over = new T.Scene();
  bg.frustumCulled = snap.frustumCulled = false; back.add(bg); over.add(snap); bg.visible = false; snap.visible = false;
  let rt: T.WebGLRenderTarget | null = null;

  /* невидимые копии мебели: за ними люди скрываются по-настоящему */
  const box = new T.BoxGeometry(1, 1, 1), hide = new T.MeshBasicMaterial({ colorWrite: false }), occ = new T.InstancedMesh(box, hide, DATA.occ.length), m4 = new T.Matrix4();
  (DATA.occ as unknown as Box[]).forEach((b, i) => occ.setMatrixAt(i, m4.compose(new T.Vector3(b[0], b[1], b[2]), new T.Quaternion(...b[6]), new T.Vector3(b[3], b[4], b[5]))));
  occ.renderOrder = 0; occ.frustumCulled = false; scene.add(occ);
  const floor = new T.Mesh(new T.PlaneGeometry(60, 40), new T.ShadowMaterial({ opacity: 0.42 })); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.004; floor.receiveShadow = true; floor.renderOrder = 1; scene.add(floor);
  const sun = new T.DirectionalLight("#fff3e4", 1.5); sun.castShadow = true; sun.shadow.radius = 7; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
  const hemi = new T.HemisphereLight("#fff6ea", "#8b8680", 0.5); scene.add(hemi);
  /* мягкое пятно под ногами: в зале много светильников, резкой тени нет */
  const blobTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d")!, g = x.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, "rgba(0,0,0,.62)"); g.addColorStop(0.45, "rgba(0,0,0,.28)"); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })();
  const blobM = new T.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false }), blobG = new T.PlaneGeometry(1.05, 0.85); blobG.rotateX(-Math.PI / 2);

  /* люди, движения и свет лежат одним файлом: одна загрузка, есть ход в процентах */
  let got = 0, total = 1;
  const pack = (async () => {
    let res = await fetch(base + "people.bin").catch(() => null), text = false;
    if (!res || !res.ok) { res = await fetch(base + "people.json"); text = true; } // хостинг, где двоичные файлы не отдают
    if (!res.ok || !res.body) throw new Error("люди не загрузились: " + res.status);
    total = Number(res.headers.get("content-length")) || (text ? 16.6e6 : 12.4e6);
    const parts: Uint8Array[] = [], rd = res.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; }
    let all = new Uint8Array(got), o2 = 0; for (const q of parts) { all.set(q, o2); o2 += q.length; }
    if (text) { const rows = (JSON.parse(new TextDecoder().decode(all)) as string[]).map((t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0))); all = new Uint8Array(rows.reduce((n2, r) => n2 + r.length, 0)); o2 = 0; for (const r of rows) { all.set(r, o2); o2 += r.length; } }
    const n = new DataView(all.buffer).getUint32(0, true), ix = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Record<string, [number, number]>;
    total = got;
    return (k: string) => { const e = ix[k]; if (!e) throw new Error("нет файла " + k); return all.slice(4 + n + e[0], 4 + n + e[0] + e[1]); };
  })();
  pack.catch((e) => errors.push(String(e)));
  if (R) pack.then((file) => { if (!R || dead) return; const t = new RGBELoader().parse(file("light.hdr").buffer as ArrayBuffer) as unknown as { data: Uint16Array; width: number; height: number; type: T.TextureDataType }; const e = new T.DataTexture(t.data, t.width, t.height, T.RGBAFormat, t.type); e.mapping = T.EquirectangularReflectionMapping; e.colorSpace = T.LinearSRGBColorSpace; e.minFilter = e.magFilter = T.LinearFilter; e.flipY = true; e.needsUpdate = true; const p = new T.PMREMGenerator(R); scene.environment = p.fromEquirectangular(e).texture; p.dispose(); e.dispose(); }).catch((e) => errors.push(String(e)));

  /* персонажи */
  const gl = new GLTFLoader(), tl = new T.TextureLoader(), models = new Map<string, Promise<T.Object3D>>(), clips: Record<string, Promise<T.AnimationClip[]>> = {};
  const glb = (k: string) => pack.then((file) => gl.parseAsync(file(k).buffer as ArrayBuffer, ""));
  const clipsOf = (sex: string) => (clips[sex] ??= glb(`clips_${sex}.glb`).then((g) => g.animations.map((a) => { a.tracks = a.tracks.filter((t) => t.name.endsWith(".quaternion")); return a; })));
  const tex = (file: (k: string) => Uint8Array, k: string, srgb: boolean) => { const u = URL.createObjectURL(new Blob([file(k)], { type: "image/webp" })), t = tl.load(u, () => URL.revokeObjectURL(u), undefined, () => errors.push(k)); t.flipY = false; t.anisotropy = 4; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
  const model = (n: string) => {
    if (!models.has(n)) models.set(n, Promise.all([pack, glb(n.replace(/[sw]$/, "") + "/m.glb")]).then(([file, g]) => {
      const own = n + "/", com = n.replace(/[sw]$/, "") + "/"; // у перекрашенных своя только ткань
      g.scene.traverse((e) => {
        const h = e as T.SkinnedMesh; if (!h.isSkinnedMesh) return;
        const part = (h.material as T.Material).name.split(".")[0], hair = part === "opacity";
        h.material = new T.MeshStandardMaterial({ map: tex(file, (part === "body" ? own : com) + part + "_color.webp", true), normalMap: hair ? null : tex(file, com + part + "_normal.webp", false), roughness: part === "head" ? 0.62 : 0.82, envMapIntensity: 1, alphaTest: hair ? 0.4 : 0, side: hair ? T.DoubleSide : T.FrontSide });
        h.castShadow = !hair; h.frustumCulled = false; h.renderOrder = 3;
      });
      return g.scene;
    }));
    return models.get(n)!;
  };
  const people = new Set<Person>(); let ns = 0, ng = 0;
  function person(staff?: number, me?: number, who?: string): Person {
    const name = who ?? (staff ? STAFF[ns++ % STAFF.length] : GUEST[(ng++ * 7) % GUEST.length]), g = new T.Group();
    const blob = new T.Mesh(blobG, blobM); blob.position.y = 0.006; blob.renderOrder = 1; g.add(blob);
    if (me) { const r = new T.Mesh(new T.RingGeometry(0.46, 0.56, 48), new T.MeshBasicMaterial({ color: "#ff8a1e", transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false })); r.rotation.x = -Math.PI / 2; r.position.y = 0.012; r.renderOrder = 2; g.add(r); }
    const p: Person = { g, name, x: 0, z: 0, path: [], face: null, ry: 0, want: null, sp: staff ? 1.75 : 1.2 + rnd() * 0.3, talk: 0, staff: !!staff, am: 0, mood: "idle", mt: rnd() * 6, seen: true, was: false, am0: 0, sit: false, sw: 0, sdy: 0, seat: 0.46, hands: { R: { to: new T.Vector3(), on: false, w: 0 }, L: { to: new T.Vector3(), on: false, w: 0 } }, props: new Map(), shift: [0, 0], sh: [0, 0] };
    people.add(p); scene.add(g);
    if (R) Promise.all([model(name), clipsOf(name[0] === "F" ? "f" : "m")]).then(([src, an]) => {
      if (dead || !people.has(p)) return;
      const c = SK.clone(src); g.add(c); p.mix = new T.AnimationMixer(c); p.act = {} as Person["act"];
      for (const a of an) { const x = p.mix.clipAction(a); x.play(); x.time = rnd() * a.duration; x.setEffectiveWeight(a.name === "idle" ? 1 : 0); p.act![a.name as Clip] = x; }
      const act = p.act as Record<Clip, T.AnimationAction>;
      /* сидя таз ниже: сдвиг считаем по стопам, чтобы они остались на полу */
      const b: Record<string, T.Object3D> = {}; c.traverse((e) => { if ((e as T.Bone).isBone) b[e.name.replace(/[ ]/g, "_")] = e; }); p.bones = b; p.body = c;
      const foot = () => { c.updateWorldMatrix(true, true); return Math.min(...["Bip01_L_Foot", "Bip01_R_Foot"].map((k) => b[k]?.getWorldPosition(new T.Vector3()).y ?? 0)); };
      const only = (k: Clip) => { for (const n of Object.keys(p.act!) as Clip[]) p.act![n].setEffectiveWeight(n === k ? 1 : 0); p.mix!.update(0); };
      if (act.sit) { only("idle"); const f0 = foot(); only("sit"); p.sdy = f0 - foot(); p.seat = (b.Bip01_Pelvis?.getWorldPosition(new T.Vector3()).y ?? 0.6) + p.sdy - 0.13; only("idle"); }
    }).catch((e) => errors.push(String(e)));
    return p;
  }
  const kill = (p: Person) => { scene.remove(p.g); if (p.stool) scene.remove(p.stool); for (const o2 of p.props.values()) scene.remove(o2); p.mix?.stopAllAction(); people.delete(p); };
  /* руки: двухзвенная цепь дотягивается до точки, корпус чуть наклоняется вперёд */
  const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), D = new T.Vector3(), E = new T.Vector3(), F = new T.Vector3(), Q1 = new T.Quaternion(), Q2 = new T.Quaternion(), Q3 = new T.Quaternion();
  const turn = (bone: T.Object3D, from: T.Vector3, to: T.Vector3, w: number) => { Q1.setFromUnitVectors(from.normalize(), to.normalize()); bone.getWorldQuaternion(Q2); bone.parent!.getWorldQuaternion(Q3).invert(); Q1.multiply(Q2).premultiply(Q3); bone.quaternion.slerp(Q1, w); bone.updateWorldMatrix(false, true); };
  const reach = (p: Person, side: Side) => {
    const h = p.hands[side], b = p.bones!, u = b[`Bip01_${side}_UpperArm`], f = b[`Bip01_${side}_Forearm`], e = b[`Bip01_${side}_Hand`]; if (!u || !f || !e) return;
    u.getWorldPosition(A); f.getWorldPosition(B); e.getWorldPosition(C); const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    D.copy(h.to).sub(A); const d = Math.min(D.length(), (l1 + l2) * 0.985); D.normalize(); E.copy(A).addScaledVector(D, d); // цель кисти
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), out = side === "R" ? -1 : 1;
    F.set(Math.cos(p.ry) * out * 0.45, -1, -Math.sin(p.ry) * out * 0.45); F.addScaledVector(D, -F.dot(D)).normalize(); const elbow = A.clone().addScaledVector(D, x).addScaledVector(F, y);
    turn(u, B.sub(A), elbow.clone().sub(A), h.w); f.getWorldPosition(B); e.getWorldPosition(C); turn(f, C.sub(B), E.sub(B), h.w);
  };
  const mat = (c: string, rough = 0.7) => new T.MeshStandardMaterial({ color: c, roughness: rough });
  const M = { box: mat("#b98a52", 0.9), tape: mat("#d9c39a", 0.6), card: mat("#ff7a14", 0.35), note: mat("#7fa58c", 0.85), slip: mat("#f4f4f0", 0.9), pos: mat("#1c1f26", 0.45), scr: new T.MeshBasicMaterial({ color: "#9fe0ff", toneMapped: false }), seat: mat("#20242c", 0.6), leg: mat("#8d939c", 0.35) };
  const mk = (g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) => { const e = new T.Mesh(g, m); e.position.set(x, y, z); e.castShadow = true; e.renderOrder = 3; return e; };
  const prop = (k: Prop) => { const g = new T.Group();
    if (k === "box") g.add(mk(new T.BoxGeometry(0.36, 0.24, 0.27), M.box), mk(new T.BoxGeometry(0.06, 0.243, 0.273), M.tape));
    else if (k === "pos") g.add(mk(new T.BoxGeometry(0.085, 0.03, 0.17), M.pos), mk(new T.BoxGeometry(0.062, 0.004, 0.055), M.scr, 0, 0.016, 0.035));
    else g.add(mk(new T.BoxGeometry(k === "card" ? 0.09 : k === "note" ? 0.16 : 0.08, 0.004, k === "card" ? 0.058 : k === "note" ? 0.075 : 0.17), M[k]));
    return g; };
  /** взять или убрать предмет: коробка в двух руках, остальное в одной */
  const hold = (p: Person, k: Prop | null, side: Side = "R") => { type K = Side | "both"; const key: K = k === "box" ? "both" : side; for (const q of (k ? [key] : ["R", "L", "both"]) as K[]) { const e = p.props.get(q); if (e) { scene.remove(e); p.props.delete(q); } } if (k) { const e = prop(k); p.props.set(key, e); scene.add(e); } };
  const hand = (p: Person, side?: Side, to?: V3 | null) => { if (!side) { p.hands.R.on = p.hands.L.on = false; return; } const h = p.hands[side]; if (to) { if (h.w < 0.02) h.to.set(...to); h.goal = to; } h.on = !!to; };
  const sit = (p: Person, on: boolean) => { p.sit = on; };
  const lean = (p: Person, x: number, z: number) => { p.shift = [x, z]; };
  const arms = (p: Person, dt: number) => {
    const both = p.props.get("both"), fx = Math.sin(p.ry), fz = Math.cos(p.ry), k = Math.min(1, dt * 7);
    if (both) { const cy = 1.03, cx = p.g.position.x + fx * 0.4, cz = p.g.position.z + fz * 0.4; both.position.set(cx, cy, cz); both.rotation.y = p.ry; for (const [s, o2] of [["R", -1], ["L", 1]] as [Side, number][]) { const h = p.hands[s]; h.to.set(cx + fz * o2 * 0.17 - fx * 0.09, cy - 0.05, cz - fx * o2 * 0.17 - fz * 0.09); h.w += (1 - h.w) * k; } }
    else for (const s of ["R", "L"] as Side[]) { const h = p.hands[s]; if (h.on && h.goal) h.to.lerp(A.set(...h.goal), k); h.w += ((h.on ? 1 : 0) - h.w) * k; }
    const w = Math.max(p.hands.R.w, p.hands.L.w); if ((w < 0.01 && !p.props.size) || !p.bones) return;
    p.g.updateWorldMatrix(true, true);
    const sp = p.bones.Bip01_Spine1 ?? p.bones.Bip01_Spine; if (sp && !both) { let far = 0; for (const s of ["R", "L"] as Side[]) if (p.hands[s].on) far = Math.max(far, Math.hypot(p.hands[s].to.x - p.g.position.x, p.hands[s].to.z - p.g.position.z)); const ang = Math.max(0, Math.min(0.3, (far - 0.45) * 0.9)) * w; A.set(0, 1, 0); B.set(fx * Math.sin(ang), Math.cos(ang), fz * Math.sin(ang)); turn(sp, A, B, 1); }
    for (const s of ["R", "L"] as Side[]) { if (p.hands[s].w > 0.01) reach(p, s); const e = p.props.get(s), hb = p.bones[`Bip01_${s}_Hand`]; if (e && hb) { hb.getWorldPosition(e.position); e.position.x += fx * 0.1; e.position.z += fz * 0.1; e.position.y += 0.02; e.rotation.set(0, p.ry, 0); } }
  };
  const stool = () => { const g = new T.Group(), H = 0.46; g.add(mk(new T.CylinderGeometry(0.19, 0.18, 0.055, 28), M.seat, 0, H, 0), mk(new T.CylinderGeometry(0.025, 0.025, H, 12), M.leg, 0, H / 2, 0), mk(new T.CylinderGeometry(0.2, 0.21, 0.025, 28), M.leg, 0, 0.013, 0)); return g; };
  const place = (p: Person, x: number, z: number) => { [p.x, p.z] = grid.nearest(x, z); p.path = []; };
  const walk = (p: Person, x: number, z: number, face?: Pt | null) => { p.path = grid.route(p.x, p.z, x, z); p.face = face ?? null; };
  const v3 = new T.Vector3(), proj = (x: number, y: number, z: number): Pt => { v3.set(x, y, z).project(cam); return v3.z > 1 ? [-9, -9] : [(v3.x + 1) / 2, (1 - v3.y) / 2]; };

  /** Закрыт ли человек мебелью или стеной: луч от камеры к голове и к груди упирается в предмет. */
  const inv = (DATA.occ as unknown as Box[]).map((b) => ({ c: new T.Vector3(b[0], b[1], b[2]), h: [b[3] / 2, b[4] / 2, b[5] / 2], q: new T.Quaternion(...b[6]).invert() }));
  const ro = new T.Vector3(), rd = new T.Vector3(), lo = new T.Vector3(), ld = new T.Vector3();
  const blocked = (x: number, y: number, z: number) => {
    ro.copy(cam.position); rd.set(x, y, z).sub(ro);
    for (const b of inv) {
      lo.copy(ro).sub(b.c).applyQuaternion(b.q); ld.copy(rd).applyQuaternion(b.q); let a = 0, e = 0.985, ok = true;
      for (let i = 0; i < 3; i++) { const o2 = lo.getComponent(i), d = ld.getComponent(i), h = b.h[i]; if (Math.abs(d) < 1e-9) { if (Math.abs(o2) > h) { ok = false; break; } continue; } const t1 = (-h - o2) / d, t2 = (h - o2) / d; a = Math.max(a, Math.min(t1, t2)); e = Math.min(e, Math.max(t1, t2)); if (a > e) { ok = false; break; } }
      if (ok) return true;
    }
    return false;
  };
  const hidden = (p: Person) => { const k = 0.4 * p.sw; return blocked(p.g.position.x, 1.66 - k, p.g.position.z) && blocked(p.g.position.x, 1.25 - k, p.g.position.z); };

  function move(dt: number) {
    for (const p of people) {
      let v = 0;
      if (p.path.length) {
        let left = p.sp * dt;
        while (left > 0 && p.path.length) { const [u, w] = p.path[0], dx = u - p.x, dz = w - p.z, d = Math.hypot(dx, dz); if (d <= left) { p.x = u; p.z = w; left -= d; p.path.shift(); } else { p.x += (dx / d) * left; p.z += (dz / d) * left; left = 0; p.want = Math.atan2(dx, dz); } }
        v = 1;
      } else if (p.face) p.want = Math.atan2(p.face[0], p.face[1]);
      if (p.want != null) { const d = ((((p.want - p.ry + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI; p.ry += d * Math.min(1, dt * 7); }
      /* не проходим друг сквозь друга: расходимся на полплеча */
      if (v && p.path.length) {
        const [u, w] = p.path[0], l = Math.hypot(u - p.x, w - p.z) || 1, fx = (u - p.x) / l, fz = (w - p.z) / l; let moved = false;
        // у самой цели место занято: встаём рядом, не толкаемся
        if (p.path.length === 1 && l < 0.7) { for (const q of people) if (q !== p && !q.path.length && Math.hypot(q.x - u, q.z - w) < 0.6) { p.path = []; break; } }
        else for (const q of people) if (q !== p) {
          const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz); if (d > 0.6 || d < 0.001) continue;
          // только вбок: назад не толкаем, иначе двое встречных встанут
          const side = Math.sign(dx * -fz + dz * fx) || 1, k = (0.6 - d) * dt * 2.2, nx = p.x - fz * side * k, nz = p.z + fx * side * k;
          if (grid.isFree(nx, nz)) { p.x = nx; p.z = nz; moved = true; }
        }
        if (moved && p.path.length && !grid.clear(p.x, p.z, u, w)) { const e = p.path[p.path.length - 1]; p.path = grid.route(p.x, p.z, e[0], e[1]); }
      }
      { const k = Math.min(1, dt * 5), on = p.path.length ? 0 : 1; p.sh[0] += (p.shift[0] * on - p.sh[0]) * k; p.sh[1] += (p.shift[1] * on - p.sh[1]) * k; }
      p.g.position.set(p.x + p.sh[0], 0, p.z + p.sh[1]); p.g.rotation.y = p.ry; p.am += (v - p.am) * Math.min(1, dt * 7);
      p.mt -= dt; if (p.mt < 0) { p.mt = 4 + rnd() * 7; p.mood = rnd() < 0.45 ? "look" : rnd() < 0.3 ? "listen" : "idle"; }
      const [a, b] = proj(p.x, 1, p.z); p.seen = a > -0.12 && a < 1.12 && b > -0.35 && b < 1.4; p.g.visible = p.seen && !!p.mix; if (!p.seen) p.was = false;
      if (p.act && p.mix && p.seen) {
        const on: Clip = p.sit && p.act.sit ? "sit" : p.talk ? "talk" : p.mood;
        const rest = (["idle", "look", "talk", "listen", "sit"] as Clip[]).filter((k) => p.act![k]), fresh = !p.was; p.was = true;
        const ws = rest.map((k) => { const w = p.act![k].getEffectiveWeight(), to = k === on ? 1 : 0, now = p.am > 0.99 ? 0 : w / Math.max(1e-3, 1 - p.am0); return fresh ? to : now + (to - now) * Math.min(1, dt * 5); });
        if (fresh) p.am = v; const sum = ws.reduce((a2, b2) => a2 + b2, 0); // доли всегда дают единицу, иначе видна поза-заготовка с раскинутыми руками
        rest.forEach((k, i2) => p.act![k].setEffectiveWeight((1 - p.am) * (sum > 0.05 ? ws[i2] / sum : k === on ? 1 : 0))); p.am0 = p.am;
        p.act.walk.setEffectiveWeight(p.am); p.act.walk.timeScale = p.sp / (p.name[0] === "F" ? 1.3 : 1.4); p.mix.update(dt);
        p.sw = p.act.sit?.getEffectiveWeight() ?? 0; if (p.body) p.body.position.y = p.sdy * p.sw;
        arms(p, dt);
      }
      if (p.sit && !p.path.length && !p.stool) { p.stool = stool(); scene.add(p.stool); }
      if (p.stool) { const st = p.stool; if (!p.sit && p.sw < 0.35) { scene.remove(st); p.stool = undefined; } else { st.visible = p.seen; st.position.set(p.g.position.x - Math.sin(p.ry) * 0.02, 0, p.g.position.z - Math.cos(p.ry) * 0.02); st.scale.set(1, p.seat / 0.46, 1); } }
      for (const e of p.props.values()) e.visible = p.g.visible;
    }
  }

  /* камеры выгружены из Blender, числа те же */
  const CAMS = DATA.cams as unknown as Record<string, { p: number[]; f: number[]; u: number[]; fov: number; sh: number }>, bgs = new Map<string, T.Texture>();
  let cur = "", want = "all", sh = 0, shW = 0, fade = 0; const grade = new T.Color(1, 1, 1);
  const load = (k: string) => { if (!bgs.has(k)) { const t = tl.load(`${base}bg/${k}.webp`, () => { t.userData.ok = 1; }, undefined, () => errors.push("bg " + k)); t.colorSpace = T.NoColorSpace; t.generateMipmaps = false; t.minFilter = T.LinearFilter; bgs.set(k, t); } return bgs.get(k)!; };
  const setCam = () => {
    const c = CAMS["v_" + cur]; if (!c) return; cam.fov = c.fov; cam.up.set(c.u[0], c.u[1], c.u[2]); cam.position.set(c.p[0], c.p[1], c.p[2]); cam.lookAt(c.p[0] + c.f[0], c.p[1] + c.f[1], c.p[2] + c.f[2]);
    const off = cur === "all" ? sh : c.sh; cam.setViewOffset(W, H, off * W, 0, W, H); cam.updateMatrixWorld();
    bgM.uniforms.u.value.set(cur === "all" ? (320 + sh * W) / 2560 : 0, 0, cur === "all" ? W / 2560 : 1, 1);
    const s = cur === "all" ? 17 : 8.5, d = DEPT[cur]?.c ?? [3, 0, 0]; sun.target.position.set(d[0], 0, d[2] + (cur === "all" ? 0 : 1)); sun.position.set(d[0] - 1.6, 16, d[2] + 3.2); const q = sun.shadow.camera; q.left = q.bottom = -s; q.right = q.top = s; q.near = 4; q.far = 24; q.updateProjectionMatrix();
    const ms = 2048; if (sun.shadow.mapSize.x !== ms) sun.shadow.mapSize.set(ms, ms);
  };
  const swap = () => {
    if (cur && R && !o.keep) { render(); const s = R.getDrawingBufferSize(new T.Vector2()); if (!rt || rt.width !== s.x || rt.height !== s.y) { rt?.dispose(); rt = new T.WebGLRenderTarget(s.x, s.y); rt.texture.colorSpace = T.NoColorSpace; } R.copyFramebufferToTexture(rt.texture); snapM.uniforms.t.value = rt.texture; }
    cur = want; bgM.uniforms.t.value = bgs.get(cur)!; bg.visible = true; if (cur === "all") sh = shW; setCam();
  };
  const view = (k: string, s = 0, _sy = 0, now?: number | boolean) => { want = DEPT[k] ? k : "all"; shW = Math.max(-1 / 6, Math.min(1 / 6, s)); load(want); if (now) { sh = shW; } };
  const aim = (dt: number) => {
    if (want !== cur && bgs.get(want)?.userData.ok) { swap(); fade = o.keep ? 0 : 1; }
    if (cur === "all" && Math.abs(sh - shW) > 1e-4) { sh += (shW - sh) * (1 - Math.exp(-dt * 5)); setCam(); }
    fade = Math.max(0, fade - dt * 2.4);
  };
  const day = (n: number) => { const g = [[1, 1, 1], [1.01, 0.985, 0.955], [0.7, 0.74, 0.86]][n] ?? [1, 1, 1]; grade.setRGB(g[0], g[1], g[2]); bgM.uniforms.k.value.copy(grade); sun.color.set("#fff3e4").multiply(grade); hemi.intensity = 0.5 * g[1]; scene.environmentIntensity = g[1]; };
  const size = (w: number, h: number, r: number) => { R?.setPixelRatio(r); R?.setSize(w, h, false); };
  const render = () => { if (!R || !cur) return; R.clear(); R.render(back, flat); R.render(scene, cam); if (fade > 0 && rt) { snap.visible = true; snapM.uniforms.a.value = fade; R.render(over, flat); } };
  const ready = () => !!bgs.get(want)?.userData.ok && [...people].every((p) => p.mix);
  const dispose = () => { dead = true; for (const p of [...people]) kill(p); bgs.forEach((t) => t.dispose()); models.forEach((m) => m.then((s) => s.traverse((e) => { const h = e as T.Mesh; if (h.isMesh) { h.geometry.dispose(); const q = h.material as T.MeshStandardMaterial; q.map?.dispose(); q.normalMap?.dispose(); q.dispose(); } }))); rt?.dispose(); R?.dispose(); };
  /* после общего зала тихо подгружаем отделы, чтобы вход был мгновенным */
  const preload = () => Object.keys(DEPT).forEach(load);
  day(0);
  return { preload, progress: () => Math.min(1, got / total), GL: R ? 1 : 0, R, DEPT, DOOR, people, person, place, walk, hold, hand, sit, lean, hidden, kill, move, view, aim, proj, day, size, render, dispose, ready, errors, grid, scene, cam, sun, hemi, get fade() { return fade; }, info: () => R?.info.render };
}
