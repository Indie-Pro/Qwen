// TCG Battle Arena - WebSocket Game Server

const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');
const http = require('http');
const fs = require('fs');
const path = require('path');

// Import modular components
const { START_HAND, FORFEIT_GRACE_MS, MAX_MATCH_LOGS, PERSISTED_LOGS_LIMIT } = require('../shared/constants');
const { createPlayer, drawDeck, drawCard, buildRoomState } = require('./gameState');
const { createRoom, findRoomByPlayerId, findPlayer, opponentOf, joinRoom, createBotGame } = require('./roomManager');
const { send, addMatchLog, endTurn, useHeroPower, playCard, attack } = require('./actions');
const { scheduleBotTurn, botTakeTurn } = require('./botAI');

const WS_PORT = 8080;
const HTTP_PORT = 3000;

const wss = new WebSocket.Server({ port: WS_PORT });
console.log(`WebSocket server listening on ws://localhost:${WS_PORT}`);

const rooms = new Map();        // roomId -> room
const decks = new Map();        // playerId -> [savedDeck]
const matchLogs = [];           // in-memory match history (also persisted)
const matchQueue = [];          // players waiting for matchmaking

// ---------- lightweight persistence (JSON files in /data) ----------
const DATA_DIR = path.join(__dirname, 'data');

function loadJson(file, fallback) {
  try { 
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')); 
  } catch { 
    return fallback; 
  }
}

function saveJson(file, data) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2));
  } catch (e) { /* non-fatal */ }
}

// Load persisted data
const persistedLogs = loadJson('match_logs.json', []);
if (Array.isArray(persistedLogs)) matchLogs.push(...persistedLogs);

const persistedDecks = loadJson('decks.json', {});
for (const [id, list] of Object.entries(persistedDecks)) {
  if (Array.isArray(list)) decks.set(id, list);
}

// ---------- broadcast helpers ----------
// Cache for room list broadcast to avoid redundant serialization
let cachedRoomList = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 100; // Cache valid for 100ms

function broadcastRooms() {
  const now = Date.now();
  
  // Return cached version if still valid (prevents redundant serialization during rapid updates)
  if (cachedRoomList && (now - cacheTimestamp) < CACHE_TTL_MS) {
    wss.clients.forEach(c => send(c, 'rooms', { rooms: cachedRoomList }));
    return;
  }
  
  // Build fresh room list
  const list = Array.from(rooms.values()).map(r => ({
    id: r.id,
    playerCount: r.players.length,
    players: r.players.map(p => p.name),
    hasBot: r.players.some(p => p.isBot)
  }));
  
  cachedRoomList = list;
  cacheTimestamp = now;
  
  wss.clients.forEach(c => send(c, 'rooms', { rooms: list }));
}

function broadcastRoom(room) {
  if (room.ended) return;
  room.players.forEach(p => {
    if (p.ws) send(p.ws, 'state', { state: buildRoomState(room, p.id) });
  });
}

// ---------- game lifecycle ----------
function startRoomGame(room) {
  room.players.forEach(p => {
    p.hand = [];
    p.battle = [];
    p.deck = drawDeck();
    p.mana = 0;
    p.maxMana = 0;
    p.heroHealth = 20; // START_HP
    p.heroPowerUsed = false;
    
    for (let i = 0; i < START_HAND; i++) {
      const card = drawCard(p);
      if (card) p.hand.push(card);
    }
  });

  // First player gets the coin (1 mana) on turn 1
  room.players[0].maxMana = 1;
  room.players[0].mana = 1;

  room.state = {
    players: room.players.map(p => buildRoomState(room, p.id)),
    activePlayer: room.players[0].id,
    turn: 1
  };

  room.players.forEach(p => {
    if (p.ws) send(p.ws, 'gameStart', {
      roomId: room.id,
      state: buildRoomState(room, p.id),
      isBotGame: room.players.some(x => x.isBot)
    });
  });

  broadcastRoom(room);
  broadcastRooms();

  // If a bot starts, let it think briefly before acting
  const active = room.players[0];
  if (active.isBot) {
    scheduleBotTurn(room, (r) => botTakeTurnHandler(r), 1500);
  }
}

// Wrapper to provide all dependencies to bot AI
function botTakeTurnHandler(room) {
  botTakeTurn(
    room, 
    rooms, 
    matchLogs, 
    broadcastRoom, 
    endGame, 
    playCard, 
    attack, 
    useHeroPower, 
    (rooms, matchLogs, broadcastRoom, playerId) => endTurn(rooms, matchLogs, broadcastRoom, playerId)
  );
}

