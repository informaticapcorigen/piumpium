/* ============================================================================
 * game-rules.js — Reglas puras de "PiumPium" (sin DOM ni red)
 * ----------------------------------------------------------------------------
 * El estado es JSON puro. aplicar(estado, accion, asiento) lo MUTA y lo devuelve
 * (la red hace JSON.parse antes y JSON.stringify después). Lanza ReglaError con
 * un mensaje legible si la acción no es legal.
 *
 * Pila de decisiones pendientes: s.cola (la última es la activa).
 *   continuar  (auto)  pasos del inicio de turno: dinamita → calabozo → robo
 *   inicio             el jugador elige de dónde roba (Chuy Manolarga, Don Rancho) o qué devuelve (Tommy Smoke)
 *   ataque             un disparo / ráfaga / emboscada espera respuesta del objetivo
 *   duelo              duelo en curso (actor = a quién le toca descartar un PiumPium)
 *   emporio            elección de cartas del almacén
 *   salvar             alguien con 0 vidas puede jugar Tragos para sobrevivir
 *   descartar          descarte al final del turno (límite de mano = vidas)
 * Sin cola, actúa s.turno.
 * ========================================================================== */

export class ReglaError extends Error {}
const err = (m) => { throw new ReglaError(m); };

/* ------------------------------------------------------------------ datos */
export const ROLES = {
  sheriff:  { n: 'Sheriff',  e: '⭐', d: 'Sobrevive y elimina a los forajidos y al Lobo solitario.' },
  ayudante: { n: 'Ayudante', e: '🤠', d: 'Protege al Sheriff.' },
  forajido: { n: 'Forajido', e: '💀', d: 'Mata al Sheriff.' },
  renegado: { n: 'Lobo solitario', e: '🐺', d: 'Sé el último en pie (mata al Sheriff el último).' },
};
const PLAN_ROLES = {
  4: ['sheriff', 'renegado', 'forajido', 'forajido'],
  5: ['sheriff', 'renegado', 'forajido', 'forajido', 'ayudante'],
  6: ['sheriff', 'renegado', 'forajido', 'forajido', 'forajido', 'ayudante'],
  7: ['sheriff', 'renegado', 'forajido', 'forajido', 'forajido', 'ayudante', 'ayudante'],
};
export const MIN_JUGADORES = 4;
export const MAX_JUGADORES = 7;

export const COLORES = [
  { id: 'rojo', hex: '#c0392b', n: 'Rojo' },
  { id: 'azul', hex: '#2f6fb3', n: 'Azul' },
  { id: 'verde', hex: '#3b8a43', n: 'Verde' },
  { id: 'amarillo', hex: '#d4a017', n: 'Amarillo' },
  { id: 'morado', hex: '#7b4aa5', n: 'Morado' },
  { id: 'naranja', hex: '#d9702a', n: 'Naranja' },
  { id: 'turquesa', hex: '#1f9aa0', n: 'Turquesa' },
];
export const colorHex = (id) => (COLORES.find((c) => c.id === id) || COLORES[0]).hex;

/* k: 'm' = marrón (se juega y se descarta), 'a' = azul (se queda en la mesa) */
export const CARTAS = {
  disparo:       { n: 'PiumPium',    e: '💥', k: 'm', d: 'Dispara a un jugador a tu alcance. Solo uno por turno.' },
  esquiva:       { n: 'Esquiva',     e: '🛡️', k: 'm', d: 'Cancela un PiumPium recibido.' },
  cerveza:       { n: 'Trago',       e: '🍺', k: 'm', d: 'Recuperas 1 vida. También sirve para salvarte con 0 vidas. No funciona con 2 jugadores vivos.' },
  saloon:        { n: 'Taberna',     e: '🥃', k: 'm', d: 'Todos los jugadores vivos recuperan 1 vida.' },
  diligencia:    { n: 'Diligencia',  e: '🐴', k: 'm', d: 'Robas 2 cartas.' },
  tren:          { n: 'Tren',        e: '🚂', k: 'm', d: 'Robas 3 cartas.' },
  emporio:       { n: 'Almacén',     e: '🏪', k: 'm', d: 'Se descubren tantas cartas como jugadores y cada uno elige una, empezando por ti.' },
  panico:        { n: 'Sobresalto',  e: '😱', k: 'm', d: 'Robas una carta (de su mano al azar o de su mesa) a un jugador a distancia 1.' },
  desarme:       { n: 'Desarme',     e: '🔨', k: 'm', d: 'Un jugador a cualquier distancia descarta una carta (mano al azar o mesa).' },
  duelo:         { n: 'Duelo',       e: '⚔️', k: 'm', d: 'Tu rival y tú descartáis PiumPiums por turnos; quien no pueda pierde 1 vida.' },
  indios:        { n: 'Emboscada',   e: '🏹', k: 'm', d: 'Todos los demás descartan un PiumPium o pierden 1 vida.' },
  ametralladora: { n: 'Ráfaga',      e: '🔫', k: 'm', d: 'Todos los demás descartan una Esquiva o pierden 1 vida.' },
  carcel:        { n: 'Calabozo',    e: '⛓️', k: 'a', d: 'Se pone sobre otro jugador (no el Sheriff). Al empezar su turno saca carta: si no es corazón, pierde el turno.' },
  dinamita:      { n: 'Dinamita',    e: '🧨', k: 'a', d: 'Al empezar tu turno saca carta: pica 2-9 explota (3 de daño); si no, pasa al siguiente jugador.' },
  barril:        { n: 'Barril',      e: '🛢️', k: 'a', d: 'Cuando te disparan, saca carta: si es corazón, esquivas.' },
  mira:          { n: 'Mira',        e: '🔭', k: 'a', d: 'Ves a los demás a 1 de distancia menos.' },
  mustang:       { n: 'Caballo',     e: '🐎', k: 'a', d: 'Los demás te ven a 1 de distancia más.' },
  volcanica:     { n: 'Pistolita',   e: '🔫', k: 'a', arma: 1, d: 'Alcance 1. Puedes jugar todos los PiumPiums que quieras.' },
  schofield:     { n: 'Revólver',    e: '🔫', k: 'a', arma: 2, d: 'Alcance 2.' },
  remington:     { n: 'Cañón largo', e: '🔫', k: 'a', arma: 3, d: 'Alcance 3.' },
  carabina:      { n: 'Carabina',    e: '🔫', k: 'a', arma: 4, d: 'Alcance 4.' },
  winchester:    { n: 'Rifle',       e: '🔫', k: 'a', arma: 5, d: 'Alcance 5.' },
};
const COMPOSICION = {
  disparo: 25, esquiva: 12, cerveza: 6, saloon: 1, diligencia: 2, tren: 1, emporio: 2, panico: 4, desarme: 4,
  duelo: 3, indios: 2, ametralladora: 1, carcel: 3, dinamita: 1, barril: 2, mira: 1, mustang: 2,
  volcanica: 2, schofield: 3, remington: 1, carabina: 1, winchester: 1,
};
export const PALOS = ['♠', '♥', '♦', '♣'];
export const rangoTxt = (r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r] || String(r));
export const cartaTxt = (c) => `${CARTAS[c.t].n} ${rangoTxt(c.r)}${c.s}`;
export const esRoja = (c) => c.s === '♥' || c.s === '♦';

