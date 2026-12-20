# Fast Sim — correções propostas para componentes elétricos

Documento de trabalho com base na [revisão c00f190](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/commit/c00f1904de3a87bf1f0cc27b33bc37da1aa74def). Nenhuma alteração do simulador acompanha esta proposta. Os resultados abaixo vêm de ensaios isolados do núcleo JavaScript e da leitura da montagem da rede. Os critérios de aceite são propostas para os testes futuros.

Consulte o [contrato atual do Fast Sim](../FAST-SIM.md). A [auditoria #316](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/316) reúne ensaios adicionais de acionamento, comutação e precisão numérica. Este documento cobre quatro questões de componentes e não substitui os dados daquela auditoria.

| Ordem | Componente | Natureza do achado | Risco principal |
| --- | --- | --- | --- |
| 1 | Transformador acoplado | Erro de montagem em k = 1 | Corrente magnetizante incorreta ou falha ao iniciar |
| 2 | IGBT convencional | Simplificação explícita do modelo | Caminho reverso e distribuição de perdas incorretos |
| 3 | Indutor e capacitor | Validação incompleta no núcleo | Resistência negativa ignorada ou circuito passivo instável |
| 4 | Indutor com Rpar | Grandeza medida ambígua | Confusão entre corrente de estado e corrente terminal |

## 1. Transformador com acoplamento perfeito

Em [model.js](../../assets/js/fastsim/model.js), no ramo `transformer`, o código calcula `lmSelf` antes de tratar `level='coupled'`. Em k = 1, ele atribui L1 a `lm`, mas cria o elemento `_Lm` com o valor anterior de `lmSelf`. O valor de um campo de outro nível de modelagem passa a influenciar o resultado. O caso se refere a `transformer`, não a `cinductor`, cujo domínio exclui o acoplamento perfeito.

**Reprodução.** Usar L1 = 10 mH, L2 = 40 mH, k = 1, r1 = r2 = 0, primário em 1 V CC, secundário com 100 Ω e referência em ambos os lados. Variar apenas o campo residual `lm`. A derivada inicial da corrente magnetizante é V₁/L1 = 100 A/s. Em 1 ms, com estado inicial nulo, devem circular 0,1 A no ramo magnetizante. A tensão secundária deve ser 2 V com polaridades correspondentes.

| lm residual | Resultado observado na montagem ou no modelo contínuo | Esperado |
| --- | --- | --- |
| 0 | Erro de indutância nula | 100 A/s |
| 10 mH | 100 A/s | 100 A/s |
| 100 mH | 10 A/s | 100 A/s |

**Correção proposta.** Resolver os parâmetros por nível antes de calcular as grandezas derivadas. Em k = 1, usar L1 no ramo magnetizante e N₂/N₁ = √(L2/L1). Dispensar a leitura de `lm`, `n1` e `n2` do nível equivalente nesse modo. Preservar as resistências série e o tratamento próprio do núcleo trifásico. Evitar inverter a matriz singular de indutâncias em k = 1.

**Aceite.** Repetir com campos inativos ausentes e com os três valores da tabela. Comparar derivada, tensão e corrente com as referências analíticas, com erro relativo de até 10⁻⁸ em grandezas não nulas. Repetir após alternar os níveis no editor e após exportar e importar. Para k = 0, 0,9 e 0,999, comparar com dois indutores de mútua M = k√(L1 L2) em circuito com carga. Verificar separadamente o nível equivalente trifásico.

## 2. Condução reversa do IGBT convencional

Em [network.js](../../assets/js/fastsim/network.js), `IGBTD` representa tanto o IGBT como o MOSFET. Com gate alto, o canal resistivo conduz nos dois sentidos. Em [devices.js](../../assets/js/fastsim/devices.js), `igbtConductionLoss` atribui a corrente negativa ao canal quando o gate está alto. Trata-se de uma simplificação documentada. Ela altera a interpretação das perdas de um IGBT convencional com diodo em antiparalelo.

**Reprodução.** Impor −10 A na convenção coletor → emissor, com Vf = 0,7 V e rf = rce = Ron = 10 mΩ. Para o diodo, a referência é |I| (Vf + rf |I|) = 8 W. Para o canal resistivo, I² Ron = 1 W.

| Gate | Perdas atuais (IGBT, diodo) | Referência para IGBT convencional (IGBT, diodo) |
| --- | --- | --- |
| Baixo | (0, 8) W | (0, 8) W |
| Alto | (1, 0) W | (0, 8) W |

**Correção proposta.** Propagar a tecnologia desde a montagem até a rede, o cálculo de perdas e as medições. No IGBT convencional, habilitar o caminho direto pelo gate, bloquear a condução reversa do canal e manter o diodo disponível nos dois estados do gate. Sem diodo, testar o bloqueio reverso com fonte de tensão e resistência limitadora. No MOSFET, preservar a condução reversa do canal ligado. Identificar separadamente a corrente do canal e a do diodo para evitar dupla contagem de perdas. Documentar diferenças entre parâmetros da rede elétrica e curvas usadas apenas na estimativa térmica.

**Aceite.** Cobrir corrente positiva, nula e negativa, ambos os estados do gate, com e sem diodo, e o MOSFET como controle. No ensaio de −10 A com diodo, esperar Vce ≈ −0,8 V e 8 W no diodo nos dois estados, admitindo 1 mV e 0,02 W para a configuração acima, sem perdas de comutação. Conferir com uma rede explícita de chave unidirecional e diodo. Simular um braço com carga indutiva e tempo morto, verificar continuidade da corrente e integrar perdas por dispositivo. Reavaliar os exemplos que dependem da aproximação anterior e registrar a mudança de comportamento.

## 3. Resistências parasitas de elementos passivos

**Reprodução.** No núcleo de rede, usar um único componente com energia inicial e resistor externo de 1 Ω em paralelo, sem fontes. Os dois casos abaixo produzem polo positivo. É uma consequência matemática de aceitar parâmetros ativos em campos destinados a perdas passivas.

| Elemento | Valor inválido | Polo observado | Referência analítica |
| --- | --- | --- | --- |
| C = 1 mF | rser = −2 Ω | +1000 s⁻¹ | −1 / [(R + rser) C] |
| L = 1 mH | rpar = −0,5 Ω | +1000 s⁻¹ | −(R ∥ rpar) / L |

Na montagem do indutor linear, `rser` negativa também pode ser ignorada pela condição `rs > 0`. A cobertura de rejeição na interface gráfica ainda precisa ser verificada.

**Correção proposta.** Validar valores finitos e não negativos antes de expandir o componente e no ponto de entrada da rede que aceita esses campos. Preservar as convenções atuais de zero para ausência de resistência série ou desativação do ramo paralelo. Aplicar as mesmas regras aos equivalentes não lineares e aos parâmetros calculados por expressão. Informar instância, parâmetro e valor. Evitar correções silenciosas por valor absoluto ou truncamento.

**Aceite.** Testar valor omitido, zero, positivo, negativo, NaN e infinito nas entradas que os aceitam. Cobrir JSON, EVLM, editor e núcleo direto. Nos casos passivos válidos, comparar a resposta livre com a exponencial analítica e verificar energia armazenada não crescente. Manter disponíveis modelos ativos intencionais por componentes apropriados.

## 4. Corrente de estado e corrente terminal do indutor

**Reprodução.** Aplicar 10 V a um indutor com iL(0) = 0, rser = 0 e Rpar = 10 Ω. A sonda interna de corrente do elemento L retorna 0 A. A corrente fornecida pela fonte é 1 A. As duas leituras representam grandezas diferentes.

**Proposta de contrato.** Preservar a sonda existente e o estado iL. Disponibilizar explicitamente a corrente terminal, com sinal positivo de p para n. Para o modelo paralelo, iTerminal = iL + vL/Rpar. Quando houver DCR em série, usar a tensão interna do ramo paralelo. Com Rpar desativada, iTerminal = iL. Identificar as duas opções no editor, na ajuda e nos sinais exportados. Usar a corrente terminal para potência de entrada e a corrente do ramo ideal para energia magnética do indutor linear.

**Aceite.** Comparar a nova saída com amperímetro externo em série. Repetir com polaridade invertida, Rpar desativada, DCR não nula e corrente inicial diferente de zero. Conferir a lei dos nós e o balanço entre potência terminal, variação da energia e dissipação em ambas as resistências. Garantir que gráficos antigos mantenham a grandeza original.

## Sequência de validação

Abrir uma implementação por tema, começando pelo transformador. Registrar o teste que reproduz a condição antes da correção e executá-lo novamente depois. Usar [os testes da rede](../../tests/fastsim-network.test.mjs) como ponto de partida e acrescentar testes de montagem e de integração onde necessários. Para cada ensaio, guardar revisão, circuito, parâmetros, condições iniciais, método, passo, tolerância e erro medido.

A convergência de diodos de bypass com curvas fotovoltaicas é acompanhada na [PR #538](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/538). A localização temporal da extinção de diodos no acionamento de 600 V pertence à investigação da #316. Esses ensaios tratam de fenômenos distintos da condução reversa do IGBT.
