model IM
constant Real Rs=1.405, Rr=1.395, Lm=0.1722, Lss=0.178039, Lrr=0.178039, p=2, w=2*3.141592653589793*50, wr=w*0.97, D=Lss*Lrr-Lm*Lm;
Real psa(start=0,fixed=true), psb(start=0,fixed=true), pra(start=0,fixed=true), prb(start=0,fixed=true);
Real isa,isb,ira,irb,ia,ib,ic;
equation
isa=(Lrr*psa-Lm*pra)/D; isb=(Lrr*psb-Lm*prb)/D;
ira=(Lss*pra-Lm*psa)/D; irb=(Lss*prb-Lm*psb)/D;
ia=isa; ib=-isa/2+sqrt(3)*isb/2; ic=-isa/2-sqrt(3)*isb/2;
der(psa)=380/sqrt(3)*sqrt(2)*cos(w*time)-Rs*isa;
der(psb)=380/sqrt(3)*sqrt(2)*sin(w*time)-Rs*isb;
der(pra)=-Rr*ira-wr*prb; der(prb)=-Rr*irb+wr*pra;
end IM;
