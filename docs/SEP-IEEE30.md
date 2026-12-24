# Exemplo IEEE 30 barras (Região SEP): GD, faltas e validação

Exemplo `ieee30-gd-faltas.evlm` (menu Exemplos). Desenho no estilo unifilar dos artigos, com fluxo de potência, geração distribuída (GD) e faltas trifásicas por cenário.

## Fontes e licenças
- **Artigo-base (Open Access, CC BY 4.0):** Chekembou, Omrane, Mokrani, Medjghou, Naimi, Miloudi. *An Analysis of the Effect of Fault Location on the Transient Stability of a PV-Integrated IEEE 30 Bus System with FACTS Devices*. ETASR 16(2), 2026, pp. 33351–33358. doi:10.48084/etasr.17081. https://etasr.com/index.php/ETASR/article/download/17081/6392
- **Dados da rede:** caso `case_ieee30` do MATPOWER (BSD-3; Zimmerman et al., doi:10.1109/TPWRS.2010.2051168), derivado do IEEE Common Data Format do arquivo da Univ. de Washington.
- O exemplo é uma **adaptação**: não reproduz os resultados do artigo (que usa MATLAB/PSAT e estabilidade transitória).

## O que bateu e o que não
- Fluxo sem GD contra um Newton–Raphson independente (mesmos dados): |ΔV| ≤ 2,7e-7 pu, |Δθ| ≤ 1,2e-4° (Rs da máquina → 0).
- Contra a solução publicada no arquivo de dados: |ΔV| ≤ 6,1e-4 pu, |Δθ| ≤ 0,43°, referência 260,95 vs 260,2 MW. A diferença é o arredondamento dos dados publicados (o Newton independente dá o mesmo).
- Despacho do artigo (Tabela I): geração da referência 2,118 pu contra 2,115 (0,14 %). As tensões diferem até 0,012–0,024 pu da Tabela I, porque os taps e limites de Q do PSAT não são publicados; não é reproduzível.
- Impedância de Thévenin de sequência positiva por barra contra uma Zbus independente: erro relativo máximo 5,2e-5.
- O artigo não traz correntes de curto-circuito (só tempos críticos de abertura), então as faltas não têm referência numérica nele.

## Decisões de modelagem
Dados **publicados**: topologia, impedâncias, shunts, taps, cargas, despacho e tensões do caso `case_ieee30` (MATPOWER) e o despacho da Tabela I do artigo. **Hipóteses nossas, não publicadas** (máquinas, conversores, faltas): X′d = 0,3 pu, potências nominais das máquinas, Rs, o fato de a barra 1 ser fonte ideal, a GD de 10 e 6 MW como fonte de corrente constante e as faltas por cenário.

- Referência (barra 1) é fonte ideal; geradores 2, 5, 8, 11, 13 são `wfsm` com tensão controlada (barras PV) e X′d = 0,3 pu (dados ilustrativos, sem dinâmica).
- Zonas de tensão 132/33/11 kV; barra 9 tratada como 11 kV. Sequência zero = positiva.
- Transformadores no modo elétrico: `tap = 1/τ` (convenção MATPOWER), impedância 99,9 % no lado X e 0,1 % no lado H (zero numa das pernas quebra o Newton).
- Linhas sem shunt no componente; a carga de linha entra como capacitor por barra.
- GD de 10 MW (barra 12) e 6 MW (barra 18) como fonte de corrente (conversor); faltas FLT2/4/5/8/12/18 por cenário, só FLT12 ligada por padrão.

## Correção encontrada na SEP
`assets/js/fastsim/sep-flow-network.js`: a propagação das tensões-base usava a relação do transformador **com o tap**; com taps fora do nominal em malha dava "Conflicting voltage bases". Agora usa a relação nominal (`nominal`), e o tap só entra no fluxo.

## Regerar e testar
`node scripts/build-ieee30-example.mjs [--check]` (dados em `scripts/lib/ieee30-data.mjs`, desenho em `scripts/lib/ieee30-example.mjs`). Teste: `tests/fastsim-ieee30.test.mjs`.

## Validação adicional: tempos críticos de abertura e correntes de curto (sem referência publicada encontrada)
Procurei referências Open Access para comparar a RMS (falta e abertura por tempo) e as correntes de curto. Nada foi ajustado para "bater"; o que faltou fica registrado:
- **Artigo-base (ETASR 17081):** os tempos críticos são do PSAT com PV/FACTS; não publica dados das máquinas, taps nem limites de Q, então não dá para reproduzi-los.
- **WSCC 9 barras, modelo clássico:** Pizano-Martínez et al., *Energies* 17(20):5065, 2024, doi:10.3390/en17205065 (CC BY 3.0) usa falta em 7 com abertura da linha 5–7, mas só cita um "tCCT" sem valor e sem dados das máquinas (remete a outras referências). Arxiv 2511.13289 dá CCT entre 0,25 e 0,26 s para uma falta na barra 9 com modelo de 6ª ordem e sem licença declarada; não serve para o modelo clássico da RMS.
- **Correntes de curto do IEEE 30 barras:** não achei tabela publicada em fonte aberta; a verificação segue sendo contra a Zbus independente (erro 5,2e-5).
Próximo passo possível: comparar a RMS com um integrador clássico independente (mesma Zbus reduzida, mesmos H e X′d) no WSCC 9 barras. Isso valida o motor, não é uma validação contra a literatura.

## Verificação do motor RMS no WSCC de 9 barras (não é validação contra a literatura)
`tests/sep-rms-wscc9-verificacao.test.mjs` compara `simulateRms` (Tustin) com um integrador clássico independente (Kron + RK4) no WSCC de 9 barras: falta trifásica na barra 7 e abertura da linha 5–7 (no case9 do MATPOWER, barra 8 e linha 8–9; a numeração foi trocada). Dados de máquina (X′d 0,0608/0,1198/0,1813; H 23,64/6,4/3,01 s) vêm do livro de Anderson & Fouad, de memória, não de um artigo aberto verificado; H foi lido na base do sistema (leitura principal) e na base de cada máquina (sensibilidade). Como o motor não aceita máquina na referência, a barra 1 vira PV ligada a uma referência fictícia (j1 pu); o integrador independente inclui a mesma ligação.
- Curvas de ângulo: diferença máxima 0,024° (100 ms), 0,087° (150 ms) e 0,32° (250 ms, instável).
- Tempo crítico de abertura: motor e independente coincidem (149,6 ms com H na base do sistema; 189,5 ms na base de cada máquina), com resolução de 0,5 ms.
- Contexto: o mesmo integrador sem a referência fictícia dá 162,0 ms; um repositório MIT de terceiros (`ferserna95/power-system-stability`) informa 161 ms para o mesmo caso. Não é artigo, e a H do livro tem leitura ambígua; fica só como ordem de grandeza.
- Limite do motor encontrado: não aceita máquina na barra de referência, o que obriga a ligação fictícia (ela ancora o ângulo e muda o CCT em 12 ms neste caso).
