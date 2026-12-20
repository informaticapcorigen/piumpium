/* ============================================================================
 * app.js — Interfaz y flujo de "PiumPium"
 * ========================================================================== */
import * as N from './network.js';
import * as R from './game-rules.js';
import { decidir, NIVELES } from './bot.js';
import { leerLS, guardarLS, borrarLS } from './almacen.js';
import { decir, activarVoz, vozActiva, precargarVoces, alHablar, getCtx } from './voz.js';
import { ponerMusica, desbloquearMusica, activarMusica, musicaActiva, atenuarMusica } from './musica.js';
import * as A from './anim.js';
import { efecto, precargarEfectos } from './efectos.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const { CARTAS, PERSONAJES, ROLES } = R;

/* ------------------------------------------------------------------ estado */
let code = null, sala = null, desuscribir = null;
let vista = -1;            // asiento desde el que se mira (manos visibles)
let relevo = null;         // asiento al que hay que pasar el dispositivo
let sel = null;            // carta seleccionada {carta}
let sfxVisto = 0, botTimer = null, botOcupado = false, ultimaClave = '';
let ultimoJuego = null, vozVista = 0, turnoVisto = null, animVista = null;

const PREF_KEY = 'fdo_pref';
const movReducido = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const pref = Object.assign({ nombre: '', color: 'rojo', total: 4, nivel: 2, vel: 'normal', snd: true, modo3d: false, anim: movReducido ? 'reducidas' : 'completas' },(() => { try { return JSON.parse(leerLS(PREF_KEY) || '{}'); } catch { return {}; } })());
const guardarPref = () => guardarLS(PREF_KEY, JSON.stringify(pref));

/* ---------------------------------------------------------------- utilidades */
let toastT = null;
function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.add('v');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('v'), ms);
}
function modal(html, { cerrable = true } = {}) {
  $('modal').innerHTML = html;
  $('modal-fondo').hidden = false;
  $('modal-fondo').onclick = (e) => { if (cerrable && e.target === $('modal-fondo')) cerrarModal(); };
}
function cerrarModal() { $('modal-fondo').hidden = true; $('modal').innerHTML = ''; }
function pantalla(id) {
  ['inicio', 'lobby', 'juego'].forEach((p) => { $('pantalla-' + p).hidden = p !== id; });
  ponerMusica(id === 'juego' ? 'partida' : 'menu');
  if (id !== 'juego' && M3) M3.activo(false);
}
const seatsLocales = (s) => s.jugadores.map((j, i) => (j.id === N.pid() || j.local ? i : -1)).filter((i) => i >= 0);
const esHost = () => sala && sala.host === N.pid();

/* ---------------------------------------------------------------- ilustraciones */
// assets/img/lista.json (lo escribe tools/procesar_ilustraciones.py) dice qué PNG existen; los demás se dibujan con emoji.
const ART = new Set();
const artURL = (k) => `assets/img/${k}.png`;
async function cargarArte() {
  try { (await (await fetch('assets/img/lista.json', { cache: 'no-cache' })).json()).forEach((k) => ART.add(k)); } catch { /* sin ilustraciones: emojis */ }
}
/* ---------------------------------------------------------------------- modo 3D */
// modo3d.js (y Three.js, ~700 KB) solo se carga si el jugador activa el 3D. Si no hay WebGL, se sigue en 2D.
let M3 = null, cargando3D = false, falla3D = false;
function usar3D() {
  if (!pref.modo3d || falla3D) return false;
  if (M3) return true;
  if (!cargando3D) {
    cargando3D = true;
    import('./modo3d.js').then((m) => {
      if (!m.iniciar($('tapete'))) { falla3D = true; toast('Este móvil no puede con el 3D: se queda en 2D'); }
      else M3 = m;
      if (sala && sala.juego && !$('pantalla-juego').hidden) pintarJuego();
    }).catch(() => { falla3D = true; toast('No se pudo cargar el modo 3D'); });
  }
  return false;
}
function pintar3D(s, orden, objetivos, actor) {
  const en3d = usar3D();
  $('pantalla-juego').classList.toggle('en3d', en3d);
  if (!M3) return;
  M3.activo(en3d);
  if (!en3d) return;
  const vivoYo = s.jugadores[vista].vivo;
  M3.pintar({
    onTocar: (i) => clickJugador(i),
    yo: vista, actor: actor != null && s.jugadores[actor] && s.jugadores[actor].vivo ? actor : s.turno,
    rivales: orden.map((i) => {
      const j = s.jugadores[i];
      return {
        seat: i, pers: j.pers, nombre: (j.bot ? '🤖' : '') + (j.bot ? j.nombre.replace(/^Bot\s+/i, '') : j.nombre), color: R.colorHex(j.color),
        vidas: j.vidas, max: j.max, cartas: j.mano.length, dist: vivoYo && j.vivo ? R.dist(s, vista, i) : null,
        muerto: !j.vivo, activo: i === s.turno && j.vivo, objetivo: objetivos.includes(i),
        carcel: j.mesa.some((c) => c.t === 'carcel'), rol: j.revelado ? ' ' + ROLES[j.rol].e : '',
        retrato: ART.has('pers_' + j.pers) ? artURL('pers_' + j.pers) : null,
      };
    }),
  });
}
const retrato = (pers, cls = '') => (ART.has('pers_' + pers) ? `<img class="retrato ${cls}" src="${artURL('pers_' + pers)}" alt="">` : `<span class="em">${PERSONAJES[pers].e}</span>`);

/* ---------------------------------------------------------------------- sonido */
// Los efectos usan el mismo AudioContext que voces y música (antes iban por otro y se desbloqueaban por separado)
const audio = () => getCtx();
function tono(f, d, tipo = 'sine', vol = 0.15, t0 = 0, f2 = null) {
  const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain();
  o.type = tipo; o.frequency.setValueAtTime(f, a.currentTime + t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, a.currentTime + t0 + d);
  g.gain.setValueAtTime(vol, a.currentTime + t0); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + t0 + d);
  o.connect(g).connect(a.destination); o.start(a.currentTime + t0); o.stop(a.currentTime + t0 + d + 0.02);
}
function ruido(d, vol = 0.25, t0 = 0) {
  const a = audio(); if (!a) return;
  const n = Math.floor(a.sampleRate * d), b = a.createBuffer(1, n, a.sampleRate), x = b.getChannelData(0);
  for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = a.createBufferSource(), g = a.createGain();
  s.buffer = b; g.gain.value = vol; s.connect(g).connect(a.destination); s.start(a.currentTime + t0);
}
function sonar(t) {
  if (!pref.snd) return;
  switch (t) {
    case 'disparo': ruido(0.18, 0.35); tono(180, 0.16, 'square', 0.12, 0, 60); break;
    case 'herida': tono(120, 0.25, 'sawtooth', 0.16, 0, 50); break;
    case 'esquiva': tono(700, 0.09, 'triangle', 0.12); tono(950, 0.1, 'triangle', 0.1, 0.08); break;
    case 'muerte': tono(330, 0.5, 'sawtooth', 0.15, 0, 70); break;
    case 'cura': tono(440, 0.12, 'sine', 0.12); tono(660, 0.16, 'sine', 0.12, 0.1); break;
    case 'explosion': ruido(0.7, 0.5); tono(90, 0.6, 'sawtooth', 0.2, 0, 30); break;
    case 'duelo': tono(300, 0.12, 'square', 0.1); tono(300, 0.12, 'square', 0.1, 0.18); break;
    case 'equipo': tono(520, 0.07, 'square', 0.08); break;
    case 'mecha': ruido(0.4, 0.12); break;
    case 'fin': [392, 494, 587, 784].forEach((f, i) => tono(f, 0.28, 'triangle', 0.14, i * 0.16)); break;
  }
}

