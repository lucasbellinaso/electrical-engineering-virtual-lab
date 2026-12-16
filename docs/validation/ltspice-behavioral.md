# Fontes B: comparação inicial com LTspice

Em 14 e 15/12/2026, Windows, Node.js 26.13.1 e LTspice 26.2.1.3, executamos
`tests/ltspice-behavioral-reference.test.mjs` com 84 circuitos originais,
sem usar ou distribuir bibliotecas de terceiros. O teste chama o executável local
em modo batch, lê os resultados RAW numa pasta temporária e compara o EEVL,
o LTspice e as referências analíticas seguintes. O leitor RAW atende apenas aos
formatos binários real e complexo produzidos por estes casos no Windows.

| Análise | Caso | LTspice | EEVL | Referência |
| --- | --- | ---: | ---: | ---: |
| OP, AC e transiente, `.func` em `LAPLACE` | `lp(x)=1/(1+x/w)`, `w=1000 rad/s` em subcircuito; entrada de 1 V | OP: 1 V; AC a 200 Hz: 0,3877266367 − j0,4872316614; transiente em 5 ms: 0,9940019250 V | OP: 1 V; transiente: 0,9932623294 V | OP: 1 V; transiente: 0,9932620530 V |
| OP, AC e transiente, `.func` | funções globais e locais aninhadas, com parâmetros distintos em duas instâncias | OP: 6, 11 e 17 V; AC: 3, 4 e 6 | iguais dentro de 10 µV | expansão das expressões |
| OP | `V(in)=2 V`, `B V=2*V(in)` | 4 V | 4 V | 4 V |
| AC | subcircuito `B V=V(in)*V(in)` e `B I=1m*V(mid)`, 1 kΩ, polarização 2 V, entrada AC 1 V; 1 e 2 kHz | ganho 4, fase 0 | ganho 4 | ganho incremental 4 |
| Transiente | `B I=1m*V(in)` com entrada 1 V e RC de 1 kΩ e 1 µF, UIC; amostra final em 5 ms | 0,9932623506 V | 0,9932623295 V | 0,9932620530 V |
| OP, `Rpar` | subcircuito com `B I=1m*V(in) Rpar={rp}`, `rp=2 kΩ`, carga 2 kΩ e entrada 1 V | 1 V | 1 V | 1 V |
| AC, `Rpar` | mesmo circuito, polarização 1 V e entrada AC 1 V; 1 e 2 kHz | ganho 1, fase 0 | ganho 1, fase 0 | ganho 1 |
| Transiente, `Rpar` | mesmo circuito com 1 µF em paralelo com a carga, UIC, amostra final em 5 ms | 0,9932623506 V | 0,9932623295 V | 0,9932620530 V |
| AC, `Cpar` isolado e com `Rpar` | `Cpar=1 µF`, resistência equivalente 1 kΩ, entrada AC 1 V; subcircuito parametrizado; 100 e 200 Hz | 100 Hz: 0,7169568003 − j0,4504772434 V | igual dentro de 1 µV | `1/(1+j2πfRC)` V |
| Transiente, `Cpar` isolado e com `Rpar` | mesmos componentes, entrada 1 V, UIC, amostra final em 5 ms | 0,9932623506 V | 0,9932623295 V | 0,9932620530 V |
| OP e transiente, `I(Vsense)` | dois subcircuitos com fonte independente de 0 V em série com 1 kΩ e `B V=1k*I(Vsense)`; entradas 1 V e −2 V | 1 V e −2 V | 1 V e −2 V | 1 V e −2 V |
| AC, `I(Vsense)` | mesmas instâncias; entradas AC 1∠0° e 0,5∠90° V, 1 e 2 kHz | 1 + j0 V e 0 + j0,5 V | igual dentro de 1 µV | 1 + j0 V e 0 + j0,5 V |
| OP, `I(R)` | resistores de 1 kΩ e 2 kΩ em subcircuitos, com polaridade normal e invertida | 1 V, −1 V, −1 V e 1 V | iguais dentro de 1 µV | lei de Ohm |
| AC, `I(R)` | sonda isolada e expressão mista `1k*V(in)*I(R1)` com polarização 2 V e entrada AC 1 V | sonda isolada 0; expressão mista 2 V | mesmos resultados | corrente da sonda constante no pequeno sinal |
| OP com realimentação `I(R)` | `R1=1 kΩ`, entrada 1 V e `B V=500*I(R1)` | 0,3332519531 V | 0,3333333333 V | 1/3 V |
| Transiente com realimentação `I(R)` | mesmo circuito, rampa 0–1 V em 100 µs, passo máximo 1 µs | erro frente a `V(in)/3` abaixo de 0,4 mV | erro frente a `V(in)/3` abaixo de 0,4 mV | aproximação algébrica `V(in)/3` |
| OP, exportação `G VALUE` | fonte de corrente entre saída e referência de 1 V; entrada 2 V, ganho 1 mA/V e carga 1 kΩ | −1 V | −1 V | −1 V |
| AC, exportação `G VALUE` | mesma fonte, capacitor paralelo 1 µF, entrada AC 1 V; 100 e 200 Hz | 100 Hz: −0,7169568003 + j0,4504772434 V | igual dentro de 1 µV | `−1/(1+j2πfRC)` V |
| Transiente, exportação `G VALUE` | mesmo circuito com UIC, entrada 2 V e amostra final em 5 ms | −0,9865246415 V | −0,9865246589 V | −0,9865241060 V |
| OP, AC e transiente, `UPLIM`/`DNLIM` | 22 valores de OP; AC com entrada, limite e largura variáveis; limites em cascata e transiente | OP dentro de 1 µV; transiente final 0,6065306664 V | iguais nas tolerâncias dos testes | curva exponencial e derivadas em [NONLINEAR-DC.md](../NONLINEAR-DC.md) |
| OP, AC e transiente, limites de largura zero | entradas −1, 0 e 1; OP e AC, mais degrau transitório | iguais fora do canto; no canto AC retorna ganho zero | mesmo OP e transiente; no canto AC recusa por não diferenciabilidade | `min(x,y)` e `max(x,y)` |
| OP, AC e transiente, `C*DDT(V)` com controle em outros terminais | G, coeficiente 1 µF, resistor de entrada e carga 1 kΩ; entrada diferencial e rampa | OP 0; AC 100 Hz `-j0,6283185307`; transiente -1 V; diferencial `-j0,4712388980` | iguais nas tolerâncias dos testes; UIC é recusado | `i=C dV/dt`, entrada não carregada; erro AC até 10⁻⁸ e transiente até 10 µV |
| OP, AC e transiente, `C*DDT(V)` nos mesmos terminais | fontes G e B, resistor de 1 kΩ, coeficiente 1 µF | OP 1 V; AC em 1 kHz 0,0247045230 - j0,1552230961; transiente em 1 ms 0,6303119063 V | OP 1 V; AC igual; transiente 0,6321233897 V | RC: 1/(1+jωRC) e 1-exp(-t/RC) |
| OP, AC e transiente, G `VALUE` com `Rpar` e `Cpar` | subcircuito com Rpar = 1 kΩ, Cpar = 1 µF e carga 1 kΩ | OP 0,5 V; AC 100 Hz 0,455084919 - j0,142969144; transiente final 0,499977291 V | iguais nas tolerâncias dos testes | divisor com capacitância paralela |
| OP, AC e transiente, sondas em fontes E/G | `I(V)` e `I(R)` com entradas de 2 V e 1 kΩ | OP e transiente 2 V; ganhos AC 1 e 0 | iguais nas tolerâncias dos testes | sinais pela convenção SPICE |
| OP, AC e transiente, `LOG` comportamental | entrada 2 V | OP e transiente 0,6931471825 V; ganho AC 0,5 | OP 0,6931471806 V; AC 0,5 | ln(2) e 1/2 |
| OP, AC e transiente, expansão acima de 16 mil caracteres | 30 chamadas de tabela sintética com 61 pares | OP e transiente 907,4074097 V; ganho AC 74,0740734 | OP 907,4073992 V; transiente e AC dentro da tolerância | soma e derivada das interpolações |
| OP, AC e transiente, E/G `VALUE {}` sem `=` | fontes em subcircuito, função local e ganho 2; `IF(0,25,1,2)` | E/G 2 V, ganho AC 2 e transiente 2 V; IF retorna 2 | iguais nas tolerâncias dos testes | linearidade e limiar de `IF` medido |
| OP, AC e transiente, `.func` longa com `TABLE` | tabela sintética de 61 pares, corpo de 1.138 caracteres e ordenadas variáveis | OP 60,49382661 V; transiente 60,49382782 V; ganho AC da entrada 4,93827156 e da ordenada 0 | OP 60,49382661 V; transiente e ganhos dentro das tolerâncias dos testes | interpolação linear e ordenadas quase estáticas em AC |
| OP, AC e transiente, `TABLE` com ordenadas variáveis | entrada 0,25 V, ordenadas dependentes de 2 V; `.func` e realimentação | OP e transiente 2,5 V; ganho AC da entrada 2 e da ordenada 0; realimentação 1,1428222656 V | OP e transiente 2,5 V; ganhos AC iguais; realimentação 1,1428571429 V | interpolação linear; realimentação instantânea 8/7 V |
| OP, AC e transiente, `IF` em fonte B | entradas −1, 0, 0,25, 0,5, 0,5001 e 1; `.func` e ganho por ramo | falso até 0,25; verdadeiro a partir de 0,5; ganhos AC 3 e 2; transiente final 2 V | iguais nas tolerâncias dos testes | condição `x >= 0,5`, derivada do ramo escolhido |
| OP, exportação `G VALUE` com `IF` | condições numéricas 0,25 e −0,25; ambas verdadeiras no EEVL | −1 V e −2 V | −1 V e −2 V | −1 V e −2 V |

