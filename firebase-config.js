/* ============================================================================
 * firebase-config.js — Configuración de Firebase (Realtime Database)
 * ----------------------------------------------------------------------------
 * Por defecto reutiliza el mismo proyecto de Firebase que «Colonos del Valle»
 * (las salas viven bajo salas/ con un campo `juego: "fdo"` que las distingue).
 * Estos valores identifican tu proyecto (no son una contraseña); la seguridad
 * real la dan las reglas de la base de datos (ver database.rules.json).
 * Si pones valores "TU_...", el juego arranca en modo local.
 * ========================================================================== */

export const firebaseConfig = {
  apiKey: "AIzaSyDsdb-sGQfUuiolO1FpMLMBS6RLuaVx7Z0",
  authDomain: "catan-el-del-cipote.firebaseapp.com",
  databaseURL: "https://catan-el-del-cipote-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "catan-el-del-cipote",
  storageBucket: "catan-el-del-cipote.firebasestorage.app",
  messagingSenderId: "134933081935",
  appId: "1:134933081935:web:e2e67e81cd1b0ee2609f3a",
  measurementId: "G-BH14W9QR8Y"
};

/** true cuando has sustituido los placeholders por tus datos reales. */
export const FIREBASE_LISTO =
  !!firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('TU_') &&
  !!firebaseConfig.databaseURL && !firebaseConfig.databaseURL.includes('TU_PROYECTO');
