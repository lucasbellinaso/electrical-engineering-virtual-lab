% Resposta ao degrau, ganho DC, discretizacao e acesso a campos de sistemas
G = tf(2, [1 1]);
[y, t] = step(G);
ys = y(end);
dc = dcgain(G);
Gn = G.num;
Gd2 = c2d(G, 0.1);
dn = Gd2.num;
p = pole(G);
