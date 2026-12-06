% Sistemas: tf, feedback, serie e campos G.num, G.den, G.Ts
G = tf(1, [1 2 1]);
H = tf([1 0], [1 3]);
F = feedback(G, H);
Gn = G.num;
Gd = G.den;
Ts0 = G.Ts;
S = G * H;
Soma = G + H;
Pol = pole(G);
