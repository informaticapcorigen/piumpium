"""Genera la música de fondo con la API de música de ElevenLabs.

Uso (PowerShell, en la carpeta del juego):
    $env:ELEVENLABS_API_KEY = "tu_clave"     # la escribes tú; no se guarda en ningún archivo
    python tools/generar_musica.py            # genera las pistas que falten
    python tools/generar_musica.py --forzar   # las rehace todas
    python tools/generar_musica.py --solo partida

Salida: assets/audio/<pista>.mp3. Si falta una, el juego simplemente no la toca.
Para cambiar el estilo, edita PISTAS.
"""
import json, os, sys, urllib.request, urllib.error

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(RAIZ, 'assets', 'audio')

PISTAS = {
    # Pantallas de inicio y sala de espera
    'menu': {
        'ms': 60000,
        'prompt': ('Instrumental spaghetti western theme for a board game main menu. Lonely whistled melody, '
                   'reverb-drenched twangy electric guitar, acoustic guitar strumming, distant trumpet, soft '
                   'tambourine. Mysterious and adventurous, desert at sunset. Starts and ends softly so it loops '
                   'seamlessly. No vocals.'),
    },
    # Durante la partida: más discreta, para no tapar las voces
    'partida': {
        'ms': 150000,
        'prompt': ('Calm instrumental western background music for a card game. Fingerpicked acoustic guitar, '
                   'gentle harmonica, soft upright bass, light brushed snare, occasional twangy guitar accents. '
                   'Relaxed but slightly tense, saloon at dusk. Steady medium-slow tempo, no big climaxes, '
                   'no sudden loud parts. Starts and ends softly so it loops seamlessly. No vocals.'),
    },
}


def main():
    for f in (sys.stdout, sys.stderr):
        if hasattr(f, 'reconfigure'):
            f.reconfigure(errors='replace')
    clave = os.environ.get('ELEVENLABS_API_KEY')
    if not clave:
        sys.exit('Falta ELEVENLABS_API_KEY.')
    forzar = '--forzar' in sys.argv
    solo = set(sys.argv[sys.argv.index('--solo') + 1].split(',')) if '--solo' in sys.argv else None
    os.makedirs(SALIDA, exist_ok=True)
    for nombre, p in PISTAS.items():
        if solo and nombre not in solo:
            continue
        destino = os.path.join(SALIDA, nombre + '.mp3')
        if os.path.exists(destino) and not forzar:
            print(f'  ya existe {nombre}')
            continue
        cuerpo = json.dumps({'prompt': p['prompt'], 'music_length_ms': p['ms'],
                             'model_id': 'music_v1', 'force_instrumental': True}).encode('utf-8')
        req = urllib.request.Request('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128',
                                     data=cuerpo, method='POST',
                                     headers={'xi-api-key': clave, 'Content-Type': 'application/json',
                                              'Accept': 'audio/mpeg'})
        print(f'  generando {nombre} ({p["ms"] // 1000} s)...', flush=True)
        try:
            with urllib.request.urlopen(req, timeout=600) as r:
                datos = r.read()
            with open(destino, 'wb') as out:
                out.write(datos)
            print(f'  ok  {nombre}: {len(datos) // 1024} KB')
        except urllib.error.HTTPError as err:
            print(f'  ERROR {nombre}: HTTP {err.code} {err.read()[:300]!r}')
            if err.code in (401, 403):
                sys.exit('Clave o permisos incorrectos (la API de música puede requerir plan de pago).')
        except Exception as err:
            print(f'  ERROR {nombre}: {err}')


if __name__ == '__main__':
    main()
