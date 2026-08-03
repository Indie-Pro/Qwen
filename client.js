// Full-featured client-side TCG logic with drag/drop, animations, tooltips
const wsUrl = (location.hostname === 'localhost') ? 'ws://localhost:8080' : location.origin.replace(/^http/, 'ws');
let ws;
let playerId;
let roomId;
let state = {};
let isBotGame = false;
let selectedCard = null;
let selectedCreature = null;
let draggedCard = null;

function $(id){ return document.getElementById(id); }

function log(msg){ 
  const el = $('log'); 
  if (el) {
    const line = document.createElement('div');
    line.textContent = msg;
    el.insertBefore(line, el.firstChild);
    while (el.children.length > 50) el.removeChild(el.lastChild);
  }
}

function connect(){
  ws = new WebSocket(wsUrl);
  ws.onopen = ()=>{ 
    $('status').innerText = 'Connected'; 
    $('status').className = 'connected';
    $('connect').disabled = true; 
    $('createRoom').disabled = false; 
    $('joinRoom').disabled = false;
    $('findMatch').disabled = false;
    $('startBotGame').disabled = false;
  };
  ws.onmessage = (ev)=>{ 
    const data = JSON.parse(ev.data); 
    handleMessage(data); 
  };
  ws.onclose = ()=>{ 
    $('status').innerText = 'Disconnected'; 
    $('status').className = 'disconnected';
    $('connect').disabled = false; 
    $('createRoom').disabled = true; 
    $('joinRoom').disabled = true;
    $('findMatch').disabled = true;
    $('startBotGame').disabled = true;
  };
  ws.onerror = () => log('WebSocket error');
}

function send(type, payload){ 
  if(!ws || ws.readyState !== 1) return; 
  ws.send(JSON.stringify({type, payload})); 
}

function handleMessage(msg){ 
  console.log('MSG', msg); 
  switch(msg.type){
    case 'welcome': 
      playerId = msg.payload.playerId; 
      log('Welcome! Your ID: ' + playerId.slice(0,8)); 
      break;
    case 'rooms': 
      renderRooms(msg.payload.rooms); 
      break;
    case 'roomCreated': 
      roomId = msg.payload.roomId; 
      $('roomId').value = roomId; 
      log('Room created: ' + roomId); 
      break;
    case 'joined': 
    case 'gameStart':
      roomId = msg.payload.roomId; 
      state = msg.payload.state; 
      isBotGame = msg.payload.isBotGame || false;
      $('lobby').hidden = true; 
      $('game').hidden = false; 
      log('Game started!');
      renderGame(); 
      break;
    case 'state': 
      state = msg.payload.state; 
      renderGame(); 
      break;
    case 'error': 
      alert(msg.payload.message); 
      break;
    case 'opponentDisconnected':
      log('Opponent disconnected! Waiting for reconnect...');
      break;
    case 'opponentReconnected':
      log('Opponent reconnected!');
      break;
    case 'gameOver':
      const winnerName = msg.payload.winnerName || (msg.payload.winner === playerId ? 'You' : 'Opponent');
      alert('Game Over! Winner: ' + winnerName + ' (' + msg.payload.reason + ')');
      log('Game Over - Winner: ' + winnerName);
      $('game').hidden = true;
      $('lobby').hidden = false;
      break;
    case 'matchmakingStarted':
      log('Looking for match...');
      $('matchmakingStatus').hidden = false;
      break;
    case 'matchmakingCancelled':
      log('Matchmaking cancelled');
      $('matchmakingStatus').hidden = true;
      break;
    case 'reconnected':
      log('Reconnected to game!');
      state = msg.payload.state;
      renderGame();
      break;
    case 'deckSaved':
      log('Deck saved: ' + msg.payload.deckName);
      break;
    case 'deckList':
      renderDeckList(msg.payload.decks);
      break;
    case 'matchLogs':
      renderMatchLogs(msg.payload.logs);
      break;
  }
}

