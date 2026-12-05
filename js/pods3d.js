// Vapor 073 — procedural Three.js pods.
// Built from .img2threejs/object-sculpt-spec.json (img2threejs pipeline):
//   body = filleted extrude (front / side / back material groups), mouthpiece = tapered extrude,
//   LUMA tank = lathe scaled to an elliptical section + chimney + shoulder collar,
//   TE30K display = flush glass panel, Icekng = rail + 4 instanced rhombus LEDs.
// Units: device height = 1, origin at the base centre, +Z = front.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const PRODUCTS = window.VAPOR_PRODUCTS || [];
const FONT_D = '"Barlow Condensed", "Arial Narrow", sans-serif';
const FONT_O = 'Orbitron, "Arial Black", sans-serif';

/* ---------------- shapes ---------------- */
function rrShape(w, h, tl, tr = tl, br = tl, bl = tl) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + bl, y);
  s.lineTo(x + w - br, y); s.absarc(x + w - br, y + br, br, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - tr); s.absarc(x + w - tr, y + h - tr, tr, 0, Math.PI / 2, false);
  s.lineTo(x + tl, y + h); s.absarc(x + tl, y + h - tl, tl, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + bl); s.absarc(x + bl, y + bl, bl, Math.PI, Math.PI * 1.5, false);
  return s;
}
function taperShape(wb, wt, h, r) {
  const s = new THREE.Shape();
  s.moveTo(-wb / 2, -h / 2); s.lineTo(wb / 2, -h / 2);
  s.lineTo(wt / 2, h / 2 - r); s.quadraticCurveTo(wt / 2, h / 2, wt / 2 - r, h / 2);
  s.lineTo(-wt / 2 + r, h / 2); s.quadraticCurveTo(-wt / 2, h / 2, -wt / 2, h / 2 - r);
  s.closePath();
  return s;
}
// Filleted extrude; groups: 0 = front lid, 1 = side walls + bevel, 2 = back lid.
function extrude(shape, depth, bevel, curve = 28) {
  const core = Math.max(.001, depth - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, { depth: core, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * .92, bevelSegments: 6, curveSegments: curve });
  g.translate(0, 0, -core / 2);
  const lid = g.groups[0], side = g.groups[1], half = lid.count / 2;
  g.clearGroups(); g.addGroup(0, half, 2); g.addGroup(half, half, 0); g.addGroup(side.start, side.count, 1);
  g.computeVertexNormals();
  return g;
}

/* ---------------- canvas art (front lids) ---------------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); draw(x, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function hGrad(x, w, h, stops) { const g = x.createLinearGradient(0, 0, w, 0); stops.forEach(([o, c]) => g.addColorStop(o, c)); x.fillStyle = g; x.fillRect(0, 0, w, h); }
function vText(x, txt, cx, cy, font, color, ls, dir = 1) {
  x.save(); x.translate(cx, cy); x.rotate(dir * Math.PI / 2); x.font = font; x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle';
  if ('letterSpacing' in x) x.letterSpacing = ls + 'px';
  x.fillText(txt, 0, 0); x.restore();
}
// map a lid texture onto shape coords: u = x/w + .5, v = y/h + .5
function fitLid(t, w, h) { t.repeat.set(1 / w, 1 / h); t.offset.set(.5, .5); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; }

/* ---------------- materials ---------------- */
let ENV = null;
function phys(o) { return new THREE.MeshPhysicalMaterial(Object.assign({ envMapIntensity: 1 }, o)); }

