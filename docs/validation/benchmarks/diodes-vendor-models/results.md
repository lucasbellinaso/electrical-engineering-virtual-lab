# Modelos de fornecedores: Diodes × EEVL × Xyce

Execuções locais em 06/12/2026 com Node v26.13.1 e XyceNF 7.10.0. Os modelos
originais e os decks temporários ficaram fora do repositório. Os modelos da
[Diodes](https://www.diodes.com/design/tools/spice-models) são fornecidos sob
os termos e avisos do próprio fornecedor, não como MIT; nenhum arquivo de
modelo foi copiado para esta branch. A página da [NI](https://www.ni.com/en/shop/electronic-test-instrumentation/application-software-for-electronic-test-and-instrumentation-category/what-is-multisim/spice-simulation-fundamentals/spice-simulation-models.html)
é material explicativo sobre modelos SPICE, não um catálogo de downloads.

O índice de similaridade é `100 × (1 − RMSE/RMS_Xyce)`, calculado nos instantes
de saída do Xyce dentro do intervalo temporal comum. Os valores resumem apenas
os sinais e configurações desta tabela; não são pontos da forma de onda nem
garantia de compatibilidade geral.

| Tipo de teste | Modelo/caso | Sinais de saída | Similaridade EEVL/Xyce |
|---|---|---|---:|
| Transiente — diodo de comutação | 1N4148W | V(OUT) | 99,7700% |
| Transiente — retificador | 1N4007G | V(OUT) | 99,4804% |
| Transiente — retificador em subcircuito | S1MSWFQ | V(OUT) | 99,6195% |
| Transiente — Zener em subcircuito | AZ23C10 | V(OUT) | 99,9326% |
| Transiente — Schottky | BAT54S, BAT54A | V(OUT) | 99,8261% cada |
| Transiente — Schottky com recombinação | BAT54 | V(OUT) | 99,7766% |
| Transiente — BJT Gummel–Poon | 2DD2652 | V(C), V(B), V(IN) | 100,0000%; 99,9744%; 99,9999% |
| Transiente — referência shunt em subcircuito | AS431 | V(K), V(REF) | 99,9998%; 99,9998% |
| Transiente — regulador ajustável com VSWITCH | AP2127 | V(VCC), V(OUT), V(FB) | 99,999999%; 99,997160%; 99,997160% |
| Transiente — driver linear de LED com BJT GP | AL5802 | V(OUT), V(FB), V(REXT) | 99,999998%; 99,953028%; 99,991257% |
| Transiente — amp-op CMOS, distribuição LTspice | Diodes AS2333 | V(INP), V(NMIN), V(OUT) | 100,0000%; 99,9864%; 99,9952% |
| Transiente — amp-op CMOS, distribuição PSpice | Diodes AS2333 | V(INP), V(NMIN), V(OUT) | 100,0000%; 99,9864%; 99,9952% |

Todas as treze execuções convergiram em EEVL e Xyce. Xyce não relatou falhas de
convergência não linear. Cada comparação interpolou a solução EEVL nos tempos
de saída Xyce; sinais de entrada coincidiram dentro do erro de arredondamento
dos arquivos. AS2333 teve 37 instantes comuns por distribuição; o caso AS431
usou 48, o 2DD2652 usou 117 e os demais tiveram entre 266 e 477. O número difere
do total de passos aceitos pelo EEVL, que usa passo adaptativo próprio.

## Recursos exercitados

- `RS` de diodo é implementado como resistor explícito entre terminal externo
  e junção intrínseca. `CJO`, `TT` e `FC` permanecem na junção. As verificações
  analíticas cobrem DC, AC e transiente, inclusive equivalência a resistor
  externo em ambas as integrações (BE e trapézio).
- `ISR/NR` adicionam a corrente e a condutância de recombinação. `IKF` é
  reconhecido como parâmetro de nível 2, mas não aplicado no nível 1; Xyce
  também seleciona nível 1 por padrão para o modelo BAT54. `XTI/EG` são aceitos
  como metadados porque o simulador mantém temperatura fixa.
- Área de instância de diodo e BJT é aplicada por cópia de parâmetros, sem
  alterar o `.model` compartilhado. Testes próprios comparam área 2 a dois
  dispositivos de área 1 em paralelo em DC/transiente.
- O AS431 usa GP, capacitores, área 5 em um BJT e `.nodeset R3_N 1` dentro do
  subcircuito. O expansor mapeia o nó privado por instância e transforma a dica
  em `.nodeset V(X1_R3_N)=1`. Essa dica apenas inicia o Newton; Xyce usa
  procedimento de inicialização próprio, então a comparação valida o circuito
  executado, não a identidade do método de inicialização.
- O modelo BAT54 foi testado no Xyce a partir de uma cópia externa com apenas
  a indentação inicial removida para compatibilidade do leitor de netlists.
  O conteúdo do modelo não foi alterado. EEVL também recebeu o arquivo original
  sem essa normalização.
- AP2127 exercita `RS/RD` de MOSFET, junções de corpo por `IS`, modelos `RES`
  com `TC1/TC2/TNOM`, e `VSWITCH` com a curva suave cúbica do Xyce. Similaridade
  da saída foi 99,9972% em 92 instantes comuns; o deck e o hash do arquivo estão
  na pasta de validação externa.
- AL5802 exercita `.SIMULATOR DEFAULT`, GP em subcircuito e `TC1` do resistor
  (temperatura nominal padrão de 27 °C). A comparação teve 116 instantes comuns;
  como o deck usa uma polarização estacionária no intervalo observado, o caso
  confirma convergência e ponto de operação, não valida resposta a variação de
  temperatura nem uma transição de carga do driver.
- Os dois pacotes fornecidos para AS2333 contêm dialetos de uma mesma macro de
  amp-op. XyceNF 7.10.0 concluiu DCOP e 38 passos transitórios sem falhas de
  convergência. O deck usa alimentação de 5 V, entrada de 2,4–2,6 V, ganho 2 e
  carga de 100 kΩ // 1 nF. Em 37 instantes comuns, a similaridade foi 99,9864%
  em V(NMIN) e 99,9952% em V(OUT); o erro máximo da saída foi 1,038 mV. EEVL
  precisou de source stepping no ponto DC. Os avisos de Xyce informaram que
  `T_ABS` é ignorado; o modelo fixa `TCE=0`, e o EEVL aceita esse caso sem
  afirmar simulação de temperatura. Os índices coincidem nos dois dialetos.
  Os `.LIB` originais permanecem fora do Git conforme os termos do fornecedor.

## Cobertura pendente

Esta campanha valida exemplos representativos encontrados no catálogo, não
todos os modelos publicados nele. Permanecem fora da cobertura desta campanha:

- 2N7002: MOSFET `LEVEL=3`, que requer equações próprias e não pode ser
  aproximado pelo modelo MOS nível 1 já existente.
- AL3353: o dialeto de expressões comportamentais foi implementado e validado
  com AS2333, mas o modelo AL3353 ainda não foi executado no EEVL/Xyce.
- AS2333: o relatório valida uma topologia e um conjunto de alimentação/entrada
  nos dois dialetos. Não cobre outras tensões, carga, temperatura, AC ou toda a
  faixa de funcionamento do amp-op.
- AL5802: análise com temperatura diferente da nominal, ainda não suportada.
- Modelos criptografados, como AL5809, não foram decifrados nem executados.

Temperatura variável, ruído e modelos de diodo LEVEL=2/200/2002 também não
fazem parte das análises do EEVL. A aceitação de um arquivo por um leitor não
significa que todos os seus regimes ou análises estejam implementados.

## Reprodução

Use o Xyce disponível localmente e os downloads originais do fornecedor na
pasta de validação externa; as URLs e hashes foram registrados pelo comparador.
Por exemplo:

```powershell
node scripts/compare-xyce-transient.mjs <deck.cir> <xyce.saída.prn> --include <modelo-original>
```

O argumento `--include` monta o modelo somente em memória para o EEVL e emite
seu SHA-256. O relatório não inclui as formas de onda nem os parâmetros
proprietários ponto a ponto.
