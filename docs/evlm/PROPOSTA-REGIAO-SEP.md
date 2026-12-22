# Proposta de Região SEP no Canvas

**Estado da proposta.** Documento para revisão, sem alteração da linguagem ou do motor. A [base de referência](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/tree/ff1c0ad58fa1614f85a3ba3e71f14ae7ca13a37c) já reconhece portas e configurações [fasoriais](FASORIAL.md) no leitor, no validador e na representação intermediária. Os solucionadores SEP, a região gráfica e a troca de domínio descritos aqui são entregas futuras.

## 1. Um unifilar para vários estudos

O usuário insere uma **Região SEP** redimensionável no Canvas, desenha barras, linhas, transformadores, fontes, cargas e faltas e escolhe como resolver essa rede. No mesmo desenho, pode calcular o fluxo de potência, estudar uma falta em componentes simétricas, conferir o resultado em ABC e investigar o transitório instantâneo com diferentes ângulos de incidência.

A região organiza o unifilar e fornece configurações comuns. A conectividade e as portas determinam as redes físicas. Uma zona de tensão é um conjunto de barras com a mesma base elétrica. Um submodelo organiza e reutiliza componentes. Os três conceitos têm identidades independentes.

| Escopo | Configuração proposta |
| --- | --- |
| Simulação | Intervalo, eventos, gravação e sincronização geral |
| Domínio | Passo elétrico EMT, intervalo de atualização RMS e opções de integração. Preservar as configurações mecânicas e térmicas existentes. |
| Região SEP | Modo de solução, representação da rede, frequência nominal, potência-base, barra e tensão-base iniciais, unidades padrão, inicialização e exibição de resultados do fluxo |
| Ilha elétrica | Referência angular e condições para resolver o balanço de potência |
| Zona de tensão | Bases de tensão, corrente e impedância, origem da base e eventual escolha manual |
| Componente | Dados de placa, unidades por parâmetro, ligação, implementação e medições |

Duas regiões independentes podem operar a 50 e 60 Hz ou com potências-base distintas. Ambas herdam a temporização do respectivo domínio. Um cálculo estacionário não exige passo temporal. A primeira versão não introduz um relógio por retângulo. Manter o [Fast Sim](../FAST-SIM.md) convencional disponível fora das regiões, inclusive para circuitos EMT sem unifilar.

## 2. Operação no editor

1. Inserir a região pela biblioteca. Exibir no cabeçalho nome, desenho, modo, representação, frequência e potência-base. Ao desenhar dentro dela, oferecer a biblioteca SEP, com símbolos unifilares e propriedades adequadas ao estudo.
2. Abrir as propriedades pela borda ou pelo cabeçalho. Escolher desenho, representação elétrica, modo de análise, unidades e inicialização. Mostrar o passo herdado com acesso às configurações do domínio.
3. Ao inserir um componente, registrar sua região pelo identificador. Mover a região desloca seus membros. Redimensionar a borda não transfere componentes. Ao arrastar entre regiões, mostrar o destino e as incompatibilidades antes de confirmar a transferência. Permitir desfazer. Em sobreposição, exigir destino inequívoco.
4. Oferecer recolhimento com terminais externos, destaque opcional de zonas, valores nas barras e consulta das bases e de sua origem. Identificar zonas por texto além da cor. Uma linha que cruza a borda graficamente não muda de domínio.
5. Ao alterar o modo, listar por instância os dados faltantes e as portas externas afetadas. Aplicar a mudança somente após validar o conjunto. Preservar os dados exclusivos dos demais modos, posições, conexões, identificadores e configurações de medição.

### Desenho, representação elétrica e modo de análise

O desenho gráfico da região é uma propriedade separada da configuração elétrica. Hoje a vista unifilar só é obtida ao escolher a representação monofásica, o que obriga a trocar uma configuração elétrica para obter o desenho desejado. As propriedades da região passam a oferecer três controles independentes:

