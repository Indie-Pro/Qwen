// Simple WebSocket server for TCG prototype
const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const cards = JSON.parse(fs.readFileSync('./cards.json','utf8'));

const wss = new WebSocket.Server({ port: 8080 });
console.log('WebSocket server listening on ws://localhost:8080');

const rooms = new Map();

function send(ws, type, payload){ ws.send(JSON.stringify({type,payload})); }

wss.on('connection', (ws)=>{
  const playerId = uuidv4();
  send(ws, 'welcome', { playerId });

  ws.on('message', (msg)=>{
    try{ const data = JSON.parse(msg); handle(ws, playerId, data); } catch(e){ send(ws,'error',{message:'Invalid JSON'}); }
  });
});

function handle(ws, playerId, msg){ switch(msg.type){
  case 'createRoom': return createRoom(ws, playerId, msg.payload);
  case 'joinRoom': return joinRoom(ws, playerId, msg.payload);
  case 'endTurn': return onEndTurn(playerId);
  default: send(ws,'error',{message:'Unknown message type'});
}
}

function createRoom(ws, playerId, payload){ const roomId = Math.random().toString(36).slice(2,8); const room = { id: roomId, players: [], state: createInitialState() }; rooms.set(roomId, room); send(ws,'roomCreated',{roomId}); broadcastRooms(); }
function joinRoom(ws, playerId, payload){ const { roomId, name } = payload; const room = rooms.get(roomId); if(!room) return send(ws,'error',{message:'Room not found'});
  const player = { id: playerId, name: name||'player', hand: [], battle: [], deck: drawDeck(), mana:0 };
  room.players.push(player);
  // deal starting hands
  for(let i=0;i<5;i++) player.hand.push(drawCard(player));

  // attach ws
  player.ws = ws;
  ws.on('close', ()=>{ room.players = room.players.filter(p=>p.id!==playerId); broadcastRoom(room); });

  if(room.players.length===2){ // start game
    room.state.players = room.players.map(p=>({ id:p.id, name:p.name, hand:p.hand, battle:p.battle, mana:p.mana }));
    room.state.activePlayer = room.players[0].id;
    room.state.turn = 1;
    // send joined to both
    room.players.forEach(p=> send(p.ws,'joined',{roomId, state:room.state}));
  } else {
    send(ws,'joined',{roomId, state:room.state});
  }
  broadcastRooms(); }

function broadcastRooms(){ const list = Array.from(rooms.values()).map(r=>({ id:r.id, players:r.players.map(p=>p.name) })); wss.clients.forEach(c=> send(c,'rooms',{rooms:list})); }
function broadcastRoom(room){ room.players.forEach(p=> send(p.ws,'state', room.state)); }

function createInitialState(){ return { players:[], activePlayer:null, turn:0 } }

function drawDeck(){ // simple random deck of 20
  const d = []; for(let i=0;i<20;i++) d.push(cards[Math.floor(Math.random()*cards.length)]); return d; }
function drawCard(player){ return player.deck.pop() || null; }

function onEndTurn(playerId){ // find room
  const room = Array.from(rooms.values()).find(r=>r.players.find(p=>p.id===playerId)); if(!room) return;
  room.state.turn += 1;
  // switch active player
  const idx = room.players.findIndex(p=>p.id===room.state.activePlayer);
  const next = (idx+1)%room.players.length;
  room.state.activePlayer = room.players[next].id;
  broadcastRoom(room);
}
