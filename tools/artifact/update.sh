#!/usr/bin/env bash
# Reconstruit la copie du site pour l'artifact Claude à partir du code du dépôt et des données en ligne.
# Résultat : OUT (défaut /home/user/art) + WORK/publish.json (fichiers changés à envoyer, d'après WORK/served.json si présent).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd)
export WORK=${WORK:-/tmp/artwork} OUT=${OUT:-/home/user/art} REPO PORT=${PORT:-8765}
SITE=${SITE:-https://yslaw666.github.io/bet}
mkdir -p "$WORK/art2/data" "$REPO/data"
export NODE_USE_ENV_PROXY=1
# 1. Données en ligne du jour (dans WORK pour l'artifact, et dans le dépôt local pour relever les photos NHL/NBA).
for s in football rugby basket hockey tennis; do
  node --no-warnings -e "fetch('$SITE/data/$s.js?v='+Date.now()).then(r=>{if(!r.ok)throw new Error(r.status);return r.text()}).then(t=>{const fs=require('fs');fs.writeFileSync('$WORK/art2/data/$s.js',t);fs.writeFileSync('$REPO/data/$s.js',t);console.log('$s',t.length)})"
done
# 2. Photos NHL/NBA affichées sur le site (le site local doit tourner sur PORT).
SRV=
if ! curl -fsS -o /dev/null "http://localhost:$PORT/index.html"; then
  setsid python3 -m http.server "$PORT" --directory "$REPO" </dev/null >/dev/null 2>&1 & SRV=$!
  trap '[ -n "$SRV" ] && kill "$SRV" 2>/dev/null' EXIT; sleep 1
fi
(cd "$WORK" && node --no-warnings "$HERE/collect_faces.js") || echo "photos NHL/NBA : relevé raté, on garde l'ancien" >&2
# 3. Construction.
python3 "$HERE/build_art.py" | tail -1
python3 "$HERE/split_photos.py" | tail -1
rm -f "$OUT"/fonts/sora-*.woff2
cat "$REPO/js/livescores.js" "$REPO/js/lineups.js" > "$OUT/js/livescores.js"; rm -f "$OUT/js/lineups.js"; sed -i '/js\/lineups\.js/d' "$OUT/index.html"
(cd "$WORK" && python3 "$HERE/add_faces.py")
echo "fichiers : $(find "$OUT" -type f | wc -l) (limite 512)"
# 4. Liste des fichiers changés par rapport à la version servie (WORK/served.json = réponse de list_files).
python3 - <<'PY'
import json, hashlib, os
W, O = os.environ['WORK'], os.environ['OUT']
remote = {}
try: remote = {f['path']: f.get('sha256') for f in json.load(open(W + '/served.json'))['files']}
except Exception: pass
local = {}
for root, _, fs in os.walk(O):
    for f in fs:
        p = os.path.relpath(os.path.join(root, f), O); local[p] = hashlib.sha256(open(os.path.join(O, p), 'rb').read()).hexdigest()
ch = sorted(p for p in local if remote.get(p) != local[p])
json.dump([{'as': p, 'path': os.path.join(O, p)} for p in ch], open(W + '/publish.json', 'w'))
json.dump(sorted(p for p in remote if p not in local), open(W + '/remove.json', 'w'))
print(f'à envoyer : {len(ch)} fichiers, à retirer : {len([p for p in remote if p not in local])}')
PY