/* -------------------------------------------------------------- animaciones */
// Si la grabación aún no está cargada (o falta), suena el efecto sintetizado más parecido
const SINTE = { dardo: 'disparo', impacto: 'herida', boing: 'esquiva', esquiva: 'esquiva', barril: 'esquiva', flechas: 'disparo', rafaga: 'disparo', silbido: 'duelo', lazo: 'equipo', carta: 'equipo', caja: 'equipo', equipa: 'equipo', mazazo: 'herida', celda: 'equipo', celda_abre: 'equipo', mecha: 'mecha', explosion: 'explosion', jarras: 'cura', trago: 'cura', caida: 'muerte' };
function configurarAnimaciones() {
  A.configurar({
    elemento: (seat) => (seat === vista ? document.querySelector('#yo .tile') : document.querySelector(`#rivales [data-i="${seat}"]`)),
    art: (k) => (ART.has(k) ? artURL(k) : null),
    sonar: (id) => { if (pref.snd && !efecto(id)) sonar(SINTE[id] || 'equipo'); },
    esMio: (seat) => !!(sala && sala.juego && seatsLocales(sala.juego).includes(seat) && seat === vista),
    modo: () => pref.anim,
    rapido: () => pref.vel === 'alta',
    textoCarta: (t) => (CARTAS[t] ? CARTAS[t].e : '🂠'),
    evento: (e) => { if (M3 && $('pantalla-juego').classList.contains('en3d')) M3.evento(e); },
  });
}

/* -------------------------------------------------------------------- inicio */
function pintarColores(cont, actual, ocupados, onSel) {
  cont.innerHTML = '';
  R.COLORES.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'color-op' + (c.id === actual ? ' sel' : '') + (ocupados.has(c.id) && c.id !== actual ? ' ocupado' : '');
    b.style.background = c.hex; b.title = c.n; b.setAttribute('aria-label', c.n);
    b.onclick = () => { if (!ocupados.has(c.id) || c.id === actual) onSel(c.id); else toast('Ese color ya está ocupado'); };
    cont.appendChild(b);
  });
}
function pintarChips(sel2, valores, actual, onSel, etq = (v) => v) {
  document.querySelectorAll(sel2).forEach((cont) => {
    cont.innerHTML = '';
    valores.forEach((v) => {
      const b = document.createElement('button');
      b.className = 'chip' + (v === actual ? ' sel' : ''); b.textContent = etq(v);
      b.onclick = () => onSel(v);
      cont.appendChild(b);
    });
  });
}
const DESC_NIVEL = { 1: 'Se despistan y juegan al tuntún.', 2: 'Juegan bien pero fallan a veces.', 3: 'Deducen roles y juegan a fondo.' };
function pintarInicio() {
  pantalla('inicio');
  $('in-nombre').value = pref.nombre;
  pintarColores($('colores'), pref.color, new Set(), (c) => { pref.color = c; guardarPref(); pintarInicio(); });
  pintarChips('#pantalla-inicio .total-chips', [4, 5, 6, 7], pref.total, (v) => { pref.total = v; guardarPref(); pintarInicio(); });
  pintarChips('#pantalla-inicio .nivel-chips', [1, 2, 3], pref.nivel, (v) => { pref.nivel = v; guardarPref(); pintarInicio(); }, (v) => NIVELES[v].nombre);
  document.querySelector('#pantalla-inicio .nivel-desc').textContent = DESC_NIVEL[pref.nivel];
  $('btn-vel-inicio').textContent = '⏱️ Velocidad de los bots: ' + (pref.vel === 'alta' ? 'Alta' : 'Normal');
  $('btn-snd-inicio').textContent = '🔊 Sonido: ' + (pref.snd ? 'activado' : 'desactivado');
  $('btn-voz-inicio').textContent = '🗣️ Voces del narrador: ' + (vozActiva() ? 'activadas' : 'desactivadas');
  $('btn-musica-inicio').textContent = '🎵 Música: ' + (musicaActiva() ? 'activada' : 'desactivada');
  $('btn-3d-inicio').textContent = '🎲 Modo 3D: ' + (pref.modo3d ? 'activado' : 'desactivado');
  $('btn-anim-inicio').textContent = '✨ Animaciones: ' + (pref.anim === 'reducidas' ? 'reducidas' : 'completas');
  const av = $('aviso-modo');
  ['btn-crear', 'btn-unir', 'in-codigo'].forEach((id) => { $(id).disabled = !N.firebaseActivo(); });
  // Con amigos es la forma buena de jugar; sin conexión, los bots pasan a ser la opción principal
  $('btn-crear').classList.toggle('primario', N.firebaseActivo());
  $('btn-solo').classList.toggle('primario', !N.firebaseActivo());
  if (!N.firebaseActivo()) {
    av.hidden = false;
    av.textContent = navigator.onLine === false
      ? '📴 Sin conexión: puedes jugar contra bots o 2 personas en este móvil. Las salas online vuelven en cuanto haya internet.'
      : '⚠️ Sin conexión con el servidor de salas: las salas online no funcionan desde aquí. Contra bots y con 2 personas en el mismo móvil se juega igual.';
  } else av.hidden = true;
  const p = new URLSearchParams(location.search).get('sala');
  if (p && !$('in-codigo').value) $('in-codigo').value = N.normalizarCodigo(p);
}
function leerNombre() {
  const n = $('in-nombre').value.trim();
  if (!n) { toast('Escribe tu nombre'); $('in-nombre').focus(); return null; }
  pref.nombre = n; guardarPref(); return n;
}

async function entrar(c, local) {
  code = c;
  guardarLS('fdo_sesion', JSON.stringify({ code, local }));
  ultimoJuego = null; vista = -1; relevo = null; sel = null; sfxVisto = 0; vozVista = 0; turnoVisto = null; animVista = null;
  if (desuscribir) desuscribir();
  desuscribir = N.suscribir(code, alRecibir);
}
async function partidaRapida(conSegundo) {
  const nombre = leerNombre(); if (!nombre) return;
  let n2 = '';
  if (conSegundo) { n2 = $('in-nombre2').value.trim(); if (!n2) { toast('Escribe el nombre del 2.º jugador'); return; } }
  try {
    N.usarLocal();
    const c = await N.crearSala({ nombre, color: pref.color, max: pref.total });
    if (conSegundo) await N.anadirLocal(c, n2);
    const humanos = conSegundo ? 2 : 1;
    for (let i = humanos; i < pref.total; i++) await N.anadirBot(c, pref.nivel);
    await N.iniciarPartida(c);
    await entrar(c, true);
  } catch (e) { toast(e.message); }
}
async function crearOnline() {
  const nombre = leerNombre(); if (!nombre) return;
  try { N.usarOnline(); const c = await N.crearSala({ nombre, color: pref.color, max: pref.total }); await entrar(c, false); } catch (e) { toast(e.message); }
}
async function unirse() {
  const nombre = leerNombre(); if (!nombre) return;
  try { N.usarOnline(); const c = await N.unirseSala($('in-codigo').value, { nombre, color: pref.color }); await entrar(c, false); } catch (e) { toast(e.message); }
}

