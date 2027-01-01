"""وسم أحكام التجويد آليًّا على نص الآية (رواية قالون، الأحكام التي تدرّسها المنصة).

يُخرج النص بترميز الموقع: {رمز:نص} و{رمز+رمز:نص|بديل} (انظر js/data-surahs.js).
القواعد مبنية على الحروف والحركات وحدها (لا على معجم)، ثم تُراجَع النتيجة بشريًّا،
وقد اختُبرت بمقارنتها بوسم السور العشر الأولى المكتوب يدويًّا (tools/build_surahs.py --check).
"""
import re
import unicodedata as u

FATHA, DAMMA, KASRA = '\u064e', '\u064f', '\u0650'
TAN = {'\u064b', '\u064c', '\u064d'}
SUKUN, SHADDA, MADDAH, DAGGER = '\u0652', '\u0651', '\u0653', '\u0670'
IQLAB = {'\u06e2', '\u06ed'}
HAMZA = set('ءأإؤئآ')
THROAT = HAMZA | set('هعحغخ')
QALQALA = set('قطبجد')
IDGHAM_G, IDGHAM_N = set('ينمو'), set('لر')
MARKS = re.compile('[\u08f0-\u08f2\u064b-\u065f\u0670\u06d6-\u06ed\u0653\u0654\u0655]')


class Unit:
    __slots__ = ('text', 'base', 'marks', 'word')

    def __init__(self, text, base, marks, word):
        self.text, self.base, self.marks, self.word = text, base, marks, word

    def has(self, *m): return any(x in self.marks for x in m)
    @property
    def vowel(self): return next((m for m in self.marks if m in (FATHA, DAMMA, KASRA)), None)
    @property
    def tanween(self): return any(m in TAN for m in self.marks)
    @property
    def bare(self): return not any(m in self.marks for m in (FATHA, DAMMA, KASRA, SUKUN, SHADDA) + tuple(TAN))
    @property
    def hamza(self): return self.base in HAMZA or (self.base == 'ـ' and '\u0654' in self.marks)


def units_of(text):
    text = u.normalize('NFC', text)
    out, w = [], 0
    for ch in text:
        if ch == ' ':
            out.append(Unit(' ', ' ', '', w)); w += 1
        elif MARKS.match(ch) and out and out[-1].base != ' ':
            out[-1].text += ch; out[-1].marks += ch
        else:
            out.append(Unit(ch, ch, '', w))
    for x in out:   # «آ» = ألف + مدّة
        if x.base == 'آ': x.marks += MADDAH
    return out


def word_units(us, w): return [i for i, x in enumerate(us) if x.word == w and x.base != ' ']


def next_letter(us, i, skip_silent_alif):
    """أول حرف منطوق بعد الوحدة i (يتخطى المسافة، وألف تنوين الفتح، وألف الفصل)."""
    j = i + 1
    while j < len(us):
        x = us[j]
        if x.base == ' ': j += 1; continue
        if skip_silent_alif and x.word == us[i].word and x.base in 'اى' and x.bare: j += 1; continue
        return j
    return None


def is_jam(us, i):
    """ميم جمع: هُمْ هِمْ كُمْ تُمْ في آخر الكلمة."""
    ws = word_units(us, us[i].word)
    if ws[-1] != i or len(ws) < 2: return False
    p = us[ws[-2]]
    return p.base in 'هكت' and p.vowel in (DAMMA, KASRA)


