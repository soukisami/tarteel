"""يولّد js/font-quran.js: خط المصحف (AmiriQuranQalun، يبنيه tools/build_quran_font.py) مُرمَّزًا base64.

نحتاجه لرسم الآية صورةً (لإضافتها إلى السبورة): الصورة المرسومة عبر SVG لا ترى
خطوط الصفحة، فيجب تضمين الخط داخلها. ويعمل الملف أيضًا عند الفتح المحلي (file://).
التشغيل: python3 tools/build_font_data.py
"""
import base64, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
b64 = base64.b64encode((root / 'fonts/AmiriQuranQalun.woff2').read_bytes()).decode()
(root / 'js/font-quran.js').write_text(
    '// مُولَّد بواسطة tools/build_font_data.py — لا تعدّله يدويًا\n'
    '// Amiri Quran © The Amiri Project Authors — SIL Open Font License 1.1 (fonts/OFL-Amiri.txt)\n'
    f'window.QURAN_FONT_B64 = "{b64}";\n', encoding='utf-8')
print('js/font-quran.js', len(b64) // 1024, 'KB')
