import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import * as SK from "three/examples/jsm/utils/SkeletonUtils.js";
import { NavGrid, seeded, type Box, type Pt } from "./crowd";
import type { HallAssets } from "../assets";
import { stepWalk } from "./walk";
import type { Actor, HallScene, HandSide, Prop, Vec3 } from "./types";
import DATA from "./scene.json";
import { DEPT, type DeptId } from "./dept";
import { dress, type Tag } from "./badge";

const W = 1920, H = 1080;
const STAFF = ["Female_Adult_01s", "Male_Adult_08o", "Female_Adult_15o", "Male_Adult_16o", "Male_Adult_08w", "Male_Adult_16b"]; // s и o: оранжевое поло; w: складская форма; b: чёрное поло руководителя
const TAGS: Tag[] = [{ name: "Настя", role: "Продавец", ink: "#ffffff", back: 0.19 }, { name: "Олег", role: "Продавец", ink: "#ffffff" }, { name: "Света", role: "Кассир", ink: "#ffffff", back: 0.29 }, { name: "Артём", role: "Старший продавец", ink: "#ffffff" }, { name: "Дима", role: "Кладовщик", ink: "#1b1d24" }, { name: "Денис", role: "Заместитель управляющего", ink: "#ffffff" }];
const GUEST = ["Male_Adult_02", "Female_Adult_05", "Male_Adult_07", "Female_Adult_07", "Male_Adult_10", "Female_Adult_14", "Male_Adult_13", "Female_Adult_09", "Male_Adult_06", "Female_Adult_01", "Male_Adult_12", "Female_Adult_04", "Male_Adult_05", "Male_Adult_14", "Female_Adult_13", "Male_Adult_11", "Male_Adult_09"];
type Clip = "walk" | "idle" | "look" | "talk" | "listen" | "sit";
type V3 = Vec3;
type Side = HandSide;
type Hand = { to: T.Vector3; goal?: V3; on: boolean; w: number };
type Person = { g: T.Group; name: string; x: number; z: number; path: Pt[]; face: Pt | null; ry: number; want: number | null; sp: number; talk: number; staff: boolean; am: number; mood: Clip; mt: number; mix?: T.AnimationMixer; act?: Record<Clip, T.AnimationAction>; seen: boolean; was: boolean; am0: number; sit: boolean; sw: number; sdy: number; seat: number; body?: T.Object3D; bones?: Record<string, T.Object3D>; hands: Record<Side, Hand>; props: Map<Side | "both", T.Object3D>; shift: Pt; sh: Pt; stool?: T.Object3D };

