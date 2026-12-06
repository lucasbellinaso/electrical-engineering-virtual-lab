% Funcoes com varias saidas, nargin e nargout
[s, p] = somaProd(2, 3, 4);
[q] = somaProd(5, 6);
[a, b, c] = trio(7);
[u, v] = trio(2);
t = [s p q];

function [s, p] = somaProd(x, y, z)
  if nargin < 3
    z = 1;
  end
  s = x + y + z;
  p = x * y * z;
end

function [u, v, w] = trio(x)
  u = x;
  v = 2 * x;
  if nargout > 2
    w = x^2;
  else
    w = -1;
  end
end
