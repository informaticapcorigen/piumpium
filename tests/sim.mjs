// Simulación: partidas de bots contra bots. node tests/sim.mjs [partidas]
import * as R from '../game-rules.js';
import { decidir } from '../bot.js';
const N = +process.argv[2] || 200;
const stats = { sheriff: 0, forajidos: 0, renegado: 0, atasco: 0, error: 0, turnos: 0 };
const errores = new Map();
import { readFileSync } from 'node:fs';
const VOCES = JSON.parse(readFileSync(new URL('../voces.json', import.meta.url), 'utf8'));
const tiposAnim = new Map(), animMalas = [], vocesFalta = new Set();
for (let g = 0; g < N; g++) {
  const np = 4 + (g % 4);
  const lobby = Array.from({ length: np }, (_, i) => ({ id: 'b' + i, nombre: 'Bot' + i, color: R.COLORES[i].id, bot: true, nivel: 1 + (g % 3) }));
  let s;
  try { s = R.crearJuego(lobby); } catch (e) { console.log('crear', e); process.exit(1); }
  let pasos = 0;
  while (!s.ganador && pasos++ < 6000) {
    const seat = R.quienActua(s);
    const acc = decidir(s, seat);
    if (!acc) { stats.atasco++; console.log('sin acción', JSON.stringify(R.cima(s)), seat); break; }
    try {
      s = R.aplicar(JSON.parse(JSON.stringify(s)), acc, seat);
      // Animaciones: asientos válidos y nada undefined (Firebase no lo acepta); voces existentes
      for (const ev of s.anims || []) {
        tiposAnim.set(ev.t, (tiposAnim.get(ev.t) || 0) + 1);
        const malos = Object.entries(ev).filter(([, v]) => v === undefined);
        const sitios = [ev.de, ...(Array.isArray(ev.a) ? ev.a : [ev.a])].filter((x) => x != null);
        if (malos.length || sitios.some((x) => !(x >= 0 && x < s.jugadores.length))) animMalas.push(JSON.stringify(ev));
      }
      for (const v of s.voces || []) if (!VOCES[v]) vocesFalta.add(v);
    }
    catch (e) {
      stats.error++;
      const k = (e.message || e) + ' | ' + JSON.stringify(acc);
      errores.set(k, (errores.get(k) || 0) + 1);
      if (!(e instanceof R.ReglaError)) { console.log(e.stack); process.exit(1); }
      // el bot hizo algo ilegal: forzar pasar/recibir para no atascar
      const top = R.cima(s);
      try { s = R.aplicar(s, top ? (top.tipo === 'salvar' ? { t: 'rendirse' } : top.tipo === 'descartar' ? { t: 'descartar', carta: s.jugadores[seat].mano[0].i } : { t: 'recibir' }) : { t: 'pasar' }, seat); } catch (e2) { stats.atasco++; break; }
    }
  }
  if (s.ganador) { stats[s.ganador]++; stats.turnos += s.turnoN; } else if (pasos >= 6000) { stats.atasco++; console.log('bucle', g, R.descripcionPendiente(s)); }
}
console.log(stats, 'turnos medios', (stats.turnos / N).toFixed(1));
console.log([...errores.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10));
console.log('animaciones', Object.fromEntries(tiposAnim));
console.log('animaciones mal formadas', animMalas.length, animMalas.slice(0, 3));
console.log('voces sin frase en voces.json', [...vocesFalta]);
if (animMalas.length || vocesFalta.size || stats.atasco) process.exitCode = 1;
