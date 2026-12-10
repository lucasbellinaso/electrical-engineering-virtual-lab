# Comparação de expressões SPICE com ngspice e Xyce — 10/12/2026

Rodada exploratória para o [roteiro de comparação](../spice-cross-check-plan.md). Mede construções e casos selecionados;
não valida compatibilidade geral do exportador.

## Ambiente e reprodutibilidade

- Windows 10 x64 (`10.0.26300`), Intel Core Ultra 7 155H, Node `v26.13.1`.
- ngspice 42, binário `ngspice_con.exe`, SHA-256 `F86062F3BB1016DCF1552A57F38954891B4E71AEE6DEFBEBDE6DE589EE55682F`.
- XyceNF 7.10.0, SHA-256 `E1F572CD2406BC04B8FBBDDBA85931346E6AB2B5F0750563848FCABECB10DFE1`.
- EEVL `fcec931898b0ab8ec9d2b58557f9310b5b66c7b9`, árvore limpa durante os ensaios.
- Netlists, saídas CSV, logs, scripts usados e resultados por ponto estão em [`evidence.zip`](spice-expression-cross-check-20261210/evidence.zip).
  SHA-256 do arquivo: `EC1E4B939FF860C3A4DBFFAE46C0F1CACA6AF37B2348C049EEBF655911DDC8B9`.
  A execução completa dos benchmarks com `SAMPLES=1` foi usada apenas como smoke de correção, sem evidência de desempenho.

## Resultados

### Math e Logic em ponto de operação — plano 3.1

O Xyce foi comparado com o EEVL em 43 expressões e seis combinações de entrada. Das 258 execuções, 247 estavam dentro
do domínio do EEVL; as 247 concordaram com a tolerância `1e-12 + 1e-9·|V|`, com erro absoluto máximo de
`1,14e-13 V`. As 11 avaliações fora do domínio não foram contadas como comparação válida. Nenhuma expressão foi
recusada pelo Xyce.

O CSV do Xyce precisa de `.PRINT ... PRECISION=15` para esta tolerância. A precisão padrão gerou diferenças de impressão
que desapareceram ao elevar a precisão; nenhuma tolerância numérica foi aumentada.

### Semântica e domínio — plano 3.2

Sondas selecionadas confirmaram `LOG(2)=log10(2)`, `IF(-0.3,1,0)=1`, `~0=1`, `~0.3=0`, `0.3&2=1`,
`0.3|2=1`, interpolação linear de `TABLE`, `LIMIT(-2,-1,1)=-1`, `SGN(0)=0` e divisão por zero igual a `1e50`.
Isso não cobre a lista completa do roteiro.

O comportamento fora do domínio diverge do EEVL e do ngspice:

| Expressão / entrada | XyceNF 7.10.0 | Resultado |
|---|---:|---|
| `SQRT(-4)` | 0 | sem erro do simulador |
| `LN(-1)` | 0 | sem erro do simulador |
| `LN(-0.3)` | `ln(0.3)` | logaritmo do módulo |
| `LOG10(-0.3)` | `log10(0.3)` | logaritmo do módulo |
| `ASIN(1.5)` | `π/2` | saturado |
| `ACOS(1.5)` | 0 | saturado |
| `1/0` | `1e50` | aviso de derivada; execução termina com sucesso |

Também foram testadas expressões sentinela com divisão por zero, potência inválida e overflow. O Xyce emitiu avisos,
mas terminou com código de sucesso e produziu uma saída finita. Não foi encontrado um mecanismo de expressão que force
uma falha da simulação quando a entrada dinâmica sai do domínio. Como o exportador não conhece os valores futuros dos
nós, rejeitar toda expressão que contenha `SQRT`, `LN`, `ASIN` ou divisão bloquearia usos válidos. O erro deve continuar
sendo reportado pelo EEVL quando sua própria avaliação detectar domínio inválido; o exportador deve manter o aviso de
dialeto não verificado e a documentação deve alertar que o Xyce pode continuar com resultado divergente. Uma validação
estática de argumentos constantes pode ser considerada separadamente; isso não protege argumentos dependentes do
circuito.

### Temperatura — plano 3.9 (sonda parcial)

