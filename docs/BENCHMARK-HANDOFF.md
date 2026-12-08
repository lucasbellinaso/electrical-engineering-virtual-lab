# Continuidade — simulador analógico e auditoria de benchmarks

Registro histórico com atualizações. Para o estado atual, consulte a atualização
mais recente ao final deste arquivo e os documentos normativos ligados nela.
Ler AGENTS.md, ARCHITECTURE.md, CONTRIBUTING.md, ROADMAP e
docs/ANALOG-SPICE-PLAN.md antes de implementar.

## Entregas

Gummel–Poon em 05/12/2026: [modelo DC nativo](GUMMEL-POON.md) e
[validação real](validation/gummel-poon.md), sobre `main` c5df05a.
Nove casos, 84 pontos, 810 amostras + 135 aquecimentos Node/Edge, sem falhas.
Diferenças máximas EEVL/Xyce: 4,050094e-13 V e 5,397158e-16 A.
Seletor de modelo do transistor usa o padrão da fonte de tensão, preserva
Ebers–Moll como padrão e mantém parâmetros ao salvar/reabrir. GP restrito a
OP/DC; AC/transiente recusados explicitamente. VERSION 1.1.117.
Código BJT e fixtures próprios MIT; Xyce externo, sem incorporação de GPL.
Próximas extensões de GP dinâmico exigem contratos e validação próprios.

Extensão em 05/12/2026: [DC/Zener, dependentes, ondas e sondas](validation/xyce-extended.md),
22 casos próprios, 1.980 amostras + 330 aquecimentos Node/Chromium, todos válidos.
Corrigida falha de passo em RL com sonda ideal pela forma incremental equivalente
BE/TR; sem afrouxar tolerâncias. A diferença de fuga reversa dos modelos é
diagnóstico explícito. VERSION 1.1.115; dados lineares anteriores preservados.

Validação externa em 05/12/2026: [EEVL / Xyce linear](validation/xyce-linear.md),
sete circuitos próprios MIT (sem copiar a suíte GPL), referência analítica e
execução XyceNF 7.10.0 externa. Node: 420 amostras + 70 aquecimentos;
Chromium: 210 amostras + 35 aquecimentos; zero falhas nas 735 tentativas.
Sem mudança de algoritmos. Limites, diferença de partida do transiente,
mediana/p95 e hashes estão no relatório. Dispositivos não lineares continuam
pendentes de comparação externa.
- PR #132: infraestrutura gráfica compartilhada e código MIT vendorizado.
- PR #133: plano de reaproveitamento SPICE.
- PR #134: contrato de auditoria (confirmar presença de docs/REUSE-AUDIT.md na main).
- PR #135: runner compartilhado, harness Node/Chromium e integração inicial EEVL Scripts.
- PR #136: casos, métricas, referências e agregação; merge confirmado em 8d7ace28aca01ff4ddb11df3e524d8fbf7d0de64. Três workflows do HEAD cc155b3 passaram, incluindo npm test e smoke Chromium.

## Piloto real executado (04/12/2026)

Comparação de EEVL `msolve` e spice-ts `solveLU` concluída localmente sobre a
base EEVL `b63fb37`, sem alterar algoritmos ou integrar solver ao runtime.
[Relatório, licenças e reprodução](validation/spice-lu-benchmark.md);
[tabelas e dados brutos](validation/benchmarks/spice-lu-results.md).
Node 26.13.1 e Edge/Chromium 158.0.4370.45, Windows x64: 48 relatórios por
ambiente, 24 fixtures nos cenários independente/padrão fixo, cinco aquecimentos
e 30 amostras. Total arquivado: 7.200 amostras + 1.200 aquecimentos, zero falhas;
erro absoluto máximo 1,394e-10 e backward máximo 6,468e-14.
TypeScript 5.9.3 fez checagem strict e reproduziu todos os hashes JS.
635 verificações determinísticas adicionais passaram. Smoke SVG encontrou nove
rótulos reais por tentativa; smoke EEVL Scripts executou um caso e dois candidatos,
com rejeição explícita de filtro vazio. Limites e tentativas de navegador
descartadas estão no relatório; não interpretar tempos zero como custo nulo.
`npm.cmd test`: 5.418 aprovados, zero falhas, 2 ignorados e 12 TODO existentes
(Node 26.13.1 / npm 11.20.0). Hashes dos arquivos de evidência conferidos.

## Protocolo usado no piloto

