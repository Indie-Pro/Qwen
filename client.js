// TCG Battle Arena - browser client (drag/drop, targeting, tooltips, reconnect)
const wsUrl = (location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ? 'ws://localhost:8080'
  : location.origin.replace(/^http/, 'ws');

let ws;
let playerId;
let roomId;
let state = {};
let isBotGame = false;
let selectedCard = null;      // spell awaiting a target
let selectedCreature = null;  // creature awaiting an attack target
let draggedCard = null;

// Class hero powers (mirrors server HERO_POWERS for display + FX)
const HERO_POWER_INFO = {
  mage:    { name: 'Fireblast',   emoji: '🔥', desc: 'Deal 3 damage to the enemy hero',        color: '#f97316' },
  priest:  { name: 'Restoration', emoji: '💚', desc: 'Restore 3 health to your hero',          color: '#4ade80' },
  scholar: { name: 'Insight',     emoji: '📖', desc: 'Draw a card',                             color: '#60a5fa' }
};
const HERO_AVATARS = { mage: '🧙', priest: '🧝', scholar: '🧑\u200d\uD83C\uDF93' };
let heroClass = localStorage.getItem('tcg_heroClass') || 'mage';
function heroInfo(cls){ return HERO_POWER_INFO[cls] || HERO_POWER_INFO.mage; }

function $(id){ return document.getElementById(id); }

function log(msg){
  const el = $('log');
  if (el){
    const line = document.createElement('div');
    line.textContent = msg;
    el.insertBefore(line, el.firstChild);
    while (el.children.length > 50) el.removeChild(el.lastChild);
  }
}

function connect(){
  ws = new WebSocket(wsUrl);
  ws.onopen = () => {
    $('status').innerText = 'Connected';
    $('status').className = 'connected';
    $('connect').disabled = true;
    $('createRoom').disabled = false;
    $('joinRoom').disabled = false;
    $('findMatch').disabled = false;
    $('startBotGame').disabled = false;
  };
  ws.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    handleMessage(data);
  };
  ws.onclose = () => {
    $('status').innerText = 'Disconnected';
    $('status').className = 'disconnected';
    $('connect').disabled = false;
    $('createRoom').disabled = true;
    $('joinRoom').disabled = true;
    $('findMatch').disabled = true;
    $('startBotGame').disabled = true;
    $('cancelMatchmaking').disabled = true;
  };
  ws.onerror = () => log('WebSocket error');
}

function send(type, payload){
  if (!ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type, payload }));
}

