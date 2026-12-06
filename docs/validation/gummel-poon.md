# Validação do subconjunto Gummel–Poon DC

Execução real em 05/12/2026, na branch `feat/gummel-poon-dc`, baseada na
`main` `c5df05ab44aee106fbc1817ea712b4f6c76bfe09`. Os hashes das fontes
efetivamente medidas estão no [manifesto](benchmarks/xyce-gummel-poon/manifest.json),
normalizados como UTF-8/LF para reprodução entre plataformas. Os resultados
incluem alterações locais sobre essa base; o identificador da base sozinho
não identifica a implementação medida.

A implementação estende o BJT nativo MIT, reutilizando as junções, o parser,
o Newton/MNA e a infraestrutura de benchmarks. As nove netlists e referências
são próprias. Nenhum código de modelo do Xyce nem suíte GPL foi incorporado.
O Xyce é uma ferramenta externa de desenvolvimento, sem redistribuição de
binários, DLLs ou modelos e sem dependência de execução no navegador.
Ver [equações e limites](../GUMMEL-POON.md) e [auditoria de reuso](../REUSE-AUDIT.md).

## Cobertura e equivalência

| Grupo | Casos | Pontos por execução | Referência |
|---|---:|---:|---|
| OP NPN/PNP e limite Ebers–Moll | 3 | 3 | correntes em forma fechada e espelhamento |
| Early direto/reverso | 2 | 42 | VAF ou VAR isolado |
| Alta injeção direta/reversa | 2 | 26 | IKF ou IKR isolado |
| Saturação com os quatro efeitos | 1 | 12 | correntes terminais e KCL |
| OP com resistor de coletor | 1 | 1 | bissecção independente da reta de carga |

São 84 pontos, incluindo uma varredura descendente. A referência analítica
usa `Math.expm1` e bissecção, sem chamar o avaliador BJT ou o Newton do runtime.
O Xyce fornece uma implementação externa das mesmas equações;
isto não constitui validação experimental de transistores físicos.

