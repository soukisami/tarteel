#!/usr/bin/env python3
"""يضيف إلى خط AmiriQuran علامات ضبط مصحف قالون (الطبعة التونسية) التي لا يرسمها الخط الأصلي، ويكتب fonts/AmiriQuranQalun.woff2.

الترميز في js/data-surahs.js هو ترميز مصحف مجمع الملك فهد برواية قالون، وشكله هنا شكل الطبعة التونسية:
  همزة الوصل = ا + حركة آخر الكلمة السابقة + نقطة حركة الابتداء:
      اَ۬ اُ۬ اِ۬   (U+06EC: يُبتدأ بها بالفتح — النقطة فوق الألف)
      اَ۪ اُ۪ اِ۪   (U+06EA: يُبتدأ بها بالكسر — النقطة تحت الألف)
      والحركة جرّةٌ صغيرة على جانب الألف: أعلاها (فتحة) أو وسطها (ضمة) أو أسفلها (كسرة).
      ا۬ / ا۪       الكلمة منفردة، بلا جرّة.
  الهمزة المسهّلة:
      أَرَا۬يْتَ     ألف صغيرة فوقها نقطة كبيرة (الألف+U+06EC بعد فتحة داخل الكلمة)
      أَا۟نَّا      ألف الإدخال الصغيرة ثم نقطة كبيرة على السطر (U+06DF)
      ءَٰا۬نتُمْ     ألف الإدخال (U+0670) ثم ألف فوقها نقطة

المتطلبات: pip install fonttools brotli
التشغيل:  python3 tools/build_quran_font.py && python3 tools/build_font_data.py
"""
import copy, pathlib
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
f = TTFont(ROOT / 'fonts/AmiriQuran.woff2')
gs = f.getGlyphSet()
ALEF, DOT, FATHA, DAGGER = 'uni0627', 'uni06EC', 'uni064E', 'uni0670'
AW = gs[ALEF].width


def box(g):
    b = BoundsPen(gs); gs[g].draw(b); return b.bounds


def put(pen, g, cx, cy, sx, sy=None):
    """يرسم g وقد صار مركزه (cx, cy) ومقياسه (sx, sy)."""
    sy = sy or sx; x0, y0, x1, y1 = box(g)
    gs[g].draw(TransformPen(pen, (sx, 0, 0, sy, cx - sx * (x0 + x1) / 2, cy - sy * (y0 + y1) / 2)))


def add(name, width, parts):
    pen = TTGlyphPen(gs)
    for p in parts: put(pen, *p)
    g = pen.glyph(); g.recalcBounds(f['glyf'])
    new[name] = (g, width)


new = {}
ax0, ay0, ax1, ay1 = box(ALEF); acx, acy = (ax0 + ax1) / 2, (ay0 + ay1) / 2
R = (box(DOT)[2] - box(DOT)[0]) / 2
dot_s = 52 / R
DOTS = {'A': (acx - 14, ay1 + 78), 'I': (acx + 6, ay0 - 84)}
# الجرّة على يمين الألف (جهة الكلمة السابقة)
DASH = {'a': (acx + 98, ay1 - 20), 'u': (acx + 98, acy - 10), 'i': (acx + 98, ay0 + 42)}
for st, d in DOTS.items():
    add(f'wasl{st}', AW, [(ALEF, acx, acy, 1), (DOT, *d, dot_s)])
    for v, p in DASH.items():
        add(f'wasl{st}.{v}', AW + 45, [(ALEF, acx, acy, 1), (DOT, *d, dot_s), (FATHA, *p, .74, .9)])
# الألف الصغيرة للتسهيل والإدخال
sm = .62; h = (ay1 - ay0) * sm
add('tashilA', 190, [(ALEF, 95, 150 + h / 2, .8, sm), (DOT, 84, 150 + h + 92, 66 / R)])
add('tashilI', 330, [(ALEF, 250, 150 + h / 2, .8, sm), (DOT, 105, 70, 66 / R)])

order = f.getGlyphOrder() + list(new)
f.setGlyphOrder(order)
for n, (g, w) in new.items():
    f['glyf'].glyphs[n] = g; f['hmtx'][n] = (w, g.xMin)
f['glyf'].glyphOrder = order
f['maxp'].numGlyphs = len(order)

FEA = '''
lookup WASL_VOWEL {
''' + ''.join(f'  sub uni0627 {m} {d} by wasl{s}.{v};\n' for s, d in (('A', 'uni06EC'), ('I', 'uni06EA'))
              for v, m in (('a', 'uni064E'), ('u', 'uni064F'), ('i', 'uni0650'))) + '''  sub uni0627 uni06DF by tashilI;
  sub uni0627 uni06EA by waslI;
} WASL_VOWEL;
lookup TASHIL_LIG { sub uni0627 uni06EC by tashilA; } TASHIL_LIG;
lookup WASL_LIG { sub uni0627 uni06EC by waslA; } WASL_LIG;
lookup DOTTED {
  sub uni064E uni0627' lookup TASHIL_LIG uni06EC';
  sub uni0627' lookup WASL_LIG uni06EC';
} DOTTED;
feature ccmp { lookup WASL_VOWEL; lookup DOTTED; } ccmp;
'''
# نبني القواعد في نسخة مؤقتة ثم نلحقها بآخر جدول GSUB الأصلي دون المساس بقواعد الخط
tmp = TTFont(ROOT / 'fonts/AmiriQuran.woff2')
tmp.setGlyphOrder(order)
addOpenTypeFeaturesFromString(tmp, FEA, tables=['GSUB'])
src, dst = tmp['GSUB'].table, f['GSUB'].table
base = len(dst.LookupList.Lookup)
for lk in src.LookupList.Lookup:
    lk = copy.deepcopy(lk)
    for st in lk.SubTable:
        rules = getattr(st, 'SubstLookupRecord', None) or []
        for rs in getattr(st, 'ChainSubRuleSet', None) or []:
            for r in (rs.ChainSubRule if rs else []): rules = list(rules) + list(r.SubstLookupRecord)
        for rs in getattr(st, 'ChainSubClassSet', None) or []:
            for r in (rs.ChainSubClassRule if rs else []): rules = list(rules) + list(r.SubstLookupRecord)
        for r in rules: r.LookupListIndex += base
    dst.LookupList.Lookup.append(lk)
dst.LookupList.LookupCount = len(dst.LookupList.Lookup)
mine = [i + base for fr in src.FeatureList.FeatureRecord[:1] for i in fr.Feature.LookupListIndex]
for fr in dst.FeatureList.FeatureRecord:
    if fr.FeatureTag == 'ccmp':
        fr.Feature.LookupListIndex += mine; fr.Feature.LookupCount = len(fr.Feature.LookupListIndex)
for n in new: f['GDEF'].table.GlyphClassDef.classDefs[n] = 1
for rec in f['name'].names:
    if rec.nameID in (1, 4, 16): rec.string = 'Amiri Quran Qalun'
    if rec.nameID == 6: rec.string = 'AmiriQuranQalun-Regular'
    if rec.nameID == 3: rec.string = str(rec) + ';Qalun'
f.flavor = 'woff2'
out = ROOT / 'fonts/AmiriQuranQalun.woff2'
f.save(out)
print(out.name, out.stat().st_size // 1024, 'KB')
