model Signal
Real x(start=0,fixed=true);
equation
der(x)=cos(2*3.141592653589793*50*time);
end Signal;