Validar a comparação real antes de distribuir auditorias. Não usar números ilustrativos como evidência.
Upstream spicets/spice-ts, revisão 21159f75ea841530c8cdcaf64e5a98a844d79d47. Arquivos packages/core/src/solver/lu-solver.ts, sparse-matrix.ts, csc-matrix.ts, sparse-solver.ts, gilbert-peierls.ts e dependências transitivas. Auditar licenças por arquivo e dependência antes de copiar; excluir BSIM4 ECL, fixtures de licença incompatível e ngspice WASM. Compilar TS de forma reproduzível em ambiente de desenvolvimento, sem exigir build do portal publicado. Se necessário executar piloto em GitHub Actions com código upstream fixado e artefatos JSON/Markdown, sem incorporar solver ao runtime ainda.

Usar scripts/benchmarks/runner.mjs, cases.mjs, metrics.mjs, references.mjs e aggregate.mjs. Casos linearCase (n 10,50,100,250,500; densidades 0.01,0.1,1; seed fixo), conditionedCase (cond 1,1e3,1e6 em casos separados), sparseCase e mnaCase. Densidade é probabilística e scaleRatio não é condição. Começar com subconjunto pequeno para validar adaptadores. Cinco warmups e 30 amostras para comparação completa. Mesma entrada e tolerância explícita; solução conhecida e erro backward; registrar falhas e ambiente, mediana/p95, memória quando disponível. Separar conversão/assembly, análise estrutural, fatoração e solve. solveLU recebe SparseMatrix e Float64Array; solver.solve modifica RHS, portanto copiar a entrada. Comparar cenário independente e cenário com padrão fixo (analyzePattern uma vez, factorize a cada mudança de valores). Não comparar reutilização com trabalho diferente sem declarar. Não selecionar vencedor antes dos resultados. Verificar que smoke EEVL Scripts executa casos não vazios e que seletor de rótulos SVG encontra elementos reais.

## Primeira integração MIT depois do piloto

O subconjunto LU/AMD real esparso foi incorporado à biblioteca em
`assets/js/core/sparse.js`, com fontes e sete JS fixados em
`assets/vendor/spice-ts/solver/`. [Decisão LIN-001, API e validação](SPARSE-LINEAR.md).
`sparseSolve` e `createSparseFactorization` preservam os buffers do usuário;
`msolve`/LU densos continuam com os contratos existentes. O benchmark da API
pública é um consumidor separado; o registro da linguagem do EEVL Scripts não mudou.
O gerador offline agora percorre esses ESM vendor; manifesto regenerado,
VERSION 1.1.95, sem precache global. Não houve alteração dos hashes do piloto.
Validação: seis testes próprios, build reproduzido, CSP/subdiretório/offline em
documento novo e 960 amostras + 160 aquecimentos da API pública em Node/Chromium,
todos válidos. `npm.cmd test`: 5.424 aprovados, zero falhas, 2 ignorados e 12 TODO
existentes. Evidência completa e limites em SPARSE-LINEAR.md.

## Fundação linear incorporada depois da álgebra esparsa

[SPICE-LIN-001](LINEAR-SPICE.md): dez fontes MIT novas, onze JS novos, tokenizer
numérico e MNA/RLC; fontes DC reutilizam extração do modelo nodal existente.
`parseLinearNetlist`, `assembleLinearNetlist`, `solveLinearDC` e execução pelo
gerenciador de Workers compartilhado. Capacidade atual: RLCVI numérico e DC,
mais matriz C, sem simulação transiente. VERSION 1.1.96, manifesto regenerado.
Parser completo/Circuit são bloqueados pela dependência BSIM4/ECL; classes
V/I com ruído aguardam auditoria específica dos portes ngspice. Não foram copiadas.
Três relatórios/seis candidatos por ambiente, 360 amostras + 60 aquecimentos
Node/Chromium no total, todos válidos, com referências racionais. Worker,
cancelamento/recuperação e documento novo offline passaram. Fontes históricas
dos benchmarks foram preservadas em snapshots, sem regenerar hashes anteriores.
Uma revisão acrescentou validação estrutural de referência DC e laços ideais,
para não aceitar ilhas flutuantes por arredondamento. G/C continuam disponíveis
para futura análise dinâmica. Resultados antes/depois e fontes foram preservados.
`npm.cmd test`: 5.435 aprovados, zero falhas, 2 ignorados e 12 TODO existentes
(Node 26.13.1 / npm 11.20.0). Build strict e regressão do driver `--sparse`
passaram; execução remota de CI ainda não realizada.

## Depois da fundação linear
Próximo passo: auditar modelos não lineares/NR e companion/análises, resolvendo
as fronteiras legais do parser completo e do ruído antes de ampliá-las.
Usar os mesmos gates nas frentes abaixo. Não há vencedor global;
os resultados favorecem especialização por estrutura/tamanho. As auditorias
descentralizadas ainda não foram iniciadas nesta entrega.

