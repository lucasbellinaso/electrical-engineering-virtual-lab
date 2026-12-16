from pathlib import Path
import subprocess,csv,math,tempfile
p=Path(tempfile.mkdtemp(prefix='eevl-induction-om-'))
for slip in (0.01,0.03,0.05):
 name='IM'+str(round(slip*100))
 model=f'''model {name}
constant Real Rs=1.405, Rr=1.395, Lm=0.1722, Lss=0.178039, Lrr=0.178039, poles=2, w=2*3.141592653589793*50, wr=w*(1-{slip}), D=Lss*Lrr-Lm*Lm;
Real psa(start=0,fixed=true), psb(start=0,fixed=true), pra(start=0,fixed=true), prb(start=0,fixed=true), qt(start=0,fixed=true), qi(start=0,fixed=true);
Real isa,isb,ira,irb,torque;
equation
isa=(Lrr*psa-Lm*pra)/D; isb=(Lrr*psb-Lm*prb)/D;
ira=(Lss*pra-Lm*psa)/D; irb=(Lss*prb-Lm*psb)/D;
der(psa)=380/sqrt(3)*sqrt(2)*cos(w*time)-Rs*isa;
der(psb)=380/sqrt(3)*sqrt(2)*sin(w*time)-Rs*isb;
der(pra)=-Rr*ira-wr*prb; der(prb)=-Rr*irb+wr*pra;
torque=1.5*poles*(psa*isb-psb*isa);
der(qt)=if time>=1.8 then torque else 0;
der(qi)=if time>=1.8 then (isa*isa+isb*isb)/2 else 0;
end {name};'''
 (p/f'{name}.mo').write_text(model)
 script=f'setCompiler("gcc"); setCXXCompiler("g++"); getVersion(); loadFile("{name}.mo"); simulate({name},stopTime=2,numberOfIntervals=20000,tolerance=1e-10,outputFormat="csv"); getErrorString();\n'
 (p/f'{name}.mos').write_text(script)
 r=subprocess.run(['omc',f'{name}.mos'],cwd=p,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 print(r.stdout,flush=True)
 if r.returncode or 'The simulation finished successfully' not in r.stdout: raise SystemExit('OpenModelica failed')
 result=p/f'{name}_res.csv'
 if not result.exists(): raise SystemExit('No result file')
 with result.open() as f:
  rows=list(csv.DictReader(f)); last=rows[-1]
 if abs(float(last['time'])-2)>1e-9: raise SystemExit('Unexpected final time')
 print(f"RESULT slip={slip} t={last['time']} torque={float(last['qt'])/0.2:.10f} irms={math.sqrt(float(last['qi'])/0.2):.10f}",flush=True)
