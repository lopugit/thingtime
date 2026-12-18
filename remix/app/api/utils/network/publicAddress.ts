import { BlockList, isIP } from 'node:net';
import { isBlockedLopuProviderHostname } from '../lopu/userVaultCore';

// Public-unicast policy for server-initiated requests to user-supplied hosts
// (historical avatars, link previews). Combines the shared private/reserved
// blocklists with: IPv4 class E, IPv6 outside global unicast 2000::/3, and the
// Teredo/6to4 transition prefixes that tunnel to arbitrary IPv4 hosts.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const special = new BlockList();
special.addSubnet('240.0.0.0', 4, 'ipv4');
special.addSubnet('2001::', 23, 'ipv6');
special.addSubnet('2002::', 16, 'ipv6');

export const isPublicUnicastAddress = (address: string): boolean => {
	const family = isIP(address);
	return (
		!!family &&
		!isBlockedLopuProviderHostname(address) &&
		!special.check(address, family === 4 ? 'ipv4' : 'ipv6') &&
		(family === 4 || globalV6.check(address, 'ipv6'))
	);
};
