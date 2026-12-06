% Funcoes anonimas capturam as variaveis por valor no momento da criacao
k = 3;
f = @(x) k * x + 1;
k = 100;
y1 = f(2);
g = @(x, y) x.^2 + y;
y2 = g([1 2 3], 1);
h = @() 42;
y3 = h();
m = @(v) sum(v .* [1 2 3]);
y4 = m([4 5 6]);
A = [1 2; 3 4];
w = 10;
mw = @(x) x + w;
w = -5;
y5 = mw(A);
