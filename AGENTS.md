# Instruções permanentes para agentes

## Antes de editar

- Leia [ARCHITECTURE.md](ARCHITECTURE.md), [CONTRIBUTING.md](CONTRIBUTING.md),
  [ROADMAP.md](ROADMAP.md) e a documentação do módulo afetado. A especificação e
  os relatórios antigos em docs são registros históricos, não regras concorrentes.
- Inspecione árvore, branch, diff, catálogo, módulos e testes. Preserve alterações
  existentes e trabalho concorrente; use branch/checkout isolado quando necessário.
- Distinga recursos implementados em [docs/API.md](docs/API.md) de propostas em
  [docs/LANGUAGE.md](docs/LANGUAGE.md) e ROADMAP. Não anuncie planejamento como pronto.

## Aplicativos e biblioteca compartilhada

- Ao criar ou modificar um aplicativo, consulte a skill [eevl-simulator](.agents/skills/eevl-simulator/SKILL.md) e siga [CONTRIBUTING.md](CONTRIBUTING.md). A skill aponta para as fontes do projeto; não substitui suas regras.
- Antes de implementar cálculos, consulte [docs/API.md](docs/API.md) e `assets/js/core/`. Reutilize funções adequadas e proponha na PR a inclusão de funções gerais ausentes, conforme o guia de contribuição.
- **Separação entre infraestrutura compartilhada e funcionalidades específicas:** algoritmos, serviços, gerenciadores e componentes de propósito geral, cuja responsabilidade seja independente de um aplicativo específico, devem ser implementados em módulos compartilhados, com APIs bem definidas e testes próprios, mesmo quando inicialmente utilizados por apenas um aplicativo.
- Funcionalidades vinculadas à lógica, aos requisitos, à interface ou ao fluxo de trabalho de um aplicativo devem permanecer em seus módulos específicos.
- **Incorporação:** preserve a possibilidade de incorporar os aplicativos, integral ou parcialmente, em outros ambientes do EEVL, em especial o futuro EEVL Lecture. Ao criar ou alterar aplicativos, siga [Composição e incorporação de aplicativos](ARCHITECTURE.md#composição-e-incorporação-de-aplicativos); não é preciso refatorar o que existe nem generalizar antes de haver consumidor.
- Antes de criar uma infraestrutura, verifique se já existe uma equivalente. Evite tanto a duplicação de funcionalidades genéricas quanto a generalização prematura de funcionalidades específicas. A infraestrutura compartilhada não deve depender dos aplicativos que a utilizam.
- Leia e grave textos em UTF-8; preserve acentos, símbolos e traduções. Confira o conteúdo gravado ao usar ferramentas ou shells com codificação diferente.

## Implementação e experiência

- Mantenha execução normal no navegador, hospedagem estática e caminhos relativos.
  Node/Python são ferramentas de desenvolvimento, nunca requisitos de execução.
- Reutilize algoritmos e componentes antes de criar outros. Não duplique o SISO.
  Extrações devem ser graduais, justificadas e acompanhadas de regressão.
- Preserve identidade azul, tokens de tema, componentes, simplicidade, teclado,
  foco visível, toque e contraste. A complexidade da UI deve acompanhar a tarefa.
- Separe matemática e traduções da interface. Novos aplicativos devem prever
  pt-BR, en e es desde o início, usando [docs/I18N.md](docs/I18N.md). Declare
  somente os idiomas realmente disponíveis e revisados. Preserve legados monolíngues.
- Mantenha identificadores, variáveis, unidades e LaTeX independentes do idioma.
  Use Intl para apresentação; não interprete números por remoção de separadores.
- Documente equações, deduções, hipóteses, unidades, coordenadas, sinais, método,
  condições iniciais, limitações, normalizações e singularidades pertinentes.
  Use LaTeX com recursos locais sem sobrecarregar a interface principal.
- JavaScript e TypeScript são permitidos no desenvolvimento; prefira TypeScript em
  novas infraestruturas complexas quando útil. Não migre módulos existentes sem motivo.
  Gere JavaScript local e reproduzível antes de publicar, sem compilação no navegador.
  Siga a política de linguagens em [ARCHITECTURE.md](ARCHITECTURE.md); remover tipos
  não equivale a verificar tipos.
- Evite frameworks, compiladores e dependências desnecessárias. Avalie licença,
  tamanho, manutenção e confiabilidade de bibliotecas antes de incorporá-las.
- Preserve PWA, módulos offline e cache sob demanda. Não edite VERSION à mão: o
  workflow de carimbo (scripts/update-sw-version.mjs) a gera do conteúdo dos recursos em cache. Não precacheie todos os aplicativos.
- Nunca use eval ou Function para executar código do usuário. O EEVL Scripts executa
  somente JavaScript emitido pelo seu tradutor a partir de AST validada, carregado num
  Worker por Blob URL, sob CSP sem unsafe-eval, conforme
  [docs/SCRIPT-STUDIO.md](docs/SCRIPT-STUDIO.md) (seção 3). Os aplicativos do projeto
  podem gerar e executar JavaScript pelo mesmo caminho: código emitido por um tradutor
  do projeto a partir de AST validada (por exemplo, `assets/js/script/exec/function-module.js`,
  usado pelo Fast Sim), validado e carregado por Blob URL num Worker, sob CSP sem
  unsafe-eval. Texto do usuário nunca vira JavaScript sem passar por esse tradutor.
- Não envie arquivos pessoais automaticamente ao GitHub. Acesso a pastas é opcional;
  formatos de projeto e armazenamento devem seguir as decisões da arquitetura.

## EEVL Scripts

- Antes de trabalhar no EEVL Scripts (`experiments/scripts/`, `assets/js/script/`), leia
  [docs/SCRIPT-STUDIO-STATUS.md](docs/SCRIPT-STUDIO-STATUS.md): estado atual, decisões do autor, próximas etapas e como
  testar (checador de navegador por partes, arquivos gerados que precisam ser regenerados, referências do Octave).
- Exemplos e scripts do autor não são adaptados para contornar limitações: corrija o aplicativo para rodar como no
  MATLAB/Octave e documente divergências deliberadas.

## Reaproveitamento e benchmarks de infraestrutura

- Antes de incorporar código externo, inventarie equivalentes internos e alternativas MIT adequadas; audite licenças por arquivo, dependências transitivas e proveniência. Evite redundâncias, sem sacrificar contratos, precisão ou manutenção.
- Para funções matemáticas equivalentes, compare a implementação existente e a candidata com entradas e tolerâncias equivalentes, referências independentes, casos representativos e medições reproduzíveis de tempo. Registre erros, resíduos, convergência, mediana/p95, ambiente e limitações. Compare em Node e navegador quando aplicável; separe correção determinística de desempenho variável em CI.
- Para algoritmos gráficos equivalentes, audite e compare também os módulos existentes de geometria, layout, roteamento, conectividade, renderização e interação. Use diagramas e sequências de edição reproduzíveis; exija preservação topológica e avalie colisões, cruzamentos, comprimento e curvas dos fios, legibilidade, latência, memória e escalabilidade. Compare evidências visuais no navegador; não escolha apenas pela velocidade. Justifique compromissos e evite duplicações.
- Escolha a implementação matemática mais eficiente entre as que satisfazem a precisão e os contratos necessários; justifique empates, especializações e duplicações inevitáveis. Não substitua rotinas sem regressão dos consumidores. Preserve o código vendor original e prefira adaptadores.
- Para o primeiro simulador analógico, siga o [plano de incorporação MIT e SPICE](docs/ANALOG-SPICE-PLAN.md); não imponha seu motor aos futuros diagramas causais ou sistemas híbridos.

## Ciência, preservação e entrega

- Não invente resultados, evidências, referências, autoria ou validação.
  [docs/VALIDATION.md](docs/VALIDATION.md) define os critérios.
- Não altere equações, parâmetros, hipóteses ou métodos existentes silenciosamente.
  Justifique mudanças e compare o comportamento antes/depois.
- Preserve originais, autoria, licenças e hashes de proveniência. Nunca regenere
  hashes para encobrir modificações; mantenha uma referência SISO para regressão.
- Crie testes relevantes: casos analíticos, resíduos, convergência, estabilidade,
  limites, entradas inválidas e condicionamento conforme o modelo.
- Atualize catálogo e documentação ao mudar contratos. Mantenha os documentos de
  referência ligados por links, sem copiar regras que possam divergir.
- Execute npm test (Windows: npm.cmd test) e verificações dos fluxos afetados.
  Informe versões, tolerâncias, limitações e testes não executados.
- Push, publicação e alterações destrutivas exigem autorização do usuário.
  Quando a entrega for PR, não faça merge automaticamente.

## AI Connection

Ao criar ou alterar aplicativos, avalie se há funcionalidades especializadas relevantes e não redundantes para expor em AI Connection. Reutilize os algoritmos existentes, priorize EEVL Scripts para cálculos genéricos e documente contratos de entrada/saída, unidades, limites, exemplos e testes. Atualize o catálogo de ferramentas, sem alterar a Skill por cada nova ferramenta. Consulte [AI Connection](docs/AI-CONNECTION.md).
