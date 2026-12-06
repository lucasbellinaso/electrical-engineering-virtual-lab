# Contrato de auditoria de reaproveitamento

Complementa [ANALOG-SPICE-PLAN.md](ANALOG-SPICE-PLAN.md) e AGENTS.md. Não constitui auditoria concluída nem autorização de incorporação.

## Registro por candidato

Cada auditoria registra uma linha por capacidade comparável, com identificador estável, área, responsável, estado, módulo EEVL (caminho, função e commit), candidato externo (repositório, commit imutável, caminho e função), licença e evidência por arquivo, dependências transitivas, contrato de entrada/saída, diferenças semânticas, consumidores existentes, riscos, testes propostos, evidências e recomendação. Use “não verificado” quando faltar evidência; não confunda ausência de equivalente com ausência de pesquisa.

Estados: inventariado, em auditoria, bloqueado, elegível para benchmark, benchmark concluído, decisão revisada. Elegibilidade exige licença e fechamento de dependências verificados para o subconjunto em questão. A licença raiz não basta para arquivos de terceiros. Não copiar candidatos bloqueados para o produto.

## Frentes independentes

| ID | Escopo | Referências iniciais |
|---|---|---|
| LIC | Licenças e dependências | upstream fixado, manifests, avisos, imports transitivos |
| LIN | Álgebra linear real/complexa | core/matrix.js, cmatrix.js, complex.js; spice-ts solver |
| NUM | Não linear, integração, eventos | core/solvers.js, ode.js, numeric.js; spice-ts analysis |
| SPICE | Parser, MNA, dispositivos, análises | spice-ts core; modelos e linguagem EEVL |
| GEO | Geometria e layout | schematic/geometry.js, layout.js, vendor spice-ts |
| ROUTE | Roteamento e topologia | schematic/routing.js, connectivity.js, MST vendor |
| UI | Símbolos, renderização, interação | schematic/render.js, vendor symbols e serviços UI existentes |
| SHARED | Serviços e redundâncias | arquivos, workers, gráficos, apresentador, anotações |
| REVIEW | Consolidação | resultados das demais frentes |

Os caminhos do core e schematic são relativos a assets/js/. Os caminhos são pontos de partida, não inventários exaustivos. Cada frente pode trabalhar independentemente em relatório próprio; REVIEW resolve sobreposições e dependências antes de qualquer migração.

## Contrato de casos e resultados

Identificar caso, versão, semente, dados de entrada, unidades, dimensões, configuração, referência independente ou invariante, tolerâncias e métricas previamente definidas. Registrar implementação/commit, ambiente (runtime, navegador, SO, hardware), número de aquecimentos e amostras, tempos brutos em ms, mediana/p95, falhas e motivo, métricas de qualidade, custo de adaptação e limitações. Separar preparação, execução e apresentação. Resultados ausentes não são zero; falhas não são descartadas da contagem.

Para matemática, registrar erro absoluto/relativo, resíduo e convergência conforme contrato. Para diagramas, validar topologia antes de comparar qualidade e tempo; registrar fios ausentes, conexões indevidas, colisões, cruzamentos, comprimento, curvas e evidências visuais. Não exigir igualdade pixel a pixel entre layouts válidos distintos. Não comparar capacidades incompatíveis como se fossem equivalentes.

## Consolidação e gates

1. Inventário e elegibilidade legal/técnica.
2. Casos e critérios revisados antes de medir.
3. Testes determinísticos e benchmarks separados; sem limiar absoluto de tempo em CI compartilhada.
4. Decisão documentada: manter, adaptar/incorporar, especializar ou rejeitar; justificar trade-offs e dependências.
5. Regressão de consumidores, proveniência e publicação estática antes de migrar.

Não criar um segundo núcleo matemático ou gráfico por conveniência. Manter implementações especializadas quando contratos diferirem. Preservar vendor e preferir adaptadores. Nenhum benchmark foi executado nesta entrega documental.

## Primeiro piloto executado

O registro [LIN-PILOT-001](validation/spice-lu-benchmark.md), de 04/12/2026,
documenta o fechamento de licença/tipos/runtime e a comparação real entre
EEVL `msolve` e spice-ts `solveLU`, incluindo padrão fixo, fontes fixadas,
resultados brutos e limitações. Sua conclusão vale para o subconjunto medido;
as demais frentes permanecem sem auditoria concluída. Não houve migração de
consumidores ou incorporação de solver ao runtime.

## Decisão LIN-001 depois do piloto

[Especialização esparsa incorporada](SPARSE-LINEAR.md): fontes MIT e JS emitidos
preservados, API CSC pública em core/sparse.js, regressão própria e medições da
interface publicada. O fechamento e os algoritmos têm os hashes do piloto.
Álgebra densa permanece em matrix.js; não se duplicou LU/AMD em código próprio.
Essa decisão não encerra as frentes LIN/NUM/SPICE nem as auditorias gráficas.

