#!/usr/bin/env python3
# Construit la copie du site pour l'artifact Claude (dossier /home/user/art) :
# code du dépôt + données live, avec les images rendues locales (l'artifact bloque les images externes).
#  - logos, drapeaux, photos de joueurs de tennis -> fichiers i/<hash>.webp
#  - photos des buteurs (6 meilleurs par équipe) -> data: URI dans les données, les autres retirées
import json, os, re, io, sys, shutil, hashlib, base64, subprocess
from PIL import Image

S = os.environ.get('WORK', '/tmp/artwork')
SRC = S + '/art2/data'           # données live téléchargées
REPO = os.environ.get('REPO', os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')))
OUT = os.environ.get('OUT', '/home/user/art')
CACHE = S + '/rimg'
os.makedirs(CACHE, exist_ok=True)

shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(OUT + '/i'); os.makedirs(OUT + '/data')
for d in ['css', 'fonts']:
    shutil.copytree(f'{REPO}/{d}', f'{OUT}/{d}')
shutil.copytree(f'{REPO}/js', f'{OUT}/js')
shutil.copy(f'{REPO}/index.html', OUT)

def fetch(url):
    f = os.path.join(CACHE, hashlib.md5(url.encode()).hexdigest())
    if not os.path.exists(f):
        r = subprocess.run(['curl', '-sfL', '-m', '20', '-o', f, url])
        if r.returncode != 0: open(f, 'wb').close()
    return f if os.path.getsize(f) >= 200 else None

def thumb(url, size, q):
    f = fetch(url)
    if not f: return None
    try:
        im = Image.open(f).convert('RGBA'); im.thumbnail((size, size))
        b = io.BytesIO(); im.save(b, 'WEBP', quality=q); return b.getvalue()
    except Exception:
        return None

names = {}
def local(url, size=96):
    if not isinstance(url, str) or not url.startswith('http'): return url
    if url in names: return names[url]
    data = thumb(url, size, 80)
    if not data: names[url] = None; return None
    name = f'i/{sum(1 for v in names.values() if v) + 1}.webp'   # noms courts et suivis : 1.webp, 2.webp…
    open(f'{OUT}/{name}', 'wb').write(data)
    names[url] = name
    return name

def inline(url):
    data = thumb(url, 64, 70)
    return 'data:image/webp;base64,' + base64.b64encode(data).decode() if data else None

INLINE = False   # volley : logos intégrés aux données (l'artifact est limité à 512 fichiers)
def walk(o):
    if isinstance(o, dict):
        for k, v in list(o.items()):
            if k in ('crest', 'emblem', 'flag') and isinstance(v, str) and v.startswith('http'):
                o[k] = inline(v) if INLINE else local(v, 64 if k == 'flag' else 96)
            else:
                walk(v)
    elif isinstance(o, list):
        for x in o: walk(x)

stats = {}
for f, var, key in [('football', 'footballData', 'g'), ('rugby', 'rugbyData', 't'), ('tennis', 'tennisData', None), ('basket', 'basketData', None), ('volley', 'volleyData', None), ('hockey', 'hockeyData', None)]:
    if not os.path.exists(f'{SRC}/{f}.js'): continue
    s = open(f'{SRC}/{f}.js').read()
    i = s.index(f'App.{var}=') + len(f'App.{var}=')
    pre, j = s[:i], json.loads(s[i:].rstrip().rstrip(';'))
    for k in ('photos', 'logoFix'):
        j.pop(k, None)
    INLINE = f in ('volley', 'hockey')
    walk(j)
    n = 0
    if key and j.get('scorers'):
        for x in j['scorers'].values():
            top = sorted(x['list'], key=lambda p: -(p.get(key) or 0))[:6]
            keep = {id(p) for p in top}
            for p in x['list']:
                u = p.pop('photo', None)
                if u and id(p) in keep and (p.get(key) or 0) > 0:
                    d = inline(u)
                    if d: p['photo'] = d; n += 1
    out = pre + json.dumps(j, separators=(',', ':'), ensure_ascii=False) + ';\n'
    left = re.findall(r'"(\w+)":"https?://[^"]+\.(?:png|jpe?g|webp|svg)[^"]*"', out)
    open(f'{OUT}/data/{f}.js', 'w').write(out)
    stats[f] = dict(size=len(out) // 1024, photos=n, remote_images_left=len(left))

print(json.dumps(stats))
print('images', sum(1 for v in names.values() if v), 'failed', sum(1 for v in names.values() if not v))
