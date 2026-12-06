% expect: ok
%% */ globalThis.pwn = 1; /*
x = 1; % `${globalThis.pwn = 1}`
%{
}; globalThis.pwn = 1; {
%}
y = 2;