export const PERSONAJES = {
  tuerto:    { n: 'El Tuerto',      v: 4, e: '🏴‍☠️', d: 'Roba una carta cada vez que pierde una vida.' },
  crupier:   { n: 'La Crupier',     v: 4, f: 1, e: '🃏', d: 'Al robar enseña la 2.ª carta; si es roja (♥ ♦) roba una más.' },
  calamidad: { n: 'Juana Pólvora',  v: 4, f: 1, e: '🤠', d: 'Puede usar PiumPiums como Esquivas y Esquivas como PiumPiums.' },
  forastero: { n: 'El Forastero',   v: 3, e: '🥷', d: 'Cuando un jugador le hiere, le roba una carta de la mano.' },
  chuy:      { n: 'Chuy Manolarga',     v: 4, e: '🧔', d: 'Puede robar la 1.ª carta de la mano de otro jugador.' },
  jordan:    { n: 'Abuelo Tonel',         v: 3, e: '🧙', d: 'Tiene un Barril permanente (además de los que juegue).' },
  kit:       { n: 'Tommy Smoke',     v: 4, e: '🕵️', d: 'Roba 3 cartas y devuelve 1 encima del mazo.' },
  suertudo:  { n: 'Dandy Trébol',       v: 4, e: '🍀', d: 'En cada «sacar carta» saca 2 y elige la mejor.' },
  pablo:     { n: 'Pancho Escurridizo',  v: 4, e: '🏃', d: 'Los demás le ven a 1 de distancia más.' },
  pedro:     { n: 'Don Rancho',  v: 4, vz: 'andaluz', e: '🧑‍🌾', d: 'Puede robar la 1.ª carta del descarte.' },
  rosa:      { n: 'Rosa Catalejo', f: 1,     v: 4, e: '👩‍🎤', d: 'Ve a los demás a 1 de distancia menos.' },
  sid:       { n: 'Doc Jarabe',    v: 4, e: '🧑‍⚕️', d: 'Descarta 2 cartas para recuperar 1 vida (cuando quiera).' },
  maton:     { n: 'CJ Bull',        v: 4, e: '🦹', d: 'Sus PiumPiums necesitan 2 Esquivas para fallar.' },
  susana:    { n: 'Lola Bolsillos', f: 1, vz: 'andaluza',         v: 4, e: '👩‍🦰', d: 'Si se queda sin cartas en la mano, roba 1.' },
  buitre:    { n: 'Mole Grandson',     v: 4, e: '🕳️', d: 'Se queda con las cartas de los jugadores eliminados.' },
  willy:     { n: 'Lewis Mad Dog', v: 4, e: '🐶', d: 'Puede jugar todos los PiumPiums que quiera.' },
};

/* --------------------------------------------------------------- utilidades */
const _rng = () => Math.random();
function barajar(arr, rng = _rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; }
  return a;
}
let RNG = _rng;
const log = (s, t) => { s.log.push(t); if (s.log.length > 80) s.log.shift(); };
const sfx = (s, t) => { s.sfx = { n: ((s.sfx && s.sfx.n) || 0) + 1, t }; };
/** Frase del narrador para este suceso (assets/voces/<id>.mp3). */
const voz = (s, id) => { (s.voces = s.voces || []).push(id); };
/**
 * Lo que dice quien actúa (PiumPium, racha, robo, desarme, recompensa) va con la voz de su personaje:
 * vz: 'andaluz' / 'andaluza' → frases andaluz_* / andaluza_*; f: 1 (pistoleras) → ella_*; el resto, narrador y forajido.
 */
const n2 = (base, n) => Array.from({ length: n }, (_, i) => (i ? `${base}_${i + 1}` : base));
const FRASES_DE = (p) => ({
  disparo: n2(p + 'disparo', p ? 4 : 5), racha: n2(p + 'racha', 2), robo: n2(p + 'robo', 2), desarme: [p + 'desarme'], recompensa: [p + 'recompensa'],
});
const FRASES = { '': FRASES_DE(''), ella_: FRASES_DE('ella_'), andaluz_: FRASES_DE('andaluz_'), andaluza_: FRASES_DE('andaluza_') };
const prefijoVoz = (s, seat) => {
  const p = (seat != null && PERSONAJES[s.jugadores[seat].pers]) || {};
  return p.vz ? p.vz + '_' : p.f ? 'ella_' : '';
};
const decir = (s, seat, tipo) => { voz(s, alAzar(...FRASES[prefijoVoz(s, seat)][tipo])); };
/** Reacción de quien recibe: «¡Ay!» al herirle, burla al esquivar. Los hombres sin acento usan la voz del forajido. */
const REACCION = { ay: 3, fallo: 2 };
const reaccion = (s, seat, tipo) => { voz(s, alAzar(...n2(prefijoVoz(s, seat) + tipo, REACCION[tipo]))); };
/**
 * Animaciones de esta jugada, en orden: {t, de, a, ...} con asientos de origen y destino.
 * Viajan con el estado (como las voces), así que todos los dispositivos ven lo mismo.
 */