O contrato comum fixa `GMIN=0`, `NF=NR=1`, `NKF=0.5`, fugas `ISE=ISC=0`,
resistências internas nulas e cargas/tempos de trânsito nulos. No Xyce,
`TEMP=TNOM=26.85857883682337` °C corresponde algebricamente ao `Vt=0.025852 V`
fixo do EEVL, reutilizando a [conversão térmica documentada](xyce-extended.md#equivalência-e-diferenças-do-zener).
Não houve ajuste aos resultados nem comparação de dependência térmica.

Newton EEVL: `reltol=1e-10`, `vntol=1e-12 V`, `abstol=1e-15 A`,
`maxIter=1000`. Xyce: `RELTOL=1e-10`, `ABSTOL=1e-15`. Cada canal deve atender
`erro <= atol + 1e-8*abs(referência)`, com `atol=1e-10 V` ou `1e-12 A`.
O erro normalizado divide o erro pelo respectivo limite e deve ser até 1;
KCL e resíduo devem ser até `1e-11 A`. Grades, sinais, parâmetros e unidades
constam dos metadados arquivados. Todos os pontos desta campanha estão no
domínio de carga válido e na faixa exponencial ordinária.

## Resultados reais

Cinco aquecimentos e 30 amostras por caso/candidato: Node executou EEVL e
Xyce (540 amostras + 90 aquecimentos); Edge executou EEVL (270 + 45).
**810 amostras e 135 aquecimentos válidos, sem falhas**. O Xyce não foi
executado dentro do navegador. Máximos observados:

| Métrica | Resultado |
|---|---:|
| Diferença EEVL/Xyce em tensão | 4,050094 × 10⁻¹³ V |
| Diferença EEVL/Xyce em corrente | 5,397158 × 10⁻¹⁶ A |
| Erro normalizado EEVL (Node e Edge) | 4,992981 × 10⁻⁵ |
| Erro normalizado Xyce | 7,960666 × 10⁻⁸ |
| KCL máximo EEVL | 5,468716 × 10⁻¹⁶ A |
| KCL máximo Xyce | 2,168404 × 10⁻¹⁹ A |

Os máximos de diferença entre motores ocorreram no OP com carga. As
[tabelas por caso](benchmarks/xyce-gummel-poon/results.md) registram mediana
e p95 nearest-rank. As medianas variaram de 0,4645 a 5,1148 ms no EEVL/Node,
23,7135 a 29,5154 ms no Xyce e 0,3025 a 3,3050 ms no EEVL/Edge.
EEVL mede parse/montagem/solução em memória; Xyce inclui lançamento de processo,
I/O e CSV. Esses tempos não permitem classificar a velocidade dos solvers.
Desempenho é variável; CI deve exigir correção, sem impor esses tempos como limite.

Ambiente: Windows 10.0.26300 x64, Intel Core Ultra 7 155H, Node 22.23.5
(V8 12.4.254.21-node.57), Edge 158.0.4370.61 e XyceNF Release 7.10.0.
SHA-256 do executável externo Xyce:
`e1f572cd2406bc04b8fbbddba85931346e6ab2b5f0750563848fcabecb10dfe1`.
Os ambientes completos e todas as tentativas estão nos arquivos compactados.

## Regressão e interface

`npm.cmd test` passou no Node 22.23.5: 5.887 testes, 5.873 aprovados,
zero falhas, dois ignorados e 12 TODOs preexistentes. A cobertura adicionada
verifica Jacobiana por diferenças centrais, conservação de corrente, Early,
queda de ganho, NPN/PNP, parâmetros/domínios inválidos, seleção explícita com
efeitos zerados, recusa de GP em AC/transiente/cargas e preservação do Ebers–Moll.
Um circuito com baixo VAF verifica a limitação do Newton contra bissecção,
nas duas polaridades e com/sem source stepping, com KCL abaixo de `1e-13 A`.
A regressão posterior dos modos do comparador preserva as sete fixtures
lineares e 22 estendidas, seleciona as nove GP e rejeita modos desconhecidos.
Após essa inclusão, 25 testes direcionados passaram no Node 22.23.5 e
43 no Node 26.13.1. A verificação estática final passou com 631 scripts JS,
170 arquivos JSON, 743 links locais e 20 entradas do catálogo.

O teste real de Edge do seletor confirma o mesmo `<select>` e estrutura do
inspetor da fonte de tensão, teclado Home/End, mudança de campos antes de
Aplicar, gravação e reabertura pelo aplicativo e retenção dos valores inativos.
Os smokes existentes de polarização NPN/PNP e varredura DC também passaram.
O seletor e a mensagem de análise não suportada estão em pt-BR, en e es.

Foi avaliada a integração com AI Connection: este incremento reutiliza o
contrato de análise do editor e não acrescenta uma ferramenta especializada
independente. O catálogo AI permanece com seus contratos atuais.

## Reprodução e dados preservados

Com Node >=22 e os executáveis externos acessíveis, em PowerShell:

```powershell
$env:XYCE = 'C:\caminho\Xyce.exe'
$env:CHROME = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node scripts/benchmarks/run-xyce-linear.mjs artifacts/xyce-gummel-poon --gummel-poon
node scripts/benchmarks/check-browser.mjs artifacts/xyce-gummel-poon-browser --xyce-gummel-poon
node scripts/benchmarks/archive-xyce-linear.mjs artifacts/xyce-gummel-poon artifacts/xyce-gummel-poon-browser --gummel-poon
node scripts/check-circuit-editor-browser.mjs '--only=BJT model selector'
npm.cmd test
```

O arquivo `node.json.gz` preserva 630 tentativas e `browser.json.gz`, 315;
`waveforms.json.gz` contém as 18 netlists e as saídas dos dois motores nos
84 pontos. O manifesto registra quatro hashes de artefatos e 31 de fontes.
A auditoria da campanha verificou esses hashes, os hashes das netlists e
reavaliou as saídas arquivadas contra as referências independentes. Uma
segunda geração do arquivo reproduziu os cinco arquivos byte a byte.
As campanhas lineares e estendidas anteriores foram preservadas.

O escopo não inclui GP AC/transiente, parasitas completos, temperatura variável,
área/substrato, compatibilidade SPICE integral ou medições físicas.
