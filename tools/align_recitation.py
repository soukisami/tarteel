#!/usr/bin/env python3
"""يستخرج توقيتات الآيات لتلاوات ليست في mp3quran.net (تسجيلات يوتيوب) بالمحاذاة الآلية مع نص قالون.

الطريقة: نموذج MMS للمحاذاة القسرية (torchaudio) يطابق حروف كل كلمة من نص js/data-surahs.js
مع الصوت، فتُعرف بداية كل آية ونهايتها. التسجيل قد يكون سورة في ملف (رامي الذويبي)
أو حزبًا كاملًا في ملف (أحمد صالح رجب) فيُقطَّع إلى سور.

المخرجات:
  assets/recitations/<القارئ>/NNN.mp3   ملف لكل سورة (يُرفع مع الموقع)
  tools/recitations.json                 التوقيتات؛ يدمجها tools/fetch_audio.py في js/data-audio.js

المتطلبات (بيئة منفصلة لأن torch كبير):
    python3 -m venv ~/.cache/tarteel-align
    ~/.cache/tarteel-align/bin/pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
    ~/.cache/tarteel-align/bin/pip install uroman numpy
    yt-dlp و ffmpeg

الاستعمال:
    ~/.cache/tarteel-align/bin/python tools/align_recitation.py [--only <القارئ>] [--report]
ثم: python3 tools/fetch_audio.py
"""
import json, os, re, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, 'tools', '.cache', 'recitations')
OUT_JSON = os.path.join(ROOT, 'tools', 'recitations.json')
SR = 16000

# القرّاء من يوتيوب. videos: {رقم السورة: معرّف الفيديو} أو hizb: [[معرّف الفيديو, [السور بالترتيب]], ...]
RECITERS = [
    {'id': 'rajab', 'name': 'أحمد صالح رجب',
     'source': 'يوتيوب، قناة «القارئ الليبي»',
     'playlist': 'https://www.youtube.com/playlist?list=PLA4BUi7UK4yqrv4o1DCKY9UsyHWpK8ZFM',
     'hizb': [['AYURDavd1cw', list(range(78, 87))], ['6UxTePCgtHw', list(range(87, 115))]]},
    {'id': 'dhuwaibi', 'name': 'رامي الذويبي',
     'source': 'يوتيوب، قناة «أهل الإيمان»',
     'playlist': 'https://www.youtube.com/playlist?list=PL-Y_NHJDK2qWDU7979qFn3ecyimuwzhz_',
     'videos': dict(zip(range(78, 115), '''GPG518hB9RM DvDbck6uEgo 7vippgTnHto VPqQkCYbphw OBcwv0lVJw4 KpLwDp5KmOQ
        0hBYw1jGPSg IS9FaPs4GqM X9BdGDfeb1I eeoYpd2tF2w 4Z1kp5G_l28 TTrPhvN46_w z4vEjlFAntM FgGm-K-v824 xnV1GBZ4hEY
        nyRh3osZvR8 GOnffwOuer0 h0gW0koSes8 f0kf7ivdDKc KxQIz6_Vw6c 3xD0k6EFNxY mY9dD7DEbmU RtTpl4NqCqk 8S6uU9ibeRc
        rzE_Wxjt2vs DEnKi_DY7lo dsdoZslJJdE CrtR90Wg87A aHB3ryVonPw w_OYqmK4iFQ m6dJtEdM0AM ZPTKBpcp9cg vf3Wxfmxc1E
        XOsBFaKBWfo QidBvCBHeaQ 2BBZv1qQl0E 3b5TIoUwzZA'''.split()))},
]
BASMALA = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ'


def plain_marks(t):
    """ضبط مصحف قالون (نقطة الوصل، التنوين المتتابع، ميم الإقلاب) بعلامات يعرفها uroman."""
    t = re.sub('ا[\u064e-\u0650][\u06ec\u06ea]', 'ٱ', t)
    for a, b in (('\u064e\u06e2', '\u064b'), ('\u064f\u06e2', '\u064c'), ('\u0650\u06ed', '\u064d'),
                 ('\u08f0', '\u064b'), ('\u08f1', '\u064c'), ('\u08f2', '\u064d'), ('\u06e0', ''), ('\u06ec', ''), ('\u06df', '')):
        t = t.replace(a, b)
    return t


