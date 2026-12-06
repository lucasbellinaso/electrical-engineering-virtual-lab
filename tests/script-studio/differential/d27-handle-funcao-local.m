% Handle para funcao local e anonima que chama funcao local
h = @quadrado;
r = h(4);
g = @(x) quadrado(x) + 1;
s = g(3);
vs = g([1 2 3]);

function y = quadrado(x)
  y = x.^2;
end
