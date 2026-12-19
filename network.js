/* ============================================================================
 * network.js — Salas y sincronización en tiempo real
 * ----------------------------------------------------------------------------
 * Dos "almacenes" con la misma interfaz:
 *   · Firebase Realtime Database (si firebase-config.js está rellenado)
 *   · Modo local (localStorage, entre pestañas del mismo navegador) para pruebas
 *
 * Estructura en la base de datos:
 *   salas/CODIGO = {
 *     juego_tipo: 'fdo', max, host, fase: 'lobby'|'juego', creada,
 *     jugadores: { pid: { n: nombre, c: color, t: orden, bot?, niv?, loc? } },
 *     juego: "<estado de la partida serializado a JSON>"
 *   }
 * Cada acción es una TRANSACCIÓN: se lee el estado, se aplica la regla
 * (game-rules.js) y se escribe; si dos jugadores actúan a la vez Firebase
 * reintenta, así que nunca se pierde un movimiento.
 * ========================================================================== */
import { firebaseConfig, FIREBASE_LISTO } from './firebase-config.js';
import { crearJuego, aplicar, ReglaError, COLORES, MIN_JUGADORES, MAX_JUGADORES } from './game-rules.js';
import { leerLS, guardarLS } from './almacen.js';

const FB_VER = '10.12.2';
const TIPO = 'fdo';
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
let modo = 'local';
let store = null;

export const esLocal = () => modo === 'local';

/** Identificador anónimo y persistente de este jugador/dispositivo. */
export function pid() {
  let p = leerLS('fdo_pid');
  if (!p) {
    p = 'p' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
    guardarLS('fdo_pid', p);
  }
  return p;
}

