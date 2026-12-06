% Erro dentro de funcao local: linha e nome da funcao do erro
antes = 1;
r = checa(4);
depois = 2;

function y = checa(x)
  y = x + 1;
  if x > 3
    error('Valor grande demais: %d', x);
  end
end
