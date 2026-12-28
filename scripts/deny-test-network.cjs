const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof target?.path === "string" && !target.port) return connect.apply(this, args);
  throw Error("Tests may not open network connections");
};
globalThis.fetch = async () => {
  throw Error("Missing synthetic fetch fixture");
};
