# Continuidade — EEVL Spice: medidores, fontes controladas por sinal e o que falta

Registro de continuidade para quem retomar este trabalho em outra sessão. Ler antes AGENTS.md, ARCHITECTURE.md,
CONTRIBUTING.md, ROADMAP.md, [SHARED-COMPONENTS.md](SHARED-COMPONENTS.md) (seções de medidores e blocos) e
[VISUAL-EDITOR.md](VISUAL-EDITOR.md). Este arquivo não substitui esses documentos: registra decisões do autor e a
ordem do que falta. Tudo é experimental: **não há compatibilidade a preservar com arquivos antigos**; mude o que for preciso.

## O que já foi entregue (na `main` ou na PR de medidores)

- Renomeação para **EEVL Spice** (nomes visíveis; ids internos como `experiments/circuit-editor` ficam).
- Blocos Math e Logic compilados para fontes comportamentais, `LAPLACE` (Integrator, Derivative, Transfer Function, Delay),
  AC pequeno-sinal das fontes comportamentais, portas lógicas suavizadas (`vs`), **Latch** e **Flip-flop** como
  `.subckt`, exportador por dialeto (só ngspice-41 foi executado): PR #219.
- **Medidor de tensão** compartilhado (Spice e Fast Sim; tipos círculo, amplificador, nome, nome com + e −), `uprightTransform`
  único e `labelAnchor` (texto sempre em pé e alinhado em 8 orientações), corpo das portas AND/OR que cresce com as entradas: PR #224.
- **Medidor de corrente** compartilhado (círculo, seta, Hall; portas `p`, `n`, `out`) e medidores **nomeados como rótulos
  de rede automáticos** no Spice: PR #226. Funções `currentMeterOutputs(netlist)` e `currentMeterOf(nó, netlist)` em
  `assets/js/circuits/meter-signals.js` identificam a saída de um amperímetro.
- **Fontes controladas por sinal** (decisões 4 a 6, item 1 abaixo): `vcontrolled`/`icontrolled` compartilhadas, com pino
  `u` ou sinal escrito dentro, `F`/`H` automáticos sobre amperímetros e `I(X)`, VCVS/VCCS/CCVS/CCCS removidas; exemplo
  `controlled-sources` no catálogo; testes em `tests/editor-controlled-sources.test.mjs`. Ver VISUAL-EDITOR.md.

## Decisões do autor (valem para o que falta)

1. **Biblioteca com poucos itens:** só *medidor de tensão* e *medidor de corrente*; o tipo se escolhe no Inspector
   (como o transformador). Parâmetros só aparecem para o tipo que os usa.
2. **Símbolos:** sem vermelho; polaridade por um **ponto** perto do pino +; pino elétrico = círculo vazado, pino de sinal =
   quadrado cheio; textos sempre em pé, alinhados em qualquer rotação ou espelho.
3. **Sinal dos medidores:** no Spice é uma **tensão** (nó; amperímetro: 1 V por 1 A, sinal ideal); no Fast Sim é um **sinal real**.
   Medidor nomeado age como rótulo/conector remoto automático (sem pino).
4. **Fontes controladas — só duas** na biblioteca, com os **mesmos desenhos do Fast Sim**: *fonte de tensão controlada* e
   *fonte de corrente controlada*. Remover da paleta VCVS, VCCS, CCVS e CCCS (de 4 pinos, entrada diferencial).
5. O sinal de controle é **sempre uma tensão de nó referida ao terra**, vinda de medidores ou de medidas de componentes
   com medida ativada (`I(R1)`, `V(C1)`). Pode entrar **por um pino** (pino `in` no topo, como no Fast Sim) **ou escrito
   dentro** da fonte (variante sem pino, com o nome do sinal).
6. **Fonte controlada por corrente é detectada automaticamente:** quando o sinal de controle é a saída de um amperímetro
   (`currentMeterOf(nó, netlist)`), o simulador emite `F`/`H` diretamente sobre o `VAM` correspondente, em vez de
   passar por corrente→tensão→corrente. Resultado numérico idêntico; sem conversão extra.

## O que falta, na ordem

1. ~~**Fontes controladas por sinal**~~ (feito; ver acima) (decisões 4 a 6): dois tipos com `symbolStyle` (com pino / nome dentro), ganho (V/V e
   A/V ou Ω), seleção do sinal por nome (medidores e medidas `I()`/`V()`); netlist `E o+ o- <sinal> 0 ganho` e `G ...`;
   detecção automática de controle por corrente; remover VCVS/VCCS/CCVS/CCCS da paleta (e do código, sem compatibilidade);
   atualizar exemplos do catálogo, testes de OP/AC/transiente (ganho analítico a 1e-9), docs, capturas.
   Fast Sim: já tem `vcontrolled`/`icontrolled`; alinhar nomes, pino/nome dentro e rótulos.
2. **Fast Sim: Latch e Flip-flop** como blocos de estado discreto por borda (proposta em [FAST-SIM.md](FAST-SIM.md) e
   SHARED-COMPONENTS.md §3.3); hoje só documentado.
3. **Comparações externas (Codex):** executar [validation/spice-cross-check-plan.md](validation/spice-cross-check-plan.md)
   com ngspice e Xyce (inclui Latch/Flip-flop, seção 3.15). O exportador `xyce` continua `dialect-unverified` até os casos
   3.1, 3.2, 3.6 e 3.11 passarem.
4. **Melhorias pequenas anotadas:** o Inspector não recusa, ao digitar, um nome de medidor igual a um id de componente ou a um
   rótulo de outra rede (hoje só a netlist acusa); o leiaute automático do Spice ainda deixa texto encostando em componente
   e fios sobre rótulos em circuitos carregados do texto; diferença aceita de maiúsculas (Fast Sim recusa rótulo que difere do
   sinal só na caixa; Spice liga `VB` a `vb`).
5. **Exemplos do catálogo** com os novos estilos de medidor (seta, Hall, tensão nome/signs): o autor pretende incluí-los
   dentro de outros exemplos.

## Como testar

```bash
npm test                       # Windows: npm.cmd test; se "Offline manifest is outdated": npm run offline:manifest
node scripts/check.mjs
EEVL_CHROME_NO_SANDBOX=1 CHROME=<caminho do chrome> node scripts/check-circuit-editor-browser.mjs   # 100/100 na main
```

Capturas de tela (tema claro e escuro, 8 orientações) devem ser inspecionadas, não só geradas. Não há checador de navegador
do Fast Sim: o Inspector e os rótulos do Fast Sim só foram testados em Node e por capturas.

## Regras que não mudam

Não invente validação; nada de `eval`/`Function`; texto em UTF-8; pt-BR, en e es com paridade de chaves; não editar `VERSION`
à mão; não fazer merge automático; infraestrutura de uso geral em módulos compartilhados, lógica de um aplicativo no módulo do
aplicativo (AGENTS.md). Atualizar catálogo e documentação ao mudar contratos.
