/*
 * KellerDarts - Minimalist UI Controller (Strict ES5, Legacy Browser Safe)
 * Views: home -> newgame (wizard: mode -> x01 | clock -> players) -> game
 *        home -> players (stats on click)
 *        gear -> settings (history & backup)
 */
(function () {
  'use strict';

  var Engine = window.DartsEngine;
  var Checkouts = window.DartsCheckouts;
  var API = window.DartsAPI;

  var PLAYER_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#f472b6', '#a78bfa', '#fb923c'];

  var appState = {
    view: 'home',          // 'home' | 'newgame' | 'players' | 'settings' | 'game'
    wizardStep: 'mode',    // 'mode' | 'x01' | 'clock' | 'players'
    data: {
      version: 1,
      players: [],
      matches: []
    },
    setup: {
      mode: '501',         // '301' | '501' | 'clock_up' | 'clock_down'
      outMode: 'double',
      legsToWinSet: 1,
      setsToWinMatch: 1,
      selectedIds: []
    },
    activeGame: null,
    selectedManagePlayerId: null,
    statsTab: 'overview',  // 'overview' | '301' | '501' | 'clock' | 'doubles'
    activeMult: 1,         // 1 = single, 2 = double, 3 = triple
    savingMatch: false,
    toastTimer: null
  };

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) {
      return '';
    }
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatModeLabel(mode, outMode) {
    if (mode === '501') {
      return '501 · ' + (outMode === 'single' ? 'SO' : 'DO');
    }
    if (mode === '301') {
      return '301 · ' + (outMode === 'single' ? 'SO' : 'DO');
    }
    if (mode === 'clock_up') {
      return 'Clock 1→20→Bull';
    }
    if (mode === 'clock_down') {
      return 'Clock 20→1→Bull';
    }
    return mode;
  }

  function showToast(msg, isError) {
    var el = byId('toast');
    if (!el) {
      return;
    }
    el.textContent = msg;
    el.className = isError ? 'toast error' : 'toast';
    if (appState.toastTimer) {
      clearTimeout(appState.toastTimer);
    }
    appState.toastTimer = setTimeout(function () {
      el.className = 'toast hidden';
    }, 2200);
  }

  function findPlayerById(id) {
    var i;
    for (i = 0; i < appState.data.players.length; i++) {
      if (appState.data.players[i].id === id) {
        return appState.data.players[i];
      }
    }
    return null;
  }

  function indexOfValue(arr, val) {
    var i;
    for (i = 0; i < arr.length; i++) {
      if (arr[i] === val) {
        return i;
      }
    }
    return -1;
  }

  function isGameResumable(g) {
    if (!g || !g.players || g.players.length === 0 || g.saved) {
      return false;
    }
    if (g.pendingEvent && g.pendingEvent.wasMatchWin) {
      return false;
    }
    return true;
  }

  function hideWinModal() {
    var modal = byId('win-modal');
    if (modal) {
      modal.className = 'modal-backdrop hidden';
    }
  }

  function updateX01FormatPreview() {
    var el = byId('x01-format-preview');
    if (!el) {
      return;
    }
    var sets = appState.setup.setsToWinMatch;
    var legs = appState.setup.legsToWinSet;
    var setWord = sets === 1 ? 'Set' : 'Sets';
    var legWord = legs === 1 ? 'Leg' : 'Legs';
    el.textContent = 'First to ' + sets + ' ' + setWord + ' · ' + legs + ' ' + legWord + ' per Set';
  }

  function getModeWinRateText(player, mode) {
    var st = Engine.ensurePlayerStats(player.stats);
    var played = 0;
    var won = 0;
    if (mode === '301') {
      played = st.x301.matchesPlayed;
      won = st.x301.matchesWon;
    } else if (mode === '501') {
      played = st.x501.matchesPlayed;
      won = st.x501.matchesWon;
    } else if (mode === 'clock_up') {
      played = st.clockUpPlayed;
      won = st.clockUpWon;
    } else if (mode === 'clock_down') {
      played = st.clockDownPlayed;
      won = st.clockDownWon;
    }
    if (played <= 0) {
      return '—';
    }
    var pct = Math.round((won / played) * 100);
    return pct + '% Win (' + won + '/' + played + ')';
  }

  function getPlayerOverallBadge(g, p) {
    var prof = findPlayerById(p.id);
    var st = prof ? Engine.ensurePlayerStats(prof.stats) : Engine.createEmptyStats();
    if (Engine.isX01Mode(g.mode)) {
      var bucket = g.mode === '301' ? st.x301 : st.x501;
      var totalPts = (bucket.pointsScored || 0) + (p.matchPointsScored || 0);
      var totalDarts = (bucket.dartsThrown || 0) + (p.matchDartsThrown || 0);
      var overallAvg = totalDarts > 0 ? ((totalPts / totalDarts) * 3).toFixed(1) : '0.0';
      return 'Ø ' + overallAvg;
    }
    var clockHits;
    var clockDarts;
    if (g.mode === 'clock_up') {
      clockHits = (st.clockUpTotalHits || 0) + (p.matchClockHits || 0);
      clockDarts = (st.clockUpTotalDarts || 0) + (p.matchDartsThrown || 0);
    } else {
      clockHits = (st.clockDownTotalHits || 0) + (p.matchClockHits || 0);
      clockDarts = (st.clockDownTotalDarts || 0) + (p.matchDartsThrown || 0);
    }
    var hitsPer3 = clockDarts > 0 ? ((clockHits / clockDarts) * 3).toFixed(1) : '0.0';
    return hitsPer3 + '/3';
  }

  function switchView(viewName) {
    appState.view = viewName;
    if (viewName !== 'game') {
      hideWinModal();
    }
    var shell = byId('app');
    if (viewName === 'game') {
      shell.className = 'app-shell in-game';
    } else {
      shell.className = 'app-shell';
    }

    var map = {
      home: 'view-home',
      newgame: 'view-newgame',
      players: 'view-players',
      settings: 'view-settings',
      game: 'view-game'
    };
    var clsMap = {
      home: 'view view-home',
      newgame: 'view view-newgame',
      players: 'view view-players',
      settings: 'view view-history',
      game: 'view view-game'
    };
    var key;
    for (key in map) {
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        var el = byId(map[key]);
        if (el) {
          el.className = key === viewName ? (clsMap[key] + ' active') : clsMap[key];
        }
      }
    }

    var ctx = byId('header-context');
    if (ctx) {
      if (viewName === 'newgame') {
        ctx.textContent = 'New Game';
      } else if (viewName === 'players') {
        ctx.textContent = 'Players';
      } else if (viewName === 'settings') {
        ctx.textContent = 'Settings';
      } else {
        ctx.textContent = '';
      }
    }

    var gear = byId('settings-btn');
    if (gear) {
      gear.className = viewName === 'settings' ? 'gear-btn active' : 'gear-btn';
    }

    if (viewName === 'home') {
      renderHome();
    } else if (viewName === 'newgame') {
      renderWizard();
    } else if (viewName === 'players') {
      renderPlayersView();
    } else if (viewName === 'settings') {
      renderSettingsView();
    } else if (viewName === 'game') {
      renderGame();
    }
  }

  // ==================== HOME ====================
  function renderHome() {
    var resumeBtn = byId('home-resume-btn');
    if (isGameResumable(appState.activeGame)) {
      resumeBtn.className = 'btn btn-resume home-resume';
      resumeBtn.textContent = 'Resume: ' + formatModeLabel(appState.activeGame.mode, appState.activeGame.outMode);
    } else {
      resumeBtn.className = 'btn btn-resume home-resume hidden';
    }
  }

  // ==================== PLAYER CRUD ====================
  function createProfile(nameRaw, callback) {
    var name = (nameRaw || '').replace(/^\s+|\s+$/g, '');
    if (!name) {
      showToast('Please enter a name', true);
      return;
    }
    if (name.length > 20) {
      name = name.substring(0, 20);
    }
    var color = PLAYER_COLORS[appState.data.players.length % PLAYER_COLORS.length];
    var newPlayer = {
      id: 'p_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      name: name,
      color: color,
      createdAt: new Date().toISOString(),
      stats: Engine.createEmptyStats()
    };

    API.createPlayer(newPlayer, function (err, created) {
      var finalPlayer = (!err && created) ? created : newPlayer;
      finalPlayer.stats = Engine.ensurePlayerStats(finalPlayer.stats);
      appState.data.players.push(finalPlayer);
      API.saveLocalData(appState.data);
      showToast('"' + finalPlayer.name + '" added', false);
      if (callback) {
        callback(finalPlayer);
      }
    });
  }

  function renameProfile(id, newNameRaw) {
    var name = (newNameRaw || '').replace(/^\s+|\s+$/g, '');
    if (!name) {
      return;
    }
    var p = findPlayerById(id);
    if (!p) {
      return;
    }
    p.name = name;
    API.saveLocalData(appState.data);
    API.updatePlayer(id, { name: name }, function () {
      renderPlayersView();
      if (appState.view === 'newgame') {
        renderWizardPlayers();
      }
      showToast('Name updated', false);
    });
  }

  function removeProfile(id) {
    var p = findPlayerById(id);
    if (!p) {
      return;
    }
    if (!window.confirm('Delete profile "' + p.name + '"?')) {
      return;
    }
    var next = [];
    var i;
    for (i = 0; i < appState.data.players.length; i++) {
      if (appState.data.players[i].id !== id) {
        next.push(appState.data.players[i]);
      }
    }
    appState.data.players = next;
    var selIdx = indexOfValue(appState.setup.selectedIds, id);
    if (selIdx !== -1) {
      appState.setup.selectedIds.splice(selIdx, 1);
    }
    if (appState.selectedManagePlayerId === id) {
      appState.selectedManagePlayerId = null;
    }
    API.saveLocalData(appState.data);
    API.deletePlayer(id, function () {
      renderPlayersView();
      showToast('Profile deleted', false);
    });
  }

  // ==================== NEW GAME WIZARD ====================
  function openNewGameWizard() {
    appState.wizardStep = 'mode';
    switchView('newgame');
  }

  function setWizardStep(step) {
    appState.wizardStep = step;
    renderWizard();
  }

  function renderWizard() {
    var step = appState.wizardStep;
    var steps = ['mode', 'x01', 'clock', 'players'];
    var i;
    for (i = 0; i < steps.length; i++) {
      var el = byId('wizard-step-' + steps[i]);
      if (el) {
        el.className = steps[i] === step ? 'wizard-step active' : 'wizard-step';
      }
    }

    var titleEl = byId('wizard-step-title');
    if (step === 'mode') {
      titleEl.textContent = 'Select Game Mode';
    } else if (step === 'x01') {
      titleEl.textContent = appState.setup.mode + ' · Legs & Sets';
      byId('legs-value').textContent = String(appState.setup.legsToWinSet);
      byId('sets-value').textContent = String(appState.setup.setsToWinMatch);
      updateX01FormatPreview();
      var segBtns = document.querySelectorAll('.seg-btn');
      for (i = 0; i < segBtns.length; i++) {
        var out = segBtns[i].getAttribute('data-out');
        segBtns[i].className = out === appState.setup.outMode ? 'seg-btn active' : 'seg-btn';
      }
    } else if (step === 'clock') {
      titleEl.textContent = 'Clock · Select Direction';
    } else if (step === 'players') {
      titleEl.textContent = formatModeLabel(appState.setup.mode, appState.setup.outMode) + ' · Players & Order';
      renderWizardPlayers();
    }
  }

  function renderWizardPlayers() {
    var s = appState.setup;
    var i;

    var validSel = [];
    for (i = 0; i < s.selectedIds.length; i++) {
      if (findPlayerById(s.selectedIds[i])) {
        validSel.push(s.selectedIds[i]);
      }
    }
    s.selectedIds = validSel;

    var poolEl = byId('setup-player-pool');
    if (appState.data.players.length === 0) {
      poolEl.innerHTML = '<div class="empty-hint">No players yet.<br>Add your first player above!</div>';
    } else {
      var poolHtml = '';
      for (i = 0; i < appState.data.players.length; i++) {
        var p = appState.data.players[i];
        var isSel = indexOfValue(s.selectedIds, p.id) !== -1;
        var winRateTxt = getModeWinRateText(p, s.mode);
        poolHtml += '<button type="button" class="pool-item' + (isSel ? ' selected' : '') + '" data-pid="' + escapeHtml(p.id) + '">' +
          '<span class="pool-item-left">' +
            '<span class="player-dot" style="background-color:' + escapeHtml(p.color || '#10b981') + ';"></span>' +
            '<span class="pool-name">' + escapeHtml(p.name) + '</span>' +
          '</span>' +
          '<span class="pool-meta">' + escapeHtml(winRateTxt) + ' ' + (isSel ? '✓' : '+') + '</span>' +
        '</button>';
      }
      poolEl.innerHTML = poolHtml;
    }

    var selEl = byId('setup-selected-list');
    if (s.selectedIds.length === 0) {
      selEl.innerHTML = '<div class="empty-hint">Tap 1–4 players on the left.</div>';
    } else {
      var selHtml = '';
      for (i = 0; i < s.selectedIds.length; i++) {
        var sp = findPlayerById(s.selectedIds[i]);
        if (!sp) {
          continue;
        }
        selHtml += '<div class="order-item">' +
          '<div class="order-left">' +
            '<span class="order-num">' + (i + 1) + '</span>' +
            '<span class="player-dot" style="background-color:' + escapeHtml(sp.color || '#10b981') + ';"></span>' +
            '<span class="pool-name">' + escapeHtml(sp.name) + '</span>' +
          '</div>' +
          '<div class="order-actions">' +
            '<button type="button" class="icon-btn" data-act="up" data-idx="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button type="button" class="icon-btn" data-act="down" data-idx="' + i + '"' + (i === s.selectedIds.length - 1 ? ' disabled' : '') + '>↓</button>' +
            '<button type="button" class="icon-btn del" data-act="remove" data-idx="' + i + '">×</button>' +
          '</div>' +
        '</div>';
      }
      selEl.innerHTML = selHtml;
    }

    byId('start-game-btn').disabled = s.selectedIds.length === 0;
  }

  function togglePlayerSelection(pid) {
    var s = appState.setup;
    var idx = indexOfValue(s.selectedIds, pid);
    if (idx !== -1) {
      s.selectedIds.splice(idx, 1);
    } else {
      if (s.selectedIds.length >= 4) {
        showToast('Maximum 4 players', true);
        return;
      }
      s.selectedIds.push(pid);
    }
    renderWizardPlayers();
  }

  function moveSelected(idx, dir) {
    var arr = appState.setup.selectedIds;
    var target = idx + dir;
    if (target < 0 || target >= arr.length) {
      return;
    }
    var tmp = arr[idx];
    arr[idx] = arr[target];
    arr[target] = tmp;
    renderWizardPlayers();
  }

  function shuffleSelected() {
    var arr = appState.setup.selectedIds;
    if (arr.length < 2) {
      return;
    }
    var i, j, tmp;
    for (i = arr.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    renderWizardPlayers();
  }

  function startNewMatch(overrideConfig) {
    var cfg = overrideConfig;
    if (!cfg) {
      var players = [];
      var i, p;
      for (i = 0; i < appState.setup.selectedIds.length; i++) {
        p = findPlayerById(appState.setup.selectedIds[i]);
        if (p) {
          players.push({ id: p.id, name: p.name, color: p.color });
        }
      }
      if (players.length === 0) {
        return;
      }
      cfg = {
        mode: appState.setup.mode,
        outMode: appState.setup.outMode,
        legsToWinSet: Engine.isClockMode(appState.setup.mode) ? 1 : appState.setup.legsToWinSet,
        setsToWinMatch: Engine.isClockMode(appState.setup.mode) ? 1 : appState.setup.setsToWinMatch,
        players: players
      };
    }

    appState.activeGame = Engine.createGameState(cfg);
    appState.activeMult = 1;
    API.saveActiveGame(appState.activeGame);
    switchView('game');
  }

  // ==================== LIVE GAME ====================
  function buildKeypadOnce() {
    var container = byId('keypad-numbers');
    var rows = [
      [1, 2, 3, 4, 5],
      [6, 7, 8, 9, 10],
      [11, 12, 13, 14, 15],
      [16, 17, 18, 19, 20]
    ];
    var html = '';
    var r, c;
    for (r = 0; r < rows.length; r++) {
      html += '<div class="keypad-row">';
      for (c = 0; c < rows[r].length; c++) {
        var n = rows[r][c];
        html += '<button type="button" class="pad-btn num-btn" data-num="' + n + '">' + n + '</button>';
      }
      html += '</div>';
    }
    container.innerHTML = html;
  }

  function clockStepPreview(targets, idx, adv) {
    var nextIdx = idx + adv;
    if (nextIdx >= targets.length) {
      return 'WIN!';
    }
    return targets[nextIdx] === 25 ? 'Bull' : String(targets[nextIdx]);
  }

  function handleClockInput(mult) {
    var g = appState.activeGame;
    if (!g || g.pendingEvent || !Engine.isClockMode(g.mode)) {
      return;
    }
    var target = Engine.getPlayerCurrentTarget(g, g.currentPlayerIndex);
    if (target === null) {
      return;
    }
    if (target === 25 && mult === 3) {
      return;
    }
    handleDartInput(target, mult);
  }

  function updateKeypadVisuals() {
    var g = appState.activeGame;
    var m = appState.activeMult;
    var isClock = g && Engine.isClockMode(g.mode);
    var area = byId('keypad-area');
    var clockArea = byId('clock-keypad-area');
    var ind = byId('mult-indicator');
    var noUndo = (!g || !g.undoStack || g.undoStack.length === 0);

    if (isClock) {
      area.className = 'keypad-area hidden';
      clockArea.className = 'clock-keypad-area';
      ind.className = 'mult-indicator hidden';

      var targets = Engine.getClockTargets(g.mode);
      var curPlayer = g.players[g.currentPlayerIndex];
      var idx = curPlayer.clockIndex;
      var curT = Engine.getPlayerCurrentTarget(g, g.currentPlayerIndex);
      var tripleBtn = byId('btn-clock-triple');

      if (curT === 25) {
        byId('clock-hit-sub').textContent = 'Outer Bull (25) → WIN!';
        byId('clock-double-sub').textContent = 'Bullseye (50) → WIN!';
        byId('clock-triple-sub').textContent = 'Not available';
        tripleBtn.disabled = true;
      } else if (curT !== null) {
        byId('clock-hit-sub').textContent = curT + ' → ' + clockStepPreview(targets, idx, 1);
        byId('clock-double-sub').textContent = 'D' + curT + ' → ' + clockStepPreview(targets, idx, 2);
        byId('clock-triple-sub').textContent = 'T' + curT + ' → ' + clockStepPreview(targets, idx, 3);
        tripleBtn.disabled = false;
      } else {
        byId('clock-hit-sub').textContent = '+1';
        byId('clock-double-sub').textContent = '+2';
        byId('clock-triple-sub').textContent = '+3';
        tripleBtn.disabled = true;
      }
      byId('btn-clock-undo').disabled = noUndo;
      return;
    }

    clockArea.className = 'clock-keypad-area hidden';
    if (m === 2) {
      area.className = 'keypad-area mode-double';
    } else if (m === 3) {
      area.className = 'keypad-area mode-triple';
    } else {
      area.className = 'keypad-area';
    }

    var prefix = m === 2 ? 'D' : (m === 3 ? 'T' : '');

    var numBtns = document.querySelectorAll('#keypad-numbers .num-btn');
    var i, n;
    for (i = 0; i < numBtns.length; i++) {
      n = parseInt(numBtns[i].getAttribute('data-num'), 10);
      numBtns[i].textContent = prefix + n;
      numBtns[i].className = 'pad-btn num-btn';
    }

    var dblBtn = byId('btn-mult-double');
    var trpBtn = byId('btn-mult-triple');
    dblBtn.className = 'pad-btn side-btn btn-double-toggle' + (m === 2 ? ' active' : '');
    trpBtn.className = 'pad-btn side-btn btn-triple-toggle' + (m === 3 ? ' active' : '');

    var b25 = byId('btn-bull-25');
    var b50 = byId('btn-bull-50');
    b25.disabled = (m === 2 || m === 3);
    b50.disabled = (m === 3);
    b25.className = 'pad-btn side-btn btn-bull';
    b50.className = 'pad-btn side-btn btn-bullseye';
    b50.textContent = (m === 2) ? 'Bull (50)' : '50';

    if (m === 2) {
      ind.className = 'mult-indicator mult-double';
      ind.textContent = 'DOUBLE';
    } else if (m === 3) {
      ind.className = 'mult-indicator mult-triple';
      ind.textContent = 'TRIPLE';
    } else {
      ind.className = 'mult-indicator mult-single';
      ind.textContent = 'SINGLE';
    }

    byId('btn-undo').disabled = noUndo;
  }

  function renderGame() {
    var g = appState.activeGame;
    if (!g) {
      switchView('home');
      return;
    }

    var isX01 = Engine.isX01Mode(g.mode);
    var pCount = g.players.length;

    byId('game-mode-badge').textContent = formatModeLabel(g.mode, g.outMode);
    var fmt = 'Set ' + g.currentSetNumber + ' · Leg ' + g.currentLegNumber;
    if (g.setsToWinMatch > 1 || g.legsToWinSet > 1) {
      var sw = g.setsToWinMatch === 1 ? 'Set' : 'Sets';
      var lw = g.legsToWinSet === 1 ? 'Leg' : 'Legs';
      fmt += ' (First to ' + g.setsToWinMatch + ' ' + sw + ' · ' + g.legsToWinSet + ' ' + lw + '/Set)';
    }
    byId('game-format-badge').textContent = fmt;

    var sbHtml = '';
    var i, d, p, isActive;
    for (i = 0; i < pCount; i++) {
      p = g.players[i];
      isActive = (i === g.currentPlayerIndex);
      var cardCls = 'score-card count-' + pCount + (isActive ? ' active' : '');

      var setsLegs = isX01 ? ('S:' + p.setsWon + ' L:' + p.legsWonInSet) : ('L:' + p.legsWonInSet);
      var overallBadge = getPlayerOverallBadge(g, p);

      var mainHtml = '';
      var checkoutHtml = '';
      var footHtml = '';

      if (isX01) {
        mainHtml = '<div class="sc-score">' + p.score + '</div>';
        var dartsLeftForPlayer = isActive ? (3 - g.currentTurnDarts.length) : 3;
        var route = Checkouts.getCheckout(p.score, dartsLeftForPlayer, g.outMode);
        if (route) {
          checkoutHtml = '<div class="sc-checkout has-route">Finish: ' + escapeHtml(route.text) + '</div>';
        } else if (p.score > 0 && p.score <= 230) {
          var setup = Checkouts.getSetup(p.score, dartsLeftForPlayer, g.outMode);
          if (setup) {
            var leaveLabel = String(setup.leave);
            if (setup.leaveDouble) {
              leaveLabel += ' (' + setup.leaveDouble + ')';
            }
            var setupPrefix = pCount >= 4 ? 'No out · ' : 'No finish · Setup: ';
            checkoutHtml = '<div class="sc-checkout has-setup">' + setupPrefix + escapeHtml(setup.text) + ' → ' + escapeHtml(leaveLabel) + '</div>';
          } else {
            checkoutHtml = '<div class="sc-checkout">&nbsp;</div>';
          }
        } else {
          checkoutHtml = '<div class="sc-checkout">&nbsp;</div>';
        }
        var legAvg = Engine.getPlayerLegAverage(p);
        var dblHtml = '';
        if (g.outMode === 'double' && p.score >= 2 && p.score <= 170) {
          var prof = findPlayerById(p.id);
          var pst = prof ? Engine.ensurePlayerStats(prof.stats) : Engine.createEmptyStats();
          var mAtt = p.matchCheckoutAttempts || 0;
          var mHit = p.matchCheckoutHits || 0;
          var gAtt = (pst.x01CheckoutAttempts || 0) + mAtt;
          var gHit = (pst.x01CheckoutHits || 0) + mHit;
          var mPctTxt = mAtt > 0 ? (Math.round((mHit / mAtt) * 100) + '%') : '—';
          var gPctTxt = gAtt > 0 ? (Math.round((gHit / gAtt) * 100) + '%') : '—';
          if (pCount >= 4) {
            dblHtml = '<span class="sc-dbl-rate">D: ' + mPctTxt + ' | ' + gPctTxt + '</span>';
          } else {
            dblHtml = '<span class="sc-dbl-rate">Dbl: ' + mPctTxt + ' (All ' + gPctTxt + ')</span>';
          }
        }
        footHtml = '<span>Leg ' + legAvg.toFixed(1) + '</span>' + dblHtml + '<span>' + p.dartsThrownInLeg + ' Darts</span>';
      } else {
        var targets = Engine.getClockTargets(g.mode);
        var curT = Engine.getPlayerCurrentTarget(g, i);
        var mainTxt = curT === null ? 'WIN' : (curT === 25 ? 'BULL' : String(curT));
        var pct = Math.min(100, Math.round((p.clockIndex / targets.length) * 100));
        mainHtml = '<div class="sc-score">' + mainTxt + '</div>' +
          '<div class="sc-clock-sub">Target ' + Math.min(p.clockIndex + 1, targets.length) + '/' + targets.length + ' (' + pct + '%)</div>' +
          '<div class="clock-progress"><div class="clock-progress-fill" style="width:' + pct + '%;"></div></div>';
        var hint = Engine.getClockFinishHint(g, i);
        if (hint) {
          checkoutHtml = '<div class="sc-checkout clock-win">' + escapeHtml(hint) + '</div>';
        } else {
          var remaining = Math.max(0, targets.length - p.clockIndex);
          checkoutHtml = '<div class="sc-checkout">' + remaining + ' target(s) left</div>';
        }
        var hitRate = p.matchDartsThrown > 0 ? Math.round((p.matchClockHits / p.matchDartsThrown) * 100) : 0;
        footHtml = '<span>' + hitRate + '% Hits</span><span>' + p.dartsThrownInLeg + ' Darts</span>';
      }

      var dartsToShow = isActive ? g.currentTurnDarts : p.lastTurnDarts;
      var slotsHtml = '';
      var visitSum = 0;
      for (d = 0; d < 3; d++) {
        if (dartsToShow && d < dartsToShow.length) {
          var dr = dartsToShow[d];
          var slotCls = 'dart-slot filled';
          if (dr.isBust) {
            slotCls += ' bust';
          } else if (dr.isHit || dr.isWin) {
            slotCls += ' hit';
          }
          slotsHtml += '<div class="' + slotCls + '">' + escapeHtml(dr.label) + '</div>';
          visitSum += dr.points || 0;
        } else {
          slotsHtml += '<div class="dart-slot">—</div>';
        }
      }

      var totalText = '';
      var totalCls = 'visit-total';
      if (isActive) {
        totalText = isX01 ? String(visitSum) : (dartsToShow.length + '/3');
      } else if (p.lastTurnDarts && p.lastTurnDarts.length > 0) {
        if (p.lastTurnWasBust) {
          totalText = 'BUST';
          totalCls = 'visit-total bust';
        } else {
          totalText = isX01 ? String(p.lastTurnTotal) : ('+' + p.lastTurnTotal);
        }
      } else {
        totalText = '—';
      }

      sbHtml += '<div class="' + cardCls + '">' +
        '<div class="sc-head">' +
          '<div class="sc-name-wrap">' +
            '<span class="player-dot" style="background-color:' + escapeHtml(p.color || '#10b981') + ';"></span>' +
            '<span class="sc-name">' + escapeHtml(p.name) + '</span>' +
            '<span class="sc-overall-badge">' + escapeHtml(overallBadge) + '</span>' +
          '</div>' +
          '<span class="sc-sets-legs">' + setsLegs + '</span>' +
        '</div>' +
        '<div class="sc-main">' + mainHtml + '</div>' +
        '<div class="sc-darts-row">' +
          '<div class="dart-slots">' + slotsHtml + '</div>' +
          '<div class="' + totalCls + '">' + totalText + '</div>' +
        '</div>' +
        checkoutHtml +
        '<div class="sc-foot">' + footHtml + '</div>' +
      '</div>';
    }
    byId('scoreboard').innerHTML = sbHtml;

    var activeP = g.players[g.currentPlayerIndex];
    var bar = byId('turn-status-bar');
    bar.className = 'turn-status-bar status-' + (g.statusType || 'info');
    byId('turn-player-dot').style.backgroundColor = activeP.color || '#10b981';
    byId('turn-player-name').textContent = activeP.name;
    var dartNum = Math.min(3, g.currentTurnDarts.length + 1);
    byId('turn-dart-counter').textContent = 'Dart ' + dartNum + '/3';
    byId('turn-status-msg').textContent = g.statusMessage || (isX01 ? 'Enter dart score' : 'Target: ' + (Engine.getPlayerCurrentTarget(g, g.currentPlayerIndex) === 25 ? 'Bull (25/50)' : Engine.getPlayerCurrentTarget(g, g.currentPlayerIndex)));

    updateKeypadVisuals();
    renderWinModal();
  }

  function handleDartInput(base, mult) {
    var g = appState.activeGame;
    if (!g || g.pendingEvent) {
      return;
    }
    Engine.throwDart(g, base, mult);
    appState.activeMult = 1;
    if (g.pendingEvent && g.pendingEvent.wasMatchWin) {
      // Finished games must never be persisted as resumable
      API.saveActiveGame(null);
    } else {
      API.saveActiveGame(g);
    }
    renderGame();
  }

  function handleUndo() {
    var g = appState.activeGame;
    if (!g) {
      return;
    }
    if (Engine.undoDart(g)) {
      appState.activeMult = 1;
      API.saveActiveGame(g);
      renderGame();
    }
  }

  function renderWinModal() {
    var modal = byId('win-modal');
    var g = appState.activeGame;
    if (!g || !g.pendingEvent) {
      modal.className = 'modal-backdrop hidden';
      return;
    }

    var ev = g.pendingEvent;
    modal.className = 'modal-backdrop';

    if (ev.wasMatchWin) {
      byId('win-modal-kicker').textContent = 'MATCH WON';
    } else if (ev.wasSetWin) {
      byId('win-modal-kicker').textContent = 'SET WON';
    } else {
      byId('win-modal-kicker').textContent = 'LEG WON';
    }

    byId('win-modal-title').textContent = ev.winnerName + '!';
    var sub = ev.dartsThrown + ' darts used';
    if (ev.checkoutScore > 0) {
      sub += ' · Checkout: ' + ev.checkoutScore;
    }
    byId('win-modal-subtitle').textContent = sub;

    var sumHtml = '';
    var i, p;
    for (i = 0; i < g.players.length; i++) {
      p = g.players[i];
      var rightText = 'S:' + p.setsWon + ' · L:' + p.legsWonInSet;
      if (Engine.isX01Mode(g.mode)) {
        rightText += ' · Avg ' + Engine.getPlayerMatchAverage(p).toFixed(1);
      } else {
        var hr = p.matchDartsThrown > 0 ? Math.round((p.matchClockHits / p.matchDartsThrown) * 100) : 0;
        rightText += ' · ' + hr + '% Hits';
      }
      sumHtml += '<div class="modal-sum-row">' +
        '<strong>' + escapeHtml(p.name) + '</strong>' +
        '<span>' + rightText + '</span>' +
      '</div>';
    }
    byId('win-modal-summary').innerHTML = sumHtml;

    var actHtml = '<button type="button" id="modal-undo-btn" class="btn btn-ghost">↶ Undo</button>';
    if (ev.wasMatchWin) {
      actHtml += '<button type="button" id="modal-save-rematch-btn" class="btn btn-accent">Save &amp; Rematch</button>';
      actHtml += '<button type="button" id="modal-save-menu-btn" class="btn btn-start" style="width:auto;display:inline-block;padding:12px 22px;font-size:15px;">Save &amp; Home</button>';
    } else {
      actHtml += '<button type="button" id="modal-next-leg-btn" class="btn btn-start" style="width:auto;display:inline-block;padding:12px 26px;font-size:15px;">' + (ev.wasSetWin ? 'Next Set →' : 'Next Leg →') + '</button>';
    }
    byId('win-modal-actions').innerHTML = actHtml;

    byId('modal-undo-btn').onclick = function () {
      handleUndo();
    };
    if (ev.wasMatchWin) {
      byId('modal-save-rematch-btn').onclick = function () {
        finishAndSaveMatch(true);
      };
      byId('modal-save-menu-btn').onclick = function () {
        finishAndSaveMatch(false);
      };
    } else {
      byId('modal-next-leg-btn').onclick = function () {
        Engine.startNextLeg(g);
        appState.activeMult = 1;
        API.saveActiveGame(g);
        renderGame();
      };
    }
  }

  function finishAndSaveMatch(rematch) {
    var g = appState.activeGame;
    if (!g || appState.savingMatch) {
      return;
    }
    appState.savingMatch = true;
    hideWinModal();

    var rematchCfg = {
      mode: g.mode,
      outMode: g.outMode,
      legsToWinSet: g.legsToWinSet,
      setsToWinMatch: g.setsToWinMatch,
      players: []
    };
    var i;
    for (i = 0; i < g.players.length; i++) {
      rematchCfg.players.push({
        id: g.players[i].id,
        name: g.players[i].name,
        color: g.players[i].color
      });
    }

    var built = Engine.buildMatchResultAndUpdatedStats(g, appState.data.players);
    appState.data.players = built.updatedPlayers;
    appState.data.matches.unshift(built.matchRecord);
    if (appState.data.matches.length > 200) {
      appState.data.matches = appState.data.matches.slice(0, 200);
    }
    g.saved = true;
    appState.activeGame = null;
    API.saveLocalData(appState.data);
    API.saveActiveGame(null);

    API.saveMatch(built.matchRecord, built.updatedPlayers, function (err, serverData) {
      appState.savingMatch = false;
      if (!err && serverData && serverData.players) {
        appState.data = serverData;
        showToast('Match saved!', false);
      } else {
        showToast('Saved locally', false);
      }
      API.saveActiveGame(null);
      if (rematch) {
        startNewMatch(rematchCfg);
      } else {
        appState.activeGame = null;
        switchView('home');
      }
    });
  }

  // ==================== PLAYERS & STATS ====================
  function renderPlayersView() {
    var listEl = byId('manage-player-list');
    var players = appState.data.players;
    if (players.length === 0) {
      listEl.innerHTML = '<div class="empty-hint">No players yet.</div>';
      byId('player-stats-container').innerHTML = '<div class="empty-hint">Add a player on the left to track statistics.</div>';
      return;
    }

    var html = '';
    var i, p, isSel;
    for (i = 0; i < players.length; i++) {
      p = players[i];
      isSel = p.id === appState.selectedManagePlayerId;
      var st = Engine.ensurePlayerStats(p.stats);
      html += '<button type="button" class="pool-item' + (isSel ? ' selected' : '') + '" data-mpid="' + escapeHtml(p.id) + '">' +
        '<span class="pool-item-left">' +
          '<span class="player-dot" style="background-color:' + escapeHtml(p.color || '#10b981') + ';"></span>' +
          '<span class="pool-name">' + escapeHtml(p.name) + '</span>' +
        '</span>' +
        '<span class="pool-meta">' + st.matchesPlayed + ' GP</span>' +
      '</button>';
    }
    listEl.innerHTML = html;

    if (!appState.selectedManagePlayerId || !findPlayerById(appState.selectedManagePlayerId)) {
      byId('player-stats-container').innerHTML = '<div class="empty-hint">Tap a player on the left to view statistics.</div>';
      return;
    }

    var sel = findPlayerById(appState.selectedManagePlayerId);
    var s = Engine.ensurePlayerStats(sel.stats);
    var tab = appState.statsTab || 'overview';

    var detail = '<div class="stats-header">' +
      '<h2 class="stats-player-name">' +
        '<span class="player-dot" style="background-color:' + escapeHtml(sel.color || '#10b981') + ';width:16px;height:16px;flex:0 0 16px;"></span>' +
        escapeHtml(sel.name) +
      '</h2>' +
      '<div>' +
        '<button type="button" id="rename-player-btn" class="btn btn-small btn-ghost" style="margin-right:6px;">Rename</button>' +
        '<button type="button" id="delete-player-btn" class="btn btn-small btn-danger">Delete</button>' +
      '</div>' +
    '</div>' +
    '<div id="stats-tabs" class="stats-tabs">' +
      tabBtn('overview', 'Overview', tab) +
      tabBtn('301', '301', tab) +
      tabBtn('501', '501', tab) +
      tabBtn('clock', 'Clock', tab) +
      tabBtn('doubles', 'Doubles', tab) +
    '</div>';

    if (tab === 'overview') {
      var winPct = s.matchesPlayed > 0 ? Math.round((s.matchesWon / s.matchesPlayed) * 100) : 0;
      var coPct = s.x01CheckoutAttempts > 0 ? Math.round((s.x01CheckoutHits / s.x01CheckoutAttempts) * 100) : 0;
      var avg301 = s.x301.dartsThrown > 0 ? ((s.x301.pointsScored / s.x301.dartsThrown) * 3).toFixed(1) : '—';
      var avg501 = s.x501.dartsThrown > 0 ? ((s.x501.pointsScored / s.x501.dartsThrown) * 3).toFixed(1) : '—';
      detail += '<div class="stats-section-title">Overall</div>' +
        '<div class="stats-row">' +
          tile(s.matchesPlayed, 'Matches') +
          tile(s.matchesWon + ' (' + winPct + '%)', 'Wins') +
          tile(s.legsWon + '/' + s.legsPlayed, 'Legs (W/P)') +
          tile(coPct + '% (' + s.x01CheckoutHits + '/' + s.x01CheckoutAttempts + ')', 'Double %') +
          tile(avg301, '301 Avg') +
          tile(s.x301.bestLeg !== null ? s.x301.bestLeg + ' D.' : '—', '301 Best Leg') +
          tile(avg501, '501 Avg') +
          tile(s.x501.bestLeg !== null ? s.x501.bestLeg + ' D.' : '—', '501 Best Leg') +
        '</div>';
    } else if (tab === '301' || tab === '501') {
      var b = tab === '301' ? s.x301 : s.x501;
      var bWinPct = b.matchesPlayed > 0 ? Math.round((b.matchesWon / b.matchesPlayed) * 100) : 0;
      var bAvg3 = b.dartsThrown > 0 ? ((b.pointsScored / b.dartsThrown) * 3).toFixed(1) : '0.0';
      var bAvg9 = b.first9Darts > 0 ? ((b.first9Points / b.first9Darts) * 3).toFixed(1) : '0.0';
      var bCoPct = b.checkoutAttempts > 0 ? Math.round((b.checkoutHits / b.checkoutAttempts) * 100) : 0;
      detail += '<div class="stats-section-title">' + tab + ' Statistics</div>' +
        '<div class="stats-row">' +
          tile(b.matchesPlayed, 'Matches') +
          tile(b.matchesWon + ' (' + bWinPct + '%)', 'Wins') +
          tile(b.legsWon + '/' + b.legsPlayed, 'Legs (W/P)') +
          tile(b.bestLeg !== null ? b.bestLeg + ' D.' : '—', 'Best Leg') +
          tile(bAvg3, '3-Dart Avg') +
          tile(bAvg9, 'First-9 Avg') +
          tile(b.highestVisit, 'Highest Visit') +
          tile(b.highestCheckout || '—', 'High Checkout') +
          tile(bCoPct + '% (' + b.checkoutHits + '/' + b.checkoutAttempts + ')', 'Double %') +
          tile(b.count60Plus, '60+') +
          tile(b.count100Plus + ' / ' + b.count140Plus, '100+ / 140+') +
          tile(b.count180, '180s') +
        '</div>';
    } else if (tab === 'clock') {
      var upWinPct = s.clockUpPlayed > 0 ? Math.round((s.clockUpWon / s.clockUpPlayed) * 100) : 0;
      var upHit = s.clockUpTotalDarts > 0 ? Math.round((s.clockUpTotalHits / s.clockUpTotalDarts) * 100) : 0;
      var upPer3 = s.clockUpTotalDarts > 0 ? ((s.clockUpTotalHits / s.clockUpTotalDarts) * 3).toFixed(1) : '0.0';
      var downWinPct = s.clockDownPlayed > 0 ? Math.round((s.clockDownWon / s.clockDownPlayed) * 100) : 0;
      var downHit = s.clockDownTotalDarts > 0 ? Math.round((s.clockDownTotalHits / s.clockDownTotalDarts) * 100) : 0;
      var downPer3 = s.clockDownTotalDarts > 0 ? ((s.clockDownTotalHits / s.clockDownTotalDarts) * 3).toFixed(1) : '0.0';
      detail += '<div class="stats-section-title">Clock · 1 → 20 → Bull</div>' +
        '<div class="stats-row">' +
          tile(s.clockUpWon + '/' + s.clockUpPlayed + ' (' + upWinPct + '%)', 'Wins') +
          tile(s.clockUpBestDarts !== null ? s.clockUpBestDarts + ' D.' : '—', 'Best Darts') +
          tile(upHit + '%', 'Hit %') +
          tile(upPer3 + '/3', 'Hits / 3 Darts') +
        '</div>' +
        '<div class="stats-section-title">Clock · 20 → 1 → Bull</div>' +
        '<div class="stats-row">' +
          tile(s.clockDownWon + '/' + s.clockDownPlayed + ' (' + downWinPct + '%)', 'Wins') +
          tile(s.clockDownBestDarts !== null ? s.clockDownBestDarts + ' D.' : '—', 'Best Darts') +
          tile(downHit + '%', 'Hit %') +
          tile(downPer3 + '/3', 'Hits / 3 Darts') +
        '</div>' +
        '<div class="stats-section-title">Clock Extras</div>' +
        '<div class="stats-row">' +
          tile(s.clockUpTotalDoubles + s.clockDownTotalDoubles, 'Total Doubles') +
          tile(s.clockUpTotalTriples + s.clockDownTotalTriples, 'Total Triples') +
        '</div>';
    } else if (tab === 'doubles') {
      var ds = s.doubleStats || {};
      var fields = Engine.DOUBLE_FIELDS;
      var dCoPct = s.x01CheckoutAttempts > 0 ? Math.round((s.x01CheckoutHits / s.x01CheckoutAttempts) * 100) : 0;
      var ranked = [];
      var fi, fName, fObj, fPct;
      for (fi = 0; fi < fields.length; fi++) {
        fName = fields[fi];
        fObj = ds[fName] || { attempts: 0, hits: 0 };
        if (fObj.attempts > 0) {
          ranked.push({
            field: fName,
            attempts: fObj.attempts,
            hits: fObj.hits,
            pct: Math.round((fObj.hits / fObj.attempts) * 100)
          });
        }
      }
      ranked.sort(function (a, b) {
        if (b.pct !== a.pct) {
          return b.pct - a.pct;
        }
        return b.hits - a.hits;
      });

      var topHtml = '';
      if (ranked.length === 0) {
        topHtml = '<div style="margin-top:4px;color:#94a3b8;font-size:12px;">No double checkout attempts recorded yet.</div>';
      } else {
        var topCount = ranked.length < 3 ? ranked.length : 3;
        topHtml = '<div class="doubles-top-list">';
        for (fi = 0; fi < topCount; fi++) {
          topHtml += '<span class="doubles-top-pill">' + escapeHtml(ranked[fi].field) + ': ' + ranked[fi].pct + '% (' + ranked[fi].hits + '/' + ranked[fi].attempts + ')</span>';
        }
        topHtml += '</div>';
      }

      var gridHtml = '<div class="doubles-grid">';
      for (fi = 0; fi < fields.length; fi++) {
        fName = fields[fi];
        fObj = ds[fName] || { attempts: 0, hits: 0 };
        var cCls = 'double-cell';
        var pctStr = '—';
        if (fObj.attempts > 0) {
          fPct = Math.round((fObj.hits / fObj.attempts) * 100);
          pctStr = fPct + '%';
          if (fPct >= 40) {
            cCls += ' strong';
          } else if (fPct >= 20) {
            cCls += ' mid';
          } else {
            cCls += ' low';
          }
        }
        gridHtml += '<div class="' + cCls + '">' +
          '<div class="dc-lbl">' + escapeHtml(fName) + '</div>' +
          '<div class="dc-pct">' + pctStr + '</div>' +
          '<div class="dc-frac">' + fObj.hits + '/' + fObj.attempts + '</div>' +
        '</div>';
      }
      gridHtml += '</div>';

      detail += '<div class="doubles-summary">' +
        '<strong>Overall Double Rate:</strong> ' + dCoPct + '% (' + s.x01CheckoutHits + '/' + s.x01CheckoutAttempts + ')' +
        '<div style="margin-top:4px;font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;">Strongest Doubles</div>' +
        topHtml +
      '</div>' + gridHtml;
    }

    byId('player-stats-container').innerHTML = detail;

    var tabContainer = byId('stats-tabs');
    if (tabContainer) {
      tabContainer.onclick = function (e) {
        var target = e.target;
        while (target && target !== this) {
          if (target.getAttribute && target.getAttribute('data-stab')) {
            appState.statsTab = target.getAttribute('data-stab');
            renderPlayersView();
            return;
          }
          target = target.parentNode;
        }
      };
    }

    byId('rename-player-btn').onclick = function () {
      var nextName = window.prompt('New name for ' + sel.name + ':', sel.name);
      if (nextName !== null) {
        renameProfile(sel.id, nextName);
      }
    };
    byId('delete-player-btn').onclick = function () {
      removeProfile(sel.id);
    };
  }

  function tabBtn(key, label, activeTab) {
    return '<button type="button" class="stats-tab' + (key === activeTab ? ' active' : '') + '" data-stab="' + key + '">' + escapeHtml(label) + '</button>';
  }

  function tile(val, label) {
    return '<div class="stat-tile"><div class="stat-val">' + escapeHtml(val) + '</div><div class="stat-lbl">' + escapeHtml(label) + '</div></div>';
  }

  // ==================== SETTINGS (HISTORY & BACKUP) ====================
  function renderSettingsView() {
    var listEl = byId('history-list');
    var matches = appState.data.matches || [];
    if (matches.length === 0) {
      listEl.innerHTML = '<div class="empty-hint">No finished matches yet.</div>';
    } else {
      var html = '';
      var i, j, m;
      for (i = 0; i < matches.length; i++) {
        m = matches[i];
        var dt = '';
        if (m.playedAt) {
          var d = new Date(m.playedAt);
          if (!isNaN(d.getTime())) {
            dt = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
          }
        }
        var pLine = [];
        for (j = 0; j < m.players.length; j++) {
          var mp = m.players[j];
          var txt = (mp.isWinner ? '🏆 ' : '') + escapeHtml(mp.name);
          if (Engine.isX01Mode(m.mode)) {
            txt += ' (Avg ' + Number(mp.average || 0).toFixed(1) + ')';
          } else {
            txt += ' (' + (mp.dartsThrown || 0) + ' D.)';
          }
          pLine.push(txt);
        }
        html += '<div class="history-item">' +
          '<div class="history-item-top">' +
            '<span>' + escapeHtml(formatModeLabel(m.mode, m.outMode)) + '</span>' +
            '<span class="history-date">' + escapeHtml(dt) + '</span>' +
          '</div>' +
          '<div class="history-players">' + pLine.join(' · ') + '</div>' +
        '</div>';
      }
      listEl.innerHTML = html;
    }

    var info = API.getServerInfo();
    var infoBox = byId('server-info-box');
    var statusStr = API.isNative() ? 'Local Device Storage' : (API.isOnline() ? 'Connected (' + (info && info.hostType ? info.hostType : 'LAN') + ')' : 'Offline (browser cache)');
    infoBox.innerHTML =
      '<strong>Storage:</strong> ' + escapeHtml(statusStr) + '<br>' +
      '<strong>Profiles:</strong> ' + appState.data.players.length + ' · <strong>Matches:</strong> ' + (appState.data.matches || []).length;
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function exportJson() {
    var payload = JSON.stringify(appState.data, null, 2);
    var blob = new Blob([payload], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    var fname = 'kellerdarts-backup-' + d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + '.json';
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
    showToast('Backup downloaded', false);
  }

  function importJsonFile(file) {
    if (!file) {
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(reader.result);
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.players)) {
          showToast('Invalid backup file', true);
          return;
        }
        if (!Array.isArray(parsed.matches)) {
          parsed.matches = [];
        }
        appState.data = parsed;
        API.putData(parsed, function () {
          showToast('Backup restored!', false);
          renderSettingsView();
        });
      } catch (e) {
        showToast('Failed to read JSON file', true);
      }
    };
    reader.readAsText(file);
  }

  // ==================== EVENT BINDING ====================
  function bindEvents() {
    // Header logo -> Home
    byId('brand-home-btn').onclick = function () {
      switchView('home');
    };

    // Settings gear toggle
    byId('settings-btn').onclick = function () {
      if (appState.view === 'settings') {
        switchView('home');
      } else {
        switchView('settings');
      }
    };

    // Home cards
    byId('home-new-game-btn').onclick = openNewGameWizard;
    byId('home-players-btn').onclick = function () {
      switchView('players');
    };
    byId('home-resume-btn').onclick = function () {
      if (appState.activeGame) {
        appState.activeMult = 1;
        switchView('game');
      }
    };

    // Back buttons
    byId('players-back-btn').onclick = function () {
      switchView('home');
    };
    byId('settings-back-btn').onclick = function () {
      switchView('home');
    };
    byId('wizard-back-btn').onclick = function () {
      if (appState.wizardStep === 'mode') {
        switchView('home');
      } else if (appState.wizardStep === 'x01' || appState.wizardStep === 'clock') {
        setWizardStep('mode');
      } else if (appState.wizardStep === 'players') {
        if (Engine.isClockMode(appState.setup.mode)) {
          setWizardStep('clock');
        } else {
          setWizardStep('x01');
        }
      }
    };

    // Step 1: Pick mode (301 / 501 / Clock)
    var pickModeBtns = document.querySelectorAll('[data-pick-mode]');
    var i;
    for (i = 0; i < pickModeBtns.length; i++) {
      pickModeBtns[i].onclick = function () {
        var picked = this.getAttribute('data-pick-mode');
        if (picked === '301' || picked === '501') {
          appState.setup.mode = picked;
          setWizardStep('x01');
        } else {
          appState.setup.mode = 'clock_up';
          setWizardStep('clock');
        }
      };
    }

    // Step 2a: X01 Sets/Legs & Out Mode
    byId('legs-minus').onclick = function () {
      if (appState.setup.legsToWinSet > 1) {
        appState.setup.legsToWinSet -= 1;
        byId('legs-value').textContent = String(appState.setup.legsToWinSet);
        updateX01FormatPreview();
      }
    };
    byId('legs-plus').onclick = function () {
      if (appState.setup.legsToWinSet < 15) {
        appState.setup.legsToWinSet += 1;
        byId('legs-value').textContent = String(appState.setup.legsToWinSet);
        updateX01FormatPreview();
      }
    };
    byId('sets-minus').onclick = function () {
      if (appState.setup.setsToWinMatch > 1) {
        appState.setup.setsToWinMatch -= 1;
        byId('sets-value').textContent = String(appState.setup.setsToWinMatch);
        updateX01FormatPreview();
      }
    };
    byId('sets-plus').onclick = function () {
      if (appState.setup.setsToWinMatch < 15) {
        appState.setup.setsToWinMatch += 1;
        byId('sets-value').textContent = String(appState.setup.setsToWinMatch);
        updateX01FormatPreview();
      }
    };

    var segBtns = document.querySelectorAll('.seg-btn');
    for (i = 0; i < segBtns.length; i++) {
      segBtns[i].onclick = function () {
        appState.setup.outMode = this.getAttribute('data-out');
        var j;
        for (j = 0; j < segBtns.length; j++) {
          segBtns[j].className = segBtns[j].getAttribute('data-out') === appState.setup.outMode ? 'seg-btn active' : 'seg-btn';
        }
      };
    }

    byId('x01-next-btn').onclick = function () {
      setWizardStep('players');
    };

    // Step 2b: Clock direction cards
    var dirBtns = document.querySelectorAll('[data-clock-dir]');
    for (i = 0; i < dirBtns.length; i++) {
      dirBtns[i].onclick = function () {
        appState.setup.mode = this.getAttribute('data-clock-dir');
        setWizardStep('players');
      };
    }

    // Step 3: Add player & select/order
    function addFromSetup() {
      var input = byId('setup-new-player-name');
      createProfile(input.value, function (created) {
        input.value = '';
        if (appState.setup.selectedIds.length < 4) {
          appState.setup.selectedIds.push(created.id);
        }
        renderWizardPlayers();
      });
    }
    byId('setup-add-player-btn').onclick = addFromSetup;
    byId('setup-new-player-name').onkeypress = function (e) {
      if ((e.which || e.keyCode) === 13) {
        addFromSetup();
      }
    };

    byId('setup-player-pool').onclick = function (e) {
      var target = e.target;
      while (target && target !== this) {
        if (target.getAttribute && target.getAttribute('data-pid')) {
          togglePlayerSelection(target.getAttribute('data-pid'));
          return;
        }
        target = target.parentNode;
      }
    };

    byId('setup-selected-list').onclick = function (e) {
      var target = e.target;
      while (target && target !== this) {
        if (target.getAttribute && target.getAttribute('data-act')) {
          var act = target.getAttribute('data-act');
          var idx = parseInt(target.getAttribute('data-idx'), 10);
          if (act === 'up') {
            moveSelected(idx, -1);
          } else if (act === 'down') {
            moveSelected(idx, 1);
          } else if (act === 'remove') {
            appState.setup.selectedIds.splice(idx, 1);
            renderWizardPlayers();
          }
          return;
        }
        target = target.parentNode;
      }
    };

    byId('shuffle-order-btn').onclick = shuffleSelected;
    byId('start-game-btn').onclick = function () {
      startNewMatch(null);
    };

    // Game top bar
    byId('game-menu-btn').onclick = function () {
      switchView('home');
    };

    // Keypad number click (delegated)
    byId('keypad-numbers').onclick = function (e) {
      var target = e.target;
      while (target && target !== this) {
        if (target.getAttribute && target.getAttribute('data-num')) {
          var n = parseInt(target.getAttribute('data-num'), 10);
          handleDartInput(n, appState.activeMult);
          return;
        }
        target = target.parentNode;
      }
    };

    // Double / Triple toggles
    byId('btn-mult-double').onclick = function () {
      appState.activeMult = (appState.activeMult === 2) ? 1 : 2;
      updateKeypadVisuals();
    };
    byId('btn-mult-triple').onclick = function () {
      appState.activeMult = (appState.activeMult === 3) ? 1 : 3;
      updateKeypadVisuals();
    };

    // Bull / Bullseye / Miss / Undo
    byId('btn-bull-25').onclick = function () {
      if (appState.activeMult !== 1) {
        return;
      }
      handleDartInput(25, 1);
    };
    byId('btn-bull-50').onclick = function () {
      if (appState.activeMult === 3) {
        return;
      }
      handleDartInput(25, 2);
    };
    byId('btn-miss').onclick = function () {
      handleDartInput(0, 0);
    };
    byId('btn-undo').onclick = handleUndo;

    // Simplified Clock keypad buttons
    byId('btn-clock-hit').onclick = function () {
      handleClockInput(1);
    };
    byId('btn-clock-double').onclick = function () {
      handleClockInput(2);
    };
    byId('btn-clock-triple').onclick = function () {
      handleClockInput(3);
    };
    byId('btn-clock-miss').onclick = function () {
      handleDartInput(0, 0);
    };
    byId('btn-clock-undo').onclick = handleUndo;

    // Players view
    function addFromManage() {
      var input = byId('manage-new-player-name');
      createProfile(input.value, function (created) {
        input.value = '';
        appState.selectedManagePlayerId = created.id;
        renderPlayersView();
      });
    }
    byId('manage-add-player-btn').onclick = addFromManage;
    byId('manage-new-player-name').onkeypress = function (e) {
      if ((e.which || e.keyCode) === 13) {
        addFromManage();
      }
    };

    byId('manage-player-list').onclick = function (e) {
      var target = e.target;
      while (target && target !== this) {
        if (target.getAttribute && target.getAttribute('data-mpid')) {
          appState.selectedManagePlayerId = target.getAttribute('data-mpid');
          renderPlayersView();
          return;
        }
        target = target.parentNode;
      }
    };

    // Backup buttons in Settings
    byId('export-json-btn').onclick = exportJson;
    byId('import-json-input').onchange = function () {
      if (this.files && this.files.length > 0) {
        importJsonFile(this.files[0]);
        this.value = '';
      }
    };
  }

  function init() {
    buildKeypadOnce();
    bindEvents();

    API.checkHealth();
    API.getData(function (err, data) {
      if (data && data.players) {
        appState.data = data;
      }
      API.getActiveGame(function (err2, game) {
        if (isGameResumable(game)) {
          appState.activeGame = game;
        } else {
          appState.activeGame = null;
          if (game) {
            API.saveActiveGame(null);
          }
        }
        renderHome();
      });
    });

    setInterval(function () {
      API.checkHealth();
    }, 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
