// Minimal SOCKS5 client (RFC 1928): no authentication, CONNECT to an IPv4 address.
import net from 'node:net';

const REPLIES = {
  1: 'general failure',
  2: 'not allowed by ruleset',
  3: 'network unreachable',
  4: 'host unreachable',
  5: 'connection refused',
  6: 'TTL expired',
  7: 'command not supported',
  8: 'address type not supported',
};

function addressBytes(address) {
  if (!net.isIPv4(address)) throw new Error('only IPv4 targets go through proxies');
  return Buffer.from([1, ...address.split('.').map(Number)]);
}

export function socksConnect(proxy, address, port, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: proxy.host, port: proxy.port });
    let step = 'greeting';
    let buf = Buffer.alloc(0);
    const fail = (why) => {
      sock.destroy();
      reject(new Error(why));
    };
    sock.setNoDelay(true);
    sock.setTimeout(timeoutMs, () => fail(`timeout (${step})`));
    sock.on('error', (e) => fail(e.code || e.message));
    sock.on('close', () => fail(`closed (${step})`));
    let target;
    try {
      target = addressBytes(address);
    } catch (e) {
      return fail(e.message);
    }
    sock.on('connect', () => sock.write(Buffer.from([5, 1, 0])));
    const onData = (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (step === 'greeting') {
        if (buf.length < 2) return;
        if (buf[0] !== 5 || buf[1] !== 0) return fail('proxy wants authentication');
        buf = buf.subarray(2);
        step = 'connect';
        const port16 = Buffer.alloc(2);
        port16.writeUInt16BE(port);
        sock.write(Buffer.concat([Buffer.from([5, 1, 0]), target, port16]));
      }
      if (step === 'connect') {
        if (buf.length < 5) return;
        if (buf[0] !== 5) return fail('not a SOCKS5 proxy');
        if (buf[1] !== 0) return fail(REPLIES[buf[1]] || `error ${buf[1]}`);
        const size = buf[3] === 1 ? 10 : buf[3] === 4 ? 22 : buf[3] === 3 ? 7 + buf[4] : -1;
        if (size < 0) return fail('bad reply');
        if (buf.length < size) return;
        const rest = buf.subarray(size);
        sock.removeListener('data', onData);
        sock.removeAllListeners('close');
        sock.removeAllListeners('error');
        sock.removeAllListeners('timeout');
        sock.setTimeout(0);
        if (rest.length) sock.unshift(rest);
        resolve(sock);
      }
    };
    sock.on('data', onData);
  });
}
