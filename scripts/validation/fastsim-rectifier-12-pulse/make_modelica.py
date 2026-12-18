import json,re,math
D=json.load(open('domain.json'));N=lambda s:'n_'+re.sub(r'[^A-Za-z0-9_]','_',str(s));I=lambda s:'c_'+re.sub(r'[^A-Za-z0-9_]','_',str(s))
Es=D['elements'];nodes=set()
for e in Es:
 for k in ['a','b','sa','sb']:
  if k in e:nodes.add(e[k])
code=['model RectifierValidation', '''model SCR
 extends Modelica.Electrical.Analog.Interfaces.OnePort;
 input Boolean fire;
 parameter Real Ron=0.01, Roff=1e9, Vf=1, Ih=0.01;
 discrete Boolean on(start=false,fixed=true);
equation
 i=if on then (v-Vf)/Ron else v/Roff;
 when {initial(),change(fire),v>Vf,i<Ih,i<0} then
   on=if initial() then false else if pre(on) then (if fire then i>=0 else i>=Ih) else fire and v>Vf;
 end when;
end SCR;''']
for node in sorted(nodes):code.append('Modelica.Electrical.Analog.Interfaces.Pin '+N(node)+';')
code.append('Modelica.Electrical.Analog.Basic.Ground ground;')
for e in Es:
 k=e['kind'];id=I(e.get('id',''))
 if k=='R':code.append(f'Modelica.Electrical.Analog.Basic.Resistor {id}(R={e["value"]});')
 elif k=='L':
  code.append(f'Modelica.Electrical.Analog.Basic.Inductor {id}(L={e["value"]},i(start={e.get("i0",0)},fixed=true));')
  if e.get('rpar'):code.append(f'Modelica.Electrical.Analog.Basic.Resistor {id}_par(R={e["rpar"]});')
 elif k=='C':code.append(f'Modelica.Electrical.Analog.Basic.Capacitor {id}(C={e["value"]},v(start={e.get("v0",0)},fixed=true));')
 elif k=='V':
  z=D['inputs'][e['input']]
  if z['kind']=='dc':code.append(f'Modelica.Electrical.Analog.Sources.ConstantVoltage {id}(V={z["value"]*e.get("gain",1)});')
  else:code.append(f'Modelica.Electrical.Analog.Sources.SineVoltage {id}(V={z["amp"]},f={z["w"]/(2*math.pi)},phase={z["ph"]});')
 elif k=='XF':code.append(f'Modelica.Electrical.Analog.Ideal.IdealTransformer {id}(n={e["ratio"]});')
 elif k=='THY':code.append(f'SCR {id};')
code += ['discrete Real alpha(start=80,fixed=true), filt(start=0,fixed=true), integral(start=0,fixed=true), err, ff, lower;','discrete Boolean fire[12];','Real vdc, vref;','equation','connect(ground.p,n_0);','vdc=n_N4.v;','vref=if time < 0.05 then 400 else if time < 0.15 then 400+400*(time-0.05)/0.1 else if time < 0.2 then 800 else if time < 0.25 then 800-400*(time-0.2)/0.05 else 400;']
for e in Es:
 k=e['kind'];id=I(e.get('id',''))
 if k=='M':continue
 if k in ['R','L','C','V','THY']:
  a,b=N(e['a']),N(e['b']);code.append(f'connect({id}.p,{a}); connect({id}.n,{b});')
  if k=='L' and e.get('rpar'):code.append(f'connect({id}_par.p,{a}); connect({id}_par.n,{b});')
  if k=='THY':code.append(f'{id}.fire=fire[{int(e["id"][2:])}];')
 elif k=='XF':code.append(f'connect({id}.p1,{N(e["a"])}); connect({id}.n1,{N(e["b"])}); connect({id}.p2,{N(e["sa"])}); connect({id}.n2,{N(e["sb"])});')
code += ['''when sample(0,0.0001) then
 filt=pre(filt)+0.0625*(vdc-pre(filt));
 err=vref-filt;
 ff=53.6-(vref-600)*(0.07175+0.00003375*(vref-600));
 lower=max(10,pre(alpha)-0.12);
 alpha=min(80,max(lower,ff-0.009*err-pre(integral)));
 integral=if (ff-0.009*err-pre(integral)>lower or err<0) and (ff-0.009*err-pre(integral)<80 or err>0) then pre(integral)+0.0005*err else pre(integral);
end when;''','''when sample(0,0.000005) then
 for k in 1:12 loop
  fire[k]=mod(360*60*time-{300,120,180,0,60,240,270,90,150,330,30,210}[k]-alpha,360)<120;
 end for;
end when;''','annotation(experiment(StopTime=0.03,Interval=2e-5,Tolerance=1e-7));','end RectifierValidation;']
open('rectifier-generated.mo','w').write('\n'.join(code)+'\n');print('source bytes',len('\n'.join(code)))
