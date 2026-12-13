loadXcosLibs();
// PWM transitions at 0 and 37 us in each 100 us period, 20 periods.
T=1e-4; D=0.37; tf=0.002; dtout=1e-6;
times=[]; vals=[];
for k=0:19
    times=[times; k*T; k*T+D*T]; vals=[vals; 48; 0];
end
times=[times;tf]; vals=[vals;48];
V_in=struct("time",times,"values",vals);
objs=list();
objs(1)=FROMWSB("define");
objs(1).model.rpar.objs(1).graphics.exprs=["V_in";"0";"1";"1"];
objs(2)=CLR("define");
objs(2).graphics.exprs=["1000";"s+1000"];
objs(3)=TOWS_c("define");
objs(3).graphics.exprs=["3000";"I_out";"0"];
objs(4)=CLOCK_c("define");
objs(4).model.rpar.objs(2).graphics.exprs=[string(dtout);"0"];
objs(5)=scicos_link(from=[1 1 0],to=[2 1 1]);
objs(6)=scicos_link(from=[2 1 0],to=[3 1 1]);
objs(7)=scicos_link(from=[4 1 0],to=[3 1 1],ct=[1 -1]);
scs_m=scicos_diagram(props=scicos_params(tf=tf, tol=[1e-10,1e-10,1e-12,100000,0,1,0]),objs=objs);
scicos_simulate(scs_m,list());
csvWrite([I_out.time I_out.values], getenv("XCOS_OUTPUT"));
exit
