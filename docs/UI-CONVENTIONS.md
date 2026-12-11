# Convenções de interface, apresentação matemática e gráficos

Padrão definido em 26/11/2026 para desenvolvimento e revisão dos aplicativos EEVL.
Complementa [ARCHITECTURE.md](../ARCHITECTURE.md) e [I18N.md](I18N.md).
Este documento define o comportamento esperado; não afirma que todos os aplicativos
existentes já foram adaptados.

## Equações e variáveis em LaTeX

Toda equação, expressão ou variável matemática apresentada ao usuário deve ser
renderizada a partir de LaTeX, inclusive em textos explicativos, resultados,
botões, menus, opções, rótulos de campos, diagramas, legendas, eixos e miniaturas.
O mesmo símbolo deve manter a mesma notação em toda a interface: por exemplo,
`V_S`, `V_R`, `I_R`, `Z_e` e `Y_e/2` são fontes LaTeX, não texto a exibir literalmente.

- Usar o KaTeX local já disponível, com MathML acessível, `trust: false` e sem
  interpretação de HTML ou comandos fornecidos pelo usuário.
- Usar matemática inline em frases e controles; reservar o modo de destaque
  para equações que necessitem de uma linha própria. Evitar cortes de índices,
  raízes e frações; permitir rolagem por teclado em expressões longas.
- Manter variáveis, índices e unidades independentes do idioma. Traduzir a frase
  ao redor da expressão. Apresentar unidades em estilo romano, como
  `\mathrm{kV}`, e respeitar a convenção científica de cada símbolo.
- Formatar valores para apresentação com Intl e inserir os números na expressão
  com escape apropriado; o modelo continua recebendo números, nunca texto
  localizado reinterpretado.
- Não substituir LaTeX por identificadores com underscore, subscritos Unicode
  aproximados ou formatação manual apenas parecida com matemática.
- Controles nativos cujas opções não aceitam renderização matemática devem usar
  alternativas acessíveis: preferir rádios para poucas opções; menus mais extensos
  precisam preservar foco, seleção, teclado e nomes acessíveis. Não inserir LaTeX
  cru em um `<option>`.
- Gráficos, canvas e SVG devem usar uma camada matemática compatível com a
  renderização/exportação. Imagens estáticas e miniaturas podem usar matemática
  pré-renderizada a partir da mesma fonte LaTeX, sem dependência de rede.
- O conteúdo editável e os formatos de código/dados mantêm sua sintaxe própria:
  não renderizar nem alterar expressões enquanto o usuário as edita em um campo
  de código ou em um campo numérico.

### Nomes de variáveis e dimensões

