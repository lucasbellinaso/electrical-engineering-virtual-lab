# Fonte shunt comandada na RMS (inversores no estilo WECC)

Liga a rede fasorial da região SEP ao tempo do FastSim: o controle é desenhado **fora** da região, com os blocos e scripts que o FastSim já tem (PI, limitador, atraso, tabela, comparador, script com estados), e fala com a rede por duas pontas: medidas de fasor que saem como sinais reais e um comando que aciona uma fonte shunt dentro da região. Não existe bloco "inversor": o controle é o que o usuário monta.

## O que existe

- **Fonte shunt** (`rms_inverters`, uma por linha, em barra que não tem máquina nem outra carga):
  - `INV1: bus=<barra> kind=current P=1.5e6 Q=3e5 g=0 b=0`: fonte de corrente ideal em paralelo com a admitância `g + jb` (S).
  - `INV2: bus=<barra> kind=voltage P=1e6 Q=0 r=1.5 x=6`: fem atrás da impedância série `r + jx` (Ω). Equivale a uma fonte de corrente `E/Z` com admitância `1/Z` em paralelo (Norton), que é como o motor a resolve.
  - `P` e `Q` (W, var; positivos = geração) são o ponto de partida: o fluxo os trata como geração constante na barra e a partida da dinâmica é esse equilíbrio.
- **Medidas** (redes de sinal chamadas `<id>_<sinal>`, produzidas pela região): `vre`, `vim`, `vmag`, `vang` (fasor da tensão da barra, pu do sistema e rad); `itre`, `itim` (corrente injetada na rede, pu); `ipt`, `iqt` (essa corrente no eixo da tensão, com `iqt > 0` injetando Q, convenção WECC); `P`, `Q` (pu). Só as redes que algum bloco usa são criadas.
- **Comandos** (redes `<id>_<sinal>` lidas pela região, em pares completos, de um só referencial): na fonte de corrente, `ire`, `iim` (referencial da rede) ou `ip`, `iq` (eixo da tensão: `I = e^{jθ}(ip − j·iq)`, `θ` = ângulo da tensão da última amostra); na de tensão, `ere`, `eim` ou `ed`, `eq` (`E = e^{jθ}(ed + j·eq)`). O comando é a corrente da fonte ideal (ou a fem), e a corrente que chega à rede é essa menos `Y·V`.
- Sinais de saída da região para gráficos: `<id>.vre … <id>.iqt` (pu, rad), `<id>.P` (W), `<id>.Q` (var).
- Um PLL é feito pelo usuário com os mesmos blocos, a partir de `vre` e `vim`, comandando em referencial da rede (`ire`, `iim`).

## Decisões

1. **Referencial de ângulo.** Os fasores estão no referencial da rede (o do fluxo de partida: o ângulo zero da fonte de referência da ilha, ver a máquina de referência em `SEP-RMS-ANATEM.md`), que gira na frequência nominal. O eixo "da tensão" usa o ângulo medido na última amostra, como um PLL ideal com atraso de uma amostra; quem quer um PLL real comanda no referencial da rede.
2. **Laço algébrico.** A rede, o regulador e a fonte formam um laço algébrico (a tensão depende da corrente injetada, e o controle lê a tensão). O motor **não itera**: o controlador amostra a rede no fim do passo anterior e o comando fica retido (ordem zero) até a próxima amostra, como num controle digital. O atraso é de um período de amostragem.
3. **Período do controlador (`rms_control_dt`).** Vazio ou 0 = o passo da RMS. Se for menor, os instantes de amostragem passam a ser eventos da integração: a rede avança em passos de até esse período e a tela mostra o aviso `rms-control-fast` (a simulação fica mais lenta; controles com constantes de tempo bem abaixo da dinâmica eletromecânica, como malhas de corrente, só são representados como comando retido entre amostras, não como dinâmica de rede de milissegundos).
4. **Partida.** O fluxo fixa a injeção; o motor roda o controle parado nas medidas de partida até as saídas assentarem e **exige** que o comando de regime seja o que o fluxo pede. Se não for, a mensagem `rms-control-init-command` diz o valor esperado de cada comando (um por vez), em pu.
5. **Duas formas de usar, com o mesmo motor.** (a) Na tela: `sep_shunt_current` (fonte de corrente com G e B em paralelo), `sep_shunt_voltage` (fonte de tensão com R e X em série) e `sep_phasor_meter` estão na paleta da SEP, dentro de uma região RMS; os pinos de sinal (comandos `ire/iim` ou `ip/iq`, `ere/eim` ou `ed/eq`, e medidas `vre vim vmag vang itre itim ipt iqt P Q`) ligam por fio aos blocos fora da região. Os parâmetros de partida são `P0` e `Q0` (não `P` e `Q`, que são pinos de medida). (b) Em texto: `rms_inverters` e redes de nome `<id>_<sinal>`. Conferido por `tests/sep-rms-inverter-drawn.test.mjs` (mesmo resultado das duas formas) e `scripts/check-sep-rms-simbolos-browser.mjs` (desktop e celular).

### Várias fontes na mesma barra

