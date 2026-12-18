# Validação — Codificação de entropia: Huffman e aritmética

- **Versão do modelo:** `1.0.0`
- **Ambiente de execução dos testes:** Node.js `v22+` (`node --test tests/source-coding.test.mjs tests/entropy-coding.test.mjs`)
- **Escopo:** verificação analítica e por propriedades dos algoritmos puros em `assets/js/core/source-coding.js` e do experimento em `simulators/digital-communications/entropy-coding/model.js`. Não inclui comparação com codificadores de produção (por exemplo, zlib ou CABAC).

## Casos verificados

| Caso | Critério / referência | Resultado |
|---|---|---|
| Entropia | $H = 1$ (moeda justa), $3$ (8 símbolos uniformes), $1{,}75$ (diádica), $0$ (símbolo certo) e fórmula binária $h(p)$ | Aprovado |
| Huffman em fonte diádica | Comprimentos $\{1, 2, 3, 3\}$, $\bar{L} = H(X)$ e soma de Kraft $= 1$ | Aprovado |
| Otimalidade do Huffman | 60 fontes aleatórias ($K \le 7$): $\bar{L}$ igual ao ótimo por busca exaustiva de árvores, $H \le \bar{L} < H + 1$, propriedade de prefixo e Kraft $= 1$ | Aprovado |
| Exemplo clássico | "abracadabra" codificada com 23 bits (Huffman) contra 88 bits (8 bits/caractere) | Aprovado |
| Codificação de prefixo | Ida e volta sem perdas; rejeição de sequência truncada e de código que não é de prefixo | Aprovado |
| Codificação aritmética | 200 sequências aleatórias ($K \le 12$, $N < 600$, frequências até 3000): decodificação exata e $B \le I_{\text{ideal}} + 2$ bits | Aprovado |
| Taxa aritmética | Fonte $\{0{,}9; 0{,}1\}$, $N = 20\,000$: $|B/N - H(X)| < 0{,}02$ bit; bits ideais iguais a $-\sum \log_2(f/F)$ | Aprovado |
| Modelo semiestático (texto) | Bits ideais aritméticos iguais a $N\,H_{\text{emp}}$ | Aprovado |
| Extensão da fonte | Segunda extensão de $\{0{,}9; 0{,}1\}$: $\bar{L}_2/2 = 0{,}645$ (analítico); $H \le \bar{L}_n/n < H + 1/n$ e monotonicidade para $n \le 4$ | Aprovado |
| Fonte uniforme | $\bar{L}_n/n = 3$ para todo $n$; nenhum ganho sobre $\lceil \log_2 K \rceil$ | Aprovado |
| Intervalo aritmético | Larguras iguais aos produtos das probabilidades e intervalos aninhados | Aprovado |
| Casos degenerados | $K = 1$: $H = 0$, palavra `0`, aritmética com no máximo 2 bits | Aprovado |
| Entradas inválidas | Códigos `MODE`, `TEXT_EMPTY`, `TEXT_TOO_LONG`, `SYMBOL_COUNT`, `SYMBOL_INVALID`, `PROBABILITY_INVALID`, `LENGTH_RANGE`, `SEED_RANGE` | Aprovado |
| Traduções | Mesmas chaves e marcadores em PT-BR, EN e ES; delimitadores `$` balanceados | Aprovado |

## Referências

- Huffman (1952), Witten, Neal e Cleary (1987) e Cover e Thomas (2006), conforme [ENTROPY-CODING.md](../ENTROPY-CODING.md).
