/* ============================================================================
 * bot.js — Jugador automático de "Forajidos del Oeste"
 * ----------------------------------------------------------------------------
 * decidir(estado, asiento) devuelve UNA acción legal (la misma forma que las de
 * game-rules.js) o null si ese bot no tiene nada que hacer ahora.
 *
 * Los bots no ven los roles ocultos: deducen bandos con lo que es público
 * (quién dispara al Sheriff, quién protege a quién) mediante s.sosp[asiento]:
 *   ≥ 2  parece enemigo del Sheriff     < 0  parece aliado del Sheriff
 * ========================================================================== */
import * as R from './game-rules.js';

const rnd = () => Math.random();

export const NIVELES = {
  1: { nombre: 'Fácil', error: 0.22, ruido: 2.2, memoria: 0.5 },
  2: { nombre: 'Normal', error: 0.08, ruido: 0.9, memoria: 0.85 },
  3: { nombre: 'Difícil', error: 0, ruido: 0.15, memoria: 1 },
};
const nivelDe = (s, seat) => NIVELES[(s.jugadores[seat] || {}).nivel] || NIVELES[2];

/** Valor de conservar una carta (para descartar / elegir / robar). */
const VALOR = {
  esquiva: 9, cerveza: 8, barril: 8, disparo: 7, duelo: 6, panico: 6, desarme: 5, mustang: 6, mira: 4,
  saloon: 5, diligencia: 6, tren: 6, emporio: 5, indios: 5, ametralladora: 5, carcel: 6, dinamita: 3,
  volcanica: 4, schofield: 4, remington: 5, carabina: 5, winchester: 6,
};
const valor = (c) => VALOR[c.t] || 3;

/** Cuánto «cae bien» otro jugador: >0 aliado, <0 enemigo (según mi rol y lo que he visto). */
function afinidad(s, yo, otro) {
  const A = s.jugadores[yo], B = s.jugadores[otro];
  const sosp = (s.sosp || {})[otro] || 0;
  const vivosN = R.vivos(s).length;
  const k = nivelDe(s, yo).memoria;
  const dedu = sosp * k;
  switch (A.rol) {
    case 'sheriff':
      if (dedu >= 2) return -3;
      if (dedu < 0) return 2;
      return -0.4;
    case 'ayudante':
      if (B.rol === 'sheriff') return 99;
      if (dedu >= 2) return -3;
      if (dedu < 0) return 1.5;
      return -0.4;
    case 'forajido':
      if (B.rol === 'sheriff') return -6;
      if (dedu >= 2) return 2;
      if (dedu < 0) return -2;
      return -0.5;
    case 'renegado':
      // Le conviene que el Sheriff aguante hasta quedarse a solas con él: si lo mata antes, ganan los forajidos.
      if (B.rol === 'sheriff') return vivosN <= 2 ? -10 : (B.vidas <= 2 ? 3 : 1.5);
      if (dedu >= 2) return vivosN <= 3 ? -3 : -1.5;
      if (dedu < 0) return -1;
      return -0.7;
    default: return 0;
  }
}
/** Interés de atacar a `otro` (mayor = mejor objetivo). */
function interes(s, yo, otro) {
  const B = s.jugadores[otro];
  const N = nivelDe(s, yo);
  let v = -afinidad(s, yo, otro);
  if (B.vidas === 1) v += 0.8;
  v += (rnd() - 0.5) * N.ruido;
  return v;
}
const esAliado = (s, yo, otro) => afinidad(s, yo, otro) > 0.5;
const esEnemigo = (s, yo, otro) => afinidad(s, yo, otro) < -0.8;

function mejorPor(lista, f) { let b = null, bv = -Infinity; for (const x of lista) { const v = f(x); if (v > bv) { bv = v; b = x; } } return b; }

