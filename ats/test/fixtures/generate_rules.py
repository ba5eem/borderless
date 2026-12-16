"""Generate the small layout fixtures used by test/rules.test.mjs (one per layout-dependent rule).
Content is the fictional resume in files/clean.txt, so these files are deterministic and need no
LibreOffice. Requires: reportlab, python-docx, Pillow.
Usage: python3 test/fixtures/generate_rules.py
"""
import io, os
from docx import Document
from docx.shared import Pt
from docx.oxml import OxmlElement, parse_xml
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'files')
P = lambda n: os.path.join(OUT, n)
LINES = open(P('clean.txt'), encoding='utf-8').read().splitlines()
W, H = letter


def page_of_text(c, lines, y=H - 60, size=10, font='Helvetica', x=54, lead=13):
    c.setFont(font, size)
    for line in lines:
        c.drawString(x, y, line[:105]); y -= lead
    return y


# A page with text, then a page that is only an image (a scanned attachment).
img = Image.new('RGB', (850, 1100), 'white'); bio = io.BytesIO(); img.save(bio, 'PNG'); bio.seek(0)
from reportlab.lib.utils import ImageReader
c = canvas.Canvas(invariant=1, filename=P('rule_image_page.pdf'), pagesize=letter)
page_of_text(c, LINES); c.showPage()
c.drawImage(ImageReader(bio), 0, 0, W, H); c.showPage(); c.save()

# Text drawn outside the visible page area.
c = canvas.Canvas(invariant=1, filename=P('rule_offpage.pdf'), pagesize=letter)
page_of_text(c, LINES)
c.setFont('Helvetica', 10); c.drawString(-400, 300, 'Kubernetes Kafka Spark Rust Scala Hadoop'); c.save()

# Body text set at 6.5pt.
c = canvas.Canvas(invariant=1, filename=P('rule_small_font.pdf'), pagesize=letter)
y = page_of_text(c, LINES[:12])
page_of_text(c, LINES[12:], y=y, size=6.5, lead=8); c.save()

# Five font families, each carrying a substantial share of the text.
fonts = []
for name, path in [('DejaVuSans', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'), ('LiberationMono', '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf')]:
    pdfmetrics.registerFont(TTFont(name, path)); fonts.append(name)
fams = ['Helvetica', 'Times-Roman', 'Courier'] + fonts
c = canvas.Canvas(invariant=1, filename=P('rule_many_fonts.pdf'), pagesize=letter)
y = H - 60; c.setFont('Helvetica', 10)
for i, line in enumerate(LINES):
    c.setFont(fams[(i // 6) % len(fams)], 10); c.drawString(54, y, line[:100]); y -= 13
c.save()

# Three full pages: longer than the 2-page expectation of most profiles.
c = canvas.Canvas(invariant=1, filename=P('rule_three_pages.pdf'), pagesize=letter)
body = [l for l in LINES]
filler = [f'• Delivered project {n} for an internal platform team, reducing manual work by {10 + n}%.' for n in range(1, 120)]
page_of_text(c, body + filler[:12]); c.showPage()
page_of_text(c, filler[12:66]); c.showPage()
page_of_text(c, filler[66:118]); c.save()

# A role header at the foot of page 1 whose bullets start on page 2.
c = canvas.Canvas(invariant=1, filename=P('rule_page_break.pdf'), pagesize=letter)
first, second = LINES[:16], LINES[16:]
y = page_of_text(c, first)
c.setFont('Helvetica', 10); c.drawString(54, 52, 'Staff Engineer | Harbor Analytics Inc. | Denver, CO | Jan 2014 – May 2016'); c.showPage()
page_of_text(c, ['• Built a metrics pipeline in Python processing 3M events per day for 40 analysts.',
                 '• Cut nightly batch runtime from 6 hours to 50 minutes by moving jobs to Spark.'] + second)
c.save()


def docx_from_lines(lines, bullet_spacing=None, contact_in_textbox=False, bullet_indent=None, bullet_size=None):
    d = Document()
    st = d.styles['Normal']; st.font.name = 'Calibri'; st.font.size = Pt(11)
    bullets = 0
    for i, line in enumerate(lines):
        if contact_in_textbox and i == 2:
            p = d.add_paragraph(); pict = OxmlElement('w:pict')
            pict.append(parse_xml('<v:shape xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" style="width:400pt;height:30pt"><v:textbox><w:txbxContent><w:p><w:r><w:t>' + line.replace('&', '&amp;') + '</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape>'))
            p.add_run()._r.append(pict); continue
        if line.startswith('• '):
            p = d.add_paragraph(line[2:], style='List Bullet')
            if bullet_spacing:
                p.paragraph_format.space_before = Pt(bullet_spacing[bullets % len(bullet_spacing)][0])
                p.paragraph_format.space_after = Pt(bullet_spacing[bullets % len(bullet_spacing)][1])
            if bullet_indent and bullets in bullet_indent:
                p.paragraph_format.left_indent = Pt(bullet_indent[bullets])
            if bullet_size and bullets in bullet_size:
                for r in p.runs: r.font.size = Pt(bullet_size[bullets])
            bullets += 1
        elif line.isupper() and line:
            r = d.add_paragraph().add_run(line); r.bold = True
        else:
            d.add_paragraph(line)
    return d

# Bullets with uneven paragraph spacing, and the same document with even spacing.
docx_from_lines(LINES, bullet_spacing=[(0, 2), (6, 0), (0, 12), (3, 3)]).save(P('rule_spacing_mixed.docx'))
docx_from_lines(LINES, bullet_spacing=[(0, 4)]).save(P('rule_spacing_even.docx'))
# Contact line inside a text box.
docx_from_lines(LINES, contact_in_textbox=True).save(P('rule_contact_textbox.docx'))
# Two bullets indented differently from the rest of the list.
docx_from_lines(LINES, bullet_indent={1: 54, 4: 54}).save(P('rule_indent_mixed.docx'))
# One bullet set larger than the other bullets.
docx_from_lines(LINES, bullet_size={2: 14}).save(P('rule_body_size.docx'))
# A stray line of different text drawn on top of an experience bullet.
c = canvas.Canvas(invariant=1, filename=P('rule_overlap.pdf'), pagesize=letter)
page_of_text(c, LINES)
c.setFont('Helvetica', 10); c.drawString(60, H - 60 - 13 * 12, 'Kubernetes Kafka Terraform Rust'); c.save()

# Contact details introduced by icon-font glyphs instead of words.
c = canvas.Canvas(invariant=1, filename=P('rule_icon_font.pdf'), pagesize=letter)
y = page_of_text(c, LINES[:2])
c.setFont('ZapfDingbats', 10); c.drawString(54, y, '%'); c.setFont('Helvetica', 10); c.drawString(68, y, '+1 415 555 0134')
c.setFont('ZapfDingbats', 10); c.drawString(170, y, ')'); c.setFont('Helvetica', 10); c.drawString(184, y, 'jordan.rivera@example.com')
page_of_text(c, LINES[3:], y=y - 13); c.save()
d = docx_from_lines(LINES)
p = d.paragraphs[2]; r = p.runs[0]; r.text = ' ' + r.text
ir = p.add_run('\uf0e0'); ir.font.name = 'Font Awesome 6 Free'; p._p.remove(ir._r); p._p.insert(1 if p._p.pPr is not None else 0, ir._r)
d.save(P('rule_icon_font.docx'))
print('rule fixtures written to', OUT)