/* --------------------------------------------------------------------- lobby */
function pintarLobby() {
  pantalla('lobby');
  $('lobby-codigo').textContent = code;
  const url = location.origin + location.pathname + '?sala=' + code;
  $('btn-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent('¡Únete a mi partida de PiumPium! ' + url);
  const js = Object.entries(sala.jugadores).sort((a, b) => a[1].t - b[1].t);
  const cont = $('lobby-jugadores'); cont.innerHTML = '';
  js.forEach(([id, j]) => {
    const d = document.createElement('div'); d.className = 'lj';
    d.innerHTML = `<span class="punto" style="background:${R.colorHex(j.c)}"></span><span>${esc(j.n)}</span><span class="etq">${j.bot ? '🤖 ' + NIVELES[j.niv || 2].nombre : j.loc ? '👥 mismo dispositivo' : id === sala.host ? '👑 anfitrión' : ''}</span>`;
    if ((j.bot || j.loc) && esHost()) { const b = document.createElement('button'); b.className = 'btn peq'; b.textContent = '✕'; b.onclick = () => N.quitarBot(code, id).catch((e) => toast(e.message)); d.appendChild(b); }
    cont.appendChild(d);
  });
  for (let i = js.length; i < sala.max; i++) { const d = document.createElement('div'); d.className = 'lj'; d.style.opacity = '.45'; d.textContent = 'Esperando jugador…'; cont.appendChild(d); }
  const host = esHost();
  pintarChips('#lobby-max .total-chips', [4, 5, 6, 7], sala.max, (v) => { if (host) N.cambiarMax(code, v).catch((e) => toast(e.message)); }, (v) => v);
  $('lobby-nivel').hidden = !host;
  pintarChips('#lobby-nivel .nivel-chips', [1, 2, 3], pref.nivel, (v) => { pref.nivel = v; guardarPref(); pintarLobby(); }, (v) => NIVELES[v].nombre);
  const usados = new Set(Object.entries(sala.jugadores).filter(([k]) => k !== N.pid()).map(([, j]) => j.c));
  pintarColores($('lobby-colores'), (sala.jugadores[N.pid()] || {}).c, usados, (c) => N.cambiarColor(code, c).catch((e) => toast(e.message)));
  const n = js.length;
  $('btn-bot').hidden = !host; $('btn-bot').disabled = n >= sala.max;
  $('btn-rellenar').hidden = !host; $('btn-rellenar').disabled = n >= sala.max;
  $('btn-empezar').disabled = !host || n < R.MIN_JUGADORES;
  $('btn-empezar').textContent = host ? `Empezar partida (${n}/${sala.max})` : 'Esperando al anfitrión…';
  $('lobby-estado').textContent = n < R.MIN_JUGADORES ? `Hacen falta al menos ${R.MIN_JUGADORES} jugadores: invita a amigos o añade bots.` : '';
}

/* ------------------------------------------------------------------ recepción */
function alRecibir(v) {
  if (!v) {
    if (desuscribir) { desuscribir(); desuscribir = null; }
    borrarLS('fdo_sesion'); code = null; sala = null;
    toast('La sala ya no existe'); pintarInicio(); return;
  }
  sala = v;
  if (sala.fase === 'lobby') { pintarLobby(); return; }
  const s = sala.juego;
  // Animaciones de esta jugada (traen su propio sonido); al retomar una partida no se repiten las anteriores
  let animadas = false;
  if ((s.animN || 0) !== animVista) {
    if (animVista !== null && s.anims && s.anims.length) { A.encolar(s.anims); animadas = true; }
    animVista = s.animN || 0;
  }
  if (s.sfx && s.sfx.n !== sfxVisto) { if ((sfxVisto || ultimoJuego) && (!animadas || s.sfx.t === 'fin')) sonar(s.sfx.t); sfxVisto = s.sfx.n; }
  // Voces: lo que ha pasado desde el último estado (al retomar una partida no se repite lo anterior)
  if (s.vozN !== vozVista) {
    if (vozVista || s.vozN === 1) (s.voces || []).forEach(decir);
    vozVista = s.vozN;
  }
  const turnoClave = s.turnoN + ':' + s.turno;
  if (turnoVisto && turnoVisto !== turnoClave && !s.ganador) {
    const j = s.jugadores[s.turno];
    if (j.vivo && !j.bot && seatsLocales(s).includes(s.turno) && !R.cima(s)) decir('tu_turno');
  }
  turnoVisto = turnoClave;
  const clave = s.log.length + ':' + s.cola.length + ':' + s.turno;
  if (clave !== ultimaClave) sel = null;
  ultimaClave = clave;
  ultimoJuego = s;
  pintarJuego();
  programarBot();
}

/* ------------------------------------------------------- reparto de personaje */
// Al empezar, cada persona ve cómo le reparten su personaje y su rol (una vez por partida y asiento).
const REP_KEY = 'fdo_reparto';
let repartoAbierto = false;
const idPartida = (s) => code + ':' + s.jugadores.map((j) => j.pers).join(',');
function repartoPendiente(s) {
  let r; try { r = JSON.parse(leerLS(REP_KEY) || 'null'); } catch { r = null; }
  if (!r || r.id !== idPartida(s)) {
    if (s.turnoN > 1 || s.ganador) return false;   // partida ya empezada antes: no se repite
    r = { id: idPartida(s), vistos: [] }; guardarLS(REP_KEY, JSON.stringify(r));
  }
  return !r.vistos.includes(vista);
}
function marcarReparto(s) {
  let r; try { r = JSON.parse(leerLS(REP_KEY) || 'null'); } catch { r = null; }
  if (!r || r.id !== idPartida(s)) r = { id: idPartida(s), vistos: [] };
  if (!r.vistos.includes(vista)) r.vistos.push(vista);
  guardarLS(REP_KEY, JSON.stringify(r));
}
function mostrarReparto(s) {
  repartoAbierto = true; clearTimeout(botTimer);
  const j = s.jugadores[vista], p = PERSONAJES[j.pers], rol = ROLES[j.rol];
  const iSh = s.jugadores.findIndex((x) => x.rol === 'sheriff'), sh = s.jugadores[iSh];
  const el = $('reparto'), txt = $('rp-texto'), ok = $('rp-ok');
  const dorso = ART.has('dorso') ? `background-image:url(${artURL('dorso')})` : '';
  el.querySelectorAll('.dorso').forEach((d) => { d.style.cssText = dorso; });
  el.querySelector('#rp-pers .frente').innerHTML = `${retrato(j.pers, 'rp-ret')}<b>${esc(p.n)}</b><span class="rp-vidas">${'❤️'.repeat(j.max)}</span><small>${esc(p.d)}</small>`;
  el.querySelector('#rp-rol .frente').innerHTML = `<span class="rp-rol-e">${rol.e}</span><b>${esc(rol.n)}</b><small>${esc(rol.d)}</small>`;
  el.querySelector('#rp-rol').classList.toggle('sheriff', j.rol === 'sheriff');
  el.classList.remove('girar1', 'girar2', 'listo', 'sale');
  txt.innerHTML = ''; ok.hidden = true;
  el.hidden = false;
  void el.offsetWidth; el.classList.add('entra');
  const pasos = [];
  const fin = () => {
    pasos.forEach(clearTimeout);
    el.classList.add('girar1', 'girar2', 'listo');
    const secreto = j.rol === 'sheriff' ? 'Todo el pueblo sabe que eres el Sheriff: los forajidos irán a por ti.' : 'Tu rol es <b>secreto</b>: que nadie vea la pantalla.';
    const quien = j.rol === 'sheriff' ? '' : `<div class="rp-sh">${retrato(sh.pers)} <span>⭐ El Sheriff es <b>${esc(sh.nombre)}</b> (${esc(PERSONAJES[sh.pers].n)})</span></div>`;
    txt.innerHTML = `<p>${secreto}</p>${quien}`;
    ok.hidden = false;
  };
  pasos.push(setTimeout(() => { el.classList.add('girar1'); sonar('equipo'); }, 1100));
  pasos.push(setTimeout(() => { el.classList.add('girar2'); sonar(j.rol === 'sheriff' ? 'cura' : 'duelo'); }, 2300));
  pasos.push(setTimeout(fin, 3100));
  el.onclick = (e) => { if (e.target !== ok && !el.classList.contains('listo')) fin(); };
  ok.onclick = () => {
    marcarReparto(s);
    el.classList.add('sale');
    setTimeout(() => { el.hidden = true; el.classList.remove('entra', 'sale'); repartoAbierto = false; programarBot(); }, 450);
  };
}

/* ----------------------------------------------------------------------- bots */
function programarBot() {
  clearTimeout(botTimer);
  if (repartoAbierto) return;
  if (!esHost() || !sala || sala.fase !== 'juego') return;
  const s = sala.juego;
  if (s.ganador) return;
  const seat = R.quienActua(s);
  if (seat == null || !s.jugadores[seat].bot) return;
  const top = R.cima(s);
  const humanosVivos = seatsLocales(s).some((i) => s.jugadores[i].vivo);
  const base = pref.vel === 'alta' || !humanosVivos ? 300 : (top ? 900 : 1300);
  const t = base + Math.random() * (pref.vel === 'alta' ? 250 : 700);
  botTimer = setTimeout(async () => {
    if (botOcupado) return;
    if (A.ocupado()) { programarBot(); return; }   // que acabe la animación antes de la siguiente jugada
    const s2 = sala && sala.juego;
    if (!s2 || s2.ganador || R.quienActua(s2) !== seat) return;
    botOcupado = true;
    try {
      const acc = decidir(s2, seat);
      if (acc) {
        try { await N.accion(code, acc, seat); }
        catch (e) {
          console.warn('Bot: acción rechazada', acc, e.message);
          const top2 = R.cima(s2);
          const alt = !top2 ? { t: 'pasar' } : top2.tipo === 'salvar' ? { t: 'rendirse' } : top2.tipo === 'descartar' ? { t: 'descartar', carta: s2.jugadores[seat].mano[0].i } : top2.tipo === 'ataque' || top2.tipo === 'duelo' ? { t: 'recibir' } : null;
          if (alt) await N.accion(code, alt, seat);
        }
      }
    } catch (e) { console.error(e); } finally { botOcupado = false; }
  }, t);
}

/* ------------------------------------------------------------------- juego UI */
function iconoMesa(c) { return CARTAS[c.t].arma ? '🔫' + CARTAS[c.t].arma : CARTAS[c.t].e; }
function vidasHTML(j) { let h = '<div class="vidas">'; for (let i = 0; i < j.max; i++) h += `<span class="vida${i < j.vidas ? ' on' : ''}"></span>`; return h + '</div>'; }
function cartaHTML(c, cls = '', extra = '') {
  const d = CARTAS[c.t];
  const arma = d.arma ? `<div class="rg">alcance ${d.arma}</div>` : '';
  return `<div class="carta k-${d.k} ${cls}" data-i="${c.i}" ${extra}><div class="esq"><b>${R.rangoTxt(c.r)}</b><span class="${R.esRoja(c) ? 'rojo' : ''}">${c.s}</span></div>${ART.has('carta_' + c.t) ? `<div class="arte" style="background-image:url(${artURL('carta_' + c.t)})"></div>` : `<div class="ico">${d.e}</div>`}<div class="nom">${esc(d.n)}</div>${arma}</div>`;
}
// Asientos alrededor de la mesa ovalada (centro de cada ficha en % del tapete), según cuántos rivales hay.
// Tú estás abajo; el siguiente en el orden de la mesa se sienta a tu izquierda y se sigue en el sentido de las agujas del reloj.
const ASIENTOS = {
  1: { h: 190, p: [[50, 24]] },
  2: { h: 210, p: [[22, 30], [78, 30]] },
  3: { h: 270, p: [[17, 52], [50, 16], [83, 52]] },
  4: { h: 300, p: [[17, 62], [30, 15], [70, 15], [83, 62]] },
  5: { h: 340, p: [[17, 72], [17, 36], [50, 13], [83, 36], [83, 72]] },
  6: { h: 350, p: [[17, 77], [17, 42], [35, 12], [65, 12], [83, 42], [83, 77]] },
};
function tileHTML(s, i, { objetivos = [], actor, pos }) {
  const j = s.jugadores[i], p = PERSONAJES[j.pers];
  const d = R.dist(s, vista, i), rango = R.alcance(s, vista);
  const cls = ['tile asiento', !j.vivo ? 'muerto' : '', i === s.turno && j.vivo ? 'activo' : '', i === actor && j.vivo && R.cima(s) ? 'actua' : '', objetivos.includes(i) ? 'objetivo' : ''].join(' ');
  const rol = j.revelado ? `<span class="rolb" title="${ROLES[j.rol].n}">${ROLES[j.rol].e}</span>` : '';
  const info = !s.jugadores[vista].vivo ? '' : `<span class="dist${j.vivo && d <= rango ? ' ok' : ''}" title="Distancia hasta ti">📏${j.vivo ? d : '–'}</span>`;
  return `<button class="${cls}" data-i="${i}" style="--c:${R.colorHex(j.color)};left:${pos[0]}%;top:${pos[1]}%">${rol}
    <div class="cab">${retrato(j.pers)}<div class="txt"><div class="nom">${j.bot ? '🤖' : ''}${esc(j.bot ? j.nombre.replace(/^Bot\s+/i, '') : j.nombre)}</div><div class="pn">${esc(p.n)}</div></div></div>
    ${vidasHTML(j)}
    <div class="sub2">${info}<span>🂠${j.mano.length}</span><span class="mesa">${j.mesa.map((c) => `<span>${iconoMesa(c)}</span>`).join('')}</span></div>${extrasFicha(j, i)}</button>`;
}
/** Barrotes si está en el calabozo y chispas si tiene la dinamita (también en tu propia ficha). */
function extrasFicha(j, i) {
  let h = '';
  if (j.mesa.some((c) => c.t === 'carcel')) h += `<div class="barrotes${A.ocultos.has(i) ? ' oculto' : ''}"${ART.has('fx_barrotes') ? ` style="background-image:url(${artURL('fx_barrotes')})"` : ''}></div>`;
  if (j.mesa.some((c) => c.t === 'dinamita')) h += '<span class="chispa" aria-hidden="true"></span>';
  return h;
}

function contexto(s, v) {
  if (s.ganador) return { tipo: 'fin' };
  const actor = R.quienActua(s), top = R.cima(s);
  if (actor !== v) return { tipo: 'espera', actor, top };
  return top ? { tipo: top.tipo, top, actor } : { tipo: 'libre', actor };
}

function calcularVista(s) {
  const loc = seatsLocales(s);
  if (!loc.length) { vista = 0; return; }
  if (loc.length === 1) { vista = loc[0]; return; }
  const actor = R.quienActua(s);
  const quiere = actor != null && loc.includes(actor) ? actor : (loc.includes(vista) ? vista : loc[0]);
  // Partida terminada: no hay relevo, se enseña directamente (al recargar, `vista` aún no apunta a nadie)
  if (s.ganador) { vista = quiere; relevo = null; return; }
  if (quiere !== vista) {
    if (relevo !== quiere) relevo = quiere;
  } else relevo = null;
}

function pintarJuego() {
  pantalla('juego');
  const s = sala.juego;
  calcularVista(s);
  // Pantalla de relevo (2 personas en un dispositivo)
  if (relevo != null && !s.ganador) {
    $('pasa').hidden = false;
    const nm = s.jugadores[relevo].nombre;
    $('pasa-tit').textContent = `Le toca a ${nm}`;
    $('pasa-ok').textContent = `Soy ${nm}`;
    $('pasa-ok').onclick = () => { vista = relevo; relevo = null; $('pasa').hidden = true; pintarJuego(); };
    return;
  }
  $('pasa').hidden = true;
  const ctx = contexto(s, vista);
  const actor = R.quienActua(s);
  const yoJ = s.jugadores[vista];

  // Barra superior
  const jt = s.jugadores[s.turno];
  $('turno-info').innerHTML = `<b>${esc(jt.nombre)}</b> · ronda ${s.turnoN}<br><small>${esc(R.descripcionPendiente(s))}</small>`;

  // Objetivos resaltados
  let objetivos = [];
  if (ctx.tipo === 'libre' && sel) {
    const c = yoJ.mano.find((x) => x.i === sel.carta);
    if (c) { const pj = R.puedeJugar(s, vista, c); if (pj.ok && pj.objetivos) objetivos = pj.objetivos; }
  }

  // Rivales en orden de mesa a partir de mí
  const orden = []; for (let k = 1; k < s.jugadores.length; k++) orden.push((vista + k) % s.jugadores.length);
  const as = ASIENTOS[Math.min(6, Math.max(1, orden.length))];
  $('tapete').style.setProperty('--h', as.h + 'px');
  const rv = $('rivales');
  rv.innerHTML = orden.map((i, k) => tileHTML(s, i, { objetivos, actor, pos: as.p[k] || [50, 50] })).join('');
  $('mi-silla').style.setProperty('--c', R.colorHex(yoJ.color));
  $('mi-silla').textContent = 'Tú';
  rv.querySelectorAll('.tile').forEach((t) => { t.onclick = () => clickJugador(+t.dataset.i); });
  pintar3D(s, orden, objetivos, actor);

  // Centro: mazo, descarte y último suceso / almacén
  const top = R.cima(s);
  const ultDesc = s.descarte[s.descarte.length - 1];
  let centro = `<div class="pila mazo"${ART.has('dorso') ? ` style="background:center/cover url(${artURL('dorso')})"` : ''}>${ART.has('dorso') ? '' : '🂠'}<b>${s.mazo.length}</b></div><div class="pila desc">${ultDesc ? CARTAS[ultDesc.t].e : '·'}<b>${s.descarte.length}</b></div>`;
  if (top && top.tipo === 'emporio') {
    centro += `<div class="emporio">${top.cartas.map((c) => cartaHTML(c, 'mini' + (ctx.tipo === 'emporio' ? ' resalta' : ''))).join('')}</div>`;
  } else centro += `<div class="ultimo">${esc(s.log[s.log.length - 1] || '')}</div>`;
  $('centro').innerHTML = centro;
  $('centro').classList.toggle('con-emporio', !!(top && top.tipo === 'emporio'));
  $('centro').querySelectorAll('.carta').forEach((el) => { el.onclick = () => { if (ctx.tipo === 'emporio') enviar({ t: 'elegir', carta: +el.dataset.i }); else infoCarta(+el.dataset.i, top.cartas); }; });

  // Yo
  const pe = PERSONAJES[yoJ.pers];
  const armaYo = yoJ.mesa.find((c) => CARTAS[c.t].arma);
  $('yo').innerHTML = `<div class="tile ${vista === s.turno && yoJ.vivo ? 'activo' : ''} ${vista === actor && top ? 'actua' : ''} ${!yoJ.vivo ? 'muerto' : ''}" style="--c:${R.colorHex(yoJ.color)}">
      ${retrato(yoJ.pers, 'grande')}
      <div><div class="nom" style="padding:0">${esc(yoJ.nombre)} · ${esc(pe.n)}</div>${vidasHTML(yoJ)}
        <div class="mesa">${yoJ.mesa.map((c) => `<span title="${esc(CARTAS[c.t].n)}">${iconoMesa(c)}</span>`).join('')}<span class="dist" style="margin-left:6px">🎯 alcance ${R.alcance(s, vista)}</span></div></div>
      <span class="rol">${ROLES[yoJ.rol].e} ${ROLES[yoJ.rol].n}</span>${extrasFicha(yoJ, vista)}</div>`;
  $('yo').onclick = () => infoJugador(vista);

  $('minilog').innerHTML = s.log.slice(-7).map((l) => `<div>${esc(l)}</div>`).join('');
  pintarPanel(s, ctx);
  pintarMano(s, ctx);
  if (!repartoAbierto && !s.ganador && seatsLocales(s).includes(vista) && repartoPendiente(s)) mostrarReparto(s);
  if (s.ganador) mostrarFin(s);
  else if (!$('modal-fondo').hidden && $('modal').dataset.fin) cerrarModal();
}

function pintarMano(s, ctx) {
  const yoJ = s.jugadores[vista];
  const m = $('mano');
  const resp = ctx.tipo === 'ataque' || ctx.tipo === 'duelo' || ctx.tipo === 'salvar' ? new Set(R.cartasDeRespuesta(s, vista).map((c) => c.i)) : null;
  m.innerHTML = yoJ.mano.map((c) => {
    let cls = '';
    if (ctx.tipo === 'libre') { if (!R.puedeJugar(s, vista, c).ok) cls = 'apagada'; }
    else if (resp) cls = resp.has(c.i) ? 'resalta' : 'apagada';
    else if (ctx.tipo === 'inicio' && ctx.top.modo === 'kit') cls = ctx.top.nuevas.includes(c.i) ? 'resalta' : 'apagada';
    if (sel && sel.carta === c.i) cls += ' sel';
    return cartaHTML(c, cls);
  }).join('') || '<div style="opacity:.6;align-self:center;padding:10px">No tienes cartas en la mano.</div>';
  m.querySelectorAll('.carta').forEach((el) => { el.onclick = () => clickCarta(+el.dataset.i); });
}

function pintarPanel(s, ctx) {
  const ins = $('instruccion'), bt = $('botones');
  bt.innerHTML = '';
  const yoJ = s.jugadores[vista];
  const btn = (txt, fn, cls = '') => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.innerHTML = txt; b.onclick = fn; bt.appendChild(b); return b; };
  const sidBtn = () => { if (yoJ.pers === 'sid' && yoJ.vidas < yoJ.max && yoJ.mano.length >= 2) btn('🧑‍⚕️ Curarme (descartar 2)', abrirSid); };
  const nom = (i) => `<b>${esc(s.jugadores[i].nombre)}</b>`;
  const top = ctx.top;
  switch (ctx.tipo) {
    case 'fin': ins.innerHTML = '🏁 Partida terminada.'; btn('Ver resultado', () => mostrarFin(s)); break;
    case 'espera': {
      let t = `Esperando a ${nom(ctx.actor)}…`;
      if (top && top.tipo === 'ataque' && top.origen !== undefined) t = `${nom(top.origen)} ataca a ${nom(top.objetivo)}. Esperando su respuesta…`;
      ins.innerHTML = t; sidBtn(); break;
    }
    case 'libre': {
      const c = sel && yoJ.mano.find((x) => x.i === sel.carta);
      if (c) {
        const d = CARTAS[c.t === 'esquiva' && yoJ.pers === 'calamidad' ? 'disparo' : c.t];
        const pj = R.puedeJugar(s, vista, c);
        ins.innerHTML = `<b>${d.e} ${esc(d.n)}</b> — ${esc(d.d)}` + (pj.ok ? (pj.objetivos ? '<br>👉 Toca a un jugador resaltado en verde.' : '') : `<br>🚫 ${esc(pj.motivo)}`);
        if (pj.ok && !pj.objetivos) btn('▶ Jugar', () => enviar({ t: 'jugar', carta: c.i }), 'primario');
        btn('Cancelar', () => { sel = null; pintarJuego(); });
      } else {
        const exceso = yoJ.mano.length - yoJ.vidas;
        ins.innerHTML = `<b>Tu turno.</b> Toca una carta para jugarla.` + (s.bangs ? ' (Ya has disparado)' : '') + (exceso > 0 ? `<br>⚠️ Tienes ${yoJ.mano.length} cartas y ${yoJ.vidas} vidas: al terminar descartarás ${exceso}.` : '');
        btn('⏭ Terminar turno', () => enviar({ t: 'pasar' }), 'primario'); sidBtn();
      }
      break;
    }
    case 'ataque': {
      const co = yoJ.pers === 'calamidad' ? 'Esquiva o PiumPium' : top.clase === 'indios' ? 'PiumPium' : 'Esquiva';
      const tit = top.clase === 'disparo' ? `💥 ${nom(top.origen)} te dispara` : top.clase === 'indios' ? `🏹 ${nom(top.origen)} lanza una emboscada` : `🔫 ${nom(top.origen)} abre fuego a todos`;
      ins.innerHTML = `${tit}.<br>Toca una <b>${co}</b> para librarte` + (top.necesita > 1 ? ` (necesitas <b>${top.necesita}</b>)` : '') + '.';
      if (R.barrilesDisponibles(s, vista) > 0) btn('🛢️ Usar Barril', () => enviar({ t: 'barril' }));
      btn('Recibir el daño', () => enviar({ t: 'recibir' }), 'peligro'); sidBtn();
      break;
    }
    case 'duelo': {
      const otro = top.actor === top.objetivo ? top.origen : top.objetivo;
      ins.innerHTML = `⚔️ Duelo contra ${nom(otro)}.<br>Descarta un <b>PiumPium</b>${yoJ.pers === 'calamidad' ? ' (o una Esquiva)' : ''} o pierdes 1 vida.`;
      btn('Rendirme (−1 vida)', () => enviar({ t: 'recibir' }), 'peligro'); sidBtn();
      break;
    }
    case 'salvar':
      ins.innerHTML = `☠️ Estás a <b>${yoJ.vidas}</b> vidas. Juega un <b>Trago</b> 🍺 para sobrevivir o quedarás eliminado.`;
      btn('Aceptar mi destino', () => enviar({ t: 'rendirse' }), 'peligro'); sidBtn();
      break;
    case 'emporio': ins.innerHTML = '🏪 <b>Almacén:</b> toca una de las cartas del centro para quedártela.'; break;
    case 'descartar': {
      const exceso = yoJ.mano.length - yoJ.vidas;
      const c = sel && yoJ.mano.find((x) => x.i === sel.carta);
      ins.innerHTML = `🗑 Descarta <b>${exceso}</b> carta${exceso > 1 ? 's' : ''} (límite = tus vidas).` + (c ? `<br>Seleccionada: ${esc(CARTAS[c.t].n)}` : '');
      if (c) btn('🗑 Descartar', () => enviar({ t: 'descartar', carta: c.i }), 'peligro');
      sidBtn();
      break;
    }
    case 'inicio': {
      if (top.modo === 'chuy') {
        ins.innerHTML = `🧔 <b>${PERSONAJES.chuy.n}:</b> roba tu primera carta de la mano de otro jugador o del mazo.`;
        btn('🂠 Del mazo', () => enviar({ t: 'inicio', de: 'mazo' }), 'primario');
        s.jugadores.forEach((j, i) => { if (i !== vista && j.vivo && j.mano.length) btn(`Robar a ${esc(j.nombre)} (${j.mano.length})`, () => enviar({ t: 'inicio', de: i })); });
      } else if (top.modo === 'pedro') {
        const c = s.descarte[s.descarte.length - 1];
        ins.innerHTML = `🧑‍🌾 <b>${PERSONAJES.pedro.n}:</b> puedes coger la carta superior del descarte.`;
        if (c) btn(`♻️ Descarte: ${esc(CARTAS[c.t].n)} ${R.rangoTxt(c.r)}${c.s}`, () => enviar({ t: 'inicio', de: 'descarte' }), 'primario');
        btn('🂠 Del mazo', () => enviar({ t: 'inicio', de: 'mazo' }));
      } else {
        const c = sel && yoJ.mano.find((x) => x.i === sel.carta);
        ins.innerHTML = `🕵️ <b>${PERSONAJES.kit.n}:</b> has robado 3. Elige una de las resaltadas para devolver al mazo.` + (c ? `<br>Seleccionada: ${esc(CARTAS[c.t].n)}` : '');
        if (c) btn('↩ Devolver al mazo', () => enviar({ t: 'inicio', devolver: c.i }), 'primario');
      }
      break;
    }
    default: ins.textContent = '';
  }
}

