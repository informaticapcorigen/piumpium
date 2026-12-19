"""Convierte los dibujos de Canva de las animaciones en sprites con fondo transparente.

Uso:  python tools/procesar_fx.py [carpeta_originales]
      (por defecto ../forajidos-del-oeste_originales/fx)

Cada <nombre>.png (dibujo sobre fondo blanco) pasa a assets/img/fx_<nombre>.png:
  - el blanco conectado con los bordes se vuelve transparente (también los huecos
    entre barrotes), con el borde suavizado;
  - se recorta al dibujo y se reduce a 192 px como mucho;
  - se añade fx_<nombre> a assets/img/lista.json para que el juego lo use.
"""
import json, os, sys
from collections import deque
from PIL import Image, ImageFilter

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIG = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(RAIZ), 'forajidos-del-oeste_originales', 'fx')
DEST = os.path.join(RAIZ, 'assets', 'img')
LISTA = os.path.join(DEST, 'lista.json')
MAX = 192


def es_fondo(p, umbral=232):
    r, g, b = p[:3]
    return r >= umbral and g >= umbral and b >= umbral and max(r, g, b) - min(r, g, b) < 22


def quitar_fondo(im):
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    visto = bytearray(w * h)
    cola = deque()
    for x in range(w):
        cola.append((x, 0)); cola.append((x, h - 1))
    for y in range(h):
        cola.append((0, y)); cola.append((w - 1, y))
    while cola:
        x, y = cola.popleft()
        i = y * w + x
        if visto[i]:
            continue
        visto[i] = 1
        if not es_fondo(px[x, y]):
            continue
        px[x, y] = (255, 255, 255, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visto[ny * w + nx]:
                cola.append((nx, ny))
    # Borde suave: el alfa se difumina un poco
    a = im.getchannel('A').filter(ImageFilter.GaussianBlur(0.8))
    im.putalpha(a)
    return im


def main():
    lista = json.load(open(LISTA, encoding='utf-8')) if os.path.exists(LISTA) else []
    hechos = []
    for f in sorted(os.listdir(ORIG)):
        if not f.lower().endswith('.png'):
            continue
        nombre = os.path.splitext(f)[0]
        im = quitar_fondo(Image.open(os.path.join(ORIG, f)))
        caja = im.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox()
        if caja:
            im = im.crop(caja)
        im.thumbnail((MAX, MAX), Image.LANCZOS)
        clave = 'fx_' + nombre
        im.save(os.path.join(DEST, clave + '.png'), optimize=True)
        if clave not in lista:
            lista.append(clave)
        hechos.append(f'{clave} {im.size[0]}x{im.size[1]}')
    json.dump(lista, open(LISTA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\n'.join(hechos) or 'Nada que procesar')


if __name__ == '__main__':
    main()
