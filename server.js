// TCG Battle Arena - WebSocket game server + static file server
const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');
const http = require('http');
const fs = require('fs');
const path = require('path');
const CARDS = JSON.parse(fs.readFileSync(path.join(__dirname, 'cards.json'), 'utf8'));

const WS_PORT = 8080;
const HTTP_PORT = 3000;
const START_HP = 20;
const MAX_MANA = 10;
const START_HAND = 5;
const FORFEIT_GRACE_MS = 30000; // window to reconnect after disconnect

// Class hero powers, selectable in the lobby before a match
const HERO_POWERS = {
  mage:    { name: 'Fireblast',   desc: 'Deal 3 damage to the enemy hero',        action: 'damage', amount: 3, cost: 2 },
  priest:  { name: 'Restoration', desc: 'Restore 3 health to your hero',          action: 'heal',   amount: 3, cost: 2 },
  scholar: { name: 'Insight',     desc: 'Draw a card',                             action: 'draw',   amount: 1, cost: 2 }
};
const BOT_CLASSES = ['mage', 'priest', 'scholar'];
function sanitizeClass(c){ return HERO_POWERS[c] ? c : 'mage'; }

const wss = new WebSocket.Server({ port: WS_PORT });
console.log(`WebSocket server listening on ws://localhost:${WS_PORT}`);

const rooms = new Map();        // roomId -> room
const decks = new Map();        // playerId -> [savedDeck]
const matchLogs = [];           // in-memory match history (also persisted)
const matchQueue = [];          // players waiting for matchmaking

// ---------- lightweight persistence (JSON files in /data) ----------
const DATA_DIR = path.join(__dirname, 'data');
function loadJson(file, fallback){
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')); }
  catch { return fallback; }
}
function saveJson(file, data){
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2));
  } catch (e) { /* non-fatal */ }
}
const persistedLogs = loadJson('match_logs.json', []);
if (Array.isArray(persistedLogs)) matchLogs.push(...persistedLogs);
const persistedDecks = loadJson('decks.json', {});
for (const [id, list] of Object.entries(persistedDecks)){
  if (Array.isArray(list)) decks.set(id, list);
}

function send(ws, type, payload){
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify({ type, payload }));
}

// ---------- helpers ----------
function createPlayer(playerId, name, isBot = false, heroClass = 'mage'){
  return {
    id: playerId, name, isBot, heroClass: sanitizeClass(heroClass),
    hand: [], battle: [], deck: [],
    mana: 0, maxMana: 0, heroHealth: START_HP,
    heroPowerUsed: false, ws: null
  };
}

// hand is only revealed to its owner; opponents get a hidden placeholder array
function playerState(p, viewerId){
  const isOwner = p.id === viewerId;
  return {
    id: p.id, name: p.name, isBot: !!p.isBot, heroClass: p.heroClass,
    hand: isOwner ? p.hand : Array.from({ length: p.hand.length }, () => ({ hidden: true })),
    battle: p.battle,
    mana: p.mana, maxMana: p.maxMana,
    heroHealth: p.heroHealth, heroPowerUsed: p.heroPowerUsed,
    deckCount: p.deck.length
  };
}

function buildRoomState(room, viewerId){
  return {
    players: room.players.map(p => playerState(p, viewerId)),
    activePlayer: room.state.activePlayer,
    turn: room.state.turn
  };
}

function drawDeck(){
  const d = [];
  for (let i = 0; i < 20; i++){
    const base = CARDS[Math.floor(Math.random() * CARDS.length)];
    d.push({ ...base, uid: uuidv4() });
  }
  return d;
}

function drawCard(player){
  return player.deck.pop() || null;
}

function findRoomByPlayerId(playerId){
  for (const room of rooms.values()){
    if (room.players.some(p => p.id === playerId)) return room;
  }
  return null;
}

function findPlayer(room, playerId){
  return room.players.find(p => p.id === playerId);
}

