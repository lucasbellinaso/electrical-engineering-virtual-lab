% Carga de um capacitor em circuito RC com exp
R = 1e3;
C = 1e-6;
tau = R * C;
t = linspace(0, 5 * tau, 51);
Vc = 5 * (1 - exp(-t / tau));
Vmax = max(Vc);
ic = (5 / R) * exp(-t / tau);
idx = find(t >= tau, 1);
Vtau = Vc(idx);
