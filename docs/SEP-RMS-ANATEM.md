# RMS da SEP: o que o Anatem tem e o que falta, em ordem

Fonte: índice do manual do Anatem (CEPEL, release 12.6, <https://see.cepel.br/manual/anatem/>): modelos de máquina (cap. 15–16, 18–21), cargas (cap. 11), relés por equipamento
(11.6, 12.4, 13.5, 15.5, 16.13) e `DREL` (corte de gerador por tensão e frequência), esquema regional de alívio de carga (11.7), geração funcional, eventos `DEVT`, OLTC (cap. 14),
compensadores (cap. 25–27). O índice dá os nomes e a organização; os detalhes dos modelos não foram lidos, então o que está abaixo sobre equações é decisão nossa, não cópia do Anatem.

## Já na main ou nas PRs empilhadas
Tustin implícito e ode45 · controladores (AVR, regulador de velocidade, blocos, scripts) dentro e fora da região · chaves e faltas por tempo · cargas ZIP · síncrona de campo externo, de ímãs e
indução (3ª ordem) · ramais de uma e duas fases como equivalente equilibrado.

## Prioridade (decidida, sem esperar escolha) e estado
| # | Item | Anatem | Estado |
| --- | --- | --- | --- |
| 1 | **Relés de proteção**: abertura de gerador por tensão/frequência e corte de carga por subfrequência (ERAC), com atraso | `DREL`, 11.7, 16.13 | **feito** (esta PR) |
| 2 | Cargas estáticas dependentes da frequência (a dinâmica de carga é o motor de indução da PR de máquinas) | 11.1, 11.2 | **feito** (PR seguinte) |
| 3 | Saturação da máquina síncrona e saliência (eixos d e q, enrolamentos amortecedores) | 16.1, 16.2 | depois |
| 4 | Compensador estático de reativos (CER); OLTC com controle de tensão | 25; 14 | CER **feito** (PR seguinte); OLTC depois |
| 5 | Eólica (DFIG e síncrona), FACTS de fonte de tensão, HVDC | 19, 20, 27 | fora do alcance agora (HVDC é de outra frente) |

Critério: o que muda a resposta de estabilidade de um sistema real com o menor risco de modelagem. Os relés decidem se o sistema sobrevive à falta (corte de gerador, alívio de carga) e não
dependem de dados novos de máquina; saturação e amortecedores melhoram a precisão da oscilação mas pedem parâmetros que os componentes ainda não têm.

## 1. Relés de proteção (feito)
Configuração em `region.rms.relays` (ou na opção `relays` do solucionador): lista de objetos, limites em Hz e V de linha.

```
{ "id": "U27", "type": "trip", "machine": "G", "quantity": "voltage",   "below": 6900, "delay": 0.1 }
{ "id": "F81", "type": "trip", "machine": "G", "quantity": "frequency", "above": 62,   "delay": 0.5 }
{ "id": "ERAC1", "type": "shed", "loads": ["CP"], "fraction": 0.3, "below": 59.1, "delay": 0.1, "machines": ["G"] }
```
- A condição é verificada a cada `relayDt` (padrão: o passo da RMS) sobre o estado desse instante; se vale por `delay` segundos seguidos, o relé dispara **uma vez** (travado). Por isso o instante do disparo tem a resolução de `relayDt`.
- `trip` abre o ramo da máquina (Pe = 0 daí em diante; o rotor segue a dinâmica sem carga elétrica). Tensão é a do terminal; frequência é a elétrica do rotor.
- `shed` tira `fraction` da carga de cada barra dos `loads` (ids dos `cpl_ac3`): na carga ZIP multiplica P e Q por (1 − fração), cumulativo; na carga de potência constante congelada remove essa fração da admitância do ponto de operação.
  A frequência medida é a média ponderada pela inércia das `machines` (padrão: todas), o equivalente do centro de inércia.
- O resultado traz `relays: [{id, time, kind, value}]` com o que disparou; no sinal, o disparo aparece como um salto (um instante com duas amostras).
- Dados inválidos dão `rms-relay` com o motivo; nada roda.
- Ainda não há tela para editar relés: a lista é do arquivo da região (JSON). Fica para uma PR de interface.

Testes: `tests/sep-rms-relays.test.mjs` (abertura por subtensão com tempo de disparo, nenhum disparo quando a tensão não cai tanto, corte por subfrequência numa ilha com carga ZIP e com carga
congelada, Tustin e ode45, recusas).

## 2. Cargas que seguem a frequência (feito)
`region.rms.loadFreq = { kpf, kqf, loads: { <id da carga>: { kpf, kqf } } }` (opção `loadFreq` do solucionador): P e Q da barra ganham o fator 1 + k·(f/fNom − 1), com f a frequência do sistema, a média das frequências dos rotores
ponderada pela inércia (o centro de inércia). Vários na mesma barra: média dos coeficientes ponderada por |P| (kpf) e |Q| (kqf).
- Vale para a carga ZIP e para a de potência constante: esta última, quando tem coeficiente, passa a ser tratada como ZIP todo de potência constante, com V0 = tensão do fluxo (então o piso `zipVmin` também a atinge).
- A partida não muda (f = fNom). Saídas `<barra>.Pload` e `.Qload` já trazem o fator.
- **Decisão**: os coeficientes ficam na região e não nos parâmetros de `cpl_ac3`, para não mexer em componente, ajuda e catálogo, que outras frentes também editam; uma PR de interface pode levá-los ao componente depois.
Testes: `tests/sep-rms-load-freq.test.mjs` (a lei em todas as amostras nos dois integradores, o afundamento menor, partida inalterada, coeficiente por carga, recusa).

## 4. Compensador estático de reativos (feito)
`region.rms.svcs = [{ id, bus, qcap, qind, droop?, T? }]` (opção `svcs`): susceptância B (pu da base do sistema, + capacitivo) numa barra, com um estado e atraso de primeira ordem:
dB/dt = (clamp(Bref) − B)/T, Bref = (Vref − V)/droop · Bmax se positivo ou · |Bmin| se negativo, Bmax = qcap/Sbase e Bmin = −qind/Sbase (qcap e qind em var na tensão nominal; `droop` padrão 0,05 pu de tensão para a faixa toda, `T` padrão 0,05 s).
- Vref é a tensão da barra no fluxo, então a partida é em repouso com B = 0 (o CER não participa do fluxo inicial). `bus` é o id da barra, o mesmo dos sinais `<barra>.V`.
- Saídas `<id>.Q` (var injetados, + capacitivo, Q = B·V²·Sbase) e `<id>.B`. Dados inválidos dão `rms-svc`.
- **Decisão**: sem componente novo no desenho ainda (a configuração fica na região, como os relés); OLTC fica para depois porque muda a relação de um ramo no meio da integração e merece o seu próprio teste de convergência.
Testes: `tests/sep-rms-svc.test.mjs` (repouso, limites, Q = B·V², afundamento menor, lei de inclinação em regime, recusas, região guarda `svcs`).

## 5. Edição na tela (relés, cargas com frequência, CER)

Os três itens agora são editados no inspetor da região, em RMS, no computador e no celular (o inspetor é o mesmo código). Cada campo de texto tem uma linha por item; `#` inicia comentário.

- `rms_relays`: `U27: trip G voltage below=6900 delay=0.1`, `F81: trip G frequency above=62 delay=0.5`, `ERAC1: shed CP,CQ fraction=0.3 below=59.1 delay=0.1 machines=G`.
- `rms_svcs`: `CER1: bus=l.a qcap=3000000 qind=1000000 droop=0.04 T=0.05`.
- `rms_load_kpf`, `rms_load_kqf` (todas as cargas) e `rms_load_freq_loads`: `CP: kpf=2 kqf=-1` (por carga).

Linha inválida é recusada pelo inspetor com o campo e o número da linha. O código está em `assets/js/editor/region-rms-text.js`; testes em `tests/sep-rms-protection-editor.test.mjs` e `scripts/check-sep-rms-protecao-browser.mjs`.

## 6. Máquina como referência (sem barra infinita)

`region.rms.reference` (parâmetro `rms_reference`) é o id de uma máquina síncrona (`wfsm` com `flowExc='voltage'`, ou `pmsm`) que, **só no fluxo de partida**, é a fonte que fixa a tensão (`flowV`) e o ângulo da região. Na dinâmica ela é uma máquina como as outras (sem barra fixa); a partida é o equilíbrio do fluxo. `region.rms.angleRef` (`rms_angle_ref`) escolhe a referência dos ângulos de saída (`<máquina>.delta`, `<barra>.angle`): vazio = referencial da rede (o zero de cada ilha é a fonte de referência do fluxo de partida, qualquer que seja a fase dela: um equivalente de rede com `phase` ≠ 0 não muda nenhum ângulo de saída), `coi` = centro de inércia (ponderado por H·potência nominal) ou o id de uma máquina síncrona. Os fasores das fontes shunt e dos medidores de fasor ficam sempre no referencial da rede (`SEP-RMS-INVERTER.md`, decisão 1).

Conferência independente (`tests/sep-rms-reference.test.mjs`): duas máquinas de fem constante, linhas, carga e falta de 120 ms; rede reduzida às fems (Kron) e oscilação clássica por RK4 (h = 0,1 ms) escritas no teste. Diferença máxima do ângulo relativo: 0,002° numa oscilação de 5,9°; velocidades dentro de 0,1 % do pico; a partida bate com o equilíbrio do circuito em 0,1 %.

Limites: a referência do fluxo é uma única máquina; com um equivalente de rede na mesma ilha, as duas fontes seguram o ângulo no fluxo (a dinâmica mantém a barra do equivalente fixa).

## 7. Edição na tela do OLTC, fonte shunt e o que ficou de fora

- OLTC (`rms_oltcs`), máquina de referência (`rms_reference`, `rms_angle_ref`) e fontes shunt comandadas (`rms_inverters`, `rms_control_dt`) são editados no inspetor da região, como os relés, o CER e as cargas com frequência. Ver as seções 5 e 6 e `SEP-RMS-INVERTER.md`.
- **Saturação e saliência da máquina síncrona: fora desta rodada, de propósito.** O modelo da RMS é a fem E′q atrás de X′d, sem o termo de reação de armadura (Xd − X′d)·Id na equação de campo. Saliência (Xq ≠ X′d) faz a fem atrás de Xq depender da corrente de eixo d, ou seja, a tensão interna da máquina passa a depender da solução da rede (laço algébrico com iteração dentro de cada avaliação) e a equação de campo ganha o termo em Id, que os resultados já conferidos não têm. Saturação soma a isso uma função do fluxo de entreferro. Entrar sem trocar o modelo-base obrigaria a revalidar tudo que já foi conferido, e não há aqui uma referência independente do modelo de dois eixos (um caso publicado de Kundur ou uma integração própria de dois eixos) para comparar. Plano: primeiro um modelo de dois eixos (E′q, E′d) com a reação de armadura, validado contra uma integração independente; depois a saturação sobre ele, validada contra a curva de circuito aberto.


## 8. Máquina síncrona de campo: 3ª ordem com queda de fluxo e Xq (feito)
Antes, a `wfsm` na RMS era uma fem de módulo quase constante atrás de uma só reatância (`X′d`), com `dE/dt = (Efd − E)/T′do`. Faltavam a queda de fluxo
`−(Xd − X′d)·Id` e a saliência transitória (`Xq ≠ X′d`); a comparação com a EMT trifásica (thread do IEEE 30 barras, `docs/SEP-EMT-VS-RMS.md`) mostrou o período de oscilação
pós-falta 0,52 s na RMS contra 0,60 s na EMT, e o termo de fluxo explica o resto da amplitude.

**Modelo (padrão, `rms_sync_model = transient`)**, com `Xd = ω·Ld`, `Xq = ω·Lq`, `X′d = ω·(Ld − 1,5·Maf²/Lf)`, `T′do = Lf/Rf`:

- A rede vê uma fem `E_F = e^{jδ}·(E′q − j·(Xq − X′d)·Iq)` atrás de `X′d`; `δ` é o ângulo do eixo q (a fem atrás de `Xq`), `Iq = Re(I·e^{−jδ})`.
- `T′do·dE′q/dt = Efd − E′q − (Xd − X′d)·Idm`, com `Idm = −Im(I·e^{−jδ})` (positivo para corrente atrasada, que desmagnetiza).
- Partida do fluxo de potência: `E_Q = V + j·Xq·I`, `δ0 = arg E_Q`, `E′q0 = |E_Q| − (Xq − X′d)·Idm0`, `Efd0 = E′q0 + (Xd − X′d)·Idm0`. Sem AVR a `Efd` fica em `Efd0`;
  um AVR ou bloco de controle comanda a `Efd` no mesmo valor de partida (a verificação da partida dos comandos de campo usa `Efd0`).
- A dependência de `Iq` da própria fem é um laço algébrico: o motor resolve a rede com a corrente realimentada, com um passo de Aitken por ciclo (a função é afim para rede linear,
  então converge em poucas soluções).
- `rms_sync_model = classic` mantém o modelo anterior (fluxo constante atrás de `X′d`, sem `Xq`).
- Limites: a resistência do estator `Rs` não entra na rede da `wfsm` (como antes); sem amortecedores (subtransitório) e sem saturação (§7).

**Conferência**: `tests/sep-rms-sincrona-3a-ordem.test.mjs` compara, para um degrau de potência mecânica numa rede de Thévenin, δ, Pe, Vt e E′q contra um RK4 independente
(equações de eixo d e q resolvidas à mão, sem o motor de rede; δ dentro de 2·10⁻⁴ rad numa oscilação de mais de 0,1 rad, com variação de E′q) e o modo clássico contra o RK4 de fem constante.
