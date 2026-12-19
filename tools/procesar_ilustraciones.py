"""Prepara las ilustraciones para el juego: recorte cuadrado centrado y 256x256 px.

Uso (en la carpeta del juego):
    python tools/procesar_ilustraciones.py <carpeta_originales>

Coge de la carpeta los PNG/JPG/WEBP cuyo nombre sea uno de los de assets/LEEME.txt
(pers_tuerto.png, carta_disparo.jpg, dorso.png...) y los guarda en assets/img/ como PNG.
Necesita Pillow:  pip install pillow
"""
import json, os, sys
from PIL import Image

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALIDA = os.path.join(RAIZ, 'assets', 'img')
PERS = 'tuerto crupier calamidad forastero chuy jordan kit suertudo pablo pedro rosa sid maton susana buitre willy'.split()
CARTAS = ('disparo esquiva cerveza saloon diligencia tren emporio panico desarme duelo indios ametralladora carcel '
          'dinamita barril mira mustang volcanica schofield remington carabina winchester').split()
VALIDOS = {f'pers_{p}' for p in PERS} | {f'carta_{c}' for c in CARTAS} | {'dorso'}
LADO = 256


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    origen = sys.argv[1]
    os.makedirs(SALIDA, exist_ok=True)
    hechos, ignorados = [], []
    for f in sorted(os.listdir(origen)):
        base, ext = os.path.splitext(f)
        if ext.lower() not in ('.png', '.jpg', '.jpeg', '.webp'):
            continue
        if base not in VALIDOS:
            ignorados.append(f)
            continue
        im = Image.open(os.path.join(origen, f)).convert('RGB')
        w, h = im.size
        lado = min(w, h)
        im = im.crop(((w - lado) // 2, (h - lado) // 2, (w + lado) // 2, (h + lado) // 2))
        im = im.resize((LADO, LADO), Image.LANCZOS)
        im.save(os.path.join(SALIDA, base + '.png'), optimize=True)
        hechos.append(base)
    presentes = sorted(os.path.splitext(x)[0] for x in os.listdir(SALIDA) if x.endswith('.png') and os.path.splitext(x)[0] in VALIDOS)
    with open(os.path.join(SALIDA, 'lista.json'), 'w', encoding='utf-8') as fl:
        json.dump(presentes, fl)  # el juego solo pide las que existen
    faltan = sorted(VALIDOS - set(presentes))
    print(f'Procesadas: {len(hechos)}  ->  {SALIDA}')
    if ignorados:
        print('Ignoradas (nombre no reconocido):', ', '.join(ignorados))
    print(f'Faltan {len(faltan)}:', ', '.join(faltan) if faltan else 'ninguna')


if __name__ == '__main__':
    main()
