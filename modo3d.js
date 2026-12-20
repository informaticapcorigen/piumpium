/* ============================================================================
 * modo3d.js — Modo 3D en primera persona: estás sentado a la mesa del saloon
 * ----------------------------------------------------------------------------
 * Es solo otra forma de VER la partida: reglas, red, bots y voces no cambian.
 * app.js lo carga solo si el jugador lo activa (import dinámico) y llama a
 *   iniciar(tapete)  → crea la escena dentro de #tapete (false si no hay WebGL)
 *   pintar(datos)    → coloca a los rivales y rehace sus carteles
 *   activo(bool)     → enciende o apaga el bucle de dibujo
 *   evento(e)        → reacciona a los sucesos de anim.js (disparar, encogerse...)
 * Cada rival es un vaquero 3D animado (modelo «Man» de Quaternius, CC0) sentado
 * en su silla, con un sombrero y la ropa teñida a su color, y delante, sobre la
 * mesa, un cartel con su retrato, nombre, vidas y cartas. Si el modelo no carga
 * se queda en recortes de cartón con el retrato. Las fichas 2D (#rivales .tile) se quedan
 * invisibles pero se recolocan cada frame encima de cada rival, así anim.js
 * sigue sabiendo dónde está cada uno y sus animaciones se ven sobre el 3D.
 * ========================================================================== */
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { clone as clonarEsqueleto } from './vendor/SkeletonUtils.js';

let renderer, escena, camara, cont, lienzo, raiz;
const sillas = new Map();   // asiento → { grupo, carton, cartel, key, ancho }
const texturas = new Map(); // url → textura
let onTocar = () => {}, yaw = 0, encendido = false, pulso = 0;
const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), v3 = new THREE.Vector3();
const flojo = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
const movil = matchMedia('(pointer: coarse)').matches;

let base = null;            // { escena, clips } del modelo, cargado una vez
const reloj = new THREE.Clock();
const MESA_R = 1.05, SILLA_R = 1.55, ESCALA = 0.37, OJO = new THREE.Vector3(0, 1.32, 2.35);

