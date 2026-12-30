#!/usr/bin/env python3
"""يتحقق من بيانات التلاوة: عدد التوقيتات = عدد الآيات، التوقيتات متزايدة، والملفات المحلية كاملة (يتطلب ffprobe)."""
# ملاحظة: نهاية الآية الأخيرة قد تتجاوز طول الملف بأجزاء من الثانية؛ مقبول لأن المشغّل يعالج حدث نهاية الملف.
import json, os, re, subprocess, shutil
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
recs = json.loads(re.search(r'window\.RECITERS = (.*);\s*$', open(f'{ROOT}/js/data-audio.js', encoding='utf-8').read(), re.S).group(1))
src = open(f'{ROOT}/js/data-surahs.js', encoding='utf-8').read().split('window.UPCOMING')[0]
counts = dict(zip(map(int, re.findall(r'\bn:\s*(\d+)', src)), [len(re.findall(r"^\s*'", b, re.M)) for b in re.split(r'\bn:\s*\d+', src)[1:]]))
bad = 0
for r in recs:
    for n, cnt in counts.items():
        tm = r['timing'][str(n)]
        errs = []
        if len(tm) != cnt: errs.append(f'{len(tm)} توقيت / {cnt} آية')
        if any(a >= b for a, b in tm) or any(tm[i][1] > tm[i + 1][0] + 5 for i in range(len(tm) - 1)): errs.append('توقيت غير متزايد')
        f = f"{ROOT}/{r['local']}{n:03d}.mp3"
        if os.path.exists(f) and shutil.which('ffprobe'):
            d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]))
            if d * 1000 < tm[-1][1] - 500: errs.append(f'الملف أقصر ({d:.1f}ث) من آخر توقيت')
        bad += bool(errs)
        print(('✗' if errs else '✓'), r['name'], n, '؛ '.join(errs))
print('النتيجة:', 'سليمة' if not bad else f'{bad} مشكلة')
