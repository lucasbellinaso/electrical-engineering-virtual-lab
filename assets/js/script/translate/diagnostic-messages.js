// Mensagens pt-BR dos diagnósticos estáticos (diagnostics.js). Módulo sem dependências, como support-messages.js; os textos
// en e es estão em messages/catalog-en.js e catalog-es.js (chave `diagnostics`), com os mesmos códigos e parâmetros.

const q = (s) => `'${s}'`;
const example = (p) => (p.dims >= 2 ? `${p.name} = zeros(m, n)` : `${p.name} = zeros(1, n)`);

export const DIAGNOSTIC_MESSAGES_PT = {
  growInLoop: (p) => (p.form === 'end'
    ? `${q(p.name)} cresce a cada volta do laço (${p.name}(end+1) = ...): o vetor é realocado e copiado em cada passo. Se o tamanho final é conhecido, pré-aloque antes do laço, por exemplo ${example(p)} ou real ${example(p)}.`
    : `${q(p.name)} é criada ou ampliada por indexação dentro do laço sem pré-alocação: a memória é realocada a cada passo. Pré-aloque antes do laço, por exemplo ${example(p)} ou real ${example(p)}.`),
  undefinedBeforeUse: (p) => `${q(p.name)} não é uma variável atribuída antes deste ponto nem uma função do script ou do registro (nome digitado errado?). Chegar a esta linha dá erro.`,
  commandAmbiguous: (p) => `${q(p.text)} é lido como sintaxe de comando, ${p.name}('...'), porque ${q(p.name)} não é variável neste ponto. Se queria uma expressão, defina ${q(p.name)} antes ou ponha espaço depois do operador (por exemplo ${p.name} - 1).`,
  shadowsFunction: (p) => (p.name === 'i' || p.name === 'j'
    ? `${q(p.name)} também é a unidade imaginária; depois desta atribuição ${q(p.name)} deixa de valer a unidade imaginária neste script.`
    : `Atribuir a ${q(p.name)} esconde a função de mesmo nome: ${p.name}(...) passa a indexar a variável. Escolha outro nome.`),
  unusedVariable: (p) => `${q(p.name)} recebe um valor mas nunca é lida. Remova-a, use-a ou termine a linha sem ';' para exibi-la.`,
};
