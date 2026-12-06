% Media, desvio padrao, variancia e mediana
x = [2 4 4 4 5 5 7 9 12 3];
m = mean(x);
s = std(x);
s0 = std(x, 1);
md = median(x);
v = var(x);
M = [1 2 3; 4 5 6; 7 8 10];
cm = mean(M);
rm = mean(M, 2);