function renderRooms(rooms){ 
  const el = $('rooms'); 
  if (!el) return;
  el.innerHTML = ''; 
  rooms.forEach(r => { 
    const d = document.createElement('div'); 
    d.className = 'room-item';
    d.innerHTML = '<strong>' + r.id + '</strong> (' + r.playerCount + '/2 players)<br>' + r.players.join(', ');
    d.onclick = () => { $('roomId').value = r.id; };
    el.appendChild(d); 
  }); 
}

function createRoom(){ 
  send('createRoom', { name: $('name').value || 'Player' }); 
}

function joinRoom(){ 
  send('joinRoom', { roomId: $('roomId').value, name: $('name').value || 'Player' }); 
}

function findMatch() {
  send('findMatch', {});
}

function cancelMatchmaking() {
  send('cancelMatchmaking', {});
}

function startBotGame() {
  send('startBotGame', {});
}

function endTurn(){ 
  send('endTurn', {}); 
}

function useHeroPower() {
  send('useHeroPower', {});
}

function playCard(cardUid) {
  const card = findCardByUid(cardUid);
  if (!card) return;
  
  if (card.type === 'spell' && (card.name === 'Firebolt')) {
    // Need target - show targeting mode
    selectedCard = card;
    log('Select a target for ' + card.name);
    return;
  }
  
  send('playCard', { cardUid, targetId: null });
  selectedCard = null;
}

function castSpellOnTarget(cardUid, targetId) {
  send('playCard', { cardUid, targetId });
  selectedCard = null;
}

function attack(creatureUid, targetId, targetPlayerId) {
  send('attack', { creatureUid, targetId, targetPlayerId });
  selectedCreature = null;
}

function findCardByUid(uid) {
  const you = state.players?.find(p => p.id === playerId);
  if (!you) return null;
  return you.hand.find(c => c.uid === uid);
}

function renderGame(){ 
  if (!state.players) return;
  
  const you = state.players.find(p => p.id === playerId);
  const opponent = state.players.find(p => p.id !== playerId);
  
  if (!you) return;
  
  $('players').innerHTML = `
    <span class="player-info">
      <span class="hero-health opponent-health">❤️ ${opponent?.heroHealth || 20}</span>
      <span>${opponent?.name || 'Opponent'}</span>
      <span class="mana-crystals">${'💎'.repeat(opponent?.mana || 0)}${'⚫'.repeat((opponent?.maxMana || 0) - (opponent?.mana || 0))}</span>
    </span>
    <span class="turn-indicator ${state.activePlayer === playerId ? 'your-turn' : ''}">
      ${state.activePlayer === playerId ? 'YOUR TURN' : "OPPONENT'S TURN"}
    </span>
    <span class="player-info">
      <span class="hero-health your-health">❤️ ${you.heroHealth}</span>
      <span>${you.name} (You)</span>
      <span class="mana-crystals">${'💎'.repeat(you.mana)}${'⚫'.repeat(you.maxMana - you.mana)}</span>
    </span>
  `;
  
  $('turnInfo').innerText = 'Turn: ' + state.turn + ' | Deck: ' + (you.deck || 0) + ' cards';
  
  const yourHand = $('yourHand');
  const opponentHand = $('opponentHand');
  const yourBattle = $('yourBattle');
  const opponentBattle = $('opponentBattle');
  
  yourHand.innerHTML = '';
  opponentHand.innerHTML = '';
  yourBattle.innerHTML = '';
  opponentBattle.innerHTML = '';
  
  // Render opponent hand (hidden)
  if (opponent) {
    for (let i = 0; i < (opponent.hand?.length || 0); i++) {
      const el = document.createElement('div');
      el.className = 'card card-hidden';
      el.innerHTML = '<div class="card-back"></div>';
      opponentHand.appendChild(el);
    }
    
    // Render opponent battle
    (opponent.battle || []).forEach(c => {
      const el = renderCreatureCard(c, false);
      opponentBattle.appendChild(el);
    });
  }
  
  // Render your hand
  (you.hand || []).forEach(c => {
    const el = renderCard(c, true);
    yourHand.appendChild(el);
  });
  
  // Render your battle
  (you.battle || []).forEach(c => {
    const el = renderCreatureCard(c, true);
    yourBattle.appendChild(el);
  });
  
  // Update controls
  const isYourTurn = state.activePlayer === playerId;
  $('endTurn').disabled = !isYourTurn;
  $('heroPowerBtn').disabled = !isYourTurn || you.heroPowerUsed || you.mana < 2;
  
  // Show targeting mode if spell selected
  if (selectedCard) {
    $('targetingIndicator').hidden = false;
    $('targetingIndicator').innerText = 'Select target for: ' + selectedCard.name;
  } else {
    $('targetingIndicator').hidden = true;
  }
}

