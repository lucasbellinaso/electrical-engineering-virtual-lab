# Codificação de entropia: Huffman e aritmética / Entropy coding: Huffman and arithmetic

Aplicativo v1.0.0 em [Comunicações Digitais](../simulators/digital-communications/entropy-coding/index.html).
Interface, explicações, erros e equações disponíveis em PT-BR, EN e ES.
Modelo do experimento: [model.js](../simulators/digital-communications/entropy-coding/model.js).
Algoritmos gerais na biblioteca compartilhada: [source-coding.js](../assets/js/core/source-coding.js).
Contratos em [API.md](API.md); evidências em [validation/entropy-coding.md](validation/entropy-coding.md).

## Objetivo e experiências

Relacionar a entropia $H(X)$ de uma fonte discreta ao número de bits efetivamente gasto por três códigos sem perdas: comprimento fixo $\lceil \log_2 K \rceil$, código de Huffman símbolo a símbolo e codificação aritmética. O aplicativo mostra a árvore de Huffman, a tabela do código com a informação $-\log_2 p_i$ de cada símbolo, a soma de Kraft, o fluxo de bits, a extensão da fonte em blocos de $n$ símbolos e o refinamento do intervalo da codificação aritmética.

Experiências guiadas:

1. **Fonte diádica** ($p = \{1/2, 1/4, 1/8, 1/8\}$): Huffman atinge exatamente $\bar{L} = H(X) = 1{,}75$ bit.
2. **Fonte binária assimétrica** ($p = \{0{,}9; 0{,}1\}$): $H(X) \approx 0{,}469$ bit, mas Huffman gasta 1 bit por símbolo; blocos de $n$ símbolos e a codificação aritmética se aproximam da entropia.
3. **Mensagem de texto:** probabilidades empíricas da própria mensagem, comparadas com caracteres de 8 bits e com $\lceil \log_2 K \rceil$.
4. **Fonte uniforme** (8 símbolos equiprováveis): $H(X) = \log_2 8 = 3$ bits; nenhum código reduz a taxa.

## Modos de fonte

- **Mensagem de texto:** até 2000 caracteres (pontos de código Unicode). O alfabeto são os caracteres presentes, ordenados por contagem decrescente e, em empate, pela primeira ocorrência. $p_i = n_i/N$; o código de Huffman e o modelo aritmético (semiestático) usam as contagens $n_i$. A entropia mostrada é a empírica. O custo de transmitir a tabela de probabilidades **não** entra nos totais.
- **Fonte discreta sem memória:** de 1 a 8 símbolos (rótulos únicos de até 3 caracteres) com probabilidades positivas, normalizadas automaticamente para soma 1. Uma sequência de $N \in [10, 5000]$ símbolos i.i.d. é sorteada por inversão da CDF com Mulberry32 (`seed` inteiro em $[1, 2147483647]$). Huffman é projetado com as probabilidades verdadeiras; o modelo aritmético usa frequências inteiras com total $2^{16}$ (arredondamento pelo maior resto, cada símbolo com ao menos 1). Como a realização é finita, a taxa aritmética medida pode ficar ligeiramente abaixo de $H(X)$; a entropia empírica da sequência é mostrada para comparação.

## Equações e métodos