O nome no código não muda. Na notação automática, escalares e vetores linha/coluna usam itálico; matrizes com pelo menos duas dimensões não unitárias usam negrito sem itálico. Não inferir série temporal a partir do plot. A representação LaTeX explícita prevalece. Índices descritivos de múltiplas letras usam romano; índices simples permanecem matemáticos. Consulte [API.md](API.md#infraestrutura-de-figuras-científicas) para o contrato e limitações de fontes.

## Editor visual, página e exportação vetorial

O editor visual compartilhado por EEVL Spice e Fast Sim deve servir tanto à
modelagem/simulação quanto à preparação de figuras técnicas. Os dois workspaces usam o
mesmo comportamento de Canvas para zoom, pan, seleção simples/múltipla, seleção por
área, arraste, snap, alinhamento, distribuição, rotação, espelhamento, copiar/colar,
desfazer/refazer, agrupamento, ordem visual e edição de conexões. Recursos específicos
de domínio ficam nos componentes, portas e regras de conexão.

Widgets não exigem um editor supervisório separado. Widgets de comando são **sources**
de sinal; widgets de visualização são **sinks**. Scopes, displays, gauges, indicadores,
knobs, sliders, switches e outros widgets podem ser compostos diretamente no mesmo
Canvas que contém o circuito ou sistema. A conexão visual deve distinguir sinais de
comando de conexões físicas quando a semântica for diferente.

### Desenho complementar

O objetivo de desenho **não é substituir um editor vetorial genérico**. A maior parte da
figura técnica já é o próprio circuito ou diagrama; as ferramentas gráficas servem para
organizar, demarcar, anotar e destacar esse conteúdo.

A linguagem de ferramentas deve reutilizar a já adotada pelo Modo Apresentador sempre
que a semântica for compatível: **Pointer, Pen, Highlight, Line, Arrow, Box, Circle e
Text**. No editor persistente, essas primitivas podem ganhar propriedades adicionais
necessárias à preparação de figuras, especialmente:

- estilo e espessura de linha, inclusive contínua, tracejada e pontilhada;
- estilos de início/fim de seta;
- cor de contorno;
- cor de preenchimento e transparência;
- ordem visual, com trazer para frente e enviar para trás.

Retângulos/boxes devem poder ser colocados **atrás dos componentes** para demarcar
regiões funcionais do circuito ou sistema, opcionalmente com preenchimento translúcido
e rótulo. Esses elementos são gráficos e não participam da simulação.

Componentes cujo símbolo possua áreas fechadas também podem oferecer preenchimento
com cor e transparência. O renderer de cada símbolo define quais partes aceitam
preenchimento; a propriedade visual não altera identidade, parâmetros, conectividade
ou equações. Sempre que possível, as primitivas e contratos gráficos devem reutilizar
a infraestrutura compartilhada de anotações do Presenter Mode em vez de criar uma
segunda implementação incompatível.

### Cores e estilos das conexões

Seguindo o padrão já usado no EEVL Scripts, as **opções gerais** do editor devem
ficar acessíveis no canto superior direito e permitir configurar a aparência dos
tipos de conexão.

O padrão do EEVL deve permanecer visualmente simples:

- **cor** diferencia o domínio ou tipo da conexão;
- **linha fina** representa uma única grandeza ou porta;
- **linha grossa** representa múltiplos elementos somente nos tipos que admitem
  multiplicidade.

As conexões físicas previstas incluem portas **elétricas, mecânicas e térmicas**.
A porta elétrica pode representar uma única linha ou múltiplas linhas agrupadas,
usando respectivamente traço fino ou grosso. Portas mecânicas e térmicas são sempre
unitárias e permanecem com traço fino; não possuem variante vetorial/agregada.

Os sinais previstos incluem **real, complexo, booleano e inteiro**. Sinais podem
representar um único valor ou múltiplos valores na mesma conexão, usando traço fino
ou grosso conforme a multiplicidade. Assim, a espessura continua reservada à
multiplicidade, mas somente onde essa multiplicidade existe semanticamente.

Por padrão, não é necessário usar padrões de traço diferentes. Nas opções gerais,
o usuário pode alterar as cores e, quando desejar maior diferenciação visual ou
acessibilidade, também escolher estilos de linha como contínuo, tracejado,
pontilhado ou traço-ponto. Essas escolhas são preferências de apresentação e podem
ser usadas, por exemplo, para melhorar a leitura por usuários com daltonismo ou em
figuras monocromáticas.

Quando legendas, scopes, gráficos ou conexões representarem o mesmo tipo, a
preferência compartilhada deve ser reutilizada sempre que isso não conflitar com
uma convenção técnica específica do workspace. Alterar cor, espessura visual
configurável ou estilo de linha nunca modifica tipo, unidade, valor, conectividade,
multiplicidade real ou comportamento da simulação. O sistema deve permitir restaurar
os padrões visuais.

### Exportação

O editor deve oferecer, no mínimo:

- **Exportar seleção**, enquadrando apenas os objetos selecionados;
- **Exportar tudo**, enquadrando todo o conteúdo do desenho;
- SVG como formato vetorial principal de publicação;
- margem de exportação configurável e fundo transparente ou definido pelo estilo;
- exclusão de grid, seleção, handles, guias, pontos de snap e demais artefatos de edição;
- preservação de texto, símbolos, linhas, curvas, scopes e gráficos como vetores sempre
  que possível, sem depender de CSS, fontes ou recursos remotos para a figura funcionar.

O SVG exportado deve possuir dimensões e `viewBox` previsíveis e permanecer utilizável
em editores vetoriais externos. Metadados EEVL podem ser incluídos sem impedir o uso do
arquivo como SVG padrão. Exportação gráfica nunca altera o modelo nem os dados.

### Página, régua e formatos de publicação

O Canvas pode continuar maior que a página, mas deve permitir ativar uma **página de
referência de publicação**. A interface deve mostrar régua horizontal e vertical e as
dimensões físicas da página, permitindo ao usuário dimensionar o diagrama antes de
exportar.

Devem existir presets, pelo menos, para **IEEE single column** e **IEEE double column**,
além de formatos adicionais úteis e tamanho personalizado. Cada preset deve declarar
suas dimensões físicas explicitamente; a página serve como referência de composição e
recorte, não como unidade da simulação. Unidades de régua podem incluir mm, cm e in,
com conversão consistente.

### Escala global e override

O documento deve oferecer uma configuração geral de tamanho:

- **Pequeno**;
- **Normal**;
- **Grande**;
- **Personalizado**.

A escala global coordena geometria nominal dos componentes, tamanho de fonte, espessura
de traço, terminais, setas e outros elementos de desenho para manter proporções
consistentes. Cada objeto pode herdar a configuração do documento ou aplicar um
**override** local. Alterar tamanho ou estilo gráfico não modifica parâmetros físicos,
topologia ou equações.

### Controle externo de parâmetros

No Fast Sim, um mesmo componente deve poder expor entradas de comando para parâmetros
selecionados pelo usuário, sem criar componentes duplicados "fixos" e "controlados".
No Inspector, parâmetros elegíveis podem oferecer a opção **Controle externo**. Ao
habilitá-la, o editor cria uma porta de entrada de sinal compatível com o tipo e a
unidade daquele parâmetro; ao desabilitá-la, a porta desaparece e volta a valer o
valor configurado localmente.

Essa lógica deve respeitar a configuração interna do próprio componente. Por exemplo,
existe uma única **Fonte de tensão**. A forma de onda é uma propriedade desse componente
— por exemplo DC, senoidal ou outra forma suportada — e não um componente separado.
Ao escolher a forma senoidal, aparecem seus parâmetros pertinentes, como amplitude,
frequência, fase e offset. Cada parâmetro que admitir controle externo pode ser
selecionado individualmente; somente os selecionados passam a expor portas de comando.

Portas de controle externo são **sinais**, não portas físicas do domínio do componente.
O controle pode vir de widgets, blocos, scripts ou qualquer outra fonte de sinal
compatível. A interface deve manter clara a diferença entre o valor local do Inspector
e o valor comandado durante a simulação, incluindo a política definida pelo modelo
para valor inicial/fallback quando ainda não houver entrada válida.

Este mecanismo é específico do **Fast Sim**. O EEVL Spice não deve herdar automaticamente
a mesma externalização dinâmica de parâmetros; sua interface deve permanecer mais simples
e alinhada às fontes, parâmetros e análises SPICE efetivamente suportados.

### Múltiplas representações do mesmo componente

A identidade semântica do componente é separada de sua representação. Quando duas
formas representam o mesmo componente e preservam a mesma semântica externa, devem ser
opções de desenho do mesmo item, preferencialmente escolhidas no Inspector ou por um
estilo padrão do documento, e não componentes duplicados na paleta.

Exemplos previstos:

- resistor em **zigzag** ou **retângulo**;
- bloco de ganho em **triângulo** ou **retângulo** (implementado no EEVL Spice, com o somador
  em bloco com Σ ou junção circular; ver [VISUAL-EDITOR.md](VISUAL-EDITOR.md#blocos-math-functions-e-logic-eevl-spice));
- medidor de corrente com formas alternativas de desenho (implementado nos dois simuladores: um
  só `ammeter` com "Tipo" círculo, seta e nome, ou sensor Hall; ver
  [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#amperímetro-compartilhado-implementado));
- medidor de tensão com formas alternativas de desenho (implementado nos dois simuladores: um
  só `voltmeter` com "Tipo" círculo, amplificador diferencial, nome ou sinais; ver
  [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md#voltímetro-compartilhado-implementado)). Aqui a
  variante muda portas (em relação à terra ou diferencial, com ou sem saída de sinal) e isso é
  tratado como configuração semântica explícita: os ids comuns (`p`, `n`, `out`) se mantêm e os
  fios das portas comuns seguem a troca.

#### Texto em pé

Textos de símbolos (letra do medidor, nomes de sinais, sinais + e −, rótulos de redes) nunca
giram nem espelham com o componente: só o ponto de ancoragem gira. O módulo compartilhado
`assets/js/editor/upright-text.js` dá a transformação (`uprightTransform`) e o alinhamento
(`labelAnchor(component, prefer)`: o lado preferido, em coordenadas locais, é girado com o
componente e decide `text-anchor` e `dominant-baseline`, de modo que o texto cresça para longe
do fio ou do corpo em qualquer das 8 orientações). Renderizadores novos devem usá-lo em vez de
copiar a matriz.

O documento pode definir um estilo gráfico padrão e cada instância pode sobrescrevê-lo.
Trocar a representação não pode alterar o modelo matemático, os valores, a conectividade
ou os resultados. Quando uma variante realmente mudar portas ou topologia, ela deve ser
tratada explicitamente como configuração semântica e não apenas como estilo.

## Unidades dos eixos e números

Os números apresentados usam ponto decimal em todos os idiomas. Nos gráficos de
simuladores, eixos com grandeza conhecida devem declarar sua unidade: os eixos
de tempo em segundos e de frequência em hertz podem apresentar prefixos SI
conforme a faixa visível, inclusive depois do zoom. As coordenadas e os dados
exportados mantêm a unidade original. Gráficos do Scripts não recebem unidade
automaticamente; o texto e os dados informados pelo usuário são preservados.
No componente de figuras compartilhado, `xunit: 's'` ou `xunit: 'Hz'` habilita
essa apresentação; ausência ou `null` mantém o eixo sem conversão automática.

## Escala Y estável nos gráficos atualizados continuamente

Gráficos de tempo real e gráficos recalculados continuamente por animação ou por
interação com controles devem manter os limites Y fixos durante a exploração.
A amplitude de uma curva deve mudar visualmente quando o valor físico mudar;
a escala não pode acompanhar automaticamente essa mudança.

O padrão é a faixa fixa. A exceção de execução contínua com faixa acumulada,
escolhida explicitamente para o Buck PID, está definida abaixo; ela não autoriza
recalcular limites a partir da janela móvel dos demais gráficos.

### Definição inicial

Cada modelo ou experimento define previamente a faixa de Y com base em valores
nominais, condições iniciais, referências e transitórios esperados. Adotar uma
margem inicial de 10% em cada extremo do envelope esperado, salvo justificativa
documentada do modelo. Uma faixa constante precisa de amplitude mínima não nula,
definida nas unidades físicas do problema, evitando divisão por zero.

Incluir zero quando fizer sentido físico; usar faixa simétrica para grandezas
bipolares quando isso facilitar a leitura. Declarar unidades, normalizações e
escala linear/logarítmica. Não juntar grandezas de unidades diferentes no mesmo
eixo sem identificação e conversão explícitas.

Se não houver envelope previsível, a faixa pode ser obtida de uma execução
completa de referência antes de começar a animação. Não usar o primeiro quadro,
que pode conter apenas zeros, nem recalcular a faixa quadro a quadro.

### Durante a exploração

- Manter a mesma faixa ao executar, pausar, continuar, repetir, restaurar o estado
  da mesma experiência e alterar parâmetros interativamente.
- Não recalcular Y a cada amostra, quadro, atualização de parâmetros, troca de
  idioma, redimensionamento de tela ou ocultação de uma curva.
- Ao escolher explicitamente outro experimento, modelo, grandeza ou unidade,
  aplicar a faixa documentada correspondente antes de desenhar o novo resultado.
  Não reutilizar limites de tensão para corrente, por exemplo.
- Se uma curva ultrapassar a faixa, manter os dados e os limites, recortar apenas
  a representação e sinalizar que há valores fora da área visível. Não saturar
  os dados nem expandir silenciosamente o eixo.
- Oferecer **Ajustar escala** quando necessário: uma ação pontual que usa os dados
  finitos disponíveis e a margem definida, e depois congela os novos limites.
  Não é um modo automático permanente. Para dados ainda não recebidos, continua
  valendo a indicação de valores fora da faixa.
- Quando pertinente, oferecer limites mínimo/máximo manuais e **Restaurar escala**
  para retornar à faixa de referência. Esses controles ficam junto ao gráfico.
- Alterações de escala afetam apenas a visualização, nunca a simulação ou os
  parâmetros físicos. Resultados, tabelas e exportações preservam os valores reais.

Gráficos estáticos de resultados completos podem usar enquadramento automático
inicial. Isso não autoriza reenquadrar continuamente uma comparação interativa.
O comportamento do eixo X depende do experimento e não é alterado por esta regra.

### Execução contínua: faixa acumulada do Buck PID

No Buck PID, acumular os mínimos e máximos dos sinais observados desde o início
da execução. O limite inferior só pode diminuir e o superior só pode aumentar:
novos extremos expandem a faixa; a saída de um extremo da janela móvel não a reduz.
É uma política de visualização explícita, distinta de autoescala da janela atual.

Tensão e corrente têm acumuladores separados, nas respectivas unidades. A tensão
inclui a referência de controle. A razão cíclica conserva sua faixa fixa de
−0,05 a 1,05. A implementação observa os pontos Float32 já armazenados para o
gráfico após cada período, antes que a janela circular possa descartá-los; não
altera amostragem, PID ou integração. Extremos entre pontos não armazenados não
são apresentados como medições do gráfico.

Manter a margem original de 12% do Buck e amplitude não nula para sinal constante,
preservando também os limites já expandidos pela margem. Pausa/continuação, mudança
de janela, frequência, idioma e tamanho de tela conservam os acumuladores. Reiniciar
explicitamente ou a reinicialização automática já existente por estado inválido
começa uma nova execução e limpa os acumuladores. Valores não finitos não entram
na faixa. A regra fixa de RC/RL/RLC continua válida.

## Critérios de revisão

Conferir notação matemática e acessibilidade em todos os idiomas, temas, controles,
diagramas e tamanhos de tela. Para os gráficos, verificar que alterações de
parâmetros e atualizações de dados preservam Y, que valores fora da faixa são
indicados e que apenas ações explícitas ou mudanças de experimento/grandeza
aplicam outra faixa. A adequação dos aplicativos existentes deve ser registrada
conforme for executada; esta definição não é uma migração automática.

## Adoção registrada

RC/RL e RLC (interface 1.1.0) aplicam o padrão em seus componentes compartilhados:
variáveis, métricas, legendas, esquemas e expressões na prosa são renderizados por
KaTeX local, com números formatados por Intl. Os menus de excitação usam descrições
sem variáveis. Os eixos exportados usam nomes de grandezas e unidades, sem símbolos
de variáveis que precisem de uma segunda renderização matemática.

As faixas Y nominais abaixo usam os experimentos padrão completos, incluindo todas
as curvas, e margem de aproximadamente 10%, arredondada para fora. O RL inclui seu
valor assintótico de 50 mA. Valores fora da faixa são sinalizados, sem alterar os dados.

| Topologia | Tensão (V) | Corrente (mA) |
|---|---|---|
| RC | −0,5 a 5,5 | −0,5 a 5,5 |
| RL | −0,5 a 5,5 | −5 a 55 |
| RLC série | −4,957 a 9,883 | −38,911 a 50,588 |
| RLC paralelo | −1,048 a 2,036 | −17,534 a 40,985 |

Recalcular, alterar parâmetros, idiomas, curvas ou restaurar os parâmetros conserva
a faixa escolhida. Mudar de topologia carrega sua faixa nominal. Ajustar/restaurar
escala age somente no gráfico correspondente. Os demais aplicativos ainda precisam
de revisão específica; o registro acima não declara sua adequação.
