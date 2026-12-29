import json, os, re, io, base64, urllib.request, concurrent.futures as cf
from PIL import Image
F = json.load(open(os.path.join(os.environ.get('WORK', '/tmp/artwork'), 'faces.json')))
def get(u):
    try:
        req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'})
        im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=20).read())).convert('RGBA')
        w, h = im.size; s = min(w, h); im = im.crop(((w - s) // 2, 0, (w - s) // 2 + s, s)).resize((112, 112), Image.LANCZOS)
        b = io.BytesIO(); im.save(b, 'WEBP', quality=72); return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()
    except Exception as e: return None
for sp, var, f in [('hockey', 'facesNhl', 'hockey'), ('basket', 'facesNba', 'basket')]:
    urls = F[sp]
    with cf.ThreadPoolExecutor(12) as ex: res = dict(zip(urls, ex.map(get, urls)))
    m = {re.search(r'/(\d+)\.png', u).group(1): d for u, d in res.items() if d}
    p = os.path.join(os.environ.get('OUT', '/home/user/art'), 'data', f + '.js'); s = open(p).read()
    s = re.sub(r'\nApp\.' + var + r'=.*$', '', s, flags=re.S).rstrip('\n') + '\nApp.' + var + '=' + json.dumps(m, separators=(',', ':')) + ';\n'
    open(p, 'w').write(s)
    print(sp, len(m), '/', len(urls), 'photos', len(s) // 1024, 'Ko')
