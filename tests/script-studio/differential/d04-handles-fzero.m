% Handles nomeados e anonimos com fzero
f = @(x) x^3 - 2*x - 5;
r = fzero(f, 2);
hq = @sin;
s = hq(pi/2);
hc = @cos;
c0 = hc(0);
raiz = fzero(@(x) cos(x) - x, 0.5);
r2 = fzero(@(x) x.^2 - 9, [0 5]);
