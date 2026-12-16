model FOCReference
  constant Real pi=3.14159265358979323846, Ts=0.0001, Rs=1.405, Rr=1.395, Lm=0.1722, Lls=0.005839, Llr=0.005839, Lf=0.001, Rf=0.01, poles=2, J=0.0131, nominalId=5.5, maxI=15;
  constant Real Lrr=Llr+Lm, kr=Lm/Lrr, Leq=Lls+Lm-Lm*Lm/Lrr+Lf, Req=Rs+kr*kr*Rr+Rf, ta=Rr/Lrr, psir=Lm*nominalId, wci=2*pi*10000/20, Kpd=Leq*wci, Kid=Req*wci, Kpw=J*(wci/10)/(1.5*poles*kr*psir), Kiw=Kpw*(wci/10)/4;
  discrete Integer n(start=-1,fixed=true);
  discrete Real theta(start=0,fixed=true), xD(start=0,fixed=true), xQ(start=0,fixed=true), xW(start=0,fixed=true), psi(start=0,fixed=true);
  discrete Real ia,ib,ic,wm,wref,vdc,ma,mb,mc,id,iq,idref,iqref,wsl,amp,angle,e,iqu,iqmax,ws,ed,eq,vd,vq,vmag,scale,vds,vqs,thv,va,vb,vc,voff;
  discrete Boolean satI(start=false,fixed=true),satV(start=false,fixed=true);
algorithm
  when sample(0,Ts) then
    n:=pre(n)+1;
    angle:=if n<1000 then 0 else 2*pi*n/173;
    amp:=if n<1000 then 12 elseif n<2000 then 12 elseif n<3000 then 18 else 5;
    ia:=amp*cos(angle); ib:=amp*cos(angle-2*pi/3); ic:=amp*cos(angle+2*pi/3);
    wm:=if n<1000 then 0 elseif n<2000 then 50 elseif n<3000 then 120 else 20;
    wref:=if n<1000 then 0 elseif n<2000 then 300 elseif n<3000 then -180 else 20;
    vdc:=if n>=1000 and n<2000 then 60 else 600;
    id:=(2/3)*(ia*cos(pre(theta))+ib*cos(pre(theta)-2*pi/3)+ic*cos(pre(theta)+2*pi/3));
    iq:=-(2/3)*(ia*sin(pre(theta))+ib*sin(pre(theta)-2*pi/3)+ic*sin(pre(theta)+2*pi/3));
    idref:=min(max(psir/Lm+(10/Lm)*(psir-pre(psi)),0),12);
    iqmax:=sqrt(max(maxI^2-idref^2,0)); e:=wref-wm; iqu:=Kpw*e+pre(xW); iqref:=min(max(iqu,-iqmax),iqmax);
    satI:=abs(iqu)>iqmax;
    xW:=pre(xW)+Ts*(Kiw*e+(Kiw/Kpw)*(iqref-iqu));
    wsl:=ta*Lm*iqref/max(pre(psi),0.2*psir); ws:=poles*wm+wsl;
    ed:=idref-id; eq:=iqref-iq;
    vd:=Kpd*ed+pre(xD)-ws*Leq*iq-kr*ta*pre(psi);
    vq:=Kpd*eq+pre(xQ)+ws*Leq*id+kr*poles*wm*pre(psi);
    vmag:=sqrt(vd*vd+vq*vq); satV:=vmag>vdc/sqrt(3); scale:=if satV then vdc/(sqrt(3)*vmag) else 1;
    vds:=scale*vd; vqs:=scale*vq;
    xD:=pre(xD)+Ts*(Kid*ed+(Kid/Kpd)*(vds-vd)); xQ:=pre(xQ)+Ts*(Kid*eq+(Kid/Kpd)*(vqs-vq));
    thv:=pre(theta)+0.5*ws*Ts;
    va:=vds*cos(thv)-vqs*sin(thv); vb:=vds*cos(thv-2*pi/3)-vqs*sin(thv-2*pi/3); vc:=vds*cos(thv+2*pi/3)-vqs*sin(thv+2*pi/3);
    voff:=-0.5*(max(va,max(vb,vc))+min(va,min(vb,vc)));
    ma:=min(max(2/max(vdc,1)*(va+voff),-1),1);mb:=min(max(2/max(vdc,1)*(vb+voff),-1),1);mc:=min(max(2/max(vdc,1)*(vc+voff),-1),1);
    psi:=pre(psi)+Ts*ta*(Lm*id-pre(psi));
    theta:=pre(theta)+Ts*ws; if theta>2*pi then theta:=theta-2*pi; end if;
  end when;
end FOCReference;
