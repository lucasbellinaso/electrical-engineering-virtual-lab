# FastSim · Validação por etapas do acionamento de indução

O objetivo é comparar o [acionamento completo](../../experiments/fast-sim/examples/inverter-motor.json) com referências independentes. O piloto já compara a máquina isolada com OpenModelica e executa o acionamento completo no FastSim. A validação externa da malha fechada continua pendente.

Base `179607203e0e293e64542c1397fc8a5ac8b10097`, Linux x86-64, Node 24.24.0, OpenModelica v1.28.0-dev.beta.1.19+ge970447.cmake. Executar os blocos Bash na raiz do repositório, com Node, GCC, Make e `omc` no PATH conforme o caso. Para instalação local do OpenModelica, configurar OPENMODELICAHOME se necessário. Os arquivos gerados pelo OMC ficam em diretório temporário. O teste de disponibilidade do Scilab 2027.0.0 executou o exemplo batch_simulation.zcos com `scilab -nw`. A comparação com Xcos ainda exige um modelo próprio.

## Distribuição do trabalho

Uma tarefa por sessão. Luna executa casos delimitados, calcula métricas e identifica o primeiro desvio. Terra constrói referências independentes, confere convenções e integra os casos. Cada modelo recebe o ID, a revisão, as entradas e os critérios antes de começar. A distribuição é sugerida e pode ser invertida para revisão independente.

| ID | Responsável | Trabalho e evidência de conclusão |
|---|---|---|
| F0 | Luna | Rodar os testes do exemplo e o ensaio de 1 s abaixo. Registrar a conectividade, sinais finitos, chamadas do controle e métricas por janela. Repetir após alterações. |
| F1 | Terra | Reproduzir a máquina isolada abaixo. Estender para escorregamentos de 1%, 3% e 5%, comparando torque e corrente RMS com circuito equivalente e OpenModelica. O piloto de 3% cobre apenas o torque. |
| F2 | Luna | Gerar entradas de teste para Clarke/Park, inversa e sequência zero. Usar abc = [1, −0.5, −0.5] e ângulos 0 e π/2. Esperar dq = [1, 0] e [0, −1] na convenção do exemplo. Verificar reconstrução com erro máximo de 1e−10 por componente nesse ensaio unitário. |
| F3 | Terra | Implementar o controle indireto no Xcos com as mesmas entradas gravadas, sem copiar o bloco do FastSim. Conferir F2, estimativa de fluxo, escorregamento, avanço angular, PIs, desacoplamento, saturação e recuperação. Entregar a primeira amostra divergente e as saídas dq, referências e modulantes. |
| F4 | Luna | Isolar um braço com comandos conhecidos e depois os três braços. Capturar bordas de porta sem decimação, verificar ausência de condução comandada simultânea e medir o tempo morto de 1 µs. Separar comando de porta e condução pelos diodos. |
| F5 | Terra | Aplicar as mesmas portas ao inversor, filtro e máquina no OpenModelica. Comparar tensão de linha, corrente, torque e velocidade. Igualar quedas, resistências, convenções de corrente e condições iniciais. Documentar diferenças inevitáveis antes de comparar. |
| F6 | Terra | Após F3 e F5, fechar a malha com controle independente e planta de referência. Comparar partida, aceleração, degrau e recuperação. Repetir refinando dt e tolerâncias. Uma planta excitada por portas gravadas cobre F5, mas ainda não exerce a realimentação. |
| F7 | Luna | Conferir balanço de energia no mesmo intervalo, incluindo energia armazenada, cobre, atrito, filtro e semicondutores. Testar a rede térmica separadamente com potência prescrita e tempo suficiente para sua dinâmica. |
| F8 | Terra | Revisar as diferenças com outra implementação, executar as perturbações e consolidar a cobertura por grandeza. Preservar os casos que falharam para regressão. |

F0, F1, F2 e F4 podem avançar em paralelo. A máquina do teste fasorial existente possui outros parâmetros. Manter os dois casos identificados separadamente.

### Instruções prontas para delegar

**Luna**

> Execute somente o caso indicado em docs/validation/fastsim-foc.md na revisão informada. Confira as entradas e unidades, rode os comandos aplicáveis e registre o número de amostras e o pior erro com instante. Não altere o simulador, o exemplo original ou as tolerâncias. Se faltar uma dependência ou referência, indique exatamente qual. Entregue a ficha de resultado e o comando reproduzível.

**Terra**

> Implemente ou reproduza somente a referência do caso indicado em docs/validation/fastsim-foc.md. Use as equações e parâmetros físicos, sem reutilizar o algoritmo do FastSim na referência. Verifique sinais, unidades, condições iniciais, relógios e eventos. Registre versões, modelo e comando. Localize o primeiro desvio e repita com refinamento. Separe erro numérico de hipótese física diferente. Não altere o motor nem aprove a malha inteira a partir de um subsistema.

