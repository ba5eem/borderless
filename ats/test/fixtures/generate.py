"""Generate the synthetic fixture corpus (deterministic content, fictional person).
Requires: python-docx, reportlab, Pillow, pypdf; LibreOffice (soffice) for DOCX->PDF/RTF conversions.
Usage: python3 test/fixtures/generate.py
"""
import io, os, subprocess, zipfile, shutil, struct, sys
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from PIL import Image
from pypdf import PdfReader, PdfWriter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'files')
os.makedirs(OUT, exist_ok=True)
P = lambda n: os.path.join(OUT, n)

NAME = 'Alex Rivera'
CONTACT = 'alex.rivera@protonmail.com | +1 415 555 2671 | San Francisco, CA | linkedin.com/in/alex-rivera-dev | github.com/arivera'
SUMMARY = ('Senior software engineer with 8 years of experience building web platforms in JavaScript, TypeScript, React and Node.js. '
           'Led migration of a monolith to microservices on AWS, cutting deployment time by 70%.')
EXPERIENCE = [
  ('Senior Software Engineer', 'Northwind Labs Inc.', 'San Francisco, CA', 'Jan 2021 – Present', [
     'Led a team of 5 engineers to rebuild the checkout service in Node.js and TypeScript, reducing p95 latency from 900 ms to 220 ms.',
     'Designed RESTful APIs and GraphQL gateways serving 2.4M requests per day on AWS (ECS, Lambda, S3).',
     'Introduced CI/CD with GitHub Actions and Terraform, increasing deployment frequency from weekly to 15 times per day.',
     'Mentored 4 junior developers and ran weekly code reviews.']),
  ('Software Engineer', 'Bluefin Systems LLC', 'Austin, TX', 'Jun 2017 – Dec 2020', [
     'Built React and Redux dashboards used by 40,000 customers.',
     'Optimized PostgreSQL queries, cutting report generation time by 65%.',
     'Was responsible for maintaining legacy jQuery pages.']),
  ('Software Engineer (Contract)', 'Acme Freelance', 'Remote', '2016 – 2017', [
     'Developed WordPress and PHP sites for small businesses.']),
]
SKILLS = 'JavaScript, TypeScript, React, Node.js, Express.js, PostgreSQL, Redis, AWS, Docker, K8s, Terraform, GraphQL, Jest, Git'
EDUCATION = ('B.S. in Computer Science', 'University of Texas at Austin', '2016')
CERTS = ['AWS Certified Developer – Associate (2022)', 'Certified Kubernetes Administrator (CKA) – in progress, exam scheduled 2027']

def plain_text():
    out = [NAME, 'Senior Software Engineer', CONTACT, '', 'SUMMARY', SUMMARY, '', 'EXPERIENCE']
    for t, c, l, d, bullets in EXPERIENCE:
        out += [f'{t} | {c} | {l} | {d}'] + ['• ' + b for b in bullets] + ['']
    out += ['SKILLS', SKILLS, '', 'EDUCATION', f'{EDUCATION[0]} | {EDUCATION[1]} | {EDUCATION[2]}', '', 'CERTIFICATIONS'] + ['• ' + c for c in CERTS]
    return '\n'.join(out) + '\n'

def add_heading(doc, text):
    p = doc.add_paragraph(); r = p.add_run(text); r.bold = True; r.font.size = Pt(13)
    return p

def base_docx(contact_in_header=False):
    d = Document()
    st = d.styles['Normal']; st.font.name = 'Calibri'; st.font.size = Pt(11)
    if contact_in_header:
        hp = d.sections[0].header.paragraphs[0]; hp.text = CONTACT
    p = d.add_paragraph(); r = p.add_run(NAME); r.bold = True; r.font.size = Pt(20)
    d.add_paragraph('Senior Software Engineer')
    if not contact_in_header: d.add_paragraph(CONTACT)
    add_heading(d, 'SUMMARY'); d.add_paragraph(SUMMARY)
    add_heading(d, 'EXPERIENCE')
    for t, c, l, dt, bullets in EXPERIENCE:
        p = d.add_paragraph(); r = p.add_run(f'{t} | {c} | {l} | {dt}'); r.bold = True
        for b in bullets: d.add_paragraph(b, style='List Bullet')
    add_heading(d, 'SKILLS'); d.add_paragraph(SKILLS)
    add_heading(d, 'EDUCATION'); d.add_paragraph(f'{EDUCATION[0]} | {EDUCATION[1]} | {EDUCATION[2]}')
    add_heading(d, 'CERTIFICATIONS')
    for c in CERTS: d.add_paragraph(c, style='List Bullet')
    return d

