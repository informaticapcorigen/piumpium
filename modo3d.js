/* ============================================================================
 * modo3d.js — Modo 3D en primera persona: estás sentado a la mesa del saloon
 * ----------------------------------------------------------------------------
 * Es solo otra forma de VER la partida: reglas, red, bots y voces no cambian.
 * app.js lo carga solo si el jugador lo activa (import dinámico) y llama a
 *   iniciar(tapete)  → crea la escena dentro de #tapete (false si no hay WebGL)
 *   pintar(datos)    → coloca a los rivales y rehace sus carteles
 *   activo(bool)     → enciende o apaga el bucle de dibujo
 * Cada rival es un recorte de cartón con su retrato, sentado en su silla, con un
 * cartel (nombre, vidas, cartas). Las fichas 2D (#rivales .tile) se quedan
 * invisibles pero se recolocan cada frame encima de cada rival, así anim.js
 * sigue sabiendo dónde está cada uno y sus animaciones se ven sobre el 3D.
 * ========================================================================== */
import * as THREE from './vendor/three.module.min.js';

let renderer, escena, camara, cont, lienzo, raiz;
const sillas = new Map();   // asiento → { grupo, carton, cartel, key, ancho }
const texturas = new Map(); // url → textura
let onTocar = () => {}, yaw = 0, encendido = false, pulso = 0;
const ray = new THREE.Raycaster(), v2 = new THREE.Vector2(), v3 = new THREE.Vector3();
const flojo = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 8) <= 4;
const movil = matchMedia('(pointer: coarse)').matches;

const MESA_R = 1.05, SILLA_R = 1.75, OJO = new THREE.Vector3(0, 1.32, 2.35);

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
  return true;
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
  const asiento = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.45), mSilla); asiento.position.y = 0.46;
  const respaldo = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.05), mSilla); respaldo.position.set(0, 0.78, -0.2);
  silla.add(asiento, respaldo);
  for (const [x, z] of [[-0.21, -0.19], [0.21, -0.19], [-0.21, 0.19], [0.21, 0.19]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.46, 0.04), mSilla); p.position.set(x, 0.23, z); silla.add(p); }
  silla.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.seat = seat; } });
  // El raycast de la silla se hace contra una caja invisible que la envuelve
  const caja = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.1, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
  caja.position.y = 0.55; caja.userData.seat = seat; silla.add(caja);
  const carton = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, roughness: 0.9 }));
  carton.scale.set(0.8, 0.95, 1); carton.position.set(0, 1.03, 0); carton.userData.seat = seat; carton.castShadow = true;
  const cartelC = document.createElement('canvas'); cartelC.width = 320; cartelC.height = 128;
  const cartelT = new THREE.CanvasTexture(cartelC); cartelT.colorSpace = THREE.SRGBColorSpace;
  const cartel = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.3), new THREE.MeshBasicMaterial({ map: cartelT, transparent: true, depthTest: false }));
  cartel.position.y = 1.78; cartel.renderOrder = 10; cartel.userData.seat = seat;
  const aro = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.44, 32), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
  aro.rotation.x = -Math.PI / 2; aro.position.y = 0.02; aro.visible = false;
  grupo.add(silla, carton, cartel, aro);
  raiz.add(grupo);
  return { grupo, silla: caja, carton, cartel, cartelC, cartelT, aro, key: '', url: '' };
}

function dibujarCartel(s, d) {
  const g = s.cartelC.getContext('2d'), W = 320, H = 128;
  g.clearRect(0, 0, W, H);
  g.fillStyle = d.muerto ? 'rgba(40,40,40,.85)' : 'rgba(43,25,12,.9)';
  g.strokeStyle = d.objetivo ? '#ff5050' : d.activo ? '#ffd24a' : d.color; g.lineWidth = d.activo || d.objetivo ? 10 : 6;
  g.beginPath(); g.roundRect(5, 5, W - 10, H - 10, 18); g.fill(); g.stroke();
  g.fillStyle = d.color; g.fillRect(16, 18, 10, H - 36);
  g.fillStyle = '#f3e3ba'; g.font = 'bold 34px system-ui, sans-serif'; g.textBaseline = 'top';
  let nom = d.nombre; while (g.measureText(nom).width > W - 60 && nom.length > 3) nom = nom.slice(0, -2) + '…';
  g.fillText(nom, 38, 16);
  g.font = '28px system-ui, sans-serif';
  g.fillText(d.muerto ? '💀 fuera' : '❤️'.repeat(Math.min(d.vidas, 5)) + (d.vidas > 5 ? '+' : '') + (d.max > d.vidas ? '🖤'.repeat(Math.min(d.max - d.vidas, 5 - Math.min(d.vidas, 5))) : ''), 38, 56);
  g.font = 'bold 24px system-ui, sans-serif'; g.fillStyle = '#e9c98a';
  g.fillText(`🂠${d.cartas}${d.dist != null ? '  📏' + d.dist : ''}${d.carcel ? '  ⛓' : ''}${d.rol || ''}`, 38, 92);
  s.cartelT.needsUpdate = true;
}

/**
 * datos = { rivales: [{ seat, nombre, color, vidas, max, cartas, dist, muerto, activo, objetivo, carcel, rol, retrato }], onTocar }
 * Los rivales vienen en orden de mesa empezando por el que se sienta a tu izquierda.
 */
export function pintar(datos) {
  onTocar = datos.onTocar || onTocar;
  const vivos = new Set();
  const n = datos.rivales.length;
  datos.rivales.forEach((d, k) => {
    vivos.add(d.seat);
    let s = sillas.get(d.seat); if (!s) { s = crearSilla(d.seat); sillas.set(d.seat, s); }
    // Arco de enfrente: de tu izquierda (θ pequeño) a tu derecha, sin pegarse a tu silla
    const a = (70 + 220 * (k + 0.5) / n) * Math.PI / 180;
    s.grupo.position.set(-Math.sin(a) * SILLA_R, 0, Math.cos(a) * SILLA_R);
    s.grupo.lookAt(0, 0, 0);
    if (d.retrato && s.url !== d.retrato) { s.url = d.retrato; const t = tex(d.retrato); s.carton.material.map = t; s.carton.material.needsUpdate = true; ajustarCarton(s, t); }
    s.carton.material.color.set(d.muerto ? 0x555555 : 0xffffff);
    s.carton.rotation.x = d.muerto ? -1.2 : 0;   // los muertos se caen hacia atrás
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
  camara.rotation.set(-0.3, yaw, 0, 'YXZ');
  pulso = 0.5 + 0.5 * Math.sin(t / 220);
  for (const s of sillas.values()) {
    // Carteles y recortes miran siempre a la cámara (solo giran en vertical)
    s.cartel.lookAt(camara.position.x, s.cartel.getWorldPosition(v3).y, camara.position.z);
    s.carton.lookAt(camara.position.x, s.carton.getWorldPosition(v3).y, camara.position.z);
    if (s.aro.visible) s.aro.material.opacity = s.objetivo ? 0.4 + 0.6 * pulso : 0.55;
  }
  renderer.render(escena, camara);
  colocarFichas();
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
