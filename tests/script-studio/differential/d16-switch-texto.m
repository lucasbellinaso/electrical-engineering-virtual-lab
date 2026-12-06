% Switch com texto (comparacao de cadeias) e com numero
op = 'SOMA';
switch lower(op)
  case 'add'
    r1 = 1;
  case 'soma'
    r1 = 2;
  case 'mul'
    r1 = 3;
  otherwise
    r1 = 4;
end
op2 = 'x';
switch op2
  case 'y'
    r2 = 10;
  otherwise
    r2 = -1;
end
msg = 'b';
switch msg
  case 'a'
    r3 = 'A';
  case 'b'
    r3 = 'B';
end
k = 2;
switch k
  case 1
    r4 = 'um';
  case 2
    r4 = 'dois';
end
