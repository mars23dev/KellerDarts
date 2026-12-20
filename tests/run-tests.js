'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WEBAPP_DIR = path.join(ROOT, 'webapp');
const ANDROID_ASSETS_DIR = path.join(ROOT, 'android-app', 'app', 'src', 'main', 'assets', 'webapp');

const Checkouts = require(path.join(WEBAPP_DIR, 'js', 'checkouts.js'));
const Engine = require(path.join(WEBAPP_DIR, 'js', 'engine.js'));
const { createServer, isPrivateIpv4, isIpInSubnet, isClientAllowed } = require(path.join(ROOT, 'windows-server', 'server.js'));

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  [PASS] ' + name);
  } catch (err) {
    console.error('  [FAIL] ' + name);
    console.error('         ' + err.message);
    process.exitCode = 1;
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  [PASS] ' + name);
  } catch (err) {
    console.error('  [FAIL] ' + name);
    console.error('         ' + err.message);
    process.exitCode = 1;
  }
}

function stripJsCommentsAndStrings(code) {
  // Remove block comments, line comments, single-quoted and double-quoted strings
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\r\n]*/g, ' ')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

function dartValue(label) {
  if (label === 'Bull') return { value: 50, isDouble: true };
  if (label === '25') return { value: 25, isDouble: false };
  if (label.startsWith('D')) {
    const n = parseInt(label.slice(1), 10);
    assert(n >= 1 && n <= 20, 'Invalid double label: ' + label);
    return { value: n * 2, isDouble: true };
  }
  if (label.startsWith('T')) {
    const n = parseInt(label.slice(1), 10);
    assert(n >= 1 && n <= 20, 'Invalid triple label: ' + label);
    return { value: n * 3, isDouble: false };
  }
  const n = parseInt(label, 10);
  assert(n >= 1 && n <= 20, 'Invalid single label: ' + label);
  return { value: n, isDouble: false };
}

function httpRequest(port, method, reqPath, bodyObj) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : null;
    const headers = {};
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        if ((res.headers['content-type'] || '').includes('application/json') && text) {
          json = JSON.parse(text);
        }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

function listFilesRelative(baseDir, currentDir = baseDir) {
  const result = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      result.push(...listFilesRelative(baseDir, full));
    } else {
      result.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return result.sort();
}

