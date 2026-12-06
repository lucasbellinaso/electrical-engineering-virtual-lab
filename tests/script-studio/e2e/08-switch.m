% Switch com texto e com numero
op = 'mul';
a = 6;
b = 7;
switch op
  case 'add'
    r = a + b;
  case 'sub'
    r = a - b;
  case 'mul'
    r = a * b;
  otherwise
    r = NaN;
end
k = 3;
switch k
  case 1
    t = 10;
  case 2
    t = 20;
  case 3
    t = 30;
  otherwise
    t = 40;
end
z = 9;
switch z
  case 1
    u = 1;
  otherwise
    u = -1;
end