/* ---------------------------------------------------------------- reacciones */
function reaccionar(s, seat, top) {
  const j = s.jugadores[seat];
  const resp = R.cartasDeRespuesta(s, seat);
  if (top.tipo === 'ataque') {
    if (R.barrilesDisponibles(s, seat) > 0) return { t: 'barril' };
    if (resp.length) {
      // Contra un aliado que te dispara por error igual te defiendes; solo se rinde por apuros de cartas en emboscadas inofensivas
      const menor = resp.reduce((a, b) => (valor(a) <= valor(b) ? a : b));
      if (top.clase === 'indios' && j.vidas >= 4 && j.mano.length <= 2 && resp.length === 1 && rnd() < 0.3) return { t: 'recibir' };
      return { t: 'responder', carta: menor.i };
    }
    return { t: 'recibir' };
  }
  if (top.tipo === 'duelo') return resp.length ? { t: 'responder', carta: resp[0].i } : { t: 'recibir' };
  if (top.tipo === 'salvar') return resp.length ? { t: 'responder', carta: resp[0].i } : { t: 'rendirse' };
  if (top.tipo === 'emporio') {
    const c = mejorPor(top.cartas, (x) => valor(x) + rnd());
    return { t: 'elegir', carta: c.i };
  }
  if (top.tipo === 'inicio') {
    if (top.modo === 'kit') {
      const nuevas = j.mano.filter((c) => top.nuevas.includes(c.i));
      const peor = nuevas.reduce((a, b) => (valor(a) <= valor(b) ? a : b));
      return { t: 'inicio', devolver: peor.i };
    }
    if (top.modo === 'pedro') {
      const c = s.descarte[s.descarte.length - 1];
      return { t: 'inicio', de: c && valor(c) >= 6 ? 'descarte' : 'mazo' };
    }
    if (top.modo === 'chuy') {
      const obj = R.vivos(s).map((x) => s.jugadores.indexOf(x)).filter((i) => i !== seat && s.jugadores[i].mano.length && R.dist(s, seat, i) >= 0);
      const c = mejorPor(obj, (i) => -afinidad(s, seat, i) + s.jugadores[i].mano.length * 0.2);
      if (c != null && -afinidad(s, seat, c) > -0.5) return { t: 'inicio', de: c };
      return { t: 'inicio', de: 'mazo' };
    }
  }
  if (top.tipo === 'descartar') {
    const c = j.mano.reduce((a, b) => (valor(a) <= valor(b) ? a : b));
    return { t: 'descartar', carta: c.i };
  }
  return null;
}

