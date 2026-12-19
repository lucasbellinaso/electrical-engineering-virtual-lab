# Gramática formal do `.evlm` 1.0 (candidata)

Esta é a gramática que o leitor [assets/js/evlm/parser.js](../../assets/js/evlm/parser.js) implementa. O uso de cada seção está na
[referência](README.md); as decisões, na [proposta](PROPOSTA-PADRONIZACAO.md).

## Léxico

- **Linhas:** uma instrução por linha. Dentro de `()`, `[]` e `{}` a quebra de linha é livre e não encerra a instrução.
- **Comentário:** de `%` até o fim da linha, fora de aspas e de cercas. `#` é erro (E113, "use %").
- **Nome:** letra ou `_`, depois letras, dígitos e `_`; pode ter partes separadas por ponto (`REF.y`, `conv.buck_stage`).
- **Número:** `12`, `0.707`, `.5`, `20e3`, `1e-6`. Um sufixo de unidade (`10k`, `4u7`, `1meg`) é erro (E113) com a forma científica
  sugerida (`10e3`, `4.7e-6`, `1e6`).
- **Texto:** entre `'` ou `"`; a aspa repetida escapa a aspa (`'it''s'`). Sem barra invertida: `'$\theta$'` é literal.
- **Cerca:** uma linha que começa com três ou mais crases, fora de parênteses, abre uma cerca; ela fecha numa linha só com crases, no
  mínimo tantas quantas abriram. O texto de dentro é literal e não passa pelo léxico. Cerca não fechada é erro (E113).
- **Seções reservadas:** `equations`, `events`, `initial`, `statemachine` e `domain` no começo de uma linha, sem `=` depois, abrem um
  bloco guardado como texto até o `end` que o fecha (contando `state`, `entry`, `exit`, `during`, `when`, `for`, `if`, `while`); o
  leitor responde E114 e continua.
- **Palavras de linha:** `evlm`, `model`, `end`, os nomes de seção, `variants` e `case` só têm esse papel no começo de uma linha e sem
  `=` depois; `title = ...` é uma instrução comum. `True` e `False` são erro (E113, "use true/false").

## Sintaxe (EBNF)

```ebnf
file        = version NL { NL } model { NL } ;
version     = "evlm" integer ;                                  (* maior que a versão do leitor: E113 *)
model       = "model" name NL { item } "end" NL ;              (* "model m(a, b)": E113, portas só em ports *)
item        = section | variants | reserved | fence | model | statement | NL ;
section     = section-name NL { statement | for | fence | NL } "end" NL ;
for         = "for" name "=" expr ":" expr [ ":" expr ] NL { statement | for | NL } "end" NL ;   (* início:fim ou início:passo:fim *)
reserved    = reserved-name [ name ] NL { raw-line } "end" NL ;    (* E114; aninha por state, entry, exit, during, when, for, if, while *)
reserved-name = "equations" | "events" | "initial" | "statemachine" | "domain" ;
section-name= "ports" | "requirements" | "constants" | "parameters" | "states" | "probes" | "files" | "netlist"
            | "checks" | "external" | "layout" | "wires" | "drawings" ;
variants    = "variants" name NL { NL } { case } "end" NL ;
case        = "case" expr NL { item } ;                         (* sem submodelo dentro de um case *)
statement   = name [ "(" args ")" ] "=" expr NL ;               (* nome = tipo(...); L(k) = ... é um item de array *)
fence       = ticks info NL { raw-line } ticks NL ;             (* info = linguagem [alvo] { chave=valor } *)

expr        = or ;
or          = and { "||" and } ;
and         = cmp { "&&" cmp } ;
cmp         = add { ("==" | "~=" | "!=" | "<" | "<=" | ">" | ">=") add } ;
add         = mul { ("+" | "-") mul } ;
mul         = unary { ("*" | "/" | ".*" | "./") unary } ;
unary       = ("-" | "+" | "~" | "!") unary | power ;
power       = postfix [ ("^" | ".^") unary ] ;                 (* associa à direita *)
postfix     = primary { "(" [ args ] ")" | "." name } ;         (* chamada ou índice: f(x), vo(t > 5e-3); pino de uma instância: S(2).p *)
primary     = number | text | name | "(" expr ")" | list | map ;
args        = arg { "," arg } [ "," ] ;
arg         = name "=" expr | expr ;                            (* posicionais antes dos nomeados (E105); nome repetido: E105 *)
list        = "[" [ row { (";" | NL) row } ] "]" ;
row         = expr { [ "," ] expr } [ "," ] ;                   (* espaço também separa: [0 0; 15 -20] *)
map         = "{" [ entry { "," entry } [ "," ] ] "}" ;
entry       = name ":" expr ;                                   (* {a, b} sem dois-pontos: E113, listas usam colchetes *)
```

