// Minimal client-side TCG logic + WebSocket handling
const wsUrl = (location.hostname === 'localhost') ? 'ws://localhost:8080' : location.origin.replace(/^http/, 'ws');
let ws;
let playerId;
let roomId;
let state = {};

function $(id){return document.getElementById(id)}

function log(msg){const el=$('log');el.innerText = msg + '\n' + el.innerText}

function connect(){
  ws = new WebSocket(wsUrl);
  ws.onopen = ()=>{ $('status').innerText='Connected'; $('connect').disabled=true; $('createRoom').disabled=false; $('joinRoom').disabled=false; };
  ws.onmessage = (ev)=>{ const data = JSON.parse(ev.data); handleMessage(data); };
  ws.onclose = ()=>{ $('status').innerText='Disconnected'; $('connect').disabled=false; $('createRoom').disabled=true; $('joinRoom').disabled=true; };
}

function send(type, payload){ if(!ws||ws.readyState!==1) return; ws.send(JSON.stringify({type,payload})); }

function handleMessage(msg){ console.log('MSG', msg); switch(msg.type){
  case 'welcome': playerId = msg.payload.playerId; log('Welcome ' + playerId); break;
  case 'rooms': renderRooms(msg.payload.rooms); break;
  case 'roomCreated': roomId = msg.payload.roomId; $('roomId').value = roomId; log('Room created ' + roomId); break;
  case 'joined': roomId = msg.payload.roomId; state = msg.payload.state; $('lobby').hidden=true; $('game').hidden=false; renderGame(); break;
  case 'state': state = msg.payload; renderGame(); break;
  case 'error': alert(msg.payload.message); break;
}
}

function renderRooms(rooms){ const el=$('rooms'); el.innerHTML=''; rooms.forEach(r=>{ const d=document.createElement('div'); d.innerText = r.id + ' ('+r.players.length+' players)'; el.appendChild(d); }); }

function createRoom(){ send('createRoom', {name: $('name').value || 'player'}); }
function joinRoom(){ send('joinRoom', {roomId: $('roomId').value, name: $('name').value || 'player'}); }

function renderGame(){ $('players').innerText = state.players.map(p=>p.name + (p.id===playerId ? ' (you)':'' ) ).join(' | ');
  $('turnInfo').innerText = 'Turn: ' + state.turn + ' | Active: ' + state.activePlayer;

  const yourHand = $('yourHand'); const opponentHand = $('opponentHand'); const yourBattle = $('yourBattle'); const opponentBattle = $('opponentBattle');
  yourHand.innerHTML=''; opponentHand.innerHTML=''; yourBattle.innerHTML=''; opponentBattle.innerHTML='';

  const you = state.players.find(p=>p.id===playerId);
  const opponent = state.players.find(p=>p.id!==playerId) || {hand:[]};

  you.hand.forEach(c=>{ const el=renderCard(c); yourHand.appendChild(el); });
  opponent.hand.forEach(c=>{ const el=document.createElement('div'); el.className='card'; el.innerText='Card (hidden)'; opponentHand.appendChild(el); });
  you.battle.forEach(c=>{ const el=renderCard(c); yourBattle.appendChild(el); });
  opponent.battle.forEach(c=>{ const el=renderCard(c); opponentBattle.appendChild(el); });
}

function renderCard(card){ const el = document.createElement('div'); el.className='card'; el.innerHTML = `<div class="title">${card.name}</div><div class="type">${card.type}</div><div class="stats">${card.attack||''}/${card.health||''}</div>`; return el; }

window.onload = ()=>{
  $('connect').onclick = connect;
  $('createRoom').onclick = createRoom;
  $('joinRoom').onclick = joinRoom;
  $('endTurn').onclick = ()=> send('endTurn', {});
  connect();
}
