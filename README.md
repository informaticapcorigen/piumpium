# 🤠 PiumPium

Juego de cartas de roles ocultos ambientado en el Far West, para **4–7 jugadores**, pensado para el **móvil en vertical**.
Misma arquitectura que *Colonos del Valle*: web estática (HTML + CSS + JavaScript ES6 sin compilar) con sincronización en tiempo real mediante **Firebase Realtime Database**. No necesita servidor propio.

**Jugar:** <https://informaticapcorigen.github.io/piumpium/>

> Es un juego inspirado en las mecánicas clásicas del género (roles ocultos, distancias, disparos y esquivas). Nombre, textos, cartas, personajes, ilustraciones, voces y música son propios. Los identificadores internos del código (`disparo`, `renegado`, `willy`…) no se muestran al jugador.

## Estructura

```
forajidos-del-oeste/
├── index.html            Pantallas: inicio, sala de espera y partida
├── styles.css            Estilos mobile-first (360–430 px, vertical)
├── firebase-config.js    Configuración de Firebase (ahora reutiliza el proyecto de Colonos)
├── game-rules.js         Reglas puras del juego (sin DOM ni red)
├── bot.js                Jugador automático (3 niveles, deduce roles por lo que ve)
├── network.js            Salas, lobby y transacciones en Firebase (+ modo local)
├── app.js                Interfaz y flujo de la partida
├── voz.js                Locución (narrador y forajido) con Web Audio
├── voces.json            Texto de cada frase
├── anim.js               Animaciones de las cartas entre jugadores (dardos, duelos, calabozo…)
├── efectos.js            Efectos de sonido grabados (con el sintetizado de reserva)
├── efectos.json          Descripción de cada efecto para ElevenLabs
├── assets/               img/ (ilustraciones, fx_* = dibujos de animación) · voces/ · sfx/ (mp3) — ver assets/LEEME.txt
├── tools/                generar_voces.py · generar_efectos.py · procesar_fx.py · generar_musica.py · procesar_ilustraciones.py
├── database.rules.json   Reglas de la base de datos (valen para PiumPium y Colonos)
└── tests/                sim.mjs (partidas de bots) · cartas.mjs (integridad del mazo) · sim.html
```

## Probarlo en tu PC

Los módulos ES no funcionan con doble clic (`file://`). En la carpeta del juego:

```powershell
python -m http.server 8000
```

y abre <http://localhost:8000>. Para comprobar las reglas sin navegador:

```powershell
node tests/sim.mjs 300     # 300 partidas bot contra bot (sin errores ni atascos)
node tests/cartas.mjs      # el mazo de 80 cartas nunca pierde ni duplica cartas
```

## Firebase

`firebase-config.js` apunta al **mismo proyecto de Firebase que Colonos del Valle**: las salas viven bajo `salas/` y llevan un campo `juego_tipo: "fdo"` que las distingue de las de Colonos (cada juego ignora las salas del otro).

`database.rules.json` son reglas reforzadas contra basura, válidas para los dos juegos: solo se puede leer y escribir en `salas/<CÓDIGO de 4–5 letras>`, cada sala debe tener la forma de una sala real (campos conocidos, nombres cortos, partida de 150 KB como máximo) y el resto de la base de datos queda cerrado. Para aplicarlas: consola de Firebase → Realtime Database → **Reglas** → pegar el contenido del archivo → **Publicar**. No impiden las trampas (para eso haría falta un servidor).

## Publicación

Publicado con GitHub Pages desde la rama `main` del repositorio `informaticapcorigen/piumpium`: cada `git push` actualiza la web en un par de minutos. El enlace de invitación tiene la forma `…/?sala=ABCD`.

## Sin conexión e instalable

`sw.js` (service worker) guarda todo el juego en el móvil la primera vez que se abre con internet; después se puede abrir sin conexión y jugar contra bots o 2 personas en el mismo móvil. Las salas online se desactivan solas sin internet. `manifest.webmanifest` e `assets/icono-*.png` permiten «Añadir a pantalla de inicio» (en iPhone conviene, porque Safari borra lo guardado de webs que no se usan).

