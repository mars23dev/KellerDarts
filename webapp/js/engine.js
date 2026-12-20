/*
 * KellerDarts - Game Engine & Stats Aggregator (Strict ES5)
 * Modes: 501, 301 (Double/Single Out), Around the Clock (1->20->Bull, 20->1->Bull)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./checkouts.js'));
  } else {
    root.DartsEngine = factory(root.DartsCheckouts);
  }
}(typeof window !== 'undefined' ? window : this, function (Checkouts) {
  'use strict';

  var MAX_UNDO = 500;
  var CLOCK_UP_TARGETS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25];
  var CLOCK_DOWN_TARGETS = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 25];
  var DOUBLE_FIELDS = [
    'D20', 'D19', 'D18', 'D17', 'D16', 'D15', 'D14', 'D13', 'D12', 'D11',
    'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'Bull'
  ];

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isX01Mode(mode) {
    return mode === '501' || mode === '301';
  }

  function isClockMode(mode) {
    return mode === 'clock_up' || mode === 'clock_down';
  }

  function getClockTargets(mode) {
    return mode === 'clock_down' ? CLOCK_DOWN_TARGETS : CLOCK_UP_TARGETS;
  }

  function getStartScore(mode) {
    if (mode === '301') {
      return 301;
    }
    return 501;
  }

  function createEmptyX01Bucket() {
    return {
      matchesPlayed: 0,
      matchesWon: 0,
      legsPlayed: 0,
      legsWon: 0,
      dartsThrown: 0,
      pointsScored: 0,
      first9Darts: 0,
      first9Points: 0,
      visits: 0,
      highestVisit: 0,
      highestCheckout: 0,
      checkoutAttempts: 0,
      checkoutHits: 0,
      bestLeg: null,
      count60Plus: 0,
      count100Plus: 0,
      count140Plus: 0,
      count180: 0
    };
  }

  function createEmptyDoubleStats() {
    var obj = {};
    var i;
    for (i = 0; i < DOUBLE_FIELDS.length; i++) {
      obj[DOUBLE_FIELDS[i]] = { attempts: 0, hits: 0 };
    }
    return obj;
  }

  function createEmptyStats() {
    return {
      matchesPlayed: 0,
      matchesWon: 0,
      legsPlayed: 0,
      legsWon: 0,
      x01DartsThrown: 0,
      x01PointsScored: 0,
      x01First9Darts: 0,
      x01First9Points: 0,
      x01Visits: 0,
      x01HighestVisit: 0,
      x01HighestCheckout: 0,
      x01CheckoutAttempts: 0,
      x01CheckoutHits: 0,
      x01BestLeg301: null,
      x01BestLeg501: null,
      count60Plus: 0,
      count100Plus: 0,
      count140Plus: 0,
      count180: 0,
      x301: createEmptyX01Bucket(),
      x501: createEmptyX01Bucket(),
      doubleStats: createEmptyDoubleStats(),
      clockUpPlayed: 0,
      clockUpWon: 0,
      clockUpBestDarts: null,
      clockUpTotalDarts: 0,
      clockUpTotalHits: 0,
      clockUpTotalDoubles: 0,
      clockUpTotalTriples: 0,
      clockDownPlayed: 0,
      clockDownWon: 0,
      clockDownBestDarts: null,
      clockDownTotalDarts: 0,
      clockDownTotalHits: 0,
      clockDownTotalDoubles: 0,
      clockDownTotalTriples: 0
    };
  }

  function ensureX01Bucket(bucket) {
    var empty = createEmptyX01Bucket();
    var src = (bucket && typeof bucket === 'object') ? bucket : {};
    var key;
    for (key in empty) {
      if (Object.prototype.hasOwnProperty.call(empty, key)) {
        if (src[key] === undefined) {
          src[key] = empty[key];
        }
      }
    }
    return src;
  }

  function ensureDoubleStats(ds) {
    var src = (ds && typeof ds === 'object') ? ds : {};
    var i, field;
    for (i = 0; i < DOUBLE_FIELDS.length; i++) {
      field = DOUBLE_FIELDS[i];
      if (!src[field] || typeof src[field] !== 'object') {
        src[field] = { attempts: 0, hits: 0 };
      } else {
        if (src[field].attempts === undefined) {
          src[field].attempts = 0;
        }
        if (src[field].hits === undefined) {
          src[field].hits = 0;
        }
      }
    }
    return src;
  }

  function ensurePlayerStats(stats) {
    var empty = createEmptyStats();
    var src = stats || {};
    var key;
    for (key in empty) {
      if (Object.prototype.hasOwnProperty.call(empty, key)) {
        if (src[key] === undefined) {
          src[key] = empty[key];
        }
      }
    }
    src.x301 = ensureX01Bucket(src.x301);
    src.x501 = ensureX01Bucket(src.x501);
    src.doubleStats = ensureDoubleStats(src.doubleStats);
    return src;
  }

  function createPlayerMatchState(player, mode) {
    var startScore = isX01Mode(mode) ? getStartScore(mode) : 0;
    return {
      id: player.id,
      name: player.name,
      color: player.color || '#10b981',
      score: startScore,
      clockIndex: 0,
      setsWon: 0,
      legsWonInSet: 0,
      totalLegsWon: 0,
      // Current leg counters
      dartsThrownInLeg: 0,
      pointsScoredInLeg: 0,
      legVisits: 0,
      lastTurnDarts: [],
      lastTurnTotal: 0,
      lastTurnWasBust: false,
      // Match cumulative stats
      matchDartsThrown: 0,
      matchPointsScored: 0,
      matchFirst9Darts: 0,
      matchFirst9Points: 0,
      matchVisits: 0,
      matchHighestVisit: 0,
      matchHighestCheckout: 0,
      matchCheckoutAttempts: 0,
      matchCheckoutHits: 0,
      matchDoubleStats: {},
      matchBestLegDarts: null,
      matchCount60Plus: 0,
      matchCount100Plus: 0,
      matchCount140Plus: 0,
      matchCount180: 0,
      matchClockHits: 0,
      matchClockDoubles: 0,
      matchClockTriples: 0
    };
  }

  function createGameState(config) {
    var mode = config.mode || '501';
    var outMode = isX01Mode(mode) ? (config.outMode === 'single' ? 'single' : 'double') : 'single';
    var legsToWinSet = isClockMode(mode) ? 1 : Math.max(1, parseInt(config.legsToWinSet, 10) || 1);
    var setsToWinMatch = isClockMode(mode) ? 1 : Math.max(1, parseInt(config.setsToWinMatch, 10) || 1);
    var players = [];
    var i;
    for (i = 0; i < config.players.length; i++) {
      players.push(createPlayerMatchState(config.players[i], mode));
    }

    var state = {
      id: 'g_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      createdAt: new Date().toISOString(),
      mode: mode,
      outMode: outMode,
      legsToWinSet: legsToWinSet,
      setsToWinMatch: setsToWinMatch,
      players: players,
      currentPlayerIndex: 0,
      currentSetNumber: 1,
      currentLegNumber: 1,
      totalCompletedLegs: 0,
      currentTurnDarts: [],
      turnStartScore: isX01Mode(mode) ? getStartScore(mode) : 0,
      turnStartClockIndex: 0,
      turnFirst9StartDarts: 0,
      statusMessage: '',
      statusType: 'info', // 'info' | 'bust' | 'hit' | 'skip' | 'win'
      pendingEvent: null, // null | { type: 'leg_won'|'set_won'|'match_won', winnerIndex, winnerName, dartsThrown, checkoutScore, wasSetWin, wasMatchWin }
      saved: false,
      undoStack: []
    };

    return state;
  }

  function makeSnapshot(state) {
    var clone = {
      mode: state.mode,
      outMode: state.outMode,
      legsToWinSet: state.legsToWinSet,
      setsToWinMatch: state.setsToWinMatch,
      players: deepClone(state.players),
      currentPlayerIndex: state.currentPlayerIndex,
      currentSetNumber: state.currentSetNumber,
      currentLegNumber: state.currentLegNumber,
      totalCompletedLegs: state.totalCompletedLegs,
      currentTurnDarts: deepClone(state.currentTurnDarts),
      turnStartScore: state.turnStartScore,
      turnStartClockIndex: state.turnStartClockIndex,
      turnFirst9StartDarts: state.turnFirst9StartDarts,
      statusMessage: state.statusMessage,
      statusType: state.statusType,
      pendingEvent: state.pendingEvent ? deepClone(state.pendingEvent) : null,
      saved: state.saved
    };
    return clone;
  }

  function pushUndo(state) {
    state.undoStack.push(makeSnapshot(state));
    if (state.undoStack.length > MAX_UNDO) {
      state.undoStack.shift();
    }
  }

  function undoDart(state) {
    if (!state || !state.undoStack || state.undoStack.length === 0) {
      return false;
    }
    var snap = state.undoStack.pop();
    var key;
    for (key in snap) {
      if (Object.prototype.hasOwnProperty.call(snap, key)) {
        state[key] = snap[key];
      }
    }
    return true;
  }

  function applyVisitBuckets(player, visitTotal) {
    if (visitTotal > player.matchHighestVisit) {
      player.matchHighestVisit = visitTotal;
    }
    if (visitTotal === 180) {
      player.matchCount180 += 1;
    } else if (visitTotal >= 140) {
      player.matchCount140Plus += 1;
    } else if (visitTotal >= 100) {
      player.matchCount100Plus += 1;
    } else if (visitTotal >= 60) {
      player.matchCount60Plus += 1;
    }
  }

  function advanceToNextPlayer(state) {
    state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
    var next = state.players[state.currentPlayerIndex];
    state.currentTurnDarts = [];
    state.turnStartScore = next.score;
    state.turnStartClockIndex = next.clockIndex;
    state.turnFirst9StartDarts = next.dartsThrownInLeg;
  }

  function registerLegWin(state, winnerIndex, checkoutScore) {
    var winner = state.players[winnerIndex];
    var wasSetWin = false;
    var wasMatchWin = false;
    var dartsUsed = winner.dartsThrownInLeg;

    winner.legsWonInSet += 1;
    winner.totalLegsWon += 1;
    state.totalCompletedLegs += 1;

    if (winner.matchBestLegDarts === null || dartsUsed < winner.matchBestLegDarts) {
      winner.matchBestLegDarts = dartsUsed;
    }

    if (winner.legsWonInSet >= state.legsToWinSet) {
      wasSetWin = true;
      winner.setsWon += 1;
      if (winner.setsWon >= state.setsToWinMatch) {
        wasMatchWin = true;
      }
    }

    state.pendingEvent = {
      type: wasMatchWin ? 'match_won' : (wasSetWin ? 'set_won' : 'leg_won'),
      winnerIndex: winnerIndex,
      winnerName: winner.name,
      dartsThrown: dartsUsed,
      checkoutScore: checkoutScore || 0,
      wasSetWin: wasSetWin,
      wasMatchWin: wasMatchWin
    };

    state.statusType = 'win';
    if (wasMatchWin) {
      state.statusMessage = winner.name + ' wins the match!';
    } else if (wasSetWin) {
      state.statusMessage = winner.name + ' wins the set!';
    } else {
      state.statusMessage = winner.name + ' wins the leg!';
    }
  }

  function startNextLeg(state) {
    if (!state.pendingEvent || state.pendingEvent.wasMatchWin) {
      return false;
    }
    pushUndo(state);
    var wasSetWin = state.pendingEvent.wasSetWin;
    var i;
    var startScore = isX01Mode(state.mode) ? getStartScore(state.mode) : 0;

    if (wasSetWin) {
      state.currentSetNumber += 1;
      state.currentLegNumber = 1;
      for (i = 0; i < state.players.length; i++) {
        state.players[i].legsWonInSet = 0;
      }
    } else {
      state.currentLegNumber += 1;
    }

    for (i = 0; i < state.players.length; i++) {
      state.players[i].score = startScore;
      state.players[i].clockIndex = 0;
      state.players[i].dartsThrownInLeg = 0;
      state.players[i].pointsScoredInLeg = 0;
      state.players[i].legVisits = 0;
      state.players[i].lastTurnDarts = [];
      state.players[i].lastTurnTotal = 0;
      state.players[i].lastTurnWasBust = false;
    }

    // Rotate starting player every leg
    state.currentPlayerIndex = state.totalCompletedLegs % state.players.length;
    state.currentTurnDarts = [];
    state.turnStartScore = startScore;
    state.turnStartClockIndex = 0;
    state.turnFirst9StartDarts = 0;
    state.pendingEvent = null;
    state.statusMessage = state.players[state.currentPlayerIndex].name + ' to throw first';
    state.statusType = 'info';
    return true;
  }

  function normalizeDartInput(base, mult) {
    var b = parseInt(base, 10) || 0;
    var m = parseInt(mult, 10) || 0;
    if (b <= 0 || m <= 0) {
      return { base: 0, mult: 0, points: 0, label: 'MISS' };
    }
    if (b === 25) {
      if (m >= 2) {
        return { base: 25, mult: 2, points: 50, label: 'Bull' };
      }
      return { base: 25, mult: 1, points: 25, label: '25' };
    }
    if (b > 20) {
      b = 20;
    }
    if (m > 3) {
      m = 3;
    }
    return {
      base: b,
      mult: m,
      points: b * m,
      label: Checkouts.formatDartLabel(b, m)
    };
  }

  function throwX01Dart(state, dart) {
    var player = state.players[state.currentPlayerIndex];
    var scoreBefore = player.score;
    var newScore = scoreBefore - dart.points;

    // Double checkout attempt tracking strictly for Double Out
    var targetDoubleField = null;
    if (state.outMode === 'double') {
      if (scoreBefore === 50) {
        targetDoubleField = 'Bull';
      } else if (scoreBefore >= 2 && scoreBefore <= 40 && scoreBefore % 2 === 0) {
        targetDoubleField = 'D' + (scoreBefore / 2);
      }
      if (targetDoubleField !== null) {
        if (!player.matchDoubleStats) {
          player.matchDoubleStats = {};
        }
        if (!player.matchDoubleStats[targetDoubleField]) {
          player.matchDoubleStats[targetDoubleField] = { attempts: 0, hits: 0 };
        }
        player.matchCheckoutAttempts += 1;
        player.matchDoubleStats[targetDoubleField].attempts += 1;
      }
    }

    var isBust = false;
    if (newScore < 0) {
      isBust = true;
    } else if (state.outMode === 'double') {
      if (newScore === 1 || (newScore === 0 && dart.mult !== 2)) {
        isBust = true;
      }
    }

    player.dartsThrownInLeg += 1;
    player.matchDartsThrown += 1;

    var dartRecord = {
      base: dart.base,
      mult: dart.mult,
      points: dart.points,
      label: dart.label,
      isBust: isBust,
      isWin: false
    };

    if (isBust) {
      // Revert score to turnStartScore, keep darts thrown, score 0 for the visit
      var revertedPoints = state.turnStartScore - scoreBefore;
      player.score = state.turnStartScore;
      player.pointsScoredInLeg -= revertedPoints;
      player.matchPointsScored -= revertedPoints;

      // Also roll back First-9 points from darts thrown earlier in this busted turn
      var dartsIntoTurnBefore = state.currentTurnDarts.length;
      var k;
      for (k = 0; k < dartsIntoTurnBefore; k++) {
        var prevDartNum = state.turnFirst9StartDarts + k + 1;
        if (prevDartNum <= 9) {
          player.matchFirst9Points -= state.currentTurnDarts[k].points;
        }
      }
      if (player.dartsThrownInLeg <= 9) {
        player.matchFirst9Darts += 1;
      }

      player.legVisits += 1;
      player.matchVisits += 1;
      state.currentTurnDarts.push(dartRecord);
      player.lastTurnDarts = deepClone(state.currentTurnDarts);
      player.lastTurnTotal = 0;
      player.lastTurnWasBust = true;

      state.statusType = 'bust';
      state.statusMessage = 'BUST! ' + player.name + ' stays on ' + state.turnStartScore;
      advanceToNextPlayer(state);
      return state;
    }

    // Valid dart
    player.score = newScore;
    player.pointsScoredInLeg += dart.points;
    player.matchPointsScored += dart.points;
    if (player.dartsThrownInLeg <= 9) {
      player.matchFirst9Darts += 1;
      player.matchFirst9Points += dart.points;
    }

    state.currentTurnDarts.push(dartRecord);

    // Check Leg Win
    if (newScore === 0) {
      dartRecord.isWin = true;
      var checkoutValue = state.turnStartScore;
      if (state.outMode === 'double' && targetDoubleField !== null) {
        player.matchCheckoutHits += 1;
        player.matchDoubleStats[targetDoubleField].hits += 1;
      }
      if (checkoutValue > player.matchHighestCheckout) {
        player.matchHighestCheckout = checkoutValue;
      }
      var visitTotalWin = state.turnStartScore;
      player.legVisits += 1;
      player.matchVisits += 1;
      applyVisitBuckets(player, visitTotalWin);
      player.lastTurnDarts = deepClone(state.currentTurnDarts);
      player.lastTurnTotal = visitTotalWin;
      player.lastTurnWasBust = false;

      registerLegWin(state, state.currentPlayerIndex, checkoutValue);
      return state;
    }

    // End of 3-dart visit
    if (state.currentTurnDarts.length >= 3) {
      var visitTotal = state.turnStartScore - player.score;
      player.legVisits += 1;
      player.matchVisits += 1;
      applyVisitBuckets(player, visitTotal);
      player.lastTurnDarts = deepClone(state.currentTurnDarts);
      player.lastTurnTotal = visitTotal;
      player.lastTurnWasBust = false;

      state.statusType = 'info';
      state.statusMessage = player.name + ': ' + visitTotal + ' pts';
      advanceToNextPlayer(state);
    } else {
      state.statusType = 'info';
      state.statusMessage = player.name + ' threw ' + dart.label + ' (' + dart.points + ')';
    }

    return state;
  }

  function throwClockDart(state, dart) {
    var player = state.players[state.currentPlayerIndex];
    var targets = getClockTargets(state.mode);
    var currentTarget = targets[player.clockIndex];
    var advance = 0;
    var isHit = false;

    player.dartsThrownInLeg += 1;
    player.matchDartsThrown += 1;

    if (currentTarget === 25) {
      if (dart.base === 25) {
        isHit = true;
        advance = 1; // Finish regardless of 25 (single) or 50 (bull)
        player.matchClockHits += 1;
        if (dart.mult === 2) {
          player.matchClockDoubles += 1;
        }
      }
    } else if (dart.base === currentTarget) {
      isHit = true;
      advance = dart.mult; // S=1, D=2, T=3
      player.matchClockHits += 1;
      if (dart.mult === 2) {
        player.matchClockDoubles += 1;
      } else if (dart.mult === 3) {
        player.matchClockTriples += 1;
      }
    }

    var dartRecord = {
      base: dart.base,
      mult: dart.mult,
      points: dart.points,
      label: dart.label,
      isHit: isHit,
      advance: advance,
      target: currentTarget
    };

    player.clockIndex += advance;
    state.currentTurnDarts.push(dartRecord);

    if (player.clockIndex >= targets.length) {
      player.clockIndex = targets.length;
      player.lastTurnDarts = deepClone(state.currentTurnDarts);
      player.lastTurnTotal = countClockHits(state.currentTurnDarts);
      player.lastTurnWasBust = false;
      registerLegWin(state, state.currentPlayerIndex, 0);
      return state;
    }

    var nextTarget = targets[player.clockIndex];
    var nextLabel = nextTarget === 25 ? 'Bull' : String(nextTarget);

    if (isHit && advance >= 2) {
      state.statusType = 'skip';
      state.statusMessage = dart.label + '! Skipped ' + (advance - 1) + ' → ' + nextLabel;
    } else if (isHit) {
      state.statusType = 'hit';
      state.statusMessage = 'Hit ' + dart.label + ' → next: ' + nextLabel;
    } else {
      state.statusType = 'info';
      state.statusMessage = dart.label + ' missed (Target: ' + (currentTarget === 25 ? 'Bull' : currentTarget) + ')';
    }

    if (state.currentTurnDarts.length >= 3) {
      player.lastTurnDarts = deepClone(state.currentTurnDarts);
      player.lastTurnTotal = countClockHits(state.currentTurnDarts);
      player.lastTurnWasBust = false;
      advanceToNextPlayer(state);
    }

    return state;
  }

  function countClockHits(darts) {
    var count = 0;
    var i;
    for (i = 0; i < darts.length; i++) {
      if (darts[i].isHit) {
        count += darts[i].advance || 1;
      }
    }
    return count;
  }

  function throwDart(state, base, mult) {
    if (!state || state.pendingEvent) {
      return state;
    }
    pushUndo(state);
    var dart = normalizeDartInput(base, mult);
    if (isX01Mode(state.mode)) {
      return throwX01Dart(state, dart);
    }
    return throwClockDart(state, dart);
  }

  function getClockFinishHint(state, playerIndex) {
    if (!isClockMode(state.mode)) {
      return null;
    }
    var targets = getClockTargets(state.mode);
    var idx = state.players[playerIndex].clockIndex;
    var remaining = targets.length - idx;
    if (remaining === 1) {
      return 'Target: 25 or Bull = WIN!';
    }
    if (remaining === 2) {
      var t = targets[idx];
      return 'D' + t + ' or T' + t + ' = WIN!';
    }
    if (remaining === 3) {
      var t3 = targets[idx];
      return 'T' + t3 + ' = WIN! · D' + t3 + ' → Bull';
    }
    return null;
  }

  function getPlayerCurrentTarget(state, playerIndex) {
    if (!isClockMode(state.mode)) {
      return null;
    }
    var targets = getClockTargets(state.mode);
    var idx = state.players[playerIndex].clockIndex;
    if (idx >= targets.length) {
      return null;
    }
    return targets[idx];
  }

  function getPlayerLegAverage(player) {
    if (!player || player.dartsThrownInLeg === 0) {
      return 0;
    }
    return (player.pointsScoredInLeg / player.dartsThrownInLeg) * 3;
  }

  function getPlayerMatchAverage(player) {
    if (!player || player.matchDartsThrown === 0) {
      return 0;
    }
    return (player.matchPointsScored / player.matchDartsThrown) * 3;
  }

  function buildMatchResultAndUpdatedStats(state, allPlayers) {
    var winnerIndex = state.pendingEvent ? state.pendingEvent.winnerIndex : -1;
    var winnerPlayer = winnerIndex >= 0 ? state.players[winnerIndex] : null;
    var updatedPlayers = deepClone(allPlayers || []);
    var playerSummaries = [];
    var i, j, mp, prof, stats;

    for (i = 0; i < state.players.length; i++) {
      mp = state.players[i];
      var isWinner = i === winnerIndex;
      var avg = isX01Mode(state.mode) ? Math.round(getPlayerMatchAverage(mp) * 100) / 100 : 0;
      var hitRate = (isClockMode(state.mode) && mp.matchDartsThrown > 0)
        ? Math.round((mp.matchClockHits / mp.matchDartsThrown) * 1000) / 10
        : 0;

      playerSummaries.push({
        id: mp.id,
        name: mp.name,
        color: mp.color,
        isWinner: isWinner,
        setsWon: mp.setsWon,
        legsWon: mp.totalLegsWon,
        dartsThrown: mp.matchDartsThrown,
        average: avg,
        highestVisit: mp.matchHighestVisit,
        highestCheckout: mp.matchHighestCheckout,
        checkoutAttempts: mp.matchCheckoutAttempts,
        checkoutHits: mp.matchCheckoutHits,
        doubleStats: mp.matchDoubleStats || {},
        bestLegDarts: mp.matchBestLegDarts,
        count180: mp.matchCount180,
        count140Plus: mp.matchCount140Plus,
        count100Plus: mp.matchCount100Plus,
        count60Plus: mp.matchCount60Plus,
        clockHits: mp.matchClockHits,
        clockDoubles: mp.matchClockDoubles,
        clockTriples: mp.matchClockTriples,
        hitRate: hitRate
      });

      // Find matching profile to update
      prof = null;
      for (j = 0; j < updatedPlayers.length; j++) {
        if (updatedPlayers[j].id === mp.id) {
          prof = updatedPlayers[j];
          break;
        }
      }
      if (!prof) {
        continue;
      }

      stats = ensurePlayerStats(prof.stats);
      stats.matchesPlayed += 1;
      if (isWinner) {
        stats.matchesWon += 1;
      }
      if (isX01Mode(state.mode)) {
        stats.legsPlayed += state.totalCompletedLegs;
        stats.legsWon += mp.totalLegsWon;
        stats.x01DartsThrown += mp.matchDartsThrown;
        stats.x01PointsScored += mp.matchPointsScored;
        stats.x01First9Darts += mp.matchFirst9Darts;
        stats.x01First9Points += mp.matchFirst9Points;
        stats.x01Visits += mp.matchVisits;
        if (mp.matchHighestVisit > stats.x01HighestVisit) {
          stats.x01HighestVisit = mp.matchHighestVisit;
        }
        if (mp.matchHighestCheckout > stats.x01HighestCheckout) {
          stats.x01HighestCheckout = mp.matchHighestCheckout;
        }
        stats.x01CheckoutAttempts += mp.matchCheckoutAttempts;
        stats.x01CheckoutHits += mp.matchCheckoutHits;
        stats.count60Plus += mp.matchCount60Plus;
        stats.count100Plus += mp.matchCount100Plus;
        stats.count140Plus += mp.matchCount140Plus;
        stats.count180 += mp.matchCount180;

        if (mp.matchBestLegDarts !== null) {
          if (state.mode === '301') {
            if (stats.x01BestLeg301 === null || mp.matchBestLegDarts < stats.x01BestLeg301) {
              stats.x01BestLeg301 = mp.matchBestLegDarts;
            }
          } else {
            if (stats.x01BestLeg501 === null || mp.matchBestLegDarts < stats.x01BestLeg501) {
              stats.x01BestLeg501 = mp.matchBestLegDarts;
            }
          }
        }

        // Update dedicated mode bucket (x301 or x501)
        var bucket = state.mode === '301' ? stats.x301 : stats.x501;
        bucket.matchesPlayed += 1;
        if (isWinner) {
          bucket.matchesWon += 1;
        }
        bucket.legsPlayed += state.totalCompletedLegs;
        bucket.legsWon += mp.totalLegsWon;
        bucket.dartsThrown += mp.matchDartsThrown;
        bucket.pointsScored += mp.matchPointsScored;
        bucket.first9Darts += mp.matchFirst9Darts;
        bucket.first9Points += mp.matchFirst9Points;
        bucket.visits += mp.matchVisits;
        if (mp.matchHighestVisit > bucket.highestVisit) {
          bucket.highestVisit = mp.matchHighestVisit;
        }
        if (mp.matchHighestCheckout > bucket.highestCheckout) {
          bucket.highestCheckout = mp.matchHighestCheckout;
        }
        bucket.checkoutAttempts += mp.matchCheckoutAttempts;
        bucket.checkoutHits += mp.matchCheckoutHits;
        bucket.count60Plus += mp.matchCount60Plus;
        bucket.count100Plus += mp.matchCount100Plus;
        bucket.count140Plus += mp.matchCount140Plus;
        bucket.count180 += mp.matchCount180;
        if (mp.matchBestLegDarts !== null) {
          if (bucket.bestLeg === null || mp.matchBestLegDarts < bucket.bestLeg) {
            bucket.bestLeg = mp.matchBestLegDarts;
          }
        }

        // Merge per-double-field stats (for Double Out analysis)
        if (mp.matchDoubleStats) {
          var dfKey;
          for (dfKey in mp.matchDoubleStats) {
            if (Object.prototype.hasOwnProperty.call(mp.matchDoubleStats, dfKey)) {
              if (!stats.doubleStats[dfKey]) {
                stats.doubleStats[dfKey] = { attempts: 0, hits: 0 };
              }
              stats.doubleStats[dfKey].attempts += mp.matchDoubleStats[dfKey].attempts || 0;
              stats.doubleStats[dfKey].hits += mp.matchDoubleStats[dfKey].hits || 0;
            }
          }
        }
      } else if (state.mode === 'clock_up') {
        stats.clockUpPlayed += 1;
        if (isWinner) {
          stats.clockUpWon += 1;
        }
        stats.clockUpTotalDarts += mp.matchDartsThrown;
        stats.clockUpTotalHits += mp.matchClockHits;
        stats.clockUpTotalDoubles += mp.matchClockDoubles;
        stats.clockUpTotalTriples += mp.matchClockTriples;
        if (mp.matchBestLegDarts !== null) {
          if (stats.clockUpBestDarts === null || mp.matchBestLegDarts < stats.clockUpBestDarts) {
            stats.clockUpBestDarts = mp.matchBestLegDarts;
          }
        }
      } else if (state.mode === 'clock_down') {
        stats.clockDownPlayed += 1;
        if (isWinner) {
          stats.clockDownWon += 1;
        }
        stats.clockDownTotalDarts += mp.matchDartsThrown;
        stats.clockDownTotalHits += mp.matchClockHits;
        stats.clockDownTotalDoubles += mp.matchClockDoubles;
        stats.clockDownTotalTriples += mp.matchClockTriples;
        if (mp.matchBestLegDarts !== null) {
          if (stats.clockDownBestDarts === null || mp.matchBestLegDarts < stats.clockDownBestDarts) {
            stats.clockDownBestDarts = mp.matchBestLegDarts;
          }
        }
      }

      prof.stats = stats;
    }

    var matchRecord = {
      id: 'm_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      playedAt: new Date().toISOString(),
      mode: state.mode,
      outMode: state.outMode,
      legsToWinSet: state.legsToWinSet,
      setsToWinMatch: state.setsToWinMatch,
      totalLegs: state.totalCompletedLegs,
      winnerId: winnerPlayer ? winnerPlayer.id : null,
      winnerName: winnerPlayer ? winnerPlayer.name : '',
      players: playerSummaries
    };

    return {
      matchRecord: matchRecord,
      updatedPlayers: updatedPlayers
    };
  }

  return {
    CLOCK_UP_TARGETS: CLOCK_UP_TARGETS,
    CLOCK_DOWN_TARGETS: CLOCK_DOWN_TARGETS,
    DOUBLE_FIELDS: DOUBLE_FIELDS,
    isX01Mode: isX01Mode,
    isClockMode: isClockMode,
    getClockTargets: getClockTargets,
    createEmptyX01Bucket: createEmptyX01Bucket,
    createEmptyDoubleStats: createEmptyDoubleStats,
    createEmptyStats: createEmptyStats,
    ensurePlayerStats: ensurePlayerStats,
    createGameState: createGameState,
    throwDart: throwDart,
    undoDart: undoDart,
    startNextLeg: startNextLeg,
    getClockFinishHint: getClockFinishHint,
    getPlayerCurrentTarget: getPlayerCurrentTarget,
    getPlayerLegAverage: getPlayerLegAverage,
    getPlayerMatchAverage: getPlayerMatchAverage,
    buildMatchResultAndUpdatedStats: buildMatchResultAndUpdatedStats
  };
}));
