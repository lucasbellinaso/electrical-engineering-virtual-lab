# Padronização da linguagem `.evlm`

Estado: **proposta para decisão**. Nada aqui é lido pelo Fast Sim ainda; a sintaxe lida hoje está em [FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md).
A referência ([README.md](README.md)) e os exemplos ([examples/pll_lab.evlm](examples/pll_lab.evlm) e [examples/buck_isr.evlm](examples/buck_isr.evlm)) já estão escritos nesta forma, para ver o resultado inteiro.

Objetivo: uma regra só para todo o arquivo, com a forma de chamada do Python onde ela ajuda, e o resto igual ao EEVL Scripts, que a
pessoa já escreve dentro das cercas. Quanto menos formas de linha, menos uma IA erra.

## 1. A regra

1. **Toda linha de conteúdo tem a mesma forma:** `nome = tipo(argumentos)`. Vale para portas, constantes, parâmetros, estados, pontas
   de prova, verificações (`checks`), componentes, posições, fios, desenhos, símbolo e as linhas do nível do modelo (`title`, `simulation`, `analysis`, bibliotecas).
   O `tipo` diz o que a linha é, então a linha se entende sozinha, sem olhar o cabeçalho da seção.
2. **Argumentos como no Python:** primeiro os posicionais, depois os nomeados (`chave=valor`), em qualquer ordem. Cada tipo diz quais
   posicionais aceita (o valor de um `param`, as opções de um `choice`, as duas pontas de um `wire`); o resto é sempre nomeado.
   Pinos de componente são sempre nomeados.
3. **Valores são expressões do EEVL Scripts:** números (`1e3`, `0.707`), matrizes (`[1 2; 3 4]`), `pi`, `inf`, `sqrt(2)`, nomes de
   parâmetros e comparações (`method=='dsogi'`). Assim o que vai num valor é o mesmo que vai no `init`.
4. **Seções agrupam linhas do mesmo tipo** e fecham com `end`. A seção é organização: o leitor confere que o tipo combina com ela.
5. **Código vai entre cercas** do Markdown (`` ```evls init ``, `` ```c PI1 ``). Dentro delas o texto é literal.

## 2. Escolhas de base

| Assunto | Decidido na proposta | Por quê |
|---|---|---|
| Fim de bloco | `end` | Igual ao EEVL Scripts; não depende de recuo, então colar, mover ou editar um trecho no meio do arquivo não muda o sentido. Recuo errado é o erro mais comum de IA em arquivo longo. |
| Comentário | `%` até o fim da linha | Igual ao `.evls` (lá `#` não é comentário). Um caractere só nos dois arquivos. |
| Texto | `'aspas simples'`; `"duplas"` também valem; aspa repetida escapa (`'it''s'`) | Igual ao EEVL Scripts. Sem barra invertida: `'$\theta$'` é LaTeX literal. |
| Lógicos | `true` / `false` | Igual ao EEVL Scripts e ao JSON. |
| Números | `10e3`, `1e-6`; sem sufixos (`10k`, `1u`) | `m` e `M` confundem (mili ou mega); notação científica é inequívoca. |
| Listas de números | matriz `[x y; x y]` | É o valor que o EEVL Scripts entende; serve para pontos, vias e vetores. |
| Listas de texto | `{'linha 1', 'linha 2'}` | Célula do EEVL Scripts; não exige linhas do mesmo tamanho, como `['a'; 'b']` exigiria. |
| Condições | `==`, `~=`, `&&`, `\|\|` | Iguais às do EEVL Scripts; `variant` e `when=` usam a mesma expressão. |
| Idiomas | `text(pt_BR='...', en='...')` | Argumento nomeado; o código do idioma troca `-` por `_` (`pt_BR` = `pt-BR`). |
| Versão | primeira linha `evlm 1` | É uma marca de arquivo, como `%YAML 1.2`: tem de ser lida antes de qualquer outra regra. |

## 3. Antes e depois, seção por seção

### Cabeçalho, título e descrição
```
% antes                                  % depois
model pll_lab(abc, theta, f, en)          model pll_lab(abc, theta, f, en)
  title pt-BR 'PLL de laboratório'          title = text(pt_BR='PLL de laboratório', en='Lab PLL')
  title en 'Lab PLL'                        description = text(pt_BR='...')
```
O cabeçalho `model nome(portas)` fica como está (igual a `function` do EEVL Scripts e `def` do Python).