function opponentOf(room, playerId){
  return room.players.find(p => p.id !== playerId);
}

function addMatchLog(roomId, message){
  matchLogs.push({ roomId, message, createdAt: new Date().toISOString() });
  if (matchLogs.length > 200) matchLogs.splice(0, matchLogs.length - 200);
}

// ---------- WebSocket connection ----------
wss.on('connection', (ws) => {
  const playerId = uuidv4();
  ws.playerId = playerId;
  send(ws, 'welcome', { playerId });

  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg);
      handle(ws, data);
    } catch (e) {
      send(ws, 'error', { message: 'Invalid JSON' });
    }
  });

  ws.on('close', () => { removePlayerSocket(ws); });
});

function handle(ws, msg){
  const playerId = ws.playerId;
  switch (msg.type){
    case 'identify':         return onIdentify(ws, msg.payload);
    case 'createRoom':       return createRoom(ws, playerId, msg.payload);
    case 'joinRoom':         return joinRoom(ws, playerId, msg.payload);
    case 'findMatch':        return findMatch(ws, playerId, msg.payload);
    case 'cancelMatchmaking': return cancelMatchmaking(ws, playerId);
    case 'startBotGame':     return startBotGame(ws, playerId, msg.payload);
    case 'endTurn':          return onEndTurn(playerId);
    case 'useHeroPower':     return onUseHeroPower(playerId);
    case 'playCard':         return onPlayCard(playerId, msg.payload);
    case 'attack':           return onAttack(playerId, msg.payload);
    case 'reconnect':        return onReconnect(ws, playerId, msg.payload);
    case 'saveDeck':         return onSaveDeck(playerId, msg.payload);
    case 'getDeck':          return onGetDeck(playerId);
    case 'getMatchLogs':     return onGetMatchLogs(playerId);
    default: send(ws, 'error', { message: 'Unknown message type' });
  }
}

// Rebind this socket to a previously-saved playerId (page refresh / reconnect)
function onIdentify(ws, payload){
  const storedId = payload && typeof payload.playerId === 'string' ? payload.playerId : null;
  if (!storedId) return send(ws, 'error', { message: 'Invalid playerId' });

  // If another live socket already holds this id, it is a stale tab — release it
  for (const client of wss.clients){
    if (client !== ws && client.playerId === storedId && client.readyState === WebSocket.OPEN){
      removePlayerSocket(client);
      client.playerId = null;
    }
  }

  ws.playerId = storedId;
  send(ws, 'identified', { playerId: storedId });

  const room = findRoomByPlayerId(storedId);
  if (room){
    const player = findPlayer(room, storedId);
    if (player){
      player.ws = ws;
      clearTimeout(room.forfeitTimer);
      send(ws, 'reconnected', { roomId: room.id, state: buildRoomState(room, storedId) });
      broadcastRoom(room);
    }
  }
}

// ---------- lobby ----------
function createRoom(ws, playerId, payload){
  const roomId = Math.random().toString(36).slice(2, 8);
  const room = { id: roomId, players: [], state: createInitialState(), ended: false };
  rooms.set(roomId, room);
  send(ws, 'roomCreated', { roomId });
  broadcastRooms();
}

function joinRoom(ws, playerId, payload){
  const { roomId, name } = payload;
  const room = rooms.get(roomId);
  if (!room) return send(ws, 'error', { message: 'Room not found' });
  if (room.players.length >= 2) return send(ws, 'error', { message: 'Room is full' });

  const player = createPlayer(playerId, name || 'Player', false, payload?.heroClass);
  player.ws = ws;
  room.players.push(player);

  if (room.players.length === 2){
    startRoomGame(room);
  } else {
    send(ws, 'joined', { roomId, state: room.state });
  }
  broadcastRooms();
}

// ---------- matchmaking ----------
function findMatch(ws, playerId, payload){
  if (matchQueue.some(q => q.playerId === playerId)) return;
  matchQueue.push({ ws, playerId, name: payload?.name || 'Player', heroClass: payload?.heroClass });
  send(ws, 'matchmakingStarted', { position: matchQueue.length });
  tryStartMatch();
}

