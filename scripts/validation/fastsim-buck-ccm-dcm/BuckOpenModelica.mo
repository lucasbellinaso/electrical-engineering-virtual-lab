within;
model BuckOpenModelica
  parameter Real Vin(unit="V") = 48;
  parameter Real Vref(unit="V") = 24;
  parameter Real L(unit="H") = 1e-3;
  parameter Real C(unit="F") = 100e-6;
  parameter Real Rlight(unit="Ohm") = 100;
  parameter Real Rheavy(unit="Ohm") = 8.695652173913;
  parameter Real Ron(unit="Ohm") = 1e-3;
  parameter Real Ts(unit="s") = 100e-6;
  parameter Real loadRelease(unit="s") = 30e-3;
  parameter Real Kp = 0.01;
  parameter Real Ki = 20;
  parameter Real minDuty = 0.02;
  parameter Real maxDuty = 0.95;

  Real iL(unit="A", start=0, fixed=true);
  Real vo(unit="V", start=0, fixed=true);
  discrete Real duty(start=0.5, fixed=true);
protected
  discrete Real integral(start=0.5, fixed=true);
  discrete Real errorV(start=0);
  discrete Real command(start=0.5);
  discrete Real offTime(unit="s", start=Ts/4);
  discrete Real onTime(unit="s", start=3*Ts/4);
  discrete Integer cycle(start=-1, fixed=true);
  Real loadCurrent(unit="A");
  Boolean gate;
  Boolean extinguish;
  Boolean currentActive(start=true);
equation
  when sample(0, Ts) then
    cycle = pre(cycle) + 1;
    errorV = Vref - vo;
    command = pre(integral) + (Kp + Ki*Ts)*errorV;
    duty = min(max(command, minDuty), maxDuty);
    integral = if command >= minDuty and command <= maxDuty then pre(integral) + Ki*Ts*errorV else pre(integral);
    offTime = (cycle + duty/2)*Ts;
    onTime = (cycle + 1 - duty/2)*Ts;
  end when;

  // Comparador com portadora triangular de 0 a 1 e vale no início do ciclo.
  gate = time < offTime or time >= onTime;

  // A corrente de roda livre continua depois da borda de desligamento.
  // O diodo bloqueia no primeiro zero e o indutor permanece sem corrente até o próximo pulso.
  extinguish = not gate and iL <= 0;
  when {initial(), edge(gate), extinguish} then
    currentActive = gate;
  end when;
  when extinguish then
    reinit(iL, 0);
  end when;

  loadCurrent = vo/Rlight + (if time < loadRelease then vo/(Rheavy + Ron) else 0);
  der(iL) = if gate then (Vin - Ron*iL - vo)/L
            elseif currentActive then (-Ron*iL - vo)/L
            else 0;
  der(vo) = (iL - loadCurrent)/C;
  annotation(experiment(StartTime=0, StopTime=0.08, Interval=1e-6, Tolerance=1e-10));
end BuckOpenModelica;