/* ---------------- builders ---------------- */
function addMouth(g, wb, wt, h, d, y, color, rough = .25) {
  const m = new THREE.Mesh(extrude(taperShape(wb, wt, h, wt * .3), d, d * .22, 16), phys({ color, roughness: rough, clearcoat: .6, clearcoatRoughness: .2 }));
  m.position.y = y + h / 2 - .004; m.name = 'mouthpiece'; g.add(m); return m;
}
function buildLumma(p) {
  const g = new THREE.Group(), P = p.pal, W = .44, BH = .58, D = .27;
  const front = (text) => fitLid(canvasTex(512, 620, (x, w, h) => {
    hGrad(x, w, h, [[0, P.b3], [.3, P.b2], [.62, P.b1], [1, P.b3]]);
    const v = x.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(255,255,255,.18)'); v.addColorStop(.5, 'rgba(255,255,255,0)'); v.addColorStop(1, 'rgba(0,0,0,.28)'); x.fillStyle = v; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(w * .12, h * .06, w * .05, h * .86);
    if (!text) return;
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = `700 ${w * .17}px ${FONT_D}`; x.fillText('DINNER', w / 2, h * .24);
    x.font = `italic ${w * .15}px "Brush Script MT","Segoe Script",cursive`; x.fillText('Lady', w * .54, h * .37);
    vText(x, 'LUMA', w * .54, h * .72, `500 ${w * .1}px "Barlow Semi Condensed",sans-serif`, 'rgba(255,255,255,.8)', w * .035, -1);
  }), W, BH);
  const body = new THREE.Mesh(extrude(rrShape(W, BH, .12, .12, .19, .19), D, .028), [
    phys({ map: front(true), roughness: p.id === 'lumma20' ? .32 : .3, metalness: p.id === 'lumma20' ? .55 : .25, clearcoat: p.id === 'lumma20' ? .2 : .6 }),
    phys({ color: P.b2, roughness: .3, metalness: p.id === 'lumma20' ? .6 : .3, clearcoat: .4 }),
    phys({ map: front(false), roughness: .32, metalness: p.id === 'lumma20' ? .55 : .25 })]);
  body.position.y = BH / 2; body.name = 'body'; g.add(body);
  // shoulder collar (seam component)
  const collar = new THREE.Mesh(extrude(rrShape(W * .8, .028, .012), D * .78, .008, 16), phys({ color: P.b3, roughness: .3, metalness: .5 }));
  collar.position.y = BH + .01; g.add(collar);
  // tank: lathe profile, elliptical section (depth/width ≈ .62)
  const prof = [[0, 0], [.165, 0], [.163, .06], [.152, .15], [.13, .24], [.105, .31], [.088, .35], [.075, .385], [.045, .405], [0, .41]].map(([r, y]) => new THREE.Vector2(r, y));
  const tank = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), phys({ color: P.tankHi, roughness: .12, metalness: 0, transparent: true, opacity: .5, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide, emissive: P.tank, emissiveIntensity: .25 }));
  tank.scale.set(1.05, 1, .66); tank.renderOrder = 2; tank.position.y = BH + .02; tank.name = 'tank'; g.add(tank);
  const chim = new THREE.Mesh(new THREE.CylinderGeometry(.024, .028, .3, 20), phys({ color: P.b3, roughness: .3, metalness: .4 }));
  chim.position.y = BH + .18; g.add(chim);
  const hl = new THREE.Mesh(new THREE.CylinderGeometry(.006, .006, .26, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .45 }));
  hl.position.set(-.012, BH + .18, .028); g.add(hl);
  return g;
}
function buildTE30() {
  const g = new THREE.Group(), W = .46, H = .82, D = .24;
  const front = (text) => fitLid(canvasTex(460, 820, (x, w, h) => {
    hGrad(x, w, h, [[0, '#b9bac8'], [.28, '#fbfbff'], [.64, '#e6e6ef'], [1, '#a5a6b6']]);
    x.fillStyle = 'rgba(255,255,255,.7)'; x.fillRect(w * .08, h * .05, w * .035, h * .9);
    if (!text) return;
    vText(x, 'ELFBAR', w * .3, h * .36, `700 ${w * .15}px ${FONT_O}`, '#1d1d26', w * .06);
    vText(x, 'TE30K', w * .46, h * .3, `600 ${w * .075}px ${FONT_D}`, '#5a5a66', 3);
  }), W, H);
  const body = new THREE.Mesh(extrude(rrShape(W, H, .06), D, .022), [
    phys({ map: front(true), roughness: .34, metalness: .12, clearcoat: .3 }),
    phys({ color: '#d4d4de', roughness: .3, metalness: .35 }),
    phys({ map: front(false), roughness: .34, metalness: .12 })]);
  body.position.y = H / 2; g.add(body);
  addMouth(g, .2, .15, .17, .13, H, '#0c0c11');
  // display (flush glass panel)
  const st = canvasTex(320, 240, (x, w, h) => {
    x.fillStyle = '#07070c'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#38e1ff'; x.lineWidth = 6; x.beginPath(); x.arc(w * .2, h * .3, 16, 0, Math.PI * 2); x.stroke();
    x.strokeRect(w * .2 - 16, h * .62, 32, 34);
    x.fillStyle = '#eaf8ff'; x.font = `700 ${h * .26}px ${FONT_O}`; x.textAlign = 'right'; x.textBaseline = 'middle';
    x.fillText('100', w * .9, h * .3); x.fillText('100', w * .9, h * .72);
  });
  const screen = new THREE.Mesh(new THREE.ShapeGeometry(rrShape(.3, .2, .03), 12), phys({ map: st, emissiveMap: st, emissive: '#ffffff', emissiveIntensity: .9, roughness: .06, clearcoat: 1 }));
  { const pos = screen.geometry.attributes.position, uv = screen.geometry.attributes.uv; for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / .3 + .5, pos.getY(i) / .2 + .5); }
  screen.position.set(.02, .2, D / 2 + .002); screen.name = 'screen'; g.add(screen);
  return g;
}
function buildIce40() {
  const g = new THREE.Group(), W = .5, H = .8, D = .28;
  const front = (text) => fitLid(canvasTex(500, 800, (x, w, h) => {
    hGrad(x, w, h, [[0, '#d9d4ee'], [.3, '#ffffff'], [.7, '#f1eefb'], [1, '#c9c3e3']]);
    x.lineCap = 'round';
    [[30, '#b9a4ff', .55, [[-.1, .95], [.3, .8], [.4, .62], [.8, .5]]], [16, '#7c4dff', .75, [[0, .78], [.35, .68], [.45, .45], [.85, .36]]],
     [22, '#c9b8ff', .5, [[-.1, .62], [.2, .56], [.35, .38], [.7, .28]]], [10, '#5b21b6', .7, [[.2, .98], [.4, .86], [.55, .74], [.9, .7]]], [6, '#8b5cf6', .8, [[.1, .5], [.25, .46], [.35, .36], [.6, .3]]]]
      .forEach(([lw, c, a, pts]) => { x.globalAlpha = a; x.strokeStyle = c; x.lineWidth = lw * w / 200; x.beginPath(); x.moveTo(pts[0][0] * w, pts[0][1] * h); x.bezierCurveTo(pts[1][0] * w, pts[1][1] * h, pts[2][0] * w, pts[2][1] * h, pts[3][0] * w, pts[3][1] * h); x.stroke(); });
    x.globalAlpha = 1;
    x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect(w * .07, h * .05, w * .03, h * .9);
    if (!text) return;
    vText(x, 'ELFBAR', w * .26, h * .38, `700 ${w * .12}px ${FONT_O}`, 'rgba(106,72,224,.85)', w * .055);
    x.fillStyle = '#4c2fb8'; x.font = `700 ${w * .07}px ${FONT_D}`; x.textAlign = 'center'; if ('letterSpacing' in x) x.letterSpacing = '4px'; x.fillText('ICEKNG', w * .42, h * .94);
  }), W, H);
  const body = new THREE.Mesh(extrude(rrShape(W, H, .07), D, .024), [
    phys({ map: front(true), roughness: .4, clearcoat: .25 }), phys({ color: '#e8e4f6', roughness: .38 }), phys({ map: front(false), roughness: .4 })]);
  body.position.y = H / 2; g.add(body);
  addMouth(g, .24, .18, .16, .16, H, '#ece8f8', .35);
  // LED rail on the front-right edge + 4 instanced rhombus LEDs (repetition system led-rhombus-array)
  const rail = new THREE.Mesh(extrude(rrShape(.075, .68, .03), .03, .008, 12), phys({ color: '#2a1a7a', roughness: .28, metalness: .1, clearcoat: .8 }));
  rail.position.set(W / 2 - .07, H / 2 - .01, D / 2 + .006); g.add(rail);
  const led = new THREE.InstancedMesh(new THREE.BoxGeometry(.034, .034, .012), new THREE.MeshStandardMaterial({ color: '#bff6ff', emissive: '#38e1ff', emissiveIntensity: 2.2, roughness: .2 }), 4);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4);
  for (let i = 0; i < 4; i++) { m.compose(new THREE.Vector3(W / 2 - .07, .62 - i * .11, D / 2 + .024), q, new THREE.Vector3(1, 1, 1)); led.setMatrixAt(i, m); }
  led.name = 'leds'; g.add(led);
  return g;
}
function buildV155() {
  const g = new THREE.Group(), W = .36, H = .82, D = .22;
  const front = (text) => fitLid(canvasTex(360, 820, (x, w, h) => {
    hGrad(x, w, h, [[0, '#0a0a0e'], [.3, '#2c2c36'], [.6, '#16161d'], [1, '#060609']]);
    if (!text) return;
    vText(x, 'IGNITE', w * .55, h * .5, `900 ${w * .27}px ${FONT_O}`, '#f5f5fa', w * .04, -1);
    vText(x, 'V155', w * .8, h * .2, `600 ${w * .09}px ${FONT_D}`, '#8a8a98', 3, -1);
    x.strokeStyle = '#f5f5fa'; x.lineWidth = 5; x.beginPath(); x.moveTo(w * .2, h * .1); x.lineTo(w * .28, h * .07); x.lineTo(w * .36, h * .1); x.stroke();
  }), W, H);
  const body = new THREE.Mesh(extrude(rrShape(W, H, .03), D, .018), [
    phys({ map: front(true), roughness: .72, metalness: 0, envMapIntensity: .55 }), phys({ color: '#15151b', roughness: .45, metalness: .35 }), phys({ map: front(false), roughness: .72, metalness: 0, envMapIntensity: .55 })]);
  body.position.y = H / 2; g.add(body);
  addMouth(g, .2, .15, .17, .13, H, '#0b0b10');
  return g;
}
function buildPod(p) {
  const g = p.model === 'lumma' ? buildLumma(p) : p.model === 'elfbar' ? buildTE30() : p.model === 'iceking' ? buildIce40() : buildV155();
  g.userData.id = p.id;
  g.traverse(o => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(mm => { mm.userData.baseOpacity = mm.opacity; }); } });
  return g;
}
// neighbours are darkened (tinting colour/env), not faded: opaque shells keep reading as solid product
function setOpacity(g, op) {
  if (g.userData.op === op) return; g.userData.op = op;
  const k = Math.pow(op, 1.6);
  g.traverse(o => {
    if (!o.isMesh) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
      if (!m.userData.baseColor) { m.userData.baseColor = m.color.clone(); m.userData.baseEnv = m.envMapIntensity ?? 1; m.userData.baseEm = m.emissiveIntensity ?? 1; }
      m.color.copy(m.userData.baseColor).multiplyScalar(k);
      if ('envMapIntensity' in m) m.envMapIntensity = m.userData.baseEnv * k;
      if ('emissiveIntensity' in m) m.emissiveIntensity = m.userData.baseEm * k;
    });
  });
}
function glowTex() {
  return canvasTex(128, 128, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
}
function lights(scene, scale = 1) {
  scene.add(new THREE.HemisphereLight('#7d7cff', '#08070f', .7));
  const key = new THREE.DirectionalLight('#f1edff', 2.1); key.position.set(-.4 * scale, .9 * scale, 1 * scale); scene.add(key);
  const rl = new THREE.DirectionalLight('#38e1ff', 1.9); rl.position.set(-1 * scale, .2 * scale, -.6 * scale); scene.add(rl);
  const rr = new THREE.DirectionalLight('#ff3fa4', 1.7); rr.position.set(1 * scale, .2 * scale, -.6 * scale); scene.add(rr);
  const fr = new THREE.DirectionalLight('#b9a8ff', .6); fr.position.set(.6 * scale, -.2 * scale, 1 * scale); scene.add(fr);
}
function makeRenderer(canvas, opts = {}) {
  const r = new THREE.WebGLRenderer(Object.assign({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }, opts));
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.outputColorSpace = THREE.SRGBColorSpace;
  r.setClearColor(0x000000, 0);
  return r;
}
function envFor(renderer) { const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(new RoomEnvironment(), .04).texture; pm.dispose(); return t; }

/* ================= HERO (orthographic, pixel space) ================= */
function createHero(canvas) {
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene(); scene.environment = envFor(renderer); lights(scene);
  const cam = new THREE.OrthographicCamera(0, 1, 0, -1, -5000, 5000);
  const gt = glowTex();
  const pods = PRODUCTS.map(p => {
    const holder = new THREE.Group(), pod = buildPod(p), spin = new THREE.Group();
    spin.add(pod); holder.add(spin);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: gt, color: p.c, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1.5, .34, 1); glow.position.set(0, 0, -.3); holder.add(glow);
    scene.add(holder);
    return { holder, spin, pod, glow, yaw: 0 };
  });
  let W = 1, H = 1;
  function resize(w, h) { W = w; H = h; renderer.setSize(w, h, false); cam.left = 0; cam.right = w; cam.top = 0; cam.bottom = -h; cam.updateProjectionMatrix(); }
  // states: [{vis, px, py, ang, op, d, hov, scale, IH}]
  function render(states, t, vel, tilt) {
    states.forEach((s, i) => {
      const o = pods[i]; o.holder.visible = s.vis; if (!s.vis) return;
      o.holder.position.set(s.px, -s.py, 0);
      o.holder.rotation.z = -(s.ang + Math.PI / 2);
      const k = s.IH * s.scale * (s.hov ? 1.035 : 1);
      o.holder.scale.setScalar(k);
      const ad = Math.abs(s.d);
      // active pod: slow turntable + cursor tilt; neighbours face the centre
      const target = ad < .5 ? Math.sin(t * .6) * .55 + tilt.x * .5 : -s.d * .55;
      o.yaw += (target + vel * .35 - o.yaw) * .12;
      o.spin.rotation.y = o.yaw;
      o.spin.rotation.x = ad < .5 ? tilt.y * .15 : 0;
      o.spin.position.y = ad < .5 ? Math.sin(t * 1.3) * .012 : 0;
      setOpacity(o.pod, Math.round(s.op * 50) / 50);
      o.glow.material.opacity = .55 * s.op * (1 - Math.min(1, ad));
    });
    renderer.render(scene, cam);
  }
  return { resize, render };
}

