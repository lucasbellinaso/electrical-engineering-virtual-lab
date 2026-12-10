# Netlist generalizada do EEVL

**Estado: proposta conceitual, alinhada ao que existe.** O formato de documento do editor (v4) e a netlist do simulador rápido já
implementam parte do contrato; a sintaxe textual geral e a netlist física acausal continuam propostas. As convenções semânticas estão em
[MODELING-LANGUAGE.md](MODELING-LANGUAGE.md). O motor e o front-end textual do Fast Sim foram integrados à `main` pela
[PR #190](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/190) e permanecem experimentais;
consulte [`docs/FAST-SIM.md`](FAST-SIM.md) e [`docs/FAST-SIM-TEXT.md`](FAST-SIM-TEXT.md). A linguagem acausal geral continua proposta.

## 1. O que existe

- **Documento do editor** (`assets/js/editor/document.js`, `FORMAT_VERSION = 4`): grafo de componentes com portas tipadas, fios, comandos de
  mutação e geometria de roteamento opcional. Ver [VISUAL-EDITOR.md](VISUAL-EDITOR.md). O editor SPICE serializa para cartões de netlist
  (`.cir`) com comentários de layout; o motor nativo é limitado ([LINEAR-SPICE.md](LINEAR-SPICE.md)).
- **Netlist experimental do simulador rápido** (integrada pela PR #190), `eevl-fastsim-model` versão 1, forma alternativa ao `diagram`:

```js
netlist: { components: [ { id: 'R1', type: 'resistor', params: { R: '1e3' }, ports: { p: 'n1', n: '0' } } ] }
```

  - `ports: { porta: rede }`; portas de mesma rede compartilham o nome. Redes `'0'` e `'gnd'` são a referência (além de `ground`,
    `mech_ground`, `thermal_ground`).
  - Domínios físicos: portas `electrical`, `mechanical` (ω, torque) e `thermal` (temperatura, potência), todas acausais, com fluxo positivo
    entrando no componente; domínios não se misturam numa rede, exceto pela referência.
  - Portas de sinal `in`/`out` (causais) com `dtype` ∈ `real | bool | int | complex` e largura; uma rede de sinal tem exatamente uma saída e
    qualquer número de entradas.
  - Parâmetros: número ou expressão em texto do EEVL Scripts, avaliada após o `init`.
  - Submodelos: `submodels: { chave: modelo }`; instância `type: '<chave>'` ou `sub.<chave>`; portas ligadas pelo `name` dos componentes
    `port` do filho; achatamento com ids `pai/filho`.
  - **Layout separado da topologia**: no texto, seção `layout` (`ID at (x, y) rot r mirror`); no JSON, campo `layout` ignorado pelo motor.
- **Forma textual** `model … end` (implementada no Fast Sim pela PR #190): sintaxe, mapeamento texto → JSON e política de ida e volta em `FAST-SIM-TEXT.md`.

## 2. Contrato proposto (mantido)

O contrato distingue o **tipo** reutilizável (interface, parâmetros, comportamento, símbolo), a **instância** (conexões, valores, layout e
estado próprios), a **topologia** (grafo tipado de instâncias, portas e redes) e a **geometria**. Pode ser lido e validado sem DOM. A execução
normal ocorre no navegador, offline sob demanda ([ARCHITECTURE.md](../ARCHITECTURE.md)).

- Cada tipo publica a ordem das portas e parâmetros posicionais; posicionais precedem nomeados. `R1 = resistor(a, b, 1e3)`,
  `R1 = resistor(a, b, R=1e3)` e `R1 = resistor(p=a, n=b, R=1e3)` descrevem a mesma instância (PR #190). Parâmetro omitido usa o padrão do tipo.
- Terminais obrigatórios precisam de uma rede; a ordem dos terminais define polaridades.
- Medições são sinais numéricos (blocos `probe`/sensores na PR #190), não objetos de porta física. A notação `instancia.porta.v` para
  observar grandezas de porta em expressões é proposta futura.
- Ligações físicas entre hierarquias ocorrem ao compartilhar uma rede no escopo pai; cascata de sinais liga uma saída a uma entrada.
- Identificadores estáveis para instâncias, portas, redes, junções e trechos permitem edição localizada preservando comentários e ajustes manuais.
  Na PR #190 a seção opcional `wires` também preserva ids de fios, junções e rótulos.

### Geometria

`layout` pode fixar parcialmente `x`, `y` e `rotation` (campo omitido = decisão do algoritmo; zero explícito fixa zero); `mirror`, `scale` e
`variant` são atributos visuais propostos (hoje há posição, rotação e espelhamento). Para submodelos, coordenadas são relativas ao diagrama pai.
Reconectar uma ponta altera a topologia; arrastar um segmento altera só a rota; cruzamento sem junção explícita não é conexão.

| Gesto ou edição | Atualização |
|---|---|
| Arrastar ou girar símbolo | Gravar posição/rotação e refazer os trechos ligados |
| Mover dobra ou junção | Gravar a geometria do trecho ou junção |
| Reconectar porta | Alterar a topologia e recalcular quando a análise rodar |
| Editar parâmetro ou instância no texto | Atualizar o desenho mantendo posições fixadas (`patched` na PR #190); topologia diferente torna a netlist do texto a fonte de verdade; o layout incremental usa `relaid`, com fallback `netlist` se a conectividade não puder ser preservada |
| Apagar atributo de posição | Devolver a decisão ao layout automático |

Testes de ida e volta: mover símbolo, salvar, reabrir e obter os mesmos resultados numéricos; reconectar e verificar topologia, texto e solução;
editar o texto preservando comentários e ajustes fora da região alterada.

## 3. Ainda proposto

- Generalização da sintaxe de redes e geometria para outros consumidores (a seção `wires` com `via` já existe na PR #190); `scale`/`variant`; aliases de medição como `voltage(a,b)`.
- Netlist física acausal por equações (`equations`, DAE), hierarquia de mais de um nível no texto, `simulate(...)` e formato de resultados.
- Regras de referência entre domínios, laços algébricos entre blocos, versionamento e migração de documentos.
- `netlist2ss` e `lsim` sobre netlists (ver [MODELING-LANGUAGE.md](MODELING-LANGUAGE.md#4-ainda-futuro-não-implementado)).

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
3. **Análises adicionais.** Acrescentar varredura CA e fontes dependentes. Demonstrar solução simbólica em casos pequenos, por exemplo `H(s) = 1/(1 + sRC)` para um RC passa-baixas com `R` e `C` simbólicos, comparando `H(jω)` com a solução fasorial. O transitório linear e o AC já existem no motor SPICE nativo ([LINEAR-SPICE.md](LINEAR-SPICE.md), [NONLINEAR-DC.md](NONLINEAR-DC.md)); falta aplicá-los ao contrato de netlist generalizada. O ngspice pode ser uma referência numérica no desenvolvimento. [Validação do EEVL](VALIDATION.md) · [Documentação do ngspice](https://ngspice.sourceforge.io/docs.html)

A sintaxe final de portas físicas, expressões de saída, rotas e junções precisa ser consolidada com a gramática do EEVL. Também estão em aberto as convenções geométricas completas, as regras de referência entre domínios elétricos, o tratamento de laços algébricos entre blocos, o formato dos resultados de análise e a forma de versionar documentos. Cada um desses detalhes pode ser validado com o primeiro caso que o utiliza, antes de ampliar o motor e o editor.

A consolidação das fronteiras de infraestrutura e dos tipos de sinal está registrada em [MODELING-LANGUAGE.md](MODELING-LANGUAGE.md#consolidação-incremental-com-fast-sim-06122026).
