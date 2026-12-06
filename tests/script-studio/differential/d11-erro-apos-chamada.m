% Erro depois de chamadas de funcao: indice fora do limite
a = dobra(3);
b = dobra(a) + 1;
v = [1 2 3];
w = v(2);
c = v(7);
d = 5;

function y = dobra(x)
  y = 2 * x;
end