/* ================= DRAWER viewer (perspective, drag to spin) ================= */
function createViewer(host) {
  const canvas = document.createElement('canvas'); canvas.className = 'pv3d'; host.appendChild(canvas);
  const renderer = makeRenderer(canvas);
  const scene = new THREE.Scene(); scene.environment = envFor(renderer); lights(scene);
  const cam = new THREE.PerspectiveCamera(28, 1, .1, 20); cam.position.set(0, .5, 2.6); cam.lookAt(0, .45, 0);
  const rig = new THREE.Group(); scene.add(rig);
  let pod = null, vy = .6, ry = 0, rx = 0, tx = 0, dragging = false, lx = 0, raf = 0, on = false, intro = { s: 1, y: 0 };
  function size() { const r = host.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); cam.aspect = r.width / Math.max(1, r.height); cam.updateProjectionMatrix(); }
  function show(i) {
    if (pod) { rig.remove(pod); }
    pod = buildPod(PRODUCTS[i]); rig.add(pod); size();
    ry = -Math.PI * .9; vy = 4.2;
    if (window.gsap) { intro = { s: .75, y: .25 }; gsap.to(intro, { s: 1, y: 0, duration: 1.1, ease: 'expo.out' }); }
    if (!on) { on = true; loop(); }
  }
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!dragging) { vy += ((Math.abs(vy) > .5 ? 0 : .5) - vy) * .03; }
    ry += vy * .016;
    rig.rotation.y = ry; rig.rotation.x += (rx - rig.rotation.x) * .1;
    rig.position.y = intro.y; rig.scale.setScalar(intro.s);
    renderer.render(scene, cam);
  }
  function stop() { on = false; cancelAnimationFrame(raf); }
  host.addEventListener('pointerdown', e => { dragging = true; lx = e.clientX; host.setPointerCapture(e.pointerId); vy = 0; });
  host.addEventListener('pointermove', e => {
    const r = host.getBoundingClientRect(); rx = ((e.clientY - r.top) / r.height - .5) * .35;
    if (!dragging) return; const dx = e.clientX - lx; lx = e.clientX; ry += dx * .012; vy = dx * .9;
  });
  addEventListener('pointerup', () => { dragging = false; });
  host.addEventListener('pointerleave', () => { rx = 0; });
  addEventListener('resize', () => on && size());
  return { show, stop };
}