function renderCard(card, isYours) {
  const el = document.createElement('div');
  el.className = 'card' + (isYours ? ' clickable' : '');
  el.draggable = isYours;
  el.innerHTML = `
    <div class="card-cost">${card.cost || 0}</div>
    <div class="card-title">${card.name}</div>
    <div class="card-type">${card.type}</div>
    <div class="card-text">${card.text || ''}</div>
    ${card.attack !== undefined ? `<div class="card-stats"><span class="attack">⚔️${card.attack}</span><span class="health">❤️${card.health}</span></div>` : ''}
  `;
  
  if (isYours) {
    el.onclick = () => onCardClick(card);
    el.ondragstart = (e) => onDragStart(e, card);
    el.ondragend = onDragEnd;
    
    // Tooltip
    el.onmouseenter = (e) => showTooltip(e, card);
    el.onmouseleave = hideTooltip;
  }
  
  return el;
}

function renderCreatureCard(creature, isYours) {
  const el = document.createElement('div');
  const canAttack = creature.canAttack !== false;
  el.className = 'card creature-card' + (isYours && canAttack ? ' can-attack' : '');
  el.innerHTML = `
    <div class="card-title">${creature.name}</div>
    <div class="card-text">${creature.text || ''}</div>
    <div class="card-stats">
      <span class="attack">⚔️${creature.attack}</span>
      <span class="health">❤️${creature.health}/${creature.maxHealth}</span>
    </div>
    ${isYours && !canAttack ? '<div class="summoning-sickness">😴</div>' : ''}
  `;
  
  if (isYours) {
    el.onclick = () => onCreatureClick(creature);
    
    // Target for attack
    el.onmouseenter = (e) => {
      if (selectedCreature) {
        el.classList.add('valid-target');
      }
    };
    el.onmouseleave = () => {
      el.classList.remove('valid-target');
    };
  }
  
  return el;
}

function onCardClick(card) {
  if (state.activePlayer !== playerId) {
    log("Not your turn!");
    return;
  }
  
  if (card.cost > (state.players.find(p => p.id === playerId)?.mana || 0)) {
    log("Not enough mana!");
    return;
  }
  
  playCard(card.uid);
}

function onCreatureClick(creature) {
  if (state.activePlayer !== playerId) return;
  if (creature.canAttack === false) {
    log("This creature can't attack yet!");
    return;
  }
  
  if (!selectedCreature) {
    selectedCreature = creature;
    log('Select a target to attack (or click opponent hero)');
  } else {
    selectedCreature = null;
  }
}

function onDragStart(e, card) {
  draggedCard = card;
  e.dataTransfer.setData('text/plain', card.uid);
  e.dataTransfer.effectAllowed = 'move';
}

function onDragEnd() {
  draggedCard = null;
}

function setupDropZones() {
  const zones = ['yourBattle', 'opponentBattle', 'opponentArea'];
  zones.forEach(zoneId => {
    const zone = $(zoneId);
    if (!zone) return;
    
    zone.ondragover = (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drop-zone-active');
    };
    
    zone.ondragleave = () => {
      zone.classList.remove('drop-zone-active');
    };
    
    zone.ondrop = (e) => {
      e.preventDefault();
      zone.classList.remove('drop-zone-active');
      
      if (draggedCard) {
        if (zoneId === 'opponentBattle') {
          // Spell targeting
          const targetEl = e.target.closest('.creature-card');
          if (targetEl && selectedCard) {
            // Get target creature uid from the clicked element
            // This is simplified - in production would need better tracking
          }
        } else if (zoneId === 'opponentArea') {
          // Attack face
          if (selectedCreature) {
            const opponentId = state.players.find(p => p.id !== playerId)?.id;
            attack(selectedCreature.uid, null, opponentId);
          }
        } else {
          // Play card to your battlefield
          if (draggedCard.type === 'creature') {
            playCard(draggedCard.uid);
          }
        }
      }
    };
  });
}