/* --------------------------------------------------------------- interacciones */
async function enviar(acc, asiento = vista) {
  try { sel = null; audio(); await N.accion(code, acc, asiento); }
  catch (e) { toast(e.message || 'Acción no válida'); pintarJuego(); }
}
function clickCarta(id) {
  const s = sala.juego; const ctx = contexto(s, vista);
  const c = s.jugadores[vista].mano.find((x) => x.i === id);
  if (!c) return;
  audio();
  if (ctx.tipo === 'libre') { sel = sel && sel.carta === id ? null : { carta: id }; pintarJuego(); }
  else if (['ataque', 'duelo', 'salvar'].includes(ctx.tipo)) {
    if (R.cartasDeRespuesta(s, vista).some((x) => x.i === id)) enviar({ t: 'responder', carta: id });
    else toast('Esa carta no sirve ahora');
  } else if (ctx.tipo === 'descartar') { sel = { carta: id }; pintarJuego(); }
  else if (ctx.tipo === 'inicio' && ctx.top.modo === 'kit') { if (ctx.top.nuevas.includes(id)) { sel = { carta: id }; pintarJuego(); } else toast('Elige una de las 3 cartas recién robadas'); }
  else infoCarta(id, s.jugadores[vista].mano);
}
function clickJugador(i) {
  const s = sala.juego;
  const ctx = contexto(s, vista);
  if (ctx.tipo === 'libre' && sel) {
    const c = s.jugadores[vista].mano.find((x) => x.i === sel.carta);
    const pj = c && R.puedeJugar(s, vista, c);
    if (pj && pj.ok && pj.objetivos) {
      if (!pj.objetivos.includes(i)) { toast('Ese jugador no es un objetivo válido'); return; }
      return elegirObjetivo(s, c, i);
    }
  }
  infoJugador(i);
}
function elegirObjetivo(s, c, i) {
  const T = s.jugadores[i];
  const t = c.t === 'esquiva' ? 'disparo' : c.t;
  if (t === 'panico' || t === 'desarme') {
    let h = `<h2>${CARTAS[t].e} ${CARTAS[t].n} a ${esc(T.nombre)}</h2><p>${t === 'panico' ? 'Elige qué carta robar:' : 'Elige qué carta debe descartar:'}</p>`;
    if (T.mano.length) h += `<button class="opcion" data-s="mano">🂠 Una carta de su mano, al azar (${T.mano.length})</button>`;
    T.mesa.forEach((m) => { h += `<button class="opcion" data-s="${m.i}">${CARTAS[m.t].e} ${esc(CARTAS[m.t].n)} <small style="margin:0">(en su mesa)</small></button>`; });
    h += `<div class="fila-btn"><button class="btn" id="m-cancel">Cancelar</button></div>`;
    modal(h);
    $('modal').querySelectorAll('.opcion').forEach((b) => { b.onclick = () => { cerrarModal(); enviar({ t: 'jugar', carta: c.i, objetivo: i, sobre: b.dataset.s === 'mano' ? 'mano' : +b.dataset.s }); }; });
    $('m-cancel').onclick = cerrarModal;
    return;
  }
  enviar({ t: 'jugar', carta: c.i, objetivo: i });
}
function abrirSid() {
  const s = sala.juego; const m = s.jugadores[vista].mano;
  const elegidas = new Set();
  const pintar = () => {
    modal(`<h2>🧑‍⚕️ ${PERSONAJES.sid.n}</h2><p>Descarta 2 cartas para recuperar 1 vida.</p><div class="fila-cartas">${m.map((c) => cartaHTML(c, elegidas.has(c.i) ? 'sel' : '')).join('')}</div>
      <div class="fila-btn"><button class="btn primario" id="m-ok" ${elegidas.size === 2 ? '' : 'disabled'}>Descartar y curar</button><button class="btn" id="m-cancel">Cancelar</button></div>`);
    $('modal').querySelectorAll('.carta').forEach((el) => { el.onclick = () => { const id = +el.dataset.i; if (elegidas.has(id)) elegidas.delete(id); else if (elegidas.size < 2) elegidas.add(id); pintar(); }; });
    $('m-cancel').onclick = cerrarModal;
    $('m-ok').onclick = () => { cerrarModal(); enviar({ t: 'sid', cartas: [...elegidas] }); };
  };
  pintar();
}
function infoCarta(id, lista) {
  const c = lista.find((x) => x.i === id); if (!c) return;
  const d = CARTAS[c.t];
  modal(`${ART.has('carta_' + c.t) ? `<img class="retrato modal cuad" src="${artURL('carta_' + c.t)}" alt="">` : ''}<h2>${d.e} ${esc(d.n)} ${R.rangoTxt(c.r)}${c.s}</h2><p>${esc(d.d)}</p><div class="fila-btn"><button class="btn" id="m-ok">Cerrar</button></div>`);
  $('m-ok').onclick = cerrarModal;
}
function infoJugador(i) {
  const s = sala.juego, j = s.jugadores[i], p = PERSONAJES[j.pers];
  const verRol = j.revelado || i === vista;
  let h = `${ART.has('pers_' + j.pers) ? retrato(j.pers, 'modal') : ''}<h2>${p.e} ${esc(j.nombre)} — ${esc(p.n)}</h2>
    <p>${esc(p.d)}</p>
    <p>❤️ ${j.vidas}/${j.max} vidas · 🂠 ${j.mano.length} cartas en mano${i !== vista && j.vivo ? ` · 📏 distancia ${R.dist(s, vista, i)} (tu alcance: ${R.alcance(s, vista)})` : ''}</p>
    <p>${verRol ? `${ROLES[j.rol].e} <b>${ROLES[j.rol].n}</b>: ${esc(ROLES[j.rol].d)}` : '❓ Rol oculto'}</p>`;
  if (j.mesa.length) h += `<h3>En su mesa</h3><div class="fila-cartas">${j.mesa.map((c) => cartaHTML(c)).join('')}</div>`;
  const sosp = (s.sosp || {})[i] || 0;
  if (!verRol && j.vivo && i !== vista) h += `<p style="opacity:.75">${sosp >= 2 ? '🔎 Ha disparado al Sheriff: parece enemigo suyo.' : sosp < 0 ? '🔎 Ha atacado a sospechosos: parece leal al Sheriff.' : '🔎 Aún no se sabe de qué lado está.'}</p>`;
  h += `<div class="fila-btn"><button class="btn" id="m-ok">Cerrar</button></div>`;
  modal(h); $('m-ok').onclick = cerrarModal;
}

