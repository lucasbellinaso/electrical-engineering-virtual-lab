// Buck assíncrono com carga alterada em 30 ms e PI digital amostrado a 10 kHz.
const C=(id,type,ports,params={})=>({id,type,ports,params});
const components=[
C('Vin','vdc',{p:'in',n:'0'},{V:48}),C('Vref','constant',{y:'ref'},{value:24}),
C('Ctrl','script',{u1:'vo',u2:'ref',y1:'d'},{fn:'pi_ctrl',nin:2,nout:1,Ts:0.0001}),
C('Car','carrier',{y:'carrier'},{f:10000,min:0,max:1,phase:0}),C('PWM','pwm',{m:'d',c:'carrier',g:'gate',gn:'gate_n'},{deadTime:0}),
C('S','switch',{p:'in',n:'sw',g:'gate'},{Ron:1e-3,Roff:1e9}),C('D','diode',{a:'0',k:'sw'},{Ron:1e-3,Roff:1e9,Vf:0}),
C('AM','ammeter',{p:'sw',n:'l_in',i:'il'}),C('L','inductor',{p:'l_in',n:'out'},{L:1e-3}),C('C','capacitor',{p:'out',n:'0'},{C:1e-4}),
C('Rlight','resistor',{p:'out',n:'0'},{R:100}),C('Rheavy','resistor',{p:'out',n:'load'},{R:8.695652173913}),C('LoadSW','switch',{p:'load',n:'0',g:'loadgate'},{Ron:1e-3,Roff:1e9}),
C('LoadStep','step',{y:'loadgate'},{t0:0.03,before:1,after:0}),C('VM','voltmeter',{p:'out',n:'0',v:'vo'}),C('Pi','probe',{u:'il'},{name:'il'}),C('Pv','probe',{u:'vo'},{name:'vo'}),C('Pd','probe',{u:'d'},{name:'duty'})];
const functions=`function d = pi_ctrl(vo, ref, t)\n persistent xi = 0.5\n e = ref - vo;\n u = 0.01*e + xi + 0.002*e;\n d = min(max(u,0.02),0.95);\n if u == d\n xi = xi + 0.002*e;\n end\nend\n`;
export function makeBuckTransition(step = 2e-6) {
const model={format:'eevl-fastsim-model',version:1,name:'buck-transition',netlist:{components: structuredClone(components)},scripts:{init:'',functions,post:''},simulation:{tStop:0.08,dt:step,decimation:1,switchingEvents:true,eventQuant:1/256,analysisPeriod:0.0001}};
return model;
}