function cancelMatchmaking(ws, playerId){
  const idx = matchQueue.findIndex(q => q.playerId === playerId);
  if (idx !== -1) matchQueue.splice(idx, 1);
  send(ws, 'matchmakingCancelled', {});
}

function tryStartMatch(){
  while (matchQueue.length >= 2){
    const a = matchQueue.shift();
    const b = matchQueue.shift();
    // Drop stale sockets
    if (a.ws.readyState !== WebSocket.OPEN || b.ws.readyState !== WebSocket.OPEN){
      matchQueue.unshift(...[a, b].filter(q => q.ws.readyState === WebSocket.OPEN));
      break;
    }
    const roomId = Math.random().toString(36).slice(2, 8);
    const room = { id: roomId, players: [], state: createInitialState(), ended: false };
    const pa = createPlayer(a.playerId, a.name, false, a.heroClass); pa.ws = a.ws;
    const pb = createPlayer(b.playerId, b.name, false, b.heroClass); pb.ws = b.ws;
    room.players.push(pa, pb);
    rooms.set(roomId, room);
    startRoomGame(room);
    broadcastRooms();
  }
}

// ---------- bot game ----------
function startBotGame(ws, playerId, payload){
  const roomId = Math.random().toString(36).slice(2, 8);
  const room = { id: roomId, players: [], state: createInitialState(), ended: false };
  const player = createPlayer(playerId, payload?.name || 'Player', false, payload?.heroClass);
  player.ws = ws;
  const bot = createPlayer(uuidv4(), 'Bot', true, BOT_CLASSES[Math.floor(Math.random() * BOT_CLASSES.length)]);
  room.players.push(player, bot);
  rooms.set(roomId, room);
  startRoomGame(room);
  return room;
}

