import { alphabet, validEndpoint } from './lanSession';

export interface Pairing {
  ip: string;
  code: string;
}

const prefix = 'SAKI-LAN:1:';

export function pairingText({ ip, code }: Pairing) {
  return prefix + ip + ':' + code;
}

// Only accept our versioned payload. Never open links or take the sync
// direction from a QR code. The phone owns the mode and confirmations.
export function parsePairing(text: string): Pairing | null {
  if (text.length > 64 || !text.startsWith(prefix)) return null;
  const split = text.lastIndexOf(':');
  const ip = text.slice(prefix.length, split);
  const code = text.slice(split + 1);
  if (
    !validEndpoint(ip) ||
    code.length !== 20 ||
    [...code].some((c) => !alphabet.includes(c))
  )
    return null;
  return { ip, code };
}
