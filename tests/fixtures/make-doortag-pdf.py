# v0.16.2 test sheet with door tags on it (from the 0.16.1 QA hunt's repro, plus a fixture tag F12 that is not a door).
# Written by hand, no library needed (0.29: reportlab was missing on the test PC, so the tests that use it never ran there)
import sys, os
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
W, H = 2383.94, 1683.78  # A1 landscape
s = []
text = lambda size, x, y, t: s.append(f'BT /F1 {size} Tf {x:.2f} {y:.2f} Td ({t}) Tj ET')
text(16, 40, H - 50, 'B-201 - CORE PLAN')
text(16, 40, H - 80, 'SCALE 1:100')
s.append(f'2 w 80 120 m 80 {H - 140:.2f} l S 80 120 m {W - 80:.2f} 120 l S')
for x, y, t in [(300, 200, 'D01'), (700, 200, 'D01'), (1100, 200, 'D02'), (500, 400, 'D01'), (900, 600, 'F12'), (1300, 600, 'F12')]:
    text(12, x, y, t)
    s.append(f'0.8 w {x - 6} {y - 6} 26 18 re S')
body = '\n'.join(s)
objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        f'<< /Length {len(body)} >>\nstream\n{body}\nendstream', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
pdf, at = '%PDF-1.4\n', []
for i, o in enumerate(objs):
    at.append(len(pdf))
    pdf += f'{i + 1} 0 obj\n{o}\nendobj\n'
xref = len(pdf)
pdf += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n' + ''.join(f'{a:010d} 00000 n \n' for a in at)
pdf += f'trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF'
with open(os.path.join(out, 'B-201 Door tags.pdf'), 'w', encoding='latin-1', newline='') as f:
    f.write(pdf)
