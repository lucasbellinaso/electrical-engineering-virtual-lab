# Plano técnico: representação unifilar da Região SEP

**Estado.** Documento de auditoria e planejamento. **Nenhuma funcionalidade é implementada por esta PR**; ela só acrescenta este texto e as figuras de `img/unifilar/`. Complementa a [proposta da Região SEP](PROPOSTA-REGIAO-SEP.md) ([PR #547](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/547), em rascunho; a versão lida é a do último commit da branch `docs/regiao-sep-unifilar`, que inclui a biblioteca integrada, o contexto do Canvas, o fluxo no unifilar e a distribuição) e parte do que já está na `main`:

| PR | Entrega | Efeito neste plano |
| --- | --- | --- |
| [#589](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/589) | Família de potência constante `cpl` (`cpl_dc`, `cpl_ac1`, `cpl_ac3`) | Base da evolução ZIP (seção 10) |
| [#590](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/590) | Núcleo puro da região (`editor/regions.js`), A1 | Catálogo SEP, contexto, transferência |
| [#595](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/595) | Persistência JSON, EVLM, IR, validador, A2 | Compatibilidade de arquivos (seção 12) |
| [#598](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/598) | Região no Canvas, A3 | Associação explícita, mover/redimensionar |
| [#600](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/600) | Contexto ativo, biblioteca SEP, símbolos contextuais, prévia no arraste, A4 | Onde estão os problemas atuais |
| [#603](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/603) | Bases, unidades e zonas (núcleo), B1 | B2/B3 continuam independentes |

Linguagem: o plano diz o que **existe** (verificado no código da `main`, com o arquivo citado), o que é **proposta** e o que é **decisão em aberto**. Nenhuma capacidade futura deve ser anunciada como pronta.

## Sumário

1. [Resumo executivo e decisões propostas](#1-resumo-executivo-e-decisões-propostas)
2. [Auditoria do estado atual](#2-auditoria-do-estado-atual)
3. [Organização da biblioteca](#3-organização-da-biblioteca)
4. [Adaptação automática ao contexto](#4-adaptação-automática-ao-contexto)
5. [Portas elétricas agrupadas](#5-portas-elétricas-agrupadas)
6. [Fios unifilares, barras, derivações e adaptadores](#6-fios-unifilares-barras-derivações-e-adaptadores)
7. [Componentes compartilhados: arquitetura e matriz](#7-componentes-compartilhados-arquitetura-e-matriz)
8. [Transformadores unifilares](#8-transformadores-unifilares)
9. [Capacitor, banco de capacitores, reator e resistor](#9-capacitor-banco-de-capacitores-reator-e-resistor)
10. [Máquinas e outros componentes](#10-máquinas-e-outros-componentes)
11. [Cargas e geradores: evolução ZIP](#11-cargas-e-geradores-evolução-zip)
12. [Independência entre representação e solução](#12-independência-entre-representação-e-solução)
    - [Redes híbridas CA/CC e transmissão HVDC](#121-redes-híbridas-cacc-e-transmissão-hvdc)
13. [Transferência entre regiões](#13-transferência-entre-regiões)
14. [Persistência e compatibilidade](#14-persistência-e-compatibilidade)
15. [Testes de aceitação](#15-testes-de-aceitação)
16. [Plano de implementação em PRs](#16-plano-de-implementação-em-prs)
17. [Riscos e decisões em aberto](#17-riscos-e-decisões-em-aberto)

---

## 1. Resumo executivo e decisões propostas

O estado atual da Região SEP (A1–A4) entrega região, contexto e um símbolo unifilar **apenas gráfico**: o corpo do componente muda, mas os pinos, a netlist e os parâmetros são os do componente convencional. Por isso um transformador trifásico continua com oito pinos e o símbolo une os pinos por uma barra curta (`unifilarGeometry`, segmentos `bus`), o que sugere curto entre fases.

O ponto central deste plano: **a infraestrutura necessária já existe em parte**. O editor compartilhado tem a porta de tipo `bundle` (feixe), usada por Agrupar/Separar no FastSim, e `model.js` já "achata" o feixe em redes escalares na compilação. Falta dar **identidade aos condutores** (A, B, C, N), permitir que **componentes** (não só Agrupar/Separar) tenham portas agrupadas e escolher o **perfil de portas conforme o contexto**.

Decisões propostas (detalhadas nas seções indicadas):

| # | Decisão | Seção |
| --- | --- | --- |
| D1 | Separar o **catálogo de compatibilidade SEP** (interno) da **organização visual da biblioteca**. A categoria SEP lista só itens exclusivos. | 3 |
| D2 | Paleta acompanha a região ativa, inclusive logo após criá-la: ícones contextuais, itens incompatíveis visíveis e desabilitados, posições fixas e validação da inserção. Sem seletor global. | 4, 4.3 |
| D3 | Porta agrupada = **feixe identificado**: o tipo `bundle` existente, com lista ordenada de condutores nomeados. Fases são ligadas por **nome**, nunca por posição. É analiticamente neutra: não diz EMT nem fasorial. | 5 |
| D4 | Distinguir **porta física agrupada** (diagrama), **sinal vetorial** (`input(size=3)`) e **porta fasorial** (`phasor(...)`, contrato de submodelo). Nunca ligam entre si sem bloco explícito. | 5, 12 |
| D5 | O componente guarda seus **terminais físicos** como hoje; o perfil unifilar apenas os **expõe agrupados**. A compilação gera exatamente os mesmos pinos. Isso preserva o modelo EMT. | 5, 8 |
| D6 | O perfil de portas é um parâmetro oculto `view` (`conv` por padrão), escrito **na mesma operação** que a associação à região. A região continua a autoridade; um validador acusa divergência. | 4, 13 |
| D7 | Adaptador unifilar–fases = o Agrupar/Separar existente estendido com `conductors`. Conversão EMT↔fasor é outro bloco, unidirecional no início. | 6 |
| D8 | Capacitor, indutor e resistor trifásicos são **variantes de família** (`capacitor3ph` etc., categoria `variant`), como `vsine3p` e `cpl_ac3`. Não são itens novos de paleta. | 7, 9 |
| D9 | ZIP **estende** `cpl_ac1`/`cpl_ac3`/`cpl_dc` por parâmetros; não há segunda família. | 11 |
| D10 | Nova **Etapa U (portas agrupadas e conexões unifilares)** entre A e C. A reorganização da biblioteca (L) e a correção do símbolo (Q0) não dependem dela. A Etapa B segue em paralelo. | 16 |

## 2. Auditoria do estado atual

Verificado na `main` (commit `c4b2608`, #603).

### 2.1 Região e catálogo SEP

- `assets/js/editor/regions.js` define `SEP_CATALOG` com 17 itens. Estão **repetidos** nas categorias originais (e portanto duplicados visualmente na SEP): `vsine` (e variantes), `induction_motor`, `pmsm`/`wfsm`, `transformer3ph`, `resistor`, `inductor`, `capacitor`, `cpl`, `switch` (e variantes), `voltmeter`, `ammeter`, `power_meter`. São **exclusivos** (e sem componente, `ref: null`): `bus`, `equivalent_grid`, `line`, `fault`; mais `sep_region`.
- Os itens exclusivos aparecem desabilitados com `not-implemented`. Nenhum tem modelo matemático hoje.
- `sepLibrary(region)` reconstrói os grupos (região, barras, geração, linhas, transformadores, cargas, manobra, medição). `contextualSymbol` escolhe só a chave do símbolo (`source`, `machine`, `transformer`, `load`).
- Catálogo e compatibilidade estão no mesmo objeto: é o que impede reorganizar a biblioteca sem mexer em `compatibility`, `checkTransfer` e `compatibleVariants`.

### 2.2 Símbolo contextual (`view/unifilar-symbol.js`, `domains/fastsim-view.js`)

- `unifilarGeometry` agrupa os terminais elétricos de um lado em **barramento a 8 px dos pinos** e, com três ou mais, desenha três traços. É a origem do problema de leitura: os três pinos ficam visualmente ligados.
- O símbolo só é aplicado se o componente é membro e nenhum pino é `bundle`. Pinos, parâmetros e identidade não mudam: **a adaptação é gráfica**.
- As miniaturas da biblioteca usam o símbolo do contexto atual; as categorias originais não recebem esse tratamento de forma sistemática.

### 2.3 Portas e vetores no editor e na EVLM

- `document.js`: `PORT_KINDS = [electrical, signal-in, signal-out, any, bundle]`. `bundle` tem domínio `"b.<códigos>"` (ex.: `b.eee`); `checkPortCompatibility` só liga feixe a feixe do mesmo domínio e orienta "Separar feixe". `computeNets` já classifica redes `bundle`.
- `fastsim.js` (Agrupar/Separar): com `as = bundle` ou linhas físicas, o bloco carrega N linhas (`e`, `m`, `t`, `s`), **visual apenas**. `model.js` (`toNetlist`) une a rede da linha *i* de cada bloco do feixe, depois de `computeNets`. O código de domínio `b.eee` **não** diz que linhas são A, B, C: é posicional e anônimo.
- Na EVLM, `electrical(size=3)` e `phasor(size=3, representation=...)` existem no leitor, no validador (E108, E117, E118, W207) e no IR (`size`, `representation`, `V_base` em portas e pinos). **O FastSim recusa porta física com `size>1`** (`ENGINE_LIMITS`: `size` em `evlm/fastsim-engine.js`). Não há `conductors` nem identidade de condutor.
- Sinais vetoriais (`input(size=3)`, Clarke/Park) são outra coisa: redes de sinal numéricas.

### 2.4 Componentes de potência existentes

| Componente | Pinos hoje | Observação verificada |
| --- | --- | --- |
| `resistor`, `inductor`, `capacitor` | `p`, `n` | Compartilhados com o EEVL Spice. `capacitor` tem `C`, `v0`, `rser`; indutor `L`, `i0`, `rser`, `rpar`. Níveis não lineares/saturáveis |
| `vsine3p`, `isine3p` (e `c`) | `a an b bn c cn` | Três fontes **independentes** lado a lado, sem ligação entre si |
| `transformer3ph` | `A B C N a b c n` (+ `t1 t2 t3 tn`) | Banco de três monofásicos, expandido em `model.js`; `conn1/2/3` Y ou D; N/n somem em Δ; `lm0` ativa núcleo compartilhado (sequência zero); 3 enrolamentos |
| `induction_motor` | `a b c`, `shaft` | Sem neutro, sem porta térmica |
| `pmsm` / `wfsm` | `a b c`, `shaft`, `theta` (+ `f`, `fn`) | Sinal de saída `theta` |
| `cpl_ac3` | `a b c` + sinais | Expandido em dois voltímetros de linha, núcleo e três fontes de corrente **em triângulo**; sem neutro |
| `switch` (+ `nc`, `spdt`) | `p n` (+ `g`) | Famílias de contato; polos existentes em `SWITCH_POLES` |
| `voltmeter`, `ammeter`, `power_meter`, `harmonic_meter` | 2 a 4 pinos físicos | `power_meter` expande-se em amperímetro e voltímetro (`meter-expand.js`) |
| Componentes térmicos e mecânicos | domínios próprios | Máquinas **não** têm porta térmica hoje |

Não existem no FastSim: linha, barra, rede equivalente, falta, regulador, religador, relé, banco de capacitores (a família `capacitor` não tem variante trifásica).

### 2.5 Pontos de integração a preservar

`document.js` e `computeNets` são compartilhados com o EEVL Spice (domínio `analog`); portanto qualquer mudança no núcleo do editor precisa ser aditiva e comprovada por regressão do Spice. `region-component.js` e `drawing.js` mantêm a região fora das netlists. Formato do documento: `FORMAT_VERSION = 6`; a região usa parâmetros e JSON, sem mudar a versão.

## 3. Organização da biblioteca

**Regra:** cada componente aparece em **uma** categoria. A categoria SEP lista apenas a Região SEP e os componentes exclusivos.

### 3.1 Separar catálogo de compatibilidade e layout visual

```text
SEP_COMPAT   (interno)                 SEP_LIBRARY_LAYOUT   (visual)
  id, ref, variants, analyses,            grupos e ordem da categoria SEP
  symbol, portProfile(s),                 só itens com scope = 'region'
  loadModels, scope, contextDefault       (+ rótulos i18n, ajuda)
        │                                          ▲
        └── compatibility(), checkTransfer(), ─────┘ sepLibrary(region)
            contextualSymbol(), compatibleVariants()
```

`SEP_COMPAT` mantém `vsine`, transformador, máquinas, `cpl`, chaves e medidores: eles continuam sabendo o que valem em cada análise e como se desenham, mas **não geram entrada na paleta SEP**. `SEP_CATALOG` permanece exportado como alias de leitura para os testes e consumidores atuais, e um teste passa a afirmar o contrário do atual: nenhuma `ref` da biblioteca SEP existe em outra categoria da paleta.

### 3.2 Auditoria item a item

| Item | Decisão | Categoria final | Observação |
| --- | --- | --- | --- |
| `sep_region` | Manter | SEP | Exclusivo |
| **Conversores** | Uma entrada com seletor de tipo no inspetor (seção 6.4) | SEP | Interface disponível dos dois lados da fronteira |
| `bus` (barra) | Novo | SEP | Exclusivo; ver seção 6.3 |
| `equivalent_grid` | Novo | SEP | Thévenin com Z1/Z0 e nível de curto-circuito |
| `line` | Novo | SEP | π de linha (R, L, C por fase/sequência), reaproveitando as fórmulas do [aplicativo de linha](../TRANSMISSION-LINE.md) |
| `fault` | Novo | SEP | EMT e curto-circuito; só em região |
| Reguladores de tensão, religadores, relés | Futuros | SEP | Sem `ref`; desabilitados com motivo |
| `vsine`, `isine` e variantes | Remover da SEP | Elétrica | A variante trifásica é escolhida no contexto |
| `resistor`, `inductor`, `capacitor` | Remover da SEP | Elétrica | Variantes 3φ por família |
| `transformer3ph` | Remover da SEP | Elétrica (original) | Perfil unifilar por contexto |
| `induction_motor`, `pmsm`/`wfsm` | Remover da SEP | Máquinas | |
| `cpl*` | Remover da SEP | Cargas e Geradores | ZIP na própria família |
| `switch*` | Remover da SEP | Elétrica | |
| Medidores | Remover da SEP | Medidas elétricas | |

Em todas as categorias da paleta, os itens incompatíveis com o contexto ativo ficam **visíveis e desabilitados com o motivo**, conforme a decisão da seção 4.3. Itens exclusivos de SEP são desabilitados no contexto convencional. A disponibilidade não altera a organização das categorias.

### 3.3 Descoberta

A remoção dos duplicados troca descoberta por coerência. Mitigações sem duplicar: o filtro da paleta já procura em todas as categorias; a ajuda de cada componente ganha uma seção "Na Região SEP"; e a categoria SEP exibe uma nota curta ("Transformadores, máquinas, cargas e medidores estão nas categorias originais e se adaptam à região ativa"). A nota é texto traduzido, sem seletor.

## 4. Adaptação automática ao contexto

Preserva-se o comportamento de `nextActiveRegion` (fundo, membro, conexão ativam; clicar fora restaura; hover e biblioteca não mudam). Acrescenta-se o que falta:

| Aspecto | Hoje (A4) | Proposto |
| --- | --- | --- |
| Miniatura nas categorias originais | Parcial | Atualizada **automaticamente** com a região ativa e suas configurações (seção 4.3). O símbolo, as portas e o selo "3φ", quando aplicável, correspondem à variante inserida. Itens incompatíveis ficam visíveis, em cinza-claro e desabilitados com o motivo. |
| Símbolo | Só corpo, mesmos pinos | Símbolo **e** perfil de portas |
| Propriedades | Iguais | Inspetor com campos do contexto (ver abaixo) |
| Parametrização | Igual | Dados de placa (Snom, Vn de linha, z%, ligação) no contexto SEP, convertidos **uma vez** |
| Implementação matemática | Única | `SEP_COMPAT[id].analyses` e variantes por análise |
| Arraste | Realce e símbolo do destino | Também a **prévia das portas** do destino e do plano de conversão (seção 13) |

### 4.1 Onde fica a informação de contexto

O perfil de portas precisa chegar a `portsOf(registry, component)`, que hoje só enxerga `component.params` (mecanismo `dynamicPorts`/`layout(params)`). Alternativas:

- **(a) Parâmetro oculto `view`** (`conv` | `uni`, `since`, padrão `conv`), lido por `layout(params)` como já é lido `symbolStyle` do transformador. Não toca `document.js` e é compatível com arquivos antigos (parâmetro ausente = `conv`). Escrito na **mesma operação atômica** que `assignMembers`: nenhum caminho de código grava um sem o outro (inserção, arraste, colar, desfazer, refazer, abrir arquivo migrado). Fica oculto no inspetor; o usuário **nunca** o configura à mão no uso normal, e o único sinal visível é o selo de legado (membro em `conv`) com a ação "converter", que passa por `planTransfer`. **Recomendada.**
- (b) Derivar da pertinência na região, dando a `portsOf` acesso às regiões. Mais fiel ao princípio "a região é a autoridade", mas altera a assinatura usada em todo o editor e no Spice.

Com (a), o risco é divergência entre `view` e `members` (por exemplo, edição manual do arquivo). Mitigação: `validateState` emite diagnóstico (`E1xx`, número provisório) quando `view = uni` fora de região, ou quando um membro de região suporta perfil unifilar mas está em `conv`, **sem corrigir sozinho**. Membros antigos (A3/A4) ficam em `conv`, com selo "converter para unifilar", e o símbolo deixa de desenhar o barramento (Q0).

### 4.2 Propriedades por contexto

O inspetor mostra, para um membro em `uni`, os campos de placa e ligação do contexto; os campos do outro contexto **permanecem guardados** (mesmo mecanismo de `extra.<modo>` da região). Trocar de contexto e voltar restaura os valores.

### 4.3 Paleta sensível à Região SEP (decisões de 22/12/2026 — etapa L2)

**Estado:** decisões aprovadas para implementação posterior. A presença de uma Região SEP deve tornar evidente quais componentes podem ser usados nela e como serão representados ao inseri-los. Esta atualização do plano é exclusivamente documental.

#### Contexto da interface

- Ao concluir a criação de uma Região SEP, ela passa a ser a região ativa e a paleta se atualiza imediatamente, sem exigir um clique adicional. Ao selecionar/interagir com uma região existente ou um de seus membros, a paleta acompanha o contexto ativo do Canvas. Ao voltar ao espaço convencional, restaura-se a paleta convencional, mesmo que o documento ainda contenha regiões SEP.
- Preservar a semântica de `nextActiveRegion`: passar o ponteiro pela região ou usar a própria paleta não troca a região ativa. Não criar um seletor global de modo. Com duas regiões de configurações diferentes, cada ativação deve refletir a região correspondente.
- Se mudar o modo de solução, a representação ou a análise da região ativa, atualizar a paleta mesmo sem mudança do identificador da região. Remoção da região, desfazer/refazer e abertura de documento devem resolver novamente o contexto quando necessário.

#### Aparência e disponibilidade

| Família ou item | Contexto convencional | Região SEP ativa |
| --- | --- | --- |
| R, L, C, fontes, transformadores, máquinas, cargas, chaves e medidores compartilhados | Ícone e variante usuais | Ícone da representação SEP e variante compatível, quando suportados (por exemplo, símbolo unifilar com portas agrupadas e variante 3φ em ABC) |
| **Conversores** (interface, seção 6.4) | Acessível para ligar o circuito à SEP | Acessível para ligar a SEP ao circuito |
| Componente exclusivo SEP já implementado (por exemplo, rede equivalente) | Visível, desabilitado | Habilitado se o contexto admitir o componente |
| Componente incompatível com o contexto ativo | Habilitado se admitido no contexto convencional | Visível, desabilitado, com ícone, texto e botão em cinza-claro |
| Componente futuro sem modelo disponível | Visível, desabilitado | Visível, desabilitado |
| Ferramenta de criação de Região SEP | Habilitada | Desabilitada enquanto a região estiver ativa (sem aninhamento) |

- Os símbolos devem corresponder ao componente que será efetivamente inserido, incluindo o perfil de portas e a variante inicial. Usar a miniatura unifilar para o perfil unifilar; para outros perfis, usar a respectiva representação disponível. Um componente compatível sem símbolo SEP específico conserva seu ícone convencional. Nenhuma miniatura deve sugerir suporte inexistente no motor.
- Cada família permanece em sua categoria original, sem duplicação na SEP. A alternância de contexto não move, oculta, reordena nem redimensiona os botões. Itens incompatíveis continuam visíveis nas categorias exibidas e nos resultados pertinentes da busca. A apresentação em cinza-claro utiliza tokens de tema e mantém texto e ícone legíveis nos temas claro e escuro.
- Mostrar uma dica traduzida com o motivo da indisponibilidade (por exemplo, exclusivo de Região SEP, incompatível com a análise/representação, ainda não implementado ou região aninhada). O estado deve ser perceptível pelo teclado e por tecnologias assistivas, com acesso ao motivo também quando um botão nativo desabilitado não puder receber foco ou interação. Considerar toque.
- Respeitar busca, categorias recolhidas e preferências explícitas de visibilidade de grupos/bibliotecas. A mudança de contexto por si só não deve esconder grupos nem modificar as preferências do usuário. Coordenar com a [PR #639](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/639) (visibilidade de grupos), que estava em andamento quando esta decisão foi registrada.

#### Uma única regra de compatibilidade para paleta e inserção

- Reutilizar o catálogo e as funções existentes (`SEP_COMPAT`, `compatibility`, `compatibleVariants`, `contextualSymbol`, perfis de portas e o mecanismo de transferência). Consultar o registro de tipos para distinguir componente registrado de item futuro. A seleção da variante e do perfil deve ser a mesma na miniatura, no seletor e na inserção.
- Avaliar modo (`emt`, `steady`, `rms`), análise e representação (por exemplo, ABC, sequência positiva e 012) conforme as combinações suportadas. Esta etapa não implementa modelos ou análises que ainda não existem.
- Auditar a cobertura do catálogo para todos os itens da paleta. O retorno permissivo de `compatibility` para tipos fora de `SEP_COMPAT` não prova compatibilidade com SEP. Registrar a compatibilidade efetiva, inclusive das variantes trifásicas, sem excluir os blocos de controle, sinal, medição ou outros domínios que sejam legitimamente utilizados naquela região. Não presumir compatibilidade de componentes personalizados/bibliotecas sem verificar seus contratos. Manter os itens necessários para adaptação e fronteiras entre domínios.
- Além do bloqueio visual e semântico do botão, impedir que um componente incompatível seja inserido via clique, atalhos existentes, busca, arraste ou confirmação de colocação no celular. Reavaliar a compatibilidade com o destino real antes de confirmar a inserção/transferência (inclusive se o contexto tiver mudado desde que a ferramenta foi armada). Em caso de recusa, mostrar o motivo e preservar o documento. Não alterar componentes, fios, parâmetros ou netlist apenas por ativar uma região.
- Na implementação, inspecionar `refreshSepContext`, `syncSepContext`, `previewSvg` e a montagem da paleta em `experiments/fast-sim/app.js`. Esses pontos já têm tratamento parcial de contexto. A chave de atualização deve incluir a representação, além da região, modo e análise. Reutilizar o renderizador de símbolos e os perfis do Canvas. Evitar reconstruções a cada movimento de ponteiro ou a cada passo de simulação. Preservar estado da busca, posição de rolagem e foco sempre que possível.

#### Aceitação da etapa L2

- [ ] Verificar que **Conversores** aparece uma única vez na categoria SEP, dentro e fora da região. Conferir a seleção de tipo no inspetor, a atualização das portas e a preservação das conexões ao cancelar uma troca incompatível.
- [ ] Criar uma região SEP e conferir atualização imediata da paleta. Ativar outra região e depois clicar fora, verificando a restauração convencional, sem eliminar ou alterar as regiões.
- [ ] Comparar as miniaturas antes/depois em R, L, C, fonte, transformador, máquina e carga, conforme o suporte efetivamente existente. Inserir a partir de cada família e verificar correspondência entre miniatura, tipo/variante e perfil de portas no Canvas.
- [ ] Usar regiões com configurações diferentes e alterar a representação/solução/análise da mesma região. Verificar que os estados habilitado/desabilitado e os símbolos acompanham a mudança sem um novo clique de ativação.
- [ ] Conferir componente compartilhado compatível, compartilhado incompatível, exclusivo SEP, futuro e a criação de outra região. Verificar que as posições dos itens não mudam, que continuam encontráveis pela busca e que o motivo traduzido é acessível. Testar tema claro/escuro, teclado e toque.
- [ ] Tentar inserção incompatível pelas formas de acesso disponíveis, incluindo ferramenta anteriormente armada e arraste para destino incompatível. Verificar recusa sem alteração do documento e inserção válida em destino compatível.
- [ ] Preservar categorias recolhidas, preferências de grupos/bibliotecas, submodelos e comportamento do editor compartilhado no EEVL Spice. Confirmar que a mera alternância de região não modifica a netlist.
- [ ] Acrescentar testes unitários de compatibilidade/variantes e testes de navegador da paleta e inserção, além de evidências visuais de ambos os contextos. Executar `npm test` e verificações do projeto, com textos em pt-BR, en e es.

**Entrega de implementação:** uma PR própria de L2, com testes e evidências dos critérios acima. A presente revisão do plano não altera JavaScript, CSS, modelos, testes nem o estado de implementação das etapas existentes.

## 5. Portas elétricas agrupadas

Este é o requisito estruturante. Resultado do estudo: **reutilizar `bundle`**, acrescentando identidade de condutores, e achatar na compilação como `model.js` já faz.

### 5.1 Três conceitos que não podem se misturar

| Conceito | Onde existe hoje | Natureza | Pode ligar em |
| --- | --- | --- | --- |
| **Porta física agrupada** (nova semântica de `bundle`) | Agrupar/Separar, anônimo | N condutores físicos independentes, com identidade | Outra porta física agrupada de **mesmo conjunto de condutores** |
| **Sinal vetorial** | `input(size=3)`, Clarke/Park, `vector` | Vetor numérico em rede de sinal | Entradas/saídas de sinal vetoriais |
| **Porta fasorial** | `phasor(size, representation)` (reservado) | Contrato de submodelo no domínio fasorial | Outra do mesmo `representation` (E118); EMT só por bloco (E108) |

Regra: um feixe físico **nunca** liga em sinal vetorial, e um sinal vetorial nunca vira condutor. `checkPortCompatibility` já recusa feixe ↔ porta simples ("use Separar feixe"); a recusa passa a nomear o conjunto esperado.

### 5.2 Identidade dos condutores

Conjunto de condutores = lista de identificadores únicos tirada de `{A, B, C, N}` (e `G`, terra, reservado). Domínio da porta, em forma canônica ordenada:

```text
b.e#ABC     três fases (transmissão)
b.e#ABCN    três fases + neutro (alimentador com neutro multiaterrado)
b.e#AB      ramal bifásico            b.e#A     ramal monofásico (A, B ou C)
b.e#AN      monofásico com retorno    b.e#N     só neutro
b.eee       feixe anônimo existente   (continua válido, só liga em b.eee)
```

- A compatibilidade é por **igualdade de conjunto**, ligando cada condutor ao de mesmo nome. A ordem de desenho não importa (D3). Trocar a sequência (ACB) é uma **permutação explícita** (adaptador), nunca implícita.
- `ABC` ≠ `ABCN`, `ABC` ≠ `AB`: o editor recusa com a mensagem do conjunto esperado e propõe o adaptador (separar neutro, selecionar fases).
- Arquivos antigos: o domínio sem `#` mantém o sentido anônimo, só liga a si mesmo, e sua netlist não muda.
- A neutralidade analítica é essencial: `b.e#ABC` descreve **condutores**, não um método. A região decide se compila para EMT (achatado) ou para o solucionador SEP (seção 12).

### 5.3 Descritor de porta agrupada de um componente

Estende o descritor atual (sem nova classe de porta):

```js
// proposta de contrato (descritor de tipo, perfil 'uni')
{id: 'H', kind: 'bundle', domain: 'b.e#ABC', offset: {x: 0, y: 40},
 group: {members: {A: 'A', B: 'B', C: 'C'}}}   // condutor → pino físico do componente
```

`group.members` liga cada condutor ao **pino físico que continua existindo** no modelo (`A`, `B`, `C`). Em `view = uni`, esses pinos físicos **não aparecem** no editor (não há como fiá-los), mas existem no mapa de compilação. É o que garante D5.

### 5.4 Achatamento na compilação

Em `toNetlist` (`fastsim/model.js`), depois de `computeNets`, generaliza-se o trecho de feixes: para cada rede `bundle`, cria-se uma rede escalar por condutor, chave `(redeRaiz, condutor)`, e:

- pino de grupo de componente: `ports[membro] = redeEscalar(rede(grupo), condutor)`;
- pino de Agrupar/Separar: `m<i>` ↔ condutor *i* (por nome quando o bloco tem `conductors`);
- barra e derivação: uma só rede-raiz, portanto condutores comuns.

A compilação gera os **mesmos pinos e redes** de um desenho convencional equivalente (a menos dos nomes das redes). É o fundamento do teste numérico da seção 15.

### 5.5 Representações para EVLM

Estende-se a gramática de forma aditiva e opcional:

```text
ports
  hv = electrical(size=3, conductors='ABC')     % porta física agrupada
  mv = electrical(size=4, conductors='ABCN')
  lat = electrical(size=1, conductors='A')
end
```

`size` sem `conductors`: 3 → `ABC`, 4 → `ABCN`; outros tamanhos exigem `conductors`. Para fasoriais, `representation` continua independente (`abc`, `012`, `positive`), e a sequência `012` rotula **canais**, não condutores. Códigos novos (números provisórios): condutor repetido ou inválido; conjuntos diferentes ligados (estende E118); porta física agrupada em motor sem suporte.

## 6. Fios unifilares, barras, derivações e adaptadores

### 6.1 O fio agrupado

Um fio entre pinos `bundle` do mesmo domínio é um fio comum do documento (mesmos `from/to/via`, mesmos atalhos, mesmo desfazer). A **aparência** muda: traço grosso, três traços oblíquos (condutores na ligação) e etiqueta do conjunto (`ABC`, `AB`, `A`, `ABCN`). Neutro integrado aparece como quarto traço. Não há desenho que una dois condutores diferentes; a etiqueta é texto traduzível apenas onde há palavra.

### 6.2 Tabela de comportamento

| Situação | Comportamento proposto |
| --- | --- |
| Grupo ↔ grupo, mesmo conjunto | Conecta; todos os condutores por nome |
| Grupos de conjuntos diferentes | Recusa com o motivo e sugestão de adaptador |
| Grupo ↔ pino escalar | Recusa; "use Separar" |
| Derivação (junção) sobre fio agrupado | Permitida; mantém o conjunto da rede |
| Derivação com **menos** fases (ABC → AB) | Exige **seletor de fases** explícito (Separar + Agrupar, ou o atalho) |
| Cruzamento | Sem conexão, como hoje; conecta só com junção |
| Barra | Seção 6.3 |
| Neutro | Condutor `N` no grupo (`ABCN`) **ou** porta própria `b.e#N`, conforme a ligação |
| Medidor por fase | Medidor com porta de grupo e parâmetro `phases` (`A`, `AB`, `ABC`, linha ou fase-neutro) expandido por `meter-expand.js` |
| Falta | `fault` com porta de grupo e `faultType` (AG, BG, CG, AB, BC, CA, ABG, ..., ABC, ABCG); só as fases escolhidas |
| Incompatibilidade | Diagnóstico com a lista de condutores de cada lado e ação sugerida |

### 6.3 Barra (`bus`)

Barra = elemento gráfico alongado, redimensionável, com um **grupo de condutores** (parâmetro `conductors`, padrão `ABC`) e N derivações. Matematicamente é uma rede única por condutor (não há componente físico no EMT, como uma junção); no solucionador SEP é a barra, com identidade para tensão-base, resultados e referência angular. Não se infere conectividade por proximidade; derivações são pinos explícitos. **Implementado (C5, parte 5)** como tipo `busbar`, porque `bus(...)` é reservado na EVLM para o barramento de sinais: `conductors`, `taps` (2 a 16; ímpares acima e pares abaixo, para que uma derivação nova não mova as demais) e `pitch` (distância entre derivações, que estica a barra). `Vbase` e o tipo Slack/PV/PQ entram com o consumidor deles, o fluxo de carga da região; as bases continuam na região, por pino de equipamento.

### 6.4 Adaptadores

**Decisão de interface para implementação futura.** A categoria SEP terá um único botão **Conversores**, sem subgrupo nem botões separados por conversão. Ao inserir ou selecionar o componente, o usuário escolhe o **Tipo** no inspetor. A miniatura do seletor, o símbolo no Canvas, os terminais e os parâmetros acompanham o tipo escolhido. A troca de tipo deve sinalizar conexões incompatíveis antes de aplicá-la e permitir desfazer.

O botão fica acessível nos dois contextos por ser uma interface de fronteira. Aplicar as regras de compatibilidade a cada tipo e às portas de cada lado. Oferecer somente operações implementadas e compatíveis com os domínios conectados. A entrada única reutiliza Agrupar/Separar para a adaptação elétrica e mantém distintas as operações matemáticas de conversão. Os tipos previstos abaixo seguem seus respectivos estágios de implementação.

- **Unifilar–fases (Agrupar/Separar estendidos).** O Agrupar/Separar existente ganha `conductors` (oculto, como `lines`): pinos nomeados `A`, `B`, `C`, `N`, domínio `b.e#...`. Serve para ligar uma rede unifilar a um **inversor trifásico convencional**, a medidores escalares ou a componentes sem perfil unifilar (figura abaixo). É adaptação **gráfica** e sem custo: o achatamento já faz a ligação.
- **Seletor de fases.** Atalho opcional para ABC→AB/A sem desenhar dois blocos; adiar até haver evidência de uso.
- **Permutação de fases.** Bloco explícito para ACB ou rotações.
- **Conversão EMT↔fasorial.** **Não é** o adaptador: é matemática (medidor/estimador de fasores, fonte controlada por fasor), unidirecional no início, com frequência de referência, janela e atraso declarados (proposta #547, seção 6). E108 e E118 permanecem.

![Adaptador unifilar–fases](img/unifilar/adaptador.svg)

![Alimentador com ramais](img/unifilar/alimentador.svg)

## 7. Componentes compartilhados: arquitetura e matriz

Princípio: **identidade física comum, representações e implementações compatíveis**. Três camadas:

1. **Identidade e dados físicos** (id, prefixo, parâmetros compartilhados, ligações explícitas).
2. **Perfil de portas e símbolo** por contexto (`conv`, `uni`).
3. **Implementação por análise** (EMT, fasorial estacionário, fasorial dinâmico, fluxo), declarada em `SEP_COMPAT[id].analyses/variants`.

Não se criam tipos duplicados: onde o conceito muda de aridade (1φ → 3φ), usa-se **variante de família** (padrão de `vsine`/`vsine3p`, `cpl`, `switch`), com troca no seletor e fios preservados por índice de porta; onde só muda a representação, usa-se o **perfil**.

### 7.1 Legenda e matriz

`EMT` = transitório no FastSim; `FE` = fasorial estacionário; `FD` = fasorial dinâmico (RMS); `FP` = fluxo de potência; `Des.` = redes desequilibradas (ABC com matriz completa); `Novo` = precisa de modelo matemático novo. ✓ existe e é compatível, ◐ parcial/com ressalva, ✗ não, ○ a criar.

| Id atual (FastSim) | Categoria | Símbolo conv. | Símbolo unifilar | Portas conv. | Portas unifilares | Parâmetros compartilhados | Adicionais (SEP) | EMT | FE | FD | FP | Des. | Novo? |
| --- | --- | --- | --- | --- | --- | --- | --- | :-: | :-: | :-: | :-: | :-: | --- |
| `resistor` | Elétrica | zigue-zague | resistor shunt/série | `p n` | `resistor3ph` (grupo ABC + neutro) | `R` | `P` nominal, ligação, papel (série/shunt) | ✓ | ✓ (Z) | ✓ | ✓ (shunt) | ◐ | Variante 3φ (expansão de 3 unidades) |
| `inductor` / reator | Elétrica | bobina | reator | `p n` | `inductor3ph` | `L`, `rser`, `rpar` | `Q` nominal, ligação, Yg/Δ | ✓ | ✓ | ✓ | ✓ | ◐ | Variante 3φ |
| `capacitor` / banco | Elétrica | placas | banco | `p n` | `capacitor3ph` | `C`, `rser`, `v0` | `Q`, `Vn`, `f`, ligação Y/Yg/Δ, SI/pu | ✓ | ✓ | ✓ | ✓ | ◐ | Variante 3φ + equações (seção 9) |
| `vsine`/`vsine3p` | Elétrica | círculo ~ | fonte/rede | `p n` / `a an b bn c cn` | `S` (ABC) [+ `N`] | `Vpk`, `f`, `phase` | Vn de linha, ligação, sequência | ✓ | ✓ | ✓ | ◐ (Slack) | ✓ | Mapa para Slack/PV |
| `isine3p` | Elétrica | círculo → | fonte de corrente | `a an ...` | `S` | `Ipk`, `f` | — | ✓ | ✓ | ◐ | ◐ | ✓ | — |
| `transformer3ph` | Elétrica | pernas/círculos | círculos sobrepostos | 8 (12 com terciário) | `H`, `X` (`T`) + `Hn`, `Xn`, `Tn` | `n1..n3`, `r`, `ll`, `lm`, `lm0`, `conn1..3` | Snom, Vn linha, z%, x/r, tap, `clock` | ✓ | ◐ | ◐ | ✓ | ◐ | `clock`, tap, dados de placa |
| `induction_motor` | Máquinas | círculo M | M | `a b c`, `shaft` | `S` (ABC), `shaft` | `Rs Rr Ls Lr Lm p J B Rc` | Pn, Vn, FP, escorregamento | ✓ | ○ | ○ | ◐ (PQ) | ◐ | Equivalente estacionário e RMS |
| `pmsm`/`wfsm` | Máquinas | círculo SM | SM | `a b c`, `shaft`, `theta` (+`f fn`) | `S`, `shaft`, `theta` (+`F`) | `Rs Ls λ p J B Ld Lq` | Sn, Vn, xd, xq, H | ✓ | ○ | ◐ (clássico RMS) | ✓ (PV) | ◐ | Mapeamento aos modelos SEP |
| `cpl_dc` | Cargas e Geradores | triângulo | — | `p n` + sinais | (sem perfil unifilar; CC) | `P`, `Imax`, ... | — | ✓ | ✗ | ✗ | ✗ | — | — |
| `cpl_ac1` | Cargas e Geradores | triângulo | carga | `a an` + sinais | `L` (A, B ou C) | `P Q FP pqmode Imax` | ZIP, ligação | ✓ | ✓ | ✓ | ✓ | ✓ | ZIP (seção 11) |
| `cpl_ac3` | Cargas e Geradores | triângulo | carga | `a b c` + sinais | `L` (ABC) | idem | ZIP por fase, Y/Δ/neutro | ✓ | ✓ | ✓ | ✓ | ◐ | ZIP, Y com neutro, P/Q por fase |
| `switch` | Elétrica | chave | disjuntor/seccionadora | `p n` (`g`) | `P` e `Q` (ABC) + `g` | estado, `ron`/`roff` | polos, tempos por fase, estado fasorial | ✓ | ◐ | ◐ | ◐ | ✓ | Atuação por fase |
| `voltmeter`/`ammeter`/`power_meter` | Medidas | círculo V/A/W | idem + selo 3φ | `p n` / 4 pinos | grupo + `phases` | — | SI/pu, ABC/012 | ✓ | ✓ | ✓ | ○ | ✓ | Leitura em pu e 012 |
| `fault` | SEP | — | raio | — | `F` (ABC [+N]) | — | `faultType`, `Rf`, `Rg`, `t_on`, `t_off` | ○ | ✓ (SEP-THREE-PHASE) | ○ | ✗ | ✓ | Modelo EMT novo (chaves + R) |
| `line` | SEP | — | traço π | — | `L1`, `L2` (ABC[N]) | — | R,L,C por km, comprimento, matrizes ou 0/1 | ○ | ✓ | ✓ | ✓ | ◐ | Modelo π/ Bergeron com acoplamento |
| `bus` | SEP | — | barra | — | `T1..Tn` | — | `Vbase`, tipo (Slack/PV/PQ) | (rede) | ✓ | ✓ | ✓ | ✓ | Só semântica |
| `equivalent_grid` | SEP | — | fonte+Z | — | `S` | — | Scc, X/R, Z1, Z0 | ○ | ✓ | ✓ | ✓ (Slack) | ✓ | Thévenin com Z0 |
| Térmicos/mecânicos | Mecânica/Térmica | próprios | próprios | domínio próprio | **inalterados** | — | — | ✓ | — | ◐ | — | — | — |

Observações: a coluna "Novo?" é trabalho de modelagem, não de editor. Nada nela autoriza criar um segundo componente quando a variante ou o perfil bastam. Os modelos fasoriais hoje existem como **núcleos puros** (`SEP-PHASOR`, `SEP-LOAD-FLOW`, `SEP-RMS`, `SEP-THREE-PHASE`), ainda não ligados ao Canvas; `FE/FD/FP` "✓" significa que há equivalente matemático definido nesses núcleos, não que o editor já o execute.

## 8. Transformadores unifilares

### 8.1 Portas

![Transformador convencional e unifilar](img/unifilar/transformador.svg)

| Elemento | Convencional (hoje) | Unifilar (proposto) |
| --- | --- | --- |
| Primário | `A B C` + `N` | `H` = `b.e#ABC` (membros `A B C`) + `Hn` = `b.e#N` (membro `N`) |
| Secundário | `a b c` + `n` | `X` = `b.e#ABC` (membros `a b c`) + `Xn` (membro `n`) |
| Terciário | `t1 t2 t3` + `tn` | `T` + `Tn` |
| Total (2 enrolamentos) | 8 pinos | **2 portas principais** + até 2 neutros |
| Total (3 enrolamentos) | 12 pinos | **3 portas principais** + até 3 neutros |

Em ligação Δ, o neutro do lado **não existe** (como hoje, `noNeutral`): nenhuma porta `*n`. Em Y, `*n` existe como porta própria de um condutor (`b.e#N`), o que permite aterrar, ligar impedância de aterramento ou deixar flutuante, **explicitamente**. **Implementado** (`grounding1/2/3` no inspetor): `pin` (padrão, neutro acessível como acima), `solid` (Y aterrado: neutro ligado à terra, sem pino) e `open` (Y não aterrado: neutro flutuante, sem pino); o símbolo mostra o terra ou o neutro isolado (`tests/sep-transformer-grounding.test.mjs`). "Yg" (aterramento sólido) fica como opção que insere internamente a ligação à terra, mostrada no símbolo; é uma decisão de dados (`grounding`), nunca inferida do desenho.

### 8.2 Símbolo

Dois círculos sobrepostos por enrolamento duplo (três para triplo, como o desenho de 130×130 existente), fios agrupados nas portas, e indicação textual do grupo vetorial (`YNd11`) em fonte de engenharia. Sem barramento ligando condutores (Q0 corrige o legado).

### 8.3 Parâmetros

- **Compartilhados** (inalterados): `conn1/2/3`, `n1/2/3`, `r1/2/3`, `ll1/2/3`, `lm`, `lm0`, `rpar`, `level`, `windings`.
- **Adicionais (placa)**: `Snom`, `Vn` de **linha** por enrolamento, `z%` e `x/r` (ou `r%`, `x%`), `i0%` e `P0` (a vazio), `tap` (posição ou relação), `clock` e `grupo vetorial`, `grounding` por lado.
- **Derivação para o modelo EMT** (convertida uma vez, guardando dado original e origem, como em `bases.js`): relação de espiras do enrolamento `n_k = Vn_fase,k / Vn_fase,ref` (com `√3` só onde a tensão de enrolamento difere da de linha: Δ), `Zbase,k = Vn,k²/Snom`, `Z = z_pu · Zbase`, divisão de `R` e `Ll` entre enrolamentos (hipótese declarada: 50/50, editável), `lm` a partir de `i0%`. Os valores derivados aparecem no inspetor como somente leitura, junto da origem.
- **Defasagem e grupo vetorial.** O modelo atual fixa uma orientação de Δ (fase *k* à *k+1*). O número de relógio exige **variantes de ligação** (permutação de terminais e polaridade no achatamento). Isto é novo e precisa de teste numérico de defasagem (30° para Dyn11/YNd11, 150°, 180°, 0°); não se deriva defasagem do símbolo.
- **Sequência zero e aterramento.** `lm0 = 0` (três unidades independentes, sem acoplamento de fluxo de sequência zero) e `lm0 > 0` (núcleo compartilhado) já existem. A matriz de sequência zero para a análise estacionária segue a tabela de ligações da proposta (#547, seção 5).
- **Tap e fasorial.** `tap` é relação residual em pu, nunca altera a base (conforme B1).

### 8.4 Compatibilidade com o modelo EMT atual

`transformer3ph` continua sendo a **única** definição física, expandida por `model.js` (linha 204) em três monofásicos. O perfil `uni` apenas muda quais pinos são fiáveis; a expansão recebe os mesmos pinos `A B C N a b c n`. O teste de equivalência (seção 15) garante que a resposta é idêntica.

## 9. Capacitor, banco de capacitores, reator e resistor

### 9.1 Variantes

`capacitor` ganha a família `phases`: `capacitor` (monofásico, como hoje) e `capacitor3ph` (categoria `variant`, não listada na paleta). O mesmo para `inductor3ph` e `resistor3ph`. **Dentro de uma região**, a variante inicial segue a **configuração da região** e o contexto do ponto de inserção (padrão `SEP_COMPAT[id].contextDefault`, função pura de `region.representation` e do destino), sempre com o seletor visível:

> **Ramais implementados** ([SEP-LATERALS.md](../SEP-LATERALS.md)): num ramal usa-se o banco trifásico com `phases` = fases presentes, e não o componente monofásico; `phase_tap` começa o ramal.
>
> Seletor entre a peça monofásica e o banco, na peça já colocada: **adiado por decisão de projeto**. Os pinos do R/L/C monofásico (dois terminais `a`,`b`) não correspondem por índice aos do banco (`a b c` mais `n` ou `a2 b2 c2`), então a troca descartaria fios ou os ligaria errado; a escolha do banco na inserção por contexto (PR de inserção) cobre o caso principal.

| Contexto de inserção | Variante inicial |
| --- | --- |
| Região de representação `single` (monofásica) | Monofásico (`capacitor`) |
| Região trifásica (`abc`, `012` ou `positive`), sobre o fundo ou sobre um fio agrupado `ABC`/`ABCN` | Banco trifásico (`capacitor3ph`) |
| Sobre fio ou barra agrupados com um só condutor (`A`, `B` ou `C`, ramal monofásico) ou dois (`AB`) | Monofásico, no condutor correspondente |
| Fora de região | Monofásico, como hoje |

A escolha é feita **na inserção** e mostrada ao usuário; nunca muda depois por conta própria. Trocar a região ou o modo não converte instâncias existentes.

Papel (`role`): **shunt** (um grupo `P` + neutro/terra conforme a ligação) ou **série** (grupos `P` e `N`: três elementos iguais em série com as fases). Série e shunt são parâmetros explícitos, não inferidos.

### 9.2 Parametrização do banco

| Dado | Unidades | Observação |
| --- | --- | --- |
| Capacitância por fase `C` | F, µF, nF | Dado físico de referência (por unidade do banco) |
| Potência reativa nominal `Qn` | var, kvar, Mvar | Trifásica total |
| Tensão nominal `Vn` | V, kV | **De linha** (RMS) |
| Frequência nominal `fn` | Hz | Herdada de `region.fNom` ou explícita |
| Ligação | `Y`, `Yg`, `Δ` | Dado explícito |
| SI/pu | `S`, `pu` | Com base `Sb`, `Vb` da zona (B1) |
| `rser`, condições iniciais | Ω, V | Por unidade; `v0` por fase |
| Chaveamento | — | **Evolução futura**: passos, estado, atuação por fase |

Armazena-se **o dado informado** (`C` ou `Qn`), com unidade e origem; o outro é derivado e exibido. Trocar de `C` para `Qn` não altera o circuito físico.

### 9.3 Equações (verificadas numericamente por fasores)

Com `ω = 2πfn`, `V_L` tensão de linha RMS, `V_f = V_L/√3`.

Ligação **estrela** (Y ou Yg): cada capacitância vê `V_f`.

```text
Q = 3 · ω C_Y · V_f² = ω C_Y V_L²        C_Y = Q / (ω V_L²)
```

Ligação **triângulo**: cada capacitância vê `V_L`.

```text
Q = 3 · ω C_Δ · V_L²                     C_Δ = Q / (3 ω V_L²) = C_Y / 3
```

Admitância equivalente por fase em estrela: `Y_eq = jωC_Y = j3ωC_Δ`. Com **capacitâncias simétricas** e `C_Y = 3 C_Δ`, as correntes de linha dependem só das tensões de linha e a equivalência vale em regime senoidal também sob **tensões desequilibradas**, desde que o neutro do Y esteja **isolado** (Y sem caminho de retorno): Y isolado e Δ são equivalentes nos terminais. Já o **Y aterrado (Yg)** oferece caminho de sequência zero e pode se comportar de forma diferente do Δ quando há tensão ou corrente de sequência zero (desequilíbrio com terra, falta fase-terra). O Δ nunca tem esse caminho. Por isso a ligação continua sendo dado explícito: `Y` (neutro isolado) e `Δ` equivalem-se; `Yg` é outra coisa. Ressalva: a equivalência exige as três capacitâncias iguais; com valores diferentes a transformação estrela–triângulo tem outros valores e este plano não a usa.

Com resistência série `Rs` por unidade (Y) e `Qn` definida nos terminais do ramo à tensão `V_f`, `Q_f = Qn/3`, `X = 1/(ωC)`, e `S_f = V_f²/(Rs + jX)`:

```text
Q_f · X² − V_f² · X + Q_f · Rs² = 0
X = [ V_f² + √(V_f⁴ − 4 Q_f² Rs²) ] / (2 Q_f)        existência: V_f² ≥ 2 Q_f Rs
C = 1/(ωX),     P_perdas/fase = V_f² Rs / (Rs² + X²)
```

Em pu (base `Sb`, `Vb = V_L`): `b_pu = ω C_Y Vb²/Sb = Qn/Sb` (Y) e `b_pu = 3 ω C_Δ Vb²/Sb = Qn/Sb` (Δ). `Qn` é **dado de placa em `fn`**, não uma restrição à simulação em outra frequência. Com `C` fixo e tensão constante, o **capacitor ideal** (`Rs = 0`) dá `Q(f) = Qn · f/fn`. Com resistência série, a magnitude da potência reativa por ramo é `|Q| = V² ωC / (1 + (ωC Rs)²)` e **não** é proporcional a `f`; a conversão entre `C` e `Qn` com `Rs ≠ 0` usa a equação do segundo grau acima, em `fn`, e a relação com `Rs` nula é só o caso limite.

Exemplo numérico (conferido por fasores, erro relativo < 5·10⁻¹⁶): `Qn = 1,2 Mvar`, `V_L = 13,8 kV`, `60 Hz` → `C_Y = 16,7144 µF`, `C_Δ = 5,5715 µF`, `Qn/Sb = 0,012 pu` com `Sb = 100 MVA`; com `Rs = 0,5 Ω` por unidade, `C = 16,7146 µF` e perda de `1,260 kW` por fase; em 50 Hz, o mesmo `C_Y` dá `1,0 Mvar`.

![Capacitor e banco](img/unifilar/banco-capacitores.svg)

### 9.4 Reator e resistor

Mesmo raciocínio: reator (`Qn` absorvida) `L_Y = V_L²/(ω Qn)`, `L_Δ = 3 V_L²/(ω Qn)`; resistor (`Pn`) `R_Y = V_L²/Pn`, `R_Δ = 3 V_L²/Pn`. Exemplo (1,2 Mvar ou 1,2 MW, 13,8 kV, 60 Hz): `L_Y = 0,4210 H`, `L_Δ = 1,2629 H`, `R_Y = 158,70 Ω`, `R_Δ = 476,10 Ω`. Funções puras em módulo único (`shunt-equivalents`), usado pela interface, pelas expansões e pelos testes, para não copiar fórmulas.

### 9.5 Não alterar a topologia silenciosamente

Um `capacitor` de dois pinos **não** é convertido em banco por ser movido para a região: ele pode ser um elemento de um filtro monofásico. A transferência de um capacitor existente é uma **decisão** (seção 13): "manter como monofásico (ramal `A`, `B` ou `C` com retorno)" ou "substituir por banco trifásico de 3 unidades idênticas" — esta só oferecida quando seus dois pinos ligam condutores identificáveis. Nada se perde: `C`, `rser`, `v0` e conexões ficam guardados.

## 10. Máquinas e outros componentes

Uma máquina trifásica no perfil `uni` expõe: uma porta elétrica agrupada `S` (`b.e#ABC`) e, **separadas**, o eixo mecânico (`shaft`, domínio mecânico), a excitação (`F` = `f`,`fn`, só na `wfsm`), entradas de controle e saídas de medição (`theta`) como sinais. Portas térmicas não existem hoje; se vierem, entram como porta térmica própria. Nenhuma linha desenhada une domínios: o desenho usa cor, espessura e estilo próprios por domínio (elétrico agrupado grosso com traços; mecânico haste; sinal tracejado) e **não** liga corpo a sinal.

![Máquina](img/unifilar/maquina.svg)

Neutro: `induction_motor` e `pmsm` não têm pino de neutro; no perfil `uni`, `S` é `ABC` e a ausência do caminho de sequência zero é documentada. Uma máquina com neutro acessível exige um parâmetro novo `neutral = floating|port` (decisão de modelo, futura).

O mesmo princípio vale para fontes (`vsine3p`: `S`), cargas (`cpl_ac3`: `L`), chaves (`P`/`Q`), medidores (grupo + `phases`). Domínios diferentes nunca são agrupados.

## 11. Cargas e geradores: evolução ZIP

Estende-se a família de #589 (`cpl_dc`, `cpl_ac1`, `cpl_ac3`) sem criar outra. O componente continua o mesmo; ganha o parâmetro `loadModel` e os coeficientes.

### 11.1 Modelo

Por fase *k* e tensão normalizada `v = V/V0`:

```text
P = P0 · ( zp·v² + ip·v + pp ),    zp + ip + pp = 1
Q = Q0 · ( zq·v² + iq·v + pq ),    zq + iq + pq = 1
```

Composição **independente** de P e Q, por fase quando aplicável (`P0, Q0` e coeficientes por fase ou comuns). Casos puros: Z (`zp=1`), I (`ip=1`), P constante (`pp=1`, o modelo atual de #589). Verificação numérica de exemplo (P0 = 1 MW, Q0 = 0,3 Mvar, `(0,3; 0,4; 0,3)` para P e `(0,5; 0; 0,5)` para Q, `v = 0,9`): `P = 903 kW`, `Q = 271,5 kvar`.

### 11.2 Implementação por análise

| Parcela | EMT | Estacionário/fluxo |
| --- | --- | --- |
| Z | Admitância `Y = (P0 − jQ0)/V0²` por fase como R e L (ou C) em **uma frequência de referência declarada**; fora dela o equivalente tem erro (limitação documentada) | Admitância constante |
| I | Fonte de corrente com amplitude proporcional a `V` e ângulo preso à fase (reaproveita o ângulo de referência `theta` do `cpl_ac`) | Corrente constante com ângulo da tensão |
| P | Núcleo atual de #589, preservando `Imax`, `Slim`, `Vmin`, `priority`, `pdir`, `qdir` e o comportamento temporal monofásico/trifásico | Injeção PQ |

Preserva-se: potência constante CC (`cpl_dc`) só transitória; limitações físicas (limites de corrente e potência aparente). Para o trifásico, hoje as três fontes de corrente estão **em triângulo** e não há neutro: P/Q **por fase** e ligação Y com neutro exigem a variante de expansão nova (seção 17, R4). O catálogo (`SEP_COMPAT`) acrescenta `loadModels: ['constant-power','constant-impedance','constant-current','zip']` ao item `cpl`, como o código já prevê.

## 12. Independência entre representação e solução

A representação gráfica (convencional ou unifilar) e a solução (EMT, fasorial estacionário, RMS, fluxo, curto-circuito) são **ortogonais**:

```text
          desenho (conv | uni)                 região: modo + representação + análise
                │                                        │
     condutores identificados                  escolhe o compilador
                │                                        │
      ┌─────────┴──────────┐                 ┌───────────┴────────────────┐
      ▼                    ▼                 ▼                            ▼
  achatamento →        mapa SEP →        EMT (netlist ABC)     SEP: ABC 3×3 | 012 | positiva
  netlist FastSim      barras/ramos      (3 fases instantâneas) (fluxo, curto, RMS)
```

- Um unifilar **pode** ser simulado em EMT com as três fases calculadas individualmente: o achatamento gera a netlist ABC e nada pressupõe equilíbrio ou sequência positiva.
- Redução a sequência positiva só é aceita quando todos os componentes e ramais são compatíveis (nenhum ramal monofásico/bifásico, sem desequilíbrio declarado). O validador explica a incompatibilidade, indicando ABC ou 012 (como em `checkRegionSettings`).
- ABC e 012 usam as matrizes completas; redes de sequência independentes só quando há desacoplamento, como na proposta #547.
- O domínio de uma porta física agrupada é **neutro quanto ao método**; portas `phasor(...)` continuam existindo apenas nos contratos de submodelos EVLM.

### 12.1 Redes híbridas CA/CC e transmissão HVDC

**Decisão de arquitetura (22/12/2026). Implementação futura.** Uma mesma Região SEP deve admitir trechos CA e CC, inclusive elos HVDC ponto a ponto e redes multiterminais. O usuário pode conectar duas redes CA por estações conversoras e uma linha CC sem criar uma região especial para HVDC. A representação unifilar é independente da tecnologia da estação e do método de solução.

**Estação conversora** será um componente de potência com seleção interna de tecnologia (LCC, VSC de dois níveis ou MMC) e nível de modelagem. Expõe terminais elétricos CA e CC, com controle e medições conforme o modelo. O item **Conversores** da seção 6.4 continua responsável pela adaptação de portas e representações na fronteira. Para a paleta não confundir os dois, usar rótulos distintos (por exemplo, "Conversores de portas" para o botão de fronteira e "Estação conversora" para o componente de potência; a definir). Agrupar fios ou transformar coordenadas não realiza conversão física de potência CA/CC.

#### Condutores e equipamentos

Estender os perfis de portas e o catálogo compartilhado. Identificar o sistema elétrico e a função de cada terminal explicitamente, pois a letra N pode indicar neutro CA ou polo negativo CC. Os nomes abaixo são uma convenção proposta para a especificação dos perfis. **O sistema faz parte da identidade do conjunto**: o domínio do feixe CA é `b.e#...` e o do CC é `b.d#...`, de modo que o `N` do neutro CA e o `N` do polo negativo CC nunca se confundem e uma porta CA nunca liga numa CC (`bundle-system-mismatch`, sem adaptador: a passagem é uma estação conversora). Os conjuntos CC válidos são `PR`, `PN` e `PMN`, só na forma canônica; nomes de **condutor** (A, B, C, N, P, M, R) ficam separados de nomes de **porta** de componente (por exemplo, P e Q, e Pn e Qn, nas chaves). A identidade dos condutores CC e as bases da zona CC são propostas no núcleo puro pela PR #662 (fatia 1; atualizar este texto depois da integração); o editor e os componentes ainda não existem.

| Perfil | Condutores | Função |
| --- | --- | --- |
| CA trifásico | A, B, C e opcionalmente N | Fases e neutro |
| CC monopolar | P, R | Polo e retorno, com polaridade e caminho de retorno declarados |
| CC bipolar | P, N | Polos positivo e negativo |
| CC bipolar com retorno metálico | P, M, N | Polos e condutor metálico de retorno |

- Reutilizar as famílias de barra e linha com variantes CA e CC. Permitir parâmetros por condutor e representar explicitamente o retorno, o aterramento e os acoplamentos pertinentes. Não unir M, R, neutro CA e terra implicitamente.
- Compatibilidade de componente com o sistema (CA ou CC) é um **eixo próprio por variante**, separado da representação (ABC, 012, sequência positiva, unifilar) e da análise; o catálogo atual trata todas as variantes como CA. Estender falta, chave e medidores para CC. Prever faltas polo–terra, polo–polo e de ambos os polos à terra. Em CC, a abertura não pode pressupor um zero natural de corrente. Explicitar o modelo de interrupção e o caminho de dissipação da energia indutiva.
- Usar as mesmas regras de compatibilidade na paleta, na inserção, na transferência e na validação EVLM. Preservar a conexão por identidade dos condutores. Bloquear ligações incompatíveis com diagnóstico. Manter os arquivos CA existentes e o comportamento das variantes atuais.

#### Modelagem, bases e controle

| Nível proposto | Uso | Contrato mínimo |
| --- | --- | --- |
| Regime permanente | Fluxo de potência híbrido CA/CC | P e Q no lado CA, tensão e corrente CC, perdas e limites |
| Médio dinâmico | Estudos de controle e estabilidade | Estados de energia, controles, referências e saturações |
| Chaveado | EMT | Topologia, comutação e disparos explícitos |
| Detalhado | Estudos de dispositivos | Modelos e perdas dos semicondutores conforme suporte |

Habilitar apenas combinações de tecnologia, modelo e análise validadas. No fluxo híbrido, resolver a rede CC com grandezas reais e acoplá-la às equações CA pelas estações. Definir por ilha CC a regulação de tensão (estação reguladora ou controle compartilhado por droop), as referências de potência das demais estações e o tratamento dos limites. Distinguir a referência de potencial do circuito da regulação da tensão do elo. No modelo médio e no EMT, declarar os estados e as condições iniciais.

Cada zona CC declara os terminais da tensão-base (polo–terra, polo–retorno ou polo–polo) e se a potência-base é por polo ou total. Para o mesmo par de terminais e a mesma convenção de potência, usar $I_b=P_b/V_b$ e $Z_b=V_b^2/P_b$. Exemplo de bipolo simétrico de ±320 kV e 1 GW total: 640 kV e 1 GW entre polos, ou 320 kV e 500 MW por polo, dão 1,5625 kA em ambos os casos; as impedâncias-base, porém, diferem: $Z_b=V_b^2/P_b$ vale 409,6 Ω entre polos e 204,8 Ω por polo. Declarar a convenção junto com qualquer valor em pu. Não aplicar fatores trifásicos no trecho CC nem inferir tensão polo–terra de uma rede flutuante. Parametrizar L e C em SI até definir bases dinâmicas próprias para CC.

#### Entregas e aceitação propostas

1. Perfis CA/CC, bases, barras, linhas, medição, faltas e manobra. Testar isolamento entre polos, continuidade do retorno, rejeição de conexões incompatíveis e ida e volta JSON/EVLM.
2. Elo ponto a ponto com duas estações. Comparar o unifilar com um circuito convencional equivalente em EMT. Com potências positivas entrando na estação, conferir $P_{CA}+P_{CC}=P_{perdas}+dE/dt$ e o balanço em regime permanente. Ensaiar os sentidos de transferência admitidos pela tecnologia.
3. Fluxo híbrido e rede multiterminal. Verificar divisão de potência, controle de tensão, perdas e limites. Diagnosticar ilhas sem referência adequada. Documentar hipóteses, tolerâncias e modelos efetivamente disponíveis antes de habilitar cada opção.

## 13. Transferência entre regiões

Função pura `planTransfer(state, ids, destino)`, sem efeito colateral, devolve o plano completo para visualização, decisão e aplicação atômica.

### 13.1 Classificação

| Caso | Tratamento |
| --- | --- |
| Componente sem perfil alternativo (ex.: diodo) | Move sem alterar (compatibilidade por análise, como hoje) |
| Perfil `conv` → `uni` com **mesmo conjunto de condutores** em todos os fios | **Inequívoco**: troca `view`, mapeia cada fio de membro para o pino de grupo; três fios paralelos entre dois membros que viram um só viram **um fio agrupado** |
| Fios de fronteira (um lado dentro, outro fora) | Insere adaptador unifilar–fases na fronteira (decisão confirmada) ou mantém o pino convencional exposto, mostrando o motivo |
| Pinos individuais ligados a redes diferentes (ex.: `A`→rede 1, `B`→rede 2) | **Ambíguo**: exige decisão (manter convencional, inserir adaptadores, cancelar) |
| `uni` → `conv` | Expande cada fio agrupado em N fios por condutor, nos pinos físicos; barras viram junções |
| Elemento 2 pinos → banco (R, L, C) | Decisão (seção 9.5) |
| Dados exclusivos do destino ausentes | Lista os campos faltantes; usa padrões **somente** os declarados e visíveis |

### 13.2 Prévia, cancelamento e desfazer

O arraste mostra a prévia do símbolo e das portas do destino (A4) e, ao soltar, o plano: portas antes/depois, fios que se fundem ou se dividem, adaptadores a inserir, parâmetros derivados, campos preservados do outro contexto e avisos. **Cancelar** devolve o estado anterior. **Confirmar** aplica uma única operação (mover + associar + `view` + fios + adaptadores) e **um** passo de desfazer/refazer, no mesmo molde do mover e associar do A4. Nada se descarta: `extra` guarda o que é exclusivo; fios sem destino viram adaptador ou impedem a operação.

## 14. Persistência e compatibilidade

| Camada | Mudança | Compatibilidade |
| --- | --- | --- |
| Documento JSON | Parâmetro oculto `view`; pino de grupo no descritor; fios comuns. `FORMAT_VERSION` fica 6 | Arquivos sem esses elementos: **bytes idênticos** ao salvar. Versão anterior do app recusa arquivo com `view`/tipos novos (mesmo critério da região) |
| EVLM | `electrical(size, conductors)`; componente de grupo expande em condutores (`H=bus1` → `H.A=bus1.A ...`); `view` nos membros da região | `size` sem `conductors` mantém sentido (3 = ABC) e nenhum arquivo existente o usa em simulação (FastSim recusa `size>1`) |
| IR | Portas/pinos com `conductors`; redes de grupo com redes escalares derivadas (`{group, conductor}`) | Campos aditivos; consumidores antigos veem as redes escalares |
| Compilador | Achatamento generalizado (`model.js`); expansão de variantes 3φ | Netlist idêntica à convencional equivalente |
| Validador | Novos códigos para condutores e perfil; E118 estendido; relação com E108/W207 | Existentes inalterados |
| Netlist/diagrama | `netlist-diagram.js` gera só convencional | Sem regressão |
| Catálogo (`catalog-data.js`, `catalog.json`, `build-evlm-catalog.mjs`) | Variantes 3φ, `view`, novos tipos SEP | Regerar e testar `evlm-catalog.test.mjs` |
| Editor compartilhado | Compatibilidade de feixes identificados; só domínio FastSim declara grupos | **EEVL Spice não declara portas de grupo**; teste de regressão com os exemplos do Spice |
| Renderização SVG | Estilo do fio agrupado e do pino de grupo; fim das barras do `unifilarGeometry` | Classes CSS com tokens de tema |
| Exportação (`canvas-export.js`) | Verificar inlining do estilo do fio agrupado e das etiquetas | Teste visual de exportação |
| AI Connection | Ferramentas expõem `conductors` e `view` em validate/compile; `fastsim.sep.run` inalterada | Atualizar o catálogo de ferramentas; a Skill não muda |
| Submodelos (`fastsim/submodel.js`) | Pinos de grupo nascem de nets de grupo na fronteira, com `size`/`conductors` | Teste de ida e volta |
| i18n | pt-BR, en, es: etiquetas de grupo, mensagens, categoria SEP, ajuda; ids `A B C N` universais | `docs/I18N.md` |
| Ajuda | Páginas de ajuda dos tipos novos e seção "Na Região SEP" nos existentes | `assets/js/help/components/fastsim` |

## 15. Testes de aceitação

### 15.1 Lista obrigatória

| Requisito | Tipo | Verificação |
| --- | --- | --- |
| Sem duplicação na biblioteca | Automatizado | Nenhuma `ref` de `SEP_LIBRARY_LAYOUT` presente em outra categoria; todo item SEP é `scope: region`; `compatibility` inalterada |
| Miniaturas mudam sozinhas | Automatizado + visual | Alterar a região ativa regera miniaturas do transformador, máquinas e cargas; hover e filtro não; capturas desktop e celular |
| Transformador, 1 porta por enrolamento | Automatizado | `ports(view=uni)`: 2 (ou 3) portas principais + neutros só em Y; Δ sem neutro; pinos físicos preservados no mapa |
| Banco de capacitores por Q | Numérico | Tabela da seção 9.3 (Y, Δ, `Rs`, pu, 50 Hz), por fasores, tolerância 1e-12 relativa; ida e volta C↔Q |
| Máquina preserva o eixo | Automatizado | Eixo, `theta`, `f/fn` fora do grupo; nenhum fio une domínios |
| Adaptador unifilar–fases | Automatizado + numérico | Rede unifilar → Separar → inversor convencional; netlist equivalente |
| Rede equilibrada e desequilibrada | Numérico | Item 15.2 |
| Alimentador com ramais 1φ e 2φ | Numérico | Ramais A e AB só carregam seus condutores; corrente nas fases ausentes é zero por construção |
| Neutro e aterramento | Numérico | Y flutuante, Yg, impedância de aterramento; corrente de neutro e soma das correntes de fase |
| Transferência entre regiões | Automatizado | `planTransfer` (inequívoco, ambíguo, fronteira); aplicar, cancelar, desfazer e refazer num passo |
| Salvar, reabrir, desfazer, refazer | Automatizado | Ida e volta JSON/EVLM idêntica, incluindo `view`, grupos e parâmetros SI/pu |

Além disso: golden test de que **arquivos existentes** (exemplos do FastSim e do Spice) abrem e salvam sem mudança de texto; bateria de pinos (Q0): nenhum símbolo desenha segmento entre pinos de condutores diferentes.

### 15.2 Teste numérico principal: convencional × unifilar

**Objetivo.** A representação não pode alterar a resposta física.

**Circuito.** Fonte trifásica 13,8 kV/60 Hz atrás de impedância; linha RL; transformador Δ–Yg (e variante Yg–Yg com `lm0`); carga trifásica **desequilibrada** (resistências e indutâncias diferentes por fase); banco de capacitores chaveado em t₁; falta fase-terra (A–G) em t₂ com `Rf`; neutro com impedância de aterramento. Cada variante é desenhada **duas vezes**: (a) convencional, com todos os pinos e fios; (b) unifilar, com portas agrupadas.

**Igualdade de entradas (verificada, não presumida).**

| Item | Regra |
| --- | --- |
| Parâmetros físicos | Mesmos textos de parâmetro por componente (mesmos ids) |
| Condições iniciais | `v0`, `i0`, estados |
| Eventos | Mesmos instantes e estados de chave |
| Passo e solver | Mesmo `dt`, opções de iteração, intervalo de gravação |
| Sinais gravados | Medidores por fase em ambos: tensões de fase e correntes de cada fase e do neutro |

**Comparação.**

1. **Estrutural:** netlists achatadas isomorfas (canonicalizar nomes de redes); em caso de diferença, reportar a primeira divergência.
2. **Numérica ponto a ponto:** mesmo vetor de tempos; para cada amostra *k* de cada grandeza, critério misto no estilo `allclose`, com duas escalas distintas:

   ```text
   |x_uni,k − x_conv,k| ≤ atol + rtol · |x_conv,k|
   rtol = 1e-9                  (relativa à própria amostra)
   atol = 1e-12 · F             (piso absoluto, F = maior amplitude da mesma grandeza entre as três fases)
   ```

   `rtol` cobre a diferença de arredondamento proporcional ao valor; `atol` só vale perto de zero (cruzamentos por zero, correntes pequenas) e, por ser `1e-3` de `rtol·F`, não a torna redundante nem a substitui. O isomorfismo estrutural deve dar igualdade exata; a tolerância cobre apenas a ordem de montagem da matriz. A comparação é **sempre entre as duas representações**, também para a corrente de neutro e a componente de sequência zero.

   **Valor absoluto próximo de zero só onde há justificativa física.** O requisito adicional `|x| ≤ 1e-9 · F` (em **ambas** as versões, não só na diferença) vale exclusivamente nestes casos de controle, nunca no circuito principal desequilibrado com falta fase-terra (onde essas correntes são fisicamente não nulas e só se compara a diferença):

   | Caso de controle | Grandeza esperada nula | Justificativa |
   | --- | --- | --- |
   | Carga e fonte equilibradas, neutro isolado, sem falta | Corrente de neutro e componentes 0 e 2 | Simetria |
   | Ramal sem a fase C (AB) | Corrente na fase C do ramal | Condutor inexistente |
   | Lado em Δ ou Y isolado | Corrente de sequência zero no enrolamento | Sem caminho de retorno |
3. **Sensibilidade (anti falso positivo):** repetir com uma troca B↔C num fio do unifilar e com uma carga ligeiramente alterada; o teste **deve falhar**.
4. **Desequilíbrio:** comparar também as componentes 0, 1 e 2 (Fortescue) das correntes, para provar que a corrente de sequência zero é a mesma.

Os valores de referência do banco, ZIP e Fortescue desta seção e da 9 foram verificados por fasores independentes (erro relativo < 5·10⁻¹⁶). A bateria de execução está em `tests/sep-conductors-flatten.test.mjs` (PR U3): circuito com fonte Yg, linha, transformador Δ–Yg com neutro aterrado por impedância, carga desequilibrada, banco de capacitores em Y e falta A–G, desenhado convencional e com feixes ABC e ABCN (Agrupar/Separar identificados); netlists isomorfas, correntes e tensões iguais com `rtol = 1e-9` e `atol = 1e-12·F`, componentes de Fortescue, sensibilidade (B↔C trocados e carga alterada fazem o teste falhar) e casos de controle (equilibrado sem falta, ramal AB). **Limites desta PR:** os trechos unifilares usam Agrupar/Separar; portas de grupo nos próprios componentes (transformador etc.) e a faixa de neutro aterrado por `Yg` chegam com a U4. Banco chaveado e `Rg` variável não entram.

## 16. Plano de implementação em PRs

### 16.1 Revisão das etapas de #547 com o estado da `main`

| Etapa | Estado | Ajuste |
| --- | --- | --- |
| A (região, EVLM/IR, Canvas, contexto) | **Concluída** (A1–A4: #590, #595, #598, #600) | Corrigir símbolo (Q0) e reorganizar biblioteca (L) |
| B (bases, unidades, zonas) | B1 concluída (#603); **B2 (EVLM/IR) e B3 (UI) pendentes** | **Seguem em paralelo**, sem esperar a Etapa U (ver 16.4) |
| **U (nova)** | — | **Portas agrupadas e conexões unifilares** |
| C (biblioteca integrada, variantes, EMT ABC) | Parcial (catálogo e contexto feitos) | Dividida em C2–C6 depois de U |
| D–H | Futuras | Sem alteração de escopo |

**Recomendação:** inserir a Etapa U antes de C. A biblioteca SEP completa (C) depende de portas agrupadas para existir de forma coerente (transformador, banco, linha, falta). U **não bloqueia** B nem os itens L e Q0.

### 16.2 Sequência

```text
Q0 ──────────────────────────────────────────────┐ (independente)
L1 ──► L2 ───────────────────────────────────────┤ (biblioteca; só depende de A4)
B2 ──► B3 ───────────────────────────────────────┤ (Etapa B, paralelo)
U1 ──► U2 ──► U3 ──► U4 ──► C2 ──► C3, C4, C5 ──► C6
              └────► U5 (EVLM/IR/validador; paralela a U3/U4)
Z1 ──► Z2  (ZIP; só depende de #589; Z2 usa C-conv)
```

### 16.3 Detalhamento

| PR | Escopo | Depende de | Arquivos principais | Aceitação | Testes | Riscos |
| --- | --- | --- | --- | --- | --- | --- |
| **Q0** (implementada) | Símbolo unifilar não une pinos: sem barramento; fios individuais saindo do corpo | A4 | `view/unifilar-symbol.js`, `fastsim-view.js` | Nenhum segmento liga dois pinos; símbolo legível | Geometria pura; capturas | Baixo |
| **L1** (implementada, sem a seção de ajuda por componente) | `SEP_COMPAT` × layout visual; categoria SEP só exclusivos; itens futuros desabilitados | A4 | `editor/regions.js`, paleta, i18n, ajuda | Zero duplicados; `compatibility` e `checkTransfer` iguais | Teste de duplicação; regressão #600 | Médio (descoberta) |
| **L2** (decisões aprovadas; implementação pendente, seção 4.3) | Paleta contextual completa: ícones, disponibilidade, dicas e validação de inserção | L1; perfis U4 e variantes disponíveis | `experiments/fast-sim/app.js`, `regions.js`, `fastsim-view.js`, código de inserção, CSS/i18n | Critérios da seção 4.3; posições fixas, compatibilidade por variante/contexto e correspondência com o Canvas | Unitário + navegador + regressão Spice | Médio (interface e inserção) |
| **U1** (implementada: `assets/js/editor/conductors.js`, `tests/sep-conductors-core.test.mjs`) | Núcleo puro `editor/conductors.js`: conjuntos, domínio canônico, compatibilidade, plano de achatamento, seleção de fases | — | novo + testes | Todas as combinações da seção 5.2 | Unitários; propriedades (ordem não importa) | Baixo |
| **U2** (implementada: feixe identificado em Agrupar/Separar, `tests/sep-conductors-editor.test.mjs`; U2b: marcas do fio agrupado, `view/conductor-marks.js`) | Editor: porta de grupo identificada, `checkPortCompatibility`, `computeNets`, desenho do fio agrupado, Agrupar/Separar com `conductors`, junções | U1 | `document.js`, `fastsim.js`, `fastsim-view.js`, `commands.js`, `wire-*.js` | Ligações por nome; recusas com motivo; sem efeito no Spice | Documento, JSON ida e volta, regressão Spice | **Alto** (núcleo compartilhado) |
| **U3** (implementada: `tests/sep-conductors-flatten.test.mjs`, achatamento por nome em `fastsim/model.js`) | Achatamento em `toNetlist` e **teste numérico principal** | U2 | `fastsim/model.js`, `tests/` | Isomorfismo e igualdade 1e-9 (15.2) | Seção 15.2 | Médio |
| **U4** | Perfil de portas por contexto (`view`), `planTransfer`, transferência atômica, selo de legado; transformador como primeiro cliente. **Implementada em duas PRs:** parte 1 (perfil `view`, achatamento, `planTransfer` puro) e parte 2 (`applyTransfer` atômico com um passo de desfazer, adaptadores, fio do neutro preservado, diagnósticos e lista de membros legados). **Pendente de interface:** prévia e diálogo de confirmação do plano no arraste, selo visual de legado e ligação ao arraste do Canvas (`applyDropWithProfile` está pronto). | U2, U3, A4 | `regions.js`, `region-interaction.js`, `fastsim.js` | Seção 13 completa | Unitário + navegador | Alto |
| **U5** (parte 1 implementada: `electrical(size, conductors)` no leitor, validador, IR e contrato de submodelo, `tests/evlm-conductors.test.mjs`; parte 2 implementada: componente de grupo na EVLM — `S=bus` com `view='uni'` expande em `bus.A`, `bus.B`, `bus.C`, validador (E118/E106) e `tests/evlm-group-pins.test.mjs`; parte 3 implementada: portas de modelo agrupadas com condutores nomeados — uma porta por condutor (`bus.A`, ...), instância `bus=g` liga `bus.A=g.A, ...`, `tests/evlm-group-ports.test.mjs`; `size>1` sem nomes de condutor segue bloqueando; parte 4 (print simples) implementada: o desenho em diagrama é escrito com `view=uni`, portas de grupo (`S=n1`) e pinos convencionais sobre um condutor como `n1.A`, `tests/evlm-print-uni.test.mjs`; parte 5 (AI Connection) implementada: `evlm.catalog` com `type` devolve `unifilar: {ports, note}` nos tipos com perfil `uni` (portas de grupo e como escrever `view=uni`, `S=bus`, `bus.A`), gerado em `docs/evlm/catalog.json`, teste em `tests/evlm-tools.test.mjs`; parte 6 implementada: leitura do texto de volta ao diagrama unifilar, com Agrupar, Separar e barramento em linhas de `wires`, e sync das edições, `tests/evlm-uni-roundtrip.test.mjs`) | EVLM/IR/validador/print/sync/AI Connection/submodelos para grupos | U2 (paralela a U3/U4) | `evlm/*`, `docs/evlm/*` | Ida e volta; arquivos antigos intactos | `evlm-*.test.mjs` | Médio |
| **C2** (parte 1 implementada: `clock` por fasores em `fastsim/clock.js`, `tap`, derivação de placa em `editor/transformer-nameplate.js`, `tests/sep-transformer-clock.test.mjs`; campos de placa no inspetor implementados (`inputMode = plate`: `Snom`, `Vn1`, `Vn2`, `zpct`, `xr`, `i0pct`, `p0pct`, `fn` derivam n, R, L, lm e rpar na mesma edição; `tests/sep-transformer-plate.test.mjs`) e `grounding` também; item "Transformador de SEP" na categoria SEP da paleta implementado (mesmo `transformer3ph` por baixo, nasce `view = uni` e `inputMode = plate` já derivado; só dentro de uma região; `preset` do item em `regions.js`; `scripts/check-sep-transformer-browser.mjs`); pendentes: `z%` e `i0%` por interface) | Transformador unifilar completo: placa, `clock`, tap, aterramento | U4 | `fastsim.js`, `model.js` | Seção 8 | Defasagem, sequência zero, relação | Médio |
| **C3** (parte 1 implementada: fontes `vsine3p`/`isine3p` no perfil `uni` — porta `S` e neutro comum `Sn`, adaptador de neutro na transferência, `tests/sep-sources-uni.test.mjs`; parte 2: máquinas `induction_motor`/`pmsm`/`wfsm` com a porta `S` sem neutro, `tests/sep-machines-uni.test.mjs`; parte 3: `cpl_ac3` com a porta `S`, `tests/sep-cpl-ac3-uni.test.mjs`; parte 4: chaves `switch`/`switch_nc` de três e quatro polos com as portas `P` e `Q` (neutro em `Pn`/`Qn`), comando vetorial por polo e abertura no zero de corrente, `tests/sep-switch-poles.test.mjs`; pendentes: medidores trifásicos, que ainda não existem como componentes, e a ZIP por fase (Z2)) | Fontes, máquinas, cargas, chaves, medidores no perfil `uni` | U4 | idem | Seção 10 | Eixo preservado | Médio |
| **C4** (parte 1 implementada: módulo puro `editor/shunt-equivalents.js` — C/L/R ↔ Qn/Pn em Y, Yg e Δ, com `Rs`, pu e conversão de ligação — e `tests/sep-shunt-equivalents.test.mjs`, conferido por fasores; parte 2: tipos `capacitor3ph`/`inductor3ph`/`resistor3ph` — derivação Y/Yg/Δ e série, entrada por elemento ou por potência, perfil `uni` com `P`/`Q`/`N`, compilação em três elementos, `tests/sep-bank3ph.test.mjs` com conferência EMT e página de ajuda; inserção por contexto implementada: numa região unifilar, R, L e C da paleta nascem como o banco trifásico e os itens com perfil unifilar nascem `uni` (`insertTypeFor`/`insertParams` em `view/region-interaction.js`, `tests/sep-insert-context.test.mjs`); pendente: o seletor `phases` nos tipos monofásicos, na interface) | Variantes 3φ de R, L, C e banco; `shunt-equivalents` | U4, B1 | `fastsim.js`, módulo puro | Tabelas 9.3 e 9.4 | Numérico e UI | Médio |
| **C5** (parte 1 implementada: módulo puro `editor/grid-equivalent.js` — Z1/Z0 a partir de `Vn`, `Scc`, X/R e `z0z1`, par próprio/mútua para o EMT e correntes de falta —, conferido por matriz de fase independente em `tests/sep-grid-equivalent.test.mjs`; parte 2 implementada: componente `equivalent_grid` — fonte `vsine3` atrás de R+L por fase com Z1 = Vn²/Scc; Z0 ≥ Z1 por impedância de neutro Zn = (Z0 − Z1)/3 entre o neutro da fonte e o pino `n` (rede transposta, Zs/Zm exatos), conferido em EMT contra queda de tensão e correntes de falta fase–terra e trifásica; uni = porta `S` + `Sn`; Z0 < Z1 (em R ou em X) por resistência e indutância mútuas entre as fases, com os mesmos Zs/Zm; parte 3 implementada: componente `fault` — caminho de resistência `Rf` por fase envolvida até um nó de falta, fechado em `t_on` e, com `t_off`, extinto no zero seguinte da corrente de cada fase (chave que passa a corrente a um par de SCRs em antiparalelo), e `Rg` à terra nos tipos com terra (abc, abcg, ag/bg/cg, ab/bc/ca, abg/bcg/cag), expandido antes do grafo de sinais (`expandFaults`); conferido em EMT contra as correntes analíticas de falta; uni = porta `F` + `Fn`; `control` = `signal` (pino `cmd` escalar) ou `vector` (`cmd` = [A, B, C, terra], faltas evolutivas), com reaplicação e eliminação individual no zero (`tests/sep-fault-command.test.mjs`); impedância de falta RL com `Lf` por fase e `Lg` no retorno, em SI ou em pu/% da base da zona (`tests/sep-fault-rl.test.mjs`, `tests/sep-fault-pu.test.mjs`); parte 4 implementada: componente `line` — células π com matrizes R, L e C 3×3 (`editor/line-parameters.js`: sequências por km ou matrizes por km), termos `MR` e `MC` na rede, `lineModel` série para linha curta, uni = portas `P` e `Q` + `G`, conferido em EMT contra a solução fasorial trifásica de `power-systems/three-phase.js` e contra a linha distribuída em vazio (`tests/sep-line.test.mjs`); parte 6 implementada: os quatro itens habilitados na biblioteca SEP, com inserção só dentro da região e no perfil dela (`tests/sep-library-c5.test.mjs`); parte 5 implementada: componente `busbar` — derivações agrupadas `T1..Tn` que são um só nó por condutor (marca `tie` do descritor, unida em `computeNets`), sem elemento na netlist, conferido contra o mesmo circuito com ligações diretas (`tests/sep-busbar.test.mjs`)) | Exclusivos SEP: barra, rede equivalente, linha, falta | U4 | `fastsim.js`, novos modelos | Cada um com EMT e doc | Analítico + referência | Alto (modelagem) |
| **C6** (implementada: `tests/sep-feeder-integration.test.mjs` — rede equivalente 69 kV, transformador Dyn, linha, carga RL e falta fase–terra, desenhados convencional e unifilar, iguais amostra a amostra e conferidos pela rede de sequência em complexos; pendente: ensaio de distribuição com máquinas e cargas de potência constante) | Integração EMT ABC do unifilar completo (alimentador, ensaio de distribuição) | C2–C5 | — | Ensaio integrador | Comparação com convencional | Médio |
| **Z1** (implementada: `fastsim/zip.js`, parâmetros `loadModel`, `V0`, `zp`, `ip`, `zq`, `iq` em `cpl_ac1`/`cpl_ac3`, `tests/fastsim-zip.test.mjs`; o catálogo `loadModels` da região só ganha `zip` na Z2, pois `cpl_dc` não tem ZIP) | Núcleo ZIP puro e parâmetros em `cpl_*` | #589 | `fastsim/cpl*.js` | Seção 11 | Numérico ZIP | Médio |
| **Z2** (parte 1 implementada, decisão de R4: **nova expansão sob o mesmo tipo**, `cpl_ac3` com `conn = 'Y'` — pino `n`, três `cpl_ac1_core` fase–neutro, `perphase` com `Pa..Qc`, ZIP em cada fase, `tests/fastsim-cpl-ac3-wye.test.mjs`; parte 2 implementada: perfil `uni` do `cpl_ac3` em Y — porta `S` e neutro escalar `Sn`, resposta idêntica à convencional, teste em `tests/fastsim-cpl-ac3-wye.test.mjs`; parte 3 implementada: Δ por fase — `conn = 'delta'` com `perphase`, três `cpl_ac1_core` sobre as tensões vab, vbc e vca, com `Pa..Qc` nos ramos ab, bc e ca; `V0`, `Vmin` e `Imax` continuam grandezas de fase (o ramo recebe √3·V0, √3·Vmin e Imax/√3), conferido contra a solução em fasores em `tests/fastsim-cpl-ac3-delta-phase.test.mjs`; parte 4 implementada: análise fasorial — fluxo de potência ABC/012 desequilibrado com ZIP por fase, Y com neutro aterrado, com impedância ou isolado, e Δ (`power-systems/three-phase-flow.js`, [SEP-THREE-PHASE-FLOW.md](../SEP-THREE-PHASE-FLOW.md)), pela região programável e pela AI Connection, conferido contra o EMT do `cpl_ac3`; `loadModels` com `zip` no catálogo; pendente: executar a análise a partir da região desenhada (etapas D e E de #547)) | ZIP por fase, Y/Δ/neutro e análises fasoriais | Z1, C3 | idem | P e Q independentes | Idem + desequilíbrio | Médio |

### 16.4 Etapa B em paralelo

B2 (EVLM/IR para bases e zonas) e B3 (interface) não consomem a Etapa U. Dois pontos de coordenação: (1) `V_base` já pertence à **porta** na EVLM; na Etapa U a porta de grupo herda o mesmo campo, sem conflito; (2) o transformador unifilar (C2) alimentará `formZones` com `Vn` de linha por enrolamento; B1 já recebe isso como entrada. Nenhuma das duas exige reabrir B.

## 17. Riscos e decisões em aberto

| # | Risco / decisão | Proposta |
| --- | --- | --- |
| R1 | Núcleo do editor é compartilhado com o EEVL Spice | Mudanças aditivas; domínio Spice não declara grupos; regressão do Spice na U2 |
| R2 | `view` pode divergir da pertinência à região | Validador; transferência única; nunca corrigir em silêncio |
| R3 | Remoção dos duplicados reduz descoberta | Filtro global, nota na categoria, ajuda |
| R4 | `cpl_ac3` é em triângulo e sem neutro; P/Q por fase e Y exigem outra expansão | **Decidido em Z2: novo `conn` (`delta` | `Y`) com expansão própria sob o mesmo tipo** |
| R5 | Defasagem por relógio exige novas ligações | Testes numéricos de defasagem antes de expor |
| R6 | Equivalente Z em EMT depende da frequência | Frequência de referência declarada e limitação documentada. **Decidido:** no `equivalent_grid`, L = X/ω em `f`; na `line` os dados são R, L e C físicos por km, sem frequência de referência |
| R7 | Arquivo com `view` não abre em versão antiga | Mesmo critério de #595; aviso na ajuda |
| R8 | Linha com acoplamento entre fases pede indutâncias mútuas 3×3 | Compor com indutores acoplados existentes; Bergeron fica para depois. **Decidido:** três indutores com mútuas `M`, resistências mútuas `MR` e capacitâncias mútuas `MC` na própria rede (sem nós nem estados extras); regularização `tau` para barras só com indutâncias ou com capacitâncias em paralelo |
| R9 | Conectar EMT e fasorial parece possível com grupos | Domínios distintos; E108/E118 mantidos; bloco explícito |

**Decisões, após a revisão de Lucas.** Aprovados: eliminar duplicados, reutilizar `bundle`, identificar A, B, C e N, uma porta principal por enrolamento, neutro separado e aterramento configurável, variantes `capacitor3ph`/`inductor3ph`/`resistor3ph` e Etapa U antes da C. `view` oculto: aprovado **com a condição** de gravação atômica junto da associação à região e sem configuração manual (seção 4.1). Correções da revisão incorporadas: equivalência Y isolado × Δ (seção 9.3), `|Q|` com resistência série (seção 9.3), variante inicial conforme a região e o ponto de inserção (seção 9.1) e tolerância absoluta nos testes (seção 15.2). Ainda em aberto: rótulos de fase `A B C` sem opção `R S T` inicial.