/* --------------------------------------------------------------- menús y fin */
function mostrarLog() {
  const s = sala.juego;
  modal(`<h2>📜 Registro</h2>${s.log.slice().reverse().map((l) => `<div class="reg">${esc(l)}</div>`).join('')}<div class="fila-btn"><button class="btn" id="m-ok">Cerrar</button></div>`);
  $('m-ok').onclick = cerrarModal;
}
function mostrarMenu() {
  modal(`<h2>☰ Menú</h2><div class="fila-btn">
    <button class="btn" id="m-snd">🔊 Sonido: ${pref.snd ? 'activado' : 'desactivado'}</button>
    <button class="btn" id="m-voz">🗣️ Voces: ${vozActiva() ? 'activadas' : 'desactivadas'}</button>
    <button class="btn" id="m-musica">🎵 Música: ${musicaActiva() ? 'activada' : 'desactivada'}</button>
    <button class="btn" id="m-vel">⏱️ Velocidad de los bots: ${pref.vel === 'alta' ? 'Alta' : 'Normal'}</button>
    <button class="btn" id="m-3d">🎲 Modo 3D: ${pref.modo3d ? 'activado' : 'desactivado'}</button>
    <button class="btn" id="m-anim">✨ Animaciones: ${pref.anim === 'reducidas' ? 'reducidas' : 'completas'}</button>
    <button class="btn" id="m-ayuda">❓ Cómo se juega</button>
    <button class="btn peligro" id="m-salir">🚪 Abandonar la partida</button>
    <button class="btn" id="m-ok">Cerrar</button></div>`);
  $('m-snd').onclick = () => { pref.snd = !pref.snd; guardarPref(); mostrarMenu(); };
  $('m-voz').onclick = () => { activarVoz(!vozActiva()); mostrarMenu(); };
  $('m-musica').onclick = () => { activarMusica(!musicaActiva()); mostrarMenu(); };
  $('m-vel').onclick = () => { pref.vel = pref.vel === 'alta' ? 'normal' : 'alta'; guardarPref(); mostrarMenu(); };
  $('m-3d').onclick = () => { pref.modo3d = !pref.modo3d; falla3D = false; guardarPref(); mostrarMenu(); if (sala && sala.juego) pintarJuego(); };
  $('m-anim').onclick = () => { pref.anim = pref.anim === 'reducidas' ? 'completas' : 'reducidas'; guardarPref(); mostrarMenu(); };
  $('m-ayuda').onclick = mostrarAyuda;
  $('m-ok').onclick = cerrarModal;
  $('m-salir').onclick = async () => { cerrarModal(); await salir(); };
}
async function salir() {
  const c = code, fase = sala && sala.fase;
  if (desuscribir) { desuscribir(); desuscribir = null; }
  borrarLS('fdo_sesion');
  code = null; sala = null; clearTimeout(botTimer);
  if (c) { try { if (fase === 'lobby') await N.salirSala(c); else await N.abandonarSala(c); } catch (e) { /* da igual */ } }
  pintarInicio();
}
function mostrarFin(s) {
  const mias = seatsLocales(s);
  const gano = (j) => (s.ganador === 'sheriff' && (j.rol === 'sheriff' || j.rol === 'ayudante')) || (s.ganador === 'forajidos' && j.rol === 'forajido') || (s.ganador === 'renegado' && j.rol === 'renegado');
  const yoGano = mias.some((i) => gano(s.jugadores[i]));
  modal(`<h2>${yoGano ? '🏆 ¡Victoria!' : '🏁 Fin de la partida'}</h2><p>Ganan: <b>${esc(R.nombreBando(s.ganador))}</b></p>
    ${s.jugadores.map((j) => `<div class="lj" style="margin:4px 0"><span class="punto" style="background:${R.colorHex(j.color)}"></span><span>${esc(j.nombre)} ${PERSONAJES[j.pers].e}</span><span class="etq">${ROLES[j.rol].e} ${ROLES[j.rol].n} ${gano(j) ? '🏆' : ''}${j.vivo ? '' : ' ☠️'}</span></div>`).join('')}
    <div class="fila-btn"><button class="btn primario grande" id="m-fin">Volver al inicio</button><button class="btn" id="m-ver">Ver la mesa</button></div>`, { cerrable: false });
  $('modal').dataset.fin = '1';
  $('m-fin').onclick = async () => { $('modal').dataset.fin = ''; cerrarModal(); await salir(); };
  $('m-ver').onclick = () => { $('modal').dataset.fin = ''; cerrarModal(); };
}
function mostrarAyuda() {
  const cartas = Object.entries(CARTAS).filter(([t]) => !CARTAS[t].arma).map(([, d]) => `<li>${d.e} <b>${esc(d.n)}</b>: ${esc(d.d)}</li>`).join('');
  modal(`<h2>❓ Cómo se juega</h2>
    <p>Cada jugador recibe en secreto un <b>rol</b>. Solo el Sheriff ⭐ es público.</p>
    <ul><li>⭐ <b>Sheriff</b>: sobrevive y elimina a los forajidos y al Lobo solitario.</li><li>🤠 <b>Ayudante</b>: protege al Sheriff.</li><li>💀 <b>Forajido</b>: mata al Sheriff.</li><li>🐺 <b>Lobo solitario</b>: debe quedar el último en pie (primero ayuda al Sheriff y después lo elimina).</li></ul>
    <h3>Tu turno</h3>
    <ul><li>Se roban 2 cartas (y se resuelven antes la Dinamita y el Calabozo si los tienes).</li><li>Juega las cartas que quieras. Solo <b>un PiumPium</b> por turno (salvo con la Pistolita o Lewis Mad Dog).</li><li>Al terminar, descarta hasta tener tantas cartas como <b>vidas</b>.</li></ul>
    <h3>Distancias</h3>
    <p>Los jugadores forman un círculo. La distancia es el camino más corto entre vosotros (los eliminados no cuentan). Tu <b>alcance</b> es 1 de base y lo mejoran las armas; la <b>Mira</b> y el <b>Caballo</b> modifican la distancia. El número 📏 de cada jugador es su distancia hasta ti (verde = a tu alcance).</p>
    <h3>Consejos de manejo</h3>
    <ul><li>Toca una carta para seleccionarla: verás su descripción. Si necesita objetivo, toca al jugador resaltado.</li><li>Cuando te ataquen, toca la carta de respuesta resaltada (o usa el botón de Barril / recibir daño).</li><li>Toca a un jugador para ver su personaje, mesa y distancia.</li></ul>
    <h3>Cartas</h3><ul>${cartas}<li>🔫 <b>Armas</b>: Pistolita (alcance 1, PiumPiums ilimitados), Revólver (2), Cañón largo (3), Carabina (4), Rifle (5).</li></ul>
    <h3>Eliminaciones</h3><ul><li>Matar a un <b>Forajido</b>: robas 3 cartas.</li><li>Si el Sheriff mata a un <b>Ayudante</b>: descarta todas sus cartas.</li><li>Con 0 vidas puedes jugar un <b>Trago</b> 🍺 para salvarte (no sirve con solo 2 jugadores vivos).</li></ul>
    <div class="fila-btn"><button class="btn primario" id="m-ok">Entendido</button></div>`);
  $('m-ok').onclick = cerrarModal;
}