**Ficha de resultado**

```text
Caso e revisão do EEVL =
Modelo de referência, versão e hash =
Comando e ambiente =
Entradas, convenções e condições iniciais =
Passos, relógios, janela, eventos e amostras =
Grandeza, unidade, métrica e limite definido antes do ensaio =
Resultado, erro máximo e instante ou janela =
Refinamento e primeira divergência =
Estado e escopo da conclusão =
Arquivos para reprodução =
```

Usar aprovado, reprovado, bloqueado ou exploratório por grandeza. Falta de critério quantitativo implica resultado exploratório. Falta de referência impede aprovação externa. Nunca ajustar uma tolerância para acomodar o erro observado. Para correntes próximas de zero usar erro absoluto ou escala nominal declarada. Conferir os eixos antes de comparar amostras e preservar os dois lados das comutações.

## F0 · Sistema completo no FastSim

A [especificação do exemplo](../FAST-SIM.md) usa barramento de 600 V, inversor de dois níveis, filtro de 1 mH e 10 mΩ por fase, motor de 4 kW, 380 V, 50 Hz e dois pares de polos. A portadora de 10 kHz tem pico em t = 0. O controlador amostra a cada 100 µs. O modelo usa Park invariante em amplitude. A referência sobe até 1000 rpm entre 0.05 e 0.25 s. A carga aumenta para 15 N·m em 0.6 s.

```bash
node --test tests/fastsim-example.test.mjs tests/fastsim-crosscheck.test.mjs tests/fastsim-events.test.mjs
node scripts/bench-fastsim.mjs --tStop 1 --json
```

Os três testes de fastsim-example passaram, inclusive o ensaio curto de 0.15 s. Para observar o degrau, executar o segundo completo. O comando abaixo preserva os parâmetros originais. Cada linha informa início e fim da janela em segundos, contagem, velocidade média e mínima em rpm, torque médio em N·m e máximo de |ia + ib + ic| em A.

```bash
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runModel} from './assets/js/fastsim/runner.js';
const m=JSON.parse(readFileSync('experiments/fast-sim/examples/inverter-motor.json','utf8'));
const loader=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const {signals:s,t,times,stats}=await runModel(m,{}, {loader});
const rpm=Array.from(s.SPS1,w=>w*30/Math.PI);
const phase=['AM1','AM2','AM3'].map(n=>s[n]);
const torque=s['M1.Te'];
for(const a of [rpm,torque,...phase,s.Tload]) assert(a.length===t.length && a.every(Number.isFinite));
assert(t.at(-1)>=0.9999 && s.Tload.at(-1)===15);
for(const [start,end] of [[0,0.05],[0.05,0.25],[0.25,0.6],[0.6,0.8],[0.8,1]]){
  const idx=Array.from(t.keys()).filter(k=>t[k]>=start && t[k]<end);
  assert(idx.length);
  const mean=a=>idx.reduce((acc,k)=>acc+a[k],0)/idx.length;
  console.log(start,end,idx.length,mean(rpm),Math.min(...idx.map(k=>rpm[k])),
    mean(torque),Math.max(...idx.map(k=>Math.abs(phase[0][k]+phase[1][k]+phase[2][k]))));
}
console.log('last',t.at(-1),rpm.at(-1),'calls',stats.scriptCalls,'dq',times.dq?.length);
JS
```

| Janela (s) | Evento | Velocidade média (rpm) | Mínima (rpm) | Torque médio (N·m) |
|---|---|---:|---:|---:|
| [0, 0.05) | Magnetização | ≈ 0 | 0 | ≈ 0 |
| [0.05, 0.25) | Aceleração | 498.973 | ≈ 0 | 7.015 |
| [0.25, 0.6) | Antes da carga | 1000.582 | 999.878 | 0.314 |
| [0.6, 0.8) | Degrau e recuperação | 997.776 | 973.236 | 15.313 |
| [0.8, 1) | Regime com carga | 999.996 | 999.772 | 15.313 |

Foram 10001 chamadas do controle e 10001 amostras dq. Com dt de 1 µs e decimação 49, o último registro contínuo foi em 0.999992 s. Usar os tempos próprios de dq, ref e fl. Os extremos da tabela são os observados na grade gravada. Para medir pulsos de 1 µs, registrar eventos ou usar janelas curtas sem decimação.