async function main() {
  console.log('\n=== 1. ES5 STRICT COMPATIBILITY AUDIT (Legacy Browser Compatibility) ===');
  const jsFiles = ['checkouts.js', 'engine.js', 'api.js', 'app.js'];
  const forbiddenPatterns = [
    { label: 'let keyword', re: /\blet\s+[A-Za-z_$]/ },
    { label: 'const keyword', re: /\bconst\s+[A-Za-z_$]/ },
    { label: 'arrow function =>', re: /=>/ },
    { label: 'template literal backtick', re: /`/ },
    { label: 'class keyword', re: /\bclass\s+[A-Za-z_$]/ },
    { label: 'async keyword', re: /\basync\b/ },
    { label: 'await keyword', re: /\bawait\b/ },
    { label: 'Promise', re: /\bPromise\b/ },
    { label: 'fetch(', re: /\bfetch\s*\(/ },
    { label: 'optional chaining ?.', re: /\?\./ },
    { label: 'nullish coalescing ??', re: /\?\?/ },
    { label: 'spread operator ...', re: /\.\.\./ },
    { label: '.includes(', re: /\.includes\s*\(/ },
    { label: '.find(', re: /\.find\s*\(/ },
    { label: 'Object.assign', re: /\bObject\.assign\b/ },
    { label: 'Object.values', re: /\bObject\.values\b/ },
    { label: 'Object.entries', re: /\bObject\.entries\b/ },
    { label: '.padStart(', re: /\.padStart\s*\(/ },
    { label: 'ES module import/export', re: /^\s*(import|export)\s+/m }
  ];

  for (const file of jsFiles) {
    test('ES5 clean: webapp/js/' + file, () => {
      const raw = fs.readFileSync(path.join(WEBAPP_DIR, 'js', file), 'utf8');
      const cleaned = stripJsCommentsAndStrings(raw);
      for (const rule of forbiddenPatterns) {
        assert(!rule.re.test(cleaned), 'Found forbidden ES6+ token (' + rule.label + ') in ' + file);
      }
      // Verify Node can parse it syntactically
      new Function(raw);
    });
  }

  console.log('\n=== 2. LEGACY CSS COMPATIBILITY AUDIT ===');
  test('CSS clean: webapp/css/app.css', () => {
    const raw = fs.readFileSync(path.join(WEBAPP_DIR, 'css', 'app.css'), 'utf8');
    const css = stripCssComments(raw);
    const badCss = [
      { label: 'flex/grid gap', re: /(^|[;{\s])gap\s*:/m },
      { label: 'row-gap', re: /\brow-gap\s*:/ },
      { label: 'column-gap', re: /\bcolumn-gap\s*:/ },
      { label: 'display: grid', re: /display\s*:\s*grid\b/ },
      { label: 'dvh/svh/lvh units', re: /\d+(dvh|svh|lvh)\b/ },
      { label: 'clamp()', re: /\bclamp\s*\(/ },
      { label: 'CSS min()', re: /:\s*[^;]*\bmin\s*\(/ },
      { label: 'CSS max()', re: /:\s*[^;]*\bmax\s*\(/ },
      { label: 'aspect-ratio', re: /\baspect-ratio\s*:/ },
      { label: 'inset shorthand', re: /(^|[;{\s])inset\s*:/m }
    ];
    for (const rule of badCss) {
      assert(!rule.re.test(css), 'Found unsupported legacy CSS (' + rule.label + ')');
    }
  });

  console.log('\n=== 3. EXHAUSTIVE CHECKOUT TESTS ===');
  test('Double Out 2..170 (3 darts): valid sums, ends on Double/Bull, exact bogeys', () => {
    const bogeys = new Set([159, 162, 163, 165, 166, 168, 169]);
    for (let score = 2; score <= 170; score++) {
      const route = Checkouts.getCheckout(score, 3, 'double');
      if (bogeys.has(score)) {
        assert.strictEqual(route, null, 'Bogey score ' + score + ' must return null');
        continue;
      }
      assert(route && route.darts.length >= 1 && route.darts.length <= 3, 'Missing route for ' + score);
      let sum = 0;
      for (const lbl of route.darts) {
        sum += dartValue(lbl).value;
      }
      assert.strictEqual(sum, score, 'Route sum mismatch for ' + score + ': ' + route.text);
      const last = dartValue(route.darts[route.darts.length - 1]);
      assert(last.isDouble, 'Route must finish on Double/Bull for ' + score + ': ' + route.text);
    }
  });

  test('Double Out 1 & 2 darts left accuracy', () => {
    for (let score = 2; score <= 170; score++) {
      const r1 = Checkouts.getCheckout(score, 1, 'double');
      const shouldBe1 = score === 50 || (score >= 2 && score <= 40 && score % 2 === 0);
      if (shouldBe1) {
        assert(r1 && r1.darts.length === 1, 'Expected 1-dart finish for ' + score);
        assert.strictEqual(dartValue(r1.darts[0]).value, score);
        assert(dartValue(r1.darts[0]).isDouble);
      } else {
        assert.strictEqual(r1, null, 'Unexpected 1-dart finish for ' + score);
      }

      const r2 = Checkouts.getCheckout(score, 2, 'double');
      if (r2) {
        assert(r2.darts.length <= 2, '2-dart route exceeded 2 darts for ' + score);
        const sum = r2.darts.reduce((acc, l) => acc + dartValue(l).value, 0);
        assert.strictEqual(sum, score);
        assert(dartValue(r2.darts[r2.darts.length - 1]).isDouble);
      }
    }
    // Check specific 2-dart impossible scores
    assert.strictEqual(Checkouts.getCheckout(99, 2, 'double'), null);
    assert.strictEqual(Checkouts.getCheckout(103, 2, 'double'), null);
    assert(Checkouts.getCheckout(110, 2, 'double') !== null);
  });

  test('Single Out 1..180 (1, 2, 3 darts): valid sums & exact impossible scores', () => {
    const impossibleSingle = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
    for (let score = 1; score <= 180; score++) {
      const r3 = Checkouts.getCheckout(score, 3, 'single');
      if (impossibleSingle.has(score)) {
        assert.strictEqual(r3, null, 'Impossible single-out score ' + score + ' must return null');
        continue;
      }
      assert(r3 && r3.darts.length >= 1 && r3.darts.length <= 3, 'Missing single-out route for ' + score);
      const sum = r3.darts.reduce((acc, l) => acc + dartValue(l).value, 0);
      assert.strictEqual(sum, score, 'Single-out sum mismatch for ' + score + ': ' + r3.text);
    }
    assert.strictEqual(Checkouts.getCheckout(170, 2, 'single'), null);
    assert.strictEqual(Checkouts.getCheckout(120, 2, 'single').darts.length, 2);
    assert.strictEqual(Checkouts.getCheckout(50, 1, 'single').text, 'Bull');
  });

  test('Setup shot advisor (Double Out): 75/1, 52/1, 60/1, 125/2', () => {
    // User's example: 80 left -> hit 5 -> 75 left with 1 dart remaining
    const s75 = Checkouts.getSetup(75, 1, 'double');
    assert(s75 && s75.isSetup && s75.darts.length === 1, 'Expected 1-dart setup for 75');
    assert.strictEqual(75 - dartValue(s75.darts[0]).value, s75.leave);
    assert([24, 30, 36, 50].indexOf(s75.leave) !== -1, 'Unexpected leave for 75/1: ' + s75.text + ' -> ' + s75.leave);
    assert(s75.leaveDouble, 'Expected a 1-dart double label for 75/1');

    // 52 with 1 dart left -> 20 leaving 32 (D16)
    const s52 = Checkouts.getSetup(52, 1, 'double');
    assert(s52 && s52.darts[0] === '20' && s52.leave === 32 && s52.leaveDouble === 'D16',
      'Expected 20 -> 32 (D16) for 52/1, got ' + JSON.stringify(s52));

    // 60 with 1 dart left -> 20 leaving 40 (D20)
    const s60 = Checkouts.getSetup(60, 1, 'double');
    assert(s60 && s60.darts[0] === '20' && s60.leave === 40 && s60.leaveDouble === 'D20',
      'Expected 20 -> 40 (D20) for 60/1, got ' + JSON.stringify(s60));

    // 125 with 2 darts left -> leaves 32 or 40 (D16 / D20)
    const s125 = Checkouts.getSetup(125, 2, 'double');
    assert(s125 && s125.darts.length <= 2, 'Expected <= 2-dart setup for 125/2');
    const sum125 = s125.darts.reduce((acc, l) => acc + dartValue(l).value, 0);
    assert.strictEqual(125 - sum125, s125.leave);
    assert(s125.leave === 32 || s125.leave === 40, 'Expected 125/2 to leave D16/D20, got ' + JSON.stringify(s125));

    // Reachable finishes must return null from getSetup
    assert.strictEqual(Checkouts.getSetup(80, 2, 'double'), null);
    assert.strictEqual(Checkouts.getSetup(40, 1, 'double'), null);
  });

  test('Setup shot advisor (Double Out): all bogeys & 171..230 avoid bogeys', () => {
    const bogeys = [159, 162, 163, 165, 166, 168, 169];
    for (const score of bogeys) {
      for (const d of [1, 2, 3]) {
        const s = Checkouts.getSetup(score, d, 'double');
        assert(s && s.darts.length >= 1 && s.darts.length <= d, 'Missing setup for bogey ' + score + '/' + d);
        const sum = s.darts.reduce((acc, l) => acc + dartValue(l).value, 0);
        assert.strictEqual(score - sum, s.leave, 'Leave mismatch for ' + score + '/' + d);
        assert(s.leave >= 2, 'Setup must not bust for ' + score + '/' + d);
        assert(!Checkouts.BOGEY_DOUBLE[s.leave], 'Setup left another bogey ' + s.leave + ' for ' + score + '/' + d);
      }
    }

    for (let score = 171; score <= 230; score++) {
      for (const d of [1, 2, 3]) {
        const s = Checkouts.getSetup(score, d, 'double');
        assert(s && s.darts.length >= 1 && s.darts.length <= d, 'Missing setup for ' + score + '/' + d);
        const sum = s.darts.reduce((acc, l) => acc + dartValue(l).value, 0);
        assert.strictEqual(score - sum, s.leave, 'Leave mismatch for ' + score + '/' + d);
        assert(s.leave >= 2, 'Setup bust for ' + score + '/' + d);
        assert(!Checkouts.BOGEY_DOUBLE[s.leave], 'Setup left bogey ' + s.leave + ' for ' + score + '/' + d);
      }
    }
  });

  test('Setup shot advisor (Single Out): 75/1, 163/3, 195/2', () => {
    const so75 = Checkouts.getSetup(75, 1, 'single');
    assert(so75 && so75.darts.length === 1 && so75.leave >= 1 && so75.leave <= 20,
      'Expected Single Out 75/1 to leave 1..20, got ' + JSON.stringify(so75));
    assert.strictEqual(75 - dartValue(so75.darts[0]).value, so75.leave);

    const so163 = Checkouts.getSetup(163, 3, 'single');
    assert(so163 && so163.darts.length === 3 && so163.leave >= 1 && !Checkouts.BOGEY_SINGLE[so163.leave],
      'Expected valid non-bogey setup for Single Out 163/3, got ' + JSON.stringify(so163));
    assert.strictEqual(163 - so163.darts.reduce((acc, l) => acc + dartValue(l).value, 0), so163.leave);

    const so195 = Checkouts.getSetup(195, 2, 'single');
    assert(so195 && so195.darts.length <= 2 && so195.leave >= 1 && !Checkouts.BOGEY_SINGLE[so195.leave],
      'Expected valid non-bogey setup for Single Out 195/2, got ' + JSON.stringify(so195));
    assert.strictEqual(195 - so195.darts.reduce((acc, l) => acc + dartValue(l).value, 0), so195.leave);
  });

  console.log('\n=== 4. GAME ENGINE TESTS ===');
  test('501 Double Out: live scoring, bust rules, Bull finish, undo, sets/legs rotation', () => {
    const g = Engine.createGameState({
      mode: '501',
      outMode: 'double',
      legsToWinSet: 2,
      setsToWinMatch: 1,
      players: [
        { id: 'p1', name: 'Max', color: '#10b981' },
        { id: 'p2', name: 'Tom', color: '#38bdf8' }
      ]
    });

    // Max throws 180
    Engine.throwDart(g, 20, 3);
    assert.strictEqual(g.players[0].score, 441);
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    assert.strictEqual(g.players[0].score, 321);
    assert.strictEqual(g.players[0].matchCount180, 1);
    assert.strictEqual(g.currentPlayerIndex, 1); // Tom's turn

    // Tom throws 0,0,0
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    assert.strictEqual(g.currentPlayerIndex, 0);

    // Max throws 180 -> 141, then 91 -> 50
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    assert.strictEqual(g.players[0].score, 141);
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);

    // Max hits T19 (57) -> 84, T20 (60) -> 24, Single 24? No, hit Single 23 -> 1 => BUST!
    Engine.throwDart(g, 19, 3); // 84
    Engine.throwDart(g, 20, 3); // 24
    Engine.throwDart(g, 12, 2); // 0 with D12 = 141 checkout!
    assert(g.pendingEvent && g.pendingEvent.type === 'leg_won');
    assert.strictEqual(g.pendingEvent.checkoutScore, 141);
    assert.strictEqual(g.players[0].legsWonInSet, 1);

    // Undo winning dart!
    assert.strictEqual(Engine.undoDart(g), true);
    assert.strictEqual(g.pendingEvent, null);
    assert.strictEqual(g.players[0].score, 24);
    assert.strictEqual(g.players[0].legsWonInSet, 0);

    // Test bust on 1: throw 20 -> 4, then 3 -> 1 (BUST!)
    Engine.throwDart(g, 20, 1); // score becomes 4, but wait: we already threw 2 darts in this turn, so next turn is Tom
    assert.strictEqual(g.currentPlayerIndex, 1);
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    assert.strictEqual(g.players[0].score, 4);
    // Max throws Single 3 -> 1 => BUST! Reverts to 4
    Engine.throwDart(g, 3, 1);
    assert.strictEqual(g.players[0].score, 4);
    assert.strictEqual(g.statusType, 'bust');
    assert.strictEqual(g.currentPlayerIndex, 1);

    // Tom throws miss x3
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    Engine.throwDart(g, 0, 0);
    // Max finishes on D2
    Engine.throwDart(g, 2, 2);
    assert(g.pendingEvent && g.pendingEvent.type === 'leg_won');
    Engine.startNextLeg(g);
    // Starter should rotate to Tom (index 1)
    assert.strictEqual(g.currentPlayerIndex, 1);
    assert.strictEqual(g.currentLegNumber, 2);
  });

  test('301 Single Out: win on single zero & stats aggregation', () => {
    const p1 = { id: 'p1', name: 'Anna', color: '#10b981', stats: Engine.createEmptyStats() };
    const g = Engine.createGameState({
      mode: '301',
      outMode: 'single',
      legsToWinSet: 1,
      setsToWinMatch: 1,
      players: [p1]
    });
    // 180 + 120 + 1 = 301
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 1, 1);
    assert(g.pendingEvent && g.pendingEvent.type === 'match_won');
    const res = Engine.buildMatchResultAndUpdatedStats(g, [p1]);
    assert.strictEqual(res.updatedPlayers[0].stats.matchesWon, 1);
    assert.strictEqual(res.updatedPlayers[0].stats.x01BestLeg301, 6);
    assert.strictEqual(res.updatedPlayers[0].stats.count180, 1);
    assert.strictEqual(res.updatedPlayers[0].stats.x01HighestCheckout, 121);
  });

  test('Around the Clock (1->20->Bull): skip rules, T19 wins skipping Bull, undo', () => {
    const g = Engine.createGameState({
      mode: 'clock_up',
      legsToWinSet: 1,
      setsToWinMatch: 1,
      players: [{ id: 'p1', name: 'Max', color: '#10b981' }]
    });
    // On 1: Single -> 2
    Engine.throwDart(g, 1, 1);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 2);
    // On 2: Double -> skips 3, goes to 4
    Engine.throwDart(g, 2, 2);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 4);
    // On 4: Triple -> skips 5 & 6, goes to 7
    Engine.throwDart(g, 4, 3);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 7);
    // Wrong number or miss -> stays on 7
    Engine.throwDart(g, 20, 3);
    Engine.throwDart(g, 0, 0);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 7);

    // Jump to 19 (T7->10, T10->13, T13->16, T16->19)
    Engine.throwDart(g, 7, 3);
    Engine.throwDart(g, 10, 3);
    Engine.throwDart(g, 13, 3);
    Engine.throwDart(g, 16, 3);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 19);
    // T19 skips 20 AND Bull -> instant WIN!
    Engine.throwDart(g, 19, 3);
    assert(g.pendingEvent && g.pendingEvent.type === 'match_won');

    // Undo win -> back to 19, hit Single 19 -> 20, Single 20 -> Bull (25), Single 25 -> WIN!
    Engine.undoDart(g);
    assert.strictEqual(g.pendingEvent, null);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 19);
    Engine.throwDart(g, 19, 1);
    Engine.throwDart(g, 20, 1);
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 25);
    Engine.throwDart(g, 25, 1);
    assert(g.pendingEvent && g.pendingEvent.type === 'match_won');
  });

  test('Around the Clock (20->1->Bull): reverse skip rules & T2 wins skipping Bull', () => {
    const g = Engine.createGameState({
      mode: 'clock_down',
      legsToWinSet: 1,
      setsToWinMatch: 1,
      players: [{ id: 'p1', name: 'Tom', color: '#38bdf8' }]
    });
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 20);
    Engine.throwDart(g, 20, 3); // 17
    Engine.throwDart(g, 17, 3); // 14
    Engine.throwDart(g, 14, 3); // 11
    Engine.throwDart(g, 11, 3); // 8
    Engine.throwDart(g, 8, 3);  // 5
    Engine.throwDart(g, 5, 3);  // 2
    assert.strictEqual(Engine.getPlayerCurrentTarget(g, 0), 2);
    Engine.throwDart(g, 2, 3);  // skips 1 and Bull -> WIN!
    assert(g.pendingEvent && g.pendingEvent.type === 'match_won');
  });

  test('3 legs per set, 1 set to win: Leg 1 & 2 are leg_won (S:0), Leg 3 is match_won (S:1)', () => {
    const g = Engine.createGameState({
      mode: '301',
      outMode: 'single',
      legsToWinSet: 3,
      setsToWinMatch: 1,
      players: [{ id: 'p1', name: 'Max', color: '#10b981' }]
    });

    function winLeg() {
      Engine.throwDart(g, 20, 3);
      Engine.throwDart(g, 20, 3);
      Engine.throwDart(g, 20, 3);
      Engine.throwDart(g, 20, 3);
      Engine.throwDart(g, 20, 3);
      Engine.throwDart(g, 1, 1);
    }

    winLeg();
    assert.strictEqual(g.pendingEvent.type, 'leg_won');
    assert.strictEqual(g.pendingEvent.wasSetWin, false);
    assert.strictEqual(g.pendingEvent.wasMatchWin, false);
    assert.strictEqual(g.players[0].setsWon, 0);
    assert.strictEqual(g.players[0].legsWonInSet, 1);

    Engine.startNextLeg(g);
    winLeg();
    assert.strictEqual(g.pendingEvent.type, 'leg_won');
    assert.strictEqual(g.pendingEvent.wasSetWin, false);
    assert.strictEqual(g.pendingEvent.wasMatchWin, false);
    assert.strictEqual(g.players[0].setsWon, 0);
    assert.strictEqual(g.players[0].legsWonInSet, 2);

    Engine.startNextLeg(g);
    winLeg();
    assert.strictEqual(g.pendingEvent.type, 'match_won');
    assert.strictEqual(g.pendingEvent.wasSetWin, true);
    assert.strictEqual(g.pendingEvent.wasMatchWin, true);
    assert.strictEqual(g.players[0].setsWon, 1);
    assert.strictEqual(g.players[0].legsWonInSet, 3);
  });

  test('Separate 301/501 stats & per-double-field tracking (with Undo and Single Out exclusion)', () => {
    const p1 = { id: 'p1', name: 'Max', color: '#10b981', stats: Engine.createEmptyStats() };

    // 1) Play a 301 Double Out match: miss D16 (hit 16 -> 16), miss D8 (hit 0), then hit D8!
    const g301 = Engine.createGameState({
      mode: '301',
      outMode: 'double',
      legsToWinSet: 1,
      setsToWinMatch: 1,
      players: [p1]
    });
    Engine.throwDart(g301, 20, 3); // 241
    Engine.throwDart(g301, 20, 3); // 181
    Engine.throwDart(g301, 20, 3); // 121
    Engine.throwDart(g301, 20, 3); // 61
    Engine.throwDart(g301, 19, 1); // 42
    Engine.throwDart(g301, 10, 1); // 32 (D16)
    Engine.throwDart(g301, 16, 1); // misses D16 -> 16 (D8). D16: 1 att, 0 hit
    Engine.throwDart(g301, 0, 0);  // misses D8 -> 16. D8: 1 att, 0 hit
    Engine.throwDart(g301, 8, 2);  // hits D8 -> WIN! D8: 2 att, 1 hit

    // Undo winning D8 and verify rollback
    Engine.undoDart(g301);
    assert.strictEqual(g301.players[0].matchDoubleStats.D8.attempts, 1);
    assert.strictEqual(g301.players[0].matchDoubleStats.D8.hits, 0);
    // Re-throw winning D8
    Engine.throwDart(g301, 8, 2);

    const r301 = Engine.buildMatchResultAndUpdatedStats(g301, [p1]);
    const st1 = r301.updatedPlayers[0].stats;
    assert.strictEqual(st1.x301.matchesPlayed, 1);
    assert.strictEqual(st1.x301.matchesWon, 1);
    assert.strictEqual(st1.x301.checkoutAttempts, 3);
    assert.strictEqual(st1.x301.checkoutHits, 1);
    assert.strictEqual(st1.x501.matchesPlayed, 0);
    assert.strictEqual(st1.x501.dartsThrown, 0);
    assert.strictEqual(st1.doubleStats.D16.attempts, 1);
    assert.strictEqual(st1.doubleStats.D16.hits, 0);
    assert.strictEqual(st1.doubleStats.D8.attempts, 2);
    assert.strictEqual(st1.doubleStats.D8.hits, 1);

    // 2) Play a 501 Single Out match -> must update x501, NOT doubleStats or double checkout attempts
    const g501 = Engine.createGameState({
      mode: '501',
      outMode: 'single',
      legsToWinSet: 1,
      setsToWinMatch: 1,
      players: r301.updatedPlayers
    });
    for (let k = 0; k < 8; k++) Engine.throwDart(g501, 20, 3); // 480 -> 21
    Engine.throwDart(g501, 20, 1); // 1
    Engine.throwDart(g501, 1, 1);  // WIN
    const r501 = Engine.buildMatchResultAndUpdatedStats(g501, r301.updatedPlayers);
    const st2 = r501.updatedPlayers[0].stats;
    assert.strictEqual(st2.x301.matchesPlayed, 1); // unchanged
    assert.strictEqual(st2.x501.matchesPlayed, 1);
    assert.strictEqual(st2.x501.matchesWon, 1);
    assert.strictEqual(st2.x501.checkoutAttempts, 0);
    assert.strictEqual(st2.x501.checkoutHits, 0);
    assert.strictEqual(st2.x01CheckoutAttempts, 3); // NOT polluted by Single Out
    assert.strictEqual(st2.doubleStats.D8.hits, 1); // unchanged
  });

  console.log('\n=== 5. WINDOWS SERVER HTTP API & PERSISTENCE TESTS ===');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kellerdarts-test-'));
  const srv = createServer({ webappDir: WEBAPP_DIR, dataDir: tmpDir });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  try {
    await testAsync('Static index.html served with UTF-8', async () => {
      const r = await httpRequest(port, 'GET', '/');
      assert.strictEqual(r.status, 200);
      assert(r.text.includes('KellerDarts'));
    });

    await testAsync('/api/health returns ok', async () => {
      const r = await httpRequest(port, 'GET', '/api/health');
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.ok, true);
      assert.strictEqual(r.headers['access-control-allow-origin'], undefined);
    });

    test('Same-subnet / RFC1918 filtering (isPrivateIpv4, isIpInSubnet, isClientAllowed)', () => {
      assert.strictEqual(isPrivateIpv4('192.168.178.42'), true);
      assert.strictEqual(isPrivateIpv4('10.0.0.5'), true);
      assert.strictEqual(isPrivateIpv4('172.16.0.1'), true);
      assert.strictEqual(isPrivateIpv4('172.31.255.254'), true);
      assert.strictEqual(isPrivateIpv4('172.32.0.1'), false);
      assert.strictEqual(isPrivateIpv4('100.64.0.1'), false);
      assert.strictEqual(isPrivateIpv4('8.8.8.8'), false);
      assert.strictEqual(isPrivateIpv4('93.184.216.34'), false);

      assert.strictEqual(isIpInSubnet('192.168.178.99', '192.168.178.42', '255.255.255.0'), true);
      assert.strictEqual(isIpInSubnet('192.168.179.99', '192.168.178.42', '255.255.255.0'), false);
      assert.strictEqual(isIpInSubnet('172.16.200.5', '172.16.1.10', '255.255.0.0'), true);
      assert.strictEqual(isIpInSubnet('172.17.0.5', '172.16.1.10', '255.255.0.0'), false);
      assert.strictEqual(isIpInSubnet('10.200.3.4', '10.0.0.1', '255.0.0.0'), true);

      const subnets = [{ address: '192.168.178.42', netmask: '255.255.255.0' }];
      assert.strictEqual(isClientAllowed('192.168.178.99', subnets), true);
      assert.strictEqual(isClientAllowed('::ffff:192.168.178.20', subnets), true);
      assert.strictEqual(isClientAllowed('192.168.179.99', subnets), false);
      assert.strictEqual(isClientAllowed('8.8.8.8', subnets), false);
      assert.strictEqual(isClientAllowed('::ffff:8.8.8.8', subnets), false);
      assert.strictEqual(isClientAllowed('93.184.216.34', subnets), false);
      assert.strictEqual(isClientAllowed('100.64.0.1', subnets), false);
      assert.strictEqual(isClientAllowed('127.0.0.1', subnets), true);
      assert.strictEqual(isClientAllowed('::1', subnets), true);
      assert.strictEqual(isClientAllowed('::ffff:127.0.0.1', subnets), true);
      assert.strictEqual(isClientAllowed('192.168.178.99', []), false);
    });

    let createdId = null;
    await testAsync('/api/players CRUD (POST, PUT, DELETE)', async () => {
      const post = await httpRequest(port, 'POST', '/api/players', { name: 'Lukas', color: '#f59e0b' });
      assert.strictEqual(post.status, 201);
      createdId = post.json.id;
      assert.strictEqual(post.json.name, 'Lukas');

      const put = await httpRequest(port, 'PUT', '/api/players/' + createdId, { name: 'Lukas K.' });
      assert.strictEqual(put.status, 200);
      assert.strictEqual(put.json.name, 'Lukas K.');

      const data = await httpRequest(port, 'GET', '/api/data');
      assert.strictEqual(data.json.players.length, 1);

      const matchRes = await httpRequest(port, 'POST', '/api/matches', {
        match: { id: 'm1', mode: '501', outMode: 'double', winnerName: 'Lukas K.', players: [] },
        updatedPlayers: [{ id: createdId, name: 'Lukas K.', color: '#f59e0b', stats: { matchesWon: 1 } }]
      });
      assert.strictEqual(matchRes.status, 200);
      assert.strictEqual(matchRes.json.matches.length, 1);
      assert.strictEqual(matchRes.json.players[0].stats.matchesWon, 1);

      const del = await httpRequest(port, 'DELETE', '/api/players/' + createdId);
      assert.strictEqual(del.status, 200);
    });

    await testAsync('/api/active-game PUT & GET persistence', async () => {
      const put = await httpRequest(port, 'PUT', '/api/active-game', { game: { mode: '301', players: [{ name: 'A' }] } });
      assert.strictEqual(put.status, 200);
      const get = await httpRequest(port, 'GET', '/api/active-game');
      assert.strictEqual(get.status, 200);
      assert.strictEqual(get.json.game.mode, '301');
    });

    await testAsync('/api/data import & disk persistence', async () => {
      const imp = { version: 1, players: [{ id: 'imp1', name: 'Importiert', stats: {} }], matches: [] };
      const put = await httpRequest(port, 'PUT', '/api/data', imp);
      assert.strictEqual(put.status, 200);
      const disk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'darts-data.json'), 'utf8'));
      assert.strictEqual(disk.players[0].name, 'Importiert');
    });
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('\n=== 6. ANDROID ASSETS SYNC & PROJECT SANITY CHECK ===');
  test('webapp/ and android-app/app/src/main/assets/webapp/ match byte-for-byte', () => {
    const srcFiles = listFilesRelative(WEBAPP_DIR);
    const dstFiles = listFilesRelative(ANDROID_ASSETS_DIR);
    assert.deepStrictEqual(dstFiles, srcFiles, 'File lists differ between webapp and Android assets');
    for (const rel of srcFiles) {
      const a = fs.readFileSync(path.join(WEBAPP_DIR, rel));
      const b = fs.readFileSync(path.join(ANDROID_ASSETS_DIR, rel));
      assert(a.equals(b), 'Content mismatch for ' + rel);
    }
  });

  test('Android Kotlin sources, manifest & Gradle files exist', () => {
    const required = [
      'android-app/settings.gradle.kts',
      'android-app/build.gradle.kts',
      'android-app/gradle.properties',
      'android-app/app/build.gradle.kts',
      'android-app/app/src/main/AndroidManifest.xml',
      'android-app/app/src/main/res/layout/activity_main.xml',
      'android-app/app/src/main/res/layout/activity_settings.xml',
      'android-app/app/src/main/java/de/kellerdarts/server/NetworkUtils.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/DataRepository.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/DartsHttpServer.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/DartsServerService.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/GoogleDriveBackupHelper.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/MainActivity.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/LocalPlayActivity.kt',
      'android-app/app/src/main/java/de/kellerdarts/server/SettingsActivity.kt'
    ];
    for (const rel of required) {
      assert(fs.existsSync(path.join(ROOT, rel)), 'Missing required file: ' + rel);
    }
    const pkg = 'package de.kellerdarts.server';
    for (const rel of required.filter((f) => f.endsWith('.kt'))) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert(content.startsWith(pkg), 'Wrong package declaration in ' + rel);
    }
  });

  test('Android host mode enforces same-subnet binding and auto-stop on close', () => {
    const manifest = fs.readFileSync(path.join(ROOT, 'android-app/app/src/main/AndroidManifest.xml'), 'utf8');
    assert(manifest.includes('android:stopWithTask="true"'), 'DartsServerService must set android:stopWithTask="true"');

    const svc = fs.readFileSync(path.join(ROOT, 'android-app/app/src/main/java/de/kellerdarts/server/DartsServerService.kt'), 'utf8');
    assert(svc.includes('START_NOT_STICKY'), 'DartsServerService must return START_NOT_STICKY');
    assert(!/\bSTART_STICKY\b/.test(svc), 'DartsServerService must not use START_STICKY');
    assert(svc.includes('override fun onTaskRemoved'), 'DartsServerService must override onTaskRemoved');
    assert(svc.includes('NetworkUtils.getLocalNetworkBinding()'), 'DartsServerService must bind via NetworkUtils.getLocalNetworkBinding()');

    const srvCode = fs.readFileSync(path.join(ROOT, 'android-app/app/src/main/java/de/kellerdarts/server/DartsHttpServer.kt'), 'utf8');
    assert(!srvCode.includes('ServerSocket(port)'), 'DartsHttpServer must not bind wildcard ServerSocket(port)');
    assert(srvCode.includes('NetworkUtils.isClientAllowed'), 'DartsHttpServer must verify client IP via NetworkUtils.isClientAllowed');
    assert(!srvCode.includes('Access-Control-Allow-Origin: *'), 'DartsHttpServer must not send wildcard CORS');

    const mainAct = fs.readFileSync(path.join(ROOT, 'android-app/app/src/main/java/de/kellerdarts/server/MainActivity.kt'), 'utf8');
    assert(mainAct.includes('override fun onDestroy()'), 'MainActivity must override onDestroy()');
    assert(mainAct.includes('isFinishing'), 'MainActivity.onDestroy() must check isFinishing before stopping server');
  });

  console.log('\n=== 7. WINDOWS DESKTOP APP (KellerDarts.exe) INTEGRATION TESTS ===');
  if (process.platform !== 'win32') {
    console.log('  [SKIP] Windows desktop app build/integration tests skipped on ' + process.platform);
  } else {
    const exeTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kellerdarts-exe-test-'));
    const exePath = path.join(exeTmpDir, 'KellerDarts.exe');
    const buildScript = path.join(ROOT, 'windows-app', 'build-windows-app.ps1');
    let exeProc = null;
    try {
      execFileSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', buildScript, '-OutPath', exePath], { stdio: 'pipe' });
      assert(fs.existsSync(exePath), 'Compiled KellerDarts.exe missing');
      const exePort = await new Promise((resolve, reject) => {
        exeProc = spawn(exePath, ['--headless', '0', exeTmpDir, WEBAPP_DIR], { stdio: ['pipe', 'pipe', 'pipe'] });
        let outBuf = '';
        let errBuf = '';
        const timer = setTimeout(() => reject(new Error('Timed out waiting for KellerDarts.exe READY signal. stderr=' + errBuf)), 8000);
        exeProc.stdout.on('data', (chunk) => {
          outBuf += chunk.toString('utf8');
          const m = outBuf.match(/READY:(\d+)/);
          if (m) {
            clearTimeout(timer);
            resolve(parseInt(m[1], 10));
          }
        });
        exeProc.stderr.on('data', (chunk) => {
          errBuf += chunk.toString('utf8');
        });
        exeProc.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      await testAsync('KellerDarts.exe serves static index.html', async () => {
        const r = await httpRequest(exePort, 'GET', '/');
        assert.strictEqual(r.status, 200);
        assert(r.text.includes('KellerDarts'));
      });

      await testAsync('KellerDarts.exe /api/health returns hostType Windows App', async () => {
        const r = await httpRequest(exePort, 'GET', '/api/health');
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.json.ok, true);
        assert.strictEqual(r.json.hostType, 'Windows App');
        assert.strictEqual(r.headers['access-control-allow-origin'], undefined);
      });

      await testAsync('KellerDarts.exe full API CRUD & disk persistence', async () => {
        const post = await httpRequest(exePort, 'POST', '/api/players', { name: 'Sarah', color: '#38bdf8' });
        assert.strictEqual(post.status, 201);
        const pid = post.json.id;
        assert.strictEqual(post.json.name, 'Sarah');

        const put = await httpRequest(exePort, 'PUT', '/api/players/' + pid, { name: 'Sarah M.' });
        assert.strictEqual(put.status, 200);
        assert.strictEqual(put.json.name, 'Sarah M.');

        const matchRes = await httpRequest(exePort, 'POST', '/api/matches', {
          match: { id: 'em1', mode: '501', outMode: 'double', winnerName: 'Sarah M.', players: [] },
          updatedPlayers: [{ id: pid, name: 'Sarah M.', color: '#38bdf8', stats: { matchesWon: 2 } }]
        });
        assert.strictEqual(matchRes.status, 200);
        assert.strictEqual(matchRes.json.matches.length, 1);
        assert.strictEqual(matchRes.json.players[0].stats.matchesWon, 2);

        const agPut = await httpRequest(exePort, 'PUT', '/api/active-game', { game: { mode: 'clock_up', players: [{ name: 'S' }] } });
        assert.strictEqual(agPut.status, 200);
        const agGet = await httpRequest(exePort, 'GET', '/api/active-game');
        assert.strictEqual(agGet.status, 200);
        assert.strictEqual(agGet.json.game.mode, 'clock_up');

        const del = await httpRequest(exePort, 'DELETE', '/api/players/' + pid);
        assert.strictEqual(del.status, 200);

        const imp = { version: 1, players: [{ id: 'x1', name: 'Persisted', stats: {} }], matches: [] };
        const impRes = await httpRequest(exePort, 'PUT', '/api/data', imp);
        assert.strictEqual(impRes.status, 200);
        const disk = JSON.parse(fs.readFileSync(path.join(exeTmpDir, 'darts-data.json'), 'utf8'));
        assert.strictEqual(disk.players[0].name, 'Persisted');
      });
    } finally {
      if (exeProc && !exeProc.killed) {
        await new Promise((resolve) => {
          exeProc.once('exit', () => resolve());
          try {
            exeProc.stdin.write('EXIT\n');
            exeProc.stdin.end();
          } catch (e) {
            exeProc.kill();
            resolve();
          }
          setTimeout(() => {
            if (!exeProc.killed) exeProc.kill();
            resolve();
          }, 3000);
        });
      }
      fs.rmSync(exeTmpDir, { recursive: true, force: true });
    }
  }

  console.log('\n====================================================');
  console.log('  Total passed: ' + passed + (process.exitCode ? ' (WITH FAILURES)' : ' (ALL GREEN)'));
  console.log('====================================================\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
