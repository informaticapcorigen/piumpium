/* ============================================================================
 * anim.js — Animaciones de las cartas que van de un jugador a otro
 * ----------------------------------------------------------------------------
 * El motor (game-rules.js) deja en s.anims lo que ha pasado en cada jugada:
 * {t:'tiro', de, a}, {t:'herida', a, n}, {t:'duelo', de, a}, ...
 * Aquí se convierten en dardos que vuelan de un asiento a otro de la mesa,
 * temblores, barrotes, jarras... con su efecto de sonido.
 *
 * Todo se dibuja en una capa por encima del juego (#capa-anim) y solo con
 * transform/opacity, para que vaya fluido en móviles. Las jugadas se encolan:
 * una animación no empieza hasta que acaba la anterior, y los bots esperan
 * (ocupado()). En modo «reducidas» no hay vuelos: solo destellos y sonidos.
 * ========================================================================== */

let cfg = {
  elemento: () => null,       // asiento → elemento de su ficha en pantalla
  art: () => null,            // clave → URL de la ilustración (fx_dardo...) o null
  sonar: () => {},            // id de efecto → suena
  esMio: () => false,         // asiento → es de este dispositivo (vibra)
  modo: () => 'completas',    // 'completas' | 'reducidas'
  rapido: () => false,        // bots en velocidad alta: todo más corto
  textoCarta: () => '🂠',     // tipo de carta → emoji
  evento: () => {},           // suceso → el modo 3D hace su gesto (disparar, encogerse, caer...)
};
export function configurar(c) { cfg = Object.assign(cfg, c); }

/** Fichas con barrotes que aún no deben verse (los barrotes van cayendo). */
export const ocultos = new Set();

let cola = Promise.resolve(), pendientes = 0;
export const ocupado = () => pendientes > 0;

export function encolar(evs) {
  if (!evs || !evs.length) return;
  if (document.hidden) { evs.forEach((e) => sonidoDe(e)); return; }
  evs.forEach((e) => { if (e.t === 'calabozo' && cfg.modo() === 'completas') ocultos.add(e.a); });
  pendientes++;
  const atrasado = pendientes > 3;   // si se acumulan, se ponen al día rápido
  cola = cola.then(async () => {
    for (const e of evs) {
      // Tope de tiempo: con la pantalla bloqueada o la pestaña oculta las animaciones se congelan, y el juego no puede esperarlas
      try { await Promise.race([reproducir(e, atrasado), espera(e.t === 'duelo' ? 4000 : 2500)]); } catch (err) { console.warn('anim', e.t, err); }
    }
    if (document.hidden) capa().replaceChildren();
  }).finally(() => { pendientes--; });
}

/* ------------------------------------------------------------------ utilidades */
const capa = () => {
  let c = document.getElementById('capa-anim');
  if (!c) { c = document.createElement('div'); c.id = 'capa-anim'; document.body.appendChild(c); }
  return c;
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const vel = () => (cfg.rapido() ? 0.6 : 1);
const ms = (x) => Math.round(x * vel());

function centro(el) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, r };
}
const pos = (seat) => centro(cfg.elemento(seat));
const pila = (cl) => centro(document.querySelector('#centro .pila.' + cl)) || centro(document.getElementById('tapete'));

/** Imagen de efecto (fx_<clave>) o, si no hay, el sustituto dibujado/emoji. */
function sprite(clave, tam, sustituto) {
  const url = cfg.art('fx_' + clave);
  let el;
  if (url) { el = document.createElement('img'); el.src = url; el.alt = ''; }
  else {
    el = document.createElement('div');
    if (sustituto && sustituto.startsWith('.')) el.className = sustituto.slice(1);
    else { el.textContent = sustituto || '•'; el.style.fontSize = Math.round(tam * 0.8) + 'px'; el.style.lineHeight = '1'; el.style.textAlign = 'center'; }
  }
  el.classList.add('fx');
  el.style.width = tam + 'px';
  if (!url && sustituto && sustituto.startsWith('.')) el.style.width = '';
  capa().appendChild(el);
  return el;
}
const dimensiones = (el) => { const r = el.getBoundingClientRect(); return { w: r.width || 30, h: r.height || 30 }; };

