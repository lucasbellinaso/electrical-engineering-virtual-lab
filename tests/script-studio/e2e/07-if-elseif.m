% If com elseif e operadores de curto-circuito
x = 7;
if x < 0
  s = 'negativo';
elseif x == 0
  s = 'zero';
elseif x < 10
  s = 'pequeno';
else
  s = 'grande';
end
code = 0;
if x > 5 && x < 8
  code = 1;
end
y = -2;
if y > 0 || y == -2
  flag = true;
else
  flag = false;
end