### `ports`
```
% antes                                  % depois
ports                                     ports
  electrical vin, vout                      vin = electrical()
  input abc                                 vout = electrical(net=n1)        % liga a porta a outra rede
  output theta, f                           abc = input(label='Tensões de fase')
  enable en  outputs=hold  states=hold      theta = output(unit='rad')
  trigger sync  edge=rising                 en = enable(outputs='hold', states='hold')
end                                         sync = trigger(edge='rising')
                                          end
```
Tipos: `electrical`, `mechanical`, `thermal`, `input`, `output`, `enable`, `trigger`. Uma porta por linha.

### `constants` e `parameters` (forma 3, já decidida)
```
% antes                                                     % depois
Kp = 177.7   when(method='srf') group='PI'  % [rad/s] Ganho  Kp = param(177.7, unit='rad/s', when=method=='srf', group='PI', label='Ganho')
method = 'srf'  choice('srf', 'dsogi')       % Método        method = choice('srf', 'dsogi', label='Método')
showLock = true  check                                       showLock = check(true, label='Mostrar locked')
Ts = -1  sample                              % [s] Período   Ts = sample(-1, unit='s', label='Período')
k = 1.41421356                                               k = const(sqrt(2), unit='-', label='Fator de pico')
```
`const` só em `constants`; os demais só em `parameters`. O leitor recusa no lugar errado, com mensagem clara.

### `states` e `probes`
```
% antes                                  % depois
states                                    states
  S1 = [0 0]                                S1 = state([0 0])
end                                       end
probes                                    probes
  vo = n3:v,i                               vo = probe(net=n3, vars={'v', 'i'})
end                                       end
```

### `netlist`, desabilitar e passar direto
```
% antes                                          % depois
RX = resistor(p=vo, n=0, R=1e3) disabled          RX = resistor(p=vo, n=0, R=1e3, disabled=true)
FILT = gain(u=x, y=xf, K=0.5) bypass              FILT = gain(u=x, y=xf, K=0.5, bypass=true)
```
A linha do componente já estava na forma de chamada; só as marcas viram argumentos nomeados. `disabled` e `bypass` ficam reservados
(nenhum componente pode ter parâmetro com esses nomes).

### Nível do modelo: simulação, análise e bibliotecas
```
% antes                                          % depois
simulation tStop=0.02 dt=1e-5                     simulation = transient(tStop=0.02, dt=1e-5)
analysis                                          analysis = ac(input=REF.y, amp=0.1, out='vo', fstart=10, fstop=10e3, points=40)
  type = ac
  ac input=REF.y amp=0.1 out='vo' ...
end
library                                           conv = library('lib/conversores.evlm')
  conv = 'lib/conversores.evlm'
end
```
Tipos de `analysis`: `op()`, `dc(...)`, `ac(...)`, `transient()` (o padrão, que pode ser omitido).

### `variant`
```
% antes                                  % depois
variant method='srf'                      variant method == 'srf'
  netlist ... end                           netlist ... end
end                                       end
```
A condição é a mesma expressão de `when=`.

### Desenho: `layout`, `wires`, `drawings`
```
% antes                                          % depois
V1 at (60, 160) rot 90                            V1 = place(x=60, y=160, rot=90)
W1 from V1.p to X1.vin via (60, 120)              W1 = wire(V1.p, X1.vin, via=[60 120])
junction J1 at (480, 110)                         J1 = junction(x=480, y=110)
label NL1 net_label 'Vbus' at (320, 120) mirror   NL1 = net_label('Vbus', x=320, y=120, mirror=true)
TXT1 = note(text=['a'; 'b']) at (200, 380)        TXT1 = note(text={'a', 'b'}, x=200, y=380)
```
Uma IA não precisa escrever nada disso: a página posiciona e roteia sozinha, então coordenadas nunca são um problema para quem
escreve o modelo. As seções de desenho existem para guardar o que a pessoa ajeitou à mão.
Posição, rotação e espelho são sempre `x=`, `y=`, `rot=`, `mirror=`, em todo lugar. Uma ponta de fio é `Comp.pino`, `J1` ou um ponto
`[x y]`; as vias são uma matriz com um vértice por linha.

