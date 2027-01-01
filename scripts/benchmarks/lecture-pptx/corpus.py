"""Presentations for the PPTX import trial, each one with what is known to be in it. Needs python-pptx and Pillow.

python3 corpus.py <folder>: writes aula-16x9.pptx, aula-4x3.pptx, the hostile files and expected.json.
"""
import copy, io, json, struct, sys, zipfile
from pathlib import Path

from lxml import etree
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.dml import MSO_THEME_COLOR
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Inches, Pt

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
M = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
A14 = 'http://schemas.microsoft.com/office/drawing/2010/main'
MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'


def picture(width=400, height=300):
    """Four quarters of known colours: a crop shows which part is seen."""
    image = Image.new('RGB', (width, height)); draw = ImageDraw.Draw(image)
    for (x, y), colour in {(0, 0): '#d62728', (1, 0): '#2ca02c', (0, 1): '#1f77b4', (1, 1): '#ff7f0e'}.items():
        draw.rectangle([x * width // 2, y * height // 2, (x + 1) * width // 2, (y + 1) * height // 2], fill=colour)
    data = io.BytesIO(); image.save(data, 'PNG'); data.seek(0); return data


def run(text): return f'<m:r><m:t>{text}</m:t></m:r>'
def frac(a, b): return f'<m:f><m:num>{a}</m:num><m:den>{b}</m:den></m:f>'
def rad(a): return f'<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>{a}</m:e></m:rad>'
def sub(a, b): return f'<m:sSub><m:e>{a}</m:e><m:sub>{b}</m:sub></m:sSub>'
def sup(a, b): return f'<m:sSup><m:e>{a}</m:e><m:sup>{b}</m:sup></m:sSup>'
def nary(char, low, high, body): return f'<m:nary><m:naryPr><m:chr m:val="{char}"/></m:naryPr><m:sub>{low}</m:sub><m:sup>{high}</m:sup><m:e>{body}</m:e></m:nary>'
def par(body, left='(', right=')'): return f'<m:d><m:dPr><m:begChr m:val="{left}"/><m:endChr m:val="{right}"/></m:dPr><m:e>{body}</m:e></m:d>'
def matrix(rows): return '<m:m>' + ''.join('<m:mr>' + ''.join(f'<m:e>{cell}</m:e>' for cell in row) + '</m:mr>' for row in rows) + '</m:m>'
def acc(char, body): return f'<m:acc><m:accPr><m:chr m:val="{char}"/></m:accPr><m:e>{body}</m:e></m:acc>'


# What each one says in LaTeX, to compare without spaces.
EQUATIONS = [
    ('corte', sub(run('f'), run('c')) + run('=') + frac(run('1'), run('2πRC')), r'f_{c}=\frac{1}{2\pi RC}'),
    ('raiz', run('x=') + frac(run('−b±') + rad(sup(run('b'), run('2')) + run('−4ac')), run('2a')), r'x=\frac{-b\pm\sqrt{b^{2}-4ac}}{2a}'),
    ('integral', run('X') + par(run('ω')) + run('=') + nary('∫', run('−∞'), run('∞'), run('x') + par(run('t')) + sup(run('e'), run('−jωt')) + run('dt')), r'X\left(\omega\right)=\int_{-\infty}^{\infty}x\left(t\right)e^{-j\omega t}dt'),
    ('soma', nary('∑', run('n=0'), run('N−1'), sub(run('a'), run('n'))), r'\sum_{n=0}^{N-1}a_{n}'),
    ('matriz', run('A=') + par(matrix([[run('1'), run('0')], [run('α'), run('β')]]), '[', ']'), r'A=\left[\begin{matrix}1&0\\\alpha&\beta\end{matrix}\right]'),
    ('vetor', acc('⃗', run('F')) + run('=q') + acc('⃗', run('E')), r'\vec{F}=q\vec{E}'),
]


def equation(paragraph, omml, fallback='[equação]', display=False):
    inner = f'<m:oMathPara xmlns:m="{M}"><m:oMath>{omml}</m:oMath></m:oMathPara>' if display else f'<m:oMath xmlns:m="{M}">{omml}</m:oMath>'
    paragraph._p.append(etree.fromstring(f'<a14:m xmlns:a14="{A14}">{inner}</a14:m>'))


def alternate(shape, text):
    """As PowerPoint does: the shape with the equation goes in mc:Choice, and a picture or text for who does not know it in mc:Fallback."""
    element = shape._element; parent = element.getparent(); place = parent.index(element)
    block = etree.SubElement(parent, f'{{{MC}}}AlternateContent', nsmap={'mc': MC, 'a14': A14}); parent.remove(block); parent.insert(place, block)
    choice = etree.SubElement(block, f'{{{MC}}}Choice'); choice.set('Requires', 'a14')
    other = copy.deepcopy(element); choice.append(element)
    for found in other.iter(f'{{{A14}}}m'): found.getparent().remove(found); break
    for t in other.iter(qn('a:t')): t.text = text
    etree.SubElement(block, f'{{{MC}}}Fallback').append(other)


def lesson(path, width, height):
    deck = Presentation(); deck.slide_width, deck.slide_height = width, height
    k = width / Inches(10)
    def at(x, y, w, h): return [Emu(int(v * k)) for v in (Inches(x), Inches(y), Inches(w), Inches(h))]
    expected = []
    # 1. Title: position, size and colour come from the layout and the master.
    slide = deck.slides.add_slide(deck.slide_layouts[0])
    slide.shapes.title.text = 'Filtros analógicos: introdução à atenuação'
    slide.placeholders[1].text = 'Prof. João Ção — Alegrete'
    slide.notes_slide.notes_text_frame.text = 'Começar pela pergunta: o que é um filtro?\nMostrar o osciloscópio.'
    expected.append({'what': 'herança e notas', 'texts': ['Filtros analógicos: introdução à atenuação', 'Prof. João Ção — Alegrete'], 'notes': 'Começar pela pergunta: o que é um filtro?\nMostrar o osciloscópio.'})
    # 2. Lists, levels and formats.
    slide = deck.slides.add_slide(deck.slide_layouts[1]); slide.shapes.title.text = 'Formatação'
    frame = slide.placeholders[1].text_frame; frame.text = 'Primeiro nível'
    for text, level in (('Segundo nível', 1), ('Terceiro nível', 2), ('Volta ao primeiro', 0)): p = frame.add_paragraph(); p.text = text; p.level = level
    p = frame.add_paragraph()
    for text, change in (('negrito', 'bold'), (' e ', None), ('itálico', 'italic'), (' e ', None), ('sublinhado', 'underline')):
        r = p.add_run(); r.text = text
        if change: setattr(r.font, change, True)
    p = frame.add_paragraph(); r = p.add_run(); r.text = 'vermelho 28'; r.font.color.rgb = RGBColor(0xC0, 0, 0); r.font.size = Pt(28)
    r = p.add_run(); r.text = ' tema'; r.font.color.theme_color = MSO_THEME_COLOR.ACCENT_1
    p = frame.add_paragraph(); p.alignment = PP_ALIGN.CENTER; r = p.add_run(); r.text = 'H'; r = p.add_run(); r.text = '2'; r.font._element.set('baseline', '-25000'); r = p.add_run(); r.text = 'O e x'; r = p.add_run(); r.text = '2'; r.font._element.set('baseline', '30000')
    expected.append({'what': 'lista e formatos', 'levels': [0, 1, 2, 0], 'bold': 'negrito', 'italic': 'itálico', 'underline': 'sublinhado', 'colour': '#c00000', 'size': 28, 'theme': '#4f81bd', 'subscript': '2', 'superscript': '2', 'align': 'center'})
    # 3. Pictures: whole, cropped, turned and mirrored.
    slide = deck.slides.add_slide(deck.slide_layouts[6]); boxes = []
    whole = slide.shapes.add_picture(picture(), *at(.5, .5, 4, 3)); whole._element.nvPicPr.cNvPr.set('descr', 'Quatro quadrantes coloridos')
    cropped = slide.shapes.add_picture(picture(), *at(5, .5, 2, 1.5)); cropped.crop_left, cropped.crop_top = .5, .5
    turned = slide.shapes.add_picture(picture(), *at(5, 3, 2, 1.5)); turned.rotation = 30
    mirrored = slide.shapes.add_picture(picture(), *at(7.5, 3, 2, 1.5)); mirrored._element.spPr.find(qn('a:xfrm')).set('flipH', '1')
    expected.append({'what': 'imagens', 'pictures': 4, 'crop': [.5, .5, 0, 0], 'rotation': 30, 'flip': True, 'alt': 'Quatro quadrantes coloridos'})
    # 4. Shapes, line with arrow, connector and a group inside a group, with its own scale.
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    box = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, *at(.5, .5, 2, 1)); box.text_frame.text = 'Entrada'; box.fill.solid(); box.fill.fore_color.rgb = RGBColor(0xFF, 0xE0, 0x80); box.line.color.rgb = RGBColor(0, 0, 0x80); box.line.width = Pt(3)
    ball = slide.shapes.add_shape(MSO_SHAPE.OVAL, *at(4, .5, 2, 1)); ball.text_frame.text = 'Saída'
    link = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, *at(2.5, 1, 4, 1)); link.begin_connect(box, 3); link.end_connect(ball, 1)
    etree.SubElement(link.line._get_or_add_ln(), qn('a:tailEnd')).set('type', 'triangle')
    group = slide.shapes.add_group_shape(); first = group.shapes.add_shape(MSO_SHAPE.RECTANGLE, *at(1, 3, 1, 1)); first.text_frame.text = 'A'
    inner = group.shapes.add_group_shape(); second = inner.shapes.add_shape(MSO_SHAPE.ISOSCELES_TRIANGLE, *at(3, 3, 1, 1)); second.text_frame.text = 'B'
    frame = group._element.grpSpPr.find(qn('a:xfrm')); frame.find(qn('a:off')).set('x', str(int(Inches(5) * k))); frame.find(qn('a:ext')).set('cx', str(int(Inches(1.5) * k))); frame.find(qn('a:ext')).set('cy', str(int(Inches(.5) * k)))
    expected.append({'what': 'formas e grupos', 'shapes': ['Entrada', 'Saída', 'A', 'B'], 'arrow': True, 'fill': '#ffe080', 'line': '#000080',
                     # In inches of a slide 10 wide: the group was moved to 5 and made half as big.
                     'grouped': {'A': [5, 3, .5, .5], 'B': [6, 3, .5, .5]}})
    # 5. Equations of Office, in the middle of a text and alone.
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    for index, (name, omml, _) in enumerate(EQUATIONS):
        shape = slide.shapes.add_textbox(*at(.5, .3 + index * .9, 8, .8)); p = shape.text_frame.paragraphs[0]
        r = p.add_run(); r.text = f'{name}: '; equation(p, omml); alternate(shape, f'{name} (figura)')
    expected.append({'what': 'equações', 'latex': [latex for *_, latex in EQUATIONS]})
    # 6. Table, chart and links, one of them hostile.
    slide = deck.slides.add_slide(deck.slide_layouts[5]); slide.shapes.title.text = 'Tabela, gráfico e links'
    table = slide.shapes.add_table(3, 3, *at(.5, 1.8, 4, 1.5)).table
    for row in range(3):
        for column in range(3): table.cell(row, column).text = f'c{row}{column}'
    data = CategoryChartData(); data.categories = ['a', 'b', 'c']; data.add_series('Ganho', (1.5, 2.5, 3.5))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, *at(5, 1.8, 4, 3), data)
    shape = slide.shapes.add_textbox(*at(.5, 4, 4, 1)); p = shape.text_frame.paragraphs[0]
    for text, address in (('site', 'https://www.unipampa.edu.br/'), (' mau', 'javascript:alert(1)')): r = p.add_run(); r.text = text; r.hyperlink.address = address
    expected.append({'what': 'tabela, gráfico e links', 'cells': [f'c{row}{column}' for row in range(3) for column in range(3)], 'chart': [1.5, 2.5, 3.5], 'link': 'https://www.unipampa.edu.br/', 'bad': 'javascript:alert(1)'})
    # 7. Hidden, with a background of its own and a gradient.
    slide = deck.slides.add_slide(deck.slide_layouts[6]); slide._element.set('show', '0')
    fill = slide.background.fill; fill.solid(); fill.fore_color.rgb = RGBColor(0x10, 0x20, 0x40)
    shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, *at(1, 1, 3, 2)); shape.fill.gradient(); shape.text_frame.text = 'Degradê'
    expected.append({'what': 'oculto e fundo', 'hidden': True, 'background': '#102040'})
    deck.save(path)
    return {'size': [width / 12700, height / 12700], 'slides': expected}