function endGame(room, winner, loser, reason) {
  if (room.ended) return;
  room.ended = true;
  clearTimeout(room.botTimer);
  clearTimeout(room.forfeitTimer);
  
  room.players.forEach(p => {
    if (p.ws) send(p.ws, 'gameOver', { 
      winner: winner.id, 
      winnerName: winner.name, 
      reason 
    });
  });
  
  matchLogs.push({ 
    roomId: room.id, 
    winner: winner.name, 
    loser: loser.name, 
    reason, 
    createdAt: new Date().toISOString() 
  });
  
  // Trim in-memory logs to prevent memory bloat
  if (matchLogs.length > MAX_MATCH_LOGS) {
    matchLogs.splice(0, matchLogs.length - MAX_MATCH_LOGS);
  }
  
  // Persist only recent logs
  saveJson('match_logs.json', matchLogs.slice(-PERSISTED_LOGS_LIMIT));
  rooms.delete(room.id);
  broadcastRooms();
}

// ---------- lobby & matchmaking ----------
function handleCreateRoom(ws, playerId) {
  const roomId = Math.random().toString(36).slice(2, 8);
  const room = createRoom(roomId);
  rooms.set(roomId, room);
  send(ws, 'roomCreated', { roomId });
  broadcastRooms();
}

function handleJoinRoom(ws, playerId, payload) {
  const { roomId, name } = payload;
  const room = rooms.get(roomId);
  
  if (!room) {
    return send(ws, 'error', { message: 'Room not found' });
  }
  if (room.players.length >= 2) {
    return send(ws, 'error', { message: 'Room is full' });
  }

  const player = createPlayer(playerId, name || 'Player', false, payload?.heroClass);
  player.ws = ws;
  room.players.push(player);

  if (room.players.length === 2) {
    startRoomGame(room);
  } else {
    send(ws, 'joined', { roomId, state: room.state });
  }
  broadcastRooms();
}

function handleFindMatch(ws, playerId, payload) {
  if (matchQueue.some(q => q.playerId === playerId)) return;
  
  matchQueue.push({ 
    ws, 
    playerId, 
    name: payload?.name || 'Player', 
    heroClass: payload?.heroClass 
  });
  send(ws, 'matchmakingStarted', { position: matchQueue.length });
  tryStartMatch();
}

function handleCancelMatchmaking(ws, playerId) {
  const idx = matchQueue.findIndex(q => q.playerId === playerId);
  if (idx !== -1) matchQueue.splice(idx, 1);
  send(ws, 'matchmakingCancelled', {});
}

function tryStartMatch() {
  while (matchQueue.length >= 2) {
    const a = matchQueue.shift();
    const b = matchQueue.shift();
    
    // Drop stale sockets
    if (a.ws.readyState !== WebSocket.OPEN || b.ws.readyState !== WebSocket.OPEN) {
      matchQueue.unshift(...[a, b].filter(q => q.ws.readyState === WebSocket.OPEN));
      break;
    }
    
    const roomId = Math.random().toString(36).slice(2, 8);
    const room = createRoom(roomId);
    
    const pa = createPlayer(a.playerId, a.name, false, a.heroClass);
    pa.ws = a.ws;
    const pb = createPlayer(b.playerId, b.name, false, b.heroClass);
    pb.ws = b.ws;
    
    room.players.push(pa, pb);
    rooms.set(roomId, room);
    startRoomGame(room);
    broadcastRooms();
  }
}

function handleStartBotGame(ws, playerId, payload) {
  const roomId = Math.random().toString(36).slice(2, 8);
  const player = createPlayer(playerId, payload?.name || 'Player', false, payload?.heroClass);
  player.ws = ws;
  const room = createBotGame(roomId, player);
  rooms.set(roomId, room);
  startRoomGame(room);
  return room;
}

// ---------- reconnect handling ----------
function removePlayerSocket(ws) {
  const room = findRoomByPlayerId(rooms, ws.playerId);
  if (!room || room.ended) return;
  
  const player = findPlayer(room, ws.playerId);
  if (!player) return;

  player.ws = null;
  const opponent = opponentOf(room, ws.playerId);
  
  if (opponent && opponent.ws) {
    send(opponent.ws, 'opponentDisconnected', {});
  }
  broadcastRoom(room);

  // Grace period, then forfeit to the surviving player
  clearTimeout(room.forfeitTimer);
  room.forfeitTimer = setTimeout(() => {
    if (room.ended || !rooms.has(room.id)) return;
    
    const p = findPlayer(room, ws.playerId);
    const opp = opponentOf(room, ws.playerId);
    
    if (p && !p.ws && opp && opp.ws) {
      endGame(room, opp, p, 'Opponent disconnected');
    }
  }, FORFEIT_GRACE_MS);
}

