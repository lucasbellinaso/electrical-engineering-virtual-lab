# Tabela de tipos do runtime (semente da inferência da fase 5)

`type-table.json` é gerada por `tests/script-runtime-types.test.mjs`, o teste de propriedade do requisito 2
([SCRIPT-STUDIO.md](../../../docs/SCRIPT-STUDIO.md) 1.1, 6.1 e 7): o tipo do resultado depende só dos tipos dos
argumentos, nunca dos valores. O teste avalia cada combinação de tipos de entrada com 30 conjuntos de valores
(PRNG com semente fixa; negativos, zero, -0, inteiros, frações, valores enormes e minúsculos, NaN, Inf) e exige o
mesmo tipo de resultado em todas as avaliações que não dão erro.

Regenerar: `UPDATE_SNAPSHOTS=1 node --test tests/script-runtime-types.test.mjs`. Sem a variável, o teste compara com o
arquivo e falha se mudar o tipo de uma combinação já registrada. Funções novas no registro (ainda ausentes do arquivo)
só geram um aviso, para não quebrar trabalho em paralelo: regenere para incluí-las.

## Tipo de um valor

`<classe> <complexidade> <forma>`, por exemplo `double real row`. Para `sys` a classe é `sys` e a forma é nout x nin.

- classe: `double`, `logical`, `char`, `sys`;
- complexidade: `real` ou `complex` (complexo 1x1 continua complexo; nunca volta a real);
- forma: `scalar` (1x1), `row` (1xn, n diferente de 1), `column` (nx1), `matrix`, `empty` (algum lado 0).

## Tipos de entrada (`types`)

| Id | Tipo |
| --- | --- |
| `rs` `rr` `rc` `rm` | real: escalar, linha (1xn), coluna (nx1), matriz (mxn, m e n em 2..3) |
| `e00` `e10` | vazio 0x0 e 1x0 (double) |
| `cs` `cr` `cc` `cm` `ce` | complexo: escalar, linha, coluna, matriz, vazio 0x0 |
| `ls` `lr` `lm` | lógico: escalar, linha, matriz |
| `chs` `ch` `ch0` | char: um caractere, texto de 2 a 4 caracteres, `''` |
| `rr2` | linha 1x2 (vetor de dimensões, só em argumentos de tamanho) |
| `colon` | o `:` mágico (só em índices) |
| `sg` `sd` `sx` `sy` | sistema (`sys`): SISO contínuo (tf, zpk ou ss), SISO discreto, ss 2x2, ss 2x1 (só em funções de controle) |

## Formato do arquivo

```json
{
  "format": 1,
  "types": { "rs": "real scalar (number)" },
  "ops":       { "<operador>": { "<tipo do resultado>": ["<entradas>", "..."] } },
  "concat":    { "horzcat2": { "...": ["rs,rr"] } },
  "functions": { "<função>": { "...": ["rs"] } }
}
```

Para cada operador (`plus`, `mtimes`, `eq`, `transpose`, ...) ou função do registro, as chaves são o tipo do resultado e
os valores listam as combinações de entrada (ids separados por vírgula, na ordem dos argumentos; `()` é a chamada sem
argumentos) que dão aquele resultado. Só entram combinações que tiveram ao menos uma avaliação sem erro; as que sempre
dão erro (por exemplo `and` com complexo) ficam de fora, o que também é informação para a inferência.

- Função com várias saídas: o nome ganha `/n2`, `/n3` (`max/n2` = `[m, i] = max(...)`); o resultado é `saída1 | saída2`.
- Função cuja forma depende de valores (`zeros(n, m)`, `linspace(a, b, n)`, `repmat`, `sum(A, dim)`, `find`,
  `max(A, [], dim)`, `sprintf`, ...): o resultado vem como `double real row (shape depends on values)`, quer dizer,
  classe e complexidade são garantidas, a forma não. A lista dessas funções é `FUNCTION_SPECS` no teste; a forma de
  `size(A, dim)` segue o TIPO de `dim`, e por isso é checada normalmente.
- Funções com 3 ou mais argumentos usam um subconjunto fixo (semente) de 300 combinações, não o produto completo.
- Indexação (`subsref`, `subsasgn`, `colon`) é verificada pelo teste (classe e complexidade) mas não entra na tabela.

## Manutenção

Funções novas no registro entram sozinhas, com todos os tipos em todos os argumentos. Se uma função precisa de argumentos
especiais (tamanhos, handles, `sys`), acrescente uma entrada em `FUNCTION_SPECS` no teste. Violações conhecidas ficam em
`KNOWN_VIOLATIONS` (e nas listas vizinhas); o teste falha quando uma entrada listada deixa de reproduzir.

## Notas da fase 3 (registro com 213 funções)

- Funções de controle (`tf`, `ss`, `step`, `lqr`, ...) têm especificação própria (`FUNCTION_SPECS`) com os tipos `sg/sd/sx/sy`; a
  forma de saídas cujo tamanho é a ordem do sistema (`pole`, `tfdata`, `step`, ...) é marcada como dependente de valores.
- `expm` e `lsim` recebem também valores enormes: `expm` não retornava para normas acima de ~9e307 (corrigido; `FORMER_HANGS`
  é a regressão, verificada em processo filho). `rand`, `randn` e `randi` entram no teste mesmo sendo impuras.
- Listas do teste: `KNOWN_VIOLATIONS` guarda só os casos **aceitos** (inerentes, com a justificativa em cada entrada: forma de texto,
  `null`, `orth`, `roots`, `polyder`, `diff`, `deconv`, `residue`); `KNOWN_METADATA_MISMATCHES` e `KNOWN_CRASHES` estão vazias (achados
  corrigidos, ver docs/SCRIPT-RUNTIME.md); os antigos laços infinitos do core estão em `FORMER_HANGS` (regressão). Metadados por saída: campo `outputs` do registro. `lqe` e `dlqe` não são exercitadas com sucesso
  (`KNOWN_UNCOVERED`).
- Depuração: `TYPES_ONLY=<função>` roda só uma função; `TYPES_TRACE=<função>` imprime cada chamada antes de executá-la (a última
  linha é a que trava); `TYPES_TIMING=1` mostra o tempo por função; `TYPES_DUMP=1` imprime todos os achados e as chamadas lentas
  (> 100 ms; o teste falha acima de 2 s).
