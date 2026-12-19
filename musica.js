/* ============================================================================
 * musica.js — Música de fondo en bucle
 * ----------------------------------------------------------------------------
 * Dos pistas: assets/audio/menu.mp3 (inicio y sala) y assets/audio/partida.mp3
 * (durante el juego). Si una no existe no pasa nada. Pasa por el mismo
 * AudioContext que las voces: así se mezcla bien en iPhone y se puede bajar
 * mientras habla el narrador. Solo suena tras el primer toque del usuario.
 * Las pistas se generan con tools/generar_musica.py (ElevenLabs).
 * ========================================================================== */
import { getCtx } from './voz.js';
import { leerLS, guardarLS } from './almacen.js';

const BASE = new URL('assets/audio/', import.meta.url).href;
const VOLUMEN = 0.25;     // más baja que efectos y voces
const ATENUADA = 0.09;    // mientras habla una voz
const FUNDIDO = 0.8;      // segundos del cambio de pista

// Tramo que suena de cada pista (segundos): se salta el silencio del principio y del final
// para que el bucle no tenga huecos. Si regeneras la música, ajústalo (o bórralo).
const TRAMO = { menu: [2.2, 58.2], partida: [0, 146.4] };

let activa = leerLS('fdo_musica') !== '0';
let desbloqueada = false, deseada = null, bajada = false;
const pistas = new Map(); // nombre -> { audio, gain, ok }

export const musicaActiva = () => activa;

function pista(nombre) {
  if (pistas.has(nombre)) return pistas.get(nombre);
  const p = { audio: new Audio(), gain: null, ok: null };
  p.audio.loop = true; p.audio.preload = 'auto';
  p.audio.addEventListener('canplay', () => { p.ok = true; });
  p.audio.addEventListener('error', () => { p.ok = false; });
  p.audio.src = BASE + nombre + '.mp3';
  const tramo = TRAMO[nombre];
  if (tramo) {
    p.audio.addEventListener('loadedmetadata', () => { if (p.audio.currentTime < tramo[0]) p.audio.currentTime = tramo[0]; });
    p.audio.addEventListener('timeupdate', () => { if (p.audio.currentTime >= tramo[1]) p.audio.currentTime = tramo[0]; });
  }
  const c = getCtx();
  if (c) {
    try {
      const f = c.createMediaElementSource(p.audio);
      p.gain = c.createGain(); p.gain.gain.value = 0;
      f.connect(p.gain); p.gain.connect(c.destination);
    } catch { p.gain = null; }
  }
  if (!p.gain) p.audio.volume = 0;
  pistas.set(nombre, p);
  return p;
}

function nivel(p, v, t = FUNDIDO) {
  if (p.gain) { const c = getCtx(); p.gain.gain.cancelScheduledValues(c.currentTime); p.gain.gain.setTargetAtTime(v, c.currentTime, t / 3); }
  else p.audio.volume = v;
}

function aplicar() {
  if (!desbloqueada) return;
  const objetivo = activa && !document.hidden ? deseada : null;
  for (const [nombre, p] of pistas) {
    if (nombre !== objetivo) { nivel(p, 0); setTimeout(() => { if (nombre !== (activa ? deseada : null) || document.hidden) p.audio.pause(); }, FUNDIDO * 1000 + 100); }
  }
  if (!objetivo) return;
  const p = pista(objetivo);
  if (p.ok === false) return;
  p.audio.play().then(() => nivel(p, bajada ? ATENUADA : VOLUMEN)).catch(() => { /* hasta el próximo toque */ });
}

/** Elige la pista que debe sonar: 'menu', 'partida' o null (silencio). */
export function ponerMusica(nombre) {
  if (nombre === deseada) return;
  deseada = nombre;
  aplicar();
}

/**
 * Llamar en cada toque: el navegador no deja sonar antes del primero, y en el móvil la música
 * se puede quedar parada (al volver de otra app, o si el primer intento no tenía permiso).
 * Solo actúa si la pista que toca no está sonando.
 */
export function desbloquearMusica() {
  desbloqueada = true;
  const objetivo = activa && !document.hidden ? deseada : null;
  const p = objetivo && pistas.get(objetivo);
  if (!objetivo || !p || p.audio.paused) aplicar();
}

export function activarMusica(v) {
  activa = !!v;
  guardarLS('fdo_musica', activa ? '1' : '0');
  if (activa) desbloqueada = true;
  aplicar();
}

/** Baja la música mientras habla una voz y la sube al terminar. */
export function atenuarMusica(si) {
  bajada = !!si;
  const p = deseada && pistas.get(deseada);
  if (p && activa && !document.hidden) nivel(p, bajada ? ATENUADA : VOLUMEN, 0.3);
}

document.addEventListener('visibilitychange', aplicar);
