'use strict';

/**
 * KellerDarts - Windows / Desktop LAN Server
 * Zero external dependencies (Node.js built-in modules only).
 * Hosts webapp/ and provides JSON-backed REST API identical to the Android app.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

const EXCLUDED_IFACE_RE = /(vmware|virtualbox|hyper-v|vethernet|\bwg\d*|wireguard|tailscale|\btun\d*|\btap\d*|vpn|zerotier|hamachi|nordlynx)/i;

function isPrivateIpv4(ip) {
  if (typeof ip !== 'string') return false;
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? parseInt(p, 10) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return false;
  if (nums[0] === 10) return true;
  if (nums[0] === 172 && nums[1] >= 16 && nums[1] <= 31) return true;
  if (nums[0] === 192 && nums[1] === 168) return true;
  return false;
}

function ipv4ToUint32(ip) {
  if (typeof ip !== 'string') return null;
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (let i = 0; i < 4; i++) {
    if (!/^\d+$/.test(parts[i])) return null;
    const n = parseInt(parts[i], 10);
    if (n < 0 || n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value;
}

function normalizeRemoteIp(remoteAddress) {
  if (typeof remoteAddress !== 'string') return '';
  let addr = remoteAddress.trim();
  if (addr.toLowerCase().startsWith('::ffff:')) {
    addr = addr.slice(7);
  }
  return addr;
}

function isIpInSubnet(clientIp, hostIp, netmask) {
  const c = ipv4ToUint32(clientIp);
  const h = ipv4ToUint32(hostIp);
  const m = ipv4ToUint32(netmask || '255.255.255.0');
  if (c === null || h === null || m === null) return false;
  return ((c & m) >>> 0) === ((h & m) >>> 0);
}

function isClientAllowed(remoteAddress, allowedSubnets) {
  const ip = normalizeRemoteIp(remoteAddress);
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (!isPrivateIpv4(ip)) return false;
  if (!Array.isArray(allowedSubnets) || allowedSubnets.length === 0) return false;
  return allowedSubnets.some((s) => s && isPrivateIpv4(s.address) && isIpInSubnet(ip, s.address, s.netmask || '255.255.255.0'));
}

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(interfaces)) {
    if (EXCLUDED_IFACE_RE.test(name)) continue;
    const entries = interfaces[name] || [];
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && isPrivateIpv4(info.address)) {
        let priority = 3;
        if (info.address.startsWith('192.168.')) {
          priority = 0;
        } else if (info.address.startsWith('10.')) {
          priority = 1;
        } else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(info.address)) {
          priority = 2;
        }
        candidates.push({
          name,
          address: info.address,
          netmask: info.netmask || '255.255.255.0',
          priority
        });
      }
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch (err) {
    console.error('[KellerDarts] Failed to read', filePath, err.message);
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmpPath = filePath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Content-Length': Buffer.byteLength(body, 'utf8')
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > 10 * 1024 * 1024) {
        reject(new Error('Body too large (max 10 MB)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeData(data) {
  const safe = data && typeof data === 'object' ? data : {};
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    players: Array.isArray(safe.players) ? safe.players : [],
    matches: Array.isArray(safe.matches) ? safe.matches.slice(0, 200) : []
  };
}

function createServer(options = {}) {
  const webappDir = path.resolve(options.webappDir || path.join(__dirname, '..', 'webapp'));
  const dataDir = path.resolve(options.dataDir || path.join(__dirname, 'data'));
  const dataFile = path.join(dataDir, 'darts-data.json');
  const activeGameFile = path.join(dataDir, 'active-game.json');

  ensureDir(dataDir);
  if (!fs.existsSync(dataFile)) {
    writeJsonAtomic(dataFile, normalizeData({ players: [], matches: [] }));
  }

  function loadData() {
    return normalizeData(readJsonFile(dataFile, { version: 1, players: [], matches: [] }));
  }

  function saveData(data) {
    const normalized = normalizeData(data);
    writeJsonAtomic(dataFile, normalized);
    return normalized;
  }

  function resolveAllowedSubnets(srv) {
    if (Array.isArray(options.allowedSubnets)) {
      return options.allowedSubnets;
    }
    const addrInfo = srv.address();
    const bindIp = addrInfo && typeof addrInfo === 'object' ? normalizeRemoteIp(addrInfo.address) : '';
    if (!bindIp || bindIp === '127.0.0.1' || bindIp === '::1') {
      return [];
    }
    if (isPrivateIpv4(bindIp)) {
      const match = getLanAddresses().find((a) => a.address === bindIp);
      return [{ address: bindIp, netmask: match ? match.netmask : '255.255.255.0' }];
    }
    return [];
  }

  const server = http.createServer(async (req, res) => {
    const effectiveSubnets = resolveAllowedSubnets(server);
    if (!isClientAllowed(req.socket && req.socket.remoteAddress, effectiveSubnets)) {
      sendJson(res, 403, { error: 'Forbidden: local network only' });
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = decodeURIComponent(parsedUrl.pathname);
    const method = (req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // ---- API ROUTES ----
      if (pathname === '/api/health' && method === 'GET') {
        const current = loadData();
        sendJson(res, 200, {
          ok: true,
          app: 'KellerDarts',
          hostType: 'Windows/Desktop',
          time: new Date().toISOString(),
          playersCount: current.players.length,
          matchesCount: current.matches.length
        });
        return;
      }

      if (pathname === '/api/data' && method === 'GET') {
        sendJson(res, 200, loadData());
        return;
      }

      if (pathname === '/api/data' && method === 'PUT') {
        const body = await readBody(req);
        if (!body || !Array.isArray(body.players)) {
          sendJson(res, 400, { error: 'players array is missing' });
          return;
        }
        const saved = saveData(body);
        sendJson(res, 200, saved);
        return;
      }

      if (pathname === '/api/players' && method === 'POST') {
        const body = await readBody(req);
        const name = String(body.name || '').trim().slice(0, 20);
        if (!name) {
          sendJson(res, 400, { error: 'Player name cannot be empty' });
          return;
        }
        const current = loadData();
        const player = {
          id: body.id || ('p_' + Date.now() + '_' + Math.floor(Math.random() * 10000)),
          name,
          color: body.color || '#10b981',
          createdAt: body.createdAt || new Date().toISOString(),
          stats: body.stats && typeof body.stats === 'object' ? body.stats : {}
        };
        current.players.push(player);
        saveData(current);
        sendJson(res, 201, player);
        return;
      }

      if (pathname.startsWith('/api/players/')) {
        const id = pathname.slice('/api/players/'.length);
        const current = loadData();
        const idx = current.players.findIndex((p) => p.id === id);

        if (method === 'PUT') {
          if (idx === -1) {
            sendJson(res, 404, { error: 'Player not found' });
            return;
          }
          const body = await readBody(req);
          if (body.name !== undefined) {
            const cleanName = String(body.name).trim().slice(0, 20);
            if (!cleanName) {
              sendJson(res, 400, { error: 'Name cannot be empty' });
              return;
            }
            current.players[idx].name = cleanName;
          }
          if (body.color !== undefined) {
            current.players[idx].color = String(body.color);
          }
          if (body.stats && typeof body.stats === 'object') {
            current.players[idx].stats = body.stats;
          }
          saveData(current);
          sendJson(res, 200, current.players[idx]);
          return;
        }

        if (method === 'DELETE') {
          if (idx === -1) {
            sendJson(res, 404, { error: 'Player not found' });
            return;
          }
          current.players.splice(idx, 1);
          saveData(current);
          sendJson(res, 200, { ok: true, id });
          return;
        }
      }

      if (pathname === '/api/matches' && method === 'POST') {
        const body = await readBody(req);
        if (!body || !body.match) {
          sendJson(res, 400, { error: 'match object is missing' });
          return;
        }
        const current = loadData();
        if (Array.isArray(body.updatedPlayers)) {
          // Merge updated stats/profiles preserving any players added concurrently
          const byId = new Map();
          for (const p of body.updatedPlayers) {
            if (p && p.id) {
              byId.set(p.id, p);
            }
          }
          for (let i = 0; i < current.players.length; i++) {
            const existing = current.players[i];
            if (byId.has(existing.id)) {
              current.players[i] = byId.get(existing.id);
              byId.delete(existing.id);
            }
          }
          for (const extra of byId.values()) {
            current.players.push(extra);
          }
        }
        current.matches.unshift(body.match);
        if (current.matches.length > 200) {
          current.matches = current.matches.slice(0, 200);
        }
        const saved = saveData(current);
        sendJson(res, 200, saved);
        return;
      }

      if (pathname === '/api/active-game' && method === 'GET') {
        const payload = readJsonFile(activeGameFile, { game: null });
        sendJson(res, 200, payload);
        return;
      }

      if (pathname === '/api/active-game' && method === 'PUT') {
        const body = await readBody(req);
        const payload = { game: body && body.game ? body.game : null, updatedAt: new Date().toISOString() };
        writeJsonAtomic(activeGameFile, payload);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API endpoint not found' });
        return;
      }

      // ---- STATIC WEBAPP FILES ----
      let relPath = pathname === '/' ? '/index.html' : pathname;
      const safePath = path.normalize(path.join(webappDir, relPath));
      if (!safePath.startsWith(webappDir)) {
        sendJson(res, 403, { error: 'Access denied' });
        return;
      }

      if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
        sendJson(res, 404, { error: 'File not found' });
        return;
      }

      const ext = path.extname(safePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const content = fs.readFileSync(safePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Content-Length': content.length
      });
      res.end(content);
    } catch (err) {
      console.error('[KellerDarts] Request error:', method, pathname, err.message);
      sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  });

  return server;
}

if (require.main === module) {
  const port = parseInt(process.env.PORT || process.argv[2] || '8080', 10) || 8080;
  const addrs = getLanAddresses();
  if (addrs.length === 0) {
    console.error('[KellerDarts] No active local Wi-Fi/LAN IPv4 interface found. Refusing to bind 0.0.0.0.');
    process.exit(1);
  }
  const primary = addrs[0];
  const server = createServer({ allowedSubnets: [primary] });
  server.listen(port, primary.address, () => {
    console.log('');
    console.log('====================================================');
    console.log('  KellerDarts Server is running!');
    console.log('====================================================');
    console.log('  Bound to local subnet: ' + primary.address + ' / ' + primary.netmask + ' (' + primary.name + ')');
    console.log('');
    console.log('  Open this URL on your tablet or phone:');
    console.log('  -->  http://' + primary.address + ':' + port);
    console.log('');
    console.log('  Storage path: ' + path.join(__dirname, 'data', 'darts-data.json'));
    console.log('  Press Ctrl+C to stop');
    console.log('====================================================');
    console.log('');
  });
}

module.exports = { createServer, getLanAddresses, isPrivateIpv4, isIpInSubnet, isClientAllowed };
