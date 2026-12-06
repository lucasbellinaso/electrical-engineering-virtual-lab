# Validação estendida EEVL / Xyce: componentes e análises

Execução real em 05/12/2026, após o merge da PR #168 (`main` 9ecf1ae), sobre
a branch de validação baseada em `377715e`, com as alterações e os hashes
de fontes desta entrega. Complementa a [campanha linear](xyce-linear.md),
preservada com seus dados originais. Nenhuma suíte GPL foi copiada: as
22 fixtures, referências e adaptadores foram escritos para o EEVL/MIT.
O XyceNF 7.10.0 permanece executável externo, sem redistribuição de binários,
DLLs ou modelos, nem dependência de instalação para o usuário do navegador.

## Cobertura e referências independentes

| Grupo | Casos | Verificações |
|---|---:|---|
| Varredura DC | 4 | fonte V de −2 a 8 V e fonte I de −1 a 2 mA, em ambos os sentidos; divisor e lei de Ohm |
| Zener | 7 | três curvas de −1 a 12 V, três pontos de joelho e um AC de pequenos sinais; bissecção e derivada analítica |
| E/G/F/H | 4 | OP com sinais negativos e inversão isolada do controlador, AC complexo e transiente PWL com carga RC |
| Formas de onda | 4 | quadrada, triangular por fonte I, dente de serra e degraus; conversores reais do editor contra equações por trechos |
| Sondas | 3 | OP com resistor invertido, AC RC e transiente RL; geração real de fontes de 0 V, sinais R/C/L, KVL e não invasividade |

Os testes determinísticos ainda verificam passos DC inválidos, excesso de
pontos, fonte ausente, preservação explícita de índices que não convergiram e
valores NaN, CSV malformado e dados incompletos. Casos inválidos não entram em
medições de desempenho. A validação das sondas usa `buildNetlist`,
`meterValues`, `acSignals` e `tranSignals`, além do caminho real
`runCircuitAnalysis` usado pelo editor. O navegador executa os mesmos módulos.

Referências de fontes dependentes: com tensão de controle $u$, as saídas
do circuito de teste são $v_E=-2u$, $v_F=4\sigma u$, $v_H=-2\sigma u$ e
$i_{Vs}=\sigma u/1000$, onde $\sigma$ inverte somente a orientação da fonte
de medição. A VCCS produz $v_G=-3u$, ou
$v_G(s)=-3u(s)/(1+0,001s)$ quando há capacitor. Em AC, a entrada é
$1,3\angle37^\circ$ V; no transiente, há rampas PWL positivas e negativas.
A resposta RC a cada segmento afim é integrada em forma fechada, sem usar
o integrador do motor como referência. Os testes também verificam KCL
nas saídas das fontes ideais.

Nas ondas, usam-se frequências de 1 kHz, atraso de 200 µs, níveis de −1 a
3 V (ou −1 a 3 mA), bordas finitas e quatro níveis no caso de degraus.
Os parâmetros completos e as equações de referência estão nas fixtures e
metadados arquivados; não há remoção silenciosa de atraso ou bordas.

## Equivalência e diferenças do Zener

O modelo EEVL tem $V_t=0,025852$ V fixo e termo suave de ruptura reversa.
Para o circuito com resistor série de 1 kΩ e diodo entre terra e saída,
a referência por bissecção resolve

$$\frac{V_{in}-v}{R}+I_S\left(e^{-v/(nV_t)}-1\right)
-I_{BV}e^{(v-BV)/(nV_t)}=0.$$

As combinações são `(BV,IBV)=(5,1 V,1 mA)`, `(3,3 V,5 mA)` e
`(6,8 V,0,1 mA)`. No joelho, $V_{in}=BV+R I_{BV}$; no AC, o ganho
incremental é $1/(1+Rg_d)$, com $g_d$ obtido da derivada da equação.
`IS=1e-14 A`, `N=1`, `gmin=0`; Newton EEVL usa `reltol=1e-10`,
`vntol=1e-12 V`, `abstol=1e-15 A`, `maxIter=1000`.