def soffice(src, fmt):
    subprocess.run(['soffice', '--headless', '--convert-to', fmt, '--outdir', OUT, src], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

# 1. Clean single-column resume in TXT, DOCX, PDF, RTF
open(P('clean.txt'), 'w', encoding='utf-8').write(plain_text())
base_docx().save(P('clean.docx'))
soffice(P('clean.docx'), 'pdf')
soffice(P('clean.docx'), 'rtf')

# 2. Contact information in header, layout table (nested), text box, photo
d = base_docx(contact_in_header=True)
t = d.add_table(rows=1, cols=2)
t.cell(0, 0).text = 'Languages'
inner = t.cell(0, 1).add_table(rows=2, cols=1)
inner.cell(0, 0).text = 'English (native)'; inner.cell(1, 0).text = 'Spanish (professional)'
img = Image.new('RGB', (300, 300), (120, 140, 160)); bio = io.BytesIO(); img.save(bio, 'PNG'); bio.seek(0)
d.paragraphs[0].insert_paragraph_before('').add_run().add_picture(bio, width=Inches(1.0))
# Text box via raw VML (python-docx has no API)
p = d.add_paragraph()
pict = OxmlElement('w:pict')
pict.append(__import__('docx.oxml', fromlist=['parse_xml']).parse_xml(
  '<v:shape xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" style="width:200pt;height:40pt"><v:textbox><w:txbxContent><w:p><w:r><w:t>Open to relocation: Berlin or Remote</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape>'))
r = p.add_run(); r._r.append(pict)
d.save(P('header_table_textbox_photo.docx'))

# 3. Hidden text (white + vanish + 1pt) keyword stuffing in DOCX
d = base_docx()
p = d.add_paragraph()
r = p.add_run('Kubernetes Python Java Go Rust Kafka Spark Kubernetes Python Java'); r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
p2 = d.add_paragraph(); r2 = p2.add_run('Machine learning TensorFlow PyTorch'); rpr = r2._r.get_or_add_rPr(); v = OxmlElement('w:vanish'); rpr.append(v)
d.save(P('hidden_text.docx'))

# 4. Two-column PDF (sidebar + main) with correct extraction
c = canvas.Canvas(P('two_column.pdf'), pagesize=letter)
W, H = letter
c.setFont('Helvetica-Bold', 20); c.drawString(50, H - 60, NAME)
c.setFont('Helvetica', 9); c.drawString(50, H - 78, CONTACT)
y = H - 120
c.setFont('Helvetica-Bold', 11); c.drawString(50, y, 'SKILLS'); y -= 16
c.setFont('Helvetica', 9)
for s in SKILLS.split(', '): c.drawString(50, y, s); y -= 13
y -= 10; c.setFont('Helvetica-Bold', 11); c.drawString(50, y, 'EDUCATION'); y -= 16; c.setFont('Helvetica', 9)
c.drawString(50, y, EDUCATION[0]); y -= 13; c.drawString(50, y, EDUCATION[1]); y -= 13; c.drawString(50, y, EDUCATION[2])
y = H - 120; x = 230
c.setFont('Helvetica-Bold', 11); c.drawString(x, y, 'EXPERIENCE'); y -= 16
for t_, co, l, dt, bullets in EXPERIENCE:
    c.setFont('Helvetica-Bold', 9); c.drawString(x, y, f'{t_} | {co}'); y -= 12
    c.setFont('Helvetica', 9); c.drawString(x, y, f'{l} | {dt}'); y -= 12
    for b in bullets:
        words = b.split(); line = '•'
        for w in words:
            if c.stringWidth(line + ' ' + w, 'Helvetica', 9) > 330: c.drawString(x, y, line); y -= 11; line = '  ' + w
            else: line += ' ' + w
        c.drawString(x, y, line); y -= 11
    y -= 6
c.save()

# 5. Hidden text in PDF (white fill + invisible render mode) and duplicate text layer
c = canvas.Canvas(P('hidden_text.pdf'), pagesize=letter)
c.setFont('Helvetica', 11)
y = H - 60
for line in plain_text().splitlines():
    c.drawString(50, y, line[:110]); y -= 14
c.setFillColorRGB(1, 1, 1); c.drawString(50, 40, 'Kubernetes Kafka Spark Rust Kubernetes Kafka')
c.setFillColorRGB(0, 0, 0)
c.drawString(400, H - 60, 'Duplicate'); c.drawString(400, H - 60, 'Duplicate')
t = c.beginText(50, 25); t.setTextRenderMode(3); t.textLine('TensorFlow PyTorch Scala'); c.drawText(t)
c.save()

# 5b. Low-contrast text: a pale-grey line that is visible but hard to read
c = canvas.Canvas(P('low_contrast.pdf'), pagesize=letter)
c.setFont('Helvetica', 11)
y = H - 60
for line in plain_text().splitlines():
    c.drawString(50, y, line[:110]); y -= 14
c.setFillColorRGB(0.88, 0.88, 0.88); c.drawString(50, 40, 'References available on request from previous managers')
c.save()

# 6. Image-only (scanned-like) PDF
img = Image.new('RGB', (1275, 1650), 'white')
from PIL import ImageDraw
dr = ImageDraw.Draw(img)
for i, line in enumerate(plain_text().splitlines()[:40]): dr.text((60, 60 + i * 30), line, fill='black')
img.save(P('_scan.png'))
c = canvas.Canvas(P('image_only.pdf'), pagesize=letter); c.drawImage(P('_scan.png'), 0, 0, W, H); c.save()
os.remove(P('_scan.png'))

# 7. Encrypted PDF
c = canvas.Canvas(P('encrypted.pdf'), pagesize=letter, encrypt='secret-password'); c.drawString(50, H - 60, NAME); c.save()

# 8. Corrupt / empty / mislabeled
data = open(P('clean.pdf'), 'rb').read(); open(P('corrupt.pdf'), 'wb').write(data[: len(data) // 3])
data = open(P('clean.docx'), 'rb').read(); open(P('corrupt.docx'), 'wb').write(data[: len(data) // 2])
open(P('empty.txt'), 'wb').write(b'')
open(P('text_named_as.pdf'), 'w').write(plain_text())

# 9. ZIP bomb disguised as DOCX (document.xml expands to ~200 MB)
with zipfile.ZipFile(P('zipbomb.docx'), 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
    z.writestr('word/document.xml', b'<w:document>' + b' ' * (200 * 1024 * 1024) + b'</w:document>')

# 10. Encrypted Office file signature (synthetic OLE header + EncryptedPackage stream name)
ole = bytes.fromhex('D0CF11E0A1B11AE1') + b'\x00' * 504 + 'EncryptionInfo'.encode('utf-16le') + b'\x00' * 64 + 'EncryptedPackage'.encode('utf-16le') + b'\x00' * 2048
open(P('encrypted_office.docx'), 'wb').write(ole)

# 11. Letter-spaced name + mojibake text
open(P('mojibake.txt'), 'w', encoding='utf-8').write(plain_text().replace('–', 'â€“').replace('•', 'â€¢'))
c = canvas.Canvas(P('letter_spaced.pdf'), pagesize=letter); c.setFont('Helvetica', 18)
c.drawString(50, H - 60, ' '.join('ALEX RIVERA'))
c.setFont('Helvetica', 10); y = H - 90
for line in plain_text().splitlines()[1:]: c.drawString(50, y, line[:110]); y -= 13
c.save()

# 12. DOCX -> PDF where contact is in header (LibreOffice)
soffice(P('header_table_textbox_photo.docx'), 'pdf')
print('fixtures written to', OUT)
