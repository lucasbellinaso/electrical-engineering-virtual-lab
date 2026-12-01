# Linguagem de modelagem do EEVL

**Estado: decisões conceituais aceitas; sintaxe e implementação em aberto.** Este documento consolida convenções para orientar protótipos. Não descreve um runtime de modelagem. O Script Studio tem tradutor e runtime experimentais para scripts MATLAB, além de lexer/parser; isso não equivale a suporte a `model`/`netlist`. Consulte o [contrato semântico do Studio](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-STUDIO.md), [gramática](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-GRAMMAR.md) e [execução](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/blob/071c41a3c0288cce6eaf1594f8896bbea0a81140/docs/SCRIPT-EXECUTION.md) no baseline `071c41a3c0288cce6eaf1594f8896bbea0a81140`. A gramática reserva `model` e `classdef`; `state`, `next`, `block`, `port`, `parameter` e `der` são identificadores comuns hoje. A proposta de torná-los palavras contextuais dentro de modelos deve preservar seu uso como nomes em scripts fora desse contexto. A proposta matemática histórica está em [LANGUAGE.md](LANGUAGE.md). O detalhamento de netlists e edição gráfica fica em [NETLIST-GENERALIZADA.md](NETLIST-GENERALIZADA.md).

## Declarações e organização

