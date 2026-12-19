/* ============================================================================
 * almacen.js — localStorage a prueba de fallos
 * ----------------------------------------------------------------------------
 * Algunos navegadores (modo privado, marcos incrustados) bloquean localStorage
 * o lo llenan. Aquí se lee y escribe sin lanzar nunca: si falla, se guarda en
 * memoria y el juego sigue funcionando mientras la página esté abierta.
 * ========================================================================== */
const mem = new Map();

export function leerLS(k) {
  try { const v = localStorage.getItem(k); if (v !== null) return v; } catch { /* bloqueado */ }
  return mem.has(k) ? mem.get(k) : null;
}

/** Devuelve false si no se pudo guardar en el navegador (queda solo en memoria). */
export function guardarLS(k, v) {
  mem.set(k, v);
  try { localStorage.setItem(k, v); return true; } catch { return false; }
}

export function borrarLS(k) {
  mem.delete(k);
  try { localStorage.removeItem(k); } catch { /* bloqueado */ }
}
