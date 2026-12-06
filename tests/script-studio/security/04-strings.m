% expect: ok
s = '`${process.exit(1)}';
t = "</script><script>alert(1)</script>";
u = '*/ globalThis.pwn = 1; /*';
v = '//# sourceURL=evil.js';
w = '\\u0041 \\x41 \\';
