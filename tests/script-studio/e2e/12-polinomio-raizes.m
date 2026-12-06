% Raizes, avaliacao e produto de polinomios reais
p = [1 -6 11 -6];
r = sort(roots(p));
v = polyval(p, 4);
q = conv([1 2], [1 -3]);
dp = polyder(p);
