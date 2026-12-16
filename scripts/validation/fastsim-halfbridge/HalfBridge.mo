model HalfBridge
parameter Real i0=2, t1=20.37109375e-6, t2=21.37109375e-6, t3=70.37109375e-6, t4=71.37109375e-6;
constant Real ron=0.01, roff=1e9, vf=0.7, R=1, L=0.01;
Real i(start=i0,fixed=true),v,iH,iL;
Boolean gH,gL;
equation
gH = time < t1 or time >= t4;
gL = time >= t2 and time < t3;
iH = if gH then (100-v)/ron else if v>100+vf then (100-v+vf)/ron else (100-v)/roff;
iL = if gL then v/ron else if v< -vf then (v+vf)/ron else v/roff;
iH=iL+i;
L*der(i)=v-50-R*i;
end HalfBridge;
