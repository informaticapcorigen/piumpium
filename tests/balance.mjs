import * as R from '../game-rules.js';
import { decidir } from '../bot.js';
const por = {};
for (let g = 0; g < 600; g++) {
  const np = 4 + (g % 4);
  const lobby = Array.from({ length: np }, (_, i) => ({ id: 'b' + i, nombre: 'B' + i, color: 'rojo', bot: true, nivel: 3 }));
  let s = R.crearJuego(lobby), n = 0;
  while (!s.ganador && n++ < 6000) { const seat = R.quienActua(s); s = R.aplicar(JSON.parse(JSON.stringify(s)), decidir(s, seat), seat); }
  por[np] = por[np] || { sheriff: 0, forajidos: 0, renegado: 0 }; por[np][s.ganador]++;
}
console.table(por);
