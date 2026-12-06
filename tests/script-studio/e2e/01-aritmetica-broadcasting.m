% Aritmetica elemento a elemento e broadcasting
a = [1 2 3];
b = [10; 20];
M = b + a;
N = a .* a - 2 ./ (a + 1);
P = M / 2;
q = 2 ^ 10;
r = mod(17, 5);
s = -a .^ 2;
t = a' * a;
