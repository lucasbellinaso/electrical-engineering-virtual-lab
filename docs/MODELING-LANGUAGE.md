# Linguagem de modelagem do EEVL

**Estado: proposta parcialmente atendida; a linguagem geral de modelagem (acausal, DAE) continua futura.** Este documento
consolida as convenções do projeto e registra o que já existe, o que foi decidido de outra forma e o que segue em aberto.
Substitui a versão preliminar da PR #27, escrita antes dos itens abaixo.

## 1. Estado atual

| Parte | Estado |
|---|---|
| EEVL Scripts (lexer/parser/AST, tradutor, Worker, depuração) | Implementado, experimental: [gramática](SCRIPT-GRAMMAR.md), [contrato](SCRIPT-STUDIO.md), [execução](SCRIPT-EXECUTION.md), [estado](SCRIPT-STUDIO-STATUS.md). Subconjunto próprio; não é MATLAB/Octave completo. |
| Editor visual genérico e editor SPICE | Documento versionado (`FORMAT_VERSION = 4`), comandos e vista SVG: [VISUAL-EDITOR.md](VISUAL-EDITOR.md). O motor SPICE nativo é limitado: [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md), [LINEAR-SPICE.md](LINEAR-SPICE.md), [NONLINEAR-DC.md](NONLINEAR-DC.md). |
| Simulador rápido (`eevl-fastsim-model`) e front-end textual `model … end` | Implementados experimentalmente na `main` e integrados pela [PR #190](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/190); consulte [FAST-SIM](FAST-SIM.md) e [FAST-SIM-TEXT](FAST-SIM-TEXT.md). Não constituem uma linguagem geral acausal nem um produto estável. |
| Linguagem geral de modelos (`equations`, `der`, `next`, `every`, DAE acausal), `netlist2ss`, `lsim` sobre netlists | Não implementado; ver seção 4. |

## 2. O que a implementação atual do Fast Sim atende desta proposta

O front-end textual integrado pela PR #190 compila para o JSON do simulador rápido e adapta esta proposta ao que o EEVL Scripts implementa. O motor
é de redes lineares por partes e blocos causais, não um solver acausal geral.

| Conceito desta proposta | Implementação experimental atual (`FAST-SIM-TEXT`) |
|---|---|
| Tipo de modelo, instâncias, topologia | `model Nome(portas, par=val) … end`; `netlist` com `R1 = resistor(p=a, n=b, R=1e3)` (posicional aceito) |
| Portas físicas locais e de sinal | seção `ports` com `electrical`, `mechanical`, `thermal`, `input`, `output` (`=rede` opcional) |
| Redes `0` / `gnd` como referência | `0`, `gnd`, `GND` ou texto entre aspas |
| Hierarquia por instâncias de netlist | submodelos `sub.<chave>` (um nível; biblioteca da raiz) |
| Parâmetros com padrão, unidade e descrição | `parameters` com `% [unidade] descrição`; parâmetro como expressão do EEVL Scripts |
| Scripts iniciais e de análise | `init`, `functions`, `post` (texto do Studio; só checados pelo parser, nunca `eval`) |
| Estados | `states` = valores iniciais do vetor `S` dos blocos `script` |
| Topologia separada de geometria; ida e volta | seção `layout` (`ID at (x, y) rot r mirror`); política de mesclagem com o diagrama |
| Identidade estável | ids das instâncias; fios e junções opcionais na seção `wires` |

### Divergências decididas

- Sem `[out]=` no cabeçalho: saídas são portas `output` (ou blocos `probe`).
- Tipos de componente em minúsculas (`resistor`, `igbt`), os da biblioteca do motor.
- `layout` é uma seção própria, não argumento `layout=` da instância.
- `%% INITIAL_SCRIPT / NETLIST / ANALYSIS_SCRIPT` viraram seções `init`, `functions`, `netlist`, `post`.
- `model` continua palavra reservada **dentro dos scripts** do Studio; `netlist`, `ports`, `parameters`, `states` só valem no nível do modelo.
- Estado dos scripts é o vetor `S` do bloco `script`, não variáveis `state` com `next(x)`.

## 3. Convenções mantidas

Sinais e portas físicas são categorias distintas. Portas físicas são acausais (potenciais comuns e conservação dos fluxos; fluxo positivo
entrando no componente) e locais a modelos/netlists, nunca variáveis de script. Instâncias têm escopo local (`A.R1` e `B.R1` são distintos).
Topologia e geometria são dados separados: mover símbolo ou dobra muda só a geometria; reconectar terminal muda a rede. Uma edição visual deve
usar ids estáveis e alterações localizadas. A validação começa pelos laboratórios nodais CC/CA existentes (RC, divisor, ponte de Wheatstone,
fonte flutuante), com adaptadores explícitos de unidades, polaridades, fasores de pico, resíduos e tolerâncias, conforme [VALIDATION.md](VALIDATION.md).
Detalhes de netlist e layout: [NETLIST-GENERALIZADA.md](NETLIST-GENERALIZADA.md).

### Tempo e eventos (decisões mantidas)

- Estados contínuos são integrados; estados discretos propõem o próximo valor e **atualizações no mesmo evento são simultâneas**: calculadas do
  snapshot vigente e confirmadas juntas.
- Blocos periódicos retêm a saída entre atualizações (ZOH implícito), sem atraso de amostra artificial; feedthrough direto é explícito.
- **Relógio virtual** compartilhado por identidade e fase: eventos por índice inteiro, `t_k = t0 + (k + alpha) T`, sem acumular `T` em ponto
  flutuante. PWM agenda eventos de borda; nunca usar `setInterval` como relógio de simulação.
- Funções puras podem ser reavaliadas pelo solver em tentativas internas; a topologia estrutural é instanciada uma vez por execução.
- No simulador rápido da PR #190, o equivalente é o passo fixo `dt` com `switchingEvents` opcional, multitaxa por domínio e blocos discretos no seu `Ts`
  (ver `FAST-SIM.md`); isso não implementa `every`.

## 4. Ainda futuro (não implementado)

- `equations` e DAE acausal; solver MNA/DAE geral para modelos definidos pelo usuário. O simulador SPICE e o rápido são motores específicos.
- `der(x)`, `next(x)` e `every Ts` como construções da linguagem. Na PR #190 são **palavras reservadas** que dão erro "not supported yet".
- Estruturas (`struct`) e estado persistente nos scripts do Studio; hoje o estado é passado explicitamente (`S`).
- `netlist2ss` e extensão de `lsim` a netlists. Condições para uma conversão LTI exata: comportamento linear e invariante no tempo, restrições
  algébricas elimináveis, interface externa de sinais. Linearização, modelo médio e conversão por modo são operações explícitas, nunca
  aproximações silenciosas.
- Potência (bases, `abc`/`dq0`/`αβ0`), digital/híbrido (X/Z, ponto fixo), LUTs de dispositivos com proveniência e 3D (apenas adaptador de visualização).
- Gerenciador de projetos e formato de versões/migrações do modelo. Roteiro em [ROADMAP.md](../ROADMAP.md); princípios em [ARCHITECTURE.md](../ARCHITECTURE.md).

Não se promete compatibilidade MATLAB/Octave total nem DAE universal; cada recurso deve citar versão, testes e diferenças.

## Vocabulário e compatibilidade de nomes


### Termos do contrato

| Termo | Significado |
|---|---|
| Tipo de modelo | Definição reutilizável de comportamento ou composição |
| Modelo por comportamento | Descrição por equações ou algoritmos, candidata a `model` |
| Modelo por composição | Descrição por instâncias e conexões, candidata a `netlist` |
| Instância | Componente com parâmetros, conexões e estado próprios |
| Porta física | Interface acausal, local a modelos e netlists |
| Sinal | Valor convencional escalar, vetorial ou matricial |
| Entrada / saída de sinal | Interface direcional numérica compartilhável com scripts |
| Nó ou rede física | Conjunto de portas conectadas, com referência e domínio definidos |
| Rótulo de rede | Identificador local da rede, distinto de uma variável de script |
| Parâmetro | Valor de configuração do modelo, distinto de entrada variável no tempo |
| Estado contínuo ou discreto | Memória matemática do modelo |
| Modo de condução | Configuração física ativa, distinta de um estado matemático |
| Evento | Ocorrência que dispara uma atualização ou transição de modo |
| Guarda de transição | Condição que habilita a saída de um modo |
| Avaliação do modelo | Cálculo solicitado pelo solver, inclusive tentativas internas |
| Passo de integração | Avanço numérico, que pode ser tentado e rejeitado |
| Instante de amostragem | Evento de leitura das entradas de uma tarefa discreta |
| Retenção ZOH | Saída constante entre atualizações; não implica atraso de uma amostra |
| Atraso de uma amostra | Uso explícito de um valor do instante de amostragem anterior |
| Topologia | Associação matemática entre componentes, portas e redes |
| Layout | Geometria de apresentação; não determina a conectividade física |
| Cache de modo | Armazenamento proposto da estrutura/equações de uma configuração, não de sua trajetória |


### Construções e nomes da linguagem

Mapeamento das construções propostas. As referências à PR #190 identificam a origem da implementação experimental do Fast Sim, hoje integrada à `main`.

| Nome / notação | Significado | Estado |
|---|---|---|
| `function` | Função convencional | Implementado no Studio |
| `model` | Modelo por comportamento/composição | PR #190 (`model … end`); reservada nos scripts |
| `netlist` | Composição de instâncias | PR #190 (seção do modelo) |
| `parameters`, `states`, `ports` | Parâmetros, estados iniciais, portas | PR #190 |
| `layout` | Geometria das instâncias | PR #190 (seção própria) |
| `equations` | Relações simultâneas | Futuro; erro "not supported yet" na PR #190 |
| `der(x)`, `next(x)`, `every Ts` | Derivada, próximo valor, tarefa periódica | Futuro; reservados na PR #190 |
| `instancia.porta.grandeza` | Observação física | Futuro; hoje medições são blocos `probe`/sensores |
| `lsim`, `netlist2ss` | Resposta temporal / conversão para espaço de estados | `lsim` existe para TF/SS; extensão a netlists futura |

### Grandezas físicas e unidades

Os campos pertencem ao tipo da porta, não ao espaço global de nomes. Os exemplos
abaixo são nomenclatura de projeto: `.v`/`.i` seguem a convenção elétrica discutida;
os nomes de campo dos outros domínios ainda são candidatos. Cada modelo deverá
declarar referência, orientação e unidades. Fluxos são positivos entrando no componente.

| Domínio | Notação de porta candidata | Grandeza | Unidade SI / convenção |
|---|---|---|---|
| Elétrico | `p.v`, `n.v` | Potencial elétrico | V, em relação à referência elétrica |
| Elétrico | `p.i`, `n.i` | Corrente de terminal | A, positiva entrando no componente |
| Elétrico | `p.v - n.v` | Tensão entre terminais | V, orientação de `p` para `n` |
| Rotacional | `eixo.theta` | Posição angular | rad, origem e sentido declarados |
| Rotacional | `eixo.omega` | Velocidade angular | rad/s, no sentido positivo declarado |
| Rotacional | `eixo.tau` | Torque | N·m, segundo a convenção de fluxo da porta |
| Translacional | `porta.x` | Posição | m, origem e eixo declarados |
| Translacional | `porta.vel` | Velocidade | m/s, no eixo declarado |
| Translacional | `porta.force` | Força | N, segundo a convenção de fluxo da porta |
| Térmico | `porta.T` | Temperatura absoluta | K |
| Térmico | `porta.Qdot` | Taxa de transferência de calor | W, positiva entrando no componente |
| Indutor | \(\lambda\) | Fluxo concatenado | Wb·espira, não o fluxo por espira |
| Indutor | \(L_{\mathrm{dif}}=d\lambda/di\) | Indutância diferencial | H, distinta em geral de \(\lambda/i\) |

Campos mecânicos vetoriais exigirão também referencial e dimensão; esta tabela não
estabelece um contrato mecânico 3D. Temperatura, torque e movimento não se tornam
tipos especiais de variáveis no script: observações exportadas continuam sinais.

### Símbolos matemáticos e temporais

Estes são símbolos das equações e exemplos, não identificadores reservados. Letras
iguais podem ter sentidos diferentes em escopos tipados: `C` como capacitância de
um componente não é a matriz de saída \(C_q\), e `x` de layout não é o vetor de estados.

| Símbolo / nome do exemplo | Significado | Unidade ou dimensão |
|---|---|---|
| \(t\), \(t_0\) | Tempo virtual e sua referência inicial | s |
| \(k\) | Índice inteiro de evento periódico | Adimensional |
| `Ts`, \(T_s\) | Período de amostragem | s |
| \(T_{\mathrm{PWM}}\) | Período do PWM | s; pode diferir de \(T_s\) |
| \(\alpha\) | Fase relativa do evento em \(t_k=t_0+(k+\alpha)T\) | Fração adimensional do período \(T\) |
| \(h\) | Passo de integração ou duração de um intervalo | s; não é necessariamente \(T_s\) |
| `duty` | Razão cíclica comandada | Adimensional; usualmente entre 0 e 1 |
| \(x\), \(\dot x\) | Vetor de estados e suas derivadas | Unidades por estado; derivadas por segundo |
| \(z\) | Vetor de incógnitas da formulação algébrico-diferencial | Unidades por incógnita |
| \(u\), \(y\) | Vetores de sinais de entrada e saída | Unidades e canais declarados pelo modelo |
| \(q\) | Identificador do modo de condução ativo | Discreto; não é um estado contínuo |
| \(A_q,B_q,C_q,D_q\) | Matrizes de estado, entrada, saída e transmissão direta do modo | Dimensões e unidades compatíveis com \(x,u,y\) |
| \(E_q\) | Matriz que multiplica as derivadas na formulação por modo | Pode ser singular numa DAE |
| \(F(t,z,\dot z)\) | Resíduos das equações não lineares | Cada linha tem unidade/escala própria |
| \(g(t,z)\) | Função de guarda/evento, com cruzamento de zero | Unidade e direção de cruzamento declaradas |
| \(J_F\) | Jacobiana dos resíduos em relação às incógnitas especificadas | Derivadas parciais; não confundir com inércia mecânica |
| ODE / EDO | Equações diferenciais ordinárias | Formulação explícita quando as derivadas podem ser isoladas |
| DAE | Equações diferenciais e algébricas | Incluem restrições simultâneas |
| MNA | Análise nodal modificada | Método de montagem de equações, não integrador temporal |
| LTI | Linear e invariante no tempo | Condição para uma realização global LTI exata |
| CCM / DCM | Condução contínua / descontínua | Modos/regimes de conversores |
| PWM | Modulação por largura de pulso | Define eventos de chaveamento |
| ZOH | Retenção de ordem zero | Mantém um valor entre atualizações |

Campos como `.v` e `.i` pertencem ao tipo da porta; não reservam `v` ou `i` globalmente.
Cada instância mantém seus nomes locais: `A.R1` e `B.R1` são componentes distintos.
Uma colisão entre nome de componente e variável no mesmo escopo deve ser diagnosticada.
A política exata para ocultar nomes de funções permanece aberta e deve preservar os
diagnósticos existentes do Studio. `netlist`, `ports`, `states`, `parameters`,
`equations` e `every` são candidatos contextuais, não novas palavras globalmente
reservadas por esta documentação. Reconhecer uma nova declaração não pode retirar
silenciosamente a validade de identificadores de scripts existentes.

## Ordem de eventos: caso de referência

Para um controlador sincronizado ao início do período PWM, um caso de referência é:
integrar até o evento; amostrar; calcular saídas e próximos estados; confirmar estados;
carregar o comando no PWM; aplicar bordas coincidentes; retomar a integração. Uma
implementação deverá especificar quais medições veem o limite anterior ao evento e
quais valores ficam disponíveis depois dele, inclusive em variáveis algébricas.
Carregar o comando somente no período seguinte é um atraso explícito alternativo.
Essa ordem é um caso de teste proposto, não uma regra universal para todos os blocos.
Eventos coincidentes precisam de agrupamento determinístico e os passos do integrador
devem terminar nas bordas conhecidas. Igualdade de frequências não substitui identidade
de relógio e fase; relógios independentes e múltiplas taxas também devem ser representáveis.


## Consolidação incremental com Fast Sim (06/12/2026)

Referência auditada: implementação integrada pela PR #190, commit `55204991145d8a455c47c31e2002a80ad9134980`. Esta seção distingue contrato proposto de implementação experimental; não certifica o solver.

- O formato textual `.evlm` é a interface de modelagem; `.evls` permanece para scripts. O JSON `eevl-fastsim-model` v1 é um formato específico do consumidor, não o formato universal.
- Portas físicas acausais e sinais direcionais não são intercambiáveis. Domínios elétrico instantâneo, mecânico rotacional e térmico são experimentais no Fast Sim; elétrico fasorial permanece futuro. Sinais reais por padrão; bool, int e complex explícitos. O suporte a matrizes em parâmetros/scripts não implica portas matriciais generalizadas: forma e compatibilidade devem ser validadas explicitamente.
- Constantes são declaradas antes do init; parâmetros configuram instâncias; entradas variam com o tempo. Não confundir modo de chaveamento com estado contínuo/discreto. O cache depende do modo ativo e dos parâmetros que determinam as matrizes.
- Topologia, layout e fios são separáveis; a seção opcional `wires` preserva identificadores de trechos, junções, rótulos e geometria. A netlist determina a conectividade; alterações geométricas não mudam a solução. O editor repara fios incompatíveis e verifica conectividade.
- Hierarquia de composição no motor admite instâncias aninhadas com biblioteca da raiz; isso não implica definições textuais arbitrariamente aninhadas. `equations`, `der`, `next` e `every` continuam reservados. Não alterar sua semântica para acomodar um motor específico.
- A semântica proposta de atualizações discretas simultâneas e relógio virtual deve ser validada com testes independentes antes de ser declarada implementada.
- Portas de comando são sinais bool ou int conforme cardinalidade; a mudança de comando pode selecionar outro modo do sistema, sem reinicializar estados físicos indevidamente.

### Fronteiras de infraestrutura (auditoria preliminar)

| Módulo observado na implementação integrada pela PR #190 | Classificação e ação |
|---|---|
| `assets/js/editor/auto-layout.js`, documento, comandos, roteamento | Compartilhados corretamente; preservar independência dos domínios e testes de conectividade. |
| `assets/js/core/matrix.js`, `control.js`, `eigen.js` | Reutilizados pelo motor; manter como núcleo matemático. |
| `assets/js/script/exec/function-module.js` | Serviço compartilhado em localização adequada; uso pelo Fast Sim bloqueado pela regra atual de AGENTS.md sobre execução de JS gerado fora do Studio. Exige decisão explícita e revisão de isolamento, cancelamento, limites e CSP antes da integração. |
| `assets/js/fastsim/network.js`, devices, engine, runner | Motores/adaptadores específicos; não impor PWL a outros consumidores. Avaliar extração de LUT e utilitários de tipos de sinal após comparação com API existente e testes. |
| `assets/js/fastsim/text-model.js` | Parser/impressor dependem do registro e formato Fast Sim. Separar futuramente gramática/AST independentes e adaptador do consumidor, com testes de ida e volta; não duplicar lexer/parser do Studio. |
| `experiments/fast-sim/app.js` | Importa shell/mobile de circuit-editor e figures de script-studio. Dependência entre aplicativos é dívida de arquitetura: extrair serviços genéricos para módulos compartilhados, deixando configuração e adaptadores em cada app. Não mover arquivos sem regressão de ambos os consumidores. |

Critérios para integração: contrato de sinais/redes validado sem DOM; adaptadores específicos separados; testes de preservação topológica; revisão de segurança da execução; regressão de Studio, circuit-editor e Fast Sim. Esta auditoria de imports e documentação não é auditoria integral de código nem benchmark.
