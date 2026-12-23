# Dinâmica RMS de sequência positiva — máquina clássica

Motor experimental puro, sem Canvas/EVLM, em `assets/js/power-systems/rms-simulation.js`.
Base: [fluxo de potência](SEP-LOAD-FLOW.md) e [rede fasorial linear](SEP-PHASOR.md).
Estudo de estabilidade eletromecânica (fundamental RMS), não de chaveamento ou transitório EMT.

## Modelo e inicialização
`simulateRms(network,{machines,fNom=60,tStop=1,maxStep=0.01,relTol=1e-7,absTol=1e-9,maxSteps=100000,events=[],loadFlowOptions={}})`.
Tempo em segundos. Rede e buses como no fluxo. Exatamente uma máquina por barra PV original, sem máquina
em PQ/slack. Máquinas: `{id,bus,x,H,rating,D?}`, x é reatância transitória positiva em pu na base do sistema,
H é inércia em segundos na base da máquina, rating é S_nom/S_base (pu), D é amortecimento na base da máquina
em potência pu por velocidade pu (padrão 0). Slack é equivalente ideal de tensão fixa.
Cada PQ é convertido explicitamente em uma admitância constante equivalente no ponto de operação,
Y_load=-conj(S_PQ)/|V|², preservando o shunt preexistente. ZIP explícito é rejeitado nesta versão,
não convertido silenciosamente. Uma PQ com geração líquida vira admitância negativa, e não uma máquina.

Executar fluxo e exigir convergência. Para cada máquina, E=V+jx I, δ0=arg(E), Δω0=0,
Pm0=Pe0=P do fluxo (reatância sem perdas). |E| permanece constante. A rede inclui a fonte interna E∠δ
e a reatância série. A consistência inicial verifica a diferença de tensões e derivadas.
Equações na frequência nominal do referencial:
- δ' = 2π f_nom Δω
- Δω' = (Pm-Pe-D·rating·Δω)/(2 H·rating)
- Pe = Re{E I*}, f_rotor=f_nom(1+Δω).
A frequência do rotor não é necessariamente a frequência local da barra.

## Solução e eventos
O problema algébrico é eliminado resolvendo a rede fasorial linear em cada avaliação da derivada.
Usa ode45 compartilhado (Dormand–Prince adaptativo, passo máximo configurável); não é solver DAE geral.
As descontinuidades interrompem a integração precisamente no evento, aplicam a mudança e reiniciam
com os mesmos estados. Eventos de mesmo tempo são aplicados na ordem declarada:
- `{time,type:'branch',id,enabled}` altera um ramo físico;
- `{time,type:'mechanicalPower',id,value}` altera Pm em pu na base do sistema;
- `{time,type:'shunt',id,value:{re,im}}` fixa contribuição adicional de admitância de barra, 0 remove.
  Falta trifásica por admitância finita; não representa componente contínua, sequência negativa ou falta ideal.
Ilha sem fonte de tensão física ou interna é recusada pelo núcleo. Ilhas com máquinas usam seus ângulos internos,
sem implementar mudança de referencial. Retorno: `initialFlow,initialResidual,samples,stats`.
Samples contêm tempo, lado (normal/before/after), tensões RMS complexas das barras físicas,
potências/correntes de ramos ativos, δ, Δω, f_rotor, Pe, Pm, |E| e corrente injetada da máquina.
Instantes de evento têm amostras antes e depois (distintas mesmo com tempo igual); não interpolar através deles.
Passos aceitos adaptativos são gravados, não uma grade uniforme. maxSteps limita o total de tentativas do integrador.

## Método trapezoidal implícito (Tustin)
`method:'trapezoidal'` (padrão `'ode45'`, inalterado) integra com passo fixo `step` (s, padrão 0,005):
y₁ = y₀ + (h/2)[f(y₀)+f(y₁)], resolvido por Newton (`newtonTol`=1e-10 em norma ∞ da correção, `maxNewton`=20)
com Jacobiano por diferenças finitas da derivada já com a rede eliminada; a álgebra da rede é resolvida
a cada avaliação, de modo que δ, Δω e tensões ficam consistentes no fim do passo. Ordem 2, A-estável,
sem amortecimento numérico artificial. O passo de cada trecho é ajustado para terminar exatamente no
próximo evento (amostras antes/depois como no ode45). `stats.newtonIterations` conta as iterações.
Limitação: Jacobiano numérico denso e sem controle de erro/passo adaptativo; é o ponto de partida para
estados dinâmicos adicionais (AVR, governador) e redes maiores.

## Controladores (AVR, regulador de velocidade e blocos próprios)
`controllers:[{id,type,machine,...}]` acrescenta estados ao vetor integrado. Rede, máquinas e controle
são resolvidos juntos em cada derivada; no Tustin o Newton resolve tudo no mesmo passo. Medidas entregues
ao controlador (`g`): `vt` (|V| da barra da máquina, pu), `pe`, `speed` (Δω), `delta`, `frequency`, `emf`, `pm`, `time`.
Comandos: `efd` (tensão de campo, pu de E′) e `pm` (potência mecânica, pu do sistema).
- Máquina com `Tdo` (s) passa a ter E′ dinâmico: T′do·dE′/dt = Efd − E′ (modelo simplificado de fluxo
  constante, sem saliência nem saturação). Sem `Tdo`, |E| segue constante e não aceita AVR.
- `avr`: `{Ka,Ta=0.05,vref=Vt0,efdMin,efdMax}`; Ta·dx/dt = Efd0 + Ka(vref − vt) − x, Efd = limitação de x.
- `governor`: `{R,Tg=0.2}` (R em pu de velocidade por pu de potência da máquina); Tg·dPm/dt = Pref − (rating/R)Δω − Pm.
  O evento `mechanicalPower` muda a referência Pref.
- `custom`: `{init(meas)->x0[], derive(t,x,meas)->{dx,efd?,pm?}}`, a base para blocos desenhados.
Cada máquina aceita no máximo um controlador de campo e um de velocidade. Inicialização: referências
tomadas do fluxo (Vref = Vt0, Efd0 = E′0, Pref = Pm0), sem transitório. As amostras trazem `controllers[]`
(estados), `vt`, `efd` e `pmMech` (potência mecânica efetiva; `pm` é a referência).
Limitações: limitadores geram descontinuidade (o ode45 encolhe o passo e o Tustin perde ordem naquele
instante); blocos amostrados e laços algébricos entre controlador e rede ainda não são tratados.

## Validação e limites
`node --test tests/sep-rms.test.mjs`: o trapezoidal é comparado ao ode45 de tolerância apertada
(erro de δ < 1e-4 com h=1 ms; razão ≥ 8 ao quadruplicar o passo, ordem 2). Equilíbrio sem perturbação, abertura de linha com aceleração de rotor
isolado analítica, eventos no instante exato, convergência por refinamento de passo, carga Z inicializada e erros.
Refinamento compara δ (1e-6 rad) e Δω (1e-7 pu); casos analíticos usam 1e-8.
Controladores (AVR, governador, `custom`, `system`) e `Tdo` estão na seção "Controladores". Sem PSS dedicado, dinâmica de fluxo adicional, motores, modelos GD, saturação, PLL, controle por blocos
ou integração multitaxa com FastSim. Sem validação externa de estabilidade; montagem e fatoração densas
em cada avaliação precisam de benchmark/caching antes de grandes redes.