/** Textura hecha a mano en un canvas (tablones de madera). */
function texMadera(base, veta, tablas, alto = 256) {
  const c = document.createElement('canvas'); c.width = 256; c.height = alto;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, alto);
  const w = 256 / tablas;
  for (let i = 0; i < tablas; i++) {
    g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.12})`; g.fillRect(i * w, 0, w, alto);
    g.strokeStyle = veta; g.globalAlpha = 0.35;
    for (let k = 0; k < 5; k++) { g.beginPath(); const x = i * w + Math.random() * w; g.moveTo(x, 0); g.bezierCurveTo(x + 6, alto / 3, x - 6, alto * 2 / 3, x + 3, alto); g.stroke(); }
    g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(i * w, 0, 2, alto);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tex(url) {
  if (!texturas.has(url)) {
    const t = new THREE.TextureLoader().load(url, (tt) => { const s = [...sillas.values()].find((x) => x.url === url); if (s) ajustarCarton(s, tt); });
    t.colorSpace = THREE.SRGBColorSpace; texturas.set(url, t);
  }
  return texturas.get(url);
}
function ajustarCarton(s, t) {
  if (s.modelo) return;
  const img = t.image; if (!img || !img.width) return;
  const asp = img.width / img.height, h = 0.95;
  s.carton.scale.set(h * asp, h, 1); s.carton.position.y = 0.55 + h / 2;
}

export function iniciar(tapete) {
  if (renderer) { tapete.prepend(cont); return true; }
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !flojo, powerPreference: 'low-power' });
  } catch { renderer = null; return false; }
  if (!renderer.getContext()) { renderer = null; return false; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, flojo ? 1 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !flojo && !movil;
  cont = document.createElement('div'); cont.className = 'escena3d';
  lienzo = renderer.domElement; cont.appendChild(lienzo); tapete.prepend(cont);

  escena = new THREE.Scene();
  escena.background = new THREE.Color(0x1d120b);
  escena.fog = new THREE.Fog(0x1d120b, 4.5, 9);
  camara = new THREE.PerspectiveCamera(70, 1, 0.05, 30);
  camara.position.copy(OJO);

  // Luz: ambiente cálido + lámpara colgando sobre la mesa
  escena.add(new THREE.HemisphereLight(0xffd9a0, 0x2a1608, 0.9));
  const lampara = new THREE.PointLight(0xffc070, 14, 7, 1.6); lampara.position.set(0, 2.5, 0);
  lampara.castShadow = renderer.shadowMap.enabled; lampara.shadow.mapSize.set(512, 512);
  escena.add(lampara);
  const pantallaL = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.22, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x6b3d14, side: THREE.DoubleSide }));
  pantallaL.position.set(0, 2.62, 0); escena.add(pantallaL);
  const bombilla = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2a0 }));
  bombilla.position.set(0, 2.52, 0); escena.add(bombilla);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.2), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  cable.position.set(0, 3.3, 0); escena.add(cable);

  // Suelo y paredes del saloon
  const tSuelo = texMadera('#5a3a22', '#2c1a0c', 6); tSuelo.repeat.set(5, 5);
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(8, 40), new THREE.MeshStandardMaterial({ map: tSuelo, roughness: 0.9 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; escena.add(suelo);
  const tPared = texMadera('#6e4527', '#3a2210', 8); tPared.repeat.set(10, 1.5);
  const pared = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 4, 32, 1, true), new THREE.MeshStandardMaterial({ map: tPared, side: THREE.BackSide, roughness: 1 }));
  pared.position.y = 2; escena.add(pared);
  const zocalo = new THREE.Mesh(new THREE.CylinderGeometry(4.98, 4.98, 1.0, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x3b2413, side: THREE.BackSide }));
  zocalo.position.y = 0.5; escena.add(zocalo);
  // Barra del saloon al fondo, con botellas
  const barra = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 0.6), new THREE.MeshStandardMaterial({ map: texMadera('#4a2c16', '#20120a', 10), roughness: 0.8 }));
  barra.position.set(0, 0.52, -4.3); escena.add(barra);
  const estante = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.05, 0.25), new THREE.MeshStandardMaterial({ color: 0x3b2413 }));
  estante.position.set(0, 1.75, -4.75); escena.add(estante);
  const cols = [0x2f6b3a, 0x7a3b12, 0x8a6a20, 0x30404f, 0x6b1f1f];
  for (let i = 0; i < 14; i++) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.32, 8), new THREE.MeshStandardMaterial({ color: cols[i % 5], roughness: 0.3 }));
    b.position.set(-1.4 + i * 0.215, 1.94, -4.75); escena.add(b);
  }

  // Mesa redonda de madera con tapete verde
  const mMadera = new THREE.MeshStandardMaterial({ map: texMadera('#6b3f1e', '#2a160a', 12), roughness: 0.7 });
  const tablero = new THREE.Mesh(new THREE.CylinderGeometry(MESA_R + 0.1, MESA_R + 0.1, 0.08, 48), mMadera);
  tablero.position.y = 0.74; tablero.castShadow = tablero.receiveShadow = true; escena.add(tablero);
  const fieltro = new THREE.Mesh(new THREE.CylinderGeometry(MESA_R - 0.02, MESA_R - 0.02, 0.012, 48), new THREE.MeshStandardMaterial({ color: 0x1f5e33, roughness: 1 }));
  fieltro.position.y = 0.785; fieltro.receiveShadow = true; escena.add(fieltro);
  const pata = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.32, 0.72, 16), mMadera); pata.position.y = 0.36; escena.add(pata);
  // Mazo y fichas de póker sobre el tapete
  const mazo = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.23), new THREE.MeshStandardMaterial({ color: 0x8a1c1c }));
  mazo.position.set(-0.12, 0.82, 0); mazo.rotation.y = 0.3; escena.add(mazo);
  for (let i = 0; i < 6; i++) {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.015, 16), new THREE.MeshStandardMaterial({ color: [0xb22222, 0xeeeeee, 0x1f4fa0][i % 3] }));
    f.position.set(0.22 + (i % 2) * 0.1, 0.8 + Math.floor(i / 2) * 0.016, 0.05); escena.add(f);
  }
  // Tu silla (se ve el respaldo por debajo) y tus brazos no: estás sentado aquí
  raiz = new THREE.Group(); escena.add(raiz);

  // Arrastrar gira la vista ±60°; un toque sin arrastrar elige al rival
  let x0 = null, y0 = 0, yaw0 = 0, movido = false;
  lienzo.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; yaw0 = yaw; movido = false; });
  lienzo.addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0;
    if (Math.abs(dx) > 8 || Math.abs(e.clientY - y0) > 8) movido = true;
    if (movido) yaw = Math.max(-1.05, Math.min(1.05, yaw0 + dx * 0.006));
  });
  const fin = (e) => { if (x0 !== null && !movido) tocar(e); x0 = null; };
  lienzo.addEventListener('pointerup', fin);
  lienzo.addEventListener('pointercancel', () => { x0 = null; });
  lienzo.style.touchAction = 'none';
  cargarModelo();
  return true;
}

/* ------------------------------------------------------------- vaqueros 3D */
const BRAZO_D = /^(ShoulderR|UpperArmR|LowerArmR|PalmR|MiddleHandR|Thumb1R|Thumb2R|FingersR)\./;
const PANTALON = [0x3a4a6b, 0x5a4632, 0x2e2e2e, 0x6b5a3a, 0x44553a, 0x4b3b52];
const PELO = [0x2a1a0e, 0x5b3a1a, 0x111111, 0x9a7a4a, 0x777777, 0x7a2e12];
const SOMBRERO = [0x3b2414, 0x1a1a1a, 0x8a6a42, 0xd8c8a8, 0x5a3a22, 0x2f2a24];

function cargarModelo() {
  new GLTFLoader().load('assets/3d/vaquero.glb', (g) => {
    const clip = (n) => g.animations.find((a) => a.name.endsWith(n));
    const sentado = THREE.AnimationUtils.subclip(clip('Man_Sitting'), 'sentado', 45, 240, 30);
    const solo = (c, nom, f) => new THREE.AnimationClip(nom, c.duration, c.tracks.filter((t) => f(t.name)));
    base = {
      escena: g.scene,
      cuerpo: solo(sentado, 'cuerpo', (n) => !BRAZO_D.test(n)),
      brazo: solo(sentado, 'brazo', (n) => BRAZO_D.test(n)),
      disparo: solo(clip('Man_Punch'), 'disparo', (n) => BRAZO_D.test(n)),
      muerte: clip('Man_Death'),
    };
    for (const s of sillas.values()) vestir(s);
  }, undefined, () => { /* sin modelo: siguen los recortes de cartón */ });
}

/** Sienta un vaquero en la silla s (clon del modelo base, con su ropa y sombrero). */
function vestir(s) {
  if (!base || s.modelo) return;
  const m = clonarEsqueleto(base.escena);
  m.scale.setScalar(ESCALA);
  const h = [...(s.pers || String(s.seat))].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  s.mats = [];
  m.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone(); s.mats.push(o.material);
    o.castShadow = true; o.frustumCulled = false; o.userData.seat = s.seat;
    const n = o.material.name;
    if (n === 'Shirt') { o.material.color.set(s.color || '#a33'); s.camisa = o.material; }
    else if (n === 'Pants') o.material.color.setHex(PANTALON[h % 6]);
    else if (n === 'Hair') o.material.color.setHex(PELO[(h >> 3) % 6]);
  });
  s.grupo.add(m);
  m.updateMatrixWorld(true);
  // Sombrero de vaquero, colgado del hueso de la cabeza (que viene escalado ×100 por el armazón)
  const cabeza = m.getObjectByName('Head');
  if (cabeza) {
    const ws = cabeza.getWorldScale(new THREE.Vector3());
    const mat = new THREE.MeshStandardMaterial({ color: SOMBRERO[(h >> 6) % 6], roughness: 0.85 });
    const som = new THREE.Group();
    const ala = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.015, 24), mat);
    const copa = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.14, 20), mat); copa.position.y = 0.07;
    const cinta = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.152, 0.03, 20), new THREE.MeshStandardMaterial({ color: 0x1a0f08 })); cinta.position.y = 0.025;
    som.add(ala, copa, cinta);
    som.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
    som.position.y = 0.19 / ws.y; som.rotation.x = -0.12;
    cabeza.add(som);
  }
  s.cabeza = cabeza; s.abdomen = m.getObjectByName('Abdomen');
  s.mixer = new THREE.AnimationMixer(m);
  s.acc = { cuerpo: s.mixer.clipAction(base.cuerpo), brazo: s.mixer.clipAction(base.brazo), disparo: s.mixer.clipAction(base.disparo), muerte: s.mixer.clipAction(base.muerte) };
  s.acc.disparo.setLoop(THREE.LoopOnce); s.acc.disparo.clampWhenFinished = true;
  s.acc.muerte.setLoop(THREE.LoopOnce); s.acc.muerte.clampWhenFinished = true;
  s.acc.cuerpo.play(); s.acc.brazo.play();
  s.mixer.update(0.01);
  s.modelo = m; s.fase = Math.random() * 6;
  s.carton.visible = false; s.carton.position.set(0, 0.95, -0.12);
  if (s.muerto) morir(s, true);
}

function morir(s, yaEstaba) {
  s.muerto = true;
  if (!s.modelo) return;
  s.acc.cuerpo.stop(); s.acc.brazo.stop(); s.acc.disparo.stop();
  const a = s.acc.muerte; a.reset().play();
  if (yaEstaba) a.time = base.muerte.duration;
}
function revivir(s) {
  s.muerto = false;
  if (!s.modelo) return;
  s.acc.muerte.stop(); s.acc.cuerpo.reset().play(); s.acc.brazo.reset().play();
}

/** Mira (gira el cuerpo en la silla) hacia un asiento durante ms milisegundos. */
function mirarA(s, seat, ms, tope = 1.0) {
  const p = posAsiento(seat); if (!p) return;
  const l = s.grupo.worldToLocal(p.clone());
  s.giroForzado = { ang: Math.max(-tope, Math.min(tope, Math.atan2(l.x, l.z))), hasta: performance.now() + ms };
}
function posAsiento(seat) {
  if (seat === yoSeat) return new THREE.Vector3(OJO.x, 0, OJO.z);
  const s = sillas.get(seat); return s ? s.grupo.position : null;
}
function disparar(s, a) {
  if (!s || !s.modelo || s.muerto) return;
  if (a != null) mirarA(s, a, 1400, 1.5);
  const { disparo, brazo } = s.acc;
  disparo.reset().setEffectiveWeight(1).fadeIn(0.12).play(); brazo.fadeOut(0.12);
  clearTimeout(s.tDisparo);
  s.tDisparo = setTimeout(() => { disparo.fadeOut(0.25); brazo.reset().fadeIn(0.25).play(); }, 900);
}
function golpe(s, fuerza = 1) {
  if (!s) { if (fuerza) temblor = 0.35 * fuerza; return; }
  s.golpe = { t0: performance.now(), f: fuerza };
}
let temblor = 0, yoSeat = -1;

/** Sucesos de anim.js (game-rules.js → s.anims) traducidos a gestos en 3D. */
export function evento(e) {
  const S = (i) => (i === yoSeat ? null : sillas.get(i));
  switch (e.t) {
    case 'tiro': case 'duelo_resp': disparar(S(e.de), e.a); break;
    case 'rafaga': case 'emboscada': disparar(S(e.de), null); break;
    case 'duelo': { const a = S(e.de), b = S(e.a); if (a) mirarA(a, e.a, 2500, 1.5); if (b) mirarA(b, e.de, 2500, 1.5); break; }
    case 'herida': golpe(S(e.a), 1); break;
    case 'explota': golpe(S(e.a), 2); break;
    case 'esquiva': case 'libra': { const s = S(e.a); if (s) s.esquiva = performance.now(); break; }
    case 'roba': case 'desarme': { const s = S(e.de); if (s && e.a != null) mirarA(s, e.a, 1200); break; }
    case 'muerte': { const s = S(e.a); if (s && !s.muerto) morir(s); break; }
    default: break;
  }
}

function tocar(e) {
  const r = lienzo.getBoundingClientRect();
  v2.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(v2, camara);
  const hit = ray.intersectObjects([...sillas.values()].flatMap((s) => [s.carton, s.cartel, s.silla]), false)[0];
  if (hit) onTocar(hit.object.userData.seat);
}

function crearSilla(seat) {
  const grupo = new THREE.Group();
  const mSilla = new THREE.MeshStandardMaterial({ color: 0x4a2a14, roughness: 0.8 });
  const silla = new THREE.Group();
  const asiento = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.45), mSilla); asiento.position.set(0, 0.36, -0.2);
  const respaldo = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), mSilla); respaldo.position.set(0, 0.68, -0.43);
  silla.add(asiento, respaldo);
  for (const [x, z] of [[-0.21, -0.39], [0.21, -0.39], [-0.21, -0.01], [0.21, -0.01]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.04), mSilla); p.position.set(x, 0.18, z); silla.add(p); }
  silla.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.seat = seat; } });
  // El raycast de la silla se hace contra una caja invisible que la envuelve
  const caja = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.6, 0.7), new THREE.MeshBasicMaterial({ visible: false }));
  caja.position.set(0, 0.8, -0.15); caja.userData.seat = seat; silla.add(caja);
  const carton = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, roughness: 0.9 }));
  carton.scale.set(0.8, 0.95, 1); carton.position.set(0, 1.03, 0); carton.userData.seat = seat; carton.castShadow = true;
  const cartelC = document.createElement('canvas'); cartelC.width = 400; cartelC.height = 128;
  const cartelT = new THREE.CanvasTexture(cartelC); cartelT.colorSpace = THREE.SRGBColorSpace;
  // Cartel con retrato, de pie sobre el borde de la mesa delante de su sitio (encima de la cabeza si no hay modelo)
  const cartel = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.2), new THREE.MeshBasicMaterial({ map: cartelT, transparent: true, depthTest: false }));
  cartel.position.set(0, 0.95, SILLA_R - MESA_R + 0.08); cartel.renderOrder = 10; cartel.userData.seat = seat;
  const aro = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.44, 32), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
  aro.rotation.x = -Math.PI / 2; aro.position.set(0, 0.02, -0.15); aro.visible = false;
  grupo.add(silla, carton, cartel, aro);
  raiz.add(grupo);
  const s = { seat, grupo, silla: caja, carton, cartel, cartelC, cartelT, aro, key: '', url: '' };
  return s;
}

const retratos = new Map();
function imgRetrato(url, alCargar) {
  if (!retratos.has(url)) { const i = new Image(); i.src = url; retratos.set(url, i); }
  const i = retratos.get(url);
  if (!i.complete) i.addEventListener('load', alCargar, { once: true });
  return i;
}

function dibujarCartel(s, d) {
  const g = s.cartelC.getContext('2d'), W = 400, H = 128, X = 122;
  g.clearRect(0, 0, W, H);
  g.fillStyle = d.muerto ? 'rgba(40,40,40,.85)' : 'rgba(43,25,12,.9)';
  g.strokeStyle = d.objetivo ? '#ff5050' : d.activo ? '#ffd24a' : d.color; g.lineWidth = d.activo || d.objetivo ? 10 : 6;
  g.beginPath(); g.roundRect(5, 5, W - 10, H - 10, 18); g.fill(); g.stroke();
  // Medallón con el retrato de acuarela
  g.save(); g.beginPath(); g.arc(62, 64, 50, 0, Math.PI * 2); g.fillStyle = '#e9d9b0'; g.fill(); g.clip();
  const img = d.retrato && imgRetrato(d.retrato, () => dibujarCartel(s, d));
  if (img && img.complete && img.naturalWidth) { const k = Math.max(100 / img.naturalWidth, 100 / img.naturalHeight); g.drawImage(img, 62 - img.naturalWidth * k / 2, 14, img.naturalWidth * k, img.naturalHeight * k); }
  g.restore();
  g.lineWidth = 6; g.strokeStyle = d.color; g.beginPath(); g.arc(62, 64, 50, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#f3e3ba'; g.font = 'bold 34px system-ui, sans-serif'; g.textBaseline = 'top';
  let nom = d.nombre; while (g.measureText(nom).width > W - X - 14 && nom.length > 3) nom = nom.slice(0, -2) + '…';
  g.fillText(nom, X, 16);
  g.font = '28px system-ui, sans-serif';
  g.fillText(d.muerto ? '💀 fuera' : '❤️'.repeat(Math.min(d.vidas, 5)) + (d.vidas > 5 ? '+' : '') + (d.max > d.vidas ? '🖤'.repeat(Math.min(d.max - d.vidas, 5 - Math.min(d.vidas, 5))) : ''), X, 56);
  g.font = 'bold 24px system-ui, sans-serif'; g.fillStyle = '#e9c98a';
  g.fillText(`🂠${d.cartas}${d.dist != null ? '  📏' + d.dist : ''}${d.carcel ? '  ⛓' : ''}${d.rol || ''}`, X, 92);
  s.cartelT.needsUpdate = true;
}

/**
 * datos = { rivales: [{ seat, nombre, color, vidas, max, cartas, dist, muerto, activo, objetivo, carcel, rol, retrato }], onTocar }
 * Los rivales vienen en orden de mesa empezando por el que se sienta a tu izquierda.
 */
export function pintar(datos) {
  onTocar = datos.onTocar || onTocar;
  yoSeat = datos.yo != null ? datos.yo : yoSeat;
  const actor = datos.actor;
  const vivos = new Set();
  const n = datos.rivales.length;
  datos.rivales.forEach((d, k) => {
    vivos.add(d.seat);
    let s = sillas.get(d.seat);
    if (s && s.pers !== d.pers) { raiz.remove(s.grupo); sillas.delete(d.seat); s = null; }   // otra partida, otro personaje
    if (!s) { s = crearSilla(d.seat); s.pers = d.pers; s.color = d.color; s.muerto = d.muerto; sillas.set(d.seat, s); vestir(s); }
    if (s.camisa && s.color !== d.color) { s.color = d.color; s.camisa.color.set(d.color); }
    if (d.muerto && !s.muerto) morir(s); else if (!d.muerto && s.muerto) revivir(s);
    s.mira = actor != null && actor !== d.seat ? actor : null;
    // Arco de enfrente: de tu izquierda (θ pequeño) a tu derecha, sin pegarse a tu silla
    const a = (70 + 220 * (k + 0.5) / n) * Math.PI / 180;
    s.grupo.position.set(-Math.sin(a) * SILLA_R, 0, Math.cos(a) * SILLA_R);
    s.grupo.lookAt(0, 0, 0);
    if (d.retrato && s.url !== d.retrato) { s.url = d.retrato; const t = tex(d.retrato); s.carton.material.map = t; s.carton.material.needsUpdate = true; ajustarCarton(s, t); }
    s.carton.material.color.set(d.muerto ? 0x555555 : 0xffffff);
    if (!s.modelo) s.carton.rotation.x = d.muerto ? -1.2 : 0;   // los recortes muertos se caen hacia atrás
    if (!s.modelo) s.cartel.position.set(0, 1.78, 0);
    s.objetivo = d.objetivo; s.aro.visible = d.objetivo || d.activo;
    s.aro.material.color.set(d.objetivo ? 0xff4040 : 0xffd24a);
    const key = JSON.stringify(d, (k2, v) => (k2 === 'retrato' ? undefined : v));
    if (key !== s.key) { s.key = key; dibujarCartel(s, d); }
  });
  for (const [seat, s] of sillas) if (!vivos.has(seat)) { raiz.remove(s.grupo); sillas.delete(seat); }
}

export function activo(on) {
  if (!renderer || on === encendido) return;
  encendido = on;
  renderer.setAnimationLoop(on ? frame : null);
}

function frame(t) {
  const w = cont.clientWidth, h = cont.clientHeight;
  if (!w || !h) return;
  if (lienzo.width !== Math.floor(w * renderer.getPixelRatio()) || lienzo.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camara.aspect = w / h;
    // En vertical, ángulo vertical más abierto para que quepa la mesa entera de lado a lado
    camara.fov = Math.min(95, Math.max(62, 2 * Math.atan(Math.tan(42 * Math.PI / 180) / camara.aspect) * 180 / Math.PI));
    camara.updateProjectionMatrix();
  }
  const dt = Math.min(0.1, reloj.getDelta()), ahora = performance.now();
  camara.rotation.set(-0.3, yaw, 0, 'YXZ');
  if (temblor > 0.002) { camara.rotation.x += (Math.random() - 0.5) * temblor * 0.2; camara.rotation.y += (Math.random() - 0.5) * temblor * 0.2; temblor *= 0.88; }
  pulso = 0.5 + 0.5 * Math.sin(t / 220);
  for (const s of sillas.values()) {
    if (s.modelo) animarVaquero(s, dt, ahora, t);
    // Carteles y recortes miran siempre a la cámara (solo giran en vertical)
    s.cartel.lookAt(camara.position.x, s.cartel.getWorldPosition(v3).y, camara.position.z);
    s.carton.lookAt(camara.position.x, s.carton.getWorldPosition(v3).y, camara.position.z);
    if (s.aro.visible) s.aro.material.opacity = s.objetivo ? 0.4 + 0.6 * pulso : 0.55;
  }
  renderer.render(escena, camara);
  colocarFichas();
}

function animarVaquero(s, dt, ahora, t) {
  s.mixer.update(dt);
  const m = s.modelo;
  if (s.muerto) { m.rotation.set(0, 0, 0); m.scale.setScalar(ESCALA); if (s.rojo) { s.mats.forEach((mt) => mt.emissive && mt.emissive.setRGB(0, 0, 0)); s.rojo = false; } return; }
  // Gira el cuerpo hacia quien actúa (o hacia a quien dispara); si no, mira a la mesa
  let ang = 0;
  if (s.giroForzado && ahora < s.giroForzado.hasta) ang = s.giroForzado.ang;
  else if (s.mira != null) { const p = posAsiento(s.mira); if (p) { const l = s.grupo.worldToLocal(p.clone()); ang = Math.max(-0.9, Math.min(0.9, Math.atan2(l.x, l.z))); } }
  m.rotation.y += (ang - m.rotation.y) * Math.min(1, dt * 6);
  // Respiración y algún vistazo suelto: que no parezcan estatuas
  if (s.abdomen) s.abdomen.rotation.x += Math.sin(t / 900 + s.fase) * 0.035;
  if (s.cabeza) s.cabeza.rotation.y += Math.sin(t / 2300 + s.fase * 2) * 0.18;
  // Encogerse al recibir un balazo (hacia atrás, aplastado) y destello rojo
  let tilt = 0, aplasta = 0, rojo = 0, lado = 0;
  if (s.golpe) {
    const k = (ahora - s.golpe.t0) / 600;
    if (k >= 1) s.golpe = null;
    else { const f = Math.sin(Math.min(1, k * 3) * Math.PI / 2) * (1 - k); tilt = -0.35 * f * s.golpe.f; aplasta = 0.12 * f; rojo = f; }
  }
  if (s.esquiva) { const k = (ahora - s.esquiva) / 500; if (k >= 1) s.esquiva = null; else lado = Math.sin(k * Math.PI) * 0.4; }
  m.rotation.x = tilt; m.rotation.z = lado;
  m.scale.set(ESCALA * (1 + aplasta * 0.5), ESCALA * (1 - aplasta), ESCALA * (1 + aplasta * 0.5));
  if (rojo || s.rojo) { for (const mt of s.mats) if (mt.emissive) mt.emissive.setRGB(rojo * 0.7, 0, 0); s.rojo = rojo > 0; }
}

/** Las fichas 2D invisibles siguen a cada rival en pantalla (para anim.js). */
function colocarFichas() {
  const r = cont.getBoundingClientRect(), tap = cont.parentElement.getBoundingClientRect();
  for (const [seat, s] of sillas) {
    const el = cont.parentElement.querySelector(`#rivales [data-i="${seat}"]`); if (!el) continue;
    s.carton.getWorldPosition(v3); v3.project(camara);
    const fuera = v3.z > 1 || Math.abs(v3.x) > 1.3;
    el.style.left = (r.left - tap.left + (v3.x + 1) / 2 * r.width) + 'px';
    el.style.top = (r.top - tap.top + (1 - v3.y) / 2 * r.height) + 'px';
    el.style.visibility = fuera ? 'hidden' : '';
  }
}