/** Vuelo en arco de a hasta b. orientar: gira según la dirección (dardos, flechas). */
async function volar(el, a, b, { dur = 500, alto = 40, orientar = false, giro = 0, escala = [1, 1] } = {}) {
  const { w, h } = dimensiones(el);
  const kf = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t - alto * 4 * t * (1 - t);
    let rot = giro * t;
    if (orientar) rot = Math.atan2((b.y - a.y) - alto * 4 * (1 - 2 * t), b.x - a.x) * 180 / Math.PI;
    const sc = escala[0] + (escala[1] - escala[0]) * t;
    kf.push({ transform: `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${rot}deg) scale(${sc})` });
  }
  await el.animate(kf, { duration: ms(dur), easing: 'linear', fill: 'forwards' }).finished;
}
function colocar(el, p) { const { w, h } = dimensiones(el); el.style.transform = `translate(${p.x - w / 2}px, ${p.y - h / 2}px)`; }
const quitar = (el, tras = 0) => setTimeout(() => el.remove(), tras);
async function desvanecer(el, dur = 250) { await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms(dur), fill: 'forwards' }).finished; el.remove(); }

/** Tiembla la ficha del asiento. */
function sacudir(seat, fuerza = 6, dur = 420) {
  const el = cfg.elemento(seat); if (!el) return;
  const f = fuerza;
  el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-f}px) rotate(-2deg)` }, { transform: `translateX(${f}px) rotate(2deg)` }, { transform: `translateX(${-f / 2}px)` }, { transform: `translateX(${f / 2}px)` }, { transform: 'translateX(0)' }], { duration: ms(dur) });
}
function apartar(seat) {
  const el = cfg.elemento(seat); if (!el) return;
  const d = Math.random() < 0.5 ? -16 : 16;
  el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${d}px) rotate(${d / 4}deg)` }, { transform: 'translateX(0)' }], { duration: ms(420), easing: 'ease-out' });
}
/** Destello de color sobre la ficha. */
function destello(seat, color = '#ff2a1a') {
  const p = pos(seat); if (!p) return;
  const d = document.createElement('div');
  d.className = 'fx fx-destello';
  Object.assign(d.style, { left: p.r.left + 'px', top: p.r.top + 'px', width: p.r.width + 'px', height: p.r.height + 'px', background: color });
  capa().appendChild(d);
  d.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: ms(450), easing: 'ease-out', fill: 'forwards' }).finished.then(() => d.remove());
}
/** Bocadillo de texto encima de la ficha. */
function bocadillo(seat, texto, tipo = '') {
  const p = pos(seat); if (!p) return;
  const b = document.createElement('div');
  b.className = 'fx fx-bocadillo ' + tipo; b.textContent = texto;
  capa().appendChild(b);
  const { w, h } = dimensiones(b);
  const x = Math.max(4, Math.min(innerWidth - w - 4, p.x - w / 2)), y = Math.max(4, p.r.top - h - 4);
  b.animate([
    { transform: `translate(${x}px, ${y + 10}px) scale(.6)`, opacity: 0 },
    { transform: `translate(${x}px, ${y}px) scale(1.08)`, opacity: 1, offset: 0.15 },
    { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1, offset: 0.8 },
    { transform: `translate(${x}px, ${y - 12}px) scale(1)`, opacity: 0 },
  ], { duration: ms(1300), fill: 'forwards' }).finished.then(() => b.remove());
}
/** Corazones que caen (pierde vida) o suben (recupera). */
function corazones(seat, n = 1, sube = false) {
  const p = pos(seat); if (!p) return;
  for (let k = 0; k < n; k++) {
    const c = document.createElement('div');
    c.className = 'fx fx-corazon'; c.textContent = sube ? '💚' : '💔';
    capa().appendChild(c);
    const x = p.x - 12 + (k - (n - 1) / 2) * 22, y = p.y - 12;
    c.animate([
      { transform: `translate(${x}px, ${y}px) scale(.4)`, opacity: 0 },
      { transform: `translate(${x}px, ${y - 8}px) scale(1.25)`, opacity: 1, offset: 0.2 },
      { transform: `translate(${x + (sube ? 0 : 10)}px, ${y + (sube ? -50 : 46)}px) scale(1)`, opacity: 0 },
    ], { duration: ms(900), delay: k * 120, easing: 'ease-in', fill: 'forwards' }).finished.then(() => c.remove());
  }
}
/** Chispas o polvo que salen de un punto. */
function chispas(p, n = 10, colores = ['#ffd54a', '#ff8a1a', '#fff3b0'], radio = 40) {
  if (!p) return;
  for (let k = 0; k < n; k++) {
    const s = document.createElement('div');
    s.className = 'fx fx-chispa'; s.style.background = colores[k % colores.length];
    capa().appendChild(s);
    const ang = Math.random() * Math.PI * 2, r = radio * (0.5 + Math.random() * 0.7);
    s.animate([
      { transform: `translate(${p.x}px, ${p.y}px) scale(1)`, opacity: 1 },
      { transform: `translate(${p.x + Math.cos(ang) * r}px, ${p.y + Math.sin(ang) * r}px) scale(.3)`, opacity: 0 },
    ], { duration: ms(450 + Math.random() * 250), easing: 'ease-out', fill: 'forwards' }).finished.then(() => s.remove());
  }
}
function puff(p, tam = 50) {
  if (!p) return;
  const h = sprite('humo', tam, '💨');
  colocar(h, p);
  const { w, h: hh } = dimensiones(h);
  h.animate([
    { transform: `translate(${p.x - w / 2}px, ${p.y - hh / 2}px) scale(.3)`, opacity: 0.9 },
    { transform: `translate(${p.x - w / 2}px, ${p.y - hh / 2 - 6}px) scale(1.1)`, opacity: 0 },
  ], { duration: ms(500), easing: 'ease-out', fill: 'forwards' }).finished.then(() => h.remove());
}
function vibrar(seat, patron) { if (cfg.esMio(seat) && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) { try { navigator.vibrate(patron); } catch { /* sin vibración */ } } }
function cartaDorso() { const c = document.createElement('div'); c.className = 'fx fx-carta'; const u = cfg.art('dorso'); if (u) c.style.backgroundImage = `url(${u})`; capa().appendChild(c); return c; }
function cartaCara(tipo) { const c = document.createElement('div'); c.className = 'fx fx-carta cara'; c.textContent = cfg.textoCarta(tipo); capa().appendChild(c); return c; }

