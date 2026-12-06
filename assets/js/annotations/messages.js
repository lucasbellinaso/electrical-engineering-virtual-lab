const LABELS = {
  'pt-BR': {pointer:'Ponteiro', pen:'Caneta', highlight:'Marca-texto', line:'Linha', arrow:'Seta', box:'Caixa', text:'Texto', undo:'Desfazer', clear:'Limpar anotações', ink:'Cor do traço', marker:'Cor do marca-texto', colors:['Amarelo','Verde','Azul-claro','Rosa','Vermelho'], surface:'Área de anotações', input:'Texto da anotação'},
  en: {pointer:'Pointer', pen:'Pen', highlight:'Highlight', line:'Line', arrow:'Arrow', box:'Box', text:'Text', undo:'Undo', clear:'Clear annotations', ink:'Stroke color', marker:'Highlight color', colors:['Yellow','Green','Light blue','Pink','Red'], surface:'Annotation area', input:'Annotation text', limit:'Annotation limit reached or invalid document. The change was not applied.'},
  es: {pointer:'Puntero', pen:'Pluma', highlight:'Resaltador', line:'Línea', arrow:'Flecha', box:'Cuadro', text:'Texto', undo:'Deshacer', clear:'Borrar anotaciones', ink:'Color del trazo', marker:'Color del resaltador', colors:['Amarillo','Verde','Azul claro','Rosa','Rojo'], surface:'Área de anotaciones', input:'Texto de la anotación'}
};
LABELS['pt-BR'].limit = 'Limite de anotações atingido ou documento inválido. A alteração não foi aplicada.';
LABELS.es.limit = 'Límite de anotaciones alcanzado o documento inválido. No se aplicó el cambio.';
LABELS['pt-BR'].eraser = 'Borracha'; LABELS.en.eraser = 'Eraser'; LABELS.es.eraser = 'Borrador';
LABELS['pt-BR'].circle = 'Círculo'; LABELS.en.circle = 'Circle'; LABELS.es.circle = 'Círculo';
LABELS['pt-BR'].size = 'Tamanho do texto'; LABELS.en.size = 'Text size'; LABELS.es.size = 'Tamaño del texto';
LABELS['pt-BR'].sizes = ['Normal','Grande','Muito grande']; LABELS.en.sizes = ['Normal','Large','Extra large']; LABELS.es.sizes = ['Normal','Grande','Muy grande'];
LABELS['pt-BR'].colors.push('Preto','Branco'); LABELS.en.colors.push('Black','White'); LABELS.es.colors.push('Negro','Blanco');
LABELS['pt-BR'].palette = 'Cores'; LABELS.en.palette = 'Colors'; LABELS.es.palette = 'Colores';
export const ANNOTATION_LABELS = LABELS;