function handleIdentify(ws, payload) {
  const storedId = payload && typeof payload.playerId === 'string' ? payload.playerId : null;
  if (!storedId) {
    return send(ws, 'error', { message: 'Invalid playerId' });
  }

  // If another live socket already holds this id, it is a stale tab — release it
  for (const client of wss.clients) {
    if (client !== ws && client.playerId === storedId && client.readyState === WebSocket.OPEN) {
      removePlayerSocket(client);
      client.playerId = null;
    }
  }

  ws.playerId = storedId;
  send(ws, 'identified', { playerId: storedId });

  const room = findRoomByPlayerId(rooms, storedId);
  if (room) {
    const player = findPlayer(room, storedId);
    if (player) {
      player.ws = ws;
      clearTimeout(room.forfeitTimer);
      send(ws, 'reconnected', { 
        roomId: room.id, 
        state: buildRoomState(room, storedId) 
      });
      broadcastRoom(room);
    }
  }
}

function handleReconnect(ws, playerId, payload) {
  const room = rooms.get(payload?.roomId);
  if (!room) {
    return send(ws, 'error', { message: 'Room not found' });
  }
  const player = room.players.find(p => p.id === playerId);
  if (!player) {
    return send(ws, 'error', { message: 'Player not found in room' });
  }
  player.ws = ws;
  clearTimeout(room.forfeitTimer);
  send(ws, 'reconnected', { roomId: room.id, state: buildRoomState(room, playerId) });
  broadcastRoom(room);
}

// ---------- persistence endpoints ----------
function handleSaveDeck(playerId, payload) {
  const list = decks.get(playerId) || [];
  list.push({ 
    deckName: payload?.deckName || 'Unnamed', 
    cards: payload?.cards || [], 
    savedAt: new Date().toISOString() 
  });
  decks.set(playerId, list);
  saveJson('decks.json', Object.fromEntries(decks));
  
  const room = findRoomByPlayerId(rooms, playerId);
  const ws = room ? findPlayer(room, playerId).ws : null;
  send(ws, 'deckSaved', { deckName: payload?.deckName });
}

function handleGetDeck(playerId) {
  const room = findRoomByPlayerId(rooms, playerId);
  const ws = room ? findPlayer(room, playerId).ws : null;
  send(ws, 'deckList', { decks: decks.get(playerId) || [] });
}

function handleGetMatchLogs(playerId) {
  const room = findRoomByPlayerId(rooms, playerId);
  const ws = room ? findPlayer(room, playerId).ws : null;
  // Return only recent logs for better performance
  send(ws, 'matchLogs', { logs: matchLogs.slice(-Math.min(20, matchLogs.length)) });
}

// ---------- WebSocket connection handler ----------
function handleMessage(ws, msg) {
  const playerId = ws.playerId;
  
  switch (msg.type) {
    case 'identify':
      return handleIdentify(ws, msg.payload);
    case 'createRoom':
      return handleCreateRoom(ws, playerId);
    case 'joinRoom':
      return handleJoinRoom(ws, playerId, msg.payload);
    case 'findMatch':
      return handleFindMatch(ws, playerId, msg.payload);
    case 'cancelMatchmaking':
      return handleCancelMatchmaking(ws, playerId);
    case 'startBotGame':
      return handleStartBotGame(ws, playerId, msg.payload);
    case 'endTurn':
      return endTurn(rooms, matchLogs, broadcastRoom, playerId);
    case 'useHeroPower':
      return useHeroPower(rooms, matchLogs, broadcastRoom, endGame, playerId);
    case 'playCard':
      return playCard(rooms, matchLogs, broadcastRoom, endGame, playerId, msg.payload);
    case 'attack':
      return attack(rooms, matchLogs, broadcastRoom, endGame, playerId, msg.payload);
    case 'reconnect':
      return handleReconnect(ws, playerId, msg.payload);
    case 'saveDeck':
      return handleSaveDeck(playerId, msg.payload);
    case 'getDeck':
      return handleGetDeck(playerId);
    case 'getMatchLogs':
      return handleGetMatchLogs(playerId);
    default:
      send(ws, 'error', { message: 'Unknown message type' });
  }
}

wss.on('connection', (ws) => {
  const playerId = uuidv4();
  ws.playerId = playerId;
  send(ws, 'welcome', { playerId });

  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg);
      handleMessage(ws, data);
    } catch (e) {
      send(ws, 'error', { message: 'Invalid JSON' });
    }
  });

  ws.on('close', () => { 
    removePlayerSocket(ws); 
  });
});

// ---------- static file server ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

// Only these public assets are served — never server.js, /data, etc.
const PUBLIC_FILES = new Set(['/index.html', '/client.js', '/style.css', '/cards.json']);

const httpServer = http.createServer((req, res) => {
  try {
    let pathname = decodeURIComponent((req.url || '/').split('?')[0]);
    if (pathname === '/') pathname = '/index.html';

    if (!PUBLIC_FILES.has(pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }

    const filePath = path.join(__dirname, '..', '..', pathname);
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) {
    // decodeURIComponent can throw on malformed input — never let it kill the process
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Bad request');
  }
});

httpServer.listen(HTTP_PORT, () => {
  console.log(`Static server listening on http://localhost:${HTTP_PORT}`);
});
