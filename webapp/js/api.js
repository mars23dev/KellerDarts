/*
 * KellerDarts - API Client (Strict ES5, Legacy Browser Safe)
 * Supports:
 *  1) Native Android bridge (window.KellerNativeBridge) for server-less local play
 *  2) XMLHttpRequest to LAN/loopback server
 *  3) Graceful localStorage fallback
 */
(function (root) {
  'use strict';

  var LS_DATA_KEY = 'kellerdarts_data_v1';
  var LS_ACTIVE_KEY = 'kellerdarts_active_game_v1';

  var state = {
    online: false,
    serverInfo: null,
    listeners: []
  };

  function hasNativeBridge() {
    return typeof root.KellerNativeBridge === 'object' && root.KellerNativeBridge !== null;
  }

  function setOnline(isOnline, info) {
    state.online = isOnline;
    if (info) {
      state.serverInfo = info;
    }
    var i;
    for (i = 0; i < state.listeners.length; i++) {
      state.listeners[i](state.online, state.serverInfo);
    }
  }

  function onStatusChange(fn) {
    state.listeners.push(fn);
  }

  function addCacheBust(url) {
    var sep = url.indexOf('?') === -1 ? '?' : '&';
    return url + sep + '_t=' + Date.now();
  }

  function request(method, url, body, callback) {
    var xhr = new XMLHttpRequest();
    var targetUrl = method === 'GET' ? addCacheBust(url) : url;
    xhr.open(method, targetUrl, true);
    xhr.timeout = 6000;
    if (body !== null && body !== undefined) {
      xhr.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) {
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        setOnline(true);
        var parsed = null;
        if (xhr.responseText) {
          try {
            parsed = JSON.parse(xhr.responseText);
          } catch (e) {
            parsed = null;
          }
        }
        callback(null, parsed, xhr.status);
      } else {
        if (xhr.status === 0) {
          setOnline(false);
        }
        var errMsg = 'HTTP ' + xhr.status;
        if (xhr.responseText) {
          try {
            var errObj = JSON.parse(xhr.responseText);
            if (errObj && errObj.error) {
              errMsg = errObj.error;
            }
          } catch (e2) {
            errMsg = xhr.responseText;
          }
        }
        callback(new Error(errMsg), null, xhr.status);
      }
    };
    xhr.onerror = function () {
      setOnline(false);
      callback(new Error('Network error'), null, 0);
    };
    xhr.ontimeout = function () {
      setOnline(false);
      callback(new Error('Request timeout'), null, 0);
    };
    try {
      xhr.send(body !== null && body !== undefined ? JSON.stringify(body) : null);
    } catch (e3) {
      setOnline(false);
      callback(e3, null, 0);
    }
  }

  function readLocal(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (raw) {
        return JSON.parse(raw);
      }
    } catch (e) {
      // ignore storage errors
    }
    return fallback;
  }

  function writeLocal(key, val) {
    try {
      if (val === null || val === undefined) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, JSON.stringify(val));
      }
    } catch (e) {
      // ignore storage errors
    }
  }

  function callNative(fnName, argJson, callback) {
    try {
      var raw = argJson !== null ? root.KellerNativeBridge[fnName](argJson) : root.KellerNativeBridge[fnName]();
      var parsed = raw ? JSON.parse(raw) : null;
      setOnline(true);
      if (callback) {
        callback(null, parsed);
      }
    } catch (e) {
      if (callback) {
        callback(e, null);
      }
    }
  }

  function checkHealth(callback) {
    if (hasNativeBridge()) {
      var info = { ok: true, app: 'KellerDarts', hostType: 'Local Device' };
      setOnline(true, info);
      if (callback) {
        callback(null, info);
      }
      return;
    }
    request('GET', '/api/health', null, function (err, res) {
      if (!err && res) {
        setOnline(true, res);
      }
      if (callback) {
        callback(err, res);
      }
    });
  }

  function getData(callback) {
    if (hasNativeBridge()) {
      callNative('getData', null, function (err, data) {
        if (!err && data) {
          callback(null, data, 'native');
        } else {
          callback(null, { version: 1, players: [], matches: [] }, 'local');
        }
      });
      return;
    }
    request('GET', '/api/data', null, function (err, data) {
      if (!err && data) {
        writeLocal(LS_DATA_KEY, data);
        callback(null, data, 'server');
      } else {
        var cached = readLocal(LS_DATA_KEY, { version: 1, players: [], matches: [] });
        callback(null, cached, 'local');
      }
    });
  }

  function putData(data, callback) {
    if (hasNativeBridge()) {
      callNative('putData', JSON.stringify(data), function (err, res) {
        if (callback) {
          callback(err, res || data);
        }
      });
      return;
    }
    writeLocal(LS_DATA_KEY, data);
    request('PUT', '/api/data', data, function (err, res) {
      if (callback) {
        callback(err, res || data);
      }
    });
  }

  function createPlayer(player, callback) {
    if (hasNativeBridge()) {
      callNative('createPlayer', JSON.stringify(player), function (err, created) {
        if (!err && created && created.id) {
          callback(null, created);
        } else {
          callback(err || new Error('Could not create player'), null);
        }
      });
      return;
    }
    request('POST', '/api/players', player, function (err, created) {
      if (!err && created) {
        callback(null, created);
      } else {
        callback(err, null);
      }
    });
  }

  function updatePlayer(id, patch, callback) {
    if (hasNativeBridge()) {
      callNative('updatePlayer', JSON.stringify({ id: id, patch: patch }), function (err, updated) {
        if (callback) {
          callback(err, updated);
        }
      });
      return;
    }
    request('PUT', '/api/players/' + encodeURIComponent(id), patch, function (err, updated) {
      callback(err, updated);
    });
  }

  function deletePlayer(id, callback) {
    if (hasNativeBridge()) {
      callNative('deletePlayer', String(id), function (err, res) {
        if (callback) {
          callback(err, res);
        }
      });
      return;
    }
    request('DELETE', '/api/players/' + encodeURIComponent(id), null, function (err, res) {
      callback(err, res);
    });
  }

  function saveMatch(matchRecord, updatedPlayers, callback) {
    if (hasNativeBridge()) {
      callNative('saveMatch', JSON.stringify({
        match: matchRecord,
        updatedPlayers: updatedPlayers
      }), function (err, res) {
        if (callback) {
          callback(err, res);
        }
      });
      return;
    }
    request('POST', '/api/matches', {
      match: matchRecord,
      updatedPlayers: updatedPlayers
    }, function (err, res) {
      if (!err && res) {
        writeLocal(LS_DATA_KEY, res);
      }
      if (callback) {
        callback(err, res);
      }
    });
  }

  function getActiveGame(callback) {
    if (hasNativeBridge()) {
      callNative('getActiveGame', null, function (err, res) {
        if (!err) {
          callback(null, res && res.game ? res.game : null);
        } else {
          callback(null, null);
        }
      });
      return;
    }
    request('GET', '/api/active-game', null, function (err, res) {
      if (!err) {
        var game = res && res.game ? res.game : null;
        writeLocal(LS_ACTIVE_KEY, game);
        callback(null, game);
      } else {
        callback(null, readLocal(LS_ACTIVE_KEY, null));
      }
    });
  }

  function saveActiveGame(game, callback) {
    if (hasNativeBridge()) {
      callNative('saveActiveGame', JSON.stringify({ game: game || null }), function (err, res) {
        if (callback) {
          callback(err, res);
        }
      });
      return;
    }
    writeLocal(LS_ACTIVE_KEY, game);
    request('PUT', '/api/active-game', { game: game || null }, function (err, res) {
      if (callback) {
        callback(err, res);
      }
    });
  }

  root.DartsAPI = {
    isOnline: function () { return state.online; },
    isNative: hasNativeBridge,
    getServerInfo: function () { return state.serverInfo; },
    onStatusChange: onStatusChange,
    checkHealth: checkHealth,
    getData: getData,
    putData: putData,
    createPlayer: createPlayer,
    updatePlayer: updatePlayer,
    deletePlayer: deletePlayer,
    saveMatch: saveMatch,
    getActiveGame: getActiveGame,
    saveActiveGame: saveActiveGame,
    saveLocalData: function (data) { writeLocal(LS_DATA_KEY, data); }
  };
}(window));