## Colchetes pelo contexto

- **Num argumento de bloco**, `[a, b]` é uma lista de itens separados: `args=[P, Ts]` passa dois argumentos, mesmo que `P` seja uma
  matriz. `inputs=[abc]`, `choices=['srf', 'dsogi']`, `text=['linha 1', 'linha 2']`.
- **Um valor numérico** em colchetes é uma matriz: `points=[0 0; 15 -20]` tem duas linhas e duas colunas. Dentro de uma linha, espaço
  separa elementos: `[1 -2]` tem dois, `[1 - 2]` tem um.
- **Numa cerca `evls`**, `A = [P, Ts]` é a concatenação de matrizes do EEVL Scripts; o leitor do `.evlm` não lê o que está na cerca.

A árvore guarda os colchetes como linhas de itens (`{type: 'list', rows}`); quem usa o valor (o validador, a conversão para o editor)
decide pelo argumento: `listItems()` dá os itens de uma lista, e uma matriz mantém as linhas.

## Árvore

| Nó | Campos |
|---|---|
| `file` | `version`, `model`, `comments`, `errors` |
| `model` | `name`, `items` |
| `section` | `name`, `statements` |
| `statement` | `name`, `index` (num item de array), `value` |
| `variants` | `param`, `cases` (`{value, items}`) |
| `fence` | `lang`, `target`, `attrs`, `info`, `text`, `ticks` |
| `for` | `variable`, `range` (`{start, step, stop}`), `statements` |
| `reserved` | `name`, `head`, `text` |
| `call` | `callee`, `args`, `kwargs` (`{name, value}`) |
| `list` | `rows` |
| `map` | `entries` (`{key, value}`) |
| `binary`, `unary`, `group`, `name`, `number`, `string` | operador e operandos, nome, valor |

Todo nó tem `line` e `col` (contados a partir de 1). Cada erro tem `code`, `kind`, `line`, `col` e `message` em pt-BR, en ou es.

## Forma recomendada (formatador)

[assets/js/evlm/format.js](../../assets/js/evlm/format.js) escreve qualquer texto válido na forma recomendada, sem mudar a árvore nem
perder comentários:

- Recuo de dois espaços por nível; uma instrução por linha; uma linha em branco entre grupos onde havia uma ou mais.
- Chamada que passa de 120 caracteres (sem contar o comentário), ou que tem comentários dentro, quebra com um argumento por linha e
  vírgula final; uma chamada curta sem comentários fica numa linha.
- Espaços em volta de `==`, `~=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `+` e `-`; nenhum em volta de `*`, `/` e `^`; `k=v` sem espaços.
- Listas com `, `; uma linha só de números mantém espaços (`[0 0; 15 -20]`); associações `{a: b}`; textos com aspas simples.
- Comentários de fim de linha alinhados numa coluna nas linhas seguidas de mesmo recuo (até a coluna 100); o texto do comentário fica
  como foi escrito.
- O texto das cercas não muda; só o recuo acompanha o bloco.
- Um texto com erro de sintaxe volta como estava, com os erros.