def surah_texts():
    src = open(os.path.join(ROOT, 'js', 'data-surahs.js'), encoding='utf-8').read().split('window.UPCOMING')[0]
    out = {}
    for block in re.split(r'\n  \{\n', src)[1:]:
        n = int(re.search(r'\bn:\s*(\d+)', block).group(1))
        ayat = re.findall(r"^\s*'(.*)',\s*$", block.split('ayat:')[1], re.M)
        out[n] = [plain_marks(re.sub(r'\{[^:}]+:([^|}]*)(?:\|[^}]*)?\}', r'\1', a)) for a in ayat]
    return out


def fetch(vid, path):
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        subprocess.run(['yt-dlp', '-q', '--no-warnings', '-f', 'bestaudio', '-o', path + '.%(ext)s',
                        f'https://www.youtube.com/watch?v={vid}'], check=True)
        src = [f for f in os.listdir(os.path.dirname(path)) if f.startswith(os.path.basename(path) + '.')][0]
        os.rename(os.path.join(os.path.dirname(path), src), path)
    return path


def load_wav(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ar', str(SR), '-ac', '1', '-f', 's16le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


class Aligner:
    def __init__(self):
        import torch, torchaudio, uroman
        self.torch, self.F = torch, torchaudio.functional
        b = torchaudio.pipelines.MMS_FA
        self.model = b.get_model(with_star=True).eval()
        # تكميم ٨ بت: أسرع بثلاث مرات ونصف على المعالج، والحرف الأرجح في كل إطار هو نفسه
        import warnings; warnings.filterwarnings('ignore')
        self.model = torch.ao.quantization.quantize_dynamic(self.model, {torch.nn.Linear}, dtype=torch.qint8)
        self.dict = b.get_dict(star='*')
        self.ur = uroman.Uroman()
        torch.set_num_threads(os.cpu_count())

    def emission(self, wav, win=30, ctx=3):
        """احتمالات الحروف لكل إطار (٢٠ مللي ثانية)، تُحسب على نوافذ لأن الملفات طويلة."""
        torch, out, step = self.torch, [], win * SR
        for s in range(0, len(wav), step):
            a, b = max(0, s - ctx * SR), min(len(wav), s + step + ctx * SR)
            with torch.inference_mode():
                e, _ = self.model(torch.from_numpy(wav[a:b].copy())[None])
            # إطار كل ٣٢٠ عيّنة بالضبط: نأخذ من كل نافذة إطارات جزئها الأوسط بعددها الصحيح،
            # وإلا تراكم فرق إطار في كل نافذة فانزاحت التوقيتات في الملفات الطويلة
            lo = (s - a) // 320
            out.append(e[0][lo: lo + (min(s + step, len(wav)) - s) // 320])
        return torch.cat(out)

    def tokens(self, word):
        rom = self.ur.romanize_string(word).lower()
        return [self.dict[c] for c in rom if c in self.dict and c not in '-*']

    def align(self, em, words):
        """words: قائمة كلمات ('*' = أي كلام غير معروف). يعيد [(بداية, نهاية, متوسط الثقة)] بالإطارات لكل كلمة."""
        toks = [[self.dict['*']] if w == '*' else self.tokens(w) for w in words]
        flat = [t for ts in toks for t in ts]
        torch = self.torch
        labels, scores = self.F.forced_align(em[None], torch.tensor([flat], dtype=torch.int32), blank=0)
        spans = self.F.merge_tokens(labels[0], scores[0].exp())
        res, i = [], 0
        for ts in toks:
            if not ts:
                res.append(None); continue
            sp = spans[i:i + len(ts)]; i += len(ts)
            res.append((sp[0].start, sp[-1].end, float(np.mean([s.score for s in sp]))))
        return res


FR = 0.02  # ثانية لكل إطار في MMS


def align_surahs(al, wav, surahs, texts, cache=None):
    """يحاذي سورة أو أكثر متتالية في ملف واحد. يعيد لكل سورة: حدود الآيات بالثواني وثقة كل آية."""
    if cache and os.path.exists(cache):
        em = al.torch.load(cache)
    else:
        em = al.emission(wav)
        if cache: al.torch.save(em, cache)
    total = em.shape[0]
    rate = total / sum(len(''.join(texts[n])) for n in surahs)  # إطارات لكل حرف تقريبًا
    pos, res = 0, {}
    for k, n in enumerate(surahs):
        words = ['*'] + BASMALA.split()
        owner = [None] * len(words)
        for i, a in enumerate(texts[n]):
            for w in a.split():
                words.append(w); owner.append(i)
        last = k == len(surahs) - 1
        if not last: words.append('*'); owner.append(None)
        span = total if last else min(total, pos + int(len(''.join(texts[n])) * rate * 1.6) + 1500)
        r = al.align(em[pos:span], words)
        ay = [[1e9, 0, 0, []] for _ in texts[n]]  # بداية الآية، نهايتها، بداية كلمتها الأخيرة، الثقة
        for o, x in zip(owner, r):
            if o is None or x is None: continue
            ay[o][0] = min(ay[o][0], x[0]); ay[o][1] = max(ay[o][1], x[1]); ay[o][2] = x[0]; ay[o][3].append(x[2])
        bas = r[1][0]  # بداية البسملة
        res[n] = {'start': (pos + bas) * FR,
                  'ayat': [{'s': (pos + a) * FR, 'e': (pos + b) * FR, 'lw': (pos + w) * FR, 'conf': float(np.mean(c))} for a, b, w, c in ay]}
        pos += ay[-1][1]
    return res


def pauses(wav, min_len=0.2):
    """مواضع الصمت (٠٫٢ث فأكثر) بالثواني، بعتبة أدنى من وسيط طاقة الملف بـ ٩ ديسيبل."""
    fr = np.lib.stride_tricks.sliding_window_view(wav, 640)[::320]
    e = 20 * np.log10(np.sqrt((fr ** 2).mean(1)) + 1e-6)
    e = np.convolve(e, np.ones(3) / 3, 'same')
    quiet = e < np.percentile(e[e > -90], 50) - 9
    pauses.quiet, pauses.energy = quiet, e  # يستعملهما boundaries
    runs, i = [], 0
    while i < len(quiet):
        j = i
        while j < len(quiet) and quiet[j] == quiet[i]: j += 1
        if quiet[i] and (j - i) * FR >= min_len: runs.append((i * FR, j * FR))
        i = j
    return runs


def boundaries(runs, ayat, limit):
    """حدود الآيات بالثواني. بدايات الكلمات من النموذج دقيقة، أما نهاياتها فقد تمتد في الصمت الذي بعدها،
    لذلك تنتهي الآية عند آخر صمت بين بداية كلمتها الأخيرة والآية التالية (لا أول صمت: في مثل «ثَجَّاجًا»
    سكتة قصيرة داخل الكلمة)، وتبدأ التالية عند نهاية ذلك الصمت.
    limit: حيث يبدأ ما بعد السورة (البسملة التالية) أو نهاية الملف. يعيد الحدود والوقفة التي بعد السورة."""
    q = pauses.quiet
    speech = lambda a, b: (~q[max(0, int(a / FR)):max(0, int(b / FR))]).sum() * FR
    out, after = [], None
    for i, a in enumerate(ayat):
        nxt = ayat[i + 1]['s'] if i + 1 < len(ayat) else limit
        start = a['s']
        if out:  # ابدأ بعد الصمت الذي يسبق الآية مباشرة إن بدأها النموذج داخله
            gap = [r for r in runs if r[0] < start + 0.7 and r[1] > out[-1][1] and r[1] > start - 0.1]
            if gap: start = max(out[-1][1], min(gap[0][1], start + 0.7) - 0.08)
            start = max(start, out[-1][1])
        cand = [r for r in runs if a['lw'] + 0.15 < r[0] < nxt]
        if i + 1 < len(ayat):  # الوقفة بين الآيتين هي آخر صمت قبل التالية (وما قبله سكتات داخل الكلمة)
            stop = cand[-1] if cand else None
            # بقي كلام بعد هذا الصمت وقبل الآية التالية؟ إذن ليس هو نهاية الآية (وقفة الآية مشوّشة بنَفَس أو صدى)
            if stop and speech(stop[1], nxt) > 0.3: stop = None
        else:  # بعد الآية الأخيرة: أول وقفة طويلة (قد يتبعها كلام آخر في التسجيل)
            stop = next((r for r in cand if r[1] - r[0] >= 0.45), cand[-1] if cand else None)
        if stop: end = stop[0] + 0.1
        else:  # لا صمت نظيف (نَفَس أو صدى): أهدأ لحظة بعد آخر حرف، فنهاية النموذج عند ذروة الحرف لا عند خفوت المدّ
            i0, i1 = int(a['e'] / FR), int(min(nxt - 0.05, a['e'] + 2.0) / FR)
            end = (i0 + int(np.argmin(pauses.energy[i0:i1]))) * FR if i1 - i0 > 2 else min(a['e'], nxt - 0.05)
        if i + 1 == len(ayat): after = stop
        out.append([start, max(end, start + 0.3)])
    return out, after


def encode(src, start, end, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{start:.3f}', '-to', f'{end:.3f}', '-i', src,
                    '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '64k',
                    '-af', f'afade=t=in:d=0.05,afade=t=out:st={max(0, end - start - 0.3):.3f}:d=0.3',
                    '-metadata', 'comment=tarteel', dst], check=True)


def main():
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    texts = surah_texts()
    data = json.load(open(OUT_JSON, encoding='utf-8')) if os.path.exists(OUT_JSON) else []
    al = Aligner()
    for rc in RECITERS:
        if only and rc['id'] != only: continue
        jobs = [(vid, [n]) for n, vid in rc.get('videos', {}).items()] + [(v, s) for v, s in rc.get('hizb', [])]
        timing, conf = {}, {}
        for vid, surahs in jobs:
            src = fetch(vid, os.path.join(CACHE, rc['id'], vid))
            wav = load_wav(src)
            dur = len(wav) / SR
            res = align_surahs(al, wav, surahs, texts, src + '.em.pt')
            runs = pauses(wav)
            cuts, bounds = [], {}
            for k, n in enumerate(surahs):
                nxt = res[surahs[k + 1]]['start'] if k + 1 < len(surahs) else dur
                bounds[n], after = boundaries(runs, res[n]['ayat'], nxt)
                # حدّ الملف: وسط الوقفة بين آخر آية والبسملة التالية
                cuts.append(min(nxt, (after[0] + after[1]) / 2 if after and after[1] <= nxt + 0.3 else (bounds[n][-1][1] + nxt) / 2))
            for k, n in enumerate(surahs):
                begin = 0.0 if k == 0 else cuts[k - 1]
                end = min(dur, bounds[n][-1][1] + 1.2) if k + 1 == len(surahs) else cuts[k]
                tm = [[round((max(s_, begin) - begin) * 1000), round((min(e_, end) - begin) * 1000)] for s_, e_ in bounds[n]]
                timing[str(n)] = tm
                conf[str(n)] = [round(x['conf'], 3) for x in res[n]['ayat']]
                encode(src, begin, end, os.path.join(ROOT, 'assets', 'recitations', rc['id'], f'{n:03d}.mp3'))
                low = [i + 1 for i, c in enumerate(conf[str(n)]) if c < 0.35]
                print(rc['id'], n, f'{end - begin:.1f}ث', 'ثقة أدنى:', min(conf[str(n)]), ('آيات ضعيفة: ' + str(low)) if low else '', flush=True)
        entry = {k: rc[k] for k in ('id', 'name', 'source', 'playlist')}
        entry.update({'timing': timing, 'confidence': conf})
        data = [d for d in data if d['id'] != rc['id']] + [entry]
        data.sort(key=lambda d: [r['id'] for r in RECITERS].index(d['id']))
        json.dump(data, open(OUT_JSON, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('كُتب', OUT_JSON)


if __name__ == '__main__':
    main()
