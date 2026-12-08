# Biblioteca compartilhada de componentes — EEVL Spice e Fast Sim

Documento de arquitetura para implementação futura. Ele define identidade, desenho e
semântica pretendida para componentes reutilizados entre **EEVL Spice** e **Fast Sim**.
Não declara que os componentes descritos aqui já estejam todos implementados. O estado
real das APIs e dos motores continua documentado em [API.md](API.md),
[VISUAL-EDITOR.md](VISUAL-EDITOR.md) e nos documentos específicos de cada simulador.

## 1. Princípio central

Quando EEVL Spice e Fast Sim apresentarem o mesmo conceito ao usuário, devem reutilizar,
sempre que possível, **o mesmo componente conceitual, o mesmo nome, o mesmo símbolo e a
mesma interação visual**. O workspace fornece a semântica das portas e o adaptador para
seu motor.

A regra geral é:

```
                componente compartilhado
             símbolo + Inspector + layout
                        |
              +---------+---------+
              |                   |
          EEVL Spice           Fast Sim
              |                   |
       grandeza elétrica       sinal tipado
        (principalmente V)   real/int/bool/complex
              |                   |
       elemento SPICE /       bloco do motor
       fonte comportamental   causal/multidomínio
```

Compartilhar a identidade **não** significa compartilhar a mesma equação interna nem
forçar os dois motores a terem o mesmo catálogo. O Fast Sim permanece multidomínio; o
EEVL Spice permanece especializado em circuitos e eletrônica.

## 2. Contrato visual compartilhado

Um componente compartilhado deve poder reutilizar, quando aplicável:

- identificador conceitual e nome;
- símbolo SVG e variantes de representação;
- geometria nominal, rotação e espelhamento;
- convenções de rótulos e unidades;
- estrutura do Inspector para propriedades realmente comuns;
- ícone de paleta;
- regras de apresentação e exportação SVG;
- metadados de acessibilidade;
- descrição e ajuda conceitual.

O adaptador do workspace define:

- tipos e semântica das portas;
- parâmetros específicos do motor;
- regras de conexão;
- compilação/serialização;
- validação;
- modelo matemático e solver;
- recursos indisponíveis naquele workspace.

A mesma aparência nunca deve ocultar uma diferença semântica relevante. Quando um
parâmetro ou porta existir apenas em um motor, isso deve ficar explícito no Inspector
ou no adaptador.

## 3. Famílias com maior potencial de compartilhamento

### 3.1 Componentes elétricos e eletrônicos

Resistor, capacitor, indutor, transformadores/indutores acoplados, diodos,
semicondutores, chaves, fontes, medidores e outros elementos físicos comuns devem
reutilizar identidade e desenho quando representarem o mesmo dispositivo.

O nível de modelo pode mudar. Um MOSFET pode usar um modelo SPICE detalhado no EEVL
Spice e um modelo reduzido/ideal/de perdas no Fast Sim, preservando a identidade visual
e a proveniência quando houver correspondência.

### 3.2 Math functions

A categoria da paleta deve se chamar **Math functions**.

Esses componentes usam o mesmo desenho nos dois workspaces, mas a semântica muda:

- **EEVL Spice:** entradas e saída são grandezas elétricas, inicialmente modeladas
  como tensões; o adaptador compila o bloco para fonte dependente/comportamental ou
  outra realização SPICE equivalente;
- **Fast Sim:** entradas e saída são sinais tipados; o tipo pode ser real, inteiro,
  booleano ou complexo conforme a operação e o contrato do componente.

Componentes iniciais:

| Componente | Portas / configuração | Símbolo sugerido | EEVL Spice |
|---|---|---|---|
| Gain | 1 entrada | `K` | fonte dependente/comportamental |
| Sum | N entradas configuráveis | `Σ` | expressão comportamental |
| Product | N entradas configuráveis | `×` | expressão comportamental |
| Divide | 2 entradas fixas `N` e `D` | `÷` | `Vout = VN / VD` |
| Min | N entradas configuráveis | `min` | função/expressão comportamental |
| Max | N entradas configuráveis | `max` | função/expressão comportamental |
| Math Function | aridade definida pela função; configurável quando a função aceitar N entradas | `f(x)` | função comportamental suportada |
| Limiter | entradas/parâmetros conforme o modo | símbolo compacto | função comportamental |
| Table | entrada + tabela | tabela/curva compacta | `TABLE` ou equivalente |
| Integrator | 1 entrada / 1 saída | `1/s` ou `∫` | fonte dinâmica `LAPLACE` com `H(s)=1/s` ou realização equivalente |
| Derivative | 1 entrada / 1 saída; largura de banda do filtro configurável | `s` ou `d/dt` | derivador filtrado via `LAPLACE` ou realização equivalente |
| Transfer Function | 1 entrada / 1 saída inicialmente | `H(s)` | fonte dependente `LAPLACE` ou realização equivalente |

