# Fast Sim: fechamento técnico da auditoria #543

Documento de fechamento da [PR #543](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/543) (proposta
`docs/validation/fastsim-componentes.md`, commit `a7a27dfb` do ramo `docs/fastsim-componentes-validacao`, que permanece como registro
histórico dos achados originais). Segue os critérios de [VALIDATION.md](../VALIDATION.md). Escopo: quatro questões de componentes do Fast Sim. A
auditoria [#316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316) (acionamento, comutação, precisão numérica) e a
[PR #538](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/538) (diodos de bypass fotovoltaicos) são tratadas à parte e
**não são declaradas resolvidas aqui**.

- **Base da verificação:** `origin/main` em `1f1972dc` (inclui #551, #552, #553, #555, #556 e #557, esta com os itens 1 e 2 da validação), mais a branch desta PR (itens 3 e 4, medidas e este documento).
- **Motor:** `assets/js/fastsim/` (rede MNA com discretização ZOH exata por topologia). Nenhum código do motor de integração foi alterado por
  este fechamento; as alterações de código estão listadas na seção 6.
- **Como reproduzir:** `node --test tests/fastsim-audit-543-*.test.mjs` (os valores medidos abaixo saem como linhas `audit543 ...` do relatório do
  executor de testes, em `ℹ`). Ambiente das medições: Node 26.13.1, Windows 11, passo e tolerância indicados em cada linha.

## 1. Achados originais (preservados)

| Tema | Defeito relatado em #543 | Reprodução original |
|---|---|---|
| 1. Transformador k = 1 | `_Lm` criado com o `lmSelf` de outro nível; o campo `lm` residual mandava no resultado | L1 = 10 mH, L2 = 40 mH, k = 1, 1 V CC, 100 Ω: esperado 100 A/s; `lm` = 0 dava erro, 10 mH dava 100 A/s, 100 mH dava 10 A/s |
| 2. IGBT convencional | com a porta alta o canal conduzia corrente reversa e a perda ia para o canal, não para o diodo antiparalelo | −10 A, Vf 0,7 V, Ron = rf = rce = 10 mΩ: porta alta dava (1 W, 0 W); referência (0 W, 8 W) |
| 3. Resistências parasitas | `rser`/`rpar` negativos, NaN ou infinitos eram aceitos (polo positivo) ou ignorados (`rs > 0`) | C = 1 mF com `rser` = −2 Ω e L = 1 mH com `rpar` = −0,5 Ω: polo +1000 s⁻¹ |
| 4. Corrente do indutor | a sonda interna lia `iL` (estado), diferente da corrente nos terminais com `Rpar` | 10 V, L, `Rpar` = 10 Ω: sonda 0 A, fonte 1 A |

Correção registrada neste fechamento: o texto anterior de `docs/validation/fastsim-transformador-k1.md` afirmava que `lm` ausente era recusado.
Medido no commit `8c017a4f^` (anterior à #551): `lm` ausente assumia o padrão 0,1 H e **ditava** a magnetização (corrente 0,05 A em 1 ms); só `lm = 0`
era recusado (`TR_Lm: L deve ser > 0`).

## 2. Método (por ensaio)

Cada ensaio registra: revisão do código, circuito, parâmetros, condições iniciais, método numérico, passo, tempo final, referência, tolerância,
esperado, medido, erro e resultado. As linhas `audit543 ...` carregam os valores medidos; o código dos testes carrega circuito, parâmetros e
referências. Classificação dos ensaios:

- **Validação física/analítica:** comparação com forma fechada ou com lei física (balanço de energia, lei dos nós, identidade de potência).
- **Validação numérica:** estudo de convergência em dt; a regra do trapézio da contabilidade de energia é de 2ª ordem (razão 4,00 ao dividir dt por 2).
- **Referência independente:** rede montada com primitivas distintas do elemento sob teste (chave + diodos no lugar do IGBT; indutores acoplados +
  resistores no lugar do transformador nível 3; amperímetro em série e sondas de tensão no lugar de `iTerminal`).
- **Regressão:** suítes existentes, sem referência nova (indicado como tal).

Nenhuma tolerância foi afrouxada nem referência alterada para passar. A discretização ZOH é exata para entradas constantes; por isso os erros contra
formas fechadas ficam em ~1e-14 (arredondamento), muito abaixo das tolerâncias dos critérios (1e-8 do transformador; 1e-9 do indutor/capacitor).
**Falha antes, passa depois** (os mesmos arquivos de teste copiados para o commit anterior a cada PR): transformador `8c017a4f^`: 3 de 4 testes falham;
resistências `e5c83f24^`: 4 de 9 falham; IGBT `b0d5d775^`: 5 de 8 falham (os de matriz, referência e −10 A); corrente do indutor `ed23a9ad^`: 12 de 12
falham (sem `iTerminal` nem opção `l`/`il`). Em main, todos passam.

## 3. Resultados

### 3.1 Transformador com k = 1 (#551)

Circuito: L1 = 10 mH, L2 = 40 mH (N = 2), k = 1, 1 V CC, carga 100 Ω, dt = 1 µs, 2 ms, estado inicial nulo. Referência analítica: `Ip = t/L1 + N²/RL`,
`V2 = N`, derivada inicial `1/L1`.

| Ensaio | Esperado | Medido (pior erro relativo) | Tolerância |
|---|---|---|---|
| 9 combinações de campos residuais (`lm` ∈ {ausente, 0, 0,01, 0,1, 1e9, −3}, `n1`/`n2` absurdos, `rpar`/`ll`/`lm0` residuais) | corrente, tensão e derivada idênticas | 2,87e-14 | 1e-8 |
| r1 = 0,5 Ω, r2 = 1 Ω (forma fechada com a carga refletida atrás de r1) | `ip = (1 − vm)/r1`, `vm = Rr/(r1+Rr) e^(−t/τ)` | 8,34e-14 | 1e-8 |
| k = 0, 0,9, 0,999, com e sem r1/r2, contra `cinductor` + resistores | iguais | 3,04e-15 (relativo ao pico) | 1e-8 |
| Troca de nível no editor (`equivalent → ideal → coupled → equivalent → coupled`) | campos inativos preservados; JSON, texto do modelo e `.evlm` dão o mesmo resultado | idêntico bit a bit | — |

Os campos inativos não são lidos nem validados (testado com valores inválidos nos níveis que não os usam). Trifásico: `tests/fastsim-transformer3ph.test.mjs`
e `tests/fastsim-transformer-levels.test.mjs` passam antes (20 testes) e depois (22) da #551; **sem referência analítica nova do núcleo trifásico
compartilhado** (regressão apenas). O trifásico não tem nível `coupled`, logo k = 1 não se aplica a ele.

### 3.2 IGBT convencional (#553, #556)

| Ensaio | Esperado | Medido | Tolerância |
|---|---|---|---|
| −10 A, com diodo, porta baixa e alta | Vce = −0,8 V; diodo 8 W; canal 0 W | Vce = −0,800000000 V; 8,000000 W; 0 W; corrente de canal −8e-19 A | 1 mV; 0,02 W |
| Rede explícita (chave SW + diodo ideal em série + diodo antiparalelo), 9 pontos (−10…10 A, porta 0/1) | Vce, corrente de canal e corrente de diodo iguais | 1,11e-16 V; 1,6e-14 A | 1e-6 |
| Matriz corrente (+, 0, −) × porta × com/sem diodo × MOSFET | ver `tests/fastsim-audit-543-igbt.test.mjs` | todos aprovados | 1 mV, 0,02 W, 1e-6 A |
| Sem diodo, −100 V/10 Ω (fonte + resistor limitador) | sem corrente reversa; bloqueia com porta baixa; conduz direto com porta alta | corrente reversa < 1e-6 A | 1e-6 A |
| Meia ponte (100 V, 40 V de contratensão, L = 1 mH, R = 0,5 Ω, 20 kHz, tempo morto 1 µs, 100 períodos, dt = 50 ns) | continuidade, canal e diodo nunca em oposição | maior salto por passo 3,09e-3 A (limite físico `Vd/L·dt` = 5e-3 A); iL ∈ [−1,997; 14,351] A | — |
| Balanço de energia da meia ponte (fontes + R + dispositivos + ΔE_L) | resíduo ≈ 0 | −3,17e-4 J de 0,3606 J (0,088 %); cai com dt: 6,3e-4 J (100 ns), 3,1e-4 J (50 ns), 1,4e-4 J (20 ns) | 0,1 % |
| Perdas por dispositivo e por caminho (canal, diodo) | `∫v·i_ch + ∫v·i_diodo` = perda do dispositivo = `igbtConductionLoss` | QH: canal 0,002431 J + diodo 0,000039 J = 0,002470 J; QL: diodo 0,019555 J; iguais à integral de referência | 0,2 % |
| Chopper resistivo 10 kHz, D = 0,5, `Eon = Eoff = 1 mJ` | condução 7,4503 W; comutação 19,9005 W | 7,4406 W (0,13 %); 19,8985 W (0,010 %); a condução não muda com as energias | 0,5 %; 0,2 % |
| `Vce0` de 0 para 0,8 V só nas curvas de perdas | perda sobe `Vce0 ∫i⁺ dt`; balanço elétrico inalterado | igual a 1e-9 relativo | 1e-9 |

Exemplos que dependiam da aproximação anterior (#556): `dab-battery` idêntico; `inverter-motor`: grandezas de ciclo < 1 %, perda média por IGBT
+11,7 a +13,8 %, Tj +0,2 K (a perda de condução reversa passou do canal para o diodo, como previsto).
Limitações: `Err` (recuperação reversa) não foi exercitado neste fechamento; as perdas de comutação não entram no balanço de energia elétrico (são curvas
tabeladas; verificado por separação, linha do chopper).

### 3.3 Resistências parasitas (#552)

Validação (núcleo, JSON, `.evlm`, editor): omitido, vazio (editor, núcleo), zero, positivo, negativo, −1e-9, NaN, ±∞, texto, vetor, expressões e
parâmetros que avaliam para valores negativos ou não finitos (`Rx*2` com `Rx` = −1, `1/0`, `0/0`, `-Inf`), expressão inválida (erro de compilação). Elementos:
`inductor` (rser, rpar), `capacitor` (rser), `sat_inductor` (rpar), `nl_capacitor` (rser), `cinductor` (rpar), `transformer`/`transformer3..6`/
`transformer3ph` (rpar, só no nível equivalente), motores trifásicos (rpar). A mensagem nomeia instância, parâmetro e valor; nenhum valor é corrigido. Zero e omitido
dão resultado idêntico bit a bit.

Respostas livres (passo `τ/400`, 12 τ; erro relativo ao valor inicial; contabilidade de energia por trapézio):

| Caso | Referência | Desvio da forma fechada | Energia: erro 2dt / dt / dt/2 (razão) |
|---|---|---|---|
| C = 100 µF, R = 10 Ω, rser = 5 Ω | `v = V0 e^(−t/((R+rser)C))` | 1,14e-14 | 8,33e-6 / 2,08e-6 / 5,21e-7 (4,00; 4,00) |
| C com rser = 0 | `e^(−t/(RC))` | 1,14e-14 | idem |
| L = 10 mH, R = 5 Ω, rpar = 20 Ω | `i = I0 e^(−(R‖rpar)t/L)` | 1,03e-14 | idem |
| L com rser = 1 Ω e rpar = 20 Ω | `(R+rser)‖rpar`, derivada da topologia implementada (DCR em série com o ramo `L‖rpar`) | 1,02e-14 | idem |
| Indutores acoplados (k = 0,6, rpar = 30 Ω nos dois enrolamentos, E = ½(L1 i1² + 2M i1 i2 + L2 i2²)) | energia não crescente; E0 = E_final + dissipada | — | pior erro 5,38e-6 (tolerância 1e-3) |

Em cada passo: energia armazenada não crescente, dissipação ≥ 0. Lacuna do teste citado (`fastsim-parasitic-resistances.test.mjs`, título citava
capacitor e indutor mas só verificava o indutor) corrigida: o capacitor agora é exercitado (zero = omitido; `rser` positivo muda a resposta).

### 3.4 Corrente terminal do indutor (#555) e opção de medição

Contrato verificado: `iTerminal = iL + vL/Rpar`, `vL` = tensão do ramo paralelo (sonda de tensão independente), positiva de `a` para `b`; sem `Rpar`,
`iTerminal = iL` exatamente. Sete configurações (Rpar omitida, 0, 10 Ω; com DCR 0,5 e 1 Ω; `iL(0)` = +2, −3, −1,5 A; polaridade invertida), 600 passos com degrau
de 10 V para −4 V:

| Verificação | Medido (pior, relativo a 1+|valor|) | Tolerância |
|---|---|---|
| `iTerminal − (iL + vL/Rpar)` | 3,85e-16 | 1e-9 |
| `iTerminal` × amperímetro externo em série (ponto a ponto) | 3,29e-16 | 1e-9 |
| Lei dos nós: corrente no DCR = `iTerminal` | verificada em cada passo | 1e-9 |
| Identidade de potência: `vT·iT = rser iT² + vL iL + vL²/Rpar` | 1,59e-15 | 1e-9 |
| Energia magnética `½ L iL²` (corrente interna) × `∫ vL iL dt` (Rpar 4 Ω, DCR 1 Ω, 2 ms) | 2,57e-5 / 1,28e-5 / 6,40e-6 J (dt = 4/2/1 µs; 1ª ordem, razão 2,0) | decresce com dt |
| Balanço fonte = ΔE_mag + dissipação (DCR e Rpar) | 6,40e-6 J de 3,5e-2 J | 5e-4 relativo |

Observação: a identidade `iTerminal = iL + vL/Rpar` é parcialmente definicional; a evidência independente é a igualdade com o amperímetro, a lei dos nós, a
identidade de potência e o balanço de energia. Usar `½ L iT²` daria 3,791e-2 J contra 3,515e-2 J (+7,9 %): **não** representa a energia armazenada.

**Distinção no editor, na ajuda e nos sinais exportados.** O parâmetro `measure` de `inductor` e `sat_inductor` ganhou `l` (corrente interna, sinal `<id>.iL`) e
`il` (as duas), ao lado de `v`, `i` (corrente nos terminais, `I_<id>`, significado inalterado) e `vi`. Reaproveita a infraestrutura de medidas (`withMeasures`,
sinais, `.evlm`, catálogo, traduções pt-BR/en/es) sem componente novo; gráficos existentes não mudam (`I_<id>` idêntico com e sem a opção). Verificado no
inspetor do navegador (rótulos nas três línguas), na simulação (`I = iL + vL/Rpar` a 1e-9 em cada amostra; sem `Rpar` os dois sinais coincidem), no indutor
saturável com tabela não linear (identidade a 1e-8; **a energia do indutor linear não é aplicada** ao não linear) e na exportação/reimportação `.evlm`.
Indutores acoplados: não aplicável (dois enrolamentos, sem `iL` único; a rede já calcula `<id>_L1.iTerminal`/`<id>_L2.iTerminal` internamente).

## 4. Matriz de rastreabilidade

Legenda: **A** atendido e validado; **P** parcialmente atendido; **N/A** não aplicável.

| # | Item e critério de aceite original | PR de implementação | Teste | Referência | Erro medido | Tolerância | Situação | Limitações residuais |
|---|---|---|---|---|---|---|---|---|
| 1.1 | Campos inativos ausentes e `lm` ∈ {0, 10 mH, 100 mH} não alteram k = 1 | #551 | `fastsim-audit-543-transformer` (1) | analítica | 2,87e-14 | 1e-8 | A | — |
| 1.2 | Derivada, tensão e corrente × referências analíticas | #551 | idem (1), (2) | analítica | 2,87e-14; 8,34e-14 | 1e-8 | A | nível `ideal` não tem magnetização de referência |
| 1.3 | Resistências série não nulas | #551 | idem (2) | forma fechada | 8,34e-14 | 1e-8 | A | — |
| 1.4 | Alternar níveis, exportar e importar | #551 | idem (4) | autocomparação bit a bit | 0 | exata | A | — |
| 1.5 | k = 0, 0,9, 0,999 × dois indutores com mútua | #551 | idem (3) | `cinductor` + resistores | 3,04e-15 | 1e-8 | A | — |
| 1.6 | Nível equivalente trifásico, separado | existente | `fastsim-transformer3ph`, `-levels` | regressão | passa antes/depois | — | P | sem referência analítica nova do núcleo compartilhado |
| 1.7 | Inconsistência documental sobre `lm` ausente | #557 | — | medição em `8c017a4f^` | — | — | A | — |
| 2.1 | −10 A com diodo: Vce −0,8 V, 8 W/0 W, nos dois estados da porta | #553 | `fastsim-audit-543-igbt` | analítica | < 1e-9 V; 8,000000 W | 1 mV; 0,02 W | A | — |
| 2.2 | Corrente +, 0, −; porta; com/sem diodo; MOSFET | #553 | idem | analítica | todos aprovados | 1 mV, 1e-6 A | A | — |
| 2.3 | Sem diodo: bloqueio reverso com fonte + resistor | #553 | idem | analítica | < 1e-6 A | 1e-6 A | A | — |
| 2.4 | Rede explícita de chave unidirecional + diodo | #557 | idem | rede independente (SW+D+D) | 1,1e-16 V; 1,6e-14 A | 1e-6 | A | — |
| 2.5 | Braço com carga indutiva, tempo morto, continuidade, perdas por dispositivo | #553/#557 | idem | Tellegen; integral de caminhos | resíduo 0,088 % (quadratura); 0,2 % | 0,1 %; 0,2 % | A | erro de quadratura 1ª ordem em dt (medido) |
| 2.6 | Separar condução e comutação; sem dupla contagem | #557 | idem (chopper) | analítica | 0,13 %; 0,010 % | 0,5 %; 0,2 % | A | `Err` não exercitado |
| 2.7 | Diferença entre parâmetros elétricos e curvas térmicas | #553/#557 | idem (`Vce0`) | analítica | 1e-9 | 1e-9 | A | — |
| 2.8 | Reavaliar exemplos e registrar mudança | #556 | comparação antes/depois | antes × depois | `dab` idêntico; inversor < 1 %, perda +12–14 % | — | A | sem referência externa dos exemplos |
| 2.9 | Propagar Ron térmico ao canal `<id>_ch` | #553 | `fastsim-igbt-reverse` | analítica | 1e-6 | 1e-6 | A | — |
| 3.1 | Omitido, zero, positivo, negativo, NaN, ±∞ no núcleo, JSON, EVLM, editor | #552, #557 | `fastsim-audit-543-parasitics` | — | todos recusados/aceitos como especificado | — | A | texto não numérico (`'abc'`) é recusado pelo avaliador com o nome do identificador, não da instância; `''` no JSON é recusado pelo runner (o editor e o núcleo o tratam como ausente) |
| 3.2 | Equivalentes não lineares, indutores acoplados, transformador, motores | #552, #557 | idem | — | idem | — | A | — |
| 3.3 | Expressões e variáveis com resultado negativo ou não finito | #552, #557 | idem (.evlm) | — | idem | — | A | — |
| 3.4 | Resposta livre × exponencial analítica; energia não crescente | #552, #557 | idem | analítica | ~1e-14 | 1e-9 | A | — |
| 3.5 | Balanço E0 = E_final + dissipada, convergência | #557 | idem | trapézio | 5,21e-7 (dt/2), razão 4,00 | 2e-4; razão > 3 | A | — |
| 3.6 | Mensagem identifica instância, parâmetro e valor | #552, #557 | idem | — | — | — | A | rpar do transformador passou a nomear a instância (#557) |
| 3.7 | Inspetor do editor | #552, #557 | idem (editor) | — | — | — | A | `rpar` do transformador passou a ser verificado no inspetor (#557) |
| 4.1 | `iTerminal = iL + vL/Rpar`, DCR, Rpar 0/omitida/positiva | #555 | `fastsim-audit-543-inductor-terminal` | independente (sonda de tensão) | 3,85e-16 | 1e-9 | A | parcialmente definicional (ver 3.4) |
| 4.2 | Amperímetro externo, polaridade invertida, iL(0) ±, lei dos nós | #555, #557 | idem | amperímetro em série | 3,29e-16 | 1e-9 | A | — |
| 4.3 | Potência terminal, energia magnética, dissipação nas duas resistências | #557 | idem | trapézio | 6,4e-6 J (1 µs) | 5e-4 | A | 1ª ordem na energia magnética (razão 2,0) |
| 4.4 | Distinguir terminal × interna no editor, ajuda e sinais exportados | #557 | idem (editor, modelo, `.evlm`) | — | identidade 1e-9 | 1e-9 | A | cinductor N/A; ajuda = tabela de `FAST-SIM.md` e rótulos |
| 4.5 | Gráficos antigos mantêm a grandeza | #555, #557 | idem | igualdade | 0 | exata | A | — |
| 4.6 | Indutor não linear: não aplicar a energia linear | #557 | idem (sat) | — | 1e-8 | 1e-8 | A | sem energia para a característica não linear |

## 5. Desempenho, traduções e entrega

- **Desempenho do motor** (vazão em passos/s, mediana de três execuções, `origin/main` × esta branch): `inverter-motor` 291–304 mil × 291–306 mil;
  `dab-battery` 89–91 mil × 85–89 mil; `buck-submodel` 1,35–1,62 milhão × 1,29–1,30 milhão. Dentro da variação entre execuções (≈ ±10 %); o código do
  motor de integração (`network.js`) não é alterado por esta PR.
- **Traduções:** 297 chaves por idioma conferidas por `scripts/check.mjs`; as 10 chaves novas (`opt.inductor.*`, `opt.sat_inductor.*`) existem em pt-BR, en e es.
- **Arquivos gerados:** catálogo `.evlm` regenerado por `scripts/build-evlm-catalog.mjs` (a opção `measure` ganhou duas escolhas); `VERSION` do service worker
  é carimbado pelo fluxo de trabalho, não à mão.
- **Testes de navegador:** o Edge local encerra ao ser iniciado pelos scripts de verificação, e os trabalhos de navegador da CI são ignorados pelo filtro de
  caminhos deste PR; a verificação foi feita abrindo o Fast Sim no navegador do aplicativo e inspecionando o indutor (opções e rótulos em pt-BR).
- **Suíte local:** em Windows com CRLF, `citation` e os testes `evlm-*` falham também em `origin/main` limpa; a CI (Linux) é a referência.

## 6. O que mudou no código nesta PR (além de testes e documentos)

1. `assets/js/editor/domains/fastsim.js`: verificação de `rpar` no inspetor do transformador (níveis equivalente) e opção de medição `l`/`il` de `inductor` e `sat_inductor`.
2. `assets/js/fastsim/model.js`: `rpar` do transformador recusado com instância, parâmetro e valor; sinal `<id>.iL` do indutor.
3. `experiments/fast-sim/locales.json`, `docs/evlm/catalog.json`, `assets/js/evlm/catalog-data.js`, `docs/FAST-SIM.md`: rótulos, catálogo e contrato.

## 7. Pendências e limitações reais

- Trifásico compartilhado sem referência analítica própria (apenas regressão).
- O nível `ideal` do transformador não tem magnetização de referência.
- Erros de expressão com identificador indefinido nomeiam o identificador e a linha do script, não a instância e o parâmetro (infraestrutura de avaliação).
- Um texto vazio (`''`) em `rser`/`rpar` num modelo JSON é recusado pelo avaliador de entrada do runner (o editor, o núcleo e o `.evlm` tratam o valor ausente como "nenhuma").
- `Err` do diodo antiparalelo e a comutação com carga indutiva não foram verificados com referência externa; sem comparação externa (SPICE/PLECS) dos exemplos de inversor.
- A chave de tradução `inspector.idealSymbolHint` aparece sem tradução no inspetor do indutor do Fast Sim (pré-existente, não corrigida nesta PR).
- A #316 e a #538 permanecem abertas em seus próprios escopos.

## 8. Parecer técnico

Os quatro temas da #543 estão **atendidos e validados** nos critérios de aceite originais, com as limitações da seção 7. Os erros medidos contra referências
analíticas e independentes estão entre 1e-16 e 1e-13 (arredondamento) nos ensaios de resposta exata, e entre 1e-4 e 1e-3 nos balanços de energia, onde o erro é
de quadratura e cai com o passo na ordem esperada. A única lacuna de critério é o transformador trifásico (regressão sem referência nova). Recomenda-se encerrar a
#543 como atendida, citando este documento e as limitações; o encerramento e o merge ficam com o autor.
