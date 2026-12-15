# Fontes B: comparação inicial com LTspice

Em 14 e 15/12/2026, Windows, Node.js 26.13.1 e LTspice 26.2.1.3, executamos
`tests/ltspice-behavioral-reference.test.mjs` com vinte circuitos originais,
sem usar ou distribuir bibliotecas de terceiros. O teste chama o executável local
em modo batch, lê os resultados RAW numa pasta temporária e compara o EEVL,
o LTspice e as referências analíticas seguintes. O leitor RAW atende apenas aos
formatos binários real e complexo produzidos por estes casos no Windows.

| Análise | Caso | LTspice | EEVL | Referência |
| --- | --- | ---: | ---: | ---: |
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
| OP, exportação `G VALUE` | fonte de corrente entre saída e referência de 1 V; entrada 2 V, ganho 1 mA/V e carga 1 kΩ | −1 V | −1 V | −1 V |
| AC, exportação `G VALUE` | mesma fonte, capacitor paralelo 1 µF, entrada AC 1 V; 100 e 200 Hz | 100 Hz: −0,7169568003 + j0,4504772434 V | igual dentro de 1 µV | `−1/(1+j2πfRC)` V |
| Transiente, exportação `G VALUE` | mesmo circuito com UIC, entrada 2 V e amostra final em 5 ms | −0,9865246415 V | −0,9865246589 V | −0,9865241060 V |
| OP, exportação `G VALUE` com `IF` | condições numéricas 0,25 e −0,25; ambas verdadeiras no EEVL | −1 V e −2 V | −1 V e −2 V | −1 V e −2 V |

Dois controles AC retiram `Cpar` dos mesmos circuitos e dão 1 + j0 V em
100 e 200 Hz no LTspice, confirmando a contribuição da capacitância neste
experimento. A comparação inclui os dois componentes do fasor, não só magnitude.
Uma caracterização adicional de `I(R1)` em fonte B encontrou componente AC
zero no LTspice, enquanto a corrente do resistor tinha componente AC de 1 mA.
O EEVL recusa essa referência; a comparação com `I(Vsense)` não demonstra
suporte a sondas de corrente de resistores ou outros dispositivos.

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

No PowerShell, para repetir com LTspice instalado (ajustar o caminho):

```powershell
$env:LTSPICE = '<caminho para LTspice.exe>'
node --test tests/ltspice-behavioral-reference.test.mjs
```

Sem `LTSPICE`, o teste é ignorado. Não depende do LTspice na execução normal do
EEVL ou na CI. A pasta temporária criada pelo teste é removida ao final.
