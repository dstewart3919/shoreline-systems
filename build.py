"""Join the files in src/ into index.html. Run: python3 build.py"""
from pathlib import Path

root = Path(__file__).parent
read = lambda name: (root / 'src' / name).read_text(encoding='utf-8')
scripts = ''.join(read(n) for n in ['2-tech.js', '3-shaders.js', '4-engine.js', '5-app.js'])
page = read('1-ui.html') + '<script>\n' + scripts + '</script>\n</body>\n</html>\n'
(root / 'index.html').write_text(page, encoding='utf-8')
print(f'index.html: {len(page.encode()):,} bytes')
