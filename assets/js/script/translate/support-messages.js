import { parforMessage } from '../messages/parfor.js';
// Mensagens pt-BR dos erros de execução e de tradução do tradutor (support.js). Módulo sem dependências, para que a
// página (lint, idiomas) e o catálogo trilíngue (../messages/index.js) o carreguem sem trazer o runtime inteiro.

const q = (s) => `'${s}'`;

export const SUPPORT_MESSAGES_PT = {
  // Execução
  internalError: (p) => `Erro interno do EEVL Scripts: ${p.detail}`,
  recursionTooDeep: (p) => (p && p.limit ? `Recursão profunda demais: mais de ${p.limit} chamadas aninhadas de funções (em '${p.name}').` : 'Recursão profunda demais: o limite de chamadas aninhadas foi excedido.'),
  noOutput: (p) => `${q(p.name)} não devolve valor, mas o resultado foi usado numa expressão.`,
  outputNotAssigned: (p) => `A saída ${q(p.output)} da função ${q(p.name)} não foi atribuída antes do fim da função.`,
  outputsMissing: (p) => `A atribuição múltipla precisa de pelo menos ${p.index} valor(es), mas a expressão devolveu ${p.got}.`,
  scalarLogicalRequired: (p) => `Os operandos de ${q(p.op)} devem ser escalares lógicos. Para arranjos, use '${p.op === '&&' ? '&' : '|'}' ou all(...)/any(...).`,
  switchSubject: () => "A expressão do 'switch' deve ser um escalar ou um texto.",
  fieldAccess: (p) => `Não é possível acessar o campo ${q(p.name)} de ${p.type}: só estruturas e objetos 'sys' têm campos.`,
  fieldNotFound: (p) => `O objeto 'sys' não tem o campo ${q(p.name)}.`,
  argClass: (p) => `${q(p.func)}: o argumento ${q(p.name)} deve ser da classe ${p.expected}, mas é ${p.got}.`,
  argSize: (p) => `${q(p.func)}: o argumento ${q(p.name)} deve ter tamanho ${p.expected}, mas tem ${p.r}×${p.c}.`,
  argValidator: (p) => `${q(p.func)}: o argumento ${q(p.name)} não satisfaz ${p.validator}.`,
  // Compilação
  asyncAnonymous: () => 'No Fast Run, uma função anônima não pode chamar simulate ou validate (nem uma função que as chama); use uma função com nome ou o Run.',
  asyncHandle: (p) => `No Fast Run, um handle (@${p.name}) não pode apontar para simulate, validate ou uma função que as chama; chame-a pelo nome ou use o Run.`,
  nestedIndexAssign: () => 'Atribuição indexada aninhada, como a(1)(2) = x, não é suportada; use uma variável intermediária.',
  breakOutsideLoop: (p) => `'${p.word}' só pode ser usado dentro de um laço for ou while.`,
  endInFunctionCall: (p) => `'end' só vale dentro do índice de uma variável; aqui ${q(p.name)} é uma função.`,
  endOutsideIndex: () => "'end' só pode aparecer dentro de um índice, por exemplo A(end).",
  protectedName: (p) => `O nome '${p.name}' pertence a uma função existente. Escolha outro nome.`,
  duplicateFunction: (p) => `A função local ${q(p.name)} está definida mais de uma vez (primeira na linha ${p.line}).`,
  duplicateParam: (p) => `O nome ${q(p.name)} aparece mais de uma vez nos parâmetros da função ${q(p.func)}.`,
  varargUnsupported: (p) => `${q(p.name)} (varargin/varargout) não é suportado nesta versão; declare os parâmetros explicitamente.`,
  argumentsUnsupported: (p) => `Bloco 'arguments': ${p.what} não é suportado nesta versão.`,
  argumentsUnknownName: (p) => `Bloco 'arguments': ${q(p.name)} não é parâmetro da função ${q(p.func)}.`,
  namedArgNotSupported: (p) => `Argumento nomeado (${p.name}=...) não é suportado nesta versão; passe os valores por posição.`,
  handleQualified: (p) => `Handle para nome qualificado (@${p.name}) não é suportado nesta versão.`,
  persistentOutsideFunction: (p) => `'persistent' só pode ser usado dentro de uma função (a variável ${q(p.name)} está no nível do script).`,
  persistentConflict: (p) => `A variável ${q(p.name)} não pode ser persistente: já é parâmetro, saída ou foi atribuída antes da declaração 'persistent'.`,
  declAfterUse: (p) => `A variável ${q(p.name)} é declarada depois de já ter sido atribuída; declare antes do primeiro uso.`,
  nestingTooDeep: (p) => `O script tem aninhamento profundo demais (${p.depth} níveis; o máximo é ${p.max}). Divida a expressão ou o bloco em partes.`,
  nameCollision: (p) => `Os nomes ${q(p.a)} e ${q(p.b)} geram o mesmo identificador interno; renomeie um deles.`,
  parforFailed: p => parforMessage(p, 'pt-BR'),
  parforUnsupported: () => 'parfor exige atribuições independentes y(i), temporários locais e funções numéricas sem efeitos colaterais.',
  unsupportedMode: (p) => `Modo de tradução ${q(p.mode)} não é suportado por este tradutor ('debug' e 'fast').`,
  // Depuração (docs/SCRIPT-EXECUTION.md, "Depuração")
  noSection: (p) => `Não há seção (%%) na linha ${p.line}.`,
  emptySelection: () => 'A seleção está vazia: não há nada para executar.',
  badSelection: () => 'A seleção é inválida para este texto.',
  invalidExportFunction: (p) => `O nome ${q(p.name)} não pode ser usado como função exportada.`,
  unknownExportFunction: (p) => `A função exportada ${q(p.name)} não está definida no código.`,
  generatedCodeRejected: (p) => `O código gerado foi rejeitado pelo validador de segurança: ${p.detail}`,
};