/* --------------------------------------------------------------- dardos y cía */
async function dardo(de, a, { dur = 450, clave = 'dardo', sustituto = '.fx-dardo' } = {}) {
  const p0 = pos(de), p1 = pos(a);
  if (!p0 || !p1) return;
  const d = sprite(clave, 44, sustituto);
  await volar(d, p0, p1, { dur, alto: 50, orientar: true });
  puff(p1, 34);
  quitar(d);
}
/** El dardo llega y sale rebotado hacia un lado, girando. */
async function rebote(de, a) {
  const p0 = pos(de), p1 = pos(a);
  if (!p0 || !p1) return;
  const d = sprite('dardo', 44, '.fx-dardo');
  const lado = Math.random() < 0.5 ? -1 : 1;
  const casi = { x: p1.x - (p1.x - p0.x) * 0.25, y: p1.y - (p1.y - p0.y) * 0.25 };
  await volar(d, p0, casi, { dur: 280, alto: 25, orientar: true });
  cfg.sonar('boing');
  await volar(d, casi, { x: casi.x + lado * 110, y: casi.y - 70 }, { dur: 420, alto: 30, giro: lado * 540 });
  await desvanecer(d, 150);
}

/* ------------------------------------------------------------------ sucesos */
const SONIDO = {
  tiro: 'dardo', duelo_resp: 'dardo', herida: 'impacto', esquiva: 'esquiva', libra: 'esquiva', barril: 'barril', barril_falla: 'barril',
  duelo: 'silbido', emboscada: 'flechas', rafaga: 'rafaga', roba: 'lazo', desarme: 'mazazo', calabozo: 'celda', preso: 'celda',
  libre: 'celda_abre', mecha: 'mecha', dinamita_pasa: 'mecha', explota: 'explosion', trago: 'trago', taberna: 'jarras',
  mazo: 'carta', almacen: 'caja', elige: 'carta', equipa: 'equipa', muerte: 'caida',
};
function sonidoDe(e) { if (SONIDO[e.t]) cfg.sonar(SONIDO[e.t]); }

