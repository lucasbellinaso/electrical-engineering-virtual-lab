model Replay
  parameter Real Rs=1.405, Rr=1.395, Lm=0.1722, Lss=0.005839+Lm, Lrr=0.005839+Lm;
  parameter Real Lf=0.001, Rf=0.01, p=2, J=0.0131, B=0.003;
  parameter Real Lst=Lss+Lf, D=Lst*Lrr-Lm*Lm;
  input Real va "Vab, V";
  input Real vb "Vbc, V";
  Real psa(start=0,fixed=true), psb(start=0,fixed=true), pra(start=0,fixed=true), prb(start=0,fixed=true), wm(start=0,fixed=true);
  Real ia, ib, ic, isa, isb, ira, irb, torque, load;
equation
  isa=(Lrr*psa-Lm*pra)/D; isb=(Lrr*psb-Lm*prb)/D;
  ira=(Lst*pra-Lm*psa)/D; irb=(Lst*prb-Lm*psb)/D;
  ia=isa; ib=-isa/2+sqrt(3)*isb/2; ic=-isa/2-sqrt(3)*isb/2;
  der(psa)=(2*va+vb)/3-(Rs+Rf)*isa;
  der(psb)=vb/sqrt(3)-(Rs+Rf)*isb;
  der(pra)=-Rr*ira-p*wm*prb; der(prb)=-Rr*irb+p*wm*pra;
  torque=1.5*p*(psa*isb-psb*isa);
  load=if time>=0.6 then 15 else 0;
  J*der(wm)=torque-load-B*wm;
end Replay;