Dois controles AC retiram `Cpar` dos mesmos circuitos e dão 1 + j0 V em
100 e 200 Hz no LTspice, confirmando a contribuição da capacitância neste
experimento. A comparação inclui os dois componentes do fasor, não só magnitude.
Uma caracterização adicional de `I(R1)` em fonte B encontrou componente AC
zero no LTspice, enquanto a corrente do resistor tinha componente AC de 1 mA.
O EEVL aceita `I(R)` para resistores lineares simples com valor positivo finito.
Em DC e transiente usa a corrente instantânea, enquanto o LTspice documenta uma
aproximação quase estática; resultados e convergência podem diferir em malhas de
realimentação. Em AC mantém o valor do ponto de operação e anula apenas a derivada
da corrente do resistor. Outros tipos de dispositivo, resistores modelados e
resistores com atributos adicionais são recusados. Os casos acima não validam
todas as condições de realimentação, transiente ou modelos de fabricantes.

Os quatro últimos circuitos partem de cartões `G ... VALUE` do EEVL, são
exportados por `translateNetlist(..., 'ltspice')` e executados no LTspice.
Eles verificam a direção da corrente, a resposta fasorial e transitória e a
normalização de condições numéricas de `IF`; não validam todas as expressões.

O teste exige erro absoluto de até 1 µV no ponto de operação e 1e-6 no ganho
complexo de AC; no transiente exige 5 mV no ponto final em relação ao LTspice e
à solução exponencial; são as mesmas tolerâncias para os casos com `Rpar`.
O último critério considera o formato RAW real, que grava
as variáveis dependentes em precisão simples. O ensaio não compara toda a curva,
as correntes, circuitos não lineares gerais ou outras funções e opções de B; não
estabelece compatibilidade completa com LTspice nem valida modelos comerciais.