As tabelas de [nomenclatura e compatibilidade](#vocabulário-e-compatibilidade-de-nomes)
definem os termos, a notação de grandezas, o tempo e os nomes de sintaxe usados
nesta proposta. Uma notação em tabela não torna a construção executável no Studio.

Funções, modelos e netlists usam assinaturas no estilo MATLAB, com saídas antes do nome e entradas entre parênteses; não há blocos separados para entradas e saídas. A organização candidata do projeto mantém scripts iniciais, netlist e análise separados. Cada seção pode ser opcional; importar um modelo não executa automaticamente seu script de análise.

```matlab
%% INITIAL_SCRIPT
% parâmetros e definições reutilizáveis
%% NETLIST
% instâncias e conexões
%% ANALYSIS_SCRIPT
% simulação, análise e gráficos

function y = ganho(u)
    y = 2*u;
end

model [v, i] = Resistor(p, n, R=10)
    ports
        electrical p, n;
    end
    equations
        p.v - n.v = R*p.i;
        p.i + n.i = 0;
    end
    v = p.v - n.v;
    i = p.i;
end

netlist vout = Filtro(p, n, R=1000, C=1e-6)
    ports
        electrical p, n;
    end
    R1 = Resistor(p, "out", R);
    C1 = Capacitor("out", n, C);
    vout = C1.p.v - C1.n.v;
end
```

Os exemplos de `model`/`netlist` são esquemáticos. `ports`, `equations`, marcação de domínio no cabeçalho e declaração de instâncias são extensões propostas, não gramática de modelagem implementada. O parser experimental atual aceita argumentos nomeados `nome=valor` em chamadas, mas isso não define semântica de parâmetros nem instanciação de modelos.

## Sinais, topologia e portas físicas

Escalares, vetores e matrizes de sinais são valores convencionais que podem ligar funções, scripts e modelos. Uma expressão de saída pode usar aritmética explícita, por exemplo `vout = R1.p.v - R1.n.v`. Sinais direcionais e terminais físicos são categorias diferentes. Portas físicas são declaradas localmente em `model` ou `netlist`, nunca como variáveis físicas de script. Netlists conectam portas físicas a portas físicas por redes compartilhadas.

Modelos físicos são acausais: terminais conectados compartilham potenciais e obedecem à conservação dos fluxos. A corrente positiva entra no componente pelo terminal indicado (`p.i`). A conexão impõe potenciais comuns e balanços de fluxo, não uma atribuição direcional. A notação `.p.v`/`.p.i` é ilustrativa; aliases como `voltage(...)` seguem em aberto.

Instâncias têm escopo local à netlist; nomes de variáveis e componentes não colidem no mesmo escopo. Topologia e geometria são dados distintos: um grafo tipado com instâncias, portas e redes determina conexões; atributos opcionais de layout controlam desenho e não alteram a solução. Hierarquia permite instâncias internas e portas públicas. Sintaxe de layout e regras completas de namespace permanecem em aberto.

## Netlists, instâncias e editor

Uma netlist candidata é uma declaração nomeada `netlist [out] = Name(in)`; não usa blocos separados de entrada e saída. `R1 = Resistor(p, n, 1000)` é a forma proposta para declarar uma instância; argumentos posicionais precedem argumentos nomeados, parâmetros podem ter padrões e `layout=...` é sempre nomeado. Assinaturas de modelos declaram portas e parâmetros locais. A forma precisa dos blocos de portas e da anotação de domínio continua aberta. O parser de scripts já reconhece argumentos nomeados em chamadas, mas a semântica de instanciar modelos é uma extensão.

Nomes de rede numéricos não negativos e rótulos textuais podem coexistir. `0` como referência elétrica e `"gnd"` como seu alias são propostas; `1` e `"1"` podem ser redes distintas. Estes exemplos não congelam regras de identidade. Portas físicas públicas conectam hierarquias ao compartilhar uma rede no escopo pai. Instâncias e nós internos continuam locais. Uma expressão como `F2 = FiltroRL(F1.vSaida)` representa cascata de sinais, enquanto ligar os terminais públicos de dois filtros à mesma rede integra ambos à montagem física. A interface física pública de uma netlist liga hierarquias por portas; saídas numéricas compartilhadas com scripts são medições ou expressões escalares/vetoriais/matriciais, nunca objetos de porta física. Aliases de medição como `voltage(a,b)` são candidatos opcionais, ainda não decididos.

O contrato de diagrama separa tipos reutilizáveis, instâncias, topologia e geometria. `layout` pode fixar parcialmente `x`, `y` e `rotation`; omissão delega ao algoritmo e zero explícito fixa zero. `mirror`, `scale` e `variant` são atributos visuais propostos. Coordenadas da instância de subcircuito são relativas ao diagrama pai; o layout interno usa coordenadas locais. A topologia permanece a fonte de verdade: mover símbolo ou dobra muda geometria; reconectar terminal muda a rede.

Fios podem ter trechos livres roteados automaticamente, dobras fixadas e junções nomeadas. Cruzamento visual sem junção não significa conexão. A sintaxe textual para redes/trechos ainda não foi escolhida. Um editor futuro deve compartilhar o formato com desenhos estáticos e edição visual, usar IDs estáveis para instâncias, portas, redes, junções e trechos, e aplicar mudanças localizadas que preservem comentários, formatação e argumentos não alterados. Reconectar altera a topologia; arrastar um segmento altera apenas a rota. O requisito de ida e volta inclui salvar/reabrir geometria, recuperar resultados numéricos e provar que edição do texto mantém ajustes manuais fora da região editada.

O plano de validação proposto começa mapeando os laboratórios nodais CC/CA existentes para tipos, instâncias, portas, redes, parâmetros e layout, com adaptadores explícitos para unidades SI, polaridades, fasores de pico, tolerâncias, resíduos, potência, nós flutuantes e fontes ideais incompatíveis. Depois compara desenho e conectividade em RC, realimentação, divisor, ponte de Wheatstone e fonte flutuante. Análises adicionais incluem varredura CA, fontes dependentes, casos simbólicos pequenos e transitório linear `E dx/dt + G x = B u(t)` com integração implícita e condições iniciais consistentes. Referências de MNA e candidatos de layout constam no documento detalhado; não foram adotados nem avaliados como dependências.

## Avaliação, estados e tempo

### Netlist como modelo e análise por sinais

Uma declaração `netlist` define um tipo de modelo por composição. Instanciá-la cria
componentes, conexões, parâmetros e estados próprios; não executa automaticamente
uma simulação. `model` descreve comportamento por equações ou algoritmos, enquanto
`netlist` descreve composição. Ambos deverão compartilhar um contrato de modelo.

Uma futura função no estilo `lsim` poderá receber o modelo, os sinais de entrada,
os instantes e condições iniciais, devolvendo as saídas e, quando expostos, estados.
No exemplo `FiltroRL(vin)`, `vin` é a entrada de sinal; as quatro saídas são medições
numéricas. A ligação interna elétrica não impede essa interface de simulação.
A sintaxe para construir uma instância deixando a entrada livre, ou para passar uma
declaração à análise, ainda precisa ser definida. O `lsim` atual de sistemas TF/SS
não passa a aceitar netlists por esta proposta.

`netlist2ss` é uma conversão futura proposta para modelos com interface externa de
entradas e saídas convencionais. Portas físicas internas são permitidas: primeiro
montam-se as equações da composição, depois elimina-se a parte algébrica quando
possível. Uma interface física externa precisa ser fechada ou convertida em uma
interface de sinais explicitamente antes dessa conversão.

A interface de sinais é condição necessária, não suficiente. Para uma conversão
exata a espaço de estados LTI, o comportamento deve ser linear e invariante no tempo,
com restrições algébricas elimináveis e uma realização consistente. O resultado
será contínuo ou discreto conforme o modelo e, no caso discreto, terá período definido.
Comutação, saturação e outras não linearidades não admitem em geral uma única
realização LTI exata. Linearização em um ponto de operação, modelos médios e conversão
por modo são operações distintas, a solicitar explicitamente no futuro; nunca
aproximações silenciosas de `netlist2ss`.

Uma chamada comum de função em um netlist pode participar da avaliação durante toda a simulação. O solver pode reavaliar funções puras em tentativas internas; uma chamada não significa execução única por passo aceito. A topologia estrutural é instanciada uma vez por execução, salvo reconfiguração explícita futura.

Estados contínuos são integrados e suas derivadas são descritas com `der(x)`. Estados discretos propõem o próximo valor com `next(x)`. Atualizações no mesmo evento são simultâneas: calculadas a partir do snapshot vigente e confirmadas juntas. Blocos digitais podem ser periódicos, mas nem toda lógica digital é periódica. Para blocos periódicos, a retenção sample-and-hold/ZOH da saída entre atualizações é implícita. Dependências de feedthrough direto precisam ser explícitas; não se deve introduzir atraso de amostragem artificial para quebrar ciclos.

Toda tarefa periódica usa relógio virtual compartilhado por identidade e fase. Eventos são referenciados por índice inteiro, com tempos conceituais `t_k = t0 + (k + alpha) T`, em vez de acumular `T` repetidamente em ponto flutuante. PWM e outros sinais com bordas agendam eventos de borda e definem quando o duty é amostrado/latchado. Não usar `setInterval` como relógio de simulação. A sintaxe exata de relógios, fases e bordas ainda está em aberto.

Exemplo conceitual de atualização periódica:

```matlab
model u = PI(e, Kp, Ki, Ts)
    states
        integral = 0;
    end
    every Ts
        u = Kp*e + Ki*integral;
        next(integral) = integral + Ts*e;
    end
end
```

O período implícito de retenção não significa que toda lógica digital seja periódica, nem que um caminho de feedthrough ganhe atraso. A forma `every Ts` e a sintaxe de estado no exemplo ainda não foram decididas. O valor de saída retido antes do primeiro evento precisa de inicialização explícita (por exemplo, `u0=0` como parâmetro ou estado inicial); sua sintaxe e política final seguem em aberto. Isso não implica uma amostra de atraso no caminho direto `Kp*e`.

## Domínios e planos de evolução

O escopo geral são modelos de parâmetros concentrados: circuitos, controle, potência, digital/híbrido e, quando adequado, aplicações aeroespaciais. Não se planeja solver geral de PDE, FEM, CFD ou FDTD na primeira etapa.

- **Potência:** separar fluxo de potência, dinâmica fasorial, componentes simétricas e EMT. Bases trifásicas usam convenções explícitas, por exemplo `Sbase` e tensão linha-linha RMS; propagar `Vbase` por relações nominais de transformação, sem confundi-la com tap. Convenções candidatas: `Zbase=Vbase²/Sbase`, `Ibase=Sbase/(√3 Vbase)` e identificação clara de `abc`, `dq0`, `αβ0` e sequências `0,1,2`.
- **Dispositivos:** não incluir ngspice no runtime do navegador. Caracterização externa pode gerar LUTs e modelos reduzidos com eixos, unidades, interpolação, validade e proveniência. Evitar contabilizar perdas de comutação e recuperação duas vezes.
- **Digital/híbrido:** eventos, clocks multirate, portas lógicas, registradores, FSMs, lógica X/Z, ponto fixo e overflow exigem regras explícitas de simultaneidade e cruzamento por zero.
- **Aeroespacial e 3D:** CesiumJS pode ser adaptador de visualização, não solver de dinâmica. Definir interfaces comuns de tempo, posição e orientação; explicitar ECI/ECEF, NED/ENU, corpo e vento, ordem de quaternion e sentido da rotação. 3D só quando servir à atividade.

Uma sequência técnica possível é piloto de ODE explícita, eventos agendados, cruzamentos por zero em Buck CCM/DCM, transitório MNA/DAE e, depois, netlist física. É plano conceitual, não promessa de cronograma ou recurso implementado. Roteiro geral em [ROADMAP.md](../ROADMAP.md); princípios e estado do projeto em [ARCHITECTURE.md](../ARCHITECTURE.md).

## Aceito e ainda aberto

Aceitos como convenções para desenho: assinatura MATLAB `[out]=Name(in)`, ausência de blocos separados I/O; sinais escalares/vetoriais/matriciais entre scripts, funções e modelos; portas físicas locais apenas em modelos/netlists; ligações físicas entre portas; acausalidade e sinal de fluxo positivo para dentro; escopos de instância locais sem colisão de componente/variável; reavaliação possível de função pura pelo solver; topologia instanciada uma vez; atualização discreta simultânea; sample-and-hold implícito em blocos periódicos; relógio virtual compartilhado com índice inteiro.

Ainda abertos: sintaxe do relógio e fase, marcação de domínio físico, blocos e declaração de instâncias, política de inicialização, aliases de medição, resolução de nomes, dependências diretas/ciclos algébricos e formato de resultados. Não se deve tomar exemplos acima como gramática congelada.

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

O estado indicado abaixo se refere à revisão do Studio vinculada no início do
documento. As extensões de modelagem continuam propostas. Não se reservam nomes
globais novos apenas por incluí-los nesta tabela.

| Nome / notação | Significado | Estado e contexto |
|---|---|---|
| `function` | Função convencional com argumentos e resultados | Implementado no subconjunto do Studio |
| `model` | Declaração de modelo por comportamento | Reservado para evolução; execução de modelos não implementada |
| `netlist` | Declaração de modelo por composição | Extensão proposta; reconhecimento contextual a definir |
| `parameters` | Parâmetros e padrões do modelo | Bloco proposto local a modelos/netlists |
| `states` | Estados e condições iniciais | Bloco proposto; grafia final a harmonizar com o candidato `state` |
| `ports` / `electrical` | Portas físicas e seu domínio | Sintaxe proposta, local a modelos/netlists |
| `equations` | Relações simultâneas, não atribuições sequenciais | Bloco proposto |
| `der(x)` | Derivada de estado contínuo | Operação contextual proposta; `der` continua nome comum em scripts |
| `next(x)` | Valor a confirmar na atualização discreta | Operação contextual proposta; `next` continua nome comum em scripts |
| `every Ts` | Tarefa periódica no tempo virtual | Sintaxe candidata, não implementada |
| `layout=...` | Atributos gráficos da instância | Argumento de modelagem proposto; não é variável física |
| `instancia.porta.grandeza` | Observação de uma grandeza física | Semântica de modelagem proposta; acesso a campos no Studio não a implementa |
| `lsim` | Resposta temporal de um sistema | Existe para sistemas suportados; extensão a netlists é proposta |
| `netlist2ss` | Conversão de composição com interface de sinais para espaço de estados | Função futura, sujeita às condições de conversão descritas acima |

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