#### Divide

O bloco **Divide** possui sempre duas entradas, rotuladas no próprio desenho:

- `N`: numerator;
- `D`: denominator.

Não existe configuração de quantidade de entradas para esse bloco. A política para
denominador zero ou próximo de zero deve ser explícita e validada por motor; não deve
ser escondida no símbolo.

#### Min e Max

**Min** e **Max** são componentes únicos. O número de entradas é uma propriedade da
instância no Inspector. Não criar itens separados como `Min2`, `Min3`, `Max4`.

#### Math Function

**Math Function** representa uma família de funções matemáticas suportadas pelo backend.
Funções de aridade fixa determinam automaticamente a quantidade de entradas. Funções que
aceitem N argumentos podem expor quantidade configurável.

O catálogo inicial deve ser um subconjunto deliberado e validado entre os backends, por
exemplo `abs`, `sqrt`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`,
`atan2`, `sinh`, `cosh`, `tanh`, `exp`, `ln`, `log10`, `pow`, `min`
e `max`, conforme suporte real. Não expor uma função apenas porque um dialeto externo
a aceita.

#### Integrator e Derivative

**Integrator** e **Derivative** são componentes compartilhados e possuem uma entrada e
uma saída. Devem conservar o mesmo símbolo e a mesma interação visual nos dois
workspaces.

No Fast Sim, são blocos dinâmicos do motor de sinais. No EEVL Spice, são casos
particulares de uma fonte dependente/comportamental dinâmica:

- Integrator: `H(s)=1/s`;
- Derivative: **derivador filtrado**, com largura de banda configurável.

O Derivative não deve usar `H(s)=s` como comportamento prático padrão. Ele inclui
obrigatoriamente um filtro de primeira ordem que limita o ganho em alta frequência.
Uma forma de referência é:

```
H(s) = s / (1 + s/ωf)
ωf = 2π ff
```

onde `ff` é a largura de banda/frequência de corte do filtro derivativo, configurada
no Inspector em hertz. Para frequências muito abaixo de `ff`, o bloco aproxima o
derivador ideal; acima da banda, o ganho deixa de crescer indefinidamente. A interface
pode usar o rótulo **Bandwidth** ou **Derivative filter bandwidth**, mantendo unidade e
conversão explícitas.

A realização SPICE pode usar `LAPLACE` quando o dialeto alvo suportar essa forma ou
uma realização equivalente documentada. Fast Sim deve reproduzir a mesma função de
transferência quando o componente compartilhado estiver nesse modo, preservando a
mesma configuração de largura de banda entre os workspaces. A implementação deve
declarar condições iniciais e limitações numéricas aplicáveis.

#### Transfer Function

No EEVL Spice, **Transfer Function** é visualmente um bloco, mas eletricamente permanece
uma fonte dependente/comportamental com dinâmica. A representação preferida de netlist é
uma forma `LAPLACE` compatível com o dialeto alvo quando disponível.

O modelo interno deve ser independente da sintaxe textual de um simulador externo, por
exemplo por numerador/denominador ou outra representação estruturada. Exportadores podem:

1. emitir a sintaxe `LAPLACE` suportada pelo dialeto;
2. gerar uma realização equivalente quando houver uma transformação documentada;
3. emitir diagnóstico explícito quando não houver equivalência segura.

O EEVL Spice ainda precisa implementar e validar essa dinâmica antes de considerar o
recurso disponível em DC/AC/transiente.

### 3.3 Logic

**Logic** é uma categoria separada de Math functions.

Componentes iniciais:

- Comparator;
- AND;
- NAND;
- OR;
- NOR;
- XOR;
- XNOR;
- NOT.

Não existe componente **Equality** separado.

#### Comparator

O Comparator usa um único símbolo semelhante a um amplificador operacional, com duas
entradas e uma saída. A convenção visual usa `+` e `-`. Inverter as entradas muda o
sentido da comparação; não criar componentes separados `>`, `<`, `>=` ou `<=`
na paleta.

No EEVL Spice, a saída é uma grandeza elétrica definida por níveis/tensão e a
implementação é comportamental. No Fast Sim, o resultado pode ser booleano ou outro tipo
explicitamente definido pelo contrato do bloco.

#### Portas lógicas

AND, NAND, OR, NOR, XOR e XNOR devem usar os **símbolos lógicos convencionais**. NAND,
NOR e XNOR usam a bolha de inversão; XOR/XNOR mantêm a curva adicional característica
na entrada.

A quantidade de entradas é configurável no Inspector para AND, NAND, OR, NOR, XOR e
XNOR. **NOT** possui sempre uma entrada.

No EEVL Spice, as entradas e a saída são representadas por níveis de tensão. Limiares,
nível baixo, nível alto e eventual suavização de transição pertencem ao modelo/Inspector
do adaptador SPICE. No Fast Sim, as portas usam sinais booleanos por padrão.

### 3.4 Instrumentos, medição e visualização

Também há forte potencial de compartilhamento em componentes de observação:

- Voltage probe / voltmeter;
- Current probe / ammeter;
- Scope;
- XY Scope;
- Numeric Display;
- Gauge;
- Indicator / LED;
- Spectrum;
- tabelas e visualizadores equivalentes quando houver consumidor real.

O desenho e a experiência de uso podem ser compartilhados, mas a leitura é adaptada:

- no EEVL Spice, um instrumento observa tensão/corrente ou um resultado de análise;
- no Fast Sim, o mesmo visualizador recebe sinais ou grandezas expostas pelo modelo.

Instrumentos de observação devem ser não invasivos quando essa for a intenção declarada.
No Spice, um Scope ou display não deve criar carga elétrica apenas por estar conectado
como observador; o adaptador deve usar semântica de probe/medição.

### 3.5 Widgets

Widgets são componentes compartilhados do Canvas, não uma aplicação supervisória
separada.

#### Widgets de comando

Candidatos:

- Knob;
- Slider;
- Numeric input;
- Switch;
- Button;
- Selector;
- XY pad;
- Joystick, quando houver caso de uso.

No **Fast Sim**, um widget de comando é uma fonte de sinal e pode alimentar diretamente
portas de comando ou sinais do modelo. O tipo de saída segue o contrato do widget e da
porta: real, inteiro, booleano ou outro tipo suportado.

No **EEVL Spice**, o mesmo widget visual não deve criar automaticamente uma porta de
controle de parâmetro em qualquer componente. Esse mecanismo continua específico do
Fast Sim. Quando um widget de comando for oferecido no Spice, ele deve atuar por um
adaptador elétrico explícito e inspecionável — por exemplo, produzir uma tensão de
comando por uma fonte independente/comportamental — e conectar-se ao circuito como tal.

#### Widgets de visualização

Candidatos:

- Scope;
- XY Scope;
- Numeric Display;
- Gauge;
- Indicator / LED;
- Bar;
- Table/status, quando houver uso concreto.

No Fast Sim, esses widgets são sinks de sinal. No EEVL Spice, eles observam grandezas
elétricas/resultados através de probes/adaptadores, sem transformar o circuito em uma
rede de sinais abstratos.

### 3.6 Formas de onda e fontes: vocabulário compartilhado

DC/Constant, Step, Ramp, Sine, Pulse e outras formas de onda podem compartilhar
vocabulário, ícones, editores de parâmetros e pré-visualização quando a semântica
coincidir. Isso **não exige** que sejam itens independentes e idênticos nas duas paletas.

Exemplo: uma única Fonte de tensão pode selecionar forma senoidal como configuração do
componente; o Fast Sim pode reutilizar os mesmos metadados de forma de onda em um
gerador/fonte apropriado. Identidade única e paleta enxuta prevalecem sobre duplicação
de componentes por forma de onda.

### 3.7 Subcircuitos, submodelos e componentes compostos

A experiência visual de um bloco hierárquico também pode ser compartilhada:

- símbolo externo;
- nome e portas públicas;
- abrir/entrar no conteúdo;
- ícone de hierarquia;
- layout e exportação SVG.

A implementação interna continua específica: `.subckt`/netlist no Spice, submodelos
ou subsistemas no Fast Sim. Compartilhar a interação não implica compartilhar o formato
matemático.

## 4. Semântica das portas por workspace

| Família | EEVL Spice | Fast Sim |
|---|---|---|
| Componentes elétricos | terminais elétricos | portas físicas elétricas |
| Math functions | tensão de entrada/saída inicialmente | sinal tipado |
| Logic | níveis de tensão | booleano por padrão |
| Instrumentos | probes de V/I ou resultados | sinais/grandezas |
| Widgets de comando | adaptador elétrico explícito quando suportado | fonte de sinal |
| Widgets de visualização | observador/probe | sink de sinal |
| Mecânica/térmica | não pertence ao foco SPICE | portas físicas próprias |

No Fast Sim, sinais podem ser reais, inteiros, booleanos ou complexos e podem admitir
multiplicidade conforme o contrato. No EEVL Spice, Math functions e Logic não introduzem
uma nova rede de sinais: continuam inseridos no circuito elétrico.

## 5. Compatibilidade SPICE e portabilidade

A interface visual não deve prometer compatibilidade integral com todos os dialetos.
Cada bloco deve declarar sua estratégia de serialização e o conjunto de análises
suportadas.

Direção pretendida:

- Gain linear: fonte dependente tradicional quando possível;
- Sum/Product/Divide/Min/Max/Math Function/Logic: fonte comportamental ou expressão
  equivalente;
- Table: construção `TABLE` ou equivalente;
- Integrator: `LAPLACE` com `1/s` ou realização equivalente;
- Derivative: derivador filtrado, por exemplo `s/(1+s/ωf)`, via `LAPLACE` ou realização equivalente;
- Transfer Function: fonte dependente `LAPLACE` ou realização equivalente;
- Comparator: expressão comportamental com níveis elétricos explícitos.

O modelo gráfico EEVL deve armazenar a intenção semântica, não texto específico de um
único simulador. Exportadores para PSpice, LTspice, HSPICE, ngspice, Xyce ou outros
dialetos devem adaptar a sintaxe somente quando houver equivalência documentada.

Quando um dialeto não suportar um recurso, o exportador deve diagnosticar a limitação
ou usar uma realização equivalente validada. Nunca degradar silenciosamente o modelo.

## 6. Regras de paleta e Inspector

- Evitar variantes duplicadas que representam o mesmo conceito.
- Preferir um componente com modos, variantes ou quantidade de portas configuráveis.
- Sum, Product, Min e Max usam N entradas configuráveis.
- Divide usa exatamente `N` e `D`.
- Math Function respeita a aridade da função selecionada.
- Integrator e Derivative possuem uma entrada e uma saída; Derivative também expõe a largura de banda do filtro derivativo no Inspector.
- Comparator possui exatamente duas entradas.
- AND/NAND/OR/NOR/XOR/XNOR usam N entradas configuráveis.
- NOT possui exatamente uma entrada.
- Variantes puramente gráficas ficam no estilo/Inspector, não criam novo modelo.
- Quando a alteração muda topologia ou semântica real, ela é configuração semântica,
  não apenas aparência.

## 7. Outras partes compartilhadas que não são componentes

A biblioteca de componentes deve trabalhar sobre a infraestrutura compartilhada do
editor, sem duplicá-la:

- Canvas, seleção, alinhamento, snap, roteamento e undo/redo;
- Inspector declarativo;
- símbolos SVG, estilos e temas;
- Presenter Mode e anotações;
- exportação vetorial;
- i18n;
- acessibilidade;
- preferências de cores/estilos de conexões;
- projetos, arquivos e persistência;
- resultados e figuras.

Esses recursos pertencem à infraestrutura do EEVL e são consumidores/apoio da biblioteca,
não itens adicionais da paleta.

## 8. Direção de implementação

A implementação deve começar por contratos pequenos e verificáveis:

1. extrair metadados e símbolos realmente comuns;
2. criar adaptadores Spice/Fast Sim sem mover a matemática para o renderer;
3. implementar Math functions simples já representáveis pelo motor;
4. implementar Logic e seus símbolos convencionais;
5. implementar/validar `LAPLACE` antes de habilitar Transfer Function no Spice;
6. compartilhar instrumentos e widgets progressivamente;
7. testar round-trip, conectividade, análise e exportação SVG em cada workspace.

Cada PR deve distinguir claramente o que já funciona do que permanece proposto.