const anim = (s, ev) => { (s.anims = s.anims || []).push(ev); };
const alAzar = (...ids) => ids[Math.floor(RNG() * ids.length)];
export const cima = (s) => (s.cola.length ? s.cola[s.cola.length - 1] : null);
export const quienActua = (s) => (s.ganador ? null : cima(s) ? cima(s).actor : s.turno);
export const vivos = (s) => s.jugadores.filter((j) => j.vivo);
const nombre = (s, i) => s.jugadores[i].nombre;
const tieneMesa = (j, t) => j.mesa.some((c) => c.t === t);

function crearMazo(rng) {
  const tipos = [];
  for (const [t, n] of Object.entries(COMPOSICION)) for (let i = 0; i < n; i++) tipos.push(t);
  const combos = [];
  for (let r = 2; r <= 14; r++) for (const p of PALOS) combos.push({ s: p, r });
  const cs = barajar(combos, rng).concat(barajar(combos, rng).slice(0, tipos.length - combos.length));
  return barajar(tipos, rng).map((t, i) => ({ i, t, s: cs[i].s, r: cs[i].r }));
}

/** Saca n cartas del mazo (rebarajando el descarte si hace falta). */
function sacarDelMazo(s, n) {
  const out = [];
  for (let k = 0; k < n; k++) {
    if (!s.mazo.length) { s.mazo = barajar(s.descarte, RNG); s.descarte = []; }
    if (!s.mazo.length) break;
    out.push(s.mazo.pop());
  }
  return out;
}
function robar(s, seat, n) {
  const j = s.jugadores[seat];
  const cs = sacarDelMazo(s, n);
  j.mano.push(...cs);
  return cs;
}

/** Asientos vivos empezando en `desde` (incluido) y siguiendo el orden de la mesa. */
export function vivosDesde(s, desde) {
  const n = s.jugadores.length, out = [];
  for (let k = 0; k < n; k++) { const i = (desde + k) % n; if (s.jugadores[i].vivo) out.push(i); }
  return out;
}
const siguienteVivo = (s, desde) => { const l = vivosDesde(s, (desde + 1) % s.jugadores.length); return l.length ? l[0] : desde; };

/* ----------------------------------------------------------------- distancias */
export function distBase(s, a, b) {
  const v = vivos(s).map((j) => s.jugadores.indexOf(j));
  const ia = v.indexOf(a), ib = v.indexOf(b);
  if (ia < 0 || ib < 0) return 99;
  const d = Math.abs(ia - ib);
  return Math.min(d, v.length - d);
}
export function dist(s, a, b) {
  const A = s.jugadores[a], B = s.jugadores[b];
  let d = distBase(s, a, b);
  if (tieneMesa(B, 'mustang')) d++;
  if (B.pers === 'pablo') d++;
  if (tieneMesa(A, 'mira')) d--;
  if (A.pers === 'rosa') d--;
  return Math.max(1, d);
}
export function alcance(s, seat) {
  const arma = s.jugadores[seat].mesa.find((c) => CARTAS[c.t].arma);
  return arma ? CARTAS[arma.t].arma : 1;
}
const sinLimiteDisparos = (s, seat) => { const j = s.jugadores[seat]; return j.pers === 'willy' || tieneMesa(j, 'volcanica'); };

/* ------------------------------------------------------------- crear partida */
export function crearJuego(lobby, rng = _rng, opciones = {}) {
  RNG = rng;
  const n = lobby.length;
  if (n < MIN_JUGADORES || n > MAX_JUGADORES) err(`Se juega de ${MIN_JUGADORES} a ${MAX_JUGADORES} jugadores`);
  const roles = barajar(PLAN_ROLES[n], rng);
  const pers = barajar(Object.keys(PERSONAJES), rng);
  const mazo = crearMazo(rng);
  const s = {
    v: 1, opciones, jugadores: [], mazo, descarte: [], turno: 0, turnoN: 1, bangs: 0, cola: [],
    ganador: null, log: [], sosp: {}, sfx: { n: 0, t: '' }, ult: null, voces: ['inicio'], vozN: 1, anims: [], animN: 0,
  };
  lobby.forEach((l, i) => {
    const rol = roles[i], p = PERSONAJES[pers[i]];
    const max = p.v + (rol === 'sheriff' ? 1 : 0);
    s.jugadores.push({
      id: l.id, nombre: l.nombre, color: l.color, bot: !!l.bot, local: !!l.local, nivel: l.nivel || 2,
      rol, pers: pers[i], vidas: max, max, mano: [], mesa: [], vivo: true, revelado: rol === 'sheriff',
    });
  });
  s.jugadores.forEach((j, i) => { j.mano = sacarDelMazo(s, j.max); });
  s.turno = s.jugadores.findIndex((j) => j.rol === 'sheriff');
  log(s, `¡Comienza la partida! ${nombre(s, s.turno)} es el Sheriff.`);
  iniciarTurno(s);
  estabilizar(s);
  return s;
}

/* --------------------------------------------------------------- victoria */
function comprobarVictoria(s) {
  const v = vivos(s);
  if (!v.some((j) => j.rol === 'sheriff')) return v.length === 1 && v[0].rol === 'renegado' ? 'renegado' : 'forajidos';
  if (v.every((j) => j.rol === 'sheriff' || j.rol === 'ayudante')) return 'sheriff';
  return null;
}