/** Объёмная сцена. Бросает ошибку, если WebGL не поднялся: тогда зал берёт сцену без картинки. */
export function makeScene(canvas: HTMLCanvasElement, assets: Pick<HallAssets, "people" | "bg">, seed: string): HallScene {
  const rnd = seeded(seed), grid = new NavGrid(DATA.occ as unknown as Box[]);
  const R = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, W / H, 0.3, 80), back = new T.Scene(), flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let dead = false;
  const fail = (e: unknown) => { if (!dead) console.warn("Зал:", e); };
  { R.autoClear = false; R.toneMapping = T.AgXToneMapping; R.toneMappingExposure = 1.18; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; }

  /* фон из Blender: уже готовая картинка, тон не меняем */
  const quad = (tex: T.Texture | null) => new T.ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    uniforms: { t: { value: tex }, a: { value: 1 }, u: { value: new T.Vector4(0, 0, 1, 1) }, k: { value: new T.Color(1, 1, 1) } },
    vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: "uniform sampler2D t;uniform float a;uniform vec4 u;uniform vec3 k;varying vec2 v;void main(){gl_FragColor=vec4(texture2D(t,u.xy+v*u.zw).rgb*k,a);}",
  });
  const plane = new T.PlaneGeometry(2, 2), bgM = quad(null), snapM = quad(null), bg = new T.Mesh(plane, bgM), snap = new T.Mesh(plane, snapM), over = new T.Scene();
  bg.frustumCulled = snap.frustumCulled = false; back.add(bg); over.add(snap); bg.visible = false; snap.visible = false;
  let shotTex: T.FramebufferTexture | null = null;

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
  const stop = new AbortController();
  const pack = (async () => {
    const res = await fetch(assets.people, { signal: stop.signal });
    if (!res.ok || !res.body) throw new Error("люди не загрузились: " + res.status);
    total = Number(res.headers.get("content-length")) || 12.4e6;
    const parts: Uint8Array[] = [], rd = res.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; }
    const all = new Uint8Array(got); let o2 = 0; for (const q of parts) { all.set(q, o2); o2 += q.length; }
    const n = new DataView(all.buffer).getUint32(0, true), ix = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Record<string, [number, number]>;
    total = got;
    return (k: string) => { const e = ix[k]; if (!e) throw new Error("нет файла " + k); return all.slice(4 + n + e[0], 4 + n + e[0] + e[1]); };
  })();
  pack.catch(fail);
  pack.then((file) => { if (dead) return; const t = new RGBELoader().parse(file("light.hdr").buffer as ArrayBuffer) as unknown as { data: Uint16Array; width: number; height: number; type: T.TextureDataType }; const e = new T.DataTexture(t.data, t.width, t.height, T.RGBAFormat, t.type); e.mapping = T.EquirectangularReflectionMapping; e.colorSpace = T.LinearSRGBColorSpace; e.minFilter = e.magFilter = T.LinearFilter; e.flipY = true; e.needsUpdate = true; const p = new T.PMREMGenerator(R); scene.environment = p.fromEquirectangular(e).texture; p.dispose(); e.dispose(); }).catch(fail);

  /* персонажи */
  const gl = new GLTFLoader(), tl = new T.TextureLoader(), models = new Map<string, Promise<T.Object3D>>(), clips: Record<string, Promise<T.AnimationClip[]>> = {};
  const glb = (k: string) => pack.then((file) => gl.parseAsync(file(k).buffer as ArrayBuffer, ""));
  const clipsOf = (sex: string) => (clips[sex] ??= glb(`clips_${sex}.glb`).then((g) => g.animations.map((a) => { a.tracks = a.tracks.filter((t) => t.name.endsWith(".quaternion")); return a; })));
  const tex = (file: (k: string) => Uint8Array, k: string, srgb: boolean) => { const u = URL.createObjectURL(new Blob([file(k)], { type: "image/webp" })), t = tl.load(u, () => URL.revokeObjectURL(u), undefined, () => fail(k)); t.flipY = false; t.anisotropy = 4; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
  const model = (n: string) => {
    if (!models.has(n)) models.set(n, Promise.all([pack, glb(n.replace(/[swob]$/, "") + "/m.glb")]).then(([file, g]) => {
      const own = n + "/", com = n.replace(/[swob]$/, "") + "/"; // у перекрашенных своя только ткань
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
  function person(staff?: boolean, me?: boolean, who?: string): Person {
    const tag = staff && !who ? TAGS[ns % STAFF.length] : null, name = who ?? (staff ? STAFF[ns++ % STAFF.length] : GUEST[(ng++ * 7) % GUEST.length]), g = new T.Group();
    const blob = new T.Mesh(blobG, blobM); blob.position.y = 0.006; blob.renderOrder = 1; g.add(blob);
    if (me) { const r = new T.Mesh(new T.RingGeometry(0.46, 0.56, 48), new T.MeshBasicMaterial({ color: "#ff8a1e", transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false })); r.rotation.x = -Math.PI / 2; r.position.y = 0.012; r.renderOrder = 2; g.add(r); }
    const p: Person = { g, name, x: 0, z: 0, path: [], face: null, ry: 0, want: null, sp: staff ? 1.75 : 1.2 + rnd() * 0.3, talk: 0, staff: !!staff, am: 0, mood: "idle", mt: rnd() * 6, seen: true, was: false, am0: 0, sit: false, sw: 0, sdy: 0, seat: 0.46, hands: { R: { to: new T.Vector3(), on: false, w: 0 }, L: { to: new T.Vector3(), on: false, w: 0 } }, props: new Map(), shift: [0, 0], sh: [0, 0] };
    people.add(p); scene.add(g);
    Promise.all([model(name), clipsOf(name[0] === "F" ? "f" : "m")]).then(([src, an]) => {
      if (dead || !people.has(p)) return;
      const c = SK.clone(src); g.add(c); if (tag) dress(c, tag); p.mix = new T.AnimationMixer(c); p.act = {} as Person["act"];
      for (const a of an) { const x = p.mix.clipAction(a); x.play(); x.time = rnd() * a.duration; x.setEffectiveWeight(a.name === "idle" ? 1 : 0); p.act![a.name as Clip] = x; }
      const act = p.act as Record<Clip, T.AnimationAction>;
      /* сидя таз ниже: сдвиг считаем по стопам, чтобы они остались на полу */
      const b: Record<string, T.Object3D> = {}; c.traverse((e) => { if ((e as T.Bone).isBone) b[e.name.replace(/[ ]/g, "_")] = e; }); p.bones = b; p.body = c;
      const foot = () => { c.updateWorldMatrix(true, true); return Math.min(...["Bip01_L_Foot", "Bip01_R_Foot"].map((k) => b[k]?.getWorldPosition(new T.Vector3()).y ?? 0)); };
      const only = (k: Clip) => { for (const n of Object.keys(p.act!) as Clip[]) p.act![n].setEffectiveWeight(n === k ? 1 : 0); p.mix!.update(0); };
      if (act.sit) { only("idle"); const f0 = foot(); only("sit"); p.sdy = f0 - foot(); p.seat = (b.Bip01_Pelvis?.getWorldPosition(new T.Vector3()).y ?? 0.6) + p.sdy - 0.13; only("idle"); }
    }).catch(fail);
    return p;
  }
  const kill = (p: Person) => { scene.remove(p.g); if (p.stool) scene.remove(p.stool); p.props.forEach((o2) => scene.remove(o2)); p.mix?.stopAllAction(); people.delete(p); };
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
    const all = Array.from(people);
    for (const p of all) {
      const v = stepWalk(p, all, grid, dt);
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
      p.props.forEach((e) => { e.visible = p.g.visible; });
    }
  }

  /* камеры выгружены из Blender, числа те же */
  const CAMS = DATA.cams as unknown as Record<string, { p: number[]; f: number[]; u: number[]; fov: number; sh: number }>, bgs = new Map<string, T.Texture>();
  let cur = "", want = "all", sh = 0, shW = 0, fade = 0; const grade = new T.Color(1, 1, 1);
  const load = (k: string) => { if (!bgs.has(k)) { const t = tl.load(assets.bg[k as keyof HallAssets["bg"]], () => { t.userData.ok = 1; }, undefined, () => fail("фон " + k)); t.colorSpace = T.NoColorSpace; t.generateMipmaps = false; t.minFilter = T.LinearFilter; bgs.set(k, t); } return bgs.get(k)!; };
  const setCam = () => {
    const c = CAMS["v_" + cur]; if (!c) return; cam.fov = c.fov; cam.up.set(c.u[0], c.u[1], c.u[2]); cam.position.set(c.p[0], c.p[1], c.p[2]); cam.lookAt(c.p[0] + c.f[0], c.p[1] + c.f[1], c.p[2] + c.f[2]);
    const off = cur === "all" ? sh : c.sh; cam.setViewOffset(W, H, off * W, 0, W, H); cam.updateMatrixWorld();
    bgM.uniforms.u.value.set(cur === "all" ? (320 + sh * W) / 2560 : 0, 0, cur === "all" ? W / 2560 : 1, 1);
    const s = cur === "all" ? 17 : 8.5, d = DEPT[cur as DeptId]?.c ?? [3, 0, 0]; sun.target.position.set(d[0], 0, d[2] + (cur === "all" ? 0 : 1)); sun.position.set(d[0] - 1.6, 16, d[2] + 3.2); const q = sun.shadow.camera; q.left = q.bottom = -s; q.right = q.top = s; q.near = 4; q.far = 24; q.updateProjectionMatrix();
    const ms = 2048; if (sun.shadow.mapSize.x !== ms) sun.shadow.mapSize.set(ms, ms);
  };
  const swap = () => {
    if (cur) { render(); const s = R.getDrawingBufferSize(new T.Vector2()); if (!shotTex || shotTex.image.width !== s.x || shotTex.image.height !== s.y) { shotTex?.dispose(); shotTex = new T.FramebufferTexture(s.x, s.y); } R.copyFramebufferToTexture(shotTex); snapM.uniforms.t.value = shotTex; }
    cur = want; bgM.uniforms.t.value = bgs.get(cur)!; bg.visible = true; if (cur === "all") sh = shW; setCam();
  };
  const view = (k: DeptId | "all", s: number) => { want = k in DEPT ? k : "all"; shW = Math.max(-1 / 6, Math.min(1 / 6, s)); load(want); };
  const aim = (dt: number) => {
    if (want !== cur && bgs.get(want)?.userData.ok) { swap(); fade = 1; }
    if (cur === "all" && Math.abs(sh - shW) > 1e-4) { sh += (shW - sh) * (1 - Math.exp(-dt * 5)); setCam(); }
    fade = Math.max(0, fade - dt * 2.4);
  };
  const day = (n: number) => { const g = [[1, 1, 1], [1.01, 0.985, 0.955], [0.7, 0.74, 0.86]][n] ?? [1, 1, 1]; grade.setRGB(g[0], g[1], g[2]); bgM.uniforms.k.value.copy(grade); sun.color.set("#fff3e4").multiply(grade); hemi.intensity = 0.5 * g[1]; scene.environmentIntensity = g[1]; };
  const size = (w: number, h: number, r: number) => { R.setPixelRatio(r); R.setSize(w, h, false); };
  const render = () => { if (dead || !cur) return; R.clear(); R.render(back, flat); R.render(scene, cam); if (fade > 0 && shotTex) { snap.visible = true; snapM.uniforms.a.value = fade; R.render(over, flat); } };
  const ready = () => !!bgs.get(want)?.userData.ok && Array.from(people).every((p) => p.mix);
  /* портрет снимаем прямо в зале: два кадра, на чёрном и на белом, дают чистый вырез без фона */
  const shoot = (p: Person): Promise<Blob | null> | null => {
    if (dead || !scene.environment || !p.mix || p.path.length) return null;
    const g = p.g;
    let ok = true, head: T.Object3D | null = null;
    g.traverse((e) => {
      const h = e as T.SkinnedMesh;
      if (h.isSkinnedMesh && !(h.material as T.MeshStandardMaterial).map?.image) ok = false;
      if ((e as T.Bone).isBone && !head && /head$/i.test(e.name)) head = e;
    });
    if (!ok) return null;
    const was = scene.children.map((e) => [e, e.visible] as const);
    g.updateMatrixWorld(true);
    const c = cam.clone(), v = c.position.clone();
    if (head) (head as T.Object3D).getWorldPosition(v);
    else v.set(g.position.x, 1.58, g.position.z);
    const y = v.y + 0.05, a = g.rotation.y + 0.22;
    c.clearViewOffset(); c.fov = 20; c.up.set(0, 1, 0);
    c.position.set(v.x + Math.sin(a) * 1.6, y + 0.04, v.z + Math.cos(a) * 1.6);
    c.lookAt(v.x, y, v.z); c.updateProjectionMatrix(); c.updateMatrixWorld();
    for (const [e] of was) e.visible = !!(e as T.Light).isLight || e === g;
    const PW = 440, PH = 454, k = document.createElement("canvas");
    k.width = PW; k.height = PH;
    const x = k.getContext("2d", { willReadFrequently: true });
    let out: Promise<Blob | null> | null = null;
    if (x) {
      const el = R.domElement, w = (el.height * PW) / PH;
      const [B, F] = [0, 0xffffff].map((t) => {
        R.setClearColor(t, 1); R.clear(); R.render(scene, c);
        x.drawImage(el, (el.width - w) / 2, 0, w, el.height, 0, 0, PW, PH);
        return x.getImageData(0, 0, PW, PH);
      });
      const b = B.data, f = F.data;
      for (let n = 0; n < b.length; n += 4) {
        const al = Math.max(0, Math.min(255, 255 - (f[n + 1] - b[n + 1])));
        if (al) for (let q = 0; q < 3; q++) b[n + q] = Math.min(255, (b[n + q] * 255) / al);
        b[n + 3] = al;
      }
      x.putImageData(B, 0, 0);
      out = new Promise((done) => k.toBlob(done));
    }
    for (const [e, z] of was) e.visible = z;
    R.setClearColor(0, 1);
    render();
    return out;
  };
  const dispose = () => {
    dead = true; stop.abort();
    Array.from(people).forEach(kill);
    bgs.forEach((t) => t.dispose());
    models.forEach((m) => m.then((src) => src.traverse((e) => { const h = e as T.Mesh; if (h.isMesh) { h.geometry.dispose(); const q = h.material as T.MeshStandardMaterial; q.map?.dispose(); q.normalMap?.dispose(); q.dispose(); } })).catch(() => {}));
    scene.environment?.dispose(); blobTex.dispose(); shotTex?.dispose(); R.dispose(); R.forceContextLoss();
  };
  /* после общего зала тихо подгружаем отделы, чтобы вход был мгновенным */
  const preload = () => Object.keys(DEPT).forEach(load);
  day(0);
  const P = (a: Actor) => a as Person;
  return {
    gl: true,
    person,
    place: (a, x, z) => place(P(a), x, z),
    walk: (a, x, z, face) => walk(P(a), x, z, face),
    hold: (a, k, side) => hold(P(a), k, side),
    hand: (a, side, to) => hand(P(a), side, to),
    holding: (a) => P(a).props.size > 0,
    sit: (a, on) => sit(P(a), on),
    lean: (a, x, z) => lean(P(a), x, z),
    hidden: (a) => hidden(P(a)),
    kill: (a) => kill(P(a)),
    move, view, aim, proj, day, size, render, ready, preload,
    progress: () => Math.min(1, got / total),
    portrait: (a) => shoot(P(a)),
    dispose,
  };
}