O benchmark altera a grade de registro e o passo mecânico para 20 µs e desativa o pós-processamento. Nos últimos 100 ms, a referência interna de 1 µs sem eventos deu 5.53738 A RMS por fase em média, 15.30962 N·m e 32.45193 W de perdas nos seis IGBTs. Desvios relativos assinados em relação a essa execução:

| dt | Eventos | Corrente RMS | Torque médio | Perdas |
|---|---|---:|---:|---:|
| 5 µs | Não | +0.235% | +0.084% | +3.142% |
| 5 µs | Sim | −0.014% | +0.031% | −0.162% |
| 10 µs | Não | +0.715% | +0.082% | +7.605% |
| 10 µs | Sim | −0.039% | +0.038% | −0.192% |
| 20 µs | Não | +3.397% | +0.653% | −20.552% |
| 20 µs | Sim | −0.091% | +0.038% | −0.244% |

A sensibilidade das perdas justifica medi-las separadamente. Os parâmetros térmicos e de perdas são ilustrativos. Uma execução de 1 s não determina o regime térmico do dissipador. Para F6, fixar limites por grandeza antes de rodar, incluindo queda máxima de velocidade, tempo de recuperação com banda e permanência definidas, torque médio, corrente RMS, erro dq, fluxo e instantes de evento. Repetir sem carga, com degrau nominal e com limitação de corrente, mantendo cada variação em cópia do modelo.

## F1 · Referência externa da máquina isolada

Ensaio trifásico equilibrado a 380 V RMS de linha, 50 Hz, escorregamento de 3% e velocidade mecânica imposta de 1455 rpm. Usar os parâmetros elétricos da máquina do exemplo, com alimentação diretamente nos terminais, sem filtro ou inversor. Fluxos iniciais nulos, sem saturação ou perdas no ferro. O OpenModelica resolve os fluxos αβ de estator e rotor e integra o torque de 1.8 a 2 s. O FastSim calcula a média de 20000 passos de 10 µs. O critério piloto é erro relativo de torque inferior a 1% neste ponto.

| Caso | FastSim (N·m) | OpenModelica (N·m) | Erro relativo |
|---|---:|---:|---:|
| Máquina do exemplo de 4 kW | 17.40264 | 17.37996 | 0.13048% |
| Máquina do teste fasorial, 230 V RMS de fase | 65.15137 | 65.09157 | 0.09187% |

O primeiro caso é reproduzido abaixo. Para o segundo, usar os parâmetros de [fastsim-crosscheck.test.mjs](../../tests/fastsim-crosscheck.test.mjs) nos dois modelos, incluindo a tensão de fase. O teste existente tem limite de 3% contra a referência fasorial e apenas imprime a comparação de corrente.

```bash
set -eu
work=$(mktemp -d)
export work
cat > "$work/im.mos" <<'MOS'
setCommandLineOptions("--target=gcc"); setCompiler("gcc"); setCXXCompiler("g++"); getVersion();
loadString("model IM
constant Real Rs=1.405, Rr=1.395, Lm=0.1722, Lss=0.178039, Lrr=0.178039, p=2, w=2*3.141592653589793*50, wr=w*0.97, D=Lss*Lrr-Lm*Lm;
Real psa(start=0,fixed=true), psb(start=0,fixed=true), pra(start=0,fixed=true), prb(start=0,fixed=true), q(start=0,fixed=true);
Real isa,isb,ira,irb,torque;
equation
isa=(Lrr*psa-Lm*pra)/D; isb=(Lrr*psb-Lm*prb)/D;
ira=(Lss*pra-Lm*psa)/D; irb=(Lss*prb-Lm*psb)/D;
der(psa)=380/sqrt(3)*sqrt(2)*cos(w*time)-Rs*isa;
der(psb)=380/sqrt(3)*sqrt(2)*sin(w*time)-Rs*isb;
der(pra)=-Rr*ira-wr*prb; der(prb)=-Rr*irb+wr*pra;
torque=1.5*p*(psa*isb-psb*isa);
der(q)=if time>=1.8 then torque else 0;
end IM;");
simulate(IM,stopTime=2,numberOfIntervals=20000,tolerance=1e-10,outputFormat="csv"); getErrorString();
MOS
(cd "$work" && omc im.mos)
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createNetwork} from './assets/js/fastsim/network.js';
import {createInductionMotor} from './assets/js/fastsim/devices.js';
const Rs=1.405,Rr=1.395,Ls=.005839,Lr=.005839,Lm=.1722,p=2,dt=1e-5,ws=2*Math.PI*50,wm=ws*.97/p,Vpk=380*Math.sqrt(2/3);
const m=createInductionMotor({Rs,Rr,Ls,Lr,Lm,p});
const net=createNetwork({elements:[...['a','b','c'].map((ph,k)=>({id:`V${ph}`,kind:'V',a:ph,b:'0',input:k})),...m.electricalElements('M',{a:'a',b:'b',c:'c'},3)]});
for(const ph of 'abc')net.addProbe({id:`i${ph}`,type:'i',element:`M_L${ph}`});
const ii=['ia','ib','ic'].map(n=>net.outputIndex(n)),st=net.stepper(dt),x=net.x0(),y=new Float64Array(net.ny),S=m.initialState(),u=new Float64Array(6);
let sum=0,n=0;

for(let k=0;k<200000;k++){const t=k*dt;for(let j=0;j<3;j++)u[j]=Vpk*Math.cos(ws*t-j*2*Math.PI/3);
const e=m.emf(S,wm);u[3]=e[0];u[4]=e[1];u[5]=e[2];st.step(x,u,[],y);const i=ii.map(j=>y[j]);if(k>=180000){sum+=m.torque(S,i);n++}m.stepFlux(S,i,wm,dt)}


const lines=readFileSync(process.env.work+'/IM_res.csv','utf8').trim().split(/\r?\n/);
const last=lines.at(-1).split(',').map(Number);
assert(last[0]===2 && n===20000);
const ref=last[lines[0].split(',').indexOf('"q"')]/0.2;
const relative=Math.abs(sum/n-ref)/Math.abs(ref);
console.log({ref,fastsim:sum/n,relative});
assert(relative<0.01);
JS
```

