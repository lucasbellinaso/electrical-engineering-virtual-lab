# Adaptador programável de região SEP no FastSim (primeira etapa)

`assets/js/fastsim/sep-region.js` fornece `compileSepRegion(region)` e `runSepRegion(region,options)`.
É a camada entre uma futura região gráfica/EVLM e os motores [linear](SEP-PHASOR.md),
[fluxo](SEP-LOAD-FLOW.md), [RMS](SEP-RMS.md), [ABC/012](SEP-THREE-PHASE.md) e [fluxo ABC/012 desequilibrado](SEP-THREE-PHASE-FLOW.md).
Ainda não há objeto gráfico, persistência EVLM/JSON do editor, integração de tempo com o
FastSim EMT, acesso no EEVL Scripts. A AI Connection oferece a ferramenta experimental `fastsim.sep.run` em Worker, com entrada JSON e limites de custo. Esta API pura não altera o FastSim convencional.

## Contrato da região
`{id,mode,representation,fNom,Sbase,buses,branches}`. Modos escritos `linear`, `flow`, `rms`;
representações `positive` (padrão), `abc`, `012`. `linear` e `flow` aceitam ABC/012; `rms` só sequência positiva.
No `flow` em ABC/012 as cargas são por fase (`loads` em cada barra PQ, positivo absorve; não se usam `p`, `q` e `zip` da barra) e não há barras PV: ver [SEP-THREE-PHASE-FLOW.md](SEP-THREE-PHASE-FLOW.md).
Em sequência positiva o `flow` também aceita `loads`, trifásicas: `{id?,p,q,zip?,V0?}` em quantidades com unidade ([SEP-LOAD-FLOW.md](SEP-LOAD-FLOW.md)). O `rms` recusa `loads`.
A região desenhada chega a este adaptador por `sep-flow-network.js` ([SEP-FLOW-CANVAS.md](SEP-FLOW-CANVAS.md)).
fNom em Hz; Sbase em VA trifásicos. Identidades de barras e ramos são únicas em cada coleção.
O adaptador não usa posições gráficas. Barras `{id,Vbase?,shunt?,...}`; Vbase é tensão nominal
de linha RMS em V. Ramos `{id,from,to,kind,z,yShunt?,tap?,enabled?}`, kind `line` ou
`transformer`; transformador exige `VnomFrom,VnomTo` de placa, tensões linha-linha RMS.
União de barras pela conectividade nominal de linhas, inclusive abertas, forma as zonas.
O identificador da zona é o menor id lexicográfico. Transformadores propagam bases
nominais entre zonas; exigir âncora em cada componente nominal e rejeitar conflitos.
Tap informado é adimensional e residual em pu, não a relação de placa. Bases manuais
incompatíveis com a relação nominal ainda são recusadas.

Quantidade: `{value,unit,base?}`, value número real, complexo {re,im}, vetor ou matriz
complexa (dependendo do campo). unidades:
- z em ohm ou pu (impedância série referida **ao lado to**, inclusive transformador);
- yShunt/shunt em S ou pu (admitância);
- p em W ou pu, q/limites em var ou pu (trifásica líquida);
- voltage, vm e initial em Vphase, Vline ou pu; Vline em sequência positiva é **equivalente
  de tensão de linha**, com ângulo da fase de referência, não o ângulo de Vab físico.
  ABC/012 vetorial usa Vphase ou pu.
- injection em A ou pu.
Opcional base `{S,V}` (VA trifásicos e V de linha RMS) somente para z/y em pu de equipamento.
Sem base, pu já é do sistema. A entrada é preservada. Não aplica mudança de base duas vezes.

Em modo linear, cada barra pode especificar voltage e injection (corrente); em flow/RMS,
tipo slack/PQ/PV com os campos do fluxo em quantidades acima. Pode guardar esses dois conjuntos
em `linear:{...}` e `flow:{...}` para alternar análise sem descartar dados. Um ramo guarda apenas
a implementação fasorial compatível com a representação escolhida; mudanças ABC/012 precisam
converter matrizes explicitamente, não reinterpretá-las. Modo EMT e combinações não implementadas
são erros. Campos z/shunt/tap são escalares complexos na positiva e matrizes 3×3 em ABC/012.

`compileSepRegion` retorna rede canônica em pu, mapas de tensão e injeção linear e metadados
com as bases de cada barra e os membros de cada zona. `runSepRegion` seleciona o motor,
retorna `{metadata,result}` em pu. options são as opções do motor; para RMS máquinas e eventos
ainda são declarados em pu canônico conforme SEP-RMS.md, e fNom é herdado da região.
Um adaptador gráfico terá de expor as unidades e converter as saídas usando os metadados.
Não existe co-simulação entre regiões neste contrato inicial.

## Evidência
Testes `tests/sep-region.test.mjs`: base 230/69/13,8 kV, mudança de base de placa, SI/pu,
zona nominal com ramo aberto, conflitos, seleção de modos, ABC e fNom RMS.
`tests/sep-case9.test.mjs` verifica o fluxo em 9 barras/3 geradores a partir dos dados
numéricos públicos de [MATPOWER 6.0 case9](https://matpower.org/docs/ref/matpower6.0/case9.html).
Referência independente montada em coordenadas polares com SciPy root (hybr),
NumPy 2.4.6, SciPy 1.18.0, resíduo 2.89e-13 pu, em
`scripts/reference/gen_sep_case9.py` e `tests/fixtures/sep-case9.json`.
Newton e GS comparados com erro complexo máximo <1e-8 pu e resíduo <1e-10 pu no EEVL.
A referência não é uma execução do MATPOWER, só utiliza os dados de entrada publicados.
Sem validação externa de RMS/ABC ou benchmark de escala.

### AI Connection

A ferramenta `fastsim.sep.run` aceita `{region,options?}` e devolve metadados e resultado em pu via o protocolo existente. Worker de módulo, cancelamento e timeout de 30 s, limites de 100 barras positiva/40 trifásica/30 RMS, 200 ramos (60 RMS), 120 cargas por fase, até 20 máquinas e 32 eventos; maxSteps RMS padrão 250, máximo 500. Não recebe código ou arquivos. Uma solução de fluxo não convergida tem `ok:false` com diagnóstico.
