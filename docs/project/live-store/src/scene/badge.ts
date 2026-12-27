import * as T from "three";

/* Нашивки на форме: надпись DNS на спине и бейдж на уровне сердца. Точки ищем лучом по телу в исходной позе,
   вес берём у задетого треугольника, поэтому нашивка гнётся и двигается вместе с одеждой. */
const FONT = "R, 'DNS RotondaC', Arial, sans-serif";
const draw = (w: number, h: number, f: (c: CanvasRenderingContext2D) => void) => {
  const e = document.createElement("canvas"); e.width = w; e.height = h; const c = e.getContext("2d")!; const t = new T.CanvasTexture(e); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const paint = () => { c.clearRect(0, 0, w, h); f(c); t.needsUpdate = true; }; paint();
  document.fonts?.load(`900 40px ${FONT}`).then(() => document.fonts.load(`700 40px ${FONT}`)).then(paint).catch(() => {}); return t;
};
const backTex = (color: string) => draw(512, 200, (c) => { c.font = `900 186px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = color; c.fillText("DNS", 256, 108); });
const badgeTex = (name: string, role: string) => draw(512, 320, (c) => {
  c.fillStyle = "#fbfbf9"; c.beginPath(); c.roundRect(6, 6, 500, 308, 30); c.fill(); c.lineWidth = 5; c.strokeStyle = "#b9bdc6"; c.stroke();
  c.save(); c.clip(); c.fillStyle = "#f07a1a"; c.fillRect(0, 0, 512, 84); c.restore();
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff"; c.font = `900 60px ${FONT}`; c.fillText("DNS", 256, 48);
  const line = (t: string, y: number, px: number, wt: number, col: string) => { let s = px; do c.font = `${wt} ${s}px ${FONT}`; while (c.measureText(t).width > 460 && (s -= 2) > 20); c.fillStyle = col; c.fillText(t, 256, y); };
  line(name, 160, 104, 900, "#1d2027"); const w = role.split(" "), two = w.length > 1 && role.length > 15;
  if (two) { const k = Math.ceil(w.length / 2); line(w.slice(0, k).join(" "), 236, 46, 700, "#3b414d"); line(w.slice(k).join(" "), 282, 46, 700, "#3b414d"); } else line(role, 256, 56, 700, "#3b414d");
});

type Hit = { p: T.Vector3; i: number[]; w: number[] };
export type Tag = { name: string; role: string; ink: string; back?: number };

export function dress(root: T.Object3D, tag: Tag) {
  let body: T.SkinnedMesh | null = null; root.traverse((e) => { const h = e as T.SkinnedMesh; if (h.isSkinnedMesh && h.name !== "tag" && (!body || h.geometry.attributes.position.count > body.geometry.attributes.position.count) && !(h.material as T.MeshStandardMaterial).alphaTest) body = h; });
  if (!body) return; const m = body as T.SkinnedMesh, g = m.geometry, P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, ix = g.index!;
  /* исходная поза: точки тела в общей системе скелета */
  const pos = (n: number, v: T.Vector3) => v.fromBufferAttribute(P, n).applyMatrix4(m.bindMatrix);
  const bone = (k: string) => { const n = m.skeleton.bones.findIndex((b) => b.name.replace(/[ ]/g, "_") === k); return n < 0 ? null : new T.Vector3().setFromMatrixPosition(m.skeleton.boneInverses[n].clone().invert()); };
  const neck = bone("Bip01_Neck"), pel = bone("Bip01_Pelvis"), la = bone("Bip01_L_UpperArm"), ra = bone("Bip01_R_UpperArm"), ft = bone("Bip01_L_Foot"), toe = bone("Bip01_L_Toe0"); if (!neck || !pel || !la || !ra) return;
  const up = neck.clone().sub(pel).normalize(), left = la.clone().sub(ra); const u1 = la.distanceTo(ra); left.addScaledVector(up, -left.dot(up)).normalize(); const fwd = new T.Vector3().crossVectors(left, up).normalize();
  if (ft && toe && fwd.dot(toe.clone().sub(ft)) < 0) fwd.negate();
  const m1 = neck.distanceTo(pel) / 0.52; /* единица длины: в этих моделях от таза до шеи около 52 см */
  const mid = la.clone().add(ra).multiplyScalar(0.5), A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), H = new T.Vector3(), ray = new T.Ray(), bc = new T.Vector3();
  const cast = (o: T.Vector3, d: T.Vector3): Hit | null => {
    ray.set(o, d); let best = 1e9, r: Hit | null = null;
    for (let t = 0; t < ix.count; t += 3) { const n = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)]; pos(n[0], A); pos(n[1], B); pos(n[2], C); if (!ray.intersectTriangle(A, B, C, false, H)) continue; const l = H.distanceTo(o); if (l >= best) continue; best = l;
      T.Triangle.getBarycoord(H, A, B, C, bc); const q = bc.x > bc.y && bc.x > bc.z ? n[0] : bc.y > bc.z ? n[1] : n[2]; r = { p: H.clone(), i: [0, 1, 2, 3].map((k) => SI.getComponent(q, k)), w: [0, 1, 2, 3].map((k) => SW.getComponent(q, k)) }; }
    return r;
  };
  const patch = (c: T.Vector3, side: number, w: number, h: number, nx: number, ny: number, tex: T.Texture, lift: number, rigid: boolean, rough: number): boolean => {
    const d = fwd.clone().multiplyScalar(-side), ax = left.clone().multiplyScalar(side), V: number[] = [], U: number[] = [], S: number[] = [], Wt: number[] = [], I: number[] = []; const one = rigid ? cast(c.clone().addScaledVector(d, -m1), d) : null; if (rigid && !one) return false;
    let flat: Hit[] = [];
    if (rigid) { flat = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, y]) => cast(c.clone().addScaledVector(ax, x * w / 2).addScaledVector(up, y * h / 2).addScaledVector(d, -m1), d) ?? one!); }
    for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
      const s = x / nx, t = y / ny, o = c.clone().addScaledVector(ax, (s - 0.5) * w).addScaledVector(up, (0.5 - t) * h); let q: Hit | null, p: T.Vector3;
      if (rigid) { q = one; const dep = (k: Hit) => -k.p.clone().sub(c).dot(d), top = Math.max(dep(flat[0]), dep(flat[1]), dep(one!)), bot = Math.max(dep(flat[2]), dep(flat[3])); p = o.addScaledVector(d, -(top * (1 - t) + Math.max(bot, top - 0.02 * m1) * t) - lift); }
      else { q = cast(o.clone().addScaledVector(d, -m1), d); if (!q) return false; p = q.p.clone().addScaledVector(d, -lift); }
      V.push(p.x, p.y, p.z); U.push(s, 1 - t); S.push(...q!.i); Wt.push(...q!.w); if (x < nx && y < ny) { const n = y * (nx + 1) + x, e = n + nx + 1; I.push(n, e, n + 1, n + 1, e, e + 1); }
    }
    const G = new T.BufferGeometry(); G.setAttribute("position", new T.Float32BufferAttribute(V, 3)); G.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); G.setAttribute("skinIndex", new T.Uint16BufferAttribute(S, 4)); G.setAttribute("skinWeight", new T.Float32BufferAttribute(Wt, 4)); G.setIndex(I); G.computeVertexNormals();
    const s = new T.SkinnedMesh(G, new T.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.04, roughness: rough, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, envMapIntensity: 1 })); s.name = "tag"; s.frustumCulled = false; s.renderOrder = 4; s.receiveShadow = false;
    m.parent!.add(s); s.position.copy(m.position); s.quaternion.copy(m.quaternion); s.scale.copy(m.scale); s.updateMatrixWorld(true); s.bind(m.skeleton, new T.Matrix4()); s.bindMode = m.bindMode; return true;
  };
  const ink = backTex(tag.ink); /* на узкой спине надпись чуть меньше, под длинными волосами ниже */
  for (const w of [0.27, 0.24, 0.21, 0.18]) if (patch(mid.clone().addScaledVector(up, -(tag.back ?? 0.105) * m1), -1, w * m1, w * 0.39 * m1, 12, 5, ink, 0.005 * m1, false, 0.7)) break;
  patch(mid.clone().addScaledVector(up, -0.115 * m1).addScaledVector(left, Math.min(0.095 * m1, u1 * 0.29)), 1, 0.092 * m1, 0.0575 * m1, 3, 3, badgeTex(tag.name, tag.role), 0.006 * m1, true, 0.35);
}
