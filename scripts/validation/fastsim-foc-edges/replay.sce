// Independent sampled FOC + switching inverter + alpha-beta induction motor.
// Fixed-step RK4, piecewise-constant leg voltages. See README for limitations.
Rs=1.405; Rr=1.395; Lm=0.1722; Lss=Lm+0.005839; Lrr=Lm+0.005839; Lf=0.001; Rf=0.01;
Lst=Lss+Lf; det=Lst*Lrr-Lm^2; p=2; J=0.0131; B=0.003; Ts=1e-4; Vdc=600;
kr=Lm/Lrr; ta=Rr/Lrr; Req=Rs+kr^2*Rr+Rf; Leq=Lss-Lm^2/Lrr+Lf;
wci=2*%pi*10000/20; Kpd=Leq*wci; Kid=Req*wci; wcw=wci/10;
psir=Lm*5.5; KT=1.5*p*kr*psir; Kpw=J*wcw/KT; Kiw=Kpw*wcw/4;
function dx=plant(x,u,t)
  isa=(Lrr*x(1)-Lm*x(3))/det; isb=(Lrr*x(2)-Lm*x(4))/det;
  ira=(Lst*x(3)-Lm*x(1))/det; irb=(Lst*x(4)-Lm*x(2))/det;
  torque=1.5*p*(x(1)*isb-x(2)*isa); load=15*(t>=0.6);
  dx=[u(1)-(Rs+Rf)*isa;u(2)-(Rs+Rf)*isb;-Rr*ira-p*x(5)*x(4);-Rr*irb+p*x(5)*x(3);(torque-load-B*x(5))/J];
