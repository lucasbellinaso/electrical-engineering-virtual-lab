% expect: error:sysNoProperty|fieldNotFound|fieldAccess
G = tf(1, [1 2 1]);
y = G.__proto__;