| Controle | Opções | Observação |
| --- | --- | --- |
| Desenho | **Unifilar** (padrão de toda nova Região SEP) ou **Multifilar** | Escolha gráfica: não altera o modelo elétrico |
| Representação elétrica | Monofásica, ABC, sequência positiva ou 012, conforme o modo | Mantém as regras de compatibilidade elétrica existentes |
| Modo de análise | EMT, fasorial estacionário ou RMS | Mantém as regras de compatibilidade elétrica existentes |

A paleta, a prévia de arraste e as portas inseridas seguem o desenho da região de destino. Alterar somente o desenho preserva fases, conexões, parâmetros, bases e resultados, inclusive em modelos já montados. Se algum agrupamento não puder preservar a topologia, explicar o impedimento e manter o circuito intacto. Trocar a representação elétrica dentro dos modos compatíveis também preserva o desenho escolhido.

No desenho unifilar:

- **Transformador trifásico Δ–Y:** mostrar Δ e Y nos respectivos círculos, uma porta agrupada por lado e o neutro da estrela separado. Atualizar as marcas quando as ligações mudarem.
- **Linha π:** mostrar P e Q agrupados e manter G separado, como referência das capacitâncias. No multifilar, recuperar as três fases de cada extremidade.

### Biblioteca integrada e contexto do Canvas

A biblioteca hierárquica do Canvas FastSim mantém permanentemente a categoria **Sistemas Elétricos de Potência (SEP)**. Ela contém a própria Região SEP e subgrupos de barras e redes equivalentes; geração; linhas e cabos; transformadores e reguladores; cargas e compensação; manobra e proteção; e medição. Os itens compartilhados são referências ao mesmo catálogo de componentes FastSim, sem duplicar definições ou instâncias. Componentes exclusivos de uma região permanecem visíveis fora dela, desabilitados com o motivo e a orientação para uso. Indicar igualmente incompatibilidade com a análise selecionada. A biblioteca e os circuitos existentes continuam disponíveis; a primeira versão não permite aninhar regiões.

**Paleta sensível à região.** Ao criar ou ativar a região, trocar o contexto ou clicar fora, a paleta é atualizada. Os itens mantêm as posições originais e mostram o ícone da variante que será inserida. Itens incompatíveis ficam em cinza-claro, com o motivo acessível por teclado e toque, e não podem ser inseridos por clique, arraste, busca ou atalho. Ao sair da região, restaurar a paleta convencional.

