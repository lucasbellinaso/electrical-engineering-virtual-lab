// A link in a canvas note ([text](https://…)) needs no new syntax in .evlm: it is part of the note's text, so a note with a link goes
// into the text and back unchanged, and opening and saving keeps it byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';

test('a note with a link opens, saves back byte for byte and keeps its text', () => {
  const text = [
    'evlm 1', 'model notas', '  netlist', '    R1 = resistor(p=a, n=gnd, R=1)', '    V1 = vdc(p=a, n=gnd, V=1)', '  end',
    '  drawings',
    "    TXT1 = note(text=['Veja o [datasheet](https://exemplo.com/ds.pdf) do IGBT', 'e a [norma](https://exemplo.org/n?a=1&b=2)'], x=200, y=380)",
    '  end', 'end', '',
  ].join('\n');
  const doc = createEvlmDocument(text);
  assert.equal(doc.text, text);
  const note = doc.view.model.diagram.components.find((c) => c.id === 'TXT1');
  assert.equal(note.params.text, 'Veja o [datasheet](https://exemplo.com/ds.pdf) do IGBT\ne a [norma](https://exemplo.org/n?a=1&b=2)');
});
