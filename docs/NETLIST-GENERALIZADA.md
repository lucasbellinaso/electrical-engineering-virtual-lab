# Netlist generalizada do EEVL

**Estado: proposta conceitual, sem implementação.** Este documento detalha netlists, conexões, layout, editor e validação. As convenções semânticas aceitas estão em [MODELING-LANGUAGE.md](MODELING-LANGUAGE.md); esse documento prevalece para sinais, portas físicas e tempo. A sintaxe continua proposta. `netlist ... end` é a forma candidata de declaração nomeada, com assinatura MATLAB; `%%` continua disponível para organizar seções do projeto.

## Objetivo

### Nomenclatura dos exemplos

Esta tabela identifica nomes locais e atributos usados neste documento. O glossário
geral, as unidades e a notação temporal ficam nas [tabelas de nomenclatura do modelo](MODELING-LANGUAGE.md#vocabulário-e-compatibilidade-de-nomes).
Nomes de instâncias, portas e saídas são exemplos, não palavras reservadas. As
convenções de identidade de nós e os atributos gráficos continuam propostas.

| Nome / notação | Categoria | Significado e escopo |
|---|---|---|
| `FiltroRL`, `FiltroRC`, `DoisFiltros` | Tipo de modelo por composição | Nome da declaração reutilizável de netlist |
| `Resistor`, `Inductor`, `Capacitor`, `VoltageSource` | Tipo de componente | Define interface, parâmetros e comportamento; nomes candidatos da biblioteca |
| `R1`, `L1`, `C1`, `V1` | Instância | Componente local à netlist; repetível em outra instância sem conflito |
| `F1`, `F2` | Instância de netlist | Submodelo com nós, componentes e estados internos próprios |
| `p`, `n` | Porta física | Terminais orientados de um componente; não são sinais de entrada/saída |
| `q`, `ref`, `entrada` | Porta física nos exemplos hierárquicos | Nomes locais declarados em `ports`; `q` aqui não é o modo de condução das equações |
| `1`, `"saida"`, `"intermediario"` | Rótulo de rede | Conecta terminais no mesmo escopo; não declara variável elétrica no script |
| `0`, `"gnd"` | Referência elétrica candidata | Nó de referência e alias propostos; não referência mecânica ou térmica universal |
| `vin` | Entrada de sinal | Valor convencional aplicado a uma fonte controlada |
| `vEntrada`, `vSaida`, `vR` | Saída de sinal | Tensões medidas, em V |
| `iL` | Saída de sinal | Corrente medida no terminal positivo do indutor, em A |
| `R1.p.v`, `R1.p.i` | Grandeza de porta | Potencial em V e corrente em A, positiva entrando em `R1` |
| `F1.vSaida` | Saída de instância | Sinal numérico do submodelo; distinto de uma porta física pública |
| `R`, `L`, `C` | Parâmetro do componente | Resistência em Ω, indutância linear em H e capacitância em F |
| `layout` | Metadado gráfico | Argumento nomeado opcional; não altera equações físicas |
| `x`, `y` em `layout` | Posição do símbolo | Coordenadas no desenho pai; unidade gráfica ainda a definir, não metros nem estados físicos |
| `rotation` | Orientação gráfica | Ângulo em graus; não posição angular de um eixo físico |
| `mirror`, `scale`, `variant` | Aparência gráfica | Espelhamento, escala e variante do símbolo |
| `via` | Geometria de trecho | Pontos de dobra propostos no referencial do desenho |
| Junção | Elemento de conectividade | Derivação explícita; distingue conexão de cruzamento meramente visual |
| Trecho / rota | Elemento de desenho | Percurso do fio; mover a rota não reconecta os terminais |
| `voltage(a,b)` | Alias de medição candidato | Diferença de potencial entre redes; não decidido nem implementado |
| `simulate(...)` | Chamada de análise ilustrativa | Solicita análise de uma instância; nome/contrato genérico ainda abertos |

O `simulate` ilustrativo não se confunde com funções locais já exportadas por
laboratórios existentes. Da mesma forma, a futura extensão de `lsim` e a proposta
`netlist2ss` estão descritas em [modelagem e análise por sinais](MODELING-LANGUAGE.md#netlist-como-modelo-e-análise-por-sinais),
sem alterar os contratos implementados do núcleo.

Descrever circuitos elétricos, diagramas de blocos e modelos hierárquicos em um formato textual legível, com sintaxe familiar para quem usa MATLAB. A mesma descrição fornece as conexões para a simulação e os dados para desenhar o modelo. O desenho pode ser gerado automaticamente, preparado para uma apresentação estática ou ajustado pelo usuário no futuro editor visual.

O contrato deve distinguir a declaração reutilizável de um tipo, suas instâncias, a topologia do sistema e a geometria do desenho. O contrato de modelo pode ser lido e validado independentemente do navegador e do DOM. A execução normal do laboratório ocorre no navegador, com JavaScript, recursos locais e operação offline sob demanda. [Arquitetura](../ARCHITECTURE.md)

## Declaração, instâncias e argumentos

- `netlist … end` é uma declaração da linguagem, no mesmo nível sintático de uma declaração `function` ou `model`. O cabeçalho dá nome ao modelo e declara a interface pública. `%%` continua disponível para organizar seções no editor.
- `R1 = Resistor(...)` tem a forma de uma chamada e declara uma instância no corpo de uma netlist. O tipo define portas, ordem de argumentos, parâmetros, comportamento e símbolo. A instância tem conexões, valores e layout próprios e, quando aplicável, condições iniciais e estado de execução próprios. O núcleo JavaScript pode representar os tipos com descritores e funções compartilhadas.
- Cada tipo publica a ordem dos argumentos posicionais. Os argumentos posicionais precedem os nomeados. Para `Resistor`, a ordem exemplificada é `(p, n, R)`. `Resistor(1, "saida", 1000)`, `Resistor(1, "saida", R=1000)` e `Resistor(p=1, n="saida", R=1000)` descrevem a mesma instância quando usados na mesma declaração.
- Um parâmetro pode ser omitido se o tipo fornecer um padrão. Terminais obrigatórios precisam de uma rede. A ordem dos terminais é relevante para sinais e polaridades. O campo reservado `layout` é sempre nomeado e opcional e tem o mesmo significado em todos os tipos.
- Identificadores de nós podem ser inteiros não negativos ou strings não vazias. `0` como referência elétrica e `"gnd"` como alias são convenções propostas, ainda não congeladas; `1` e `"1"` podem identificar redes distintas.
- A declaração e suas instâncias podem ser inspecionadas antes de executar uma análise. O exemplo segue a convenção MATLAB de usar parênteses nas chamadas e colchetes na lista de saídas. A gramática de netlists é uma extensão proposta do EEVL. [Chamadas de funções no MATLAB](https://www.mathworks.com/help/matlab/learn_matlab/calling-functions.html)

## Entradas, saídas e medições

O cabeçalho publica nomes estáveis de entrada e saída. As saídas convencionais vistas
por scripts são valores numéricos: medições ou expressões, nunca objetos de porta física.
A interface física pública liga a netlist a outras netlists no contexto que as contém.
Expressões de saída e chamadas de funções puras participam da simulação e podem ser
reavaliadas pelo solver; não são apenas pós-processamento ao término da análise.

```matlab
netlist [vEntrada, vSaida, iL, vR] = FiltroRL(vin)
    V1 = VoltageSource(1, 0, vin);
    R1 = Resistor(1, "saida", 1000, layout={x=120});
    L1 = Inductor("saida", 0, 10e-3);

    vEntrada = V1.p.v - V1.n.v;
    vSaida = L1.p.v - L1.n.v;
    iL = L1.p.i;
    vR = R1.p.v - R1.n.v;
end
```

`vin` é o sinal aplicado à fonte. `V1.p.v - V1.n.v` mede sua tensão orientada. `voltage(a,b)` pode ser um alias de conveniência opcional, ainda não decidido; a notação canônica é `.p.v` e `.p.i`. A corrente positiva entra pelo terminal indicado. Expressões de saída e chamadas puras podem ser avaliadas durante toda a simulação, inclusive em reavaliações internas do solver, e não apenas como pós-processamento ao final.

`simulate(FiltroRL(u), [0, 0.1])` ilustra a separação entre instanciar o modelo com o sinal `u` e solicitar sua resposta de 0 a 0,1 s. O formato do resultado e a sintaxe de análise ainda precisam ser definidos.

## Ligações e hierarquia

Uma netlist pode instanciar funções puras com interface declarada, blocos algébricos ou dinâmicos, funções de transferência, modelos em espaço de estados, modelos com equações diferenciais, controladores discretos, componentes físicos e outras netlists. Cada tipo declara portas, parâmetros e, conforme o domínio, unidades, dimensões, estados, condições iniciais, períodos e eventos. O contrato compartilhado descreve as conexões. Cada domínio usa seu método de cálculo.

| Tipo de porta | Significado | Exemplo |
| --- | --- | --- |
| Entrada ou saída de sinal, direcional | O valor de uma saída alimenta uma ou mais entradas compatíveis. | `G1 = Gain(F1.vSaida, 2)` |
| Terminal elétrico, acausal | Terminais na mesma rede compartilham potencial e participam do balanço de corrente. | `F1 = FiltroRC(p=1, q="saida", ref=0)` |

Uma netlist pode expor os dois tipos de porta. Uma medição exporta uma grandeza elétrica como sinal. Uma fonte controlada pode usar um sinal para atuar na rede elétrica. Para ligar dois subcircuitos eletricamente, vincule seus terminais públicos ao mesmo nó na declaração que os contém.

```matlab
netlist vSaida = FiltroRC(p, q, ref)
    ports
        electrical p, q, ref;
    end
    R1 = Resistor(p, q, 1000);
    C1 = Capacitor(q, ref, 100e-6);
    vSaida = C1.p.v - C1.n.v;
end

netlist y = DoisFiltros(entrada, ref)
    ports
        electrical entrada, ref;
    end
    F1 = FiltroRC(entrada, "intermediario", ref, layout={x=100, y=80});
    F2 = FiltroRC("intermediario", "saida", ref, layout={x=420, y=80});
    y = F2.vSaida;
end
```

Os `R1` e `C1` internos pertencem a cada instância. Os nós internos usam escopo local, e os terminais públicos ligam o interior ao circuito externo. No exemplo, o nó `"intermediario"` compartilhado permite que o segundo filtro carregue o primeiro. Os dois participam da mesma montagem MNA. Uma ligação `F2 = FiltroRL(F1.vSaida)` descreve, por sua vez, uma cascata de sinais.

## Geometria da instância e do símbolo

`layout` fica dentro da declaração da instância. Cada campo pode ser omitido individualmente. A ausência de `x`, `y` ou `rotation` deixa a decisão para o algoritmo. Um zero explícito fixa o campo em zero. Os demais atributos usam o padrão visual aplicável quando omitidos.

| Campo proposto | Significado |
| --- | --- |
| `x`, `y` | Coordenadas da âncora do símbolo. É possível fixar só um eixo. |
| `rotation` | Orientação em graus. |
| `mirror` | Espelhamento horizontal ou vertical. |
| `scale` | Escala visual. |
| `variant` | Variante gráfica disponibilizada pelo tipo, como `rectangular` ou `zigzag` para resistores. |

O piloto pode começar com `x`, `y`, `rotation` e `variant`. O tipo define as âncoras das portas para cada variante e mantém seus identificadores de porta. Trocar a variante, girar ou espelhar o símbolo pode mover as pontas dos fios e exigir novo roteamento. Uma varredura de resistência ou de outro parâmetro físico pertence à configuração de análise.

Para uma instância de netlist, `x` e `y` são relativos ao desenho que a contém. O layout interno usa coordenadas locais. Na vista compacta, a instância aparece como símbolo com portas públicas. Na vista expandida, o desenho interno acompanha a posição da instância. Uma netlist de nível superior também pode reunir vários diagramas lado a lado sem fios entre eles.

## Trajeto de fios e conexões

Um trajeto pertence à rede ou à conexão que ele representa. Na proposta, uma declaração de trecho pode ter terminais de instâncias ou junções nomeadas como extremos e `layout={via=...}` para registrar dobras fixadas. Por exemplo, um trecho da rede `"saida"` entre `R1.n` e `L1.p` pode passar pelos pontos `(180, 80)` e `(180, 160)`, em coordenadas do desenho que contém o trecho. Esses dois pontos fixam uma linha vertical. A sintaxe textual de redes, trechos e listas de pontos ainda está em aberto.

- Os terminais e as junções são âncoras. O roteador calcula os trechos livres entre elas e as dobras fixadas. Sem ajustes manuais, o fio usa o roteamento automático.
- Ao mover um símbolo, as pontas vinculadas acompanham as respectivas portas. O roteador refaz os trechos livres e respeita as dobras já fixadas. Arrastar o trecho vertical do exemplo altera o `x` dos dois pontos.
- Uma rede com derivações pode ter junções com identificador e posição próprios. Mover uma junção atualiza sua posição e os trechos ligados a ela. Uma junção explícita distingue uma conexão de um simples cruzamento visual.
- Reconectar uma ponta altera a topologia na netlist. Arrastar o corpo do fio altera apenas a rota. Sinais com ramificações também podem usar geometria de trechos, preservando a direção de origem e destino.

## Editor e desenhos estáticos

Usar um único formato para desenho estático gerado, desenho estático ajustado manualmente e edição visual. Identidades estáveis para instâncias, portas, redes, junções e trechos permitem localizar o elemento afetado. O editor aplica uma edição localizada ao texto e preserva comentários, formatação e a forma posicional ou nomeada dos demais argumentos.

| Gesto ou edição | Atualização |
| --- | --- |
| Arrastar um símbolo ou bloco | Gravar `x` e `y` conforme o gesto e refazer os trechos ligados às portas. |
| Girar um símbolo | Gravar `rotation` e atualizar as posições das portas. |
| Mover uma dobra ou junção | Gravar a geometria correspondente no trecho ou na junção. |
| Reconectar uma porta | Atualizar a conexão textual e recalcular o modelo quando a análise for executada. |
| Alterar um parâmetro ou inserir uma instância no texto | Atualizar o desenho e o modelo, mantendo as posições já fixadas. |
| Apagar um atributo de posição ou orientação | Devolver aquela decisão ao layout automático. |

O teste de ida e volta deve mover um símbolo, salvar, reabrir e recuperar a posição com os mesmos resultados numéricos. Outro teste deve reconectar uma porta e verificar a mudança na topologia, no texto e na solução. Um terceiro deve editar o texto e comprovar a preservação de comentários e ajustes manuais fora da região alterada.

## Algoritmos de desenho a avaliar

As referências abaixo foram preservadas da minuta de projeto como candidatos de
estudo. Não representam dependências adotadas nem bibliotecas homologadas nesta entrega.

| Referência | Aplicação proposta |
| --- | --- |
| Layout em escada já usado nos laboratórios nodais | Referência inicial para esquemas CC e CA. Comparar o protótipo com os desenhos e exemplos existentes. |
| Lcapy | Referência para legibilidade e restrições de orientação. Seu layout semiautomático parte de indicações de direção na netlist e usa Python e CircuiTikZ. [Documentação de esquemas](https://lcapy.readthedocs.io/en/latest/schematics.html) |
| ELK Layered via elkjs | Primeiro candidato a prototipar para blocos, com portas, roteamento ortogonal, camadas e hierarquia. Avaliar distribuição, licença, tamanho, desempenho e uso offline antes de adotar. [Algoritmo](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html) · [elkjs](https://github.com/kieler/elkjs) |
| Weave | Referência para esquemas elétricos automáticos. Combina layout em camadas, regras para terra, alimentação e realimentação e verificação de conectividade ao reconstruir a netlist do desenho. A saída descrita no artigo é LTspice `.asc`. [Método](https://arxiv.org/html/2607.03835v1#S3) |
| Dagre e netlistsvg | Dagre é uma alternativa para grafos direcionais simples. netlistsvg ilustra a composição de SVG e elkjs a partir do formato JSON do Yosys. [Dagre](https://github.com/dagrejs/dagre) · [netlistsvg](https://github.com/nturley/netlistsvg) |

Para esquemas, verificar se o desenho emitido permite reconstruir a mesma associação entre terminais e redes. Em seguida, comparar cruzamentos, dobras, sobreposição de símbolos e rótulos e estabilidade do desenho sob pequenas edições. Usar um divisor, um filtro RC, uma ponte de Wheatstone e um caso com fonte flutuante. Para blocos, usar referência, somador, controlador, planta e realimentação.

## MNA em JavaScript e implementação incremental

Os laboratórios existentes são o ponto de partida. O CC monta MNA para R, I e V e usa `msolve`. O CA usa fasores para R, L, C, I e V e resolve os sistemas com `csolve`. Ambos já expõem contribuições dos componentes às equações. O objetivo inspirado no SCAM inclui resolver simbolicamente os sistemas pequenos, além de mostrar sua montagem. [API do EEVL](API.md#análise-nodal-dc-simulatorselectrical-circuitsnodal-analysismodeljs) · [Montagem MNA em Swarthmore](https://lpsa.swarthmore.edu/Systems/Electrical/mna/MNA3.html) · [SCAM no MATLAB Central](https://www.mathworks.com/matlabcentral/fileexchange/3443-scam-a-tool-for-symbolically-solving-circuit-equations)

1. **Contrato e primeiro consumidor.** Definir uma representação validada de tipos, instâncias, portas, redes, parâmetros e layout. Usar os laboratórios CC e CA para comprovar o mapeamento e reutilizar a montagem MNA e os solvers existentes. Normalizar os dados para SI com adaptadores explícitos para as unidades atuais. Cobrir polaridades, fasores de pico, tolerâncias, resíduos, potência, nós flutuantes e fontes ideais incompatíveis.
2. **Desenho e ida e volta.** Começar com um RC e um diagrama de controle com realimentação. Testar posições parcialmente fixadas, layout hierárquico, roteamento, cruzamentos sem junção e persistência. Usar o mesmo renderizador SVG para as vistas estática e interativa. Provar as edições localizadas antes de generalizar o editor de arrastar.
3. **Análises adicionais.** Acrescentar varredura CA e fontes dependentes. Demonstrar solução simbólica em casos pequenos, por exemplo `H(s) = 1/(1 + sRC)` para um RC passa-baixas com `R` e `C` simbólicos, comparando `H(jω)` com a solução fasorial. Desenvolver o transitório linear separadamente, a partir de `E·dx/dt + G·x = B·u(t)`, com integração implícita, condições iniciais consistentes e verificação por convergência. O ngspice pode ser uma referência numérica no desenvolvimento. [Validação do EEVL](VALIDATION.md) · [Documentação do ngspice](https://ngspice.sourceforge.io/docs.html)

A sintaxe final de portas físicas, expressões de saída, rotas e junções precisa ser consolidada com a gramática do EEVL. Também estão em aberto as convenções geométricas completas, as regras de referência entre domínios elétricos, o tratamento de laços algébricos entre blocos, o formato dos resultados de análise e a forma de versionar documentos. Cada um desses detalhes pode ser validado com o primeiro caso que o utiliza, antes de ampliar o motor e o editor.