Dois ou mais inversores na mesma barra são aceitos. A rede enxerga a soma das injeções de Norton (I_k = cmd_k) e a soma das admitâncias (Σ y_k), que é o que a lei das
correntes da barra exige; a corrente, a tensão e a potência de cada fonte continuam separadas nas medidas (`I_k = cmd_k − y_k·V`, `S_k = V·conj(I_k)`).
A partida divide a corrente de injeção do fluxo na barra; como `S = V·conj(I)`, a fração da corrente de cada fonte é a **conjugada** da razão complexa de potências, `conj(S_k / ΣS)`, com `S_k = P0 + jQ0` de cada fonte (nos componentes desenhados) ou `P + jQ` (texto); no motor
(`simulateRms`) a fração de CORRENTE é o campo `share` de cada fonte (número ou complexo; padrão 1/n, validado também para uma fonte só), e as frações de uma barra precisam somar 1 (erro `Inverter shares … must add to 1`).
Se a soma `ΣS` é nula (ou menor que 1e-6 da maior potência) com potências individuais não nulas, a injeção do fluxo não carrega a divisão e o adaptador recusa com o erro `rms-inverter` (soma de P+jQ nula), em vez de dividir por igual e trocar as potências. Vários medidores de fasor na mesma barra sempre foram aceitos. A conferência é a lei das correntes da barra escrita à parte no teste, a equivalência com uma fonte única
de comando e admitância somados e a partida de cada fonte em sua P0/Q0 (`tests/sep-rms-inverter-mesma-barra.test.mjs`, `tests/sep-rms-inverter-drawn.test.mjs`).

## Conferência

`tests/sep-rms-inverter.test.mjs`: máquina de fem constante contra a rede, linhas e a fonte; Norton resolvido a cada passo e oscilação clássica por RK4 (h = 0,1 ms) escritos no teste. Degrau de corrente complexa e degrau de fem: ângulo da máquina com diferença máxima inferior a 2·10⁻⁴ rad e fasor da tensão da barra a menos de 2·10⁻⁴ pu; a partida bate com o circuito (tensão, equilíbrio da máquina, 1,5 MW injetados); no eixo da tensão, `P = |V|·Ip` e `Q = |V|·Iq`.

## Manual do Anatem

O manual do Anatem (CEPEL) trata o assunto no capítulo 21, "Fonte Shunt Controlável por CDU" (definição, associação, eventos, plotagem e variáveis CDU, p. 277–283), no capítulo 28 (CDU, com DEFVAL para valores iniciais, p. 459, e importação/exportação de variáveis, p. 485) e na análise de interação entre fontes shunt (cap. 36, p. 577). Neste ambiente o corpo dessas páginas não abriu (a leitura devolve só o menu de navegação), então **só os títulos e as páginas do sumário foram usados**; o desenho acima segue o estilo WECC (injeção de corrente comandada, em paralelo com uma admitância) e não foi conferido com o texto do manual.

## Exemplo do menu: inversor com PLL e controle de P e Q num afundamento
`experiments/fast-sim/examples/inverter-pll-pq.evlm` (menu Exemplos). A região RMS tem a rede (13,8 kV, 300 MVA), uma linha, uma síncrona de campo (3ª ordem), uma falta trifásica (Rf = 2 Ω, de 1,00 s a 1,15 s),
a `sep_shunt_current` (o inversor) e o `sep_phasor_meter`. Fora da região, só blocos, em submodelos com nome claro, lidos da esquerda para a direita: o medidor de fasor entrega `vre`, `vim` e `vmag` à **PLL** (`pll_dq`: rotação dq da tensão pelo ângulo θ, `Vq/|V|` num PI e um integrador que dá θ, com sen θ e cos θ de saída);
o **controle de P** (`p_loop`) e o **de Q** (`q_loop`), cada um com alimentação direta `P*/|V|` (ou `Q*/|V|`) mais um PI sobre o erro e saturação de 1,2 pu por eixo; o **limite de corrente** (`current_limit`), que limita o *módulo* `|I| = √(Ip² + Iq²)` a `Ilim` (se passar, as duas componentes são multiplicadas por `Ilim/|I|`, mantendo a proporção P/Q; o teste de saturação simultânea confere `|I| ≤ Ilim`); e o **comando de corrente** (`current_command`), que gira `I = e^{jθ}·(Ip − j·Iq)` e entrega `ire`, `iim` à fonte.
O ângulo inicial da PLL (`th0`) é o ângulo da barra no fluxo de potência; Q* dá um degrau em 0,4 s. A tensão cai a cerca de 0,56 pu e P volta à referência em menos de 2%.
Conferido por `tests/sep-rms-example-inverter.test.mjs` e `scripts/check-sep-rms-inversor-exemplo-browser.mjs` (computador e celular). O desenho está arrumado à mão (unifilar com barramento, sinais da esquerda para a direita); os limites de legibilidade da reconstrução automática estão em `tests/editor-wire-quality.test.mjs`. Os componentes fasoriais não têm modelo no tempo: pedir a simulação no tempo desse modelo diz isso na mensagem de erro.
