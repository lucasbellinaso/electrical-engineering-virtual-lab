# Linguagem EEVL: modelagem e Script Studio

Este documento relaciona duas frentes distintas. Nesta branch, baseada em `5178730`,
a linguagem de modelagem é uma **proposta**, sem implementação de `model`, `netlist`
ou motor genérico de simulação. A especificação conceitual, exemplos e questões em
aberto estão em [MODELING-LANGUAGE.md](MODELING-LANGUAGE.md); a apresentação está em
[language.html](../language.html). Os exemplos de modelagem são ilustrativos, não
programas executáveis nesta branch.

O SISO desta branch possui parsers internos para campos específicos; os modelos e as
funções numéricas importáveis estão descritos em [API.md](API.md). A existência dessas
funções não constitui um ambiente de scripts nem garante compatibilidade MATLAB/Octave.

## Referência de implementação: Script Studio

Uma linha posterior do projeto, no commit fixo [`071c41a`](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/commit/071c41a3c0288cce6eaf1594f8896bbea0a81140),
contém o **Script Studio experimental**, com linguagem matemática, editor e execução
em Worker. Essa implementação não está nesta branch e não implementa, por esse fato,
a proposta de modelagem. Sua documentação versionada é a referência para o que está
implementado e suas limitações:

- [Visão e decisões do Studio](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-STUDIO.md)
- [Gramática](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-GRAMMAR.md) e [runtime e funções](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-RUNTIME.md)
- [Tradução e execução](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-EXECUTION.md), [estado e pendências](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-STUDIO-STATUS.md)
- [Código da linguagem](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/assets/js/script) e [página experimental](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/experiments/script-studio)

O Studio traduz a AST para um módulo JavaScript gerado e validado, carregado em Worker
por Blob, sob a política CSP descrita na documentação de execução. Não se deve confundir
esse caminho controlado com execução de JavaScript arbitrário do usuário. As regras
locais desta branch, inclusive a proibição de `eval` e `Function`, continuam vigentes;
a integração futura exige análise explícita dos contratos e da segurança do Studio.

## Evolução proposta

A linguagem de modelagem deve estudar como reutilizar o subconjunto matemático e as
APIs existentes, mantendo identificadores e operações independentes do idioma da UI.
Declarações de modelos, conexões, estados, inicialização e eventos precisam de semântica,
validação e testes antes de serem consideradas executáveis. A proposta não pressupõe
compatibilidade integral com MATLAB/Octave nem suporte geral a DAE ou PDE.

Controladores com entradas, saídas, parâmetros, memória explícita e tarefas periódicas
são uma direção de pesquisa nesta branch. Sua ordem de eventos, limites e comportamento
numérico ainda precisam de contrato e validação. Consulte o [roadmap](../ROADMAP.md)
e a [arquitetura](../ARCHITECTURE.md) para as dependências de projeto e simulação.