function showTooltip(e, card) {
  const tooltip = $('tooltip');
  if (!tooltip) return;
  
  tooltip.innerHTML = `
    <div class="tooltip-title">${card.name}</div>
    <div class="tooltip-type">${card.type}</div>
    <div class="tooltip-cost">Cost: ${card.cost || 0}</div>
    <div class="tooltip-text">${card.text || 'No special abilities'}</div>
    ${card.attack !== undefined ? `<div class="tooltip-stats">Attack: ${card.attack} | Health: ${card.health}</div>` : ''}
  `;
  
  tooltip.style.left = (e.pageX + 10) + 'px';
  tooltip.style.top = (e.pageY + 10) + 'px';
  tooltip.hidden = false;
}

function hideTooltip() {
  const tooltip = $('tooltip');
  if (tooltip) tooltip.hidden = true;
}

function renderDeckList(decks) {
  const container = $('deckListContainer');
  if (!container) return;
  
  container.innerHTML = '<h3>Saved Decks</h3>';
  Object.keys(decks).forEach(name => {
    const div = document.createElement('div');
    div.className = 'deck-item';
    div.innerHTML = `<strong>${name}</strong> (${decks[name].length} cards)`;
    container.appendChild(div);
  });
}

function renderMatchLogs(logs) {
  const container = $('matchLogsContainer');
  if (!container) return;
  
  container.innerHTML = '<h3>Match History</h3>';
  logs.slice(-10).reverse().forEach(log => {
    const div = document.createElement('div');
    div.className = 'match-log-item';
    div.innerHTML = `
      <div>Winner: ${log.winner}</div>
      <div>Reason: ${log.reason}</div>
      <div>Turns: ${log.turns}</div>
      <div>${new Date(log.timestamp).toLocaleString()}</div>
    `;
    container.appendChild(div);
  });
}

function saveDeck() {
  const deckName = $('deckNameInput')?.value || 'My Deck';
  // For now, save current hand as a sample deck
  const you = state.players?.find(p => p.id === playerId);
  const cardIds = you?.hand?.map(c => c.id) || [];
  send('saveDeck', { deckName, cards: cardIds });
}

function loadDeckList() {
  send('getDeck', {});
}

function loadMatchLogs() {
  send('getMatchLogs', {});
}

function reconnectToGame() {
  const savedRoomId = localStorage.getItem('tcg_roomId');
  if (savedRoomId) {
    send('reconnect', { roomId: savedRoomId });
  }
}

// Opponent hero click for attacking
function setupOpponentHeroClick() {
  const opponentArea = $('opponentArea');
  if (!opponentArea) return;
  
  opponentArea.onclick = () => {
    if (selectedCreature) {
      const opponentId = state.players.find(p => p.id !== playerId)?.id;
      attack(selectedCreature.uid, null, opponentId);
    }
  };
}

window.onload = ()=>{
  $('connect').onclick = connect;
  $('createRoom').onclick = createRoom;
  $('joinRoom').onclick = joinRoom;
  $('findMatch').onclick = findMatch;
  $('cancelMatchmaking').onclick = cancelMatchmaking;
  $('startBotGame').onclick = startBotGame;
  $('endTurn').onclick = endTurn;
  $('heroPowerBtn').onclick = useHeroPower;
  $('saveDeckBtn').onclick = saveDeck;
  $('loadDecksBtn').onclick = loadDeckList;
  $('matchLogsBtn').onclick = loadMatchLogs;
  $('reconnectBtn').onclick = reconnectToGame;
  
  setupDropZones();
  setupOpponentHeroClick();
  
  connect();
};