- El código se pide primero a la red (siempre la última versión) y las ilustraciones y audios salen de lo guardado y se refrescan por detrás.
- La lista de ilustraciones y voces se lee de `assets/img/lista.json` y `voces.json`: no hay que tocar `sw.js` al añadir archivos. Solo hay que añadir a `NUCLEO` un archivo de código nuevo.

## Modos de juego

- **🤖 Solo contra bots:** eliges 4–7 jugadores en total y la dificultad (Fácil / Normal / Difícil). Se guarda en tu navegador y se retoma si recargas.
- **👥 2 personas en el mismo dispositivo:** pantalla de relevo que oculta las cartas entre turnos.
- **🌐 Sala online:** crea sala, comparte el enlace/WhatsApp; el anfitrión puede añadir bots para rellenar. Los bots los mueve el navegador del anfitrión.
- Si todos los humanos son eliminados, los bots terminan la partida a toda velocidad.

## Reglas implementadas

- **Roles:** 4 jugadores = Sheriff, Lobo solitario, 2 Forajidos; 5 = +Ayudante; 6 = +Forajido; 7 = +Ayudante. Solo el Sheriff es público; los demás se revelan al morir. Victoria: Sheriff y ayudantes / Forajidos / Lobo solitario (último en pie).
- **16 personajes** con habilidad propia (El Tuerto, La Crupier, Juana Pólvora, El Forastero, Chuy Manolarga, Abuelo Tonel, Tommy Smoke, Dandy Trébol, Pancho Escurridizo, Don Rancho, Rosa Catalejo, Doc Jarabe, CJ Bull, Lola Bolsillos, Mole Grandson, Lewis Mad Dog). Tommy Smoke, CJ Bull, Mole Grandson, Lewis Mad Dog y Pancho Escurridizo son guiños a amigos (con retrato propio). El Sheriff tiene +1 vida.
- **Mazo de 80 cartas con palo y valor:** PiumPium, Esquiva, Trago, Taberna, Diligencia, Tren, Almacén, Sobresalto, Desarme, Duelo, Emboscada, Ráfaga; equipo (Barril, Mira, Caballo, Calabozo, Dinamita) y 5 armas con alcance 1–5.
- Turno: *Dinamita → Calabozo → robar 2 → jugar → descartar hasta el límite de vidas*. «Sacar carta» (Dinamita, Calabozo, Barril) con palo y valor reales.
- Distancias circulares sin contar eliminados, con Mira, Caballo, Rosa Catalejo y Pancho Escurridizo. Un solo PiumPium por turno (salvo con la Pistolita o Lewis Mad Dog). Armas: Pistolita (1), Revólver (2), Cañón largo (3), Carabina (4), Rifle (5).
- Con 0 vidas se puede jugar un Trago para salvarse (no con solo 2 jugadores vivos). Recompensa de 3 cartas por matar a un Forajido; el Sheriff que mata a un Ayudante pierde todas sus cartas.
- **Bots:** deducen bandos con lo que es público (quién dispara al Sheriff, quién ataca a sospechosos) y juegan según su rol, sin ver las cartas ni los roles ocultos.

## Equilibrio (bots Difíciles, 600 partidas con `node tests/balance.mjs`)

| Jugadores | Sheriff | Forajidos | Lobo solitario |
|---|---|---|---|
| 4 | 26 | 78 | 46 |
| 5 | 99 | 40 | 11 |
| 6 | 52 | 90 | 8 |
| 7 | 71 | 72 | 7 |

Con 4 y 6 jugadores (menos Ayudantes) ganan sobre todo los Forajidos; con 5 y 7 el Sheriff está más igualado. El Lobo solitario protege al Sheriff hasta quedarse a solas con él (función `afinidad` de `bot.js`).

## 🗣️ Voces

El narrador anuncia los momentos clave (disparos, duelos, dinamita, calabozo, muertes, victoria…) y un forajido burlón se ríe cuando roba o desarma. Los textos están en `voces.json` y los audios en `assets/voces/`. Se activan o desactivan en el menú ☰ y en la pantalla de inicio.

- Voces de tu cuenta de ElevenLabs: narrador **José Borda - Deep** y forajido **Ladrón. Burlón** (cámbialas en `tools/generar_voces.py`).
- Para regenerar o añadir frases (la clave la pones tú en la terminal):

```powershell
$env:ELEVENLABS_API_KEY = "tu_clave"
python tools/generar_voces.py --forzar --solo disparo,duelo
```