## SPICE-LIN-001: fundação linear

[Fechamento elegível incorporado](LINEAR-SPICE.md): dez fontes MIT adicionais,
onze JS novos (incluindo device.ts já preservado), MNA/RLC e tokenizer. A triagem
numérica e a montagem não importam Circuit/BSIM4. Fontes DC foram extraídas do
modelo nodal existente; o porte de ruído permanece pendente de auditoria e não
foi copiado. Parser completo é bloqueado pelo vínculo a BSIM4/ECL nesta etapa.
Regressões analíticas, comparação com o aplicativo existente, Worker/CSP/offline
e dados brutos separados documentam o recorte. Isso não libera AC/transientes,
modelos de fabricantes ou as demais frentes de auditoria.

## SPICE-AC-001: LU complexo esparso para AC linear

Incorporados `complex-sparse-solver.ts` e `column-singletons.ts` do spice-ts
`21159f75ea841530c8cdcaf64e5a98a844d79d47` (MIT; blobs git `1310c1e7…` e `ce20bd25…`).
Auditoria: código original; o ngspice aparece apenas como referência de comportamento
dos limiares de pivô (`CKTpivotAbsTol`/`RelTol`), a mesma classe de proveniência do
`gilbert-peierls.ts` já incorporado. Dependências (`errors`, `csc-matrix`, `amd-ordering`)
já estavam vendorizadas. Reprodução: `scripts/vendor-spice-ac.mjs --check`, manifesto
`assets/vendor/spice-ts/solver/AC.json`, sem alterar `UPSTREAM.json`, `FOUNDATION.json`
nem os JS emitidos antes. Alternativa interna: `cmatrix.csolve` (densa, O(n³)), mantida
como referência e solver padrão. Medição: [linear-ac-evidence.json](validation/benchmarks/linear-ac-evidence.json).

## Diodo e Newton-Raphson (spice-ts@21159f75)

Auditoria do fechamento de diodo e Newton no mesmo commit upstream. Resultado:
nada vendorizado.

- `packages/core/src/devices/diode.ts` (62582 B, blob 29835f870c812497be87c4d9adefe79740e5a27d)
  e `devices/devsup.ts` (1965 B, blob 308d8a306538b5825467d0b135182a81177b270c) são portes
  de ngspice (dioload.c, diotemp.c, diosetup.c, devsup.c). A licença MIT da raiz não cobre
  esse código; seria necessária análise BSD-3 e o upstream não traz NOTICE com os avisos.
- `analysis/newton-raphson.ts` (9764 B, blob cd3206268413fa821f24847ac75dd3b4ff040138)
  importa MOSFET (61904 B) e fonte comportamental (9527 B); `analysis/dc.ts`
  (21461 B, blob f5da73b54104496973cca67fae8fc336339fa865) porta o stepping de gmin do ngspice.
- Decisão: implementação nativa a partir de equações de livro-texto (Shockley; conceito
  de limitação logarítmica de tensão de junção, Nagel 1975), sem consulta ao código dos portes.
  Verificação por propriedades e por solução de Lambert W. ngspice, se usado, é só
  referência externa de validação, nunca incorporado. Ver [NONLINEAR-DC.md](NONLINEAR-DC.md).

## Transiente linear (spice-ts@21159f75)