async function reproducir(e, atrasado) {
  try { cfg.evento(e); } catch (err) { console.warn('anim 3d', e.t, err); }
  if (cfg.modo() !== 'completas' || atrasado) return reducida(e);
  const f = FULL[e.t];
  if (f) await f(e); else sonidoDe(e);
}

/** Sin vuelos: sonido, destello y bocadillo. */
async function reducida(e) {
  sonidoDe(e);
  ocultos.delete(e.a); mostrarBarrotes(e.a);
  if (e.t === 'herida') { destello(e.a); corazones(e.a, e.n || 1); vibrar(e.a, 120); }
  else if (e.t === 'explota') { destello(e.a, '#ffb300'); vibrar(e.a, [100, 50, 250]); }
  else if (e.t === 'esquiva') bocadillo(e.a, '¡Fallaste!');
  else if (e.t === 'barril') bocadillo(e.a, '¡Al barril!');
  else if (e.t === 'trago') corazones(e.a, 1, true);
  else if (e.t === 'duelo') { bocadillo(e.de, '⚔️ ¡Duelo!', 'grande'); }
  await espera(ms(e.t === 'duelo' ? 900 : 250));
}

function mostrarBarrotes(seat) {
  const el = cfg.elemento(seat);
  const b = el && el.querySelector('.barrotes');
  if (b) b.classList.remove('oculto');
}