Para `.func` em `LAPLACE`, usa-se a forma nativa de fonte E do LTspice e a
sintaxe `E ... LAPLACE {V(...)} = {...}` do EEVL, com a mesma função e o mesmo
parâmetro de instância. OP e fasores AC a 100/200 Hz são comparados à solução
analítica em 1 µV; o ponto final de transiente é comparado a `1−exp(−1000t)`
em 2 mV. O LTspice calcula a resposta temporal de Laplace a partir de uma
transformada inversa de Fourier; a diferença de 0,740 mV observada em 5 ms
reflete esta configuração e não demonstra equivalência de toda a curva.

No PowerShell, para repetir com LTspice instalado (ajustar o caminho):

```powershell
$env:LTSPICE = '<caminho para LTspice.exe>'
node --test tests/ltspice-behavioral-reference.test.mjs
```

Sem `LTSPICE`, o teste é ignorado. Não depende do LTspice na execução normal do
EEVL ou na CI. A pasta temporária criada pelo teste é removida ao final.

No limiar `x = 0,5`, o teste OP confirma o ramo verdadeiro no LTspice 26.2.1.3. O EEVL recusa AC quando o ponto de operação está numa fronteira não diferenciável; as comparações AC acima foram feitas fora do limiar. Os casos são circuitos próprios e não demonstram compatibilidade geral de modelos.

No transiente de `DDT` constante, com e sem UIC, LTspice e EEVL foram comparados. No caso sem UIC, diferiram em cerca de 1,82 mV aos 1 ms; a tolerância usada foi de 3 mV. `DDT` com coeficiente dependente de tensão ou controle em outros terminais continua fora do subconjunto.

Para o `DDT` controlado, o LTspice também foi executado com UIC; o EEVL recusa esse caso antes da simulação porque a inicialização da realização auxiliar ainda precisa ser tratada. Os quatro circuitos contados como comparativos são OP, AC, transiente sem UIC e AC diferencial.
