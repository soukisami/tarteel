# سكربت المقارنة المستعمل في التدقيق. يُشغَّل من مجلد مؤقت فيه:
#   kfg/QaloonData_v10.json   (https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/main/qaloon/data/QaloonData_v10.json)
#   fawaz/qaloon.json         (https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions/ara-quranqaloon.json)
#   hafs/hafs.json            (https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/main/hafs/data/hafsData_v18.json)
# ويكتب docs/audit/quran-diff.json ويطبع الفروق.
import json,re,subprocess,sys,unicodedata as u
from difflib import SequenceMatcher
import pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
src=json.loads(subprocess.run(['node','-e',"global.window={};require('"+str(ROOT/'js/data-surahs.js')+"');console.log(JSON.stringify(window.SURAHS))"],capture_output=True,text=True).stdout)
TAG=re.compile(r'\{([a-z+]+):([^}|]*)(?:\|([^}]*))?\}')
q10={(r['sura_no'],r['aya_no']):r['aya_text'] for r in json.load(open('kfg/QaloonData_v10.json',encoding='utf-8-sig'))}
fz=json.load(open('fawaz/qaloon.json'))['quran']
hf={(r['sora'],r['aya_no']):r['aya_text'] for r in json.load(open('hafs/hafs.json',encoding='utf-8-sig'))}
def clean_q(t):
    t=re.sub(r'[\u0660-\u0669\u06f0-\u06f9]+','',t)
    t=t.replace('\u06d6','').replace('\u00a0',' ').replace('\u200f','')
    # open tanween (v10 and v8 encodings) -> standard
    for a,b in [('\u0656','\u064d'),('\u065e','\u064c'),('\u0657','\u064b'),('\u08f2','\u064d'),('\u08f1','\u064c'),('\u08f0','\u064b')]: t=t.replace(a,b)
    # haraka + small meem (iqlab with following basmala) -> tanween
    t=t.replace('\u0650\u06e2','\u064d').replace('\u064e\u06e2','\u064b').replace('\u064f\u06e2','\u064c')
    return ' '.join(t.split())
def norm(t, level):
    t=u.normalize('NFD',t)
    # common normalisation for comparing app (Hafs-style dabt) with Qalun dabt
    t=re.sub(r'ا[\u064e\u0650\u064f]\u06ec','\u0671',t)          # Qalun hamzat wasl -> ٱ
    t=t.replace('\u06d2','\u0649')                                 # ے -> ى
    t=t.replace('\u0627\u064b','\u064b\u0627')                     # tanween fath on alif -> before alif
    t=t.replace('\u06e0','')                                       # ۠ (Hafs dabt)
    t=u.normalize('NFD',t)
    if level=='skeleton':
        t=''.join(c for c in t if not u.category(c).startswith('M') and c not in '\u0670\u06e5\u06e6\u06ec')
        t=t.replace('\u0671','\u0627').replace('\u064a','\u0649').replace('\u0622','\u0627')
        t=re.sub('[\u0623\u0625\u0624\u0626\u0621]','ء',t)
    else:
        t=t.replace('\u0653','')   # madd sign: dabt only (reported separately)
        t=t.replace('\u0671','\u0627').replace('\u064a','\u0649')
    return t
out=[];rep=[]
for s in src:
    for i,a in enumerate(s['ayat']):
        k=(s['n'],i+1)
        isk=TAG.sub(lambda m:m.group(2),a); sil=TAG.sub(lambda m:(m.group(3) if m.group(3) is not None and 'sl' in m.group(1).split('+') else m.group(2)),a)
        q=clean_q(q10[k]); fzt=None
        rec={'surah':s['n'],'ayah':i+1,'app_raw':a,'app_iskan':isk,'app_silah':sil,'kfgqpc_qaloon_v10':q,'kfgqpc_hafs_v18_kufi_numbering':clean_q(hf.get(k,''))}
        for lev in ['skeleton','diacritics']:
            A=norm(isk,lev).split(); Q=norm(q,lev).split()
            diffs=[]
            for op,a1,a2,b1,b2 in SequenceMatcher(None,A,Q,autojunk=False).get_opcodes():
                if op!='equal': diffs.append({'op':op,'app':' '.join(A[a1:a2]),'qaloon':' '.join(Q[b1:b2])})
            rec['diff_'+lev]=diffs
        out.append(rec)
surah_cmp={}
for n in range(105,115):
    a=' '.join(norm(clean_q(q10[(n,i)]),'diacritics') for i in range(1,30) if (n,i) in q10)
    b=' '.join(norm(clean_q(r['text']),'diacritics') for r in fz if r['chapter']==n)
    surah_cmp[n]= a==b
    if a!=b:
        print('V8 DIFF',n); [print('  ',a.split()[x[1]:x[2]],b.split()[x[3]:x[4]]) for x in SequenceMatcher(None,a.split(),b.split()).get_opcodes() if x[0]!='equal']
print('v10 vs v8 per surah identical:',surah_cmp)
out={'generated':'2026-12-30','sources':{'kfgqpc_qaloon_v10':'https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/main/qaloon/data/QaloonData_v10.json (sha256 18465c40ebeec40a92eb98745c9b89796ac6e31f6e93988883dfb6602faaea95, repo commit 281dbbe)','kfgqpc_qaloon_v8':'https://cdn.jsdelivr.net/gh/fawazahmed0/quran-api@1/editions/ara-quranqaloon.json (sha256 038858cc582dfb9844b63fb342035a1bcea8e82843178ef122fb6ffae6512cb5; Kufi numbering, compared per surah)','kfgqpc_hafs_v18':'https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/main/hafs/data/hafsData_v18.json (Kufi numbering; reference only)'},'normalisation':'Qalun hamzat-wasl (alef+haraka+U+06EC) -> U+0671; yeh barree -> alef maksura; open tanween (U+0656/0657/065E, U+08F0-08F2) -> standard; haraka+U+06E2 at ayah end -> tanween; fathatan on alef moved before alef; U+06E0 and U+06D6 removed; madd sign U+0653 ignored at diacritics level. skeleton level: all marks removed, hamza seats unified.','v10_vs_v8_surah_identical':surah_cmp,'ayat':out}
json.dump(out,open(ROOT/'docs/audit/quran-diff.json','w'),ensure_ascii=False,indent=1)
for r in out['ayat']:
    print(f"== {r['surah']}:{r['ayah']}")
    print('  APP:',r['app_iskan']); print('  QAL:',r['kfgqpc_qaloon_v10'])
    for lev in ['skeleton','diacritics']:
        for d in r['diff_'+lev]: print('  ',lev,d['op'],'app=',d['app'],'| q=',d['qaloon'])
