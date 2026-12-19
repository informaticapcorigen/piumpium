"""Genera todas las frases de voces.json como mp3 con ElevenLabs, de una sola vez.

Uso (PowerShell, en la carpeta del juego):
    $env:ELEVENLABS_API_KEY = "tu_clave"     # la escribes tú; no se guarda en ningún archivo
    python tools/generar_voces.py

Opciones:
    --forzar        vuelve a generar aunque el archivo ya exista
    --solo a,b,c    genera solo esos ids (ej.: --solo disparo,duelo)

Voces (ids de tu cuenta). Para cambiarlas, edita VOCES o usa las variables
ELEVENLABS_VOICE_NARRADOR / ELEVENLABS_VOICE_FORAJIDO.
Salida: assets/voces/<id>.mp3 (si falta alguno, el juego simplemente no lo dice).
"""
import json, os, sys, time, urllib.request, urllib.error

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(RAIZ, 'assets', 'voces')
MODELO = 'eleven_multilingual_v2'
VOCES = {
    'narrador': os.environ.get('ELEVENLABS_VOICE_NARRADOR') or 'NDeNvFOosDh4L0JoDYIq',  # José Borda - Deep
    'forajido': os.environ.get('ELEVENLABS_VOICE_FORAJIDO') or 'AjZFV4TZ5UAcSjOeHsEB',  # Ladrón. Burlón
    'pistolera': os.environ.get('ELEVENLABS_VOICE_PISTOLERA') or '9IHug8Bl51zNAM8JEBJI',  # Fuensanta - Raspy and Mischievous
    'andaluz': 'lm7D7KPRpb5IIUifF2AT',    # Moises - An Andalusian with flair (Don Rancho)
    'andaluza': 'CjOCsyCT9sOSirmoojJt',   # Carioca - Expressive Comical (Lola Bolsillos)
}
AJUSTES = {
    'narrador': {'stability': 0.5, 'similarity_boost': 0.8, 'style': 0.3, 'use_speaker_boost': True},
    'forajido': {'stability': 0.3, 'similarity_boost': 0.75, 'style': 0.5, 'use_speaker_boost': True},
    'pistolera': {'stability': 0.35, 'similarity_boost': 0.75, 'style': 0.5, 'use_speaker_boost': True},
    'andaluz': {'stability': 0.35, 'similarity_boost': 0.8, 'style': 0.5, 'use_speaker_boost': True},
    'andaluza': {'stability': 0.35, 'similarity_boost': 0.8, 'style': 0.5, 'use_speaker_boost': True},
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
    with open(os.path.join(RAIZ, 'voces.json'), encoding='utf-8') as f:
        frases = json.load(f)
    os.makedirs(SALIDA, exist_ok=True)
    hechas = saltadas = fallos = 0
    for id_, e in frases.items():
        if solo and id_ not in solo:
            continue
        destino = os.path.join(SALIDA, id_ + '.mp3')
        if os.path.exists(destino) and not forzar:
            saltadas += 1
            continue
        url = f"https://api.elevenlabs.io/v1/text-to-speech/{VOCES[e['voz']]}?output_format=mp3_44100_128"
        cuerpo = json.dumps({'text': e['texto'], 'model_id': MODELO, 'voice_settings': AJUSTES[e['voz']]}).encode('utf-8')
        req = urllib.request.Request(url, data=cuerpo, method='POST',
                                     headers={'xi-api-key': clave, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r, open(destino, 'wb') as out:
                out.write(r.read())
            hechas += 1
            print(f"  ok  {id_:15} {e['texto']}")
        except urllib.error.HTTPError as err:
            fallos += 1
            print(f'  ERROR {id_}: HTTP {err.code} {err.read()[:200]!r}')
            if err.code in (401, 403):
                sys.exit('Clave o permisos incorrectos.')
        except Exception as err:
            fallos += 1
            print(f'  ERROR {id_}: {err}')
        time.sleep(0.3)
    print(f'\nHecho: {hechas} generadas, {saltadas} ya existían, {fallos} con error. Carpeta: {SALIDA}')


if __name__ == '__main__':
    main()
