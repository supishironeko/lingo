import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import selfsigned from 'selfsigned';
import { CERTS_DIR } from './config.mjs';

const CERT_FILE = path.join(CERTS_DIR, 'lan-cert.pem');
const KEY_FILE = path.join(CERTS_DIR, 'lan-key.pem');
const META_FILE = path.join(CERTS_DIR, 'lan-meta.json');

const VIRTUAL_IFACE_KEYWORDS = [
  'vethernet',
  'wsl',
  'docker',
  'vmware',
  'virtualbox',
  'vbox',
  'hyper-v',
  'tailscale',
  'warp',
  'cloudflare',
  'wireguard',
  'zerotier',
  'vpn',
  'hamachi',
  'nord',
  'proton',
  'mullvad',
  'openvpn',
  'anyconnect',
  'loopback',
  'bluetooth',
  'npcap',
  'virtual',
  'pseudo',
  'teredo',
  'isatap',
  'tun',
  'tap',
];

const WIFI_IFACE_KEYWORDS = ['wi-fi', 'wifi', 'wlan', 'wireless', 'airport'];
const ETHERNET_IFACE_KEYWORDS = ['ethernet', 'eth', 'lan'];

export function normalizeIpAddress(address) {
  if (typeof address !== 'string') return '';
  let ip = address.trim();
  // Strip IPv6 zone index if present (e.g., fe80::1%8)
  const pctIdx = ip.indexOf('%');
  if (pctIdx !== -1) {
    ip = ip.slice(0, pctIdx);
  }
  if (ip.toLowerCase().startsWith('::ffff:')) {
    return ip.slice(7);
  }
  return ip;
}

export function isLoopbackIp(address) {
  const ip = normalizeIpAddress(address).toLowerCase();
  if (!ip) return false;
  if (ip === '::1' || ip === 'localhost') return true;
  const parts = ip.split('.').map(Number);
  return (
    parts.length === 4 &&
    parts[0] === 127 &&
    parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  );
}

export function isPrivateIpv4(address) {
  const ip = normalizeIpAddress(address);
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  return false;
}

export function isPrivateClientIp(address) {
  const ip = normalizeIpAddress(address).toLowerCase();
  if (!ip) return false;
  if (isLoopbackIp(ip) || isPrivateIpv4(ip)) return true;
  // IPv6 Unique Local Address (fc00::/7) and Link-Local (fe80::/10)
  if (/^(?:fc|fd)[0-9a-f]{2}:/i.test(ip)) return true;
  if (/^fe[89ab][0-9a-f]:/i.test(ip)) return true;
  return false;
}

function getPrivateRangeRank(address) {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  return 2;
}

export function classifyNetworkInterface(ifaceName, entry = {}) {
  const lower = String(ifaceName || '').toLowerCase();
  const tokens = lower.split(/[^a-z0-9-]+/).filter(Boolean);
  const mac = String(entry.mac || '').toLowerCase();
  const netmask = String(entry.netmask || '');

  const nameLooksVirtual = VIRTUAL_IFACE_KEYWORDS.some((kw) => {
    if (kw === 'tun' || kw === 'tap') {
      return tokens.includes(kw) || /^tun\d+$|^tap\d+$/.test(lower);
    }
    return lower.includes(kw);
  });

  // Tunnel adapters such as CloudflareWARP expose an all-zero MAC and/or /32 point-to-point mask
  const isTunnelLike = mac === '00:00:00:00:00:00' || netmask === '255.255.255.255';
  const virtual = nameLooksVirtual || isTunnelLike;

  let priority = 10;
  if (!virtual) {
    if (WIFI_IFACE_KEYWORDS.some((kw) => lower.includes(kw))) {
      priority = 0; // Physical Wi-Fi first
    } else if (ETHERNET_IFACE_KEYWORDS.some((kw) => lower.includes(kw))) {
      priority = 1; // Physical Ethernet second
    } else {
      priority = 2; // Other physical NICs
    }
  }

  return { virtual, priority };
}