/* ------------------------------------------------------------------ turnos */
function iniciarTurno(s) {
  s.bangs = 0;
  s.cola = [{ tipo: 'continuar', paso: 'dinamita', actor: s.turno }];
  log(s, `— Turno de ${nombre(s, s.turno)} —`);
}
function siguienteTurno(s) {
  s.cola = [];
  s.turno = siguienteVivo(s, s.turno);
  s.turnoN++;
  iniciarTurno(s);
}

/** Saca una carta del mazo al descarte (2 para Dandy Trébol, que elige la mejor). Devuelve {ok, carta}. */
function sacarCarta(s, seat, pred, para) {
  const j = s.jugadores[seat];
  const cs = sacarDelMazo(s, j.pers === 'suertudo' ? 2 : 1);
  s.descarte.push(...cs);
  if (!cs.length) return { ok: false, carta: null };
  const buena = cs.find(pred);
  const c = buena || cs[0];
  s.ult = { tipo: 'sacar', seat, carta: c, ok: !!buena, para };
  log(s, `${j.nombre} saca ${rangoTxt(c.r)}${c.s} (${para}): ${buena ? 'sí' : 'no'}.`);
  return { ok: !!buena, carta: c };
}

function ejecutarContinuar(s) {
  const p = s.cola.pop();
  const seat = p.actor, j = s.jugadores[seat];
  if (p.paso === 'dinamita') {
    s.cola.push({ tipo: 'continuar', paso: 'carcel', actor: seat });
    const idx = j.mesa.findIndex((c) => c.t === 'dinamita');
    if (idx < 0) return;
    const r = sacarCarta(s, seat, (c) => c.s === '♠' && c.r >= 2 && c.r <= 9, 'Dinamita');
    const [din] = j.mesa.splice(idx, 1);
    if (r.ok) {
      s.descarte.push(din);
      sfx(s, 'explosion'); anim(s, { t: 'explota', a: seat });
      log(s, `¡La dinamita explota en las manos de ${j.nombre}!`); voz(s, 'explosion');
      herir(s, seat, 3, null);
    } else {
      const orden = vivosDesde(s, (seat + 1) % s.jugadores.length).filter((i) => i !== seat && !tieneMesa(s.jugadores[i], 'dinamita'));
      if (orden.length) { s.jugadores[orden[0]].mesa.push(din); log(s, `La dinamita pasa a ${nombre(s, orden[0])}.`); voz(s, 'dinamita_pasa'); anim(s, { t: 'dinamita_pasa', de: seat, a: orden[0] }); }
      else j.mesa.push(din);
    }
  } else if (p.paso === 'carcel') {
    s.cola.push({ tipo: 'continuar', paso: 'robo', actor: seat });
    const idx = j.mesa.findIndex((c) => c.t === 'carcel');
    if (idx < 0) return;
    const r = sacarCarta(s, seat, (c) => c.s === '♥', 'Calabozo');
    s.descarte.push(...j.mesa.splice(idx, 1));
    if (!r.ok) {
      log(s, `${j.nombre} sigue en el calabozo: pierde el turno.`); voz(s, 'preso'); anim(s, { t: 'preso', a: seat });
      siguienteTurno(s);
    } else { log(s, `${j.nombre} sale del calabozo.`); voz(s, 'libre'); anim(s, { t: 'libre', a: seat }); }
  } else if (p.paso === 'robo') {
    if (j.pers === 'chuy') s.cola.push({ tipo: 'inicio', modo: 'chuy', actor: seat });
    else if (j.pers === 'pedro') s.cola.push({ tipo: 'inicio', modo: 'pedro', actor: seat });
    else if (j.pers === 'kit') {
      const cs = robar(s, seat, 3);
      s.cola.push({ tipo: 'inicio', modo: 'kit', actor: seat, nuevas: cs.map((c) => c.i) });
    } else if (j.pers === 'crupier') {
      const cs = robar(s, seat, 2);
      if (cs[1]) {
        log(s, `${j.nombre} enseña ${rangoTxt(cs[1].r)}${cs[1].s}.`);
        if (esRoja(cs[1])) { robar(s, seat, 1); log(s, `Es roja: ${j.nombre} roba otra carta.`); }
      }
    } else robar(s, seat, 2);
  }
}

/** Resuelve pasos automáticos y efectos pasivos hasta que alguien tenga que decidir. */
function estabilizar(s) {
  let guard = 0;
  while (!s.ganador && guard++ < 60) {
    for (const j of s.jugadores) {
      if (j.vivo && j.pers === 'susana' && j.mano.length === 0 && !(cima(s) && cima(s).tipo === 'continuar')) robar(s, s.jugadores.indexOf(j), 1);
    }
    const top = cima(s);
    if (top && top.tipo === 'continuar') { ejecutarContinuar(s); continue; }
    break;
  }
}