A conversão térmica é explícita. O Xyce usa os valores históricos
$k=1,3806226\times10^{-23}$ e $q=1,6021918\times10^{-19}$ nas
[constantes documentadas do projeto](https://github.com/Xyce/Xyce/blob/master/src/DeviceModelPKG/Core/N_DEV_Const.h).
Definiu-se `TEMP=TNOM=26.85857883682337` °C pela identidade
$T=V_tq/k-273,15$, para obter o mesmo $V_t$. Isso é conversão de contrato,
não ajuste aos resultados. `TNOM=TEMP` evita escalonamento térmico dos
parâmetros nominais. Não é evidência de suporte a temperatura no EEVL.

O modelo por regiões do Xyce não coincide integralmente com o termo suave
EEVL. O [guia oficial](https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf)
(seção do diodo, pp. 215–216) descreve a interpolação da fuga reversa e o
tratamento de BV/IBV. Um diagnóstico separado, com $v_D=-0,1$ V, mediu:

| Corrente de diodo, ânodo → cátodo | Valor |
|---|---:|
| EEVL | −9,7910348071e-15 A |
| Xyce | −9,7677462365e-15 A |

A diferença é aproximadamente 0,238% de uma corrente da ordem de 10 fA.
O diagnóstico não é contado como benchmark de modelos equivalentes, nem
foi ocultado aumentando tolerâncias. As curvas selecionadas têm resistor
finito, parâmetros explícitos e exponenciais dentro do domínio não continuado.
Os erros absolutos tolerados estão nos metadados por sonda; não se afirma
equivalência geral de fuga reversa, temperatura ou modelos de fabricantes.

## Falha encontrada e correção do transiente

Uma sonda ideal de corrente, implementada como fonte de 0 V em série com
um indutor, provocava `timestep-too-small` no RL com uma rampa de entrada.
O circuito sem sonda completava 2 ms; o circuito emitido pelo editor com
sondas parava em **939,6217 µs**, com `reltol=1e-9`, `vntol=abstol=1e-14`
e `trtol=1`. As mesmas netlists, opções, hashes e resultados antes/depois
foram preservados nos diagnósticos.

A correção mantém BE/TR e o estimador de erro, mas resolve o incremento:

$$A\Delta x=b_{novo}-Gx_{antigo}\quad\text{(BE)},$$
$$A\Delta x=b_{novo}+b_{antigo}-2Gx_{antigo}\quad\text{(TR)},$$

com $A=G+C/h$ ou $G+2C/h$, seguido de $x_{novo}=x_{antigo}+\Delta x$.
Isso evita os grandes termos de histórico $Cx/h$ no lado direito. Não houve
mudança de componentes, condições iniciais, tolerâncias ou método físico.
Depois da correção, ambos completam 2 ms; o erro analítico máximo foi
`6,5864e-8 V` e `6,5864e-9 A`. A suíte inclui uma regressão mínima no
solver e testes de invariância das sondas, convergência de ordem e energia.

Limite: a forma incremental pode aumentar rejeições/refatorações perto do
equilíbrio sob tolerâncias muito apertadas. No diagnóstico da baseline,
foram 6 rejeições antes e 556 depois; a execução sondada deixou de falhar.
Isso é um compromisso de robustez observado, não uma promessa de melhoria
universal de desempenho ou eliminação de todos os efeitos de arredondamento.
`VERSION` foi incrementada para 1.1.115; o manifesto offline foi regenerado.

## Campanha e resultados reais

Cinco aquecimentos e 30 amostras por caso/candidato. Node: **1.320 amostras +
220 aquecimentos**, EEVL e Xyce com ordem alternada pelo runner compartilhado.
Edge/Chromium: **660 amostras + 110 aquecimentos**, EEVL contra referências
independentes. Total: **2.310 tentativas válidas, zero falhas** nos 22 casos.
Node 26.13.1, Windows x64, Core Ultra 7 155H; Edge 158.0.4370.61; XyceNF 7.10.0.
Ambientes, revisão-base, diff local e hashes estão nos relatórios.

| Grupo / sonda | Maior diferença EEVL × Xyce na grade comum |
|---|---:|
| Varreduras lineares, tensão | 1,1103e-16 V |
| Zener, tensão | 6,1482e-10 V |
| Zener, corrente | 6,1482e-13 A |
| Dependentes, AC | 3,9969e-15 por componente real/imaginária |
| Dependentes, transiente | 1,8980e-7 V |
| Ondas, tensão | 8,6731e-13 V |
| Sondas RL, tensão / corrente | 6,5102e-8 V / 6,5102e-9 A |

Cada motor deve satisfazer sua referência independente, com critério
$|e|\le a_j+r|x_{ref}|$. Tolerâncias absolutas são por sonda, em V ou A;
relativas, grades, resíduos e contagem de pontos estão em cada fixture e
nos dados arquivados. KCL/resíduo são medidos somente onde expostos pelos
adaptadores; `null` significa não medido. Não se agregam unidades para inferir
precisão física.

Nos transientes desta campanha, a saída Xyce usa `OUTPUTTIMEPOINTS`: esses
pontos são breakpoints de integração, não interpolação. O EEVL também pousa
nos tempos comuns. `INITIAL_INTERVAL` sozinho havia produzido primeiro
instante deslocado em alguns casos; a grade não foi afrouxada para aceitá-lo.
O passo-semente Xyce e o passo máximo estão explícitos em cada netlist.

Não há ranking de solvers: EEVL é medido em processo; Xyce inclui criação de
processo, arquivos e CSV, com controladores internos e trabalhos distintos.
Não foram isoladas as fases internas do Xyce nem medida memória.

[Tabelas de erros e mediana/p95](benchmarks/xyce-extended/results.md),
[manifesto e hashes](benchmarks/xyce-extended/manifest.json),
[tentativas Node](benchmarks/xyce-extended/node.json.gz),
[tentativas do navegador](benchmarks/xyce-extended/browser.json.gz),
[netlists e sinais](benchmarks/xyce-extended/waveforms.json.gz),
[diagnósticos da sonda e fuga reversa](benchmarks/xyce-extended/diagnostics.json.gz).
Dados JSON UTF-8 comprimidos com gzip; nenhum arquivo histórico foi sobrescrito.

## Reprodução e limites

```powershell
$env:XYCE = 'C:/caminho/para/Xyce.exe'
$env:WARMUPS = '5'
$env:SAMPLES = '30'
node scripts/benchmarks/run-xyce-linear.mjs artifacts/xyce-extended --extended
$env:CHROME = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node scripts/benchmarks/check-browser.mjs artifacts/xyce-extended-browser --xyce-extended
node scripts/benchmarks/diagnose-xyce.mjs artifacts/xyce-extended
node scripts/benchmarks/archive-xyce-linear.mjs artifacts/xyce-extended artifacts/xyce-extended-browser artifacts/xyce-new-archive --extended
node --test tests/xyce-extended*.test.mjs tests/linear-transient.test.mjs
npm.cmd test
```

O runner também aceita 0/1 para smoke; isso não substitui a campanha 5/30.
O diagnóstico lê o solver antigo do commit `9ecf1ae` sem alterar a branch e
reendereça somente seus imports para um snapshot de desenvolvimento ignorado.
O arquivador compartilhado aceita `--extended`, exige IDs, candidatos,
contagens e hashes de netlists correspondentes, e inclui os diagnósticos
reais de `artifacts/xyce-extended/diagnostics.json`. Uma nova reprodução
deve usar destino separado para preservar os arquivos históricos.

Cobertura numérica não equivale a inspeção visual de todos os símbolos e
gráficos do editor. Não foram validados externamente MOSFET/BJT completos,
Zener com capacitâncias em transiente, modelos de fabricantes, temperatura
variável, subcircuitos, ruído ou hardware físico. Os testes determinísticos
não exigem instalar Xyce. `npm.cmd test`: **5.836 aprovados, zero falhas,
2 ignorados e 12 TODO existentes**, total de 5.850 testes, com Node 26.13.1
e npm 11.20.0. O conjunto direcionado teve 69 testes aprovados. Os sete
casos lineares anteriores também passaram novamente no navegador.

## Correção de portabilidade do CI e atualização para a PR #170

A execução inicial acima ocorreu em Node 26/Windows. O CI da PR #169
identificou duas falhas em Node 22.23.5/Linux: a correção incremental ainda
permitia colapso do passo em um RL sondado. O problema foi reproduzido em
Node 22.23.5/Windows, sem alterar as netlists ou tolerâncias; portanto não
era uma falha exclusiva de Linux nem apenas um teste de grade.

O controle de erro foi corrigido: DD2/DD3 são calculadas nas tensões
diferenciais dos capacitores e correntes dos indutores. As estampas físicas
formam $C\delta$, e a solução $(G+\alpha C)e=\alpha C\delta$ propaga essa
estimativa às saídas algébricas. A norma preserva tanto o erro bruto dos
estados quanto os erros projetados das tensões nodais e estados físicos.
Assim, não se amplifica temporalmente ruído em nós redundantes, não se
perde o controle de saídas de alto ganho e capacitores alimentados por
fonte ideal continuam controlados. O reinício por passo duplo BE já compara
soluções MNA completas e usa sua norma diretamente, sem segunda projeção.

Isso muda explicitamente a aplicação do estimador local; BE/TR, condições
iniciais e tolerâncias nominais permanecem. Há uma solução triangular
adicional por estimativa DD, reutilizando os mesmos fatores. Três regressões
adicionais verificam capacitor flutuante sob modo comum variável, saída
algébrica com ganho 100000 e corrente de capacitor com tensão prescrita.
Os testes de ordem, energia, RL e sondas continuam ativos.

A branch também incorporou a `main` **111bf38**, merge da PR #170, sem
conflitos. As novidades do editor são preservadas; a comparação externa
continua restrita aos casos declarados, sem nova alegação sobre ruído aleatório.
Os relatórios 5/30 anteriores permanecem históricos, ligados aos seus hashes:
seus tempos não são medições da nova versão do controlador de erro.

[Revalidação separada do CI](benchmarks/xyce-extended/recheck-ci-node22.json.gz):
Node 22.23.5/npm 10.9.9, **5.840 aprovados, zero falhas, 2 ignorados e 12 TODO**
(5.854 testes); 22 casos externos como smoke 0/1, mais 22 casos no navegador
com 5/30. Os 44 resultados Node e as 770 tentativas do navegador passaram.
O arquivo preserva fontes atuais, diagnóstico antes/depois e ambientes.
Para reproduzir o diagnóstico contra o primeiro head da PR, passe `c2cc24b`
como segundo argumento de `diagnose-xyce.mjs`, após o diretório de saída.
