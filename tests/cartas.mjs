import * as R from '../game-rules.js';
import { decidir } from '../bot.js';
let malas = 0;
for (let g = 0; g < 150; g++) {
  const lobby = Array.from({ length: 4 + g % 4 }, (_, i) => ({ id: 'b' + i, nombre: 'B' + i, color: 'rojo', bot: true, nivel: 3 }));
  let s = R.crearJuego(lobby), n = 0;
  while (!s.ganador && n++ < 5000) {
    const seat = R.quienActua(s);
    s = R.aplicar(JSON.parse(JSON.stringify(s)), decidir(s, seat), seat);
    const ids = [...s.mazo, ...s.descarte, ...s.jugadores.flatMap(j => [...j.mano, ...j.mesa]), ...s.cola.flatMap(p => p.cartas || [])].map(c => c.i);
    if (ids.length !== 80 || new Set(ids).size !== 80) { malas++; console.log('partida', g, 'cartas', ids.length, new Set(ids).size, R.cima(s)?.tipo); break; }
  }
}
console.log('partidas con cartas perdidas/duplicadas:', malas);
