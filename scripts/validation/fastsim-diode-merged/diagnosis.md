# Diagnóstico da localização de diodos

A partir da raiz do projeto, execute `node scripts/validation/fastsim-diode-merged/diagnosis.mjs`.
O script executa cada caso original e uma cópia temporária instrumentada do simulador. A cópia é removida ao final. O arquivo diagnosis.json registra os resultados e as últimas oito avaliações.

Nos sete casos, o dispositivo, a mensagem e o instante coincidiram com a execução original. A busca terminou sem ponto interior representável. A largura final foi de 1,11 a 1,39 × 10⁻²² s, abaixo de 10⁻¹³ s. Todos eram desligamentos com limiar zero. O algoritmo exige que o extremo positivo também satisfaça o limite de 1 pA.

| Passo (µs) | Roff (MΩ) | Diodo | Resíduo esquerdo (pA) | Resíduo direito (pA) |
|---|---:|---|---:|---:|
| 10 | 10 | Q1 | −1,655 | +2,411 |
| 5 | 10 | Q4 | −0,286 | +1,072 |
| 5 | 100 | Q3 | −0,784 | +1,548 |
| 5 | 1000 | Q3 | −0,095 | +1,209 |
| 2 | 10 | Q1 | −1,743 | +2,087 |
| 2 | 100 | Q1 | −1,545 | +1,122 |
| 2 | 1000 | Q6 | −1,021 | +2,190 |

Os resíduos são os valores da função de evento calculada pelo solucionador, com o sinal orientado para a busca. Em três casos o extremo esquerdo está dentro da tolerância de magnitude. Escolhê-lo exigiria validar o estado resultante e a ausência de nova comutação imediata. Nos quatro demais, nenhum extremo atende ao limite.

A instrumentação observa a busca sem alterar tolerâncias ou critérios. As [últimas avaliações](diagnosis.json) documentam o esgotamento dos pontos representáveis. Ainda é preciso isolar a origem da variação numérica do resíduo.