/* ------------------------------------------------------------- daño y muerte */
function puedeSalvar(s, seat) {
  return vivos(s).length > 2 && s.jugadores[seat].mano.some((c) => c.t === 'cerveza');
}
function herir(s, seat, n, causante) {
  const j = s.jugadores[seat];
  if (!j.vivo) return;
  j.vidas -= n;
  sfx(s, 'herida'); anim(s, { t: 'herida', a: seat, de: causante, n });
  log(s, `${j.nombre} pierde ${n} vida${n > 1 ? 's' : ''}${causante != null && causante !== seat ? ` por ${nombre(s, causante)}` : ''}.`);
  if (causante != null && causante !== seat && j.pers === 'forastero') {
    const c = s.jugadores[causante];
    for (let k = 0; k < n && c.vivo && c.mano.length; k++) {
      const [rob] = c.mano.splice(Math.floor(RNG() * c.mano.length), 1);
      j.mano.push(rob);
      log(s, `${j.nombre} le roba una carta a ${c.nombre}.`); anim(s, { t: 'roba', de: seat, a: causante });
    }
  }
  if (j.vidas <= 0) {
    if (puedeSalvar(s, seat)) s.cola.push({ tipo: 'salvar', actor: seat, causante });
    else morir(s, seat, causante);
    return;
  }
  reaccion(s, seat, 'ay');
  if (j.pers === 'tuerto') robar(s, seat, n);
}
function curar(s, seat, n = 1) {
  const j = s.jugadores[seat];
  if (j.vidas >= j.max) return false;
  j.vidas = Math.min(j.max, j.vidas + n);
  return true;
}
function morir(s, seat, causante) {
  const j = s.jugadores[seat];
  if (!j.vivo) return;
  j.vivo = false; j.revelado = true; j.vidas = 0;
  sfx(s, 'muerte'); anim(s, { t: 'muerte', a: seat });
  log(s, `☠️ ${j.nombre} queda eliminado: era ${ROLES[j.rol].n}.`);
  const botin = [...j.mano, ...j.mesa];
  j.mano = []; j.mesa = [];
  const buitre = s.jugadores.find((x) => x.vivo && x.pers === 'buitre');
  if (buitre) { buitre.mano.push(...botin); if (botin.length) log(s, `${buitre.nombre} se queda con sus ${botin.length} cartas.`); }
  else s.descarte.push(...botin);
  s.ganador = comprobarVictoria(s);
  voz(s, j.rol === 'sheriff' ? 'muerte_sheriff' : 'muerte');
  if (s.ganador) { s.cola = []; sfx(s, 'fin'); voz(s, 'gana_' + s.ganador); log(s, `¡Fin de la partida! Ganan: ${nombreBando(s.ganador)}.`); return; }
  const idx = causante != null ? causante : null;
  const c = idx != null ? s.jugadores[idx] : null;
  if (c && c.vivo && idx !== seat) {
    if (j.rol === 'forajido') { robar(s, idx, 3); log(s, `${c.nombre} cobra la recompensa: roba 3 cartas.`); decir(s, idx, 'recompensa'); }
    else if (j.rol === 'ayudante' && c.rol === 'sheriff') {
      s.descarte.push(...c.mano, ...c.mesa); c.mano = []; c.mesa = [];
      log(s, `El Sheriff ha matado a un ayudante: descarta todas sus cartas.`);
    }
  }
  if (seat === s.turno) siguienteTurno(s);
  else s.cola = s.cola.filter((p) => p.actor !== seat || p.tipo === 'continuar');
}
export const nombreBando = (g) => ({ sheriff: 'el Sheriff y sus ayudantes', forajidos: 'los Forajidos', renegado: 'el Lobo solitario' }[g] || g);

/** Registro público de quién ataca a quién: lo usan los bots para deducir roles. */
function hostil(s, a, t) {
  const A = s.jugadores[a], T = s.jugadores[t];
  s.sosp = s.sosp || {};
  const g = (k) => s.sosp[k] || 0;
  if (a === t) return;
  if (T.rol === 'sheriff') s.sosp[a] = g(a) + 2;
  else if (g(t) >= 2) s.sosp[a] = g(a) - 1;
  else if (g(t) < 0) s.sosp[a] = g(a) + 1;
}

/* -------------------------------------------------- qué se puede jugar (UI y bots) */
export function objetivosValidos(s, seat, carta) {
  const j = s.jugadores[seat];
  let t = carta.t;
  if (t === 'esquiva' && j.pers === 'calamidad') t = 'disparo';
  const otros = vivos(s).map((x) => s.jugadores.indexOf(x)).filter((i) => i !== seat);
  switch (t) {
    case 'disparo':
      if (s.bangs >= 1 && !sinLimiteDisparos(s, seat)) return [];
      return otros.filter((i) => dist(s, seat, i) <= alcance(s, seat));
    case 'panico': return otros.filter((i) => dist(s, seat, i) <= 1 && (s.jugadores[i].mano.length || s.jugadores[i].mesa.length));
    case 'desarme': return otros.filter((i) => s.jugadores[i].mano.length || s.jugadores[i].mesa.length);
    case 'duelo': return otros;
    case 'carcel': return otros.filter((i) => s.jugadores[i].rol !== 'sheriff' && !tieneMesa(s.jugadores[i], 'carcel'));
    default: return [];
  }
}
export const necesitaObjetivo = (s, seat, carta) => {
  const t = carta.t === 'esquiva' && s.jugadores[seat].pers === 'calamidad' ? 'disparo' : carta.t;
  return ['disparo', 'panico', 'desarme', 'duelo', 'carcel'].includes(t);
};
/** {ok, motivo, objetivos} — para resaltar cartas jugables en la interfaz. */
export function puedeJugar(s, seat, carta) {
  const j = s.jugadores[seat];
  if (s.ganador || cima(s) || s.turno !== seat) return { ok: false, motivo: 'No es tu turno' };
  let t = carta.t;
  if (t === 'esquiva') { if (j.pers !== 'calamidad') return { ok: false, motivo: 'La Esquiva se usa cuando te disparan' }; t = 'disparo'; }
  if (t === 'cerveza') {
    if (vivos(s).length <= 2) return { ok: false, motivo: 'Con 2 jugadores vivos el Trago no sirve' };
    if (j.vidas >= j.max) return { ok: false, motivo: 'Ya tienes todas las vidas' };
  }
  if (t === 'dinamita' || t === 'barril' || t === 'mira' || t === 'mustang') if (tieneMesa(j, t)) return { ok: false, motivo: 'Ya tienes esa carta en juego' };
  if (t === 'saloon' && vivos(s).every((x) => x.vidas >= x.max)) return { ok: false, motivo: 'Nadie necesita curarse' };
  if (necesitaObjetivo(s, seat, carta)) {
    const ob = objetivosValidos(s, seat, carta);
    if (!ob.length) {
      if (t === 'disparo' && s.bangs >= 1 && !sinLimiteDisparos(s, seat)) return { ok: false, motivo: 'Solo un PiumPium por turno' };
      return { ok: false, motivo: t === 'disparo' ? 'Nadie a tu alcance' : t === 'panico' ? 'Nadie a distancia 1' : 'No hay objetivos válidos' };
    }
    return { ok: true, objetivos: ob };
  }
  return { ok: true };
}
/** Cartas con las que puede responder el actor actual a la decisión pendiente. */
export function cartasDeRespuesta(s, seat) {
  const top = cima(s); if (!top || top.actor !== seat) return [];
  const j = s.jugadores[seat], cal = j.pers === 'calamidad';
  const es = (c, a, b) => c.t === a || (cal && c.t === b);
  if (top.tipo === 'ataque') {
    return j.mano.filter((c) => (top.clase === 'indios' ? es(c, 'disparo', 'esquiva') : es(c, 'esquiva', 'disparo')));
  }
  if (top.tipo === 'duelo') return j.mano.filter((c) => es(c, 'disparo', 'esquiva'));
  if (top.tipo === 'salvar') return j.mano.filter((c) => c.t === 'cerveza');
  return [];
}
export const barrilesDisponibles = (s, seat) => {
  const top = cima(s); const j = s.jugadores[seat];
  if (!top || top.tipo !== 'ataque' || top.clase === 'indios') return 0;
  return (tieneMesa(j, 'barril') ? 1 : 0) + (j.pers === 'jordan' ? 1 : 0) - (top.bar || 0);
};