endfunction
h=evstr(getenv('FOC_STEP','0.000001')); ns=round(Ts/h); if abs(ns*h-Ts)>1e-14 then error('step must divide 100 us'); end
x=zeros(5,1); th=0; xd=0; xq=0; xw=0; psi=0; modv=zeros(3,1); raw=zeros(3,1); tchange=-ones(3,1);
schedule=csvRead(getenv('FOC_GATE_SCHEDULE')); pos=1; nGate=size(schedule,1);
if nGate<>241 | size(schedule,2)<>7 then error('invalid replay schedule');end
out=zeros(6021,5); wave=zeros(2000,6); wi=0; if abs(h-0.00000025)>1e-16 then error("waveform reference requires 0.25 us"); end
for n=0:6020
  t=n*Ts;
  isa=(Lrr*x(1)-Lm*x(3))/det; isb=(Lrr*x(2)-Lm*x(4))/det;
  ia=isa; ib=-isa/2+sqrt(3)*isb/2; ic=-isa/2-sqrt(3)*isb/2;
  out(n+1,:)=[t x(5) ia ib ic];
  if n==6020 then break; end
  // Discrete controller: copied as equations, not executable EEVL code or replay.
  id=(2/3)*(ia*cos(th)+ib*cos(th-2*%pi/3)+ic*cos(th+2*%pi/3));
  iq=-(2/3)*(ia*sin(th)+ib*sin(th-2*%pi/3)+ic*sin(th+2*%pi/3));
  idref=min(max(psir/Lm+(10/Lm)*(psir-psi),0),12);
  iqmax=sqrt(max(15^2-idref^2,0)); wref=min(max((1000*2*%pi/60)/0.2*(t-0.05),0),1000*2*%pi/60);
  e=wref-x(5); iqu=Kpw*e+xw; iqref=min(max(iqu,-iqmax),iqmax);
  xw=xw+Ts*(Kiw*e+(Kiw/Kpw)*(iqref-iqu));
  wsl=ta*Lm*iqref/max(psi,0.2*psir); ws=p*x(5)+wsl;
  ed=idref-id; eq=iqref-iq;
  vd=Kpd*ed+xd-ws*Leq*iq-kr*ta*psi; vq=Kpd*eq+xq+ws*Leq*id+kr*p*x(5)*psi;
  mag=sqrt(vd^2+vq^2); gain=min(1,(Vdc/sqrt(3))/max(mag,1e-30)); vds=gain*vd; vqs=gain*vq;
  xd=xd+Ts*(Kid*ed+(Kid/Kpd)*(vds-vd)); xq=xq+Ts*(Kid*eq+(Kid/Kpd)*(vqs-vq));
  thv=th+0.5*ws*Ts; angles=[thv;thv-2*%pi/3;thv+2*%pi/3];
  vphase=vds*cos(angles)-vqs*sin(angles); voff=-0.5*(max(vphase)+min(vphase));
  modv=min(max(2*(vphase+voff)/Vdc,-1),1);
  psi=psi+Ts*ta*(Lm*id-psi); th=th+Ts*ws; if th>2*%pi then th=th-2*%pi; end
  for j=0:ns-1
    tj=t+j*h; frac=(j+0.5)/ns; carrier=1-4*min(frac,1-frac); // phase 180 degrees: peak at t=0
    next=bool2s(modv>carrier);
    for q=1:3
      if next(q)<>raw(q) then raw(q)=next(q);tchange(q)=tj;end
    end
    isa=(Lrr*x(1)-Lm*x(3))/det; isb=(Lrr*x(2)-Lm*x(4))/det;
    currents=[isa;-isa/2+sqrt(3)*isb/2;-isa/2-sqrt(3)*isb/2];
    leg=Vdc*raw;
    for q=1:3
      if tj-tchange(q)<1e-6-1e-14 then leg(q)=Vdc*(currents(q)<0);end
    end
    if n>=6000 & n<6020 then
      // Replay exact recorded gate times; split the RK4 interval at every edge.
      if pos<nGate then
        while pos<nGate & schedule(pos+1,1)<=tj+1e-14
          pos=pos+1; if pos==nGate then break;end
        end
      end
      gs=schedule(pos,2:7);
      for q=1:3
        if gs(2*q-1)==1 then leg(q)=Vdc;
        elseif gs(2*q)==1 then leg(q)=0;
        else leg(q)=Vdc*(currents(q)<0);end
      end
    end
    if n>=6000 & n<6020 & modulo(j,4)==0 then wi=wi+1;wave(wi,:)=[tj x(5) currents' leg(1)-leg(2)];end
    if n>=6000 & n<6020 then
      left=tj; finish=tj+h;
      while left<finish-1e-15
        if pos<nGate then
          while pos<nGate & schedule(pos+1,1)<=left+1e-14
            pos=pos+1; if pos==nGate then break;end
          end
        end
        right=finish; if pos<nGate then right=min(right,schedule(pos+1,1));end
        d=right-left; if d<=0 then error('nonpositive replay segment');end
        gs=schedule(pos,2:7);
        isa=(Lrr*x(1)-Lm*x(3))/det;isb=(Lrr*x(2)-Lm*x(4))/det;
        currents=[isa;-isa/2+sqrt(3)*isb/2;-isa/2-sqrt(3)*isb/2];
        for q=1:3
          if gs(2*q-1)==1 then leg(q)=Vdc;
          elseif gs(2*q)==1 then leg(q)=0;
          else leg(q)=Vdc*(currents(q)<0);end
        end
        u=[(2*leg(1)-leg(2)-leg(3))/3;(leg(2)-leg(3))/sqrt(3)];
        k1=plant(x,u,left);k2=plant(x+d*k1/2,u,left+d/2);k3=plant(x+d*k2/2,u,left+d/2);k4=plant(x+d*k3,u,left+d);
        x=x+d*(k1+2*k2+2*k3+k4)/6;left=right;
      end
    else
      u=[(2*leg(1)-leg(2)-leg(3))/3;(leg(2)-leg(3))/sqrt(3)];
      k1=plant(x,u,tj);k2=plant(x+h*k1/2,u,tj+h/2);k3=plant(x+h*k2/2,u,tj+h/2);k4=plant(x+h*k3,u,tj+h);
      x=x+h*(k1+2*k2+2*k3+k4)/6;
    end
  end
end
if wi<>2000 then error('incorrect waveform sample count');end
csvWrite(out,getenv('FOC_OUTPUT'));csvWrite(wave,getenv('FOC_WAVE_OUTPUT')); 
exit