O XyceNF 7.10.0 avaliou o símbolo `TEMP` em uma fonte comportamental: a saída foi `27 V` no padrão e `85 V` com
`.OPTIONS DEVICE TEMP=85`. A diretiva `.TEMP 85` foi ignorada com aviso e deixou a saída em `27 V`. Portanto, a
temperatura global do Xyce precisa ser configurada em `.OPTIONS DEVICE TEMP=...`; a grafia `.TEMP` usada em outros
dialetos não deve ser emitida como se tivesse efeito ([guia de referência do Xyce, seção 6.1.15](https://xyce.sandia.gov/files/xyce/Xyce_Reference_Guide_7.6.pdf#page=778)). A comparação térmica completa contra ngspice e EEVL segue pendente.

### `LAPLACE` exportado — plano 3.6 e caso 3.11

Foi validada a realização linear gerada pelo exportador. Um microteste também confirmou que o cartão nativo
`E … LAPLACE` foi recusado pelo Xyce; ele não é o caminho emitido pelo exportador:

| Caso | Amostras | Maior erro medido |
|---|---:|---:|
| Integrador `1/s`, AC | 31 | erro complexo relativo `8,72e-16` |
| Integrador `1/s`, rampa transiente | 1.009 | erro absoluto `1,39e-17` |
| `1/((s+1)…(s+n))`, n = 1, 3, 4, 8, AC | 21 por ordem | erro complexo relativo máximo: `6,52e-14`, `1,27e-15`, `1,11e-11`, `1,29e-10` |
| Mesmas funções, transiente | 3.008–3.009 por ordem | erro absoluto máximo: `4,99e-7`, `5,95e-8`, `1,16e-8`, `5,28e-12` (passo máximo 1 ms) |
| Entrada diferencial `v(a,b)`, AC | 21 | erro complexo relativo `6,52e-14` |
| Ganho comportamental + passa-baixas `1/(1+s)`, AC | 41 | erro complexo relativo `6,10e-16` |
| Mesmo caso, transiente | 3.009 | erro absoluto `9,99e-7` (passo máximo 1 ms) |

São referências analíticas nos casos especificados. Permanecem pendentes a varredura de convergência, polos complexos,
derivador filtrado, seno do integrador e outras opções de método e passo.

### Condição inicial e amostra inicial — plano 3.7

Com integrador exportado, `.ic` no estado interno em `-0,75 V`, entrada DC de `1 V` e `UIC`, a amostra de `t=0` mostra
`V(estado)=-0,75 V`, mas `V(saída)=0 V`; a amostra seguinte, em aproximadamente `15 µs`, mostra estado e saída em
`-0,749985 V`. Uma fonte controlada simples também apresentou entrada e saída zeradas na primeira amostra com `UIC`;
sem `UIC`, a mesma fonte começou em `1 V` e `2 V`. O manual do Xyce descreve `UIC` como início sem cálculo DC e define
como zero as variáveis não especificadas ([Users' Guide, §12.3](https://xyce.sandia.gov/files/xyce/Xyce_Users_Guide_7.6.pdf#page=194)); a sonda é consistente com isso. Não é perda da condição inicial no estado exportado. Sem `UIC`, o integrador aberto com entrada DC não tem equilíbrio finito e o ponto de operação falha; esse caso não isola a semântica de `.ic`. O teste completo de seno e variantes permanece pendente.

### Regressões existentes

Os testes opcionais de ngspice executaram **84 aprovados, 0 falhas, 0 ignorados e 0 TODO**. Os quatro harnesses Xyce
existentes executaram **45 fixtures sem falhas de validação** (7 lineares, 22 estendidos, 9 Gummel–Poon e 7 de
componentes principais). Foram rodados sem aquecimentos e com uma amostra por fixture; esses números não servem para
comparar desempenho.

### Reexecução local da revisão do PR — 10/12/2026

Após instalar o pacote Windows ngspice 42, a revisão repetiu os testes no checkout `fef341b988e720deddccfb08550b58e85547367f`
(branch do PR), com Node `v26.13.1`, Windows 10 x64 (`10.0.26300`) e Intel Core Ultra 7 155H. O executável
`%LOCALAPPDATA%\Programs\ngspice-42\Spice64\bin\ngspice_con.exe` tinha o SHA-256 registrado acima e passou uma
execução batch simples (`V1 a 0 1`, `R1 a 0 1k`, ponto de operação: `V(a)=1 V`).

- `node --test tests/netlist-dialect.test.mjs tests/laplace-source.test.mjs tests/laplace-dialect.test.mjs tests/logic-smooth.test.mjs tests/editor-delay-block.test.mjs`: **45 aprovados, 0 falhas, 1 ignorado**. O teste de XSPICE `s_xfer` foi ignorado porque `analog.cm` não foi instalado; `NGSPICE_CODEMODELS` ficou sem definir. A comparação de blocos em ponto de operação repetiu 247 valores, com erro absoluto máximo `5,33e-15 V` e erro relativo máximo `1,46e-15`.
- `npm.cmd test`: **6.643 aprovados, 0 falhas, 3 ignorados, 0 TODO**; o `scripts/check.mjs` também passou (815 scripts JS, 176 arquivos JSON, 992 links locais, 24 entradas de catálogo e 294 chaves de tradução por idioma).

Essas reexecuções confirmam os testes disponíveis sem XSPICE neste checkout; não substituem a cobertura ainda pendente listada abaixo.

## Ainda falta no roteiro

- Curvas DC com entradas variáveis, transientes comportamentais fora de `LAPLACE` e temperatura.
- AC comportamental de `Gain`, `Product`, `Divide`, funções e não diferenciabilidades; portas suavizadas e `vs=0`.
- Delay, latches e flip-flops exportados, inclusive instâncias `.subckt`.
- Convergência do integrador com vários passos/métodos e seno com `y0`.
- A matriz completa de microtestes e os casos de domínio/convergência em todos os simuladores.
- LTspice e PSpice permanecem sem execução.

Os resultados desta rodada não alteram o estado global do exportador para `xyce`: o diagnóstico `dialect-unverified`
deve permanecer até a cobertura do roteiro ser suficiente.
