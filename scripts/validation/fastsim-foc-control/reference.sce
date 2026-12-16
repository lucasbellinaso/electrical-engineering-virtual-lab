// Scilab replay of the specified discrete controller, driven by recorded inputs.
// The implementation is separate, but the algorithm and update ordering are shared.
Ts=1e-4; Rs=1.405; Rr=1.395; Lm=0.1722; Lrr=Lm+0.005839; Lss=Lm+0.005839;
kr=Lm/Lrr; Req=Rs+kr^2*Rr+0.01; Leq=Lss-Lm^2/Lrr+0.001; ta=Rr/Lrr;
p=2; J=0.0131; wci=2*%pi*10000/20; Kpd=Leq*wci; Kid=Req*wci;
psir=Lm*5.5; KT=1.5*p*kr*psir; Kpw=J*(wci/10)/KT; Kiw=Kpw*(wci/10)/4;
input=csvRead(getenv('FOC_CONTROL_INPUT')); N=size(input,1);
res=zeros(N,11); theta=0; xd=0; xq=0; xw=0; psi=0;
for n=1:N
  ia=input(n,2);ib=input(n,3);ic=input(n,4);wm=input(n,5);wref=input(n,6);vdc=input(n,7);
  id=(2/3)*(ia*cos(theta)+ib*cos(theta-2*%pi/3)+ic*cos(theta+2*%pi/3));
  iq=-(2/3)*(ia*sin(theta)+ib*sin(theta-2*%pi/3)+ic*sin(theta+2*%pi/3));
  idref=min(max(psir/Lm+(10/Lm)*(psir-psi),0),12);
  iqmax=sqrt(max(15^2-idref^2,0)); err=wref-wm;
  rawIq=Kpw*err+xw; iqref=min(max(rawIq,-iqmax),iqmax);
  limitedI=abs(rawIq)>iqmax; xw=xw+Ts*(Kiw*err+(Kiw/Kpw)*(iqref-rawIq));
  wsl=ta*Lm*iqref/max(psi,0.2*psir); ws=p*wm+wsl;
  ed=idref-id; eq=iqref-iq;
  vd=Kpd*ed+xd-ws*Leq*iq-kr*ta*psi; vq=Kpd*eq+xq+ws*Leq*id+kr*p*wm*psi;
  mag=sqrt(vd^2+vq^2); limitedV=mag>vdc/sqrt(3); scale=min(1,(vdc/sqrt(3))/max(mag,1e-30));
  vds=scale*vd; vqs=scale*vq;
  xd=xd+Ts*(Kid*ed+(Kid/Kpd)*(vds-vd)); xq=xq+Ts*(Kid*eq+(Kid/Kpd)*(vqs-vq));
  thv=theta+0.5*ws*Ts; ph=[thv;thv-2*%pi/3;thv+2*%pi/3];
  vphase=vds*cos(ph)-vqs*sin(ph); off=-0.5*(max(vphase)+min(vphase));
  modv=min(max(2*(vphase+off)/max(vdc,1),-1),1);
  psi=psi+Ts*ta*(Lm*id-psi); theta=theta+Ts*ws; if theta>2*%pi then theta=theta-2*%pi;end
  res(n,:)=[modv' id iq idref iqref psi wsl bool2s(limitedI) bool2s(limitedV)];
end
csvWrite(res,getenv('FOC_CONTROL_OUTPUT'));
exit