/* ================= snapshots for thumbnails / cart / toast ================= */
function snapshots() {
  const c = document.createElement('canvas');
  const r = makeRenderer(c, { preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(260, 520, false);
  const scene = new THREE.Scene(); scene.environment = envFor(r); lights(scene);
  const cam = new THREE.PerspectiveCamera(24, .5, .1, 20); cam.position.set(0, .62, 3.05); cam.lookAt(0, .5, 0);
  const out = {};
  PRODUCTS.forEach(p => {
    const g = buildPod(p); g.rotation.y = -.55; g.rotation.x = .04; scene.add(g);
    r.render(scene, cam); out[p.id] = c.toDataURL('image/png'); scene.remove(g);
  });
  r.dispose();
  return out;
}

/* ================= boot ================= */
(async () => {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const api = {};
    const heroCanvas = document.getElementById('pods3d');
    if (heroCanvas) api.hero = createHero(heroCanvas);
    const plate = document.getElementById('drPod');
    if (plate) api.viewer = createViewer(plate);
    api.snap = snapshots();
    window.POD3D = api;
    if (typeof window.__onPod3D === 'function') window.__onPod3D(api);
  } catch (err) {
    console.warn('[pods3d] WebGL indisponível, mantendo pods em SVG.', err);
  }
})();