def rewrite(source, target, change):
    """The same package with some parts changed: change(name, data) → data, None to leave it out, or a list of (name, data)."""
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as new:
        for name in old.namelist():
            result = change(name, old.read(name))
            if result is None: continue
            for part, data in result if isinstance(result, list) else [(name, result)]: new.writestr(part, data)


expected = {'aula-16x9': lesson(OUT / 'aula-16x9.pptx', Inches(13.333), Inches(7.5)), 'aula-4x3': lesson(OUT / 'aula-4x3.pptx', Inches(10), Inches(7.5))}
base = OUT / 'aula-4x3.pptx'
SLIDE = 'ppt/slides/slide1.xml'
# Hostile: none of them may ask the network, run something, hang or take the memory.
rewrite(base, OUT / 'mau-externa.pptx', lambda name, data: data.replace(b'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"', b'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://eevl-teste.invalid/espiao.png" TargetMode="External"') if name.endswith('slide3.xml.rels') else data)
rewrite(base, OUT / 'mau-html.pptx', lambda name, data: data.replace('Filtros analógicos'.encode(), b'&lt;img src=x onerror=&quot;window.__mau=1&quot;&gt;&lt;script&gt;window.__mau=1&lt;/script&gt;') if name == SLIDE else data)
rewrite(base, OUT / 'mau-estilo.pptx', lambda name, data: data.replace(b'typeface="+mn-lt"', b'typeface="x;} body{background:url(http://eevl-teste.invalid/css)} .a{b:&quot;&gt;&lt;img src=x onerror=window.__mau=1&gt;"').replace(b'val="C00000"', b'val="C00000;background:url(http://eevl-teste.invalid/cor)"') if name.startswith(('ppt/slide', 'ppt/theme')) else data)
rewrite(base, OUT / 'mau-svg.pptx', lambda name, data: [(name, data), ('ppt/media/mau.svg', b'<svg xmlns="http://www.w3.org/2000/svg" onload="window.__mau=1"><script>window.__mau=1</script><image href="http://eevl-teste.invalid/svg.png"/></svg>')] if name == SLIDE else data.replace(b'../media/image1.png', b'../media/mau.svg') if name.endswith('slide3.xml.rels') else data.replace(b'<Default Extension="png"', b'<Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="png"') if name == '[Content_Types].xml' else data)
rewrite(base, OUT / 'mau-entidades.pptx', lambda name, data: data.replace(b"<p:sld ", b'<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;">]><p:sld ', 1).replace('Filtros'.encode(), b'&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;') if name == SLIDE else data)
rewrite(base, OUT / 'mau-xml.pptx', lambda name, data: data[:len(data) // 2] if name == SLIDE else data)
rewrite(base, OUT / 'mau-fundo.pptx', lambda name, data: data.replace(b'</p:spTree>', b'<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' * 20000 + b'</p:grpSp>' * 20000 + b'</p:spTree>') if name == SLIDE else data)
rewrite(base, OUT / 'mau-bomba.pptx', lambda name, data: [(name, data), ('ppt/media/bomba.bin', bytes(400 * 1024 * 1024))] if name == SLIDE else data.replace(b'../media/image1.png', b'../media/bomba.bin') if name.endswith('slide3.xml.rels') else data)
rewrite(base, OUT / 'mau-ciclo.pptx', lambda name, data: data.replace(b'../slideMasters/slideMaster1.xml', b'../slideLayouts/slideLayout1.xml') if name.endswith('slideLayout1.xml.rels') else data)
(OUT / 'mau-cortado.pptx').write_bytes(base.read_bytes()[:30000])
(OUT / 'mau-nada.pptx').write_bytes(b'isto nao e um pptx')
(OUT / 'expected.json').write_text(json.dumps(expected, ensure_ascii=False, indent=1))
print(*sorted(f'{p.name} {p.stat().st_size}' for p in OUT.iterdir()), sep='\n')