// ---------- game start / turn flow ----------
function startRoomGame(room){
  room.players.forEach(p => {
    p.hand = [];
    p.battle = [];
    p.deck = drawDeck();
    p.mana = 0;
    p.maxMana = 0;
    p.heroHealth = START_HP;
    p.heroPowerUsed = false;
    for (let i = 0; i < START_HAND; i++){
      const card = drawCard(p);
      if (card) p.hand.push(card);
    }
  });

  // First player gets the coin (1 mana) on turn 1
  room.players[0].maxMana = 1;
  room.players[0].mana = 1;

  room.state = {
    players: room.players.map(p => playerState(p, p.id)),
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
  if (active.isBot) scheduleBotTurn(room, 1500);
}

function onEndTurn(playerId){
  const room = findRoomByPlayerId(playerId);
  if (!room) return;
  const player = findPlayer(room, playerId);
  if (!player) return;
  if (room.state.activePlayer !== playerId) return send(player.ws, 'error', { message: 'Not your turn' });
  if (room.ended) return;

  const idx = room.players.findIndex(p => p.id === playerId);
  const next = room.players[(idx + 1) % room.players.length];

  // New turn for `next`
  next.maxMana = Math.min(MAX_MANA, next.maxMana + 1);
  next.mana = next.maxMana;
  next.heroPowerUsed = false;
  next.battle.forEach(c => { c.canAttack = true; });
  const card = drawCard(next);
  if (card){
    next.hand.push(card);
    addMatchLog(room.id, `${next.name} drew a card`);
  }

  room.state.turn += 1;
  room.state.activePlayer = next.id;
  broadcastRoom(room);

  if (next.isBot) scheduleBotTurn(room, 1200);
}

// ---------- bot AI ----------
function scheduleBotTurn(room, delayMs){
  clearTimeout(room.botTimer);
  room.botTimer = setTimeout(() => botTakeTurn(room), delayMs);
}

function botTakeTurn(room){
  if (room.ended || !rooms.has(room.id)) return;
  const bot = findPlayer(room, room.state.activePlayer);
  if (!bot || !bot.isBot) return;
  const human = opponentOf(room, bot.id);

  // 1. Play spells: Firebolt to clear a low-health creature; Salve to heal
  const firebolt = bot.hand.find(c => c.name === 'Firebolt');
  if (firebolt && bot.mana >= firebolt.cost){
    const target = human.battle.find(c => c.health <= 2);
    if (target){
      onPlayCard(bot.id, { cardUid: firebolt.uid, targetId: target.uid });
    } else if (human.heroHealth <= 2){
      onPlayCard(bot.id, { cardUid: firebolt.uid, targetId: null });
    }
  }
  if (room.ended) return;
  const salve = bot.hand.find(c => c.name === 'Healing Salve');
  if (salve && bot.mana >= salve.cost && bot.heroHealth <= 12){
    onPlayCard(bot.id, { cardUid: salve.uid, targetId: null });
  }

  // 2. Play creatures (cheapest first, while affordable)
  if (!room.ended){
    const creatures = bot.hand
      .filter(c => c.type === 'creature' && c.cost <= bot.mana)
      .sort((a, b) => a.cost - b.cost);
    for (const card of creatures){
      if (room.ended) return;
      onPlayCard(bot.id, { cardUid: card.uid, targetId: null });
    }
  }

  // 3. Attack: taunt creatures first, then face
  if (!room.ended){
    for (const creature of [...bot.battle]){
      if (room.ended) return;
      if (creature.canAttack === false) continue;
      const taunts = human.battle.filter(c => c.taunt);
      if (taunts.length){
        onAttack(bot.id, { creatureUid: creature.uid, targetId: taunts[0].uid });
      } else {
        onAttack(bot.id, { creatureUid: creature.uid, targetId: null });
      }
    }
  }

  // 4. Hero power if mana allows (class-appropriate)
  const power = HERO_POWERS[bot.heroClass] || HERO_POWERS.mage;
  if (!room.ended && bot.mana >= power.cost && !bot.heroPowerUsed){
    const worthIt = power.action === 'damage' ? human.heroHealth > 0
      : power.action === 'heal' ? bot.heroHealth <= 14
      : bot.hand.length < 8;
    if (worthIt) onUseHeroPower(bot.id);
  }

  // 5. End turn
  if (!room.ended) onEndTurn(bot.id);
}

// ---------- actions ----------
function onUseHeroPower(playerId){
  const room = findRoomByPlayerId(playerId);
  if (!room) return;
  const player = findPlayer(room, playerId);
  if (room.state.activePlayer !== playerId) return send(player.ws, 'error', { message: 'Not your turn' });

  const power = HERO_POWERS[player.heroClass] || HERO_POWERS.mage;
  if (player.heroPowerUsed) return send(player.ws, 'error', { message: 'Hero power already used this turn' });
  if (player.mana < power.cost) return send(player.ws, 'error', { message: 'Not enough mana' });

  player.mana -= power.cost;
  player.heroPowerUsed = true;
  const opponent = opponentOf(room, playerId);

  if (power.action === 'heal'){
    const healed = Math.min(START_HP, player.heroHealth + power.amount) - player.heroHealth;
    player.heroHealth += healed;
    addMatchLog(room.id, `${player.name} used ${power.name} (+${healed} HP)`);
  } else if (power.action === 'draw'){
    const card = drawCard(player);
    if (card) player.hand.push(card);
    addMatchLog(room.id, `${player.name} used ${power.name}${card ? ' (drew a card)' : ' (deck empty)'}`);
  } else {
    opponent.heroHealth -= power.amount;
    addMatchLog(room.id, `${player.name} used ${power.name} on ${opponent.name} (${power.amount} damage)`);
  }

  if (opponent.heroHealth <= 0){
    broadcastRoom(room); // let the lethal 0-HP state render before the death beat
    return endGame(room, player, opponent, 'Hero Power');
  }
  broadcastRoom(room);
}

function onPlayCard(playerId, payload){
  const room = findRoomByPlayerId(playerId);
  if (!room) return;
  const player = findPlayer(room, playerId);
  if (room.state.activePlayer !== playerId) return send(player.ws, 'error', { message: 'Not your turn' });

  const card = player.hand.find(c => c.uid === payload?.cardUid);
  if (!card) return send(player.ws, 'error', { message: 'Card not found' });

  const cost = card.cost || 0;
  if (player.mana < cost) return send(player.ws, 'error', { message: 'Not enough mana' });

  const opponent = opponentOf(room, playerId);

  // Validate spell targets BEFORE spending mana / consuming the card
  let spellTarget = null;
  if (card.type === 'spell' && card.name === 'Firebolt' && payload?.targetId){
    spellTarget = opponent.battle.find(c => c.uid === payload.targetId);
    if (!spellTarget) return send(player.ws, 'error', { message: 'Invalid spell target' });
  }

  player.mana -= cost;
  player.hand = player.hand.filter(c => c.uid !== card.uid);

  if (card.type === 'spell'){
    if (card.name === 'Firebolt'){
      const damage = 3;
      if (spellTarget){
        spellTarget.health -= damage;
        addMatchLog(room.id, `${player.name} cast Firebolt on ${spellTarget.name}`);
        if (spellTarget.health <= 0) opponent.battle = opponent.battle.filter(c => c.uid !== spellTarget.uid);
      } else {
        opponent.heroHealth -= damage;
        addMatchLog(room.id, `${player.name} cast Firebolt on ${opponent.name}`);
      }
    } else if (card.name === 'Healing Salve'){
      player.heroHealth = Math.min(START_HP, player.heroHealth + 3);
      addMatchLog(room.id, `${player.name} used Healing Salve (+3 HP)`);
    }
  } else {
    const played = {
      ...card,
      canAttack: !!card.charge,
      maxHealth: card.health,
      taunt: !!card.taunt
    };
    player.battle.push(played);
    addMatchLog(room.id, `${player.name} played ${card.name}`);
  }

  if (opponent.heroHealth <= 0){
    broadcastRoom(room); // let the lethal 0-HP state render before the death beat
    return endGame(room, player, opponent, 'Spell');
  }
  broadcastRoom(room);
}

function onAttack(playerId, payload){
  const room = findRoomByPlayerId(playerId);
  if (!room) return;
  const player = findPlayer(room, playerId);
  if (room.state.activePlayer !== playerId) return send(player.ws, 'error', { message: 'Not your turn' });

  const creature = player.battle.find(c => c.uid === payload?.creatureUid);
  if (!creature) return send(player.ws, 'error', { message: 'Creature not found' });
  if (creature.canAttack === false) return send(player.ws, 'error', { message: 'This creature can\u2019t attack yet' });

  const opponent = opponentOf(room, playerId);
  const target = opponent.battle.find(c => c.uid === payload?.targetId);

  // Taunt: must attack taunt creatures before going face
  if (!target && opponent.battle.some(c => c.taunt)){
    return send(player.ws, 'error', { message: 'A Taunt creature must be attacked first' });
  }

  creature.canAttack = false;

  if (target){
    target.health -= creature.attack;
    creature.health -= target.attack;
    addMatchLog(room.id, `${player.name}'s ${creature.name} attacked ${target.name}`);
    if (target.health <= 0) opponent.battle = opponent.battle.filter(c => c.uid !== target.uid);
    if (creature.health <= 0) player.battle = player.battle.filter(c => c.uid !== creature.uid);
  } else {
    opponent.heroHealth -= creature.attack;
    addMatchLog(room.id, `${player.name}'s ${creature.name} attacked ${opponent.name}`);
  }

  if (opponent.heroHealth <= 0){
    broadcastRoom(room); // let the lethal 0-HP state render before the death beat
    return endGame(room, player, opponent, 'Attack');
  }
  broadcastRoom(room);
}

// ---------- reconnect ----------
function onReconnect(ws, playerId, payload){
  const room = rooms.get(payload?.roomId);
  if (!room) return send(ws, 'error', { message: 'Room not found' });
  const player = room.players.find(p => p.id === playerId);
  if (!player) return send(ws, 'error', { message: 'Player not found in room' });
  player.ws = ws;
  clearTimeout(room.forfeitTimer);
  send(ws, 'reconnected', { roomId: room.id, state: buildRoomState(room, playerId) });
  broadcastRoom(room);
}

// ---------- persistence endpoints ----------
function onSaveDeck(playerId, payload){
  const list = decks.get(playerId) || [];
  list.push({ deckName: payload?.deckName || 'Unnamed', cards: payload?.cards || [], savedAt: new Date().toISOString() });
  decks.set(playerId, list);
  saveJson('decks.json', Object.fromEntries(decks));
  const room = findRoomByPlayerId(playerId);
  const ws = room ? findPlayer(room, playerId).ws : null;
  send(ws, 'deckSaved', { deckName: payload?.deckName });
}

function onGetDeck(playerId){
  const room = findRoomByPlayerId(playerId);
  const ws = room ? findPlayer(room, playerId).ws : null;
  send(ws, 'deckList', { decks: decks.get(playerId) || [] });
}

function onGetMatchLogs(playerId){
  const room = findRoomByPlayerId(playerId);
  const ws = room ? findPlayer(room, playerId).ws : null;
  send(ws, 'matchLogs', { logs: matchLogs.slice(-20) });
}

// ---------- disconnect / forfeit ----------
function removePlayerSocket(ws){
  const room = findRoomByPlayerId(ws.playerId);
  if (!room || room.ended) return;
  const player = findPlayer(room, ws.playerId);
  if (!player) return;

  player.ws = null;
  const opponent = opponentOf(room, ws.playerId);
  if (opponent && opponent.ws) send(opponent.ws, 'opponentDisconnected', {});
  broadcastRoom(room);

  // Grace period, then forfeit to the surviving player (bot or human)
  clearTimeout(room.forfeitTimer);
  room.forfeitTimer = setTimeout(() => {
    if (room.ended || !rooms.has(room.id)) return;
    const p = findPlayer(room, ws.playerId);
    const opp = opponentOf(room, ws.playerId);
    if (p && !p.ws && opp && opp.ws){
      endGame(room, opp, p, 'Opponent disconnected');
    }
  }, FORFEIT_GRACE_MS);
}

// ---------- end game ----------
function endGame(room, winner, loser, reason){
  if (room.ended) return;
  room.ended = true;
  clearTimeout(room.botTimer);
  clearTimeout(room.forfeitTimer);
  room.players.forEach(p => {
    if (p.ws) send(p.ws, 'gameOver', { winner: winner.id, winnerName: winner.name, reason });
  });
  matchLogs.push({ roomId: room.id, winner: winner.name, loser: loser.name, reason, createdAt: new Date().toISOString() });
  saveJson('match_logs.json', matchLogs.slice(-50));
  rooms.delete(room.id);
  broadcastRooms();
}

// ---------- broadcast ----------
function broadcastRooms(){
  const list = Array.from(rooms.values()).map(r => ({
    id: r.id,
    playerCount: r.players.length,
    players: r.players.map(p => p.name),
    hasBot: r.players.some(p => p.isBot)
  }));
  wss.clients.forEach(c => send(c, 'rooms', { rooms: list }));
}

function broadcastRoom(room){
  if (room.ended) return;
  room.players.forEach(p => {
    if (p.ws) send(p.ws, 'state', { state: buildRoomState(room, p.id) });
  });
}

function createInitialState(){
  return { players: [], activePlayer: null, turn: 0 };
}

// ---------- static file server (README: port 3000) ----------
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

    if (!PUBLIC_FILES.has(pathname)){
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }

    const filePath = path.join(__dirname, pathname);
    fs.readFile(filePath, (err, data) => {
      if (err){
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