/* ------------------------------------------------------------- Almacén Firebase */
async function crearStoreFirebase() {
  // Sin conexión no se espera: se juega en local al momento. Con mala cobertura, como mucho 8 s.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Sin conexión');
  const limite = new Promise((_, ko) => setTimeout(() => ko(new Error('Firebase tarda demasiado')), 8000));
  const [{ initializeApp }, db] = await Promise.race([Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-database.js`),
  ]), limite]);
  const app = initializeApp(firebaseConfig, 'forajidos');
  const base = db.getDatabase(app);
  const R = (code) => db.ref(base, 'salas/' + code);
  const retenidos = new Map();
  return {
    async get(code) { return (await db.get(R(code))).val(); },
    async tx(code, fn) {
      // Firebase puede lanzar la 1.ª pasada con la caché local vacía (cur === null) aunque la sala exista:
      // en ese caso devolvemos null para que el servidor compare y reintente con el dato real.
      let error = null;
      const r = await db.runTransaction(R(code), (cur) => {
        error = null;
        const c = cur === undefined ? null : cur;
        try {
          const v = fn(c);
          return v === undefined && c === null ? null : v;
        } catch (e) { error = e; return c === null ? null : undefined; }
      });
      if (error) throw error;
      return r.snapshot.val();
    },
    listen(code, cb) { return db.onValue(R(code), (snap) => cb(snap.val())); },
    retener(code) { if (!retenidos.has(code)) retenidos.set(code, db.onValue(R(code), () => {})); },
    soltar(code) { const u = retenidos.get(code); if (u) { u(); retenidos.delete(code); } },
  };
}

/* ---------------------------------------------------------------- Almacén local */
function crearStoreLocal() {
  const KEY = 'fdo_local_db';
  const DIA = 24 * 3600 * 1000;
  const leer = () => { try { return JSON.parse(leerLS(KEY) || '{}'); } catch { return {}; } };
  // Guarda; si el navegador se queda sin espacio, tira las salas de más de un día y,
  // si aún no cabe, todas menos la actual (las partidas locales viejas no se recuperan nunca).
  const escribir = (d, actual) => {
    if (guardarLS(KEY, JSON.stringify(d))) return;
    for (const k of Object.keys(d)) if (k !== actual && !(Date.now() - (d[k].creada || 0) < DIA)) delete d[k];
    if (guardarLS(KEY, JSON.stringify(d))) return;
    for (const k of Object.keys(d)) if (k !== actual) delete d[k];
    guardarLS(KEY, JSON.stringify(d));
  };
  // Al arrancar, limpia salas locales de hace más de una semana
  { const d = leer(); let cambio = false; for (const k of Object.keys(d)) if (!(Date.now() - (d[k].creada || 0) < 7 * DIA)) { delete d[k]; cambio = true; } if (cambio) escribir(d); }
  const oyentes = new Map();
  const avisar = (code) => { (oyentes.get(code) || []).forEach((cb) => cb(leer()[code] ?? null)); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) oyentes.forEach((_, code) => avisar(code)); });
  return {
    async get(code) { return leer()[code] ?? null; },
    async tx(code, fn) {
      const d = leer();
      const nuevo = fn(d[code] ?? null);
      if (nuevo === undefined) return d[code] ?? null;
      if (nuevo === null) delete d[code]; else d[code] = nuevo;
      escribir(d, code);
      avisar(code);
      return nuevo;
    },
    listen(code, cb) {
      if (!oyentes.has(code)) oyentes.set(code, new Set());
      oyentes.get(code).add(cb);
      setTimeout(() => cb(leer()[code] ?? null), 0);
      return () => oyentes.get(code).delete(cb);
    },
    retener() {}, soltar() {},
  };
}

let storeOnline = null, storeLocal = null, modoOnline = 'local';

/** Arranca la red. Devuelve 'firebase' o 'local' (si Firebase no está configurado o falla). */
export async function iniciarRed() {
  if (!storeLocal) storeLocal = crearStoreLocal();
  if (!storeOnline) {
    if (FIREBASE_LISTO) {
      try { storeOnline = await crearStoreFirebase(); modoOnline = 'firebase'; }
      catch (e) { console.error('Firebase no disponible, usando modo local', e); storeOnline = storeLocal; modoOnline = 'local'; }
    } else { storeOnline = storeLocal; modoOnline = 'local'; }
  }
  return usarOnline();
}
/** Partida en solitario contra bots: usa el almacén local (sin Firebase ni compartir enlace). */
export function usarLocal() { store = storeLocal; modo = 'local'; return modo; }
/** Partida con amigos: Firebase (o local si no está configurado). */
export function usarOnline() { store = storeOnline; modo = modoOnline; return modo; }
export const firebaseActivo = () => modoOnline === 'firebase';

/* ------------------------------------------------------------------ Salas */
const limpiar = (t) => String(t || '').replace(/[<>]/g, '').trim().slice(0, 14);
export const normalizarCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
const colorLibre = (js, pref) => {
  const usados = new Set(Object.values(js).map((j) => j.c));
  return usados.has(pref) || !pref ? (COLORES.find((c) => !usados.has(c.id)) || COLORES[0]).id : pref;
};

function hidratar(v) {
  if (!v || v.juego_tipo !== TIPO) return null;
  return { ...v, jugadores: v.jugadores || {}, juego: v.juego ? JSON.parse(v.juego) : null };
}

export async function crearSala({ nombre, color, max }) {
  nombre = limpiar(nombre);
  if (!nombre) throw new Error('Escribe tu nombre');
  max = Math.min(MAX_JUGADORES, Math.max(MIN_JUGADORES, max | 0 || MIN_JUGADORES));
  for (let i = 0; i < 12; i++) {
    let code = '';
    for (let k = 0; k < 4; k++) code += LETRAS[Math.floor(Math.random() * LETRAS.length)];
    let creada = false;
    await store.tx(code, (cur) => {
      if (cur) return undefined;
      creada = true;
      return { juego_tipo: TIPO, max, host: pid(), fase: 'lobby', creada: Date.now(), jugadores: { [pid()]: { n: nombre, c: color, t: Date.now() } } };
    });
    if (creada) { store.retener(code); return code; }
  }
  throw new Error('No se pudo crear la sala, inténtalo de nuevo');
}

export async function unirseSala(code, { nombre, color }) {
  code = normalizarCodigo(code);
  nombre = limpiar(nombre);
  if (!nombre) throw new Error('Escribe tu nombre');
  if (code.length < 4) throw new Error('Código de sala no válido');
  const existe = await store.get(code);
  if (!existe || existe.juego_tipo !== TIPO) throw new Error('No existe ninguna sala con ese código');
  store.retener(code);
  try {
    await store.tx(code, (sala) => {
      if (!sala || sala.juego_tipo !== TIPO) throw new Error('No existe ninguna sala con ese código');
      const js = sala.jugadores || {};
      const yo = pid();
      if (js[yo]) return undefined; // ya estaba dentro: reconectar
      if (sala.fase !== 'lobby') throw new Error('Esa partida ya ha comenzado');
      if (Object.keys(js).length >= sala.max) throw new Error('La sala está llena');
      js[yo] = { n: nombre, c: colorLibre(js, color), t: Date.now() };
      sala.jugadores = js;
      return sala;
    });
  } catch (e) { store.soltar(code); throw e; }
  return code;
}

export function suscribir(code, cb) {
  return store.listen(code, (v) => cb(hidratar(v)));
}

export async function cambiarMax(code, max) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || sala.host !== pid()) return undefined;
    if (max < MIN_JUGADORES || max > MAX_JUGADORES) throw new Error('Número no válido');
    if (max < Object.keys(sala.jugadores || {}).length) throw new Error('Ya hay más jugadores que eso en la sala');
    sala.max = max;
    return sala;
  });
}

export async function cambiarColor(code, color) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || !sala.jugadores[pid()]) return undefined;
    if (Object.entries(sala.jugadores).some(([k, j]) => k !== pid() && j.c === color)) throw new Error('Ese color ya está ocupado');
    sala.jugadores[pid()].c = color;
    return sala;
  });
}

export async function salirSala(code) {
  try {
    await store.tx(code, (sala) => {
      if (!sala || sala.fase !== 'lobby') return undefined;
      delete sala.jugadores[pid()];
      const resto = Object.entries(sala.jugadores).sort((a, b) => a[1].t - b[1].t);
      if (!resto.some(([, j]) => !j.bot && !j.loc)) return null; // sin humanos: sala borrada
      if (sala.host === pid()) sala.host = resto.find(([, j]) => !j.bot && !j.loc)[0];
      return sala;
    });
  } catch (e) { /* sin conexión: da igual */ }
  store.soltar(code);
}

/** Borra una sala (abandonar una partida contra bots o en el mismo dispositivo). */
export async function abandonarSala(code) {
  try { await store.tx(code, () => null); } catch (e) { /* ya no existe */ }
  store.soltar(code);
}

export async function iniciarPartida(code) {
  await store.tx(code, (sala) => {
    if (!sala) throw new Error('La sala no existe');
    if (sala.fase !== 'lobby') return undefined;
    if (sala.host !== pid()) throw new Error('Solo el anfitrión puede empezar');
    const js = Object.entries(sala.jugadores).sort((a, b) => a[1].t - b[1].t);
    if (js.length < MIN_JUGADORES) throw new Error(`Hacen falta al menos ${MIN_JUGADORES} jugadores (añade bots)`);
    const estado = crearJuego(js.map(([id, j]) => ({ id, nombre: j.n, color: j.c, bot: !!j.bot, local: !!j.loc, nivel: j.niv || 2 })), Math.random, {});
    sala.fase = 'juego';
    sala.juego = JSON.stringify(estado);
    return sala;
  });
}

/** Envía una acción de juego. `seat` = asiento que actúa. Lanza Error con mensaje legible. */
export async function accion(code, acc, seat) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'juego') throw new Error('La partida no está en curso');
    const s = JSON.parse(sala.juego);
    const j = s.jugadores[seat];
    if (!j || (!j.bot && !j.local && j.id !== pid())) throw new Error('No eres ese jugador');
    sala.juego = JSON.stringify(aplicar(s, acc, seat));
    return sala;
  });
}

const NOMBRES_BOT = ['Billy', 'Dolores', 'Wyatt', 'Annie', 'Doc', 'Belle', 'Jesse'];

/** Añade un bot a la sala. Lo ejecuta el navegador del anfitrión. */
export async function anadirBot(code, nivel = 2) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby') return undefined;
    if (sala.host !== pid()) throw new Error('Solo el anfitrión puede añadir bots');
    const js = sala.jugadores;
    if (Object.keys(js).length >= sala.max) throw new Error('La sala está llena');
    const nombres = new Set(Object.values(js).map((j) => j.n));
    const nombre = 'Bot ' + (NOMBRES_BOT.find((x) => !nombres.has('Bot ' + x)) || 'X' + Date.now() % 100);
    const id = 'bot' + Math.random().toString(36).slice(2, 7);
    js[id] = { n: nombre, c: colorLibre(js, null), t: Date.now(), bot: 1, niv: nivel };
    return sala;
  });
}

/** Otro jugador humano que comparte este dispositivo (solo en partidas locales). */
export async function anadirLocal(code, nombre) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby') return undefined;
    if (sala.host !== pid()) throw new Error('Solo el anfitrión puede añadir jugadores');
    const js = sala.jugadores;
    if (Object.keys(js).length >= sala.max) throw new Error('La sala está llena');
    js['loc' + Math.random().toString(36).slice(2, 7)] = { n: limpiar(nombre) || 'Jugador', c: colorLibre(js, null), t: Date.now(), loc: 1 };
    return sala;
  });
}

export async function quitarBot(code, botId) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || sala.host !== pid()) return undefined;
    if (sala.jugadores[botId] && (sala.jugadores[botId].bot || sala.jugadores[botId].loc)) delete sala.jugadores[botId];
    return sala;
  });
}

export { ReglaError };
