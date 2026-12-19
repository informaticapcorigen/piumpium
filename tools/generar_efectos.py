"""Genera los efectos de sonido de efectos.json con ElevenLabs (Sound Effects).

Uso (PowerShell, en la carpeta del juego):
    $env:ELEVENLABS_API_KEY = "tu_clave"     # la escribes tú; no se guarda en ningún archivo
    python tools/generar_efectos.py

Opciones:
    --forzar        vuelve a generar aunque el archivo ya exista
    --solo a,b,c    genera solo esos ids

Salida: assets/sfx/<id>.mp3 (si falta alguno, el juego usa el sonido sintetizado de siempre).
"""
import json, os, sys, time, urllib.request, urllib.error

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(RAIZ, 'assets', 'sfx')


def main():
    for f in (sys.stdout, sys.stderr):
        if hasattr(f, 'reconfigure'):
            f.reconfigure(errors='replace')
    clave = os.environ.get('ELEVENLABS_API_KEY')
    if not clave:
        sys.exit('Falta ELEVENLABS_API_KEY.')
    forzar = '--forzar' in sys.argv
    solo = set(sys.argv[sys.argv.index('--solo') + 1].split(',')) if '--solo' in sys.argv else None
    with open(os.path.join(RAIZ, 'efectos.json'), encoding='utf-8') as f:
        efectos = json.load(f)
    os.makedirs(SALIDA, exist_ok=True)
    hechas = saltadas = fallos = 0
    for id_, e in efectos.items():
        if solo and id_ not in solo:
            continue
        destino = os.path.join(SALIDA, id_ + '.mp3')
        if os.path.exists(destino) and not forzar:
            saltadas += 1
            continue
        cuerpo = json.dumps({'text': e['texto'], 'duration_seconds': e['dur'], 'prompt_influence': 0.5}).encode('utf-8')
        req = urllib.request.Request('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', data=cuerpo, method='POST',
                                     headers={'xi-api-key': clave, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'})
        try:
            with urllib.request.urlopen(req, timeout=90) as r, open(destino, 'wb') as out:
                out.write(r.read())
            hechas += 1
            print(f"  ok  {id_:12} {e['dur']}s")
        except urllib.error.HTTPError as err:
            fallos += 1
            print(f'  ERROR {id_}: HTTP {err.code} {err.read()[:200]!r}')
            if err.code in (401, 403):
                sys.exit('Clave o permisos incorrectos.')
        except Exception as err:
            fallos += 1
            print(f'  ERROR {id_}: {err}')
        time.sleep(0.3)
    print(f'\nHecho: {hechas} generados, {saltadas} ya existían, {fallos} con error. Carpeta: {SALIDA}')


if __name__ == '__main__':
    main()