## Verificação preliminar da instalação

Antes de diagnosticar o acionamento, conferir os casos RC e RL abaixo. O piloto usou 1 V, estado inicial nulo, duração de 5 ms e grades de 501 e 1001 pontos. Os maiores desvios entre FastSim e OpenModelica foram 1.315e−9 V e 6.673e−10 A, respectivamente, arredondados para cima. Os limites deste ensaio não se aplicam ao acionamento.

<details>
<summary>Executar RC e RL contra a solução analítica e OpenModelica</summary>

```bash
set -eu
work=$(mktemp -d)
export work
omc --version
node --version
node --input-type=module <<'JS'
import {createNetwork} from './assets/js/fastsim/network.js';
import {readFileSync, writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const cwd = process.env.work;
for (const [kind,R,value,unit] of [['C',1000,1e-6,'V'],['L',10,0.01,'A']]) {
  const net = createNetwork({elements:[
    {id:'V1',kind:'V',a:'1',b:'0',input:0},
    {id:'R1',kind:'R',a:'1',b:'2',value:R},
    {id:kind+'1',kind,a:'2',b:'0',value}
  ]});
  const eq = kind==='C' ? '1e-6*der(y)=(1-y)/1000' : '0.01*der(y)=1-10*y';
  for (const N of [500,1000]) {
    const name='CheckR'+kind+N, dt=0.005/N;
    const mos=[
      'setCommandLineOptions("--target=gcc");','setCompiler("gcc");','setCXXCompiler("g++");',
      'loadString("model '+name+' Real y(start=0,fixed=true); equation '+eq+'; end '+name+';");',
      'simulate('+name+',stopTime=0.005,numberOfIntervals='+N+',tolerance=1e-10,outputFormat="csv");',
      'getErrorString();'
    ];
    writeFileSync(cwd+'/run.mos',mos.join('\n'));
    const log=execFileSync('omc',['run.mos'],{cwd,encoding:'utf8'});
    assert(log.includes('The simulation finished successfully'),log);
    const rows=readFileSync(cwd+'/'+name+'_res.csv','utf8').trim().split(/\r?\n/);
    assert(rows.shift().startsWith('"time","y",'));
    if(rows.length===N+2 && rows.at(-1)===rows.at(-2)) rows.pop();
    assert.equal(rows.length,N+1);
    const st=net.stepper(dt), x=net.x0();
    let analytical=0, external=0, reference=0;
    for(let k=0;k<=N;k++){
      if(k) st.step(x,[1],[]);
      const [t,y]=rows[k].split(',').map(v=>v.trim()?Number(v):NaN);
      assert(Math.abs(t-k*dt)<=1e-12 && Number.isFinite(y) && Number.isFinite(x[0]));
      const exact=-Math.expm1(-k*dt/0.001)*(kind==='C'?1:0.1);
      analytical=Math.max(analytical,Math.abs(x[0]-exact));
      external=Math.max(external,Math.abs(x[0]-y));
      reference=Math.max(reference,Math.abs(y-exact));
    }
    console.log({name,unit,dt,points:N+1,analytical,external,reference});
    assert(analytical<=1e-10 && external<=1e-8 && reference<=1e-8);
  }
}
JS
echo "Resultados em $work"
```

</details>
