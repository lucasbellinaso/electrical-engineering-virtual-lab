"""What is in each presentation, read straight from its XML, without any of the libraries: python3 -I truth.py <folder> > truth.json.

The text of a slide is all its a:t in the order of the file, without what is only for who does not know the content (mc:Fallback). `text` joins the slides, without spaces.
`slideTexts` has one for each slide. `slidePictures` has, for each p:pic of each slide, its type and the SHA-256 of its file. `slideAround` is the text that the slide shows and is written in other parts: its layout, its master, its SmartArt. `sha256` is of the presentation."""
import hashlib, json, posixpath, re, sys, zipfile
from pathlib import Path
from lxml import etree

A, P, MC, R = ('{http://schemas.openxmlformats.org/' + x + '}' for x in ('drawingml/2006/main', 'presentationml/2006/main', 'markup-compatibility/2006', 'officeDocument/2006/relationships'))
found = {}
for path in sorted(Path(sys.argv[1]).rglob('*.pptx')):
    name, head = str(path.relative_to(sys.argv[1])), {'bytes': path.stat().st_size, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
    try:
        with zipfile.ZipFile(path) as z:
            parse = lambda part: etree.fromstring(z.read(part), etree.XMLParser(resolve_entities=False, no_network=True))
            def related(part):
                folder, base = posixpath.split(part)
                try: items = parse(f'{folder}/_rels/{base}.rels')
                except KeyError: return {}
                return {r.get('Id'): (r.get('Target') if r.get('TargetMode') == 'External' else posixpath.normpath(posixpath.join('/' + folder, r.get('Target'))).lstrip('/'), r.get('TargetMode') == 'External') for r in items}
            rels = related('ppt/presentation.xml')
            slides = [rels[s.get(R + 'id')][0] for s in parse('ppt/presentation.xml').iter(P + 'sldId')]
            texts, pictures, around = [], [], []
            def written(part):
                try: return [re.sub(r'\s+', '', ''.join(t.text or '' for t in p.iter(A + 't'))) for p in parse(part).iter(A + 'p')]
                except (KeyError, etree.XMLSyntaxError): return []
            for part in slides:
                root = parse(part); media = related(part)
                for other in list(root.iter(MC + 'Fallback')): other.getparent().remove(other)
                texts.append(re.sub(r'\s+', '', ''.join(t.text or '' for t in root.iter(A + 't')))); own = []
                for pic in root.iter(P + 'pic'):
                    blip = pic.find(P + 'blipFill/' + A + 'blip'); key = blip.get(R + 'embed') if blip is not None else None
                    target, external = media.get(key, (None, False))
                    if target is None or external: own.append(['external' if external or (blip is not None and blip.get(R + 'link')) else 'none', None]); continue
                    try: own.append([posixpath.splitext(target)[1][1:].lower(), hashlib.sha256(z.read(target)).hexdigest()])
                    except KeyError: own.append(['none', None])
                pictures.append(own)
                layouts = [t for t, e in media.values() if not e and t.startswith('ppt/slideLayouts/')]; masters = [t for layout in layouts for t, e in related(layout).values() if not e and t.startswith('ppt/slideMasters/')]
                around.append([text for other in layouts + masters + [t for t, e in media.values() if not e and t.startswith('ppt/diagrams/') and re.search(r'/(data|drawing)\d*\.xml$', t)] for text in written(other) if text])
            found[name] = {**head, 'slides': len(slides), 'text': ''.join(texts), 'pictures': sum(map(len, pictures)), 'slideTexts': texts, 'slidePictures': pictures, 'slideAround': around}
    except Exception as error: found[name] = {**head, 'error': type(error).__name__}
print(json.dumps(found, ensure_ascii=False))
