# Gummel–Poon nível 1: DC e transiente

O BJT Gummel–Poon implementado em `assets/js/circuits/bjt-model.js` acrescenta
efeito Early, alta injeção, recombinação de base e cargas dinâmicas ao modelo
nativo. O ponto de operação e a varredura DC usam o subconjunto estático; o
transiente também integra as cargas de junção e de difusão. Isso não declara
compatibilidade integral com SPICE.

## Parâmetros e seleção

O modelo aceita `IS`, `BF`, `BR`, `NF`, `NR`, `VAF`, `VAR`, `IKF`, `IKR`,
`ISE`, `NE`, `ISC`, `NC`, `CJE`, `VJE`, `MJE`, `CJC`, `VJC`, `MJC`, `CJS`,
`VJS`, `MJS`, `TF` e `TR`. A capacitância de substrato usa um quarto nó opcional
no cartão Q (`Qname C B E S model`). O expansor compartilhado preserva esse nó
ao achatar subcircuitos hierárquicos. O OPAMPAL original e mais dois decks
MCNC (latch hierárquico e RCA) foram comparados com Xyce; veja o relatório
[xyce-gp-subcircuits-transient](validation/benchmarks/xyce-gp-subcircuits-transient/results.md).
AC para GP continua não implementado e
retorna `BJT_GP_ANALYSIS_UNSUPPORTED`.

`VAF`, `VAR`, `IKF`, `IKR`, `ISE` e `ISC` usam zero para desativar o efeito.
`NF`, `NR`, `NE` e `NC` usam 1 como fator de emissão padrão. Os parâmetros de
carga e trânsito usam zero por padrão. Os valores são validados como finitos e
com sinal permitido pelo parâmetro. No parser de netlists, os padrões de `IS`,
`BF` e `BR` continuam `1e-16 A`, `100` e `1`; o campo `IS` do componente no
editor tem padrão `1e-14 A`.

No netlist, `.model nome NPN|PNP(LEVEL=1 ...)` seleciona GP. Se `LEVEL` estiver
ausente, qualquer um dos quatro parâmetros GP positivo também seleciona o
subconjunto GP; sem ambos, o modelo continua Ebers–Moll. Níveis diferentes de 1
são rejeitados. No editor, o menu nativo de modelo do BJT oferece Ebers–Moll e
Gummel–Poon, com parâmetros específicos de cada escolha. O caminho de
validação rejeita parâmetros GP ativos quando o modelo está explicitamente
Ebers–Moll. As traduções do menu e dos parâmetros estão disponíveis em pt-BR, en
e es.

## Equações DC

Convenções para NPN: `vbe = Vb − Ve`, `vbc = Vb − Vc`, correntes terminais
positivas entrando no dispositivo e `ie = −(ic + ib)`. Para PNP, o avaliador
espelha as duas tensões e as correntes; os mesmos parâmetros se aplicam.

Com `Vt` fixo em `0,025852 V`, defina as correntes completas de junção
`If = Is (exp(vbe/(NF Vt)) − 1) + gmin·vbe` e
`Ir = Is (exp(vbc/(NR Vt)) − 1) + gmin·vbc`. Essas correntes entram em `qb`,
na corrente de transporte e nos termos de ganho. As correntes de recombinação são

\[
I_{SE}=ISE\left(e^{v_{be}/(NE V_t)}-1\right),\qquad
I_{SC}=ISC\left(e^{v_{bc}/(NC V_t)}-1\right).
\]

\[
D = 1 - \frac{v_{bc}}{V_{AF}} - \frac{v_{be}}{V_{AR}},
\qquad
q_1 = D^{-1},
\]

onde cada termo de Early é omitido quando seu parâmetro é zero, e

\[
q_2 = \frac{I_f}{I_{KF}} + \frac{I_r}{I_{KR}},
\qquad
q_b = \begin{cases}q_1,&q_2<0,\\ \frac{q_1}{2}\left(1 + \sqrt{1 + 4q_2}\right),&q_2\ge 0.\end{cases}
\]

Termos de `q2` também são omitidos quando a corrente de joelho correspondente
é zero. A corrente de transporte é `Ict = (If − Ir)/qb`. As correntes terminais
para o subconjunto implementado são

\[
i_c = I_{ct} - \frac{I_r}{BR},
\qquad
i_b = \frac{I_f}{BF} + \frac{I_r}{BR} + I_{SE} + I_{SC},
\qquad
i_e = -(i_c+i_b).
\]