/* ----------------------------------------------------------------------- arranque */
function bind() {
  $('btn-solo').onclick = () => partidaRapida(false);
  $('btn-local').onclick = () => partidaRapida(true);
  $('btn-crear').onclick = crearOnline;
  $('btn-unir').onclick = unirse;
  $('in-codigo').oninput = (e) => { e.target.value = N.normalizarCodigo(e.target.value); };
  $('btn-ayuda-inicio').onclick = mostrarAyuda;
  $('btn-vel-inicio').onclick = () => { pref.vel = pref.vel === 'alta' ? 'normal' : 'alta'; guardarPref(); pintarInicio(); };
  $('btn-snd-inicio').onclick = () => { pref.snd = !pref.snd; guardarPref(); pintarInicio(); if (pref.snd) sonar('equipo'); };
  $('btn-copiar').onclick = async () => { const url = location.origin + location.pathname + '?sala=' + code; try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { toast(url, 6000); } };
  $('btn-bot').onclick = () => N.anadirBot(code, pref.nivel).catch((e) => toast(e.message));
  $('btn-rellenar').onclick = async () => { try { const n = Object.keys(sala.jugadores).length; for (let i = n; i < sala.max; i++) await N.anadirBot(code, pref.nivel); } catch (e) { toast(e.message); } };
  $('btn-empezar').onclick = () => N.iniciarPartida(code).catch((e) => toast(e.message));
  $('btn-salir-lobby').onclick = async () => { const c = code; if (desuscribir) { desuscribir(); desuscribir = null; } borrarLS('fdo_sesion'); code = null; await N.salirSala(c); pintarInicio(); };
  $('btn-log').onclick = mostrarLog;
  $('btn-menu').onclick = mostrarMenu;
  $('btn-ayuda').onclick = mostrarAyuda;
  // En cada toque (al levantar el dedo es cuando el móvil da permiso): reactiva la música si se quedó parada.
  let vocesPrecargadas = false;
  const alTocar = () => { desbloquearMusica(); if (!vocesPrecargadas) { vocesPrecargadas = true; precargarEfectos(); precargarVoces(); } };
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) document.addEventListener(ev, alTocar, { passive: true });
  $('btn-voz-inicio').onclick = () => { activarVoz(!vozActiva()); pintarInicio(); };
  $('btn-musica-inicio').onclick = () => { activarMusica(!musicaActiva()); pintarInicio(); };
  $('btn-3d-inicio').onclick = () => { pref.modo3d = !pref.modo3d; falla3D = false; guardarPref(); pintarInicio(); };
  $('btn-anim-inicio').onclick = () => { pref.anim = pref.anim === 'reducidas' ? 'completas' : 'reducidas'; guardarPref(); pintarInicio(); };
  alHablar(atenuarMusica);
  configurarAnimaciones();
}

/** Guarda el juego en el móvil para poder jugar sin conexión (y lo deja instalable como app). */
function registrarOffline() {
  if (!('serviceWorker' in navigator) || !/^https:|^http:\/\/localhost/.test(location.href)) return;
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo offline: se juega igual con conexión */ });
  // Si vuelve internet estando en la portada sin salas online, se recarga para activarlas
  addEventListener('online', () => { if (!N.firebaseActivo() && !$('pantalla-inicio').hidden) location.reload(); });
}

async function main() {
  bind();
  registrarOffline();
  await Promise.all([N.iniciarRed(), cargarArte()]);
  pintarInicio();
  try {
    const ses = JSON.parse(leerLS('fdo_sesion') || 'null');
    if (ses && ses.code) {
      if (ses.local) N.usarLocal(); else N.usarOnline();
      await entrar(ses.code, ses.local);
    }
  } catch (e) { borrarLS('fdo_sesion'); }
}
main();
