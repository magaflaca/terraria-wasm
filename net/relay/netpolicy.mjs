// Addresses the relay may reach: public ones only; this machine only on config.allowOwnPorts.
import net from 'node:net';
import os from 'node:os';
import dns from 'node:dns/promises';

const BLOCKED_V4 = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]];
// no ::ffff:0:0/96: BlockList would match every IPv4 address; mapped addresses are unmapped first
const BLOCKED_V6 = [['::', 128], ['::1', 128], ['100::', 64], ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]];

const family = (address) => (net.isIPv6(address) ? 'ipv6' : 'ipv4');
const unmap = (address) => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] || address;

export function createPolicy(config, log) {
  const blocked = new net.BlockList();
  for (const [a, n] of BLOCKED_V4) blocked.addSubnet(a, n, 'ipv4');
  for (const [a, n] of BLOCKED_V6) blocked.addSubnet(a, n, 'ipv6');

  const own = new net.BlockList();
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list || []) own.addAddress(i.address, i.family === 'IPv6' ? 'ipv6' : 'ipv4');
    }
  } catch (e) {
    log('cannot list interfaces, relying on config.ownAddresses:', e.message);
  }
  for (const a of config.ownAddresses || []) own.addAddress(a, family(a));
  const ownPorts = new Set(config.allowOwnPorts || []);

  const isPublic = (address) => {
    const a = unmap(address);
    return net.isIP(a) !== 0 && !blocked.check(a, family(a)) && !own.check(a, family(a));
  };

  /** { address, local } to dial, or null when not allowed. Servers on this machine are reached on loopback. */
  const resolvePublic = async (host, port) => {
    if (!host || host.length > 253 || !/^[A-Za-z0-9.:\-\[\]]+$/.test(host)) return null;
    const bare = host.replace(/^\[|\]$/g, '');
    let addrs;
    try {
      addrs = net.isIP(bare) ? [bare] : (await dns.lookup(bare, { all: true })).map((a) => a.address);
    } catch {
      return null;
    }
    addrs = addrs.map(unmap);
    // refuse if any resolved address is internal (DNS rebinding)
    if (!addrs.length || addrs.some((a) => blocked.check(a, family(a)))) return null;
    if (addrs.some((a) => own.check(a, family(a)))) return ownPorts.has(port) ? { address: '127.0.0.1', local: true } : null;
    return { address: addrs.find(net.isIPv4) || addrs[0], local: false };
  };

  return { isPublic, resolvePublic };
}