1. **Informação e entropia:** $I(x_i) = -\log_2 p_i$ e $H(X) = -\sum_i p_i \log_2 p_i$, com $0 \le H(X) \le \log_2 K$ (convenção $0 \log_2 0 = 0$).
2. **Comprimento médio e Kraft:** $\bar{L} = \sum_i p_i l_i$; todo código unicamente decodificável satisfaz $\sum_i 2^{-l_i} \le 1$. Para Huffman, a árvore é binária cheia e a soma vale exatamente 1 (exceto o caso degenerado $K = 1$).
3. **Huffman:** fila de prioridade (heap binário) por (peso, ordem). Folhas têm ordem igual ao índice; o $m$-ésimo nó interno tem ordem $K + m$. Os dois menores nós são unidos; o primeiro retirado recebe o bit 0 (ramo da esquerda na árvore) e o segundo o bit 1. Esse desempate torna o código reprodutível. Com $K = 1$, o símbolo recebe a palavra `0` por convenção. Propriedade: $H(X) \le \bar{L}_{\text{Huffman}} < H(X) + 1$, com igualdade à esquerda se e somente se todas as probabilidades forem potências de $1/2$.
4. **Extensão da fonte:** para $n = 1, \dots, 4$, Huffman sobre os $K^n$ blocos com $p(x_1 \dots x_n) = \prod_k p(x_k)$ (supondo independência), desde que $K^n \le 4096$. Resultado: $H(X) \le \bar{L}_n/n < H(X) + 1/n$.
5. **Codificação aritmética:** codificador inteiro de Witten, Neal e Cleary (1987), modelo estático, precisão de 32 bits com tratamento de *underflow* (E3) e encerramento com 2 bits. Todos os produtos ficam abaixo de $2^{53}$, portanto a aritmética em `Number` é exata. O número de bits satisfaz $B \le -\sum_j \log_2 (f_{x_j}/F) + 2$, em que $f$ são as frequências inteiras e $F$ o total. O traço didático do intervalo usa ponto flutuante e mostra apenas os 8 primeiros símbolos.

## Domínio, limites e erros

- Texto vazio (`TEXT_EMPTY`) ou com mais de 2000 caracteres (`TEXT_TOO_LONG`); número de símbolos fora de $[1, 8]$ (`SYMBOL_COUNT`); rótulos vazios, repetidos ou longos (`SYMBOL_INVALID`); probabilidades não positivas ou não finitas (`PROBABILITY_INVALID`); $N$ fora de $[10, 5000]$ ou não inteiro (`LENGTH_RANGE`); semente fora do intervalo (`SEED_RANGE`). Os erros são `RangeError` com a propriedade `code`.
- O modelo não tem memória: dependências entre símbolos (contexto, digramas, dicionários LZ) não são exploradas.
- A referência de 8 bits supõe um byte por caractere; em UTF-8, caracteres acentuados ocupam 2 bytes.

## Referências gerais

- Huffman, D. A. "A method for the construction of minimum-redundancy codes", *Proc. IRE*, vol. 40, no. 9, pp. 1098–1101, 1952.
- Witten, I. H.; Neal, R. M.; Cleary, J. G. "Arithmetic coding for data compression", *Commun. ACM*, vol. 30, no. 6, pp. 520–540, 1987.
- Cover, T. M.; Thomas, J. A. *Elements of Information Theory*, 2nd ed., Wiley, 2006 (cap. 5).
- Sayood, K. *Introduction to Data Compression*, 5th ed., Morgan Kaufmann, 2017 (cap. 3 e 4).

## English

The application compares fixed-length, Huffman and arithmetic coding with the source entropy, for a text message (empirical, semi-static model; the cost of sending the table is not counted) or for an i.i.d. sequence drawn from a discrete memoryless source with up to 8 symbols. Huffman uses deterministic tie-breaking (weight, then creation order; first popped node gets bit 0). The block extension codes $K^n \le 4096$ i.i.d. blocks for $n \le 4$. Arithmetic coding is the 32-bit integer Witten–Neal–Cleary coder with a static model (frequencies summing to $2^{16}$ in the memoryless mode) and needs at most 2 bits beyond the ideal information. Shared algorithms live in `assets/js/core/source-coding.js`.

## Español

La aplicación compara la codificación de longitud fija, Huffman y aritmética con la entropía de la fuente, para un mensaje de texto (modelo empírico semiestático; no se cuenta el costo de enviar la tabla) o para una secuencia i.i.d. de una fuente discreta sin memoria con hasta 8 símbolos. Huffman usa desempate determinista; la extensión en bloques codifica $K^n \le 4096$ bloques para $n \le 4$; la codificación aritmética usa el codificador entero de 32 bits de Witten–Neal–Cleary con modelo estático y emite como máximo 2 bits más que la información ideal.