function handleMessage(msg){
  console.log('MSG', msg);
  switch (msg.type){
    case 'welcome':
      playerId = msg.payload.playerId;
      // Rebind to a previously-saved identity so we can resume a game after refresh
      const savedId = localStorage.getItem('tcg_playerId');
      if (savedId && savedId !== playerId){
        playerId = savedId;
        send('identify', { playerId: savedId });
      } else {
        localStorage.setItem('tcg_playerId', playerId);
      }
      log('Welcome! Your ID: ' + playerId.slice(0, 8));
      break;
    case 'identified':
      log('Identity restored: ' + playerId.slice(0, 8));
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
      roomId = msg.payload.roomId;
      state = msg.payload.state;
      localStorage.setItem('tcg_roomId', roomId);
      log('Joined room ' + roomId + '. Waiting for opponent...');
      break;
    case 'gameStart':
      roomId = msg.payload.roomId;
      state = msg.payload.state;
      isBotGame = !!msg.payload.isBotGame;
      $('lobby').hidden = true;
      $('game').hidden = false;
      $('matchmakingStatus').hidden = true;
      $('cancelMatchmaking').disabled = true;
      localStorage.setItem('tcg_roomId', roomId);
      log('Game started!');
      renderGame();
      break;
    case 'state': {
      const prevState = state;
      state = msg.payload.state;
      const rects = captureRects();
      const events = computeEvents(prevState, state);
      renderGame();
      playEvents(events, rects);
      break;
    }
    case 'error':
      Sound.play('error');
      alert(msg.payload.message);
      log('⚠️ ' + msg.payload.message);
      break;
    case 'opponentDisconnected':
      log('Opponent disconnected! Waiting for reconnect...');
      break;
    case 'opponentReconnected':
      log('Opponent reconnected!');
      break;
    case 'gameOver': {
      const iWon = msg.payload.winner === playerId;
      const winnerName = msg.payload.winnerName || (iWon ? 'You' : 'Opponent');
      log('Game Over - Winner: ' + winnerName + ' (' + msg.payload.reason + ')');
      selectedCard = null;
      selectedCreature = null;
      localStorage.removeItem('tcg_roomId');
      // Combat endings get a dramatic slow-motion death beat before the banner
      if (['Attack', 'Spell', 'Hero Power'].includes(msg.payload.reason)){
        heroDeathSlowmo(iWon, msg.payload.reason, () => showGameOver(iWon, winnerName, msg.payload.reason));
      } else {
        showGameOver(iWon, winnerName, msg.payload.reason);
      }
      break;
    }
    case 'matchmakingStarted':
      log('Looking for match...');
      $('matchmakingStatus').hidden = false;
      $('cancelMatchmaking').disabled = false;
      break;
    case 'matchmakingCancelled':
      log('Matchmaking cancelled');
      $('matchmakingStatus').hidden = true;
      $('cancelMatchmaking').disabled = true;
      break;
    case 'reconnected':
      log('Reconnected to game!');
      roomId = msg.payload.roomId;
      state = msg.payload.state;
      $('lobby').hidden = true;
      $('game').hidden = false;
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
  if (!rooms.length){
    el.innerHTML = '<div class="room-item muted">No rooms yet — create one!</div>';
    return;
  }
  rooms.forEach(r => {
    const d = document.createElement('div');
    d.className = 'room-item';
    d.innerHTML = '<strong>' + r.id + '</strong> (' + r.playerCount + '/2 players)<br>' +
      r.players.join(', ') + (r.hasBot ? ' <span class="bot-tag">🤖</span>' : '');
    d.onclick = () => { $('roomId').value = r.id; };
    el.appendChild(d);
  });
}

function createRoom(){ send('createRoom', { name: $('name').value || 'Player', heroClass }); }
function joinRoom(){ send('joinRoom', { roomId: $('roomId').value, name: $('name').value || 'Player', heroClass }); }
function findMatch(){ send('findMatch', { name: $('name').value || 'Player', heroClass }); }
function cancelMatchmaking(){ send('cancelMatchmaking', {}); }
function startBotGame(){ send('startBotGame', { name: $('name').value || 'Player', heroClass }); }
function endTurn(){ send('endTurn', {}); }
function useHeroPower(){ send('useHeroPower', {}); }

function playCard(cardUid){
  const card = findCardByUid(cardUid);
  if (!card) return;

  if (card.type === 'spell' && card.name === 'Firebolt'){
    selectedCard = card;
    log('Select a target for ' + card.name);
    return;
  }

  send('playCard', { cardUid, targetId: null });
  selectedCard = null;
}

function castSpellOnTarget(cardUid, targetId){
  send('playCard', { cardUid, targetId });
  selectedCard = null;
}

function attack(creatureUid, targetId, targetPlayerId){
  send('attack', { creatureUid, targetId, targetPlayerId });
  selectedCreature = null;
}

function findCardByUid(uid){
  const you = state.players?.find(p => p.id === playerId);
  if (!you) return null;
  return you.hand.find(c => c.uid === uid);
}

function renderGame(){
  if (!state.players) return;

  const you = state.players.find(p => p.id === playerId);
  const opponent = state.players.find(p => p.id !== playerId);
  if (!you) return;

  const oppInfo = heroInfo(opponent?.heroClass);
  const myInfo = heroInfo(you.heroClass);

  $('players').innerHTML = `
    <span class="player-info">
      <span class="hero-health opponent-health">❤️ ${opponent?.heroHealth ?? 20}</span>
      <span class="hero-name-line">${opponent?.name || 'Opponent'}${opponent?.isBot ? ' 🤖' : ''}
        <span class="class-tag" style="color:${oppInfo.color}">${oppInfo.emoji} ${oppInfo.name}</span>
      </span>
      <span class="mana-crystals">${'💎'.repeat(opponent?.mana || 0)}${'⚫'.repeat(Math.max(0, (opponent?.maxMana || 0) - (opponent?.mana || 0)))}</span>
    </span>
    <span class="turn-indicator ${state.activePlayer === playerId ? 'your-turn' : ''}">
      ${state.activePlayer === playerId ? 'YOUR TURN' : "OPPONENT'S TURN"}
    </span>
    <span class="player-info">
      <span class="hero-health your-health">❤️ ${you.heroHealth}</span>
      <span class="hero-name-line">${you.name} (You)
        <span class="class-tag" style="color:${myInfo.color}">${myInfo.emoji} ${myInfo.name}</span>
      </span>
      <span class="mana-crystals">${'💎'.repeat(you.mana)}${'⚫'.repeat(Math.max(0, you.maxMana - you.mana))}</span>
    </span>
  `;

  // Class-based hero avatars in the board zones
  const oppAvatar = document.querySelector('#opponentArea .hero-avatar');
  const myAvatar = document.querySelector('#yourArea .hero-avatar');
  if (oppAvatar) oppAvatar.textContent = HERO_AVATARS[opponent?.heroClass] || '🧙';
  if (myAvatar) myAvatar.textContent = HERO_AVATARS[you.heroClass] || '🧙';

  $('turnInfo').innerText = 'Turn: ' + state.turn + ' | Deck: ' + (you.deckCount || 0) + ' cards';

  const yourHand = $('yourHand');
  const opponentHand = $('opponentHand');
  const yourBattle = $('yourBattle');
  const opponentBattle = $('opponentBattle');

  yourHand.innerHTML = '';
  opponentHand.innerHTML = '';
  yourBattle.innerHTML = '';
  opponentBattle.innerHTML = '';

  // Opponent hand (card backs)
  if (opponent){
    for (let i = 0; i < (opponent.hand?.length || 0); i++){
      const el = document.createElement('div');
      el.className = 'card card-hidden';
      el.innerHTML = '<div class="card-back"></div>';
      opponentHand.appendChild(el);
    }

    (opponent.battle || []).forEach(c => {
      opponentBattle.appendChild(renderCreatureCard(c, false));
    });
  }

  (you.hand || []).forEach(c => {
    yourHand.appendChild(renderCard(c, true));
  });

  (you.battle || []).forEach(c => {
    yourBattle.appendChild(renderCreatureCard(c, true));
  });

  // Controls
  const isYourTurn = state.activePlayer === playerId;
  $('endTurn').disabled = !isYourTurn;
  $('heroPowerBtn').textContent = myInfo.emoji + ' ' + myInfo.name + ' (2💎)';
  $('heroPowerBtn').disabled = !isYourTurn || you.heroPowerUsed || you.mana < 2;

  if (selectedCard){
    $('targetingIndicator').hidden = false;
    $('targetingIndicator').innerText = 'Select target for: ' + selectedCard.name;
  } else {
    $('targetingIndicator').hidden = true;
  }
}

function renderCard(card, isYours){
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

  if (isYours){
    el.onclick = () => onCardClick(card);
    el.ondragstart = (e) => onDragStart(e, card);
    el.ondragend = onDragEnd;
    el.onmouseenter = (e) => showTooltip(e, card);
    el.onmouseleave = hideTooltip;
  }
  return el;
}

function renderCreatureCard(creature, isYours){
  const el = document.createElement('div');
  el.dataset.uid = creature.uid;
  const canAttack = creature.canAttack !== false;
  el.className = 'card creature-card' + (isYours && canAttack ? ' can-attack' : '');
  el.innerHTML = `
    <div class="card-title">${creature.taunt ? '🛡️ ' : ''}${creature.name}</div>
    <div class="card-text">${creature.text || ''}</div>
    <div class="card-stats">
      <span class="attack">⚔️${creature.attack}</span>
      <span class="health">❤️${creature.health}/${creature.maxHealth || creature.health}</span>
    </div>
    ${isYours && !canAttack ? '<div class="summoning-sickness">😴</div>' : ''}
  `;

  if (isYours){
    el.onclick = () => onCreatureClick(creature);
  } else {
    // Opponent creature: click to cast spell or attack with selected creature
    el.onclick = () => {
      if (selectedCard){
        castSpellOnTarget(selectedCard.uid, creature.uid);
      } else if (selectedCreature){
        attack(selectedCreature.uid, creature.uid);
      }
    };
  }

  el.onmouseenter = (e) => {
    if (selectedCreature || selectedCard){
      el.classList.add('valid-target');
      if (isYours && selectedCard){
        showTooltip(e, { ...creature, type: 'creature', cost: 0 });
      }
    } else if (isYours){
      showTooltip(e, { ...creature, type: 'creature', cost: 0 });
    }
  };
  el.onmouseleave = () => {
    el.classList.remove('valid-target');
    hideTooltip();
  };

  return el;
}

function onCardClick(card){
  if (state.activePlayer !== playerId){
    log("Not your turn!");
    return;
  }
  const you = state.players.find(p => p.id === playerId);
  if (card.cost > (you?.mana || 0)){
    log("Not enough mana!");
    return;
  }
  if (selectedCard){
    log('Click a target for ' + selectedCard.name + ' (or click opponent hero)');
    return;
  }
  playCard(card.uid);
}

function onCreatureClick(creature){
  if (state.activePlayer !== playerId) return;
  if (creature.canAttack === false){
    log("This creature can't attack yet!");
    return;
  }
  if (selectedCard){
    log('That targets your own creature — pick an enemy target');
    return;
  }
  if (!selectedCreature){
    selectedCreature = creature;
    log('Select a target to attack (or click opponent hero)');
  } else {
    selectedCreature = null;
  }
}

function onDragStart(e, card){
  if (state.activePlayer !== playerId) return;
  draggedCard = card;
  e.dataTransfer.setData('text/plain', card.uid);
  e.dataTransfer.effectAllowed = 'move';
}

function onDragEnd(){
  draggedCard = null;
}

function setupDropZones(){
  const zones = ['yourBattle', 'opponentBattle', 'opponentArea'];
  zones.forEach(zoneId => {
    const zone = $(zoneId);
    if (!zone) return;

    zone.ondragover = (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drop-zone-active');
    };
    zone.ondragleave = () => zone.classList.remove('drop-zone-active');
    zone.ondrop = (e) => {
      e.preventDefault();
      zone.classList.remove('drop-zone-active');

      if (draggedCard){
        if (zoneId === 'yourBattle'){
          if (draggedCard.type === 'creature'){
            playCard(draggedCard.uid);
          } else if (draggedCard.name === 'Firebolt'){
            selectedCard = draggedCard;
            log('Drop Firebolt on a target to cast it');
          } else {
            playCard(draggedCard.uid); // self-targeting spells
          }
        } else if (zoneId === 'opponentBattle'){
          const targetEl = e.target.closest('.creature-card');
          if (targetEl && targetEl.dataset.uid && selectedCard){
            castSpellOnTarget(selectedCard.uid, targetEl.dataset.uid);
          } else if (targetEl && targetEl.dataset.uid && selectedCreature){
            attack(selectedCreature.uid, targetEl.dataset.uid);
          }
        } else if (zoneId === 'opponentArea'){
          if (selectedCard){
            castSpellOnTarget(selectedCard.uid, null);
          } else if (selectedCreature){
            const opponentId = state.players.find(p => p.id !== playerId)?.id;
            attack(selectedCreature.uid, null, opponentId);
          }
        }
      }
      draggedCard = null;
    };
  });
}

function showTooltip(e, card){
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

function hideTooltip(){
  const tooltip = $('tooltip');
  if (tooltip) tooltip.hidden = true;
}

function renderDeckList(decks){
  const container = $('deckListContainer');
  if (!container) return;
  container.innerHTML = '<h3>Saved Decks</h3>';
  if (!decks || !decks.length){
    container.innerHTML += '<div class="deck-item muted">No saved decks yet.</div>';
    return;
  }
  decks.forEach(d => {
    const div = document.createElement('div');
    div.className = 'deck-item';
    div.innerHTML = `<strong>${d.deckName}</strong> (${d.cards.length} cards)<br><small>Saved ${new Date(d.savedAt).toLocaleString()}</small>`;
    container.appendChild(div);
  });
}

function renderMatchLogs(logs){
  const container = $('matchLogsContainer');
  if (!container) return;
  container.innerHTML = '<h3>Match History</h3>';
  if (!logs || !logs.length){
    container.innerHTML += '<div class="match-log-item muted">No matches played yet.</div>';
    return;
  }
  logs.slice(-10).reverse().forEach(entry => {
    const div = document.createElement('div');
    div.className = 'match-log-item';
    if (entry.winner){
      div.innerHTML = `
        <div>🏆 ${entry.winner} beat ${entry.loser} — ${entry.reason}</div>
        <div><small>${new Date(entry.createdAt).toLocaleString()}</small></div>
      `;
    } else {
      div.innerHTML = `
        <div>${entry.message}</div>
        <div><small>${new Date(entry.createdAt).toLocaleString()}</small></div>
      `;
    }
    container.appendChild(div);
  });
}

function saveDeck(){
  const deckName = $('deckNameInput')?.value || 'My Deck';
  const you = state.players?.find(p => p.id === playerId);
  const cardIds = you?.hand?.map(c => c.id) || [];
  send('saveDeck', { deckName, cards: cardIds });
}

function loadDeckList(){ send('getDeck', {}); }
function loadMatchLogs(){ send('getMatchLogs', {}); }

function reconnectToGame(){
  const savedRoomId = localStorage.getItem('tcg_roomId');
  if (savedRoomId){
    send('reconnect', { roomId: savedRoomId });
  } else {
    log('No saved game to reconnect to');
  }
}

function setupOpponentHeroClick(){
  const opponentArea = $('opponentArea');
  if (!opponentArea) return;
  opponentArea.onclick = () => {
    if (selectedCard){
      castSpellOnTarget(selectedCard.uid, null);
    } else if (selectedCreature){
      const opponentId = state.players.find(p => p.id !== playerId)?.id;
      attack(selectedCreature.uid, null, opponentId);
    }
  };
}

// ================= Game-feel FX (floating numbers, ghosts, animations) =================

// Snapshot element rects BEFORE re-render so damage/death effects land where the card was
function captureRects(){
  const rects = {};
  document.querySelectorAll('.creature-card').forEach(el => {
    rects[el.dataset.uid] = el.getBoundingClientRect();
  });
  const myHero = document.querySelector('#yourArea .hero-zone');
  const oppHero = document.querySelector('#opponentArea .hero-zone');
  if (myHero) rects.myHero = myHero.getBoundingClientRect();
  if (oppHero) rects.oppHero = oppHero.getBoundingClientRect();
  const myHand = $('yourHand'), oppHand = $('opponentHand');
  if (myHand) rects.myHand = myHand.getBoundingClientRect();
  if (oppHand) rects.oppHand = oppHand.getBoundingClientRect();
  return rects;
}

function fxFloat(text, rect, cls, keyframes, duration){
  const layer = $('fxLayer');
  if (!layer || !rect) return;
  const el = document.createElement('div');
  el.className = 'fx-float ' + cls;
  el.textContent = text;
  el.style.left = (rect.left + rect.width / 2) + 'px';
  el.style.top = (rect.top + 8) + 'px';
  layer.appendChild(el);
  const kf = keyframes || [
    { transform: 'translate(-50%, 0) scale(0.6)', opacity: 0 },
    { transform: 'translate(-50%, -16px) scale(1.2)', opacity: 1, offset: 0.3 },
    { transform: 'translate(-50%, -66px) scale(1)', opacity: 0 }
  ];
  const anim = el.animate(kf, { duration: duration || 900, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' });
  anim.onfinish = () => el.remove();
}

// Big, angry floating text for lethal blows
function fxCritFloat(rect){
  fxFloat('CRITICAL!', rect, 'crit', [
    { transform: 'translate(-50%, 0) scale(0.4) rotate(-8deg)', opacity: 0 },
    { transform: 'translate(-50%, -22px) scale(1.35) rotate(3deg)', opacity: 1, offset: 0.25 },
    { transform: 'translate(-50%, -96px) scale(1) rotate(0deg)', opacity: 0 }
  ], 1000);
}

function fxDrawGhost(rect){
  const layer = $('fxLayer');
  if (!layer || !rect) return;
  const right = rect.right ?? (rect.left + rect.width); // tolerate partial rects
  const el = document.createElement('div');
  el.className = 'fx-draw-card';
  el.style.left = (right + 30) + 'px';
  el.style.top = (rect.top + rect.height / 2 - 42) + 'px';
  layer.appendChild(el);
  const dx = rect.left - (right + 30) + 20;
  const anim = el.animate([
    { transform: 'translate(0, 0) rotate(18deg)', opacity: 0 },
    { transform: 'translate(' + dx + 'px, 0) rotate(0deg)', opacity: 1, offset: 0.85 },
    { transform: 'translate(' + (dx + 34) + 'px, -10px) rotate(-6deg)', opacity: 0 }
  ], { duration: 620, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' });
  anim.onfinish = () => el.remove();
}

function fxDeathGhost(rect){
  const layer = $('fxLayer');
  if (!layer || !rect) return;
  const el = document.createElement('div');
  el.className = 'fx-death';
  el.style.left = rect.left + 'px';
  el.style.top = rect.top + 'px';
  el.style.width = rect.width + 'px';
  el.style.height = rect.height + 'px';
  el.style.background = 'linear-gradient(145deg, #2d3748 0%, #1a202c 100%)';
  el.style.border = '2px solid rgba(239,68,68,0.7)';
  layer.appendChild(el);
  const anim = el.animate([
    { transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' },
    { transform: 'scale(1.15) rotate(4deg)', opacity: 1, filter: 'brightness(1.8)', offset: 0.4 },
    { transform: 'scale(0.1) rotate(-10deg) translateY(-18px)', opacity: 0, filter: 'brightness(0.3)' }
  ], { duration: 550, easing: 'ease-in' });
  anim.onfinish = () => el.remove();
}

function fxBurst(x, y, cls){
  const layer = $('fxLayer');
  if (!layer) return;
  const el = document.createElement('div');
  el.className = 'fx-burst' + (cls ? ' ' + cls : '');
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.width = '34px';
  el.style.height = '34px';
  layer.appendChild(el);
  const anim = el.animate([
    { transform: 'translate(-50%,-50%) scale(0.3)', opacity: 1 },
    { transform: 'translate(-50%,-50%) scale(1.8)', opacity: 0 }
  ], { duration: 420, easing: 'ease-out' });
  anim.onfinish = () => el.remove();
}

function fxSummon(el){
  if (!el) return;
  el.classList.remove('fx-summon');
  void el.offsetWidth; // restart animation
  el.classList.add('fx-summon');
  el.addEventListener('animationend', () => el.classList.remove('fx-summon'), { once: true });
  const r = el.getBoundingClientRect();
  fxBurst(r.left + r.width / 2, r.top + r.height / 2, 'spell');
}

function fxLunge(el, targetRect){
  if (!el || !targetRect) return;
  const r = el.getBoundingClientRect();
  const dx = (targetRect.left + targetRect.width / 2) - (r.left + r.width / 2);
  const dy = (targetRect.top + targetRect.height / 2) - (r.top + r.height / 2);
  el.style.setProperty('--lunge-x', (dx * 0.6) + 'px');
  el.style.setProperty('--lunge-y', (dy * 0.6) + 'px');
  el.classList.remove('fx-lunge');
  void el.offsetWidth;
  el.classList.add('fx-lunge');
  el.addEventListener('animationend', () => el.classList.remove('fx-lunge'), { once: true });
}

function boardShake(intense){
  const board = $('board');
  if (!board) return;
  board.classList.remove('board-shake', 'board-shake-intense');
  void board.offsetWidth;
  board.classList.add(intense ? 'board-shake-intense' : 'board-shake');
  board.addEventListener('animationend', () => board.classList.remove('board-shake', 'board-shake-intense'), { once: true });
}

function heroFlash(sel, cls){
  const el = document.querySelector(sel);
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

function findCardEl(uid){
  return document.querySelector('.creature-card[data-uid="' + uid + '"]');
}

// ================= Canvas particle engine (debris shards, attack streaks) =================
const Particles = {
  canvas: null,
  ctx: null,
  parts: [],
  raf: null,
  dpr: 1,

  ensure(){
    if (this.canvas) return;
    this.canvas = $('fxCanvas');
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  },

  resize(){
    if (!this.canvas || !this.ctx) return;
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = window.innerWidth * this.dpr;
    this.canvas.height = window.innerHeight * this.dpr;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  },

  // Explosive shard burst
  spawn(x, y, opts){
    this.ensure();
    if (!this.ctx) return;
    opts = opts || {};
    const count = opts.count || 12;
    const colors = opts.colors || ['#ff5252', '#ffab40', '#ff7043', '#ef4444'];
    const speed = opts.speed || 80;
    for (let i = 0; i < count; i++){
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.6 + Math.random() * 1.4);
      const life = 0.35 + Math.random() * 0.3; // brief: clears before the banner reveals
      this.parts.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (opts.up || 60),
        size: 2 + Math.random() * 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        life,
        maxLife: life, // per-shard normalize so every fade curve is identical
        decay: 1,
        grav: opts.grav ?? 260,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        shape: opts.shape || 'rect'
      });
    }
    this.start();
  },

  // Comet streak from attacker to target
  streak(x1, y1, x2, y2, color){
    this.ensure();
    if (!this.ctx) return;
    this.parts.push({
      streak: true,
      x1, y1, x2, y2,
      color: color || '#ff5252',
      life: 0.34,   // roughly matches the 0.4s lunge so the trail survives the swing
      maxLife: 0.34,
      decay: 1,
      width: 6
    });
    this.start();
  },

  // Glowing fireball projectile from caster to target; onImpact fires when it lands
  orb(x1, y1, x2, y2, color, onImpact, dur){
    this.ensure();
    if (!this.ctx) return;
    this.parts.push({
      orb: true,
      sx: x1, sy: y1,
      tx: x2, ty: y2,
      x: x1, y: y1,
      color: color || '#ff8f00',
      life: dur || 0.42,
      maxLife: dur || 0.42,
      decay: 1,
      trailTimer: 0,
      onImpact
    });
    this.start();
  },

  start(){
    if (this.raf) return;
    this.tick();
  },

  tick(){
    const ctx = this.ctx;
    this.lastTime = 0;
    const loop = (now) => {
      // Real timestamps so throttled tabs don't run physics at the wrong speed
      if (!this.lastTime) this.lastTime = now;
      const dt = Math.min((now - this.lastTime) / 1000, 0.05); // clamp tab-switch spikes
      this.lastTime = now;

      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (let i = this.parts.length - 1; i >= 0; i--){
        const p = this.parts[i];
        p.life -= p.decay * dt;
        // Orbs must survive to their own branch so arrival can fire onImpact
        if (p.life <= 0 && !p.orb){
          this.parts.splice(i, 1);
          continue;
        }

        if (p.orb){
          const t = Math.min(1, 1 - p.life / p.maxLife); // 0..1 flight progress
          const px = p.sx + (p.tx - p.sx) * t;
          const py = p.sy + (p.ty - p.sy) * t;
          p.x = px; p.y = py;
          // trailing sparks
          p.trailTimer -= dt;
          if (p.trailTimer <= 0){
            p.trailTimer = 0.03;
            this.parts.push({
              x: px, y: py,
              vx: (Math.random() - 0.5) * 30,
              vy: (Math.random() - 0.5) * 30,
              size: 1.5 + Math.random() * 2,
              color: Math.random() < 0.5 ? p.color : '#ffd54f',
              life: 0.3, maxLife: 0.3, decay: 1,
              grav: 0, rot: 0, vrot: 0, shape: 'circle'
            });
          }
          // soft glow + bright core (halo fades in the fireball's own hue)
          const g = ctx.createRadialGradient(px, py, 0, px, py, 18);
          g.addColorStop(0, 'rgba(255,255,255,0.95)');
          g.addColorStop(0.35, p.color);
          g.addColorStop(1, rgbaOf(p.color, 0));
          ctx.globalAlpha = Math.min(1, p.life / p.maxLife + 0.4);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, 18, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, Math.PI * 2);
          ctx.fill();

          if (p.life <= 0){
            this.parts.splice(i, 1);
            if (p.onImpact) p.onImpact();
          }
          continue;
        }

        if (p.streak){
          const t = Math.min(1, 1 - p.life / p.maxLife); // 0..1 head progress
          const a = Math.min(1, (p.life / p.maxLife) * 4);
          const headX = p.x1 + (p.x2 - p.x1) * t;
          const headY = p.y1 + (p.y2 - p.y1) * t;
          const tailX = p.x1 + (p.x2 - p.x1) * Math.max(t - 0.3, 0);
          const tailY = p.y1 + (p.y2 - p.y1) * Math.max(t - 0.3, 0);
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = a;
          ctx.lineWidth = p.width * a;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(headX, headY);
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.globalAlpha = a;
          ctx.beginPath();
          ctx.arc(headX, headY, 2.5 * a, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          continue;
        }

        p.vy += p.grav * dt;
        p.vx *= 0.98;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        const a = Math.max(0, Math.min(1, (p.life / p.maxLife) * 2.5));
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle'){
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        }
        ctx.restore();
      }

      if (this.parts.length){
        this.raf = requestAnimationFrame(loop);
      } else {
        this.raf = null;
        this.lastTime = 0;
      }
    };
    this.raf = requestAnimationFrame(loop);
  }
};

// hex '#rrggbb' -> rgba string (used to fade the fireball halo in its own hue)
function rgbaOf(hex, a){
  const n = parseInt(hex.replace('#', ''), 16);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}

function fxDebris(rect, opts){
  if (!rect) return;
  Particles.spawn(rect.left + rect.width / 2, rect.top + rect.height / 2, opts);
}

function fxStreak(el, targetRect, color){
  if (!el || !targetRect) return;
  const r = el.getBoundingClientRect();
  Particles.streak(
    r.left + r.width / 2, r.top + r.height / 2,
    targetRect.left + targetRect.width / 2, targetRect.top + targetRect.height / 2,
    color
  );
}

// Diff two consecutive game states into discrete feel-events (play/attack/damage/draw/death)
function computeEvents(prev, next){
  const events = [];
  if (!prev || !prev.players) return events;
  const prevMe = prev.players.find(p => p.id === playerId);
  const nextMe = next.players.find(p => p.id === playerId);
  const prevOpp = prev.players.find(p => p.id !== playerId);
  const nextOpp = next.players.find(p => p.id !== playerId);
  if (!prevMe || !nextMe || !prevOpp || !nextOpp) return events;

  const battle = p => p.battle || [];
  const uidSet = list => new Set(list.map(c => c.uid));

  for (const [prevP, nextP, mine] of [[prevMe, nextMe, true], [prevOpp, nextOpp, false]]){
    const prevUids = uidSet(battle(prevP));
    const nextUids = uidSet(battle(nextP));
    for (const c of battle(nextP)) if (!prevUids.has(c.uid)) events.push({ t: 'play', mine, uid: c.uid });

    // attack: canAttack flips true -> false (target is resolved in playEvents)
    for (const pc of battle(prevP)){
      const nc = battle(nextP).find(c => c.uid === pc.uid);
      if (nc && pc.canAttack === true && nc.canAttack === false) events.push({ t: 'attack', mine, uid: pc.uid });
    }
    // death carries the victim's remaining health so the killing blow can float its damage
    for (const c of battle(prevP)) if (!uidSet(battle(nextP)).has(c.uid)) events.push({ t: 'death', mine, uid: c.uid, amount: c.health });
    // creature damage / heal
    for (const pc of battle(prevP)){
      const nc = battle(nextP).find(c => c.uid === pc.uid);
      if (!nc) continue;
      if (nc.health < pc.health) events.push({ t: 'damage', mine, uid: pc.uid, amount: pc.health - nc.health });
      else if (nc.health > pc.health) events.push({ t: 'heal', mine, uid: pc.uid, amount: nc.health - pc.health });
    }
  }

  if (nextMe.heroHealth < prevMe.heroHealth) events.push({ t: 'heroDamage', mine: true, amount: prevMe.heroHealth - nextMe.heroHealth });
  if (nextMe.heroHealth > prevMe.heroHealth) events.push({ t: 'heroHeal', mine: true, amount: nextMe.heroHealth - prevMe.heroHealth });
  if (nextOpp.heroHealth < prevOpp.heroHealth) events.push({ t: 'heroDamage', mine: false, amount: prevOpp.heroHealth - nextOpp.heroHealth });
  if (nextOpp.heroHealth > prevOpp.heroHealth) events.push({ t: 'heroHeal', mine: false, amount: nextOpp.heroHealth - prevOpp.heroHealth });

  if (nextMe.hand.length > prevMe.hand.length) events.push({ t: 'draw', mine: true });
  if (nextOpp.hand.length > prevOpp.hand.length) events.push({ t: 'draw', mine: false });

  // spell: hand shrank without a creature entering the board
  if (nextMe.hand.length < prevMe.hand.length && !events.some(e => e.t === 'play' && e.mine)) events.push({ t: 'spell', mine: true });
  if (nextOpp.hand.length < prevOpp.hand.length && !events.some(e => e.t === 'play' && !e.mine)) events.push({ t: 'spell', mine: false });

  // hero power used: heroPowerUsed flips false -> true
  if (prevMe.heroPowerUsed === false && nextMe.heroPowerUsed === true) events.push({ t: 'power', mine: true, cls: nextMe.heroClass });
  if (prevOpp.heroPowerUsed === false && nextOpp.heroPowerUsed === true) events.push({ t: 'power', mine: false, cls: nextOpp.heroClass });

  if (prev.activePlayer !== next.activePlayer) events.push({ t: 'turn', toMe: next.activePlayer === playerId });

  return events;
}

// Turn events into animations + sounds
function playEvents(events, rects){
  if (!events.length) return;
  const hasAttack = events.some(e => e.t === 'attack');
  const impactDelay = hasAttack ? 160 : 0; // let the lunge read visually before the impact sound

  // Firebolt choreography: a spell event + an opposing-side damage/death/heroDamage
  // in the same diff means a fireball is flying. Launch it BEFORE the event loop so
  // the deferral gate is armed before the (earlier-ordered) damage/death/heroDamage
  // cases run — otherwise they'd fire instantly AND again on orb impact.
  const spellEv = events.find(e => e.t === 'spell');
  const spellTgt = spellEv && events.find(e =>
    (e.t === 'damage' || e.t === 'death' || e.t === 'heroDamage') && e.mine !== spellEv.mine
  );
  let spellOrbLaunched = false;
  if (spellTgt && spellEv){
    const casterRect = spellEv.mine ? rects.myHero : rects.oppHero;
    const tgtRect = spellTgt.uid ? rects[spellTgt.uid] : (spellTgt.mine ? rects.myHero : rects.oppHero);
    if (casterRect && tgtRect){
      spellOrbLaunched = true;
      const t = spellTgt;
      Particles.orb(
        casterRect.left + casterRect.width / 2, casterRect.top + casterRect.height / 2,
        tgtRect.left + tgtRect.width / 2, tgtRect.top + tgtRect.height / 2,
        spellEv.mine ? '#f97316' : '#ff5252',
        () => {
          // Impact: burst + the deferred damage/death/heroDamage FX + sound
          fxBurst(tgtRect.left + tgtRect.width / 2, tgtRect.top + tgtRect.height / 2, 'spell');
          if (t.t === 'death'){
            fxDeathGhost(tgtRect);
            if (t.amount > 0) fxFloat('\u2212' + t.amount, tgtRect, 'dmg');
            Sound.play('death');
          } else if (t.t === 'heroDamage'){
            fxFloat('\u2212' + t.amount, tgtRect, 'hero-dmg');
            heroFlash(t.mine ? '#yourArea .hero-zone' : '#opponentArea .hero-zone', 'hero-flash');
            if (t.mine) boardShake();
            Sound.play('heroHit');
          } else {
            fxFloat('\u2212' + t.amount, tgtRect, 'dmg');
            Sound.play('hit');
          }
        }
      );
    }
  }
  const isSpellCaused = e => spellOrbLaunched && !!spellTgt && !!spellEv &&
    (e.t === 'damage' || e.t === 'death' || e.t === 'heroDamage') && e.mine !== spellEv.mine;

  // Hero-power choreography: a power event means a class power was just used.
  // Handle its per-class FX BEFORE the loop (same ordering fix as the fireball)
  // and gate the outcome events (heroDamage / heroHeal / draw) so they don't
  // also fire instantly.
  const powerEv = events.find(e => e.t === 'power');
  let powerFxReady = false;
  if (powerEv){
    const info = heroInfo(powerEv.cls);
    const casterRect = powerEv.mine ? rects.myHero : rects.oppHero;
    if (powerEv.cls === 'mage'){
      // fireball at the enemy hero
      const tgtRect = powerEv.mine ? rects.oppHero : rects.myHero;
      const tgt = events.find(e => e.t === 'heroDamage' && e.mine !== powerEv.mine);
      // Lethal hero hit: the slow-mo death beat owns the flash/shake — skip them here
      const dying = tgt && state.players.find(p => tgt.mine ? p.id === playerId : p.id !== playerId);
      const lethal = !!dying && dying.heroHealth <= 0;
      if (casterRect && tgtRect){
        powerFxReady = true;
        Particles.orb(
          casterRect.left + casterRect.width / 2, casterRect.top + casterRect.height / 2,
          tgtRect.left + tgtRect.width / 2, tgtRect.top + tgtRect.height / 2,
          info.color,
          () => {
            fxBurst(tgtRect.left + tgtRect.width / 2, tgtRect.top + tgtRect.height / 2, 'spell');
            if (tgt){
              fxFloat('\u2212' + tgt.amount, tgtRect, 'hero-dmg');
              if (!lethal) heroFlash(powerEv.mine ? '#opponentArea .hero-zone' : '#yourArea .hero-zone', 'hero-flash');
              if (!lethal && !powerEv.mine) boardShake();
              Sound.play('heroHit');
            }
          }
        );
        Sound.play('spell');
      }
    } else if (powerEv.cls === 'priest'){
      // green sparkle burst rising off the hero
      const heroRect = powerEv.mine ? rects.myHero : rects.oppHero;
      if (heroRect){
        powerFxReady = true;
        Particles.spawn(heroRect.left + heroRect.width / 2, heroRect.top + heroRect.height / 2, {
          count: 14, speed: 60, up: 40, grav: -60, shape: 'circle',
          colors: ['#4ade80', '#86efac', '#bbf7d0']
        });
        const tgt = events.find(e => e.t === 'heroHeal' && e.mine === powerEv.mine);
        if (tgt) fxFloat('+' + tgt.amount, heroRect, 'heal');
        heroFlash(powerEv.mine ? '#yourArea .hero-zone' : '#opponentArea .hero-zone', 'hero-flash-heal');
        Sound.play('heal');
      }
    } else { // scholar
      // blue sparkles + card ghost (only if a card was actually drawn)
      const drewCard = events.some(e => e.t === 'draw' && e.mine === powerEv.mine);
      powerFxReady = drewCard;
      if (drewCard){
        fxDrawGhost(powerEv.mine ? rects.myHand : rects.oppHand);
        if (casterRect){
          Particles.spawn(casterRect.left + casterRect.width / 2, casterRect.top + casterRect.height / 2, {
            count: 10, speed: 50, up: 30, grav: -40, shape: 'circle',
            colors: ['#60a5fa', '#93c5fd', '#bfdbfe']
          });
        }
        Sound.play('draw');
      }
    }
  }
  const isPowerCaused = e => powerFxReady && !!powerEv && (
    (e.t === 'heroDamage' && e.mine !== powerEv.mine) ||
    (e.t === 'heroHeal' && e.mine === powerEv.mine) ||
    (e.t === 'draw' && e.mine === powerEv.mine)
  );

  for (const ev of events){
    switch (ev.t){
      case 'play':
        fxSummon(findCardEl(ev.uid));
        Sound.play('summon');
        break;
      case 'death': {
        if (isSpellCaused(ev)) break; // FX + sound fire when the fireball lands
        const rect = rects[ev.uid];
        if (rect){
          fxDeathGhost(rect);
          if (ev.amount > 0) fxFloat('\u2212' + ev.amount, rect, 'dmg');
        }
        Sound.play('death');
        break;
      }
      case 'attack': {
        const el = findCardEl(ev.uid);
        // pick the most-damaged opponent creature (or hero) as the lunge target
        const oppDmg = events
          .filter(e => (e.t === 'damage' || e.t === 'death') && e.mine !== ev.mine && e.uid !== ev.uid)
          .sort((a, b) => (b.amount || 0) - (a.amount || 0))[0];
        const heroDmg = events.find(e => e.t === 'heroDamage' && e.mine !== ev.mine);
        const targetRect = oppDmg ? rects[oppDmg.uid] : (heroDmg ? (ev.mine ? rects.oppHero : rects.myHero) : null);
        if (el && targetRect){
          fxLunge(el, targetRect);
          // comet trail toward the target: blue for yours, red for theirs
          fxStreak(el, targetRect, ev.mine ? '#60a5fa' : '#ff5252');
        }
        Sound.play('attack');

        // LETHAL: the attack killed its creature target -> intense shake + CRITICAL + debris
        if (oppDmg && oppDmg.t === 'death'){
          const r = rects[oppDmg.uid];
          if (r){
            boardShake(true);
            setTimeout(() => {
              fxBurst(r.left + r.width / 2, r.top + r.height / 2, 'crit-burst');
              fxDebris(r, { count: 16, speed: 130, up: 90 }); // debris shards fly from the kill
              fxCritFloat(r);
              Sound.play('crit');
            }, impactDelay + 40);
          }
        }
        break;
      }
      case 'damage':
        if (isSpellCaused(ev)) break; // FX + sound fire when the fireball lands
        fxFloat('\u2212' + ev.amount, rects[ev.uid], 'dmg');
        setTimeout(() => Sound.play('hit'), impactDelay);
        break;
      case 'heal':
        fxFloat('+' + ev.amount, rects[ev.uid], 'heal');
        Sound.play('heal');
        break;
      case 'heroDamage': {
        if (isSpellCaused(ev) || isPowerCaused(ev)) break; // FX fire on fireball / power impact
        const heroRect = ev.mine ? rects.myHero : rects.oppHero;
        fxFloat('\u2212' + ev.amount, heroRect, 'hero-dmg');
        heroFlash(ev.mine ? '#yourArea .hero-zone' : '#opponentArea .hero-zone', 'hero-flash');
        if (heroRect) fxBurst(heroRect.left + heroRect.width / 2, heroRect.top + heroRect.height / 2);
        if (ev.mine) boardShake(); // only shake my board when I take hero damage
        setTimeout(() => Sound.play('heroHit'), impactDelay);
        break;
      }
      case 'heroHeal':
        if (isPowerCaused(ev)) break; // FX already handled by the power choreography
        fxFloat('+' + ev.amount, ev.mine ? rects.myHero : rects.oppHero, 'heal');
        heroFlash(ev.mine ? '#yourArea .hero-zone' : '#opponentArea .hero-zone', 'hero-flash-heal');
        Sound.play('heal');
        break;
      case 'draw':
        if (isPowerCaused(ev)) break; // FX already handled by the power choreography
        fxDrawGhost(ev.mine ? rects.myHand : rects.oppHand);
        Sound.play('draw');
        break;
      case 'spell':
        Sound.play('spell'); // fireball already launched above
        break;
      case 'power':
        break; // per-class FX already launched above
      case 'turn':
        if (ev.toMe) Sound.play('turn');
        break;
    }
  }
}

// Dramatic slow-motion beat when a hero is about to die, then reveal the banner
let heroDeathSlowmoRunning = false;
function heroDeathSlowmo(iWon, reason, after){
  if (heroDeathSlowmoRunning) return; // idempotency: never double-schedule the beat
  heroDeathSlowmoRunning = true;
  const board = $('board');
  const layer = $('fxLayer');
  if (board){
    boardShake(true);
    heroFlash(iWon ? '#opponentArea .hero-zone' : '#yourArea .hero-zone', 'hero-flash');
  }
  // Lethal creature blow to the hero also earns a CRITICAL!
  if (reason === 'Attack' && board){
    const heroEl = document.querySelector(iWon ? '#opponentArea .hero-zone' : '#yourArea .hero-zone');
    if (heroEl) setTimeout(() => fxCritFloat(heroEl.getBoundingClientRect()), 220);
  }
  // Dim the board + red vignette pulse
  let vig = null;
  if (layer){
    vig = document.createElement('div');
    vig.className = 'fx-slowmo-vignette';
    layer.appendChild(vig);
  }
  if (board) board.classList.add('slowmo');
  Sound.play('heroDeath');

  // Capture running animations on the NEXT frame so just-triggered CSS
  // animations (shake / hero-flash / vignette) are registered and get slowed
  requestAnimationFrame(() => {
    const anims = document.getAnimations ? document.getAnimations() : [];
    anims.forEach(a => { a.playbackRate = 0.2; });
    setTimeout(() => {
      // Re-scan at restore so anything slowed during the beat returns to 1x
      if (document.getAnimations) document.getAnimations().forEach(a => { a.playbackRate = 1; });
      if (board) board.classList.remove('slowmo');
      if (vig) vig.remove();
      heroDeathSlowmoRunning = false;
      if (after) after();
    }, 900);
  });
}

function showGameOver(iWon, winnerName, reason){
  const banner = $('gameOverBanner');
  if (!banner) return;
  $('gameOverTitle').textContent = iWon ? '🏆 Victory!' : '💀 Defeat';
  $('gameOverSub').textContent = winnerName + ' wins' + (reason ? ' — ' + reason : '');
  banner.className = iWon ? 'win' : 'lose';
  banner.hidden = false;
  Sound.play(iWon ? 'win' : 'lose');
}

// ================= Web Audio sound engine (synthesized, no assets) =================
const Sound = {
  ctx: null,
  muted: localStorage.getItem('tcg_muted') === '1',
  ensure(){
    if (!this.ctx){
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },
  tone(freq, dur, type, vol, delay, slideTo){
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol || 0.1, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  },
  noise(dur, vol, freq, delay){
    if (this.muted || !this.ctx) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq || 1000;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol || 0.15, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(t0);
  },
  play(name){
    if (this.muted) return;
    this.ensure(); // self-sufficient: never depend on an external one-time unlock
    switch (name){
      case 'click':    this.tone(600, 0.06, 'triangle', 0.05); break;
      case 'summon':   this.tone(220, 0.16, 'triangle', 0.12, 0, 440); this.noise(0.08, 0.07, 900); break;
      case 'attack':   this.noise(0.18, 0.13, 700); break;
      case 'hit':      this.tone(150, 0.12, 'square', 0.09, 0, 90); this.noise(0.06, 0.09, 500); break;
      case 'heroHit':  this.tone(120, 0.26, 'sawtooth', 0.13, 0, 55); this.noise(0.16, 0.11, 300); break;
      case 'heal':     this.tone(660, 0.12, 'sine', 0.07); this.tone(990, 0.16, 'sine', 0.06, 0.08); break;
      case 'spell':    this.tone(880, 0.2, 'sine', 0.08, 0, 1320); this.tone(1760, 0.24, 'sine', 0.04, 0.05); break;
      case 'draw':     this.noise(0.12, 0.05, 2600); this.tone(800, 0.08, 'triangle', 0.04, 0, 1200); break;
      case 'death':    this.tone(300, 0.3, 'sawtooth', 0.09, 0, 80); break;
      case 'turn':     this.tone(523, 0.12, 'triangle', 0.08); this.tone(784, 0.18, 'triangle', 0.07, 0.09); break;
      case 'win':      [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.09, i * 0.12)); break;
      case 'lose':     [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.2, 'sine', 0.08, i * 0.14)); break;
      case 'crit':     this.tone(1200, 0.07, 'square', 0.09, 0, 260); this.noise(0.16, 0.13, 900); this.tone(120, 0.3, 'sawtooth', 0.12, 0.03, 70); break;
      case 'heroDeath': this.tone(110, 0.9, 'sawtooth', 0.12, 0, 28); this.noise(0.7, 0.1, 180); break;
      case 'error':    this.tone(200, 0.16, 'square', 0.09, 0, 140); break;
    }
  }
};

window.onload = () => {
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
  $('gameOverClose').onclick = () => {
    $('gameOverBanner').hidden = true;
    $('game').hidden = true;
    $('lobby').hidden = false;
  };

  // Sound: mute toggle + unlock audio on first user gesture
  const muteBtn = $('muteBtn');
  const syncMute = () => { muteBtn.textContent = Sound.muted ? '🔇' : '🔊'; };
  syncMute();
  muteBtn.onclick = () => {
    Sound.muted = !Sound.muted;
    localStorage.setItem('tcg_muted', Sound.muted ? '1' : '0');
    syncMute();
    Sound.play('click');
  };
  document.addEventListener('pointerdown', () => Sound.ensure(), { once: true });
  document.addEventListener('click', (e) => {
    if (e.target.closest('button') && e.target.id !== 'muteBtn') Sound.play('click');
  });

  // Hero class picker: highlight the selected class, persist it
  const heroOptions = document.querySelectorAll('.hero-option');
  const syncHeroPicker = () => {
    heroOptions.forEach(b => b.classList.toggle('selected', b.dataset.class === heroClass));
  };
  syncHeroPicker();
  heroOptions.forEach(b => {
    b.onclick = () => {
      heroClass = b.dataset.class;
      localStorage.setItem('tcg_heroClass', heroClass);
      syncHeroPicker();
      Sound.play('click');
    };
  });

  setupDropZones();
  setupOpponentHeroClick();
  connect();
};
