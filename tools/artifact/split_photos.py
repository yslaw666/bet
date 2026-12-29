#!/usr/bin/env python3
# Sort les photos (data: URI) de data/football.js vers plusieurs petits fichiers data/fph-N.js (≤ 120 chacun),
# chargés juste après data/football.js : un fichier avec des centaines d'images intégrées ne peut pas être
# relu pour le partage de l'artifact.
import json, os, re
OUT = os.environ.get('OUT', '/home/user/art')
var = 'footballData'
s = open(f'{OUT}/data/football.js').read()
i = s.index(f'App.{var}=') + len(f'App.{var}=')
pre, j = s[:i], json.loads(s[i:].rstrip().rstrip(';'))
rows = []
for tid, x in j['scorers'].items():
    for k, p in enumerate(x['list']):
        u = p.get('photo')
        if u and u.startswith('data:'):
            rows.append([tid, k, u]); del p['photo']
open(f'{OUT}/data/football.js', 'w').write(pre + json.dumps(j, separators=(',', ':'), ensure_ascii=False) + ';\n')
N = 120
files = []
for n in range(0, len(rows), N):
    name = f'data/fph-{n // N + 1}.js'
    body = json.dumps(rows[n:n + N], separators=(',', ':'))
    open(f'{OUT}/{name}', 'w').write(
        '// Photos des buteurs (copie artifact), ajoutées aux données foot après leur chargement.\n'
        '(function(){var S=window.App&&App.footballData&&App.footballData.scorers;if(!S)return;'
        + body + '.forEach(function(a){var x=S[a[0]];if(x&&x.list[a[1]])x.list[a[1]].photo=a[2];});})();\n')
    files.append(name)
h = open(f'{OUT}/index.html').read()
tag = '<script src="data/football.js"></script>\n'
assert tag in h
h = h.replace(tag, tag + ''.join(f'<script src="{f}"></script>\n' for f in files))
open(f'{OUT}/index.html', 'w').write(h)
print(len(rows), 'photos ->', files, 'data URIs left in football.js:', open(f'{OUT}/data/football.js').read().count('data:image'))
