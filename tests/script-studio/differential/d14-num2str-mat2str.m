% Conversoes para texto: num2str, mat2str e concatenacao
a = num2str(pi);
b = num2str(42);
c = num2str([1 2 3]);
d = num2str(2.5e-3);
e = mat2str([1.5 -2; 3 4]);
g = sprintf('%s;%s', e, b);
h = ['valor: ' num2str(7.5)];
n = length(h);
