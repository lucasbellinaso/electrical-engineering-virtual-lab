# SEP no FastSim — estado e próximas etapas

Este registro complementa a [proposta da Região SEP](evlm/PROPOSTA-REGIAO-SEP.md).
A intenção permanece: mesmo unifilar, modos EMT, fasorial estacionário e RMS, e integração
com domínios e scripts existentes. Não confundir motor puro com suporte no editor.

## Lote numérico experimental
- [#580](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/580) — fundação linear já incorporada à main:
  [SEP-PHASOR.md](SEP-PHASOR.md).
- [#583](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/583) — [fluxo equilibrado](SEP-LOAD-FLOW.md).
- [#584](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/584) — [dinâmica RMS clássica](SEP-RMS.md).
- [#585](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/585) — [rede ABC/012 linear e faltas finitas](SEP-THREE-PHASE.md).
- [#586](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/586) — [adaptador puro de região e base SI/pu](SEP-REGION-ADAPTER.md).
- [#587](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/587) — execução do adaptador via AI Connection.
  A ferramenta não torna a região disponível no Canvas nem altera os modelos EMT.

O lote tem 34 testes focados, incluindo dados de case9 e referência polar independente SciPy.
O fluxo é de sequência positiva, as faltas ABC/012 são estacionárias, e o RMS implementa
máquina clássica com cargas equivalentes Z. Nenhuma alegação de validação de grande rede,
dinâmica multifísica ou compatibilidade completa com ferramentas SEP.

[Fluxo ABC/012 desequilibrado](SEP-THREE-PHASE-FLOW.md) — cargas ZIP por fase em Y (neutro aterrado, com impedância ou isolado) e Δ; motor puro, região programável e AI Connection.

Região gráfica, Etapa A: [SEP-REGION-CANVAS.md](SEP-REGION-CANVAS.md) (núcleo puro de modelo, contexto e catálogo).
Bases, unidades e zonas, Etapa B: [SEP-BASES.md](SEP-BASES.md) (núcleo puro, B1).

Fluxo a partir do desenho, Etapas D e E: [SEP-FLOW-CANVAS.md](SEP-FLOW-CANVAS.md) (sequência positiva, ABC e 012, tipo de simulação Ponto de operação).

Dinâmica RMS a partir do desenho, adaptador e interface: [SEP-RMS-CANVAS.md](SEP-RMS-CANVAS.md) (máquina de campo externo, falta por tempo, Tustin implícito ou ode45).

Controladores desenhados fora da região na RMS: [SEP-RMS-CONTROL.md](SEP-RMS-CONTROL.md) (AVR e regulador de velocidade de blocos de sinal).

Curto-circuito a partir do desenho: [SEP-SHORT-CIRCUIT.md](SEP-SHORT-CIRCUIT.md) (ABC e 012, faltas desenhadas e níveis por barra), com a contribuição das [máquinas](SEP-MACHINES.md).

Partida da simulação EMT no ponto de operação: [SEP-EMT-START.md](SEP-EMT-START.md).

Método alternativo para redes radiais: [SEP-RADIAL-SWEEP.md](SEP-RADIAL-SWEEP.md) (varredura para trás e para a frente).

Ramais de uma e duas fases: [SEP-LATERALS.md](SEP-LATERALS.md) (parâmetro `phases`, derivação de fases, EMT, fluxo e curto-circuito).

Rede monofilar com retorno por terra: [SEP-MRT.md](SEP-MRT.md) (linha pelo condutor e pelo solo, tensão dos neutros e perdas no aterramento).

Condutor de neutro na linha: [SEP-NEUTRAL.md](SEP-NEUTRAL.md) (quarto condutor com pinos próprios ou neutro multiaterrado reduzido).

Regulador de tensão por degraus: [SEP-VOLTAGE-REGULATOR.md](SEP-VOLTAGE-REGULATOR.md) (relé com banda, retardos e compensação de queda no fluxo e no tempo).

## Próximas entregas em PRs de escopo independente
1. Contrato regional EVLM e IR: identidade explícita e representação de cada região e zona,
   configuração de análise e unidades, round-trip EVLM/JSON, diagnósticos sem inferência geométrica;
   preservar o `system` global legado e compatibilidade de arquivos.
2. Biblioteca unifilar e Canvas: região nomeada, associação de membros por id,
   edição/undo/redo/recolhimento, propriedades de fontes, linhas, transformadores, cargas e faltas;
   primeira execução do fluxo no FastSim com resultados e bases nas barras, sem duplicar motor.
3. Expor `simulate`/Workspace no EEVL Scripts, com verificação de não convergência e sinais/tempos,
   e modo RMS no editor. Traduzir modelos GD, AVR/governador e proteções usando interfaces comuns,
   inicialização consistente e validação independente (incluindo estados e limites).
4. Transformadores desequilibrados com ligações Δ/Y e neutro/terra reais, curto-circuito de impedância
   zero sem artifício de admitância infinita. Fluxo e dinâmica desequilibrados somente após provas
   de equivalência ABC/012 e cobertura das matrizes completas.
5. EMT a partir do unifilar e conversões temporais explicitadas; inicialização e medição/reconstrução
   unidirecional. Acoplamento bidirecional somente com balanço energético e análise de estabilidade.
6. Escala e refinamento: sistemas de referência maiores, soluções esparsas, fatoração reutilizada,
   comparação com solver independente e critérios de precisão/desempenho estabelecidos.

Cada etapa deve manter os contratos e os testes existentes; nenhuma deve anunciar capacidade
de editor ou de integração que ainda não foi implementada.