Frentes independentes: licenciamento; álgebra linear; métodos numéricos; parser/MNA/dispositivos SPICE; geometria; roteamento; renderização. Compartilhar contratos e casos, evitar duplicação, comparar precisão e desempenho antes de consolidar. Motor analógico primeiro, importação de modelos via gerenciador compartilhado, sem backend. Multiporta ainda não suportado pelo layout elétrico. Adaptadores SciPy/Octave são iniciais.

## Atualização: comparações transitórias com subcircuitos GP e limites MOS1 (05/12/2026)

O trabalho descrito acima como “em preparação para PR” foi integrado na main
pela PR #189. O Gummel–Poon transitório e a comparação OPAMPAL não estão mais
pendentes. A rodada seguinte executou os decks MCNC_BJT_LATCH e MCNC_BJT_RCA
da suíte Xyce no EEVL e no XyceNF 7.10.0. O RCA concorda nos três traços
(índices de similaridade de 99,78% a 99,87%); no latch, dois traços coincidem
quase numericamente, mas outros dois ficam perto de 93,8%, portanto o latch
permanece diagnóstico sem equivalência confirmada. Veja
[relatório reproduzível](validation/benchmarks/xyce-gp-subcircuits-transient/results.md).

Um exemplo MOS1 CMOS oficial também foi executado no Xyce, mas não é suportado
honestamente pelo EEVL atual: `GAMMA`/`PHI`, `RS`/`RD`, capacitâncias de junção
e overlap ainda não têm implementação. O deck e os binários Xyce ficaram fora
do repositório. Uma fixture mínima própria com a topologia de inversor foi
comparada também; ela converge nos dois motores, mas a saída diverge durante o
transitório (índice de similaridade de 97,17%). Resultados em
[xyce-mos1-transient](validation/benchmarks/xyce-mos1-transient/results.md).
Esta continuação local passou a suíte completa; ainda precisa de revisão antes
de qualquer entrega.

## Visão futura (não implementar agora)
SPICE como referência para caracterização automatizada DC/AC/transitória de modelos de fabricantes e identificação/otimização de modelos reduzidos (LUT, equações, espaço de estados, modelos médios/híbridos). Preservar região de validade, erros, proveniência e direitos de redistribuição. Interface programática independente da UI. Investigar redução exata de variáveis algébricas e transformação DAE índice 1 em ODE aumentada: zdot = -solve(g_z, g_x f + g_u udot + K g). Monitorar deriva, balanço energético, condicionamento, rigidez, eventos e reinicialização; comparar com Newton convencional. Erros limitados podem ser tratados como perturbações para projeto de controle, mas não presumir robustez ou equivalência. Não alterar prioridade atual do SPICE analógico.

## Diodo e Newton DC nativos (04/12/2026)

Entregue: `diode-model.js`, `nonlinear-netlist.js`, `nonlinear-dc.js` (ver
[NONLINEAR-DC.md](NONLINEAR-DC.md)), testes analíticos com Lambert W, ponte com 4
diodos e escada de 50 diodos, nome reservado `R__`, VERSION 1.1.97; manifesto offline
regenerado sem alterações (módulos ainda sem consumidor). Evidência em
`docs/validation/benchmarks/nonlinear-dc-evidence.json`: ponte 5 iterações, mediana
0,566 ms; escada 14 iterações, mediana 4,223 ms; Chromium e Node idênticos no caso
diodo+R. Medições em VM Linux (Cowork) e Chromium headless em contêiner na nuvem;
a máquina Windows do usuário não foi usada.

Próximo: executar `scripts/validation/ngspice_compare.py` onde houver ngspice (indisponível
aqui; só referência externa, nunca vendorizado); operação em Worker; depois outros dispositivos.

## Atualização: Gummel–Poon transitório e OPAMPAL (05/12/2026)

Implementação nativa em preparação para PR: cargas GP com derivadas cruzadas, resistências série suportadas e terminal de substrato; expansor preserva Q de quatro terminais e expressões `.print`. O netlist original OPAMPAL da suíte Xyce foi executado sem adaptação no EEVL e comparado com XyceNF 7.10.0. Quatro traços, 1.001 instantes de referência; similaridade definida por RMSE/RMS entre 99,21% e 100%, com erro máximo de 251 mV na última saída. Consulte [`docs/validation/benchmarks/xyce-opampal-transient/results.md`](validation/benchmarks/xyce-opampal-transient/results.md) e [`docs/GUMMEL-POON.md`](GUMMEL-POON.md) para método, hashes, limitações e parâmetros não suportados. O deck e binários permanecem externos; nenhum código Xyce GPL foi incorporado. A branch ainda precisa integrar a main mais recente, passar a suíte completa, CI e revisão antes do merge.