def tag(text, last=False):
    us = units_of(text)
    n = len(us)
    tags = []           # (i, j, codes, alt)
    used = [False] * n

    def put(i, j, codes, alt=None):
        if any(used[i:j + 1]): return False
        for k in range(i, j + 1): used[k] = True
        tags.append((i, j, codes, alt))
        return True

    words = sorted(set(x.word for x in us))
    wtext = {w: ''.join(us[k].text for k in word_units(us, w)) for w in words}
    jalala = {w for w in words if 'لله' in MARKS.sub('', wtext[w])}

    # ١) التسهيل (مكتوب صراحة في الكلمات الخاصة)
    for w in words:
        t = wtext[w]; ws = word_units(us, w)
        for pat, k in (('أَرَءَيْتَ', 2), ('ءَأَنتُمْ', 1), ('أَءِنَّا', 1)):
            if t.endswith(pat): put(ws[len(ws) - len(units_of(pat)) + k], ws[len(ws) - len(units_of(pat)) + k], ['ts'])

    for i, x in enumerate(us):
        if x.base == ' ': continue
        nx = us[i + 1] if i + 1 < n and us[i + 1].word == x.word else None
        # ٢) الإقلاب
        if x.has(*IQLAB) and (x.base == 'ن' or x.tanween): put(i, i, ['iq']); continue
        # ٣) المد اللازم الكلمي: حرف مدّ عليه مدّة وبعده مشدّد
        if x.base in 'اآوىي' and x.has(MADDAH) and nx and nx.has(SHADDA): put(i, i, ['ml']); continue
        # ٤) المد المتصل
        # «يَٰٓأَيُّهَا»: ياء النداء موصولة رسمًا، والمدّ منفصل حكمًا
        if x.base == 'ي' and x.has(DAGGER) and i == word_units(us, x.word)[0] and nx and nx.hamza: put(i, i, ['mf']); continue
        if x.base in 'اآوىي' and x.has(MADDAH) and nx and nx.hamza: put(i, i, ['mt']); continue

    # ٥) النون الساكنة والتنوين
    for i, x in enumerate(us):
        if used[i] or x.base == ' ': continue
        noon = x.base == 'ن' and (x.has(SUKUN) or (x.bare and not x.has(DAGGER, MADDAH)))
        if not (noon or x.tanween): continue
        j = next_letter(us, i, x.tanween)
        if j is None: continue
        L = us[j]
        end = i
        if x.tanween and i + 1 < n and us[i + 1].word == x.word and us[i + 1].base in 'اى' and us[i + 1].bare: end = i + 1
        if L.base == 'ٱ': continue
        same = L.word == x.word
        if L.hamza or L.base in THROAT: put(i, end, ['iz'])
        elif L.base in IDGHAM_G | IDGHAM_N:
            if same: continue                       # إظهار مطلق (الدنيا، صنوان)
            put(i, j, ['ig' if L.base in IDGHAM_G else 'in'])
        elif L.base == 'ب': put(i, end, ['iq'])
        elif L.base not in 'اوىي': put(i, end, ['ik'])

    # ٦) الميم الساكنة وصلة ميم الجمع
    for i, x in enumerate(us):
        if used[i] or x.base != 'م': continue
        if not (x.has(SUKUN) or (x.bare and i + 1 < n and us[i + 1].base == ' ')): continue
        j = next_letter(us, i, False)
        if j is None: continue
        L = us[j]
        if L.base == 'ٱ': continue
        jam = is_jam(us, i) and not L.has(SUKUN)
        if L.base == 'م' and L.word != x.word:
            alt = ('مُۥ ' + L.text.replace(SHADDA, '')) if jam else None
            put(i, j, ['igs'] + (['sl'] if jam else []), alt)
        elif L.base == 'ب' and L.word != x.word:
            put(i, i, ['iks'] + (['sl'] if jam else []), 'مُۥ' if jam else None)
        elif x.has(SUKUN):
            put(i, i, ['izs'] + (['sl'] if jam else []), 'مُۥ' if jam else None)

    # ٧) لام التعريف: شمسية وقمرية (لا لفظ الجلالة ولا «ٱلَّذِى»)
    for w in words:
        if w in jalala: continue
        ws = word_units(us, w)
        for k, i in enumerate(ws[:-1]):
            # «ٱلْ…» أو بعد لام الجر/الابتداء: «لِلْمُصَلِّينَ»، «لَلْءَاخِرَةُ»، «لِّلطَّٰغِينَ»
            pre_lam = us[i].base == 'ل' and us[i].vowel in (FATHA, KASRA) and k <= 1 and (k == 0 or us[ws[0]].base in 'وف')
            if (us[i].base == 'ٱ' or pre_lam) and us[ws[k + 1]].base == 'ل' and k + 2 < len(ws):
                l, nxt = ws[k + 1], us[ws[k + 2]]
                if us[l].has(SHADDA): break
                if us[l].has(SUKUN): put(l, l, ['qm'])
                elif nxt.has(SHADDA): put(l, l, ['sh'])
                break

    # ٨) الغنة: نون أو ميم مشدّدة
    for i, x in enumerate(us):
        if not used[i] and x.base in 'نم' and x.has(SHADDA): put(i, i, ['gh'])

    # ٩) القلقلة: ساكنة في الوسط، أو في آخر الآية عند الوقف
    last_i = max(i for i, x in enumerate(us) if x.base != ' ')
    for i, x in enumerate(us):
        if used[i] or x.base not in QALQALA: continue
        if x.has(SUKUN) or i == last_i: put(i, i, ['qq'])

    # ١٠) المد المنفصل: حرف مدّ آخر الكلمة وبعده همزة قطع
    for w in words[:-1]:
        ws = word_units(us, w)
        k = len(ws) - 1
        if us[ws[k]].base == 'ا' and (us[ws[k]].has(SUKUN) or us[ws[k]].bare) and k > 0 and us[ws[k - 1]].base == 'و': k -= 1   # ألف الفصل
        m = us[ws[k]]
        prev = us[ws[k - 1]] if k > 0 else None
        if not prev: continue
        madd = (m.base in 'اآ' and (prev.vowel == FATHA or m.base == 'آ')) or (m.base == 'و' and prev.vowel == DAMMA and not m.vowel and not m.has(SUKUN)) \
            or (m.base in 'ىي' and prev.vowel == KASRA and not m.vowel and not m.has(SUKUN))
        if m.base in 'اآ' and m.tanween: madd = False
        nw = [i for i in word_units(us, w + 1)]
        if madd and nw and us[nw[0]].hamza: put(ws[k], ws[k], ['mf'])

    # ١١) العارض للسكون ومد اللين عند الوقف على آخر الآية
    ws = word_units(us, words[-1])
    if len(ws) >= 3 and not us[ws[-1]].hamza:
        m, prev = us[ws[-2]], us[ws[-3]]
        if not (us[ws[-1]].tanween and us[ws[-1]].vowel is None and '\u064b' in us[ws[-1]].marks):
            if (m.base == 'ا' and prev.vowel == FATHA) or (m.base == 'و' and m.bare and prev.vowel == DAMMA) or (m.base in 'يى' and m.bare and prev.vowel == KASRA):
                put(ws[-2], ws[-2], ['ar'])
            elif m.base in 'وي' and m.has(SUKUN) and prev.vowel == FATHA:
                put(ws[-2], ws[-2], ['ln'])

    # ١٢) المتجانسان: حرف بلا حركة يدغم في مشدّد من مخرجه (عَبَدتُّمْ)
    for i, x in enumerate(us):
        if used[i] or x.base not in 'دتطذثظ' or not x.bare: continue
        j = next_letter(us, i, False)
        if j is not None and us[j].has(SHADDA) and us[j].base in 'دتطذثظ' and us[j].base != x.base: put(i, j, ['mj'])

    # الإخراج
    tags.sort()
    out, i, t = [], 0, 0
    while i < n:
        if t < len(tags) and tags[t][0] == i:
            a, b, codes, alt = tags[t]
            out.append('{' + '+'.join(codes) + ':' + ''.join(us[k].text for k in range(a, b + 1)) + ('|' + alt if alt else '') + '}')
            i, t = b + 1, t + 1
        else:
            out.append(us[i].text); i += 1
    return ''.join(out)