`ISE` e `ISC` são correntes exponenciais de recombinação nas junções B-E e B-C,
com fatores de emissão `NE` e `NC`. As derivadas de `ic` e `ib` em relação a
`vbe` e `vbc` são avaliadas analiticamente e compõem a Jacobiana estampada pelo
Newton no MNA. Para explicitar a derivação da parte GP, escreva
Para `q2 ≥ 0`, `h = qb/q1 = (1 + sqrt(1 + 4q2))/2` e `u = 1/qb = D/h`. Então
`dh/dv = (dq2/dv)/sqrt(1+4q2)` e
`du/dv = ((dD/dv) − u(dh/dv))/h`; as derivadas de `q2` usam as condutâncias
das junções já calculadas. Para PNP, a convenção de espelhamento resulta nas
mesmas derivadas de corrente em relação às tensões externas.

As equações de normalização e sinais GP usados aqui estão documentados no
[guia oficial do Xyce 7.6](https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf#page=241).
O artigo original de [Gummel e Poon, “An Integral Charge Control Model of
Bipolar Transistors” (1970)](https://onlinelibrary.wiley.com/doi/10.1002/j.1538-7305.1970.tb01803.x)
descreve a formulação integral de controle de carga. O relatório Berkeley de
[Nagel e Pederson, SPICE (1973)](https://www2.eecs.berkeley.edu/Pubs/TechRpts/1973/ERL-m-382.pdf#page=8)
documenta o uso do modelo GP no SPICE; não é o artigo original de Gummel e Poon.
O guia e o código-fonte GPL do Xyce foram consultados apenas para conferir
continuações e parâmetros; a implementação EEVL é nativa e nenhum código Xyce
foi copiado ou incorporado.

## Domínio numérico e limites

O cálculo GP exige `D > 0` e valores finitos. Fora desse domínio, `bjtEval`
sinaliza `BJT_GP_DOMAIN`; o Newton limita seus passos para permanecer no domínio
e também informa falha se não conseguir. Para `q2 < 0`, a continuação retorna a
`qb=q1`, conforme o caminho de compatibilidade SPICE/Xyce. A fronteira `D = 0`
não é regularizada nem extrapolada. O exponencial de
cada junção mantém a continuação linear já usada pelo modelo de diodo para
argumentos acima de `DIODE_MAX_EXPONENT`.

O transiente calcula `Q_BE = Qdep,BE + TF·IF/qb` para `VBE > 0` e usa
`Qdep,BE + TF·IF` quando `VBE ≤ 0`; `Q_BC = Qdep,BC + TR·IR`. A derivada de
`Q_BE` inclui o termo cruzado `dQ_BE/dVBC` introduzido por `qb`. O vetor de
cargas terminais conserva carga e a integração usa a infraestrutura existente
de backward Euler/trapézios. `CJS` adiciona a carga de depleção entre coletor e
substrato. AC continua rejeitado, inclusive para um modelo GP explicitamente
selecionado com correções zeradas.

`RC` e `RE` viram resistores série lineares entre os terminais externos e o
dispositivo intrínseco. Para `IRB=0`, a resistência de base usa
`RBB = RBM + (RB − RBM)/qb`, com derivadas analíticas; `RBM` omitido assume `RB`.
`IRB` positivo é rejeitado. `XTB`, `EG` e `XTI` são lidos e validados, mas não
alteram os resultados porque a infraestrutura ainda usa `Vt` fixa e não expõe
temperatura variável; nenhum efeito térmico é alegado. `XCJC=1`, `FC=0.5`,
`XTF=0`, `VTF=0` e `ITF=0` são os únicos valores aceitos para esses efeitos de
carga/modulação; valores diferentes são rejeitados. Área, temperatura variável,
níveis acima de 1 e carga de difusão coletor-substrato não estão implementados. `CJS` usa a
capacitância de depleção entre coletor e substrato, com a continuação SPICE de
nível 1 para tensão direta.

## Reuso, proveniência e validação

O equivalente interno anterior era Ebers–Moll; não havia termo de carga `q1/q2`.
O candidato BJT do `spice-ts` fixado em
`21159f75ea841530c8cdcaf64e5a98a844d79d47` não foi lido nem incorporado. A
licença, dependências e proveniência por arquivo desse modelo externo não foram
verificadas; a licença MIT da raiz do upstream não é evidência suficiente para
esse arquivo. Ver [REUSE-AUDIT.md](REUSE-AUDIT.md).

O relatório de comparação reproduzível com o Xyce está em
[benchmarks/xyce-gummel-poon/results.md](validation/benchmarks/xyce-gummel-poon/results.md),
com dados brutos comprimidos e manifesto de hashes no mesmo diretório. Os nove
casos do Node/Xyce e os nove casos de Chromium atendem às tolerâncias analíticas,
KCL e resíduos definidas no protocolo. A comparação se limita aos parâmetros,
polarizações, sinais e domínio descritos naquele registro; não demonstra
equivalência completa de modelos nem cobre temperatura, fugas, resistências ou
cargas dinâmicas.
