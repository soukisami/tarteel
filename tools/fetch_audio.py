#!/usr/bin/env python3
"""يجلب توقيتات الآيات من mp3quran.net ويكتبها في js/data-audio.js
ويمكنه تنزيل ملفات mp3 إلى audio/<القارئ>/ لتعمل المنصة بلا إنترنت.
ويضيف في أول القائمة قرّاء يوتيوب من tools/recitations.json (يصنعه tools/align_recitation.py)،
وملفاتهم في assets/recitations/ داخل المستودع. أول قارئ في القائمة هو القارئ الافتراضي.

الاستعمال:
    python3 tools/fetch_audio.py               # التوقيتات فقط
    python3 tools/fetch_audio.py --download    # التوقيتات + ملفات الصوت
"""
import json, os, re, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = 'https://www.mp3quran.net/api/v3/ayat_timing?surah={n}&read={read}'
UA = {'User-Agent': 'Mozilla/5.0 (tarteel-local)'}

# القرّاء برواية قالون الذين لهم توقيتات آيات في mp3quran.net
RECITERS = [
    {'id': 'tarabulsi', 'read': 199, 'name': 'أحمد خضر الطرابلسي', 'base': 'https://cdn.mp3quran.net/audio/ahmad-tarabulsi/r1/'},
    {'id': 'husary', 'read': 270, 'name': 'محمود خليل الحصري', 'base': 'https://cdn.mp3quran.net/audio/mahmoud-husary/r5/'},
    {'id': 'hudhaifi', 'read': 75, 'name': 'علي الحذيفي', 'base': 'https://cdn.mp3quran.net/audio/ali-hudhaifi/r2/'},
]


def surah_numbers():
    src = open(os.path.join(ROOT, 'js', 'data-surahs.js'), encoding='utf-8').read()
    body = src.split('window.UPCOMING')[0]
    nums = [int(x) for x in re.findall(r'\bn:\s*(\d+)', body)]
    counts = [len(re.findall(r"^\s*'", block, re.M)) for block in re.split(r'\bn:\s*\d+', body)[1:]]
    return dict(zip(nums, counts))


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def main():
    download = '--download' in sys.argv
    surahs = surah_numbers()
    out = []
    for rc in RECITERS:
        timing = {}
        for n, count in surahs.items():
            rows = json.loads(get(API.format(n=n, read=rc['read'])))
            rows = [r for r in rows if r['ayah'] > 0]
            if len(rows) != count:
                print(f'تحذير: {rc["name"]} سورة {n}: {len(rows)} توقيت مقابل {count} آية', file=sys.stderr)
            timing[n] = [[r['start_time'], r['end_time']] for r in rows]
            if download:
                d = os.path.join(ROOT, 'audio', rc['id'])
                os.makedirs(d, exist_ok=True)
                f = os.path.join(d, f'{n:03d}.mp3')
                if not os.path.exists(f):
                    open(f, 'wb').write(get(f'{rc["base"]}{n:03d}.mp3'))
                    print('نُزّل', f)
        out.append({'id': rc['id'], 'name': rc['name'], 'rewaya': 'قالون عن نافع',
                    'source': 'mp3quran.net', 'base': rc['base'], 'local': f'audio/{rc["id"]}/', 'timing': timing})
        print('تم:', rc['name'])

    # قرّاء يوتيوب: توقيتاتهم مستخرجة بالمحاذاة الآلية وملفاتهم مرفوعة مع الموقع
    yt = os.path.join(ROOT, 'tools', 'recitations.json')
    if os.path.exists(yt):
        extra = []
        for rc in json.load(open(yt, encoding='utf-8')):
            missing = [n for n in surahs if str(n) not in rc['timing']]
            if missing:
                print(f'تحذير: {rc["name"]} بلا توقيت للسور {missing}', file=sys.stderr)
            path = f'assets/recitations/{rc["id"]}/'
            extra.append({'id': rc['id'], 'name': rc['name'], 'rewaya': 'قالون عن نافع', 'source': rc['source'],
                          'aligned': True, 'playlist': rc['playlist'], 'base': path, 'local': path,
                          'timing': {n: rc['timing'][str(n)] for n in surahs if str(n) in rc['timing']}})
        out = extra + out

    js = ('/* مُولَّد بواسطة tools/fetch_audio.py — لا تعدّله يدويًا.\n'
          ' * timing[رقم السورة] = [[بداية الآية, نهايتها], ...] بالمللي ثانية داخل ملف السورة.\n'
          ' * ما قبل بداية الآية الأولى = الاستعاذة/البسملة.\n'
          ' * aligned: توقيت مستخرج بالمحاذاة الآلية (tools/align_recitation.py) لا منشور من المصدر. */\n'
          'window.RECITERS = ' + json.dumps(out, ensure_ascii=False, indent=1) + ';\n')
    open(os.path.join(ROOT, 'js', 'data-audio.js'), 'w', encoding='utf-8').write(js)
    print('كُتب js/data-audio.js')


if __name__ == '__main__':
    main()
