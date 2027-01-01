#!/usr/bin/env python3
"""يتحقق أن نص السور كلها في js/data-surahs.js هو نص المصدر بضبط مصحف قالون حرفًا بحرف (tools/build_surahs.py)،
وأن خط المصحف يرسم كل علامة فيه (إن وُجد fonttools)، وأن ملفات الواجهة خالية من ضبط حفص."""
import json, os, re, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from build_surahs import fetch, qalun_aya  # noqa: E402

bad = []
surahs = json.loads(subprocess.run(['node', '-e', f"global.window={{}};require({json.dumps(ROOT + '/js/data-surahs.js')});console.log(JSON.stringify(window.SURAHS))"],
                                   capture_output=True, text=True, check=True).stdout)
plain = lambda a: re.sub(r'\{[a-z+]+:([^}|]*)(?:\|[^}]*)?\}', r'\1', a)
q = fetch('qaloon')
words = 0
for s in surahs:
    want = [qalun_aya(r['aya_text']) for r in q if r['sura_no'] == s['n']]
    if len(want) != len(s['ayat']): bad.append(f"{s['name']}: عدد الآيات {len(s['ayat'])} والمصدر {len(want)}")
    for i, (w, a) in enumerate(zip(want, s['ayat'])):
        words += len(w.split())
        if plain(a) != w: bad.append(f"{s['name']} {i + 1}: {plain(a)} ≠ {w}")
if sorted(s['n'] for s in surahs) != list(range(78, 115)): bad.append('السور ليست جزء عمّ كاملًا')

HAFS = re.compile('ٱ|أَرَءَيْتَ|أَءِنَّا|ءَأَنتُمْ|آ أ')   # همزة وصل حفص، وتحقيق المسهَّل، ومدّ المنفصل
for f in ('js/data-surahs.js', 'js/data-rules.js', 'js/app.js', 'js/board.js', 'js/account.js', 'index.html'):
    for i, l in enumerate(open(os.path.join(ROOT, f), encoding='utf-8'), 1):
        if HAFS.search(l) and 'const norm' not in l: bad.append(f'{f}:{i} ضبط حفص: {HAFS.search(l).group()}')

try:
    from fontTools.ttLib import TTFont
    cmap = TTFont(os.path.join(ROOT, 'fonts', 'AmiriQuranQalun.woff2')).getBestCmap()
    miss = {c for s in surahs for a in s['ayat'] for c in plain(a) if ord(c) not in cmap}
    if miss: bad.append('حروف لا يرسمها الخط: ' + ' '.join(f'U+{ord(c):04X}' for c in miss))
except ImportError:
    print('(لم يُفحص الخط: pip install fonttools brotli)')
print('\n'.join(bad) if bad else f'✓ النص مطابق: {len(surahs)} سورة، {words} كلمة')
sys.exit(bool(bad))
