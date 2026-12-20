/*
 * KellerDarts - Checkout Calculator (Strict ES5)
 * Supports Double Out (2..170) and Single Out (1..180) for 1, 2, or 3 darts left.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DartsCheckouts = factory();
  }
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var BOGEY_DOUBLE = {
    159: true,
    162: true,
    163: true,
    165: true,
    166: true,
    168: true,
    169: true
  };

  var BOGEY_SINGLE = {
    163: true,
    166: true,
    169: true,
    172: true,
    173: true,
    175: true,
    176: true,
    178: true,
    179: true
  };

  // Curated PDC/Pro preferred Double Out routes (3 darts)
  var PREFERRED_DOUBLE_3 = {
    170: ['T20', 'T20', 'Bull'],
    167: ['T20', 'T19', 'Bull'],
    164: ['T20', 'T18', 'Bull'],
    161: ['T20', 'T17', 'Bull'],
    160: ['T20', 'T20', 'D20'],
    158: ['T20', 'T20', 'D19'],
    157: ['T20', 'T19', 'D20'],
    156: ['T20', 'T20', 'D18'],
    155: ['T20', 'T19', 'D19'],
    154: ['T20', 'T18', 'D20'],
    153: ['T20', 'T19', 'D18'],
    152: ['T20', 'T20', 'D16'],
    151: ['T20', 'T17', 'D20'],
    150: ['T20', 'T18', 'D18'],
    149: ['T20', 'T19', 'D16'],
    148: ['T20', 'T16', 'D20'],
    147: ['T20', 'T17', 'D18'],
    146: ['T20', 'T18', 'D16'],
    145: ['T20', 'T15', 'D20'],
    144: ['T20', 'T20', 'D12'],
    143: ['T20', 'T17', 'D16'],
    142: ['T20', 'T14', 'D20'],
    141: ['T20', 'T19', 'D12'],
    140: ['T20', 'T16', 'D16'],
    139: ['T19', 'T14', 'D20'],
    138: ['T20', 'T18', 'D12'],
    137: ['T20', 'T15', 'D16'],
    136: ['T20', 'T20', 'D8'],
    135: ['Bull', 'T17', 'D17'],
    134: ['T20', 'T14', 'D16'],
    133: ['T20', 'T19', 'D8'],
    132: ['Bull', 'T14', 'D20'],
    131: ['T20', 'T13', 'D16'],
    130: ['T20', 'T20', 'D5'],
    129: ['T19', 'T16', 'D12'],
    128: ['T18', 'T14', 'D16'],
    127: ['T20', 'T17', 'D8'],
    126: ['T19', 'T19', 'D6'],
    125: ['25', 'T20', 'D20'],
    124: ['T20', 'T16', 'D8'],
    123: ['T19', 'T16', 'D9'],
    122: ['T18', 'T18', 'D7'],
    121: ['T20', 'T11', 'D14'],
    120: ['T20', '20', 'D20'],
    119: ['T19', 'T12', 'D13'],
    118: ['T20', '18', 'D20'],
    117: ['T20', '17', 'D20'],
    116: ['T20', '16', 'D20'],
    115: ['T20', '15', 'D20'],
    114: ['T20', '14', 'D20'],
    113: ['T20', '13', 'D20'],
    112: ['T20', '12', 'D20'],
    111: ['T20', '19', 'D16'],
    110: ['T20', '18', 'D16'],
    109: ['T20', '17', 'D16'],
    108: ['T20', '16', 'D16'],
    107: ['T19', '18', 'D16'],
    106: ['T20', '14', 'D16'],
    105: ['T20', '13', 'D16'],
    104: ['T18', '18', 'D16'],
    103: ['T20', '11', 'D16'],
    102: ['T20', '10', 'D16'],
    101: ['T17', '10', 'D20'],
    100: ['T20', 'D20'],
    99: ['T19', '10', 'D16'],
    98: ['T20', 'D19'],
    97: ['T19', 'D20'],
    96: ['T20', 'D18'],
    95: ['T19', 'D19'],
    94: ['T18', 'D20'],
    93: ['T19', 'D18'],
    92: ['T20', 'D16'],
    91: ['T17', 'D20'],
    90: ['T20', 'D15'],
    89: ['T19', 'D16'],
    88: ['T16', 'D20'],
    87: ['T17', 'D18'],
    86: ['T18', 'D16'],
    85: ['T15', 'D20'],
    84: ['T20', 'D12'],
    83: ['T17', 'D16'],
    82: ['T14', 'D20'],
    81: ['T19', 'D12'],
    80: ['T20', 'D10'],
    79: ['T13', 'D20'],
    78: ['T18', 'D12'],
    77: ['T19', 'D10'],
    76: ['T20', 'D8'],
    75: ['T17', 'D12'],
    74: ['T14', 'D16'],
    73: ['T19', 'D8'],
    72: ['T16', 'D12'],
    71: ['T13', 'D16'],
    70: ['T18', 'D8'],
    69: ['T19', 'D6'],
    68: ['T20', 'D4'],
    67: ['T17', 'D8'],
    66: ['T10', 'D18'],
    65: ['25', 'D20'],
    64: ['T16', 'D8'],
    63: ['T13', 'D12'],
    62: ['T10', 'D16'],
    61: ['25', 'D18'],
    60: ['20', 'D20'],
    59: ['19', 'D20'],
    58: ['18', 'D20'],
    57: ['17', 'D20'],
    56: ['16', 'D20'],
    55: ['15', 'D20'],
    54: ['14', 'D20'],
    53: ['13', 'D20'],
    52: ['20', 'D16'],
    51: ['19', 'D16'],
    50: ['Bull'],
    49: ['17', 'D16'],
    48: ['16', 'D16'],
    47: ['15', 'D16'],
    46: ['14', 'D16'],
    45: ['13', 'D16'],
    44: ['12', 'D16'],
    43: ['11', 'D16'],
    42: ['10', 'D16'],
    41: ['9', 'D16'],
    39: ['7', 'D16'],
    37: ['5', 'D16'],
    35: ['3', 'D16'],
    33: ['1', 'D16'],
    31: ['15', 'D8'],
    29: ['13', 'D8'],
    27: ['11', 'D8'],
    25: ['9', 'D8'],
    23: ['7', 'D8'],
    21: ['5', 'D8'],
    19: ['3', 'D8'],
    17: ['1', 'D8'],
    15: ['7', 'D4'],
    13: ['5', 'D4'],
    11: ['3', 'D4'],
    9: ['1', 'D4'],
    7: ['3', 'D2'],
    5: ['1', 'D2'],
    3: ['1', 'D1']
  };

  // Curated 2-dart Double Out finishes (used when dartsLeft === 2)
  var PREFERRED_DOUBLE_2 = {
    110: ['T20', 'Bull'],
    107: ['T19', 'Bull'],
    104: ['T18', 'Bull'],
    101: ['T17', 'Bull'],
    100: ['T20', 'D20'],
    98: ['T20', 'D19'],
    97: ['T19', 'D20'],
    96: ['T20', 'D18'],
    95: ['T19', 'D19'],
    94: ['T18', 'D20'],
    93: ['T19', 'D18'],
    92: ['T20', 'D16'],
    91: ['T17', 'D20'],
    90: ['T20', 'D15'],
    89: ['T19', 'D16'],
    88: ['T16', 'D20'],
    87: ['T17', 'D18'],
    86: ['T18', 'D16'],
    85: ['T15', 'D20'],
    84: ['T20', 'D12'],
    83: ['T17', 'D16'],
    82: ['T14', 'D20'],
    81: ['T19', 'D12'],
    80: ['T20', 'D10'],
    79: ['T13', 'D20'],
    78: ['T18', 'D12'],
    77: ['T19', 'D10'],
    76: ['T20', 'D8'],
    75: ['T17', 'D12'],
    74: ['T14', 'D16'],
    73: ['T19', 'D8'],
    72: ['T16', 'D12'],
    71: ['T13', 'D16'],
    70: ['T18', 'D8'],
    69: ['T19', 'D6'],
    68: ['T20', 'D4'],
    67: ['T17', 'D8'],
    66: ['T10', 'D18'],
    65: ['25', 'D20'],
    64: ['T16', 'D8'],
    63: ['T13', 'D12'],
    62: ['T10', 'D16'],
    61: ['25', 'D18'],
    60: ['20', 'D20'],
    59: ['19', 'D20'],
    58: ['18', 'D20'],
    57: ['17', 'D20'],
    56: ['16', 'D20'],
    55: ['15', 'D20'],
    54: ['14', 'D20'],
    53: ['13', 'D20'],
    52: ['20', 'D16'],
    51: ['19', 'D16'],
    50: ['Bull'],
    49: ['17', 'D16'],
    48: ['16', 'D16'],
    47: ['15', 'D16'],
    46: ['14', 'D16'],
    45: ['13', 'D16'],
    44: ['12', 'D16'],
    43: ['11', 'D16'],
    42: ['10', 'D16'],
    41: ['9', 'D16'],
    39: ['7', 'D16'],
    37: ['5', 'D16'],
    35: ['3', 'D16'],
    33: ['1', 'D16'],
    31: ['15', 'D8'],
    29: ['13', 'D8'],
    27: ['11', 'D8'],
    25: ['9', 'D8'],
    23: ['7', 'D8'],
    21: ['5', 'D8'],
    19: ['3', 'D8'],
    17: ['1', 'D8'],
    15: ['7', 'D4'],
    13: ['5', 'D4'],
    11: ['3', 'D4'],
    9: ['1', 'D4'],
    7: ['3', 'D2'],
    5: ['1', 'D2'],
    3: ['1', 'D1']
  };

  // Preferred finishing doubles in priority order
  var DOUBLE_FINISH_ORDER = [
    40, 32, 36, 24, 16, 20, 50, 38, 34, 28, 30, 26, 22, 18, 14, 12, 10, 8, 6, 4, 2
  ];

  // Build lists for algorithmic fallback
  var ALL_SCORES = [];
  var SINGLE_SCORES = [];
  var DOUBLE_SCORES = [];
  var i;

  // Singles 20..1, then 25
  for (i = 20; i >= 1; i--) {
    SINGLE_SCORES.push({ label: String(i), value: i, rank: 1 });
    ALL_SCORES.push({ label: String(i), value: i, rank: 1 });
  }
  SINGLE_SCORES.push({ label: '25', value: 25, rank: 2 });
  ALL_SCORES.push({ label: '25', value: 25, rank: 2 });

  // Doubles D20..D1, Bull
  for (i = 20; i >= 1; i--) {
    DOUBLE_SCORES.push({ label: 'D' + i, value: i * 2, rank: 3 });
    ALL_SCORES.push({ label: 'D' + i, value: i * 2, rank: 3 });
  }
  DOUBLE_SCORES.push({ label: 'Bull', value: 50, rank: 4 });
  ALL_SCORES.push({ label: 'Bull', value: 50, rank: 4 });

  // Triples T20..T1
  for (i = 20; i >= 1; i--) {
    ALL_SCORES.push({ label: 'T' + i, value: i * 3, rank: 5 });
  }

  // Value lookup for single-dart finishes in Single Out
  var SINGLE_FINISH_MAP = {};
  for (i = 0; i < ALL_SCORES.length; i++) {
    var sc = ALL_SCORES[i];
    if (!SINGLE_FINISH_MAP[sc.value] || sc.rank < SINGLE_FINISH_MAP[sc.value].rank) {
      SINGLE_FINISH_MAP[sc.value] = sc;
    }
  }

  function doubleLabel(value) {
    if (value === 50) {
      return 'Bull';
    }
    return 'D' + (value / 2);
  }

  function formatResult(darts) {
    return {
      darts: darts,
      text: darts.join(' · '),
      reachable: true
    };
  }

  function getOneDartDouble(score) {
    if (score === 50) {
      return ['Bull'];
    }
    if (score >= 2 && score <= 40 && score % 2 === 0) {
      return ['D' + (score / 2)];
    }
    return null;
  }

  function findDoubleTwoDart(score) {
    var dIdx, aIdx, dVal, rem, s;
    for (dIdx = 0; dIdx < DOUBLE_FINISH_ORDER.length; dIdx++) {
      dVal = DOUBLE_FINISH_ORDER[dIdx];
      rem = score - dVal;
      if (rem <= 0) {
        continue;
      }
      for (aIdx = 0; aIdx < ALL_SCORES.length; aIdx++) {
        s = ALL_SCORES[aIdx];
        if (s.value === rem) {
          return [s.label, doubleLabel(dVal)];
        }
      }
    }
    return null;
  }

  function findDoubleThreeDart(score) {
    var aIdx, s, two;
    // Prefer starting with Triples 20..1, then Bull, then 25, then Singles
    for (aIdx = ALL_SCORES.length - 1; aIdx >= 0; aIdx--) {
      s = ALL_SCORES[aIdx];
      if (s.value >= score - 1) {
        continue;
      }
      two = findDoubleTwoDart(score - s.value);
      if (two) {
        return [s.label, two[0], two[1]];
      }
    }
    return null;
  }

  function getDoubleCheckout(score, dartsLeft) {
    if (score < 2 || score > 170) {
      return null;
    }
    if (BOGEY_DOUBLE[score]) {
      return null;
    }
    var one = getOneDartDouble(score);
    if (one) {
      return formatResult(one);
    }
    if (dartsLeft <= 1) {
      return null;
    }
    if (PREFERRED_DOUBLE_2[score]) {
      return formatResult(PREFERRED_DOUBLE_2[score].slice());
    }
    var two = findDoubleTwoDart(score);
    if (two) {
      return formatResult(two);
    }
    if (dartsLeft === 2) {
      return null;
    }
    if (PREFERRED_DOUBLE_3[score]) {
      return formatResult(PREFERRED_DOUBLE_3[score].slice());
    }
    var three = findDoubleThreeDart(score);
    if (three) {
      return formatResult(three);
    }
    return null;
  }

  function getSingleCheckout(score, dartsLeft) {
    if (score < 1 || score > 180) {
      return null;
    }
    // 1 dart
    if (SINGLE_FINISH_MAP[score]) {
      return formatResult([SINGLE_FINISH_MAP[score].label]);
    }
    if (dartsLeft <= 1) {
      return null;
    }
    // 2 darts: try clean big singles first, then triples/doubles
    var preferredFirst = [];
    var k;
    for (k = 20; k >= 1; k--) {
      preferredFirst.push({ label: String(k), value: k });
    }
    for (k = 20; k >= 1; k--) {
      preferredFirst.push({ label: 'T' + k, value: k * 3 });
    }
    for (k = 20; k >= 1; k--) {
      preferredFirst.push({ label: 'D' + k, value: k * 2 });
    }
    preferredFirst.push({ label: 'Bull', value: 50 });
    preferredFirst.push({ label: '25', value: 25 });

    var i, s, rem, fin;
    for (i = 0; i < preferredFirst.length; i++) {
      s = preferredFirst[i];
      rem = score - s.value;
      if (rem >= 1 && SINGLE_FINISH_MAP[rem]) {
        return formatResult([s.label, SINGLE_FINISH_MAP[rem].label]);
      }
    }
    if (dartsLeft === 2) {
      return null;
    }
    // 3 darts: prefer T20, T19, T18...
    var startCandidates = [];
    for (k = 20; k >= 1; k--) {
      startCandidates.push({ label: 'T' + k, value: k * 3 });
    }
    startCandidates.push({ label: 'Bull', value: 50 });
    for (k = 20; k >= 1; k--) {
      startCandidates.push({ label: 'D' + k, value: k * 2 });
    }
    for (k = 20; k >= 1; k--) {
      startCandidates.push({ label: String(k), value: k });
    }
    startCandidates.push({ label: '25', value: 25 });

    var j, s1, s2;
    for (i = 0; i < startCandidates.length; i++) {
      s1 = startCandidates[i];
      if (s1.value >= score) {
        continue;
      }
      for (j = 0; j < startCandidates.length; j++) {
        s2 = startCandidates[j];
        rem = score - s1.value - s2.value;
        if (rem >= 1 && SINGLE_FINISH_MAP[rem]) {
          fin = SINGLE_FINISH_MAP[rem];
          return formatResult([s1.label, s2.label, fin.label]);
        }
      }
    }
    return null;
  }

  function getCheckout(score, dartsLeft, outMode) {
    var darts = typeof dartsLeft === 'number' ? dartsLeft : 3;
    if (darts < 1) {
      return null;
    }
    if (darts > 3) {
      darts = 3;
    }
    var mode = outMode === 'single' ? 'single' : 'double';
    if (mode === 'single') {
      return getSingleCheckout(score, darts);
    }
    return getDoubleCheckout(score, darts);
  }

  function isOneDartFinish(score, outMode) {
    if (outMode === 'single') {
      return Boolean(SINGLE_FINISH_MAP[score]);
    }
    return Boolean(getOneDartDouble(score));
  }

  function formatDartLabel(base, mult) {
    if (!base || base === 0 || mult === 0) {
      return 'MISS';
    }
    if (base === 25) {
      return mult === 2 ? 'Bull' : '25';
    }
    if (mult === 2) {
      return 'D' + base;
    }
    if (mult === 3) {
      return 'T' + base;
    }
    return String(base);
  }

  // ==================== SETUP SHOT ADVISOR (NON-FINISH) ====================
  var SETUP_DART_LIST = [];
  var SETUP_FAST_LIST = [];
  var SETUP_3_FIRST_LIST = [];

  function buildSetupDartLists() {
    var k;
    // All valid scoring darts (1..20, 25, D1..D20, Bull, T1..T20)
    for (k = 20; k >= 1; k--) {
      SETUP_DART_LIST.push({ label: String(k), value: k, base: k, mult: 1, penalty: 0 });
    }
    SETUP_DART_LIST.push({ label: '25', value: 25, base: 25, mult: 1, penalty: 6 });

    for (k = 20; k >= 1; k--) {
      SETUP_DART_LIST.push({ label: 'D' + k, value: k * 2, base: k, mult: 2, penalty: 22 });
    }
    SETUP_DART_LIST.push({ label: 'Bull', value: 50, base: 25, mult: 2, penalty: 28 });

    for (k = 20; k >= 1; k--) {
      var tPen = k >= 15 ? 24 : 30;
      SETUP_DART_LIST.push({ label: 'T' + k, value: k * 3, base: k, mult: 3, penalty: tPen });
    }

    // Fast list for 2-dart combinations (all Singles, 25, Bull, all Triples, key Doubles)
    for (k = 20; k >= 1; k--) {
      SETUP_FAST_LIST.push({ label: String(k), value: k, base: k, mult: 1, penalty: 0 });
    }
    SETUP_FAST_LIST.push({ label: '25', value: 25, base: 25, mult: 1, penalty: 6 });
    SETUP_FAST_LIST.push({ label: 'Bull', value: 50, base: 25, mult: 2, penalty: 28 });
    for (k = 20; k >= 1; k--) {
      SETUP_FAST_LIST.push({ label: 'T' + k, value: k * 3, base: k, mult: 3, penalty: k >= 15 ? 24 : 30 });
    }
    var keyDoubles = [20, 19, 18, 17, 16, 15, 12, 10, 8, 4];
    for (k = 0; k < keyDoubles.length; k++) {
      var dv = keyDoubles[k];
      SETUP_FAST_LIST.push({ label: 'D' + dv, value: dv * 2, base: dv, mult: 2, penalty: 22 });
    }

    // First-dart list for 3-dart setup searches (fast, natural darts)
    for (k = 20; k >= 15; k--) {
      SETUP_3_FIRST_LIST.push({ label: 'T' + k, value: k * 3, base: k, mult: 3, penalty: 24 });
    }
    SETUP_3_FIRST_LIST.push({ label: 'Bull', value: 50, base: 25, mult: 2, penalty: 28 });
    SETUP_3_FIRST_LIST.push({ label: '25', value: 25, base: 25, mult: 1, penalty: 6 });
    for (k = 20; k >= 1; k--) {
      SETUP_3_FIRST_LIST.push({ label: String(k), value: k, base: k, mult: 1, penalty: 0 });
    }
  }
  buildSetupDartLists();

  function scoreDoubleOutLeave(leave) {
    if (leave < 2) {
      return -10000;
    }
    if (leave === 32) return 1000; // D16
    if (leave === 40) return 990;  // D20
    if (leave === 36) return 950;  // D18
    if (leave === 24) return 940;  // D12
    if (leave === 16) return 935;  // D8
    if (leave === 20) return 920;  // D10
    if (leave === 8) return 900;   // D4
    if (leave === 50) return 840;  // Bull
    if (leave === 2) return 780;   // D1
    if (leave >= 4 && leave <= 38 && leave % 2 === 0) {
      return 850 + Math.round((leave / 38) * 35);
    }
    if (leave >= 41 && leave <= 60) {
      return 760 - (leave - 40);
    }
    if (leave >= 61 && leave <= 100) {
      return 690 - (leave - 60);
    }
    if (leave === 101 || leave === 104 || leave === 107 || leave === 110) {
      return 620;
    }
    if (BOGEY_DOUBLE[leave]) {
      return 50;
    }
    if (leave >= 102 && leave <= 170) {
      return 560 - (leave - 100);
    }
    return 300 - (leave - 170);
  }

  function scoreSingleOutLeave(leave) {
    if (leave < 1) {
      return -10000;
    }
    if (leave === 20) return 1000;
    if (leave === 16) return 990;
    if (leave === 18) return 985;
    if (leave === 12) return 980;
    if (leave === 10) return 975;
    if (leave >= 1 && leave <= 20) {
      return 940 + leave;
    }
    if (leave === 25 || leave === 40 || leave === 50 || leave === 60) {
      return 900;
    }
    if (leave <= 60) {
      return 850 - Math.floor(leave / 4);
    }
    if (leave <= 120) {
      return 740 - (leave - 60);
    }
    if (BOGEY_SINGLE[leave]) {
      return 50;
    }
    if (leave <= 180) {
      return 600 - (leave - 120);
    }
    return 300 - (leave - 180);
  }

  function scoreLeave(leave, outMode) {
    if (outMode === 'single') {
      return scoreSingleOutLeave(leave);
    }
    return scoreDoubleOutLeave(leave);
  }

  function getLeaveDoubleLabel(leave, outMode) {
    if (outMode === 'double') {
      if (leave === 50) return 'Bull';
      if (leave >= 2 && leave <= 40 && leave % 2 === 0) {
        return 'D' + (leave / 2);
      }
    }
    return null;
  }

  function evaluateOneDartSetup(score, d, outMode) {
    var leave = score - d.value;
    var minLeave = outMode === 'single' ? 1 : 2;
    if (leave < minLeave) {
      return -999999;
    }
    var val = scoreLeave(leave, outMode) - d.penalty;
    // Single-miss safety bonus for Triple setups in Double Out
    if (outMode === 'double' && d.mult === 3) {
      var missLeave = score - d.base;
      if (missLeave >= 41 && missLeave <= 60) {
        val += 15;
      } else if (missLeave >= 2 && missLeave <= 40 && missLeave % 2 === 0) {
        val += 18;
      }
    }
    return val;
  }

  function findBestOneDartSetup(score, outMode) {
    var best = null;
    var bestVal = -999999;
    var i, d, val;
    for (i = 0; i < SETUP_DART_LIST.length; i++) {
      d = SETUP_DART_LIST[i];
      val = evaluateOneDartSetup(score, d, outMode);
      if (val > bestVal) {
        bestVal = val;
        best = {
          darts: [d.label],
          leave: score - d.value,
          val: val
        };
      }
    }
    return best;
  }

  function findBestTwoDartSetup(score, outMode) {
    var minLeave = outMode === 'single' ? 1 : 2;
    var best = null;
    var bestVal = -999999;
    var i, j, d1, d2, rem, val;
    for (i = 0; i < SETUP_FAST_LIST.length; i++) {
      d1 = SETUP_FAST_LIST[i];
      if (score - d1.value < minLeave + 1) {
        continue;
      }
      for (j = i; j < SETUP_FAST_LIST.length; j++) {
        d2 = SETUP_FAST_LIST[j];
        rem = score - d1.value - d2.value;
        if (rem < minLeave) {
          continue;
        }
        val = scoreLeave(rem, outMode) - d1.penalty - d2.penalty;
        if (d1.label === d2.label) {
          val += 4;
        }
        if (val > bestVal) {
          bestVal = val;
          // Order highest scoring dart first for readability
          var ordered = d1.value >= d2.value ? [d1.label, d2.label] : [d2.label, d1.label];
          best = {
            darts: ordered,
            leave: rem,
            val: val
          };
        }
      }
    }
    return best;
  }

  function findBestThreeDartSetup(score, outMode) {
    var minLeave = outMode === 'single' ? 1 : 2;
    var best = null;
    var bestVal = -999999;
    var i, d1, remAfter1, two, val;
    for (i = 0; i < SETUP_3_FIRST_LIST.length; i++) {
      d1 = SETUP_3_FIRST_LIST[i];
      remAfter1 = score - d1.value;
      if (remAfter1 < minLeave + 2) {
        continue;
      }
      two = findBestTwoDartSetup(remAfter1, outMode);
      if (!two) {
        continue;
      }
      val = two.val - d1.penalty;
      if (val > bestVal) {
        bestVal = val;
        best = {
          darts: [d1.label, two.darts[0], two.darts[1]],
          leave: two.leave,
          val: val
        };
      }
    }
    return best;
  }

  function getSetup(score, dartsLeft, outMode) {
    var mode = outMode === 'single' ? 'single' : 'double';
    var minScore = mode === 'single' ? 1 : 2;
    var darts = typeof dartsLeft === 'number' ? dartsLeft : 3;
    if (darts < 1) {
      return null;
    }
    if (darts > 3) {
      darts = 3;
    }
    if (score < minScore || score > 230) {
      return null;
    }
    // Only suggest setup when NO checkout is available with remaining darts
    if (getCheckout(score, darts, mode)) {
      return null;
    }

    var best = null;
    if (darts === 1) {
      best = findBestOneDartSetup(score, mode);
    } else if (darts === 2) {
      best = findBestTwoDartSetup(score, mode);
      var oneFallback = findBestOneDartSetup(score, mode);
      if (oneFallback && (!best || oneFallback.val > best.val)) {
        best = oneFallback;
      }
    } else {
      best = findBestThreeDartSetup(score, mode);
    }

    if (!best) {
      return null;
    }

    return {
      darts: best.darts,
      text: best.darts.join(' · '),
      leave: best.leave,
      leaveDouble: getLeaveDoubleLabel(best.leave, mode),
      isSetup: true
    };
  }

  return {
    getCheckout: getCheckout,
    getSetup: getSetup,
    isOneDartFinish: isOneDartFinish,
    formatDartLabel: formatDartLabel,
    BOGEY_DOUBLE: BOGEY_DOUBLE,
    BOGEY_SINGLE: BOGEY_SINGLE
  };
}));