### `checks` (novo): o modelo prova que funciona
Resultados esperados que a página confere depois de cada simulação. Um modelo escrito por IA chega com a prova junto: quem abre vê
na hora se o que ele promete acontece.
```
checks
  c1 = steady('vo', min=11.8, max=12.2, after=5e-3, label='Saída regulada')
  c2 = settle('vo', within=0.02, before=4e-3)
  c3 = peak('iL', max=8)
  c4 = rms('iL', target=2.4, tol=0.05, after=5e-3)
  c5 = expect('max(abs(vo(t > 5e-3) - Vref)) < 0.3', label='Erro pequeno')
end
```
- O primeiro argumento é o sinal: nome de uma ponta de prova ou de uma rede, entre aspas.
- `after=` e `before=` limitam a janela de tempo (em segundos). Tipos: `steady` (fica entre `min` e `max`), `settle` (entra na faixa
  de ±`within` do valor final antes de `before`), `peak` (máximo e mínimo), `rms` e `mean` (`target` com `tol` relativa, ou
  `min`/`max`), `overshoot` (`max` relativo), `expect` (uma expressão do EEVL Scripts, como texto, avaliada com os sinais e `t`).
- **Se um falha:** a simulação termina normalmente; o editor marca a linha do check com ✗, o valor medido e o limite; o painel de
  resultados lista os checks com ✓ ou ✗. Pelo EEVL Scripts, `r = simulate('modelo.evlm')` devolve `r.checks` (nome, passou, valor);
  `simulate(..., strict=true)` para com erro no primeiro que falhar, para usar em testes e provas.
- `checks` também pode ficar dentro de uma `variant`, para verificar só aquela implementação.

### `external` (símbolo do bloco)
```
% antes                                          % depois
size 120 x 80                                     symbol = box(width=120, height=80, label='PLL')
label 'PLL'                                       abc = pin(side='left', order=1)
port abc left 1                                   L1 = line(points=[0 0; 30 -20], x=30, y=50)
draw L1 = line(points=[0 0; 30 -20]) at (30, 50)
```
Os desenhos do símbolo usam os mesmos tipos e argumentos da seção `drawings`.

### Cercas de código
Ficam como estão: `` ```evls init ``, `` ```evls functions ``, `` ```evls post ``, `` ```c PI1 ``, `` ```c file=limit.c ``,
`` ```base64 file=x.wasm sha256=... ``. Depois da linguagem vem o alvo (um nome) ou pares `chave=valor` sem aspas, como no Markdown.

## 4. Escolhas que ficam com você

1. **Comentário `%` ou `#`.** Proponho `%`, igual ao `.evls`. `#` é o do Python e de quase todo arquivo de configuração, mas aí o
   modelo e o script teriam comentários diferentes no mesmo arquivo.
2. **Lógicos `true`/`false` ou `True`/`False`.** Proponho `true`/`false`, iguais ao EEVL Scripts. Uma IA treinada em Python às vezes
   escreve `True`; o leitor pode aceitar as duas e salvar em minúsculas.
3. **Configurações das análises que não são a padrão.** Na proposta, `analysis = ac(...)` guarda só a análise escolhida; os valores
   que a pessoa preencheu para `dc` ficam fora do arquivo. A alternativa é uma linha por tipo, com uma marca de padrão:
   `analysis = ac(..., default=true)` e `dc = dc(...)`. Mais completo, uma regra a mais.
4. **Sufixos de unidade nos números (`10k`, `4u7`).** Proponho não aceitar: só notação científica. A alternativa é aceitar ao ler e
   sempre salvar em notação científica.

## 5. O que muda na implementação

O leitor e o impressor do Fast Sim ([text-model.js](../../assets/js/fastsim/text-model.js)) passam a falar a forma nova numa PR
própria, depois desta decisão. Como o Fast Sim ainda é experimental, a forma antiga pode deixar de ser lida.
A PR #483 (salvar e abrir `.evlm` com fios, desenhos e análise) usa a forma antiga; ela pode entrar como está e ser convertida
junto com o resto.
