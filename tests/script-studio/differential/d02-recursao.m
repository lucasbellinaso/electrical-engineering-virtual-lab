% Recursao: fatorial, Fibonacci e soma de vetor por cauda
f5 = fatorial(5);
f0 = fatorial(0);
fib = [fibo(1) fibo(2) fibo(6) fibo(10)];
s = somaRec([1 2 3 4 5]);
s0 = somaRec([]);

function y = fatorial(n)
  if n <= 1
    y = 1;
  else
    y = n * fatorial(n - 1);
  end
end

function y = fibo(n)
  if n < 3
    y = 1;
  else
    y = fibo(n - 1) + fibo(n - 2);
  end
end

function s = somaRec(v)
  if isempty(v)
    s = 0;
  else
    s = v(1) + somaRec(v(2:end));
  end
end