## ✨ Animaciones

Cada jugada que afecta a otros se ve en la mesa: el motor deja en `s.anims` quién hace qué a quién (`{t:'tiro', de, a}`, `{t:'herida', a, n}`…) y `anim.js` lo dibuja, igual en todos los móviles de la sala.

- PiumPium: dardo de espuma en arco; al herir, la ficha tiembla, destella y se le cae un corazón (en Android, el móvil vibra). Esquiva y Barril: el dardo rebota.
- Duelo: se oscurece la mesa, cartel «¡DUELO!», silbido y rodamatas. Emboscada: flechas de ventosa desde los bordes. Ráfaga: abanico de dardos.
- Sobresalto: lazo y carta que vuelve. Desarme: mazazo y la carta al descarte. Calabozo: caen barrotes que se quedan puestos. Dinamita: mecha con chispas que salta de asiento y explota con temblor de pantalla.
- Trago y Taberna: jarras y corazones. Almacén, Diligencia y Tren: cartas volando. Eliminado: la ficha se tambalea y el sombrero sale rodando.
- Quien recibe reacciona con su voz («¡Ay, mi madre!», «¡Ni me has rozado!»).
- Ajuste ✨ Animaciones: completas o reducidas (solo sonido y destellos; es el valor por defecto si el móvil pide menos movimiento). Los bots esperan a que acabe cada animación.

Efectos de sonido: `efectos.json` → `python tools/generar_efectos.py` (ElevenLabs Sound Effects) → `assets/sfx/`. Dibujos: Canva sobre fondo blanco en `../forajidos-del-oeste_originales/fx/` → `python tools/procesar_fx.py` (fondo transparente, `fx_<nombre>.png`). Si falta un dibujo se usa un sustituto dibujado con CSS o un emoji.

## 🎵 Música

Dos pistas en bucle: `assets/audio/menu.mp3` (inicio y sala) y `assets/audio/partida.mp3` (durante el juego), con fundido al cambiar. Mientras habla el narrador la música baja sola. Se activa o desactiva en el menú ☰ y en la pantalla de inicio. Si falta un archivo, simplemente no suena.

Generadas con ElevenLabs Music: western instrumental con silbido y guitarra para el inicio (60 s) y guitarra y armónica tranquilas para la partida (150 s). `TRAMO` en `musica.js` salta los silencios del principio y del final para que el bucle no tenga huecos; si las regeneras, ajústalo.

Para regenerarlas (la clave necesita el permiso **Music Generation**; el estilo se cambia en `PISTAS`):

```powershell
$env:ELEVENLABS_API_KEY = "tu_clave"
python tools/generar_musica.py
```

## 🎨 Ilustraciones

Retratos de personajes y dibujos de cartas en estilo acuarela y tinta de novela del Oeste. El juego lee `assets/img/lista.json` y usa la ilustración si existe; si no, el emoji de respaldo.

- Hechas las 39 con Canva: 16 retratos, 22 cartas y el reverso (originales en `..\ilustraciones_originales`).
- El filtro de Canva bloquea armas de fuego y bebidas alcohólicas: las 5 armas son pistolas de dardos de juguete, el Trago es un zumo de naranja y el PiumPium es un fogonazo sin arma.
- Para rehacer alguna (también con el encargo de `tools/prompt_ilustraciones_chatgpt.md`), guárdala en `ilustraciones_originales` con su nombre y ejecuta:

```powershell
python tools/procesar_ilustraciones.py ..\ilustraciones_originales
```

## Pendiente

Los «eventos» opcionales.

## Notas de seguridad

El estado completo de la partida viaja a todos los clientes (un jugador técnico podría ver las manos y roles con las herramientas del navegador). Es un juego entre amigos, no un casino. Las acciones son **transacciones**: si dos jugadores actúan a la vez nunca se pierde un movimiento.

## Créditos de terceros

- **Modelo 3D de los vaqueros** (`assets/3d/vaquero.glb`): «Man», de Quaternius, con licencia **CC0 1.0** (dominio público). https://poly.pizza/m/HMnuH5geEG · https://quaternius.com
- **Three.js r170** (`vendor/`): three.module.min.js, GLTFLoader, SkeletonUtils y BufferGeometryUtils, con licencia MIT. https://threejs.org