/* ----------------------------------------------------------------- acciones */
function necesidad(s, p) { return p.clase === 'disparo' && s.jugadores[p.origen].pers === 'maton' ? 2 : 1; }

function resolverAtaque(s, p, golpe) {
  const victima = p.objetivo;
  let next = null;
  while (p.cola.length) { const c = p.cola.shift(); if (s.jugadores[c].vivo) { next = c; break; } }
  if (next !== null) { p.objetivo = next; p.actor = next; p.necesita = necesidad(s, p); p.bar = 0; }
  else s.cola.pop();
  if (golpe) herir(s, victima, 1, p.origen);
  else sfx(s, 'esquiva');
}

function quitarDeMano(s, j, id) {
  const k = j.mano.findIndex((c) => c.i === id);
  if (k < 0) err('No tienes esa carta');
  return j.mano.splice(k, 1)[0];
}

function jugar(s, seat, acc) {
  const j = s.jugadores[seat];
  const carta = j.mano.find((c) => c.i === acc.carta);
  if (!carta) err('No tienes esa carta');
  const pj = puedeJugar(s, seat, carta);
  if (!pj.ok) err(pj.motivo);
  let t = carta.t;
  if (t === 'esquiva') t = 'disparo'; // Juana Pólvora (ya validado)
  const obj = acc.objetivo;
  if (necesitaObjetivo(s, seat, carta) && !pj.objetivos.includes(obj)) err('Ese objetivo no es válido');
  const gastar = () => { s.descarte.push(quitarDeMano(s, j, carta.i)); };
  const T = obj != null ? s.jugadores[obj] : null;

  switch (t) {
    case 'disparo': {
      gastar(); s.bangs++;
      hostil(s, seat, obj);
      log(s, `${j.nombre} dispara a ${T.nombre}.`);
      // 2.º PiumPium (o más) en el mismo turno: frase de racha
      sfx(s, 'disparo'); decir(s, seat, s.bangs >= 2 ? 'racha' : 'disparo'); anim(s, { t: 'tiro', de: seat, a: obj });
      s.cola.push({ tipo: 'ataque', clase: 'disparo', origen: seat, objetivo: obj, actor: obj, cola: [], necesita: 0, bar: 0 });
      cima(s).necesita = necesidad(s, cima(s));
      break;
    }
    case 'cerveza': gastar(); curar(s, seat); log(s, `${j.nombre} se toma un trago.`); sfx(s, 'cura'); voz(s, 'trago'); anim(s, { t: 'trago', a: seat }); break;
    case 'saloon':
      gastar(); vivos(s).forEach((x) => curar(s, s.jugadores.indexOf(x))); log(s, `${j.nombre} invita a todos en la taberna: todos recuperan 1 vida.`); sfx(s, 'cura'); voz(s, 'taberna'); anim(s, { t: 'taberna', de: seat, a: vivos(s).map((x) => s.jugadores.indexOf(x)) }); break;
    case 'diligencia': gastar(); robar(s, seat, 2); log(s, `${j.nombre} roba 2 cartas (Diligencia).`); voz(s, 'diligencia'); anim(s, { t: 'mazo', a: seat, n: 2 }); break;
    case 'tren': gastar(); robar(s, seat, 3); log(s, `${j.nombre} roba 3 cartas (Tren).`); voz(s, 'tren'); anim(s, { t: 'mazo', a: seat, n: 3 }); break;
    case 'emporio': {
      gastar();
      const orden = vivosDesde(s, seat);
      const cartas = sacarDelMazo(s, orden.length);
      log(s, `${j.nombre} abre el almacén.`); voz(s, 'almacen'); anim(s, { t: 'almacen', de: seat });
      s.cola.push({ tipo: 'emporio', cartas, orden, idx: 0, actor: orden[0] });
      break;
    }
    case 'panico':
    case 'desarme': {
      gastar();
      let c;
      if (acc.sobre === 'mano' || acc.sobre == null) {
        if (!T.mano.length) { if (!T.mesa.length) err('Ese jugador no tiene cartas'); err('Elige una carta de su mesa'); }
        c = T.mano.splice(Math.floor(RNG() * T.mano.length), 1)[0];
        if (t === 'panico') { j.mano.push(c); log(s, `${j.nombre} roba una carta de la mano de ${T.nombre}.`); }
        else { s.descarte.push(c); log(s, `${T.nombre} descarta una carta de su mano (${CARTAS[c.t].n}).`); }
      } else {
        const k = T.mesa.findIndex((x) => x.i === acc.sobre);
        if (k < 0) err('Esa carta no está en su mesa');
        c = T.mesa.splice(k, 1)[0];
        if (t === 'panico') { j.mano.push(c); log(s, `${j.nombre} roba ${CARTAS[c.t].n} de la mesa de ${T.nombre}.`); }
        else { s.descarte.push(c); log(s, `${j.nombre} desarma a ${T.nombre}: ${CARTAS[c.t].n} al descarte.`); }
      }
      hostil(s, seat, obj);
      decir(s, seat, t === 'panico' ? 'robo' : 'desarme');
      anim(s, t === 'panico' ? { t: 'roba', de: seat, a: obj, mesa: acc.sobre != null && acc.sobre !== 'mano' } : { t: 'desarme', de: seat, a: obj, c: c.t });
      break;
    }
    case 'duelo':
      gastar(); hostil(s, seat, obj);
      log(s, `${j.nombre} reta a duelo a ${T.nombre}.`); sfx(s, 'duelo'); voz(s, 'duelo'); anim(s, { t: 'duelo', de: seat, a: obj });
      s.cola.push({ tipo: 'duelo', origen: seat, objetivo: obj, actor: obj });
      break;
    case 'indios':
    case 'ametralladora': {
      gastar();
      const orden = vivosDesde(s, (seat + 1) % s.jugadores.length).filter((i) => i !== seat);
      const clase = t === 'indios' ? 'indios' : 'ametralladora';
      log(s, t === 'indios' ? `${j.nombre} lanza una emboscada: todos descartan un PiumPium o pierden 1 vida.` : `${j.nombre} abre fuego a todos: descartad una Esquiva o perded 1 vida.`);
      sfx(s, 'disparo'); voz(s, t === 'indios' ? 'emboscada' : 'rafaga'); anim(s, { t: t === 'indios' ? 'emboscada' : 'rafaga', de: seat, a: orden });
      const p = { tipo: 'ataque', clase, origen: seat, objetivo: orden[0], actor: orden[0], cola: orden.slice(1), necesita: 1, bar: 0 };
      s.cola.push(p);
      break;
    }
    case 'carcel': {
      gastar();
      const c = s.descarte.pop(); T.mesa.push(c);
      hostil(s, seat, obj);
      log(s, `${j.nombre} mete en el calabozo a ${T.nombre}.`); voz(s, 'calabozo'); anim(s, { t: 'calabozo', de: seat, a: obj });
      break;
    }
    default: {
      // equipo azul: dinamita, barril, mira, mustang, armas
      const c = quitarDeMano(s, j, carta.i);
      if (CARTAS[t].arma) {
        const k = j.mesa.findIndex((x) => CARTAS[x.t].arma);
        if (k >= 0) s.descarte.push(...j.mesa.splice(k, 1));
      }
      j.mesa.push(c);
      log(s, `${j.nombre} equipa ${CARTAS[t].n}.`);
      sfx(s, t === 'dinamita' ? 'mecha' : 'equipo');
      if (t === 'dinamita') voz(s, 'dinamita'); else if (CARTAS[t].arma) voz(s, 'arma');
      anim(s, { t: t === 'dinamita' ? 'mecha' : 'equipa', a: seat, c: t });
    }
  }
}

