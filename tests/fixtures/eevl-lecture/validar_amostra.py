"""Verifica somente os arquivos de exemplo. A análise é feita sem executar HTML."""

from copy import deepcopy
from pathlib import Path
import unittest

from lxml import html


ROOT = Path(__file__).resolve().parent
IDS = ('mapa-do-experimento', 'atualizacao-perdida', 'referencias-e-alcance')
TAGS = frozenset('section h2 table thead tbody tr th td code p strong pre ul li a aside'.split())


def read_document(filename):
    return html.document_fromstring((ROOT / filename).read_text(encoding='utf-8'))


def find_slides(document, proposed=False):
    mains = document.xpath('/html/body/main')
    if len(mains) != 1:
        raise ValueError('Esperado um conteúdo principal.')
    main = mains[0]
    if not proposed:
        return main.xpath('./section[@class="slide"]')

    if main.get('data-eevl-lecture-version') != '1':
        raise ValueError('Versão de amostra desconhecida.')
    slides = list(main)
    identifiers = [slide.get('data-slide-id') for slide in slides]
    if any(slide.tag != 'section' for slide in slides) or any(not value for value in identifiers):
        raise ValueError('Cada slide precisa de uma seção e um identificador.')
    if len(set(identifiers)) != len(identifiers):
        raise ValueError('Identificador de slide repetido.')
    if any(node.tag not in TAGS for slide in slides for node in slide.iter()):
        raise ValueError('Elemento fora da convenção desta amostra.')
    return slides


def meaningful_text(value):
    """Ignora espaços usados apenas para indentar o HTML entre elementos."""
    return value if value and value.strip() else ''


def content(node):
    """Compara semântica e texto literal, inclusive espaços em blocos de código."""
    if node.tag == 'pre':
        return 'pre', node.text_content()

    role = node.get('data-role') or ('speaker-note' if node.get('class') == 'note' else None)
    if role == 'speaker-note':
        return 'speaker-note', node.text_content()

    children = list(node)
    if node.tag == 'table':
        children = node.xpath('./tr | ./thead/tr | ./tbody/tr')
    return (
        node.tag,
        node.get('href'),
        meaningful_text(node.text),
        tuple((content(child), meaningful_text(child.tail)) for child in children),
    )


class AmostraLecture(unittest.TestCase):
    def setUp(self):
        self.original = read_document('amostra_original.html')
        self.proposta = read_document('amostra_lecture_proposta.html')
        self.slides_originais = find_slides(self.original)
        self.slides = find_slides(self.proposta, proposed=True)

    def test_ordem_e_identificadores(self):
        self.assertEqual(tuple(slide.get('data-slide-id') for slide in self.slides), IDS)
        self.assertEqual([slide.findtext('h2') for slide in self.slides], [
            '3. Mapa do experimento',
            '12. Duas edições: uma atualização perdida',
            '22. Referências técnicas e alcance',
        ])

    def test_texto_e_estrutura_equivalem_ao_recorte_original(self):
        self.assertEqual(list(map(content, self.slides)), list(map(content, self.slides_originais)))

    def test_cabecalho_tres_colunas_e_cinco_linhas(self):
        table = self.slides[0].find('table')
        self.assertEqual([cell.text_content() for cell in table.xpath('./thead/tr/th')],
                         ['Papel', 'Caminho', 'Função'])
        self.assertEqual([len(row.findall('td')) for row in table.xpath('./tbody/tr')], [3] * 5)

    def test_codigo_preserva_quebras_barras_aspas_e_redirecionamento(self):
        expected = [code.text_content() for code in self.slides_originais[1].xpath('./pre/code')]
        actual = [code.text_content() for code in self.slides[1].xpath('./pre/code')]
        self.assertEqual(len(actual), 4)
        self.assertEqual(actual, expected)
        self.assertIn(r"\nlimite_mbps=400\n", actual[1])
        self.assertIn("' > /mnt/telecom-lab/", actual[1])
        self.assertEqual(actual[2].count('\n'), 1)

    def test_notas_e_links(self):
        notes = self.slides[2].xpath('./aside[@data-role="speaker-note"]')
        self.assertEqual(len(notes), 1)
        original_note = self.slides_originais[2].xpath('./div[@class="note"]')[0]
        self.assertEqual(notes[0].text_content(), original_note.text_content())
        expected_links = [(link.text_content(), link.get('href')) for link in self.slides_originais[2].xpath('.//a')]
        self.assertEqual(len(expected_links), 3)
        self.assertEqual([(link.text_content(), link.get('href')) for link in self.slides[2].xpath('.//a')],
                         expected_links)

    def test_edicao_serializacao_e_reabertura(self):
        draft = deepcopy(self.proposta)
        table, code, refs = find_slides(draft, proposed=True)
        table.xpath('./table/tbody/tr[1]/td[3]')[0].text = 'Configuração de referência'
        refs.xpath('./aside')[0].text = 'Nota revisada pelo professor.'
        reopened = html.document_fromstring(html.tostring(draft, method='html', encoding='unicode'))
        final = find_slides(reopened, proposed=True)
        self.assertEqual(tuple(slide.get('data-slide-id') for slide in final), IDS)
        self.assertEqual(final[0].xpath('./table/tbody/tr[1]/td[3]')[0].text, 'Configuração de referência')
        self.assertEqual(final[2].xpath('./aside')[0].text, 'Nota revisada pelo professor.')
        self.assertEqual(content(final[1]), content(code))
        self.assertEqual(list(map(content, final)), list(map(content, (table, code, refs))))

    def test_rejeita_versao_desconhecida(self):
        self.proposta.xpath('/html/body/main')[0].set('data-eevl-lecture-version', '99')
        with self.assertRaisesRegex(ValueError, 'Versão de amostra'):
            find_slides(self.proposta, proposed=True)

    def test_rejeita_identificadores_repetidos(self):
        self.slides[1].set('data-slide-id', IDS[0])
        with self.assertRaisesRegex(ValueError, 'Identificador de slide repetido'):
            find_slides(self.proposta, proposed=True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
