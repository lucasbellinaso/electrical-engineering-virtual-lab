# Linguagem `.evlm`: referência para escrever modelos

Estado: **proposta em demonstração**. Parte da sintaxe já é lida pelo Fast Sim (marcada **[hoje]**, ver [FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md); **[PR #483]** = lida depois dessa PR);
o restante (marcado **[proposta]**) ainda não é lido por nenhum aplicativo e serve para revisar o desenho da linguagem antes da implementação.
Página de demonstração com cores: `experiments/evlm-demo/index.html`. Exemplos completos: [examples/pll_lab.evlm](examples/pll_lab.evlm) e
[examples/buck_isr.evlm](examples/buck_isr.evlm).

Este texto também é o guia para IAs que escrevem modelos: as regras abaixo bastam para produzir um arquivo válido.

## 1. Regras de ouro (para quem escreve, pessoa ou IA)

1. **Escreva só o que define a simulação:** cabeçalho, `ports`, `parameters`, scripts, `netlist`, `simulation` e, se precisar, `analysis`.
   **Não escreva `layout`, `wires` nem `drawings`**: o desenho é opcional; a página posiciona e roteia sozinha, e a pessoa ajeita e salva.
2. **Use pinos nomeados** na netlist: `R1 = resistor(p=a, n=b, R=1e3)`, nunca posicionais.
3. **Todo código vai entre cercas** (`` ```evls init `` … `` ``` ``, `` ```c PI1 `` … `` ``` ``). Dentro da cerca o texto é literal: `end`, `%`
   e aspas pertencem ao código, não ao `.evlm`.
4. **Base64 e hashes são calculados pela página:** não os invente. Escreva o código-fonte C; a página compila.
5. **Nomes de rede** (`a`, `vo`, `n1`) ligam pinos: o mesmo nome = o mesmo nó. `0` e `gnd` são a referência.
6. **Comentários** começam com `%` e vão até o fim da linha (fora das cercas).

## 2. Estrutura do arquivo

```
evlm 1   % EEVL 1.1.183                  ← versão do formato [proposta]
model nome(porta1, porta2, ...)          ← o modelo principal; as portas do cabeçalho são as do símbolo
  title pt-BR '...'                      ← [hoje] título e descrição por idioma
  description en '...'
  library ... end                        ← [proposta] outros .evlm usados por referência
  ports ... end                          ← [hoje] tipos das portas; enable/trigger [proposta]
  constants ... end                      ← [hoje] valores fixos (protegidos: fora da janela do bloco)
  parameters ... end                     ← [hoje] valores da janela; atributos da janela [proposta]
  states ... end                         ← [hoje]
  probes ... end                         ← [hoje] pontas de prova
  ```evls init ... ```                   ← [proposta: cercas] script de inicialização (hoje: init ... end)
  ```evls functions ... ```              ← funções usadas pelos blocos script/nlss
  ```evls post ... ```                   ← script depois da simulação
  netlist ... end                        ← [hoje] instâncias; disabled/bypass [proposta]
  variant param='valor' ... end          ← [proposta] implementações alternativas
  simulation chave=valor ...             ← [hoje] uma linha
  analysis ... end                       ← [PR #483] tipo de análise padrão
  external ... end                       ← [hoje] lado das portas; size/label/draw [proposta]
  layout ... end                         ← [hoje] opcional: posição dos componentes
  wires ... end                          ← [hoje] opcional: fios, junções, rótulos
  drawings ... end                       ← [PR #483] opcional: desenhos e notas
  model sub(...) ... end                 ← [hoje] submodelos (um nível)
  ```c BLOCO``` / ```c file=x.c``` / ```base64 file=x.wasm sha256=...```   ← [proposta] código C e binários
end
```

A ordem das seções é livre; cada uma aparece no máximo uma vez por modelo (exceto `title`, `description`, `variant`, `model` e cercas).

## 3. Seções

### Versão [proposta]
Primeira linha: `evlm 1`. O leitor recusa uma versão maior que a sua, com mensagem clara. O comentário depois dela é livre (quem salvou).

### `ports`
```
ports
  electrical vin, vout, gnd        % nó elétrico (tensão e corrente já vêm da porta)
  mechanical shaft                 % eixo (velocidade e torque)
  thermal case                     % nó térmico
  input ref                        % sinal de entrada (o bloco lê)
  output y                         % sinal de saída (o bloco escreve)
  enable en  outputs=hold  states=hold    % [proposta] roda enquanto en > 0,5
  trigger sync  edge=rising               % [proposta] roda uma vez a cada borda
end
```
- Porta = rede de mesmo nome; `vin=n1` liga a porta a outra rede.
- O editor recusa misturar porta elétrica com sinal ou domínios físicos diferentes; uma rede de sinal tem uma só saída.
- **enable** [proposta]: desligado, as saídas mantêm o valor (`hold`) ou voltam ao inicial (`reset`); os estados idem ao religar.
- **trigger** [proposta]: `edge=rising|falling|both`; só blocos discretos dentro. Ideal para imitar a interrupção de um microcontrolador.

### `constants` e `parameters`
```
constants
  k = 1.41421356                    % protegida: não aparece na janela do bloco
end
parameters
  method = 'srf'   choice('srf', 'dsogi')                  % Método
  f1 = 60          min=1  max=1000  group='Rede'           % [Hz] Frequência nominal
  Kp = 177.7       when(method='srf')  group='PI'          % [rad/s] Ganho
  showLock = true  check                                   % Mostrar locked
  Ts = -1          sample                                  % [s] Período (-1 = Herdar)
end
```
- **[hoje]** `nome = valor % [unidade] descrição`. O valor é número, matriz `[1 2; 3 4]`, `inf` ou `pi`.
- **[proposta]** atributos entre o valor e o comentário, iguais aos dos blocos prontos (ex.: PLL):
  `choice(...)` lista, `check` caixa de marcar, `min=`/`max=`, `group='...'` aba ou grupo, `when(param='valor')` só aparece nessa condição,
  `sample` usa o seletor Contínuo | Discreto com Herdar (`-1`).
- Cada instância roda o `init` num workspace próprio, com os parâmetros dela.

### Scripts em cercas [proposta]
````
```evls init
Ts = 1/fsw;
Kpi = [Kp Ki Ts];
```
````
- Linguagens: `evls` (EEVL Scripts) para `init`, `functions` e `post`; `c` para código C.
- A cerca fecha numa linha só com crases, no mínimo tantas quantas abriram. Se o código tiver ```` ``` ````, abra com quatro.
- **[hoje]** o Fast Sim ainda usa `init` … `end` sem cerca; a forma antiga continuará sendo lida.

### `netlist`
```
netlist
  V1 = vdc(p=vin, n=0, V=Vdc)
  X1 = conv.buck_stage(vin=vin, g=gate, vout=vo, gnd=0)   % instância de modelo da biblioteca
  CTL = script(u1=e, y1=d, fn='pictl', Ts=Ts, args='P', nin=1, nout=1)
  RX = resistor(p=vo, n=0, R=1e3) disabled                 % [proposta] fora da simulação
  FILT = gain(u=x, y=xf, K=0.5) bypass                     % [proposta] entrada vai direto para a saída
end
```
- `ID = tipo(pino=rede, ..., parâmetro=valor, ...)`. Parâmetros numéricos são expressões do EEVL Scripts (`R=Rs*2`); de texto, entre aspas.
- Tipos: os da biblioteca do Fast Sim ([FAST-SIM.md](../FAST-SIM.md) seção 4), `sub.<chave>` ou `<chave>` de um submodelo, `lib.<modelo>` de uma biblioteca.
- **disabled** [proposta]: o componente sai da simulação; pino que fica solto gera aviso. **bypass**: só blocos de sinal com uma entrada e uma saída.

### `variant` [proposta]
```
variant method='srf'
  netlist ... end
  ```evls functions ... ```
end
```
Uma escolha da janela seleciona a variante. Portas, parâmetros e símbolo são comuns; cada variante tem a sua netlist e os seus scripts.

### `library` [proposta]
```
library
  conv = 'lib/conversores.evlm'      % caminho relativo a este arquivo
end
```
Instâncias `conv.<modelo>` usam o modelo do outro arquivo; mudanças lá valem para todas. "Salvar como pacote único" copia a biblioteca para
dentro do arquivo, com hash, para provas offline.

### `simulation` e `analysis`
```
simulation tStop=0.02 dt=1e-5 decimation=5
analysis
  type = ac
  ac input=REF.y amp=0.1 out='vo' fstart=10 fstop=10k points=40
end
```
`analysis` é o padrão do modelo (só no modelo principal, só quando difere da simulação no tempo); quem simula pelo EEVL Scripts pode
sobrescrevê-lo. Tipos: `op`, `dc`, `ac`, `tran`.

### `external` (símbolo do bloco)
```
external
  size 120 x 80                        % [proposta]
  label 'PLL'                          % [proposta] (hoje: symbol label 'PLL')
  port abc left 1                      % [hoje] lado e ordem de cada porta
  draw L1 = line(points=[0 0; 30 -20; 60 0]) at (30, 50)    % [proposta] desenho no símbolo
end
```
Sem `external`, o símbolo é gerado das portas: entradas à esquerda, saídas à direita.

### Código C e binários [proposta]
````
```c PI1                     ← corpo do bloco simple_c PI1 (entradas e saídas pelos nomes dos pinos)
float e = vref - vo;
d = 0.05f * e;
```
```c file=limit.c            ← arquivo .c/.h do projeto, usado por c_function(file='limit.c')
#include "limit.h"
```
```base64 file=observer.wasm sha256=...   ← binário de uma caixa-preta blackbox(file='observer.wasm'); a página gera
AGFzbQEAAAA=
```
````

### Desenho (opcional): `layout`, `wires`, `drawings`
Escritos pela página ao salvar; uma IA não precisa escrevê-los. Sintaxe em [FAST-SIM-TEXT.md](../FAST-SIM-TEXT.md) (seções 7, 10 e
"Desenhos e notas"): `R1 at (240, 80) rot 90`, `W3 from R1.n to AM1.p via (320, 100)`, `TXT1 = note(text=['linha'; 'linha']) at (x, y)`.

## 4. Erros comuns

| Erro | Certo |
|---|---|
| Pinos posicionais `resistor(a, b, 10)` | `resistor(p=a, n=b, R=10)` |
| Script sem cerca contendo `end` de `if`/`function` | Script dentro de `` ```evls functions `` … `` ``` `` |
| Cerca não fechada ou fechada com menos crases | Linha só com ```` ``` ```` (ou mais crases, se abriu com mais) |
| Texto de parâmetro sem aspas `fn=pictl` | `fn='pictl'` |
| Dois blocos escrevendo a mesma rede de sinal | Uma saída por rede; use outro nome de rede |
| Misturar porta elétrica e sinal na mesma rede | Use um sensor (`voltmeter`, `ammeter`) ou uma fonte controlada |
| Inventar base64, hash ou coordenadas de fios | Deixe para a página; escreva só o código e a netlist |
| Constante que a pessoa precisa ajustar | Ponha em `parameters`; `constants` ficam fora da janela |
| `bypass` em bloco com duas entradas | Só blocos de sinal com uma entrada e uma saída |
| Bloco contínuo dentro de modelo com `trigger` | Só blocos discretos num subsistema disparado |

## 5. Exemplo mínimo completo

````
evlm 1
model rc_pi
  parameters
    R = 1e3      min=0  % [ohm] Resistência
    C = 1e-6     min=0  % [F] Capacitância
    Kp = 0.5     group='PI'  % [-] Ganho proporcional
  end
  ```evls init
  Ts = 1e-4;
  ```
  ```evls functions
  function u = pi1(e, t, K)
    persistent xi = 0
    xi = xi + K(2)*e;
    u = K(1)*e + xi;
  end
  ```
  netlist
    V1 = vcontrolled(p=a, n=0, u=u)
    R1 = resistor(p=a, n=vc, R=R)
    C1 = capacitor(p=vc, n=0, C=C)
    VM = voltmeter(p=vc, n=0, v=y)
    REF = constant(y=r, value=1)
    ERR = sum(u1=r, u2=y, y=e, signs='+-')
    CTL = script(u1=e, y1=u, fn='pi1', Ts=Ts, args='[Kp 0.01]', nin=1, nout=1)
    P1 = probe(u=y, name='vc')
  end
  simulation tStop=0.02 dt=1e-5
end
````