- Auxiliares explicitamente permitidos distinguem-se de componentes sem classificação. Hoje `compatibility()` em `assets/js/editor/regions.js` libera tipos ausentes do catálogo, e em `experiments/fast-sim/app.js` uma família permanece habilitada se houver ao menos uma variante compatível. Componentes sem classificação seguem a regra proposta no plano de componentes personalizados (#665), em vez de contarem como compatíveis com qualquer análise.
- Em famílias mistas, mostrar a variante válida e bloquear a seleção das incompatíveis.
- Antes de alterar o catálogo, verificar se a criação e a ativação da região propagam o contexto à paleta; o relato de itens ainda disponíveis pode ter essa causa.

Não há seletor global de região. A última interação no Canvas com o fundo, um componente ou uma conexão de uma região torna essa região ativa; clicar fora restaura o contexto convencional. Passar o cursor sobre uma região ou navegar na biblioteca não altera o contexto ativo. Uma borda discreta identifica a região ativa, com indicação acessível que não dependa apenas de cor.

Durante o arraste, apresentar uma prévia do símbolo contextual e das portas conforme o destino sob o cursor, sem mudar a identidade ou os dados da instância. Ao soltar, validar o destino, as conexões e a compatibilidade por análise; uma transferência inválida deve explicar o motivo e preservar a posição e o estado anteriores. Cancelar o arraste restaura o estado anterior. Em regiões sobrepostas, exigir escolha inequívoca do destino antes de concluir. A mudança de contexto não altera automaticamente o método de solução escolhido nem componentes existentes; permitir selecionar variantes individuais compatíveis, preservando os dados comuns e os dados específicos das demais variantes.

Slack, PV e PQ são propriedades e condições de operação configuráveis dos elementos e barras pertinentes, não componentes duplicados na biblioteca. Validar por ilha a referência e as condições de controle, inclusive limites de potência reativa e a mudança de PV para PQ quando aplicável.

### Exibição do fluxo de potência no unifilar

Reutilizar a opção global **Ponto de operação** do FastSim para resolver o fluxo nas regiões SEP fasoriais; o domínio determina o método estacionário aplicável (por exemplo, Newton-Raphson, Gauss-Seidel ou Backward/Forward Sweep para rede radial compatível). Não acrescentar um segundo tipo global de simulação denominado fluxo de potência. A opção existente do FastSim ainda está desabilitada e o caminho antigo de extrair a última amostra temporal não substitui uma solução algébrica.

Nas propriedades de cada região SEP, oferecer a opção **Mostrar resultados do fluxo de potência**, com seleção independente para barras e ramos. Os resultados são anotações do último fluxo convergente, não parâmetros do componente:

- **Barras:** módulo da tensão em pu (ou kV) e ângulo em graus, relativo à Slack da ilha; exemplo `0.973 pu ∠ −2.8°`. O ângulo não é uma grandeza em pu.
- **Linhas e transformadores:** potência complexa nos terminais, com seta e convenção de sentido explícita. Por padrão mostrar P em MW e Q em MVAr, com opção de mostrar |S| em MVA ou P/Q em pu; permitir consultar ambos os terminais e perdas. Não apresentar |S| como se fosse P nem inferir a potência recebida como igual à enviada. Se a vista padrão mostrar apenas uma medida por ramo, identificar o terminal correspondente.
- **Visual:** usar vermelho como cor inicial proposta para os valores calculados (ajustada para contraste no tema claro/escuro), distinguindo-os das inscrições e parâmetros do circuito. Alertas de limite ou não convergência também devem ter texto/ícone próprio, sem depender exclusivamente da cor. Posicionar as anotações próximas às barras e ramos, sem ocultar ligações; não alterar geometria ou conectividade.
- **Validade:** limpar ou marcar explicitamente como desatualizados os resultados quando parâmetros, topologia ou bases mudarem. Não exibir uma solução não convergente como ponto de operação válido. Alterar apenas unidade, formato ou visibilidade não exige resolver novamente.

Converter as grandezas de exibição a partir das bases e dos resultados do motor, sem recalcular o fluxo. A escolha visual pertence ao layout da região e não altera o modelo elétrico.

## 3. Modo de solução, representação e medição

| Modo | Representações propostas | Exemplo de estudo |
| --- | --- | --- |
| Temporal EMT | Monofásica ou trifásica ABC | Corrente instantânea, chaveamento, componente contínua de falta |
| Fasorial estacionário | Monofásica, positiva, ABC ou 012 | Regime senoidal, fluxo de potência e curto-circuito |
| Fasorial dinâmico RMS | Positiva inicialmente, depois ABC e 012 | Evolução de fasores, máquinas, controles e proteções |

Selecionar análise e método dentro das opções capazes de resolver o modelo. Um fluxo equilibrado em sequência positiva não representa uma falta fase-terra. Impedir a combinação com uma mensagem que indique ABC ou 012. Exibir a indisponibilidade de funções ainda sem implementação.

Uma porta EMT trifásica usa `electrical(size=3)`. Para fasores, preservar `phasor()`, `phasor(size=3, representation='abc')` e `phasor(size=3, representation='012')`. A dimensão sozinha não define a representação. Manter as portas individuais `zero` e `negative` da EVLM. O modo monofásico fasorial precisa distinguir uma fase física de um equivalente de sequência positiva, inclusive nas bases. Definir essa extensão antes de expor o modo.

Os medidores podem exibir SI ou pu, graus ou radianos, forma polar ou retangular, ABC ou 012, respeitando a informação disponível. Um medidor EMT que estima fasores deve declarar frequência de referência, janela, atraso e instante de validade. Identificar explicitamente a hipótese de equilíbrio ao reconstruir ABC de uma sequência positiva.

### Transformação e potência

Usar a convenção RMS e corrente entrando no componente de [FASORIAL.md](FASORIAL.md). Para a ordem ABC, com a = exp(j·2π/3), adotar a transformação de Fortescue na ordem **zero, positiva, negativa**.

```text
X0 = (Xa + Xb + Xc) / 3
X1 = (Xa + a Xb + a² Xc) / 3
X2 = (Xa + a² Xb + a Xc) / 3

Xa = X0 + X1 + X2
Xb = X0 + a² X1 + a X2
Xc = X0 + a X1 + a² X2
```

Com tensões fase-neutro em volts e correntes em ampères, a potência trifásica em VA deve satisfazer Σ Vfase·conj(Ifase) = 3 Σ Vseq·conj(Iseq). Em redes assimétricas, transformar a matriz completa e preservar os termos fora da diagonal. Redes de sequência independentes só são válidas quando há desacoplamento. Oferecer vistas por sequência e das interligações de falta onde o equivalente for válido.

Para tornar o ensaio ABC ↔ 012 reproduzível, registrar a ordem das fases, a normalização e a convenção de potência. Com fasores eficazes e a transformação de Fortescue acima, conferir S total = 3 × Σ(Vₖ · conj(Iₖ)), k = 0, 1, 2. O ensaio inclui uma carga monofásica fase-neutro com retorno definido, pois um caso equilibrado sozinho pode esconder a troca das sequências e a perda da sequência zero. Ao alternar a visualização e voltar, conferir também as conexões originais do neutro.

## 4. Bases e transformadores

Aceitar SI e pu independentemente para entrada e exibição, com unidade explícita por parâmetro e ponto como separador decimal nos valores numéricos. Armazenar o valor informado, unidade e base de origem. Converter uma única vez para a representação do motor. Trocar apenas a unidade exibida deve preservar o circuito físico. Ao redefinir uma base, distinguir a conversão de valores físicos da reinterpretação deliberada de dados em pu.

Em trifásico, usar potência total e tensão RMS de linha. Em monofásico, usar a potência e a tensão do circuito, sem o fator √3. Em ambos os casos Zb = Vb²/Sb. Em trifásico Ib = Sb/(√3 Vb). Para potência-base de 100 MVA e dois transformadores nominais em cascata, a propagação proposta produz os valores abaixo.

| Zona | Vb de linha | Ib | Zb |
| --- | ---: | ---: | ---: |
| A | 230 kV | 251.02 A | 529 Ω |
| B | 69 kV | 836.74 A | 47.61 Ω |
| C | 13.8 kV | 4183.70 A | 1.9044 Ω |

1. Formar zonas por conectividade entre barras de mesmo nível, atravessando linhas e impedâncias e separando enrolamentos de transformadores. Não inferir a base por proximidade no desenho. Usar a topologia nominal para que manobras e faltas não alterem a escala numérica.
2. Usar a barra inicial e as bases explícitas como âncoras. Propagar pelas relações nominais de tensão de linha dos enrolamentos, incluindo terciários. Não aplicar √3 novamente em Δ/Y quando a placa já fornece tensões de linha. O tap e o deslocamento angular pertencem ao modelo elétrico.
3. Uma base manual em outro enrolamento pode diferir da relação nominal. Conservar a relação residual no modelo em pu. Em uma mesma zona, sinalizar bases incompatíveis e mostrar as barras e os caminhos envolvidos. Em malhas, confrontar os caminhos de propagação e pedir decisão explícita sobre relações residuais. Não escolher pela ordem de percurso. Manter W207 para arquivos legados e exigir resolução antes de calcular em pu na nova região.
4. Para impedância de placa, usar Zpu,nova = Zpu,placa · (Sb,nova/Sb,placa) · (Vb,placa/Vb,nova)² no mesmo lado. Converter porcentagem dividindo por 100 antes da mudança de base. Exemplo: 8% em 50 MVA equivalem a 0.16 pu em 100 MVA com a mesma tensão-base.
5. Verificar referência angular e balanço por ilha energizada. A barra de referência angular pode diferir da barra que iniciou a propagação de bases.

## 5. Biblioteca e troca de implementação

Priorizar os **mesmos componentes do FastSim** dentro e fora da Região SEP. No contexto da região, apresentar ícones unifilares e propriedades adequadas, mantendo a identidade da instância, seus parâmetros comuns e vínculos; o ícone é uma representação contextual, não um novo componente independente. Preservar os dados específicos de cada análise, inclusive os que não estiverem em uso, ao mudar o modo e ao retornar.

Agrupar portas trifásicas no desenho unifilar (multifilar mostra as fases individuais), mantendo explícita a correspondência com as fases A, B e C e o neutro quando aplicável. Registrar a ligação de enrolamentos e cargas (Y, Δ, neutro e aterramento) como dados explícitos, sem inferi-la do símbolo ou da posição. Validar compatibilidade de domínio, dimensão, representação, ordem e ligação antes de conectar ou trocar de modo.

Cada componente deve fornecer implementações compatíveis com a análise escolhida: EMT, fasorial estacionária ou dinâmica e fluxo de potência, quando disponíveis. Compartilhar parâmetros físicos equivalentes e exigir dados específicos, aproximações e hipóteses necessárias para cada implementação. Se uma implementação ou dado faltar, informar a instância e impedir a solução ou a troca incompatível, sem descartar valores.

Incluir máquinas elétricas com seus terminais elétricos e mecânicos, parâmetros de placa e dados dinâmicos; preservar conexões de eixo, cargas mecânicas e redutores, incluindo relação de transmissão, sentido, inércia e perdas quando modeladas. A análise de fluxo usa o equivalente estacionário disponível e não elimina o modelo mecânico ou seus estados. Tratar resistores, indutores e capacitores R, L e C como os componentes existentes, com valores físicos e ligações explícitas; derivar impedâncias ou admitâncias fasoriais na frequência de referência, preservando os dados originais e sem supor que um equivalente em uma frequência determine toda a resposta transitória.


| Componente | Dados específicos e verificações |
| --- | --- |
| Linha | R, L, C por comprimento ou matrizes de fase/sequência com frequência de referência. Declarar aproximações ao derivar o equivalente temporal. |
| Transformador | Relações nominais, tap, grupo vetorial, neutros, aterramento e impedâncias de sequência. Aplicar defasagens opostas em positiva e negativa e modelar caminhos de sequência zero, inclusive circulação interna em Δ. |
| Gerador e rede equivalente | Fonte, impedâncias e referência de tensão. Exigir dados dinâmicos quando necessários. |
| Carga e geração distribuída | Distinguir P/Q trifásicos e por fase, ligação, dependência de tensão e limites de controle. |
| Falta e proteção | Fase-terra, fase-fase, duas fases-terra e trifásica. Distinguir impedância, instante físico e ângulo de incidência. |

A escolha do modo seleciona uma implementação antes de montar a rede. Reutilizar a resolução e os diagnósticos de [modelos substituíveis](PROPOSTA-MODELOS-SUBSTITUIVEIS.md). A mudança de domínio recompila o contrato externo da região. Dentro de cada modo, preservar a exigência de portas compatíveis. Não deduzir dados de sequência zero, saturação ou dinâmica de uma única impedância positiva. Informar os dados ou hipóteses exigidos.

### Transmissão e distribuição na mesma região

A mesma Região SEP pode representar transmissão e distribuição conectadas, sem impor uma região ou solver separado para cada nível. Modelar ramais monofásicos, bifásicos e trifásicos com fases efetivamente presentes e ordem explícita, inclusive neutro multiaterrado e impedâncias de aterramento. Em desequilíbrio, conservar o acoplamento entre fases e neutro no modelo ABC; uma redução de neutro só é válida com hipóteses, aterramentos e equivalência documentados. Não completar fases ausentes artificialmente.

Prever cargas ZIP por fase, geração distribuída com limites e modo de controle, reguladores de tensão, religadores, fusíveis e bancos de capacitores chaveados. Registrar estado de manobra, fases atuadas, taps e controles; distinguir solução de regime com estados fixos da sequência de operação de controles e proteção. A referência Slack, os limites e a conectividade devem ser verificados por ilha energizada.

Para fluxo radial de distribuição, oferecer **Backward/Forward Sweep** quando a topologia e os modelos forem compatíveis, com tolerâncias, limite de iterações, diagnóstico de não convergência e verificação de balanço e limites de tensão/corrente. Detectar malhas, ilhas sem referência e dispositivos ou controles não suportados e explicar a restrição antes de resolver; não tratar automaticamente uma malha como radial. Comparar com Newton-Raphson em casos que ambos suportem, usando as mesmas bases, fases, modelos, estados de controle e critérios de convergência. Controladores podem exigir iteração externa e limites de operação; declarar o suporte antes de habilitá-los.

## 6. EVLM, inicialização e fronteiras

**Persistência proposta.** Manter uma coleção de regiões com identificador, modo, representação, análise, referência às bases e configurações do sistema. Referenciar a região em cada instância ou por escopo explícito. Guardar geometria e estado visual no layout. A representação intermediária deve preservar vínculos, bases declaradas e origem das conversões. Definir a gramática e a migração em PR própria. Hoje `system = power_system(...)` tem escopo global. Preservá-lo como padrão nos arquivos existentes e introduzir escopo regional explícito para configurações independentes. Não inferir região de arquivos antigos pelas coordenadas.

**Inicialização.** Oferecer partida pelas condições existentes ou por regime permanente. Resolver o fluxo, converter fasores RMS em valores instantâneos com x(t) = √2 Re{X exp(jθ(t))}, inicializar estados de energia e obter condições consistentes das máquinas e controladores. Conferir resíduos e continuidade no primeiro passo. Para conversores chaveados, exigir estratégia específica de partida ou regime periódico. Um fluxo de potência sozinho não determina os estados internos.

**Fronteiras.** EMT ABC e o circuito temporal externo podem compartilhar o mesmo motor por um adaptador unifilar–fases com ordem e neutro explícitos. Entre representações fasoriais, usar transformação identificada. Manter E108 para ligação direta fasorial–EMT e E118 para representações incompatíveis. Introduzir primeiro medição e reconstrução unidirecionais. Para acoplamento bidirecional, definir equivalente de interface, atualização entre passos, atrasos, troca de potência e critérios de estabilidade antes de liberar o recurso. Não ligar diretamente redes com frequências de referência incompatíveis.

Interfaces com EMT e controle devem explicitar fases, neutro, sinais, unidades, sentido de potência e frequência de referência. Exportar medições e comandos por contratos compatíveis, com amostragem, atraso e estados de manobra definidos. Não presumir que uma solução estacionária reproduza transitórios de religamento ou a dinâmica dos controles; validar a inicialização e a continuidade conforme os limites descritos acima.

## 7. Entregas e testes de aceitação

| Etapa | Entrega | Verificação mínima |
| --- | --- | --- |
| A | Escopo EVLM, representação intermediária e região gráfica | Ida e volta EVLM/JSON, mover, redimensionar, desfazer, duas regiões e arquivo legado sem mudança elétrica; testar ativação por fundo, componente e conexão, clique fora, hover, biblioteca, sobreposição e proibição de aninhamento |
| B | Bases, unidades e zonas | Reproduzir a tabela, testar tap, Δ/Y, malha inconsistente, base manual, terciário e equivalência SI/pu |
| C | Biblioteca hierárquica integrada, variantes, desenho unifilar/multifilar e EMT ABC | Comparar com circuito trifásico explícito no FastSim; testar referências compartilhadas, itens desabilitados e seus motivos (teclado e toque, sem inserção por clique, arraste, busca ou atalho), prévia por destino, cancelamento, transferência incompatível e troca de modo e retorno. Criar uma região padrão e inserir transformador Δ–Y e linha π sem selecionar “Monofásica”, também em EMT com ABC desequilibrado; conferir as marcas Δ e Y, P, Q e G; alternar unifilar → multifilar → unifilar, salvar e reabrir, comparando conectividade por fase, tensões e correntes. Com a região ativa, o botão de criar outra Região SEP deve ficar bloqueado por aninhamento, e em fluxo de potência a chave sem variante compatível também; conferir no desktop e no celular |
| D | Fasorial estacionário positivo e fluxo de potência, reutilizando Ponto de operação | Caso de duas barras com referência independente, balanço P/Q, limites de reativo e ilhamento; conferir anotações de barras/ramos, sinais, unidades, terminais, perdas, contraste, visibilidade e invalidação de resultados |
| E | ABC, 012, faltas e distribuição radial | Conferir transformação inversa, S total = 3 × Σ(Vₖ · conj(Iₖ)), com carga monofásica fase-neutro e retorno definido, e correntes de falta entre ABC e 012, e as conexões do neutro após alternar a visualização; testar fases ausentes, neutro multiaterrado, ZIP e GD por fase, reguladores, proteção e bancos chaveados; comparar Backward/Forward Sweep com Newton-Raphson nos casos comuns e rejeitar malha ou modelos incompatíveis |
| F | Inicialização por fluxo e dinâmica RMS | Verificar equilíbrio sem perturbação e resposta a degrau com refinamento de passo |
| G | Medição e reconstrução entre domínios | Comparar módulo, fase, atraso e convenções de corrente em sinais conhecidos |
| H | Co-simulação bidirecional | Conferir estabilidade e balanço energético com diferentes razões de passo e impedâncias de interface |

**Dependências.** A estabelece contexto, persistência e contratos; B depende de A para bases e zonas. C depende de A e B para reutilização e unidades. D usa A–C para fluxo e resultados; E amplia D com ABC e distribuição. F depende de D/E e dos modelos dinâmicos disponíveis; G depende dos contratos de A/C e das representações de D/E; H depende de F e G e dos critérios de estabilidade. Implementar cada capacidade somente após suas dependências e validações; controles, proteção e variantes indisponíveis permanecem identificados como futuros.

**Ensaio de distribuição.** Definir e versionar um alimentador radial reproduzível com fonte trifásica, barras e impedâncias de linha por fase e neutro, dois pontos de aterramento, ramais A e AB, cargas ZIP assimétricas e GD; incluir regulador e banco chaveado com estado fixo inicialmente. Publicar todos os dados, bases, topologia, condições de referência, tolerâncias e resultados de referência independentes. Conferir tensões por fase, correntes de neutro e aterramento, perdas e balanço de potência; comparar Backward/Forward Sweep e Newton-Raphson para modelos comuns. Testar alteração de tap e chaveamento, rejeição de malha, limite de iterações e não convergência. Em etapa posterior, ativar controles e comparar o estado convergido e seus limites; conferir medições e comandos na interface EMT/controle sem atribuir ao fluxo comportamento transitório.

**Ensaio integrador.** Alimentador de 230/69/13.8 kV em 100 MVA com carga e GD. Comparar regime equilibrado em positiva, ABC e 012. Aplicar falta fase-terra em 100 ms no temporal e resolver a condição correspondente em ABC e 012. Repetir em EMT com dois ângulos de incidência. Comparar a fundamental em janelas de regime compatíveis e tratar separadamente a componente contínua e os picos. Não comparar uma amostra instantânea diretamente com um valor RMS.

Validar ida e volta entre FastSim convencional e Região SEP e entre EMT, fasorial e fluxo: conferir identidade, parâmetros, unidades, ligações e portas agrupadas, topologia e geometria, inclusive máquinas, redutor e mecânica. Comparar respostas físicas equivalentes nos limites das hipóteses declaradas, e verificar que dados exclusivos de cada modo sobrevivem à troca e ao retorno. Repetir após salvar e reabrir EVLM/JSON, incluindo valores R, L e C e conversões SI/pu.

Para cada etapa, estabelecer tolerâncias antes dos ensaios, registrar versões e parâmetros, incluir exemplos e ajuda em português, inglês e espanhol e avaliar exposição em `validate`, `simulate` e AI Connection. Guardar no resultado o modo, representação, bases e unidades para reproduzir o estudo.