export function getPrivateLanIpv4Addresses(interfacesOverride = null) {
  const interfaces = interfacesOverride || os.networkInterfaces();
  const seen = new Set();
  const list = [];

  for (const [ifaceName, entries] of Object.entries(interfaces || {})) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && isPrivateIpv4(entry.address)) {
        const key = `${entry.address}|${ifaceName}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const { virtual, priority } = classifyNetworkInterface(ifaceName, entry);
        list.push({
          address: entry.address,
          name: ifaceName,
          virtual,
          priority,
          netmask: entry.netmask || '',
          mac: entry.mac || '',
        });
      }
    }
  }

  return list.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const rankDiff = getPrivateRangeRank(a.address) - getPrivateRangeRank(b.address);
    if (rankDiff !== 0) return rankDiff;
    return a.address.localeCompare(b.address);
  });
}

export function selectLanBindTarget({ requestedHost = null, interfacesOverride = null } = {}) {
  const lanEntries = getPrivateLanIpv4Addresses(interfacesOverride);
  const physicalEntries = lanEntries.filter((e) => !e.virtual);

  const trimmed = typeof requestedHost === 'string' ? requestedHost.trim() : '';
  if (trimmed) {
    const normalized = normalizeIpAddress(trimmed);
    if (normalized === '0.0.0.0' || normalized === '::' || normalized === '*') {
      throw new Error(
        'Binding ke 0.0.0.0 / :: tidak diizinkan demi privasi. Kosongkan LINGO_LAN_HOST untuk otomatis memilih Wi-Fi lokal, atau tentukan satu IP LAN privat spesifik (mis. 192.168.50.20).'
      );
    }
    if (!isPrivateIpv4(normalized) && !isLoopbackIp(normalized)) {
      throw new Error(
        `Alamat "${trimmed}" bukan IP LAN privat (RFC 1918) atau localhost. LINGO tidak boleh diekspos ke IP publik.`
      );
    }
    const matched = lanEntries.find((e) => e.address === normalized) || null;
    return {
      bindIp: normalized,
      selectedEntry: matched || {
        address: normalized,
        name: isLoopbackIp(normalized) ? 'localhost' : 'pilihan pengguna',
        virtual: false,
        priority: 0,
      },
      lanEntries,
      physicalEntries,
      explicit: true,
    };
  }

  const selectedEntry = physicalEntries[0] || null;
  return {
    bindIp: selectedEntry ? selectedEntry.address : null,
    selectedEntry,
    lanEntries,
    physicalEntries,
    explicit: false,
  };
}

export function extractCertSanEntries(certPem) {
  const x509 = new crypto.X509Certificate(certPem);
  const sanHosts = [];
  const sanIps = [];
  const rawSan = x509.subjectAltName || '';

  if (rawSan) {
    for (const part of rawSan.split(',')) {
      const item = part.trim();
      if (item.startsWith('DNS:')) {
        const host = item.slice(4).trim().toLowerCase();
        if (host && !host.includes('*') && !sanHosts.includes(host)) {
          sanHosts.push(host);
        }
      } else if (item.startsWith('IP Address:')) {
        const ip = normalizeIpAddress(item.slice('IP Address:'.length).trim());
        if (ip && !sanIps.includes(ip)) {
          sanIps.push(ip);
        }
      }
    }
  }

  return {
    sanHosts,
    sanIps,
    validFrom: x509.validFrom,
    validTo: x509.validTo,
    subject: x509.subject,
    issuer: x509.issuer,
  };
}

export function loadUserTrustedTlsCredentials(env = process.env) {
  const certEnv = env.LINGO_TLS_CERT?.trim();
  const keyEnv = env.LINGO_TLS_KEY?.trim();
  const caEnv = env.LINGO_TLS_CA?.trim();

  if (!certEnv && !keyEnv) {
    return null;
  }

  if (!certEnv || !keyEnv) {
    throw new Error(
      'Konfigurasi TLS tidak lengkap: atur kedua variabel lingkungan LINGO_TLS_CERT dan LINGO_TLS_KEY secara bersamaan.'
    );
  }

  const certPath = path.resolve(certEnv);
  const keyPath = path.resolve(keyEnv);
  const caPath = caEnv ? path.resolve(caEnv) : null;

  if (!fs.existsSync(certPath)) {
    throw new Error(`Berkas sertifikat TLS (LINGO_TLS_CERT) tidak ditemukan: ${certPath}`);
  }
  if (!fs.existsSync(keyPath)) {
    throw new Error(`Berkas kunci privat TLS (LINGO_TLS_KEY) tidak ditemukan: ${keyPath}`);
  }
  if (caPath && !fs.existsSync(caPath)) {
    throw new Error(`Berkas CA rantai TLS (LINGO_TLS_CA) tidak ditemukan: ${caPath}`);
  }

  const cert = fs.readFileSync(certPath, 'utf8');
  const key = fs.readFileSync(keyPath, 'utf8');
  const ca = caPath ? fs.readFileSync(caPath, 'utf8') : undefined;

  let certMeta;
  try {
    certMeta = extractCertSanEntries(cert);
  } catch (err) {
    throw new Error(
      `Berkas LINGO_TLS_CERT bukan sertifikat X.509 PEM yang valid: ${err?.message || err}`
    );
  }

  const expiresAtMs = Date.parse(certMeta.validTo);
  if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
    throw new Error(
      `Sertifikat TLS di ${certPath} sudah kedaluwarsa sejak ${certMeta.validTo}. Perbarui sertifikat terlebih dahulu.`
    );
  }

  try {
    // Verifies key format and that private key matches certificate public key
    tls.createSecureContext({ key, cert, ca });
  } catch (err) {
    throw new Error(
      `Pasangan LINGO_TLS_CERT dan LINGO_TLS_KEY tidak cocok atau tidak valid: ${err?.message || err}`
    );
  }

  return {
    source: 'custom',
    key,
    cert,
    ca,
    certPath,
    keyPath,
    caPath,
    sanHosts: certMeta.sanHosts,
    sanIps: certMeta.sanIps,
    validTo: certMeta.validTo,
    subject: certMeta.subject,
    issuer: certMeta.issuer,
    regenerated: false,
  };
}

export async function ensureLanTlsCredentials({
  env = process.env,
  bindIp = null,
  interfacesOverride = null,
} = {}) {
  const target = selectLanBindTarget({
    requestedHost: bindIp || env.LINGO_LAN_HOST?.trim() || env.HOST?.trim() || null,
    interfacesOverride,
  });

  // 1. Prefer user-supplied trusted certificate/key via environment variables
  const userCreds = loadUserTrustedTlsCredentials(env);
  if (userCreds) {
    return {
      ...userCreds,
      lanEntries: target.lanEntries,
      physicalEntries: target.physicalEntries,
      selectedEntry: target.selectedEntry,
      bindIp: target.bindIp,
    };
  }

  // 2. Fallback: project-local self-signed cert (never installed into OS trust store)
  fs.mkdirSync(CERTS_DIR, { recursive: true });

  const sanIpSet = new Set();
  for (const entry of target.physicalEntries) {
    sanIpSet.add(entry.address);
  }
  if (target.bindIp && isPrivateIpv4(target.bindIp)) {
    sanIpSet.add(target.bindIp);
  }
  const lanIps = Array.from(sanIpSet).sort();

  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  if (fs.existsSync(CERT_FILE) && fs.existsSync(KEY_FILE) && fs.existsSync(META_FILE)) {
    try {
      const meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
      const sameIps = JSON.stringify(meta.lanIps || []) === JSON.stringify(lanIps);
      const stillValid = typeof meta.expiresAt === 'number' && meta.expiresAt - now > sevenDaysMs;
      if (sameIps && stillValid) {
        const cert = fs.readFileSync(CERT_FILE, 'utf8');
        const key = fs.readFileSync(KEY_FILE, 'utf8');
        return {
          source: 'selfsigned',
          key,
          cert,
          ca: undefined,
          lanEntries: target.lanEntries,
          physicalEntries: target.physicalEntries,
          selectedEntry: target.selectedEntry,
          bindIp: target.bindIp,
          certPath: CERT_FILE,
          keyPath: KEY_FILE,
          sanHosts: ['localhost'],
          sanIps: ['127.0.0.1', ...lanIps],
          regenerated: false,
        };
      }
    } catch {
      // Regenerate below if metadata is corrupt
    }
  }

  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
    ...lanIps.map((ip) => ({ type: 7, ip })),
  ];

  const days = 365;
  const attrs = [{ name: 'commonName', value: 'LINGO Local LAN' }];
  const pems = await selfsigned.generate(attrs, {
    keySize: 2048,
    days,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'basicConstraints',
        cA: false,
      },
      {
        name: 'keyUsage',
        digitalSignature: true,
        keyEncipherment: true,
      },
      {
        name: 'extKeyUsage',
        serverAuth: true,
      },
      {
        name: 'subjectAltName',
        altNames,
      },
    ],
  });

  fs.writeFileSync(KEY_FILE, pems.private, { encoding: 'utf8', mode: 0o600 });
  fs.writeFileSync(CERT_FILE, pems.cert, { encoding: 'utf8' });
  fs.writeFileSync(
    META_FILE,
    JSON.stringify(
      {
        createdAt: now,
        expiresAt: now + days * 24 * 60 * 60 * 1000,
        lanIps,
        fingerprint: pems.fingerprint || null,
      },
      null,
      2
    ),
    'utf8'
  );

  return {
    source: 'selfsigned',
    key: pems.private,
    cert: pems.cert,
    ca: undefined,
    lanEntries: target.lanEntries,
    physicalEntries: target.physicalEntries,
    selectedEntry: target.selectedEntry,
    bindIp: target.bindIp,
    certPath: CERT_FILE,
    keyPath: KEY_FILE,
    sanHosts: ['localhost'],
    sanIps: ['127.0.0.1', ...lanIps],
    regenerated: true,
  };
}