Nada vendorizado. O transiente do upstream (`transient-driver`, `gear3`, `charge-state`, `truncation`, `companion`)
é porte de ngspice ou importa MOSFET; não foi usado nem consultado. `assets/js/circuits/linear-transient.js` é
implementação nativa a partir de métodos de livro-texto (Euler implícito, regra trapezoidal, diferenças divididas,
estimativa do erro local de truncamento). Ver [LINEAR-SPICE.md](LINEAR-SPICE.md#análise-transiente).

## Fontes controladas, amp-op e MOSFET nível 1 (nativo)

Nada vendorizado e nada portado do ngspice nem do spice-ts (cujos modelos de MOSFET e BJT não foram usados nem consultados).
`E/G/F/H` em `linear-netlist.js` e o MOSFET de `assets/js/circuits/mosfet-model.js` são implementações nativas a partir das
equações de livro-texto (estampas MNA; Shichman–Hodges). Os símbolos do amp-op e do MOSFET no editor são desenhados a partir
da geometria numérica de `assets/vendor/tscircuit/schematic-symbols/generated/*.json` (MIT, copiada sem alteração em
`assets/js/editor/domains/analog-vector.js` e comparada por teste com os arquivos vendorizados). Hashes e manifestos de
`assets/vendor` ficam intactos. Ver [NONLINEAR-DC.md](NONLINEAR-DC.md#mosfet-nível-1-e-model-genérico).

## BJT Ebers–Moll (nativo)

Nada vendorizado, nada portado do ngspice nem do spice-ts (modelos BJT do upstream não usados nem consultados). `assets/js/circuits/bjt-model.js` é
implementação nativa das equações de livro-texto (transporte de Ebers–Moll). Os símbolos NPN/PNP vêm da geometria numérica de
`assets/vendor/tscircuit/schematic-symbols/generated/*.json` (MIT), copiada sem alteração em `analog-vector.js` e comparada por teste com os
arquivos vendorizados. Ver [NONLINEAR-DC.md](NONLINEAR-DC.md#bjt-ebersmoll).

## GP-DC-001: subconjunto Gummel–Poon nível 1 nativo

Extensão nativa de `assets/js/circuits/bjt-model.js`, baseada nas equações
publicadas do modelo GP: `VAF`/`VAR`, `IKF`/`IKR`, carga normalizada `qb`,
corrente de transporte e Jacobiana DC. Referências técnicas: [guia oficial do
Xyce 7.6](https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf#page=241),
artigo original de [Gummel e Poon (1970)](https://onlinelibrary.wiley.com/doi/10.1002/j.1538-7305.1970.tb01803.x)
e relatório Berkeley de [Nagel e Pederson (1973)](https://www2.eecs.berkeley.edu/Pubs/TechRpts/1973/ERL-m-382.pdf#page=8)
que documenta o uso do modelo no SPICE. Nenhuma implementação externa de
modelo BJT foi consultada ou copiada. Com os quatro parâmetros em zero, o
caminho Ebers–Moll anterior permanece inalterado.

| Campo | EEVL | Alternativa spice-ts | Situação |
|---|---|---|---|
| Corrente de BJT GP DC | `assets/js/circuits/bjt-model.js`, `bjtEval`; HEAD `c5df05ab44aee106fbc1817ea712b4f6c76bfe09` mais diff desta branch | `spicets/spice-ts@21159f75ea841530c8cdcaf64e5a98a844d79d47`, caminho/função do modelo BJT não inspecionados | Implementação nativa; equivalente interno anterior limitado a Ebers–Moll; verificação analítica e comparação com Xyce em [results.md](validation/benchmarks/xyce-gummel-poon/results.md) |
| Licença e dependências do arquivo candidato | Não se aplica | Licença por arquivo, proveniência e fechamento transitivo não verificados; o manifesto de vendor EEVL não inclui esse arquivo | Não elegível para cópia/incorporação com evidência atual; licença MIT da raiz não é suficiente |

Esta auditoria registra a primeira entrega DC. A extensão transitória e seu
escopo atual estão em **GP-TRAN-002** abaixo. Os casos de DC executados em
Node/Xyce e Chromium estão em
[results.md](validation/benchmarks/xyce-gummel-poon/results.md); isso não afirma
equivalência integral dos modelos.

## GP-TRAN-002: cargas, resistências e subcircuito OPAMPAL

A implementação continua nativa em `bjt-model.js`, `device-charge.js`,
`nonlinear-dc.js` e `nonlinear-transient.js`. As equações GP, a derivada cruzada
de carga `QBE`, a continuação SPICE para `q2 < 0`, o terminal de substrato e as
resistências suportadas foram conferidos com o guia do Xyce e com
[`N_DEV_BJT.C`](https://github.com/Xyce/Xyce/blob/master/src/DeviceModelPKG/OpenModels/N_DEV_BJT.C).
Esse código Xyce é GPL-3.0-or-later; foi consultado somente para verificação de
comportamento. Nenhum trecho ou dependência Xyce foi copiado para o EEVL. O
modelo alternativo BJT do spice-ts continua sem auditoria por arquivo e não foi
incorporado.

O EEVL suporta cargas `CJE`/`CJC`/`CJS` e difusão `TF`/`TR`; `RC`/`RE` como
resistências lineares; e `RB` com a lei GP de `IRB=0`, com Jacobiana analítica.
`IRB>0`, AC, temperatura variável, área, níveis acima de 1 e os efeitos ativos
de `XCJC`/`FC`/`XTF`/`VTF`/`ITF` são rejeitados. `XTB`/`EG`/`XTI` são retidos
como parâmetros sem efeito porque o contrato atual usa Vt fixo e não oferece
temperatura variável; isso não implementa sua dependência térmica. Além do
OPAMPAL, latch e RCA MCNC foram comparados conforme
[relatório dos subcircuitos GP](validation/benchmarks/xyce-gp-subcircuits-transient/results.md).
O deck original e os quatro traços `.print` do OPAMPAL foram comparados com Xyce em
[relatório de transiente OPAMPAL](validation/benchmarks/xyce-opampal-transient/results.md);
RMSE, erro máximo e correlação são reportados por sinal. Diferenças e condições
de execução permanecem parte do relatório; nenhuma equivalência geral é alegada.
Especificação e limites em [GUMMEL-POON.md](GUMMEL-POON.md).