/* --------------------------------------------------------------------- turno */
function turno(s, seat) {
  const j = s.jugadores[seat];
  const N = nivelDe(s, seat);
  const vivosN = R.vivos(s).length;
  const mano = j.mano.slice().sort((a, b) => valor(b) - valor(a));
  const tiene = (t) => mano.find((c) => c.t === t);
  const ok = (c) => R.puedeJugar(s, seat, c);
  const jugar = (c, extra = {}) => ({ t: 'jugar', carta: c.i, ...extra });

  // Despiste de los bots flojos: a veces pasan sin hacer todo lo que podrían
  if (rnd() < N.error && s.bangs > 0) return { t: 'pasar' };

  // 1) Curarse
  const trago = tiene('cerveza');
  if (trago && ok(trago).ok && (j.vidas <= 2 || j.max - j.vidas >= 2 || mano.filter((c) => c.t === 'cerveza').length >= 2)) return jugar(trago);

  // 2) Robar cartas
  for (const t of ['diligencia', 'tren']) { const c = tiene(t); if (c && ok(c).ok) return jugar(c); }
  const emp = tiene('emporio'); if (emp && ok(emp).ok) return jugar(emp);

  // 3) Equipo
  for (const t of ['barril', 'mustang', 'mira']) { const c = tiene(t); if (c && ok(c).ok) return jugar(c); }
  const actual = R.alcance(s, seat);
  const arma = mano.filter((c) => R.CARTAS[c.t].arma && (R.CARTAS[c.t].arma > actual || (c.t === 'volcanica' && j.pers !== 'willy' && actual === 1 && !j.mesa.some((m) => m.t === 'volcanica'))))
    .sort((a, b) => R.CARTAS[b.t].arma - R.CARTAS[a.t].arma)[0];
  if (arma) return jugar(arma);
  const din = tiene('dinamita');
  if (din && ok(din).ok && j.vidas >= 3 && vivosN >= 4) return jugar(din);

  // 4) Taberna si ayuda más de lo que perjudica
  const sal = tiene('saloon');
  if (sal && ok(sal).ok) {
    let bal = 0;
    R.vivos(s).forEach((x) => { const i = s.jugadores.indexOf(x); if (x.vidas < x.max) bal += i === seat ? 1.2 : (esAliado(s, seat, i) ? 1 : (esEnemigo(s, seat, i) ? -1 : 0.1)); });
    if (bal > 0.9) return jugar(sal);
  }

  // 5) Calabozo sobre el enemigo más claro
  const car = tiene('carcel');
  if (car && ok(car).ok) {
    const ob = ok(car).objetivos.filter((i) => esEnemigo(s, seat, i) || interes(s, seat, i) > 0.8);
    const t = mejorPor(ob, (i) => interes(s, seat, i));
    if (t != null) return jugar(car, { objetivo: t });
  }

  // 6) Daño a todos: solo si sale a cuenta
  for (const t of ['ametralladora', 'indios']) {
    const c = tiene(t);
    if (!c) continue;
    let bal = 0;
    R.vivos(s).forEach((x) => { const i = s.jugadores.indexOf(x); if (i === seat) return; bal += esEnemigo(s, seat, i) ? 1 : (esAliado(s, seat, i) ? -1.6 : 0.15); });
    if (bal > 0.8) return jugar(c);
  }

  // 7) Robar / desarmar al enemigo
  for (const t of ['panico', 'desarme']) {
    const c = tiene(t);
    if (!c || !ok(c).ok) continue;
    const ob = ok(c).objetivos.filter((i) => !esAliado(s, seat, i));
    const tgt = mejorPor(ob, (i) => interes(s, seat, i) + s.jugadores[i].mesa.length * 0.3 + (s.jugadores[i].mano.length ? 0.2 : 0));
    if (tgt == null) continue;
    const T = s.jugadores[tgt];
    const buena = T.mesa.find((m) => ['barril', 'winchester', 'carabina', 'remington', 'mustang', 'dinamita', 'volcanica'].includes(m.t) && !(t === 'panico' && m.t === 'dinamita'));
    const sobre = buena ? buena.i : (T.mano.length ? 'mano' : T.mesa[0].i);
    return jugar(c, { objetivo: tgt, sobre });
  }

  // 8) Duelo / Disparo
  const due = tiene('duelo');
  if (due && ok(due).ok) {
    const ob = ok(due).objetivos.filter((i) => esEnemigo(s, seat, i) || interes(s, seat, i) > 1);
    const t = mejorPor(ob, (i) => interes(s, seat, i) - s.jugadores[i].mano.length * 0.1 + (mano.filter((c) => c.t === 'disparo').length > s.jugadores[i].mano.length ? 1 : -0.5));
    if (t != null && mano.filter((c) => c.t === 'disparo').length >= 2) return jugar(due, { objetivo: t });
  }
  const disp = mano.find((c) => c.t === 'disparo' && ok(c).ok) || (j.pers === 'calamidad' ? mano.find((c) => c.t === 'esquiva' && ok(c).ok) : null);
  if (disp) {
    const ob = ok(disp).objetivos;
    const t = mejorPor(ob, (i) => interes(s, seat, i));
    if (t != null) {
      const v = interes(s, seat, t);
      // sin enemigos claros, dispara con probabilidad (para no quedarse mirando) salvo a aliados
      if (!esAliado(s, seat, t) && (v > 0.2 || (v > -0.6 && rnd() < 0.35))) return jugar(disp, { objetivo: t });
    }
  }

  // 9) Sid se cura descartando basura
  if (j.pers === 'sid' && j.vidas < j.max && mano.length >= 4) {
    const bas = mano.slice().sort((a, b) => valor(a) - valor(b)).slice(0, 2);
    return { t: 'sid', cartas: bas.map((c) => c.i) };
  }
  return { t: 'pasar' };
}

/* ------------------------------------------------------------------- API */
export function quienActua(s) { return R.quienActua(s); }
export function decidir(s, seat) {
  if (s.ganador) return null;
  if (R.quienActua(s) !== seat) return null;
  const top = R.cima(s);
  const N = nivelDe(s, seat);
  if (top) {
    if (top.tipo === 'ataque' && N.error && rnd() < N.error * 0.5 && !(R.cartasDeRespuesta(s, seat).length === 0)) return { t: 'recibir' };
    return reaccionar(s, seat, top);
  }
  return turno(s, seat);
}