function terminarTurno(s, seat) {
  const j = s.jugadores[seat];
  if (j.mano.length > j.vidas) { s.cola.push({ tipo: 'descartar', actor: seat }); return; }
  siguienteTurno(s);
}

export function aplicar(estado, acc, seat, rng = _rng) {
  const s = estado;
  RNG = rng;
  if (s.ganador) err('La partida ha terminado');
  const top = cima(s);
  const actor = top ? top.actor : s.turno;
  if (actor !== seat) err('Ahora no te toca a ti');
  s.voces = []; s.anims = [];
  const j = s.jugadores[seat];
  if (!j.vivo) err('Estás eliminado');

  // Habilidad de Doc Jarabe: se puede usar siempre que te toque decidir
  if (acc.t === 'sid') {
    if (j.pers !== 'sid') err('No tienes esa habilidad');
    const ids = (acc.cartas || []).slice(0, 2);
    if (ids.length !== 2 || ids[0] === ids[1]) err('Elige 2 cartas distintas');
    if (j.vidas >= j.max) err('Ya tienes todas las vidas');
    if (ids.some((id) => !j.mano.some((c) => c.i === id))) err('No tienes esas cartas');
    ids.forEach((id) => s.descarte.push(quitarDeMano(s, j, id)));
    curar(s, seat); log(s, `${j.nombre} descarta 2 cartas y recupera 1 vida.`); sfx(s, 'cura'); anim(s, { t: 'trago', a: seat });
    if (top && top.tipo === 'salvar') {
      if (j.vidas >= 1) s.cola.pop();
      else if (!puedeSalvar(s, seat) && j.mano.length < 2) { s.cola.pop(); morir(s, seat, top.causante); }
    }
    estabilizar(s);
    if (s.voces.length) s.vozN = (s.vozN || 0) + 1;
    if (s.anims.length) s.animN = (s.animN || 0) + 1;
    return s;
  }

  if (!top) {
    if (acc.t === 'jugar') jugar(s, seat, acc);
    else if (acc.t === 'pasar') terminarTurno(s, seat);
    else err('Acción no válida');
  } else if (top.tipo === 'ataque') {
    if (acc.t === 'recibir') resolverAtaque(s, top, true);
    else if (acc.t === 'responder') {
      const ok = cartasDeRespuesta(s, seat).find((c) => c.i === acc.carta);
      if (!ok) err(top.clase === 'indios' ? 'Necesitas descartar un PiumPium' : 'Necesitas una Esquiva');
      s.descarte.push(quitarDeMano(s, j, ok.i));
      if (top.clase === 'indios') { log(s, `${j.nombre} descarta un PiumPium y se libra.`); anim(s, { t: 'libra', a: seat, de: top.origen }); resolverAtaque(s, top, false); }
      else {
        top.necesita--;
        log(s, `${j.nombre} esquiva${top.necesita > 0 ? ` (aún necesita ${top.necesita} más)` : ''}.`); reaccion(s, seat, 'fallo'); anim(s, { t: 'esquiva', a: seat, de: top.origen });
        if (top.necesita <= 0) resolverAtaque(s, top, false);
      }
    } else if (acc.t === 'barril') {
      if (barrilesDisponibles(s, seat) <= 0) err('No puedes usar el barril');
      top.bar = (top.bar || 0) + 1;
      const r = sacarCarta(s, seat, (c) => c.s === '♥', 'Barril');
      anim(s, { t: r.ok ? 'barril' : 'barril_falla', a: seat, de: top.origen });
      if (r.ok) { voz(s, 'barril'); top.necesita--; if (top.necesita <= 0) resolverAtaque(s, top, false); }
    } else err('Acción no válida');
  } else if (top.tipo === 'duelo') {
    if (acc.t === 'recibir') {
      const perdedor = top.actor, otro = perdedor === top.objetivo ? top.origen : top.objetivo;
      s.cola.pop();
      log(s, `${nombre(s, perdedor)} pierde el duelo.`);
      herir(s, perdedor, 1, otro);
    } else if (acc.t === 'responder') {
      const ok = cartasDeRespuesta(s, seat).find((c) => c.i === acc.carta);
      if (!ok) err('Necesitas descartar un PiumPium');
      s.descarte.push(quitarDeMano(s, j, ok.i));
      log(s, `${j.nombre} responde en el duelo.`); sfx(s, 'disparo');
      anim(s, { t: 'duelo_resp', de: seat, a: seat === top.objetivo ? top.origen : top.objetivo });
      top.actor = seat === top.objetivo ? top.origen : top.objetivo;
    } else err('Acción no válida');
  } else if (top.tipo === 'emporio') {
    if (acc.t !== 'elegir') err('Elige una carta del almacén');
    const k = top.cartas.findIndex((c) => c.i === acc.carta);
    if (k < 0) err('Esa carta no está en el almacén');
    const [c] = top.cartas.splice(k, 1);
    j.mano.push(c);
    log(s, `${j.nombre} elige una carta del almacén.`); anim(s, { t: 'elige', a: seat });
    top.idx++;
    let sig = null;
    while (top.idx < top.orden.length) { if (s.jugadores[top.orden[top.idx]].vivo) { sig = top.orden[top.idx]; break; } top.idx++; }
    if (sig === null || !top.cartas.length) { s.descarte.push(...top.cartas); s.cola.pop(); }
    else top.actor = sig;
  } else if (top.tipo === 'inicio') {
    if (acc.t !== 'inicio') err('Acción no válida');
    if (top.modo === 'chuy') {
      if (acc.de === 'mazo' || acc.de == null) robar(s, seat, 2);
      else {
        const T = s.jugadores[acc.de];
        if (!T || !T.vivo || acc.de === seat || !T.mano.length) err('Ese jugador no tiene cartas');
        const c = T.mano.splice(0, 1)[0]; // la 1.ª carta de su mano
        j.mano.push(c);
        log(s, `${j.nombre} roba una carta de la mano de ${T.nombre}.`); anim(s, { t: 'roba', de: seat, a: acc.de });
        robar(s, seat, 1);
      }
    } else if (top.modo === 'pedro') {
      if (acc.de === 'descarte' && s.descarte.length) { j.mano.push(s.descarte.pop()); log(s, `${j.nombre} roba la carta superior del descarte.`); robar(s, seat, 1); }
      else robar(s, seat, 2);
    } else if (top.modo === 'kit') {
      if (!top.nuevas.includes(acc.devolver)) err('Devuelve una de las 3 cartas que acabas de robar');
      s.mazo.push(quitarDeMano(s, j, acc.devolver));
      log(s, `${j.nombre} devuelve una carta al mazo.`);
    }
    s.cola.pop();
  } else if (top.tipo === 'salvar') {
    if (acc.t === 'rendirse') { s.cola.pop(); morir(s, seat, top.causante); }
    else if (acc.t === 'responder') {
      const ok = cartasDeRespuesta(s, seat).find((c) => c.i === acc.carta);
      if (!ok) err('Necesitas un Trago');
      s.descarte.push(quitarDeMano(s, j, ok.i));
      j.vidas++; sfx(s, 'cura'); anim(s, { t: 'trago', a: seat });
      log(s, `${j.nombre} se toma un trago y se salva.`); voz(s, 'salvado');
      if (j.vidas >= 1) s.cola.pop();
      else if (!puedeSalvar(s, seat)) { s.cola.pop(); morir(s, seat, top.causante); }
    } else err('Acción no válida');
  } else if (top.tipo === 'descartar') {
    if (acc.t !== 'descartar') err('Debes descartar hasta tener tantas cartas como vidas');
    s.descarte.push(quitarDeMano(s, j, acc.carta));
    if (j.mano.length <= j.vidas) { s.cola.pop(); siguienteTurno(s); }
  } else err('Acción no válida');

  estabilizar(s);
  if (s.voces.length) s.vozN = (s.vozN || 0) + 1;
  if (s.anims.length) s.animN = (s.animN || 0) + 1;
  return s;
}

/** Texto corto que describe lo que espera el juego (para la barra de estado). */
export function descripcionPendiente(s) {
  if (s.ganador) return `Fin de la partida: ${nombreBando(s.ganador)}`;
  const top = cima(s);
  if (!top) return `Turno de ${nombre(s, s.turno)}`;
  const a = nombre(s, top.actor);
  switch (top.tipo) {
    case 'ataque': return top.clase === 'indios' ? `${a} debe descartar un PiumPium` : `${a} es atacado: ¿Esquiva?`;
    case 'duelo': return `Duelo: ${a} debe descartar un PiumPium`;
    case 'emporio': return `Almacén: elige ${a}`;
    case 'salvar': return `${a} está a punto de morir`;
    case 'inicio': return `${a} elige cómo robar`;
    case 'descartar': return `${a} descarta hasta su límite`;
    default: return `Turno de ${a}`;
  }
}
