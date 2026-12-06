% ode45 e integral com funcoes anonimas e handles
f = @(t, y) -2 * y;
[t, y] = ode45(f, [0 1], 1);
yfim = y(end);
q = integral(@(x) x.^2, 0, 1);
q2 = integral(@(x) exp(-x.^2), 0, 2);
k = 3;
q3 = integral(@(x) k * x, 0, 2);