const FULL = {
  async tiro(e) { cfg.sonar('dardo'); await dardo(e.de, e.a); },
  async duelo_resp(e) { cfg.sonar('dardo'); await dardo(e.de, e.a, { dur: 360 }); },

  async herida(e) {
    cfg.sonar('impacto');
    sacudir(e.a, e.n >= 3 ? 10 : 6); destello(e.a); corazones(e.a, e.n || 1);
    vibrar(e.a, e.n >= 3 ? [120, 60, 220] : 120);
    await espera(ms(550));
  },
  async esquiva(e) {
    cfg.sonar('esquiva'); apartar(e.a);
    bocadillo(e.a, Math.random() < 0.5 ? '¡Fallaste!' : '¡Ni me rozas!');
    if (e.de != null) await rebote(e.de, e.a); else await espera(ms(400));
  },
  async libra(e) { cfg.sonar('esquiva'); apartar(e.a); bocadillo(e.a, '¡Me libro!'); await espera(ms(450)); },

  async barril(e, falla = false) {
    const p = pos(e.a); if (!p) return;
    cfg.sonar('barril');
    const b = sprite('barril', Math.min(70, p.h * 0.9), '🛢️');
    const { w, h } = dimensiones(b);
    const x = p.x - w / 2, y = p.y - h / 2 + 6;
    await b.animate([{ transform: `translate(${x}px, ${y + 30}px) scale(.2)`, opacity: 0 }, { transform: `translate(${x}px, ${y}px) scale(1.15)`, opacity: 1, offset: 0.7 }, { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1 }], { duration: ms(320), fill: 'forwards' }).finished;
    if (falla) {
      bocadillo(e.a, '¡No es corazón!');
      await b.animate([{ transform: `translate(${x}px, ${y}px) rotate(0)` }, { transform: `translate(${x + 30}px, ${y + 14}px) rotate(85deg)`, opacity: 0 }], { duration: ms(500), easing: 'ease-in', fill: 'forwards' }).finished;
      b.remove();
    } else {
      bocadillo(e.a, '¡Al barril!');
      if (e.de != null) await rebote(e.de, e.a); else await espera(ms(400));
      await desvanecer(b, 250);
    }
  },
  async barril_falla(e) { await FULL.barril(e, true); },

  async duelo(e) {
    cfg.sonar('silbido');
    const A = cfg.elemento(e.de), B = cfg.elemento(e.a);
    const foco = document.createElement('div'); foco.className = 'fx fx-foco'; capa().appendChild(foco);
    [A, B].forEach((el) => { if (el) el.classList.add('en-duelo'); });
    foco.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms(300), fill: 'forwards' });
    const cartel = document.createElement('div'); cartel.className = 'fx fx-cartel'; cartel.textContent = '⚔️ ¡DUELO!'; capa().appendChild(cartel);
    cartel.animate([{ transform: 'translate(-50%, -50%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1.15)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.85 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 }], { duration: ms(2200), fill: 'forwards' });
    // Rodamatas cruzando la mesa
    const t = document.getElementById('tapete'), r = t ? t.getBoundingClientRect() : { left: 0, right: innerWidth, top: innerHeight / 2, height: 0 };
    const y = r.top + r.height * 0.62;
    const rm = sprite('rodamatas', 54, '.fx-rodamatas');
    const saltos = [];
    for (let i = 0; i <= 10; i++) { const k = i / 10; saltos.push({ transform: `translate(${r.left - 60 + (r.right - r.left + 120) * k}px, ${y - 27 - Math.abs(Math.sin(k * Math.PI * 3)) * 22}px) rotate(${k * 900}deg)` }); }
    await rm.animate(saltos, { duration: ms(2200), easing: 'linear', fill: 'forwards' }).finished;
    rm.remove(); cartel.remove();
    await foco.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms(300), fill: 'forwards' }).finished;
    foco.remove();
    [A, B].forEach((el) => { if (el) el.classList.remove('en-duelo'); });
  },

  async emboscada(e) {
    cfg.sonar('flechas');
    const objetivos = [].concat(e.a);
    await Promise.all(objetivos.map(async (seat, k) => {
      await espera(ms(k * 130));
      const p1 = pos(seat); if (!p1) return;
      const lado = k % 3, p0 = lado === 0 ? { x: -40, y: p1.y - 80 } : lado === 1 ? { x: innerWidth + 40, y: p1.y - 60 } : { x: p1.x + 30, y: -40 };
      const f = sprite('flecha', 46, '.fx-flecha');
      await volar(f, p0, p1, { dur: 520, alto: 60, orientar: true });
      sacudir(seat, 3, 250);
      setTimeout(() => desvanecer(f, 200), ms(250));
    }));
    await espera(ms(250));
  },
  async rafaga(e) {
    cfg.sonar('rafaga');
    const objetivos = [].concat(e.a);
    await Promise.all(objetivos.map(async (seat, k) => { await espera(ms(k * 140)); await dardo(e.de, seat, { dur: 380 }); }));
  },

  async roba(e) {
    const p0 = pos(e.de), p1 = pos(e.a); if (!p0 || !p1) return;
    cfg.sonar('lazo');
    const l = sprite('lazo', 48, '➰');
    await volar(l, p0, p1, { dur: 480, alto: 50, giro: 360 });
    sacudir(e.a, 4, 260);
    l.remove();
    cfg.sonar('carta');
    const c = cartaDorso();
    await volar(c, p1, p0, { dur: 450, alto: 40, giro: -20 });
    c.remove();
  },
  async desarme(e) {
    const p1 = pos(e.a); if (!p1) return;
    const m = sprite('mazo', 56, '🔨');
    const { w, h } = dimensiones(m);
    const x = p1.x - w / 2 + 10, y = p1.r.top - h + 10;
    await m.animate([{ transform: `translate(${x}px, ${y - 30}px) rotate(-60deg)`, opacity: 0 }, { transform: `translate(${x}px, ${y}px) rotate(-60deg)`, opacity: 1, offset: 0.5 }, { transform: `translate(${x}px, ${y + 14}px) rotate(25deg)`, opacity: 1 }], { duration: ms(380), easing: 'ease-in', fill: 'forwards' }).finished;
    cfg.sonar('mazazo'); sacudir(e.a, 5, 300); chispas({ x: p1.x, y: p1.r.top + 6 }, 6, ['#f3e3ba', '#c9a25a']);
    const c = e.c ? cartaCara(e.c) : cartaDorso();
    const desc = pila('desc');
    desvanecer(m, 300);
    if (desc) await volar(c, p1, desc, { dur: 520, alto: 60, giro: 540 });
    c.remove();
  },

  async calabozo(e) {
    const el = cfg.elemento(e.a), p = pos(e.a);
    if (!p) { ocultos.delete(e.a); return; }
    const b = sprite('barrotes', Math.round(p.w), '.fx-barrotes-sust');
    b.style.width = p.w + 'px'; b.style.height = p.h + 'px';
    const x = p.r.left, y = p.r.top;
    await b.animate([{ transform: `translate(${x}px, ${y - 160}px)`, opacity: 0.2 }, { transform: `translate(${x}px, ${y + 6}px)`, opacity: 1, offset: 0.75 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1 }], { duration: ms(420), easing: 'ease-in', fill: 'forwards' }).finished;
    cfg.sonar('celda'); sacudir(e.a, 5, 300);
    ocultos.delete(e.a); mostrarBarrotes(e.a);
    await espera(ms(250));
    b.remove();
    void el;
  },
  async preso(e) {
    cfg.sonar('celda');
    const el = cfg.elemento(e.a), b = el && el.querySelector('.barrotes');
    if (b) b.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: ms(400) });
    sacudir(e.a, 3, 350);
    bocadillo(e.a, '¡Sigue entre rejas!');
    await espera(ms(600));
  },
  async libre(e) {
    const p = pos(e.a); if (!p) return;
    cfg.sonar('celda_abre');
    const b = sprite('barrotes', Math.round(p.w), '.fx-barrotes-sust');
    b.style.width = p.w + 'px'; b.style.height = p.h + 'px';
    bocadillo(e.a, '¡Libre!');
    await b.animate([{ transform: `translate(${p.r.left}px, ${p.r.top}px)`, opacity: 1 }, { transform: `translate(${p.r.left}px, ${p.r.top - 120}px)`, opacity: 0 }], { duration: ms(650), easing: 'ease-in', fill: 'forwards' }).finished;
    b.remove();
  },

  async mecha(e) { cfg.sonar('mecha'); const p = pos(e.a); chispas(p, 14); await espera(ms(400)); },
  async dinamita_pasa(e) {
    const p0 = pos(e.de), p1 = pos(e.a); if (!p0 || !p1) return;
    cfg.sonar('mecha');
    const d = sprite('dinamita', 40, '🧨');
    const traza = setInterval(() => { const r = d.getBoundingClientRect(); chispas({ x: r.left + r.width * 0.7, y: r.top + 4 }, 2, ['#ffd54a', '#ff8a1a'], 16); }, 60);
    await volar(d, p0, p1, { dur: 700, alto: 70, giro: 360 });
    clearInterval(traza);
    chispas(p1, 8); d.remove();
  },
  async explota(e) {
    const p = pos(e.a); if (!p) return;
    cfg.sonar('explosion'); vibrar(e.a, [100, 50, 300]);
    destello(e.a, '#ffb300');
    const pantalla = document.getElementById('pantalla-juego');
    if (pantalla) pantalla.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-8px,4px)' }, { transform: 'translate(7px,-5px)' }, { transform: 'translate(-5px,-3px)' }, { transform: 'translate(4px,5px)' }, { transform: 'translate(0,0)' }], { duration: ms(520) });
    chispas(p, 24, ['#ffd54a', '#ff8a1a', '#ff3d00', '#fff3b0'], 90);
    const h = sprite('humo', 90, '💨');
    const { w, h: hh } = dimensiones(h);
    await h.animate([{ transform: `translate(${p.x - w / 2}px, ${p.y - hh / 2}px) scale(.3)`, opacity: 1 }, { transform: `translate(${p.x - w / 2}px, ${p.y - hh / 2 - 20}px) scale(2.2)`, opacity: 0 }], { duration: ms(1000), easing: 'ease-out', fill: 'forwards' }).finished;
    h.remove();
  },

  async trago(e) {
    const p = pos(e.a); if (!p) return;
    cfg.sonar('trago');
    const j = sprite('jarra', 44, '🥤');
    const { w, h } = dimensiones(j);
    const x = p.x - w / 2, y = p.y - h / 2;
    await j.animate([{ transform: `translate(${x}px, ${y + 20}px) scale(.3)`, opacity: 0 }, { transform: `translate(${x}px, ${y}px) scale(1.1) rotate(0)`, opacity: 1, offset: 0.3 }, { transform: `translate(${x}px, ${y - 6}px) scale(1) rotate(-35deg)`, opacity: 1, offset: 0.75 }, { transform: `translate(${x}px, ${y - 10}px) rotate(-35deg)`, opacity: 0 }], { duration: ms(900), fill: 'forwards' }).finished;
    j.remove(); corazones(e.a, 1, true);
    await espera(ms(200));
  },
  async taberna(e) {
    cfg.sonar('jarras');
    const p0 = pos(e.de); if (!p0) return;
    await Promise.all([].concat(e.a).map(async (seat, k) => {
      await espera(ms(k * 90));
      const p1 = pos(seat); if (!p1) return;
      const j = sprite('jarra', 36, '🥤');
      await volar(j, p0, p1, { dur: 560, alto: 12 });
      corazones(seat, 1, true);
      desvanecer(j, 300);
    }));
    await espera(ms(300));
  },

  async mazo(e) {
    const p0 = pila('mazo'), p1 = pos(e.a); if (!p0 || !p1) return;
    await Promise.all(Array.from({ length: e.n || 2 }, async (_, k) => {
      await espera(ms(k * 130));
      cfg.sonar('carta');
      const c = cartaDorso();
      await volar(c, p0, p1, { dur: 420, alto: 30, giro: 15 });
      c.remove();
    }));
  },
  async almacen(e) {
    cfg.sonar('caja');
    const c = document.getElementById('centro');
    if (c) c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: ms(350) });
    chispas(pila('desc'), 8, ['#ffd54a', '#fff3b0']);
    await espera(ms(300));
    void e;
  },
  async elige(e) {
    const p0 = centro(document.getElementById('centro')), p1 = pos(e.a); if (!p0 || !p1) return;
    cfg.sonar('carta');
    const c = cartaDorso();
    await volar(c, p0, p1, { dur: 420, alto: 30 });
    c.remove();
  },
  async equipa(e) {
    const p = pos(e.a); if (!p) return;
    cfg.sonar('equipa');
    const c = cartaCara(e.c);
    const { w, h } = dimensiones(c);
    await c.animate([{ transform: `translate(${p.x - w / 2}px, ${p.y - h / 2 - 10}px) scale(1.6)`, opacity: 0 }, { transform: `translate(${p.x - w / 2}px, ${p.y - h / 2}px) scale(1)`, opacity: 1, offset: 0.4 }, { transform: `translate(${p.x - w / 2}px, ${p.y - h / 2 + 8}px) scale(.6)`, opacity: 0 }], { duration: ms(700), fill: 'forwards' }).finished;
    c.remove();
  },
  async muerte(e) {
    const p = pos(e.a); if (!p) return;
    cfg.sonar('caida');
    const el = cfg.elemento(e.a);
    if (el) el.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-10deg) translateY(6px)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(0)' }], { duration: ms(600), easing: 'ease-out' });
    const s = sprite('sombrero', 46, '🤠');
    const lado = p.x < innerWidth / 2 ? 1 : -1;
    await volar(s, { x: p.x, y: p.r.top }, { x: p.x + lado * 70, y: p.r.bottom - 10 }, { dur: 800, alto: 40, giro: lado * 400 });
    await desvanecer(s, 300);
  },
};
