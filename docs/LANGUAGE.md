# Linguagem de modelagem — proposta

**Estado: proposta conceitual, não executável.** Este documento trata de formatos de
projeto, netlists e integração futura entre modelos e simulações. Não descreve a
linguagem matemática que já executa na página experimental do EEVL Scripts. Consulte
[gramática implementada](SCRIPT-GRAMMAR.md), [runtime e funções](SCRIPT-RUNTIME.md) e
[execução, editor e limites](SCRIPT-EXECUTION.md). O EEVL Scripts é um subconjunto próprio;
não oferece compatibilidade completa com MATLAB/Octave.

## Implementações existentes relacionadas

- O simulador rápido tem um front-end textual experimental `model … end` (netlist, parâmetros, scripts) que compila para o JSON do motor, sem equações acausais:
  [FAST-SIM-TEXT.md](FAST-SIM-TEXT.md).

- A [fundação linear externa](LINEAR-SPICE.md) aceita um subconjunto numérico
  de cartas SPICE R/C/L/V/I e resolve DC com G/C/b. Esse parser limitado não
  implementa as seções de linguagem/modelagem propostas neste documento.

- O EEVL Scripts experimental analisa scripts com lexer/parser/AST, traduz AST
  validada para JavaScript controlado e executa no Worker; possui Run/Fast Run,
  depuração, Function Registry, figuras e gerenciamento de arquivos. Seus contratos,
  sintaxe, funções e pendências estão nos documentos acima.
- O núcleo matemático compartilhado está descrito em [API.md](API.md). Entre outros
  recursos, inclui solvers ODE45/ODE23; a existência desses integradores não implica
  detecção genérica de eventos, simulação híbrida ou execução de diagramas/netlists.
- Parsers em aplicativos legados, como os campos polinomiais do SISO, permanecem
  específicos aos seus contratos.

## Proposta atualizada

A proposta de modelagem e netlists foi atualizada em [MODELING-LANGUAGE.md](MODELING-LANGUAGE.md) e
[NETLIST-GENERALIZADA.md](NETLIST-GENERALIZADA.md), que indicam o que já existe e o que segue futuro. A primeira implementação
de um front-end textual `model … end` foi integrada à `main` pela
[PR #190](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/190), no simulador rápido. A implementação é experimental e
não oferece uma linguagem geral de modelos acausais.

## Escopo ainda proposto

A organização em seções `INITIAL_SCRIPT`, `NETLIST` e `ANALYSIS_SCRIPT`, a instanciação
de componentes por conexões nomeadas e a associação entre scripts, modelos e projetos
são apenas ideias para um contrato futuro. Nenhuma dessas seções ou sintaxe de netlist
é aceita pelo EEVL Scripts. Estas ideias são históricas; ver a proposta atualizada acima.

O objetivo de uma proposta futura é permitir que modelos reutilizáveis descrevam
parâmetros, portas, estados e unidades e sejam conectados em simulações. Ainda é preciso
definir representação, tipos de portas, dimensões, referenciais, eventos, persistência,
versões e migrações. Não há contrato universal de modelos nem motor genérico de blocos.

Uma arquitetura futura poderá distinguir scripts de inicialização, configuração/análise
e comportamento de componentes durante o tempo simulado. A ordem de eventos, causalidade,
condições iniciais, acoplamento e semântica de estado precisam ser especificados e
validados com consumidores reais. Nenhuma sintaxe, exemplo de controlador PI ou netlist
neste escopo deve ser tratado como recurso implementado.

## Limites e validação

Compatibilidade MATLAB/Octave deve ser descrita por recurso, versão, testes e diferenças;
não se deve prometer compatibilidade total. Solvers específicos e modelos MNA não
estabelecem suporte universal a DAE. Uma proposta deve definir segurança, limites de
recursos, erros, unidades e comportamento numérico, apoiada por testes analíticos e
referências independentes. Consulte [ROADMAP.md](../ROADMAP.md) para o planejamento
incremental e [VALIDATION.md](VALIDATION.md) para critérios de evidência.
