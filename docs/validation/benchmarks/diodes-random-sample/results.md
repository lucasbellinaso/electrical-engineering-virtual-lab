# Amostra de modelos Diodes Inc.

Ensaio de compatibilidade do parser e do ponto de operação DC em 07/12/2026.
Não é validação de precisão contra medições, datasheet ou outro simulador. Os
arquivos originais foram baixados da [biblioteca SPICE oficial da Diodes](https://www.diodes.com/design/tools/spice-models)
para a pasta local do usuário `Scripts ELV/Modelos Spice`; não foram copiados
para este repositório.

## Arquivos e proveniência

| Arquivo local | Modelo/categoria | SHA-256 | Fonte |
|---|---|---|---|
| `diodes-1N5819.spice.txt` | Schottky | `A14683EDCBB18774AC8EF5C87CB4AF57D1123B465A6AA4971FB43801BA9D7D9E` | [1N5819](https://www.diodes.com/spice/download/238/1N5819.spice.txt) |
| `diodes-1SMB5928B.spice.txt` | Zener | `D31BFD4E53F49536C8A804F0B109CDEDFBF88BB81ED23E75861783CEDBB12F8D` | [1SMB5928B](https://www.diodes.com/spice/download/1095/1SMB5928B.spice.txt) |
| `diodes-2DA1201YQ.spice.txt` | BJT PNP | `1340224644B2CFBCA3BCFD80B848BBE6F45B65CB12CFE42CE73F7C0B026819C5` | [2DA1201YQ](https://www.diodes.com/spice/download/4328/2DA1201YQ.spice.txt) |
| `diodes-2N7002.spice.txt` | MOSFET canal N | `CA0FA03B0FF97DA1BA91235CF8882FF82A1FE936DFA91D384AE168EC2A35F241` | [2N7002](https://www.diodes.com/spice/download/1941/2N7002.spice.txt) |
| `diodes-3.0SMCJ14AQ.spice.txt` | TVS | `9DC2B04779620FFE0EA27F8DFDB7A5F2CF44DE31C155B9FA9AE2088BBD91DD12` | [3.0SMCJ14AQ](https://www.diodes.com/spice/download/4954/3.0SMCJ14AQ.spice.txt) |
| `diodes-ABS10A.spice.txt` | Retificador em ponte (modelo de um elemento) | `9013B15A0FAA9EF308B7AA812D8F715752B4ACF4816D7DFB8C3B9B46B0BC5CAB` | [ABS10A](https://www.diodes.com/spice/download/3848/ABS10A.spice.txt) |
| `diodes-ACX114EUQ.spice.txt` | Par pré-polarizado NPN+PNP | `A2910C866664D189870C81A151A152BF7F086019B19C2426B51B365123E193B5` | [ACX114EUQ](https://www.diodes.com/spice/download/5724/ACX114EUQ.spice.txt) |

Os modelos são fornecidos pela Diodes “as is” e trazem restrições próprias de
uso/cópia no cabeçalho. Permanecem fora do Git. O ensaio foi local e para
compatibilidade; esta mudança não redistribui os arquivos.

## Resultado

Ambiente: Windows, Node.js 26.13.1, `runCircuitAnalysis({kind:'op'})`, base
`99f45cf` com alterações locais. Cada modelo foi embutido sem editar o arquivo
e conectado a um circuito mínimo com fontes e resistores; foi usado o nome real
de modelo declarado no arquivo. Resultado é apenas convergência de ponto DC.

| Modelo | Resultado | Diagnóstico |
|---|---|---|
| 1N5819 | Convergiu, 6 iterações | Cartão de diodo nível 1 compatível. |
| 1SMB5928B | Convergiu, 4 iterações | O arquivo chamado 1SMB5928B declara `.MODEL 1SMB5929B`; foi testado com esse nome do próprio arquivo. Usa `NBV`, agora suportado. `TRS1` é preservado como metadado; temperatura variável não é simulada. |
| 2DA1201YQ | Rejeitado | Usa `QUASIMOD=1`, `RCO`, `GAMMA` e parâmetros correlatos de quase saturação/temperatura BJT; a física ainda não está implementada. |
| 2N7002 | Rejeitado | Subcircuito contém `.MODEL NMOS LEVEL=3`; o EEVL implementa MOSFET nível 1. |
| 3.0SMCJ14AQ | Convergiu, 4 iterações | Subcircuito de TVS baseado em diodo nível 1 compatível em DC. |
| ABS10A | Rejeitado como publicado | O arquivo contém a linha de prosa `Rectifier -- for one element` sem marcador de comentário, que o parser trata como cartão inválido. O arquivo também é apenas um elemento do retificador, não uma ponte completa. |
| ACX114EUQ | Rejeitado | Usa `VO`, `QUASIMOD=1`, `RCO`, `GAMMA` e coeficientes de temperatura no modelo BJT; a quase saturação não está implementada. |

## Comparação transitória com Xyce

Executada depois da varredura inicial com XyceNF 7.10.0 serial para Windows,
obtido da distribuição oficial e instalado somente em uma pasta temporária.
O fornecedor informa que esses executáveis XyceNF incluem modelos proprietários;
binário, decks com modelos e dados brutos não foram adicionados ao repositório.
Netlists usaram o modelo original do fabricante sem alterações e o mesmo circuito
externo nos dois simuladores. Análise: `PULSE(0, Vp, 1 us, 100 ns, 100 ns,
8 us, 20 us)`, transiente até 100 us. As curvas foram interpoladas linearmente
em 1001 instantes comuns espaçados por 100 ns. Erros são EEVL − Xyce; RMSE e erro
máximo são sobre `V(out)` na grade comum.

| Caso | Circuito externo | Pontos adaptativos (Xyce / EEVL) | Pico Xyce / EEVL | Δ pico | RMSE | Erro máx. | NRMSE¹ |
|---|---|---:|---:|---:|---:|---:|---:|
| Retificador 1N5819 | R série 100 Ω, C 10 nF, carga 1 kΩ, pulso 10 V | 291 / 1079 | 0,548511 / 0,548119 V | −0,392 mV | 0,667 mV | 1,751 mV | 0,122 % |
| Zener 1SMB5929B (arquivo 1SMB5928B) | R série 1 kΩ, C 1 nF, carga 100 kΩ, pulso 20 V | 831 / 1942 | 14,59861 / 14,59739 V | −1,215 mV | 24,653 mV | 119,126 mV | 0,169 % |
| TVS 3.0SMCJ14AQ | R série 100 Ω, C 10 nF, carga 10 kΩ, pulso 30 V | 794 / 2135 | 16,58870 / 16,38054 V | −208,160 mV | 123,523 mV | 208,164 mV | 0,745 % |

¹ RMSE dividido pela excursão pico-a-pico da curva Xyce. Pontos diferentes
refletem controle adaptativo de passo distinto; a métrica compara as curvas
interpoladas, não exige alinhamento dos pontos internos dos solvers. Nos três
casos os dois simuladores concluíram o transiente.

O retificador e o zener ficaram próximos na escala de suas excursões. O TVS
mostrou diferença sistemática de cerca de 0,21 V no patamar de avalanche. O
arquivo TVS não especifica `NBV`; o EEVL aplica o padrão PSpice `NBV=1`, enquanto
o Xyce 7.10 calcula o breakdown do diodo nível 1 com `N·Vth` e ajusta `BV_eff` /
`IBV_eff` para continuidade, conforme a [equação de diodo nível 1 do guia Xyce](https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf#page=215).
Uma sensibilidade EEVL com `NBV=1.565` (N informado pelo modelo) reduziu o erro
do patamar para cerca de 41 mV, mas não o eliminou porque a formulação de
breakdown efetivo do Xyce difere do termo direto do EEVL. Essa comparação aponta
uma diferença de convenção/modelo, não prova qual curva corresponde melhor à
peça física. Os valores exatos de `NBV` e a formulação do EEVL permanecem
documentados em [NONLINEAR-DC.md](../../../NONLINEAR-DC.md).

O relatório não inclui comparação AC nem validação contra medições/datasheet.

## Extensão implementada

O manual de referência PSpice define `NBV` como fator de idealidade de ruptura
reversa e usa `NBV·Vt` no expoente da corrente de breakdown ([manual, modelo de diodo](https://rincon-mora.gatech.edu/spice/pspice.pdf#page=133)).
No EEVL, `NBV` agora escala a corrente e a condutância do ramo de breakdown, participa do
limitador de Newton e tem padrão `1`. `TRS1` é retido para inspeção; com a
temperatura do simulador fixa em 27 °C, seu efeito térmico não é aplicado.
Testes sintéticos cobrem a equação, derivada, validação, parser e ponto DC sem
copiar o modelo comercial ao repositório. Isso não torna os demais parâmetros
PSpice ignorados ou modelos de nível 3 compatíveis.

## Novas famílias de diodos

Em 07/12/2026 foram escolhidos quatro arquivos de categorias distintas do
catálogo oficial: retificador padrão, diodo de chaveamento de pequeno sinal,
retificador ultrarrápido e Super Barrier Rectifier (SBR). A Diodes descreve SBR
como uma tecnologia retificadora própria; o modelo publicado, porém, é um cartão
`.MODEL ... D` nível 1. Os quatro arquivos permaneceram na pasta local do
usuário e não foram copiados para o repositório.

| Arquivo local | Categoria | Modelo declarado | SHA-256 | Fonte |
|---|---|---|---|---|
| `diodes-1N4001G.spice.txt` | Retificador padrão | `DI_1N4001G` | `9558D4B3461A77C57733DF59B7E021507A98DD217FC9929B1D381BD75089D7FF` | [arquivo oficial](https://www.diodes.com/spice/download/395/1N4001G.spice.txt) |
| `diodes-1N4148W.spice.txt` | Chaveamento de pequeno sinal | `1N4148W` | `EAC112AB3B235EB9F54916F7F9D793BA15091A1FB6988E4EEF5652AAD393437A` | [arquivo oficial](https://www.diodes.com/spice/download/1589/1N4148W.spice.txt) |
| `diodes-S1G.spice.txt` | Retificador ultrarrápido | `S1G-13-F` | `BE0C095DF5774F6244BF93977214909F479EE55261DB7435135F4526E8CE16C7` | [arquivo oficial](https://www.diodes.com/spice/download/360/S1G.spice.txt) |
| `diodes-SBR2A30P1.spice.txt` | Super Barrier Rectifier (SBR) | `DI_SBR2A30P1` | `836D10D4AEF8F46115C83069AEB840BDCDF87CFC0D65167B9167C18CD4863658` | [arquivo oficial](https://www.diodes.com/spice/download/296/SBR2A30P1.spice.txt) |

Foram executados ponto de operação e transiente no EEVL para cada cartão. O
circuito DC usou fonte de 5 V, resistor série de 1 kΩ e diodo ao terra; o
transiente usou `PULSE(0 5 1 us 10 ns 10 ns 8 us 20 us)`, resistor de 100 Ω,
capacitor de 10 nF e duração de 100 us. Todos os oito ensaios convergiram, sem
erro de parser ou parâmetros de modelo não reconhecidos. Iterações Newton DC:
5 (1N4001G), 5 (1N4148W), 6 (S1G) e 6 (SBR2A30P1). Contagens de pontos
transientes EEVL: 1075, 1090, 1080 e 1100, respectivamente.

Como verificação independente do novo tipo SBR, o mesmo ensaio transiente foi
executado com XyceNF 7.10.0 serial para Windows, usando o arquivo original sem
alteração. Em 1703 instantes comuns, `V(out)` teve RMSE de 3,719 mV, erro máximo
de 22,316 mV, similaridade RMS de 94,974% e correlação de 0,99838; EEVL e Xyce
concluíram a simulação. Essas métricas caracterizam apenas este circuito
sintético e não atestam precisão física do modelo nem equivalência universal
entre solvers. Os outros três novos tipos não foram comparados com Xyce nesta
extensão.

O teste não revelou incompatibilidade nos quatro cartões examinados: todos usam
parâmetros aceitos pelo modelo de diodo nível 1 do EEVL, inclusive `IKF`, `ISR`
e `EG` no S1G e parâmetros dinâmicos `CJO`/`TT`. Portanto, nenhuma mudança no
parser foi necessária. Isso é uma amostra pequena do catálogo, não uma promessa
de compatibilidade com todos os modelos ou com famílias de diodos representadas
por subcircuitos mais complexos.

## Verificações

`tests/diode-model.test.mjs`, `tests/nonlinear-dc.test.mjs` e
`tests/nonlinear-transient.test.mjs`: 39/39 passaram. Suíte completa
`npm.cmd test`: 6327 testes, 6313 passaram, 0 falharam e 2 foram ignorados;
o checador reportou 821 links locais válidos após esta atualização. O harness do Script Studio
continua registrando sete lacunas conhecidas do validador como avisos, sem
falhas de teste. `git diff --check` passou. A comparação independente do
transiente está descrita acima.
