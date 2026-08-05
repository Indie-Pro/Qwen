// TCG Battle Arena - Game Actions

const { findRoomByPlayerId, findPlayer, opponentOf } = require('./roomManager');
const { drawCard, initializeCreature } = require('./gameState');
const { HERO_POWERS, START_HP, MAX_MANA } = require('../shared/constants');

/**
 * Sends a message to a WebSocket if it's open
 * @param {WebSocket} ws - WebSocket connection
 * @param {string} type - Message type
 * @param {object} payload - Message payload
 */
function send(ws, type, payload) {
  if (!ws || ws.readyState !== 1) return; // WebSocket.OPEN = 1
  ws.send(JSON.stringify({ type, payload }));
}

/**
 * Adds a message to the match log
 * @param {Array} matchLogs - Match logs array
 * @param {string} roomId - Room ID
 * @param {string} message - Log message
 */
function addMatchLog(matchLogs, roomId, message) {
  matchLogs.push({ roomId, message, createdAt: new Date().toISOString() });
  // Trim logs to prevent memory bloat - keep only recent entries
  if (matchLogs.length > 100) {
    matchLogs.splice(0, matchLogs.length - 100);
  }
}

/**
 * Ends the current turn and passes to the next player
 * @param {Map} rooms - All active rooms
 * @param {Array} matchLogs - Match logs array
 * @param {Function} broadcastRoom - Function to broadcast room state
 * @param {string} playerId - Player ending their turn
 * @returns {boolean} - True if turn ended successfully
 */
function endTurn(rooms, matchLogs, broadcastRoom, playerId) {
  const room = findRoomByPlayerId(rooms, playerId);
  if (!room) return false;
  
  const player = findPlayer(room, playerId);
  if (!player) return false;
  if (room.state.activePlayer !== playerId) {
    send(player.ws, 'error', { message: 'Not your turn' });
    return false;
  }
  if (room.ended) return false;

  const idx = room.players.findIndex(p => p.id === playerId);
  const next = room.players[(idx + 1) % room.players.length];

  // New turn setup
  next.maxMana = Math.min(MAX_MANA, next.maxMana + 1);
  next.mana = next.maxMana;
  next.heroPowerUsed = false;
  next.battle.forEach(c => { c.canAttack = true; });
  
  const card = drawCard(next);
  if (card) {
    next.hand.push(card);
    addMatchLog(matchLogs, room.id, `${next.name} drew a card`);
  }

  room.state.turn += 1;
  room.state.activePlayer = next.id;
  broadcastRoom(room);

  return true;
}

/**
 * Uses a hero power
 * @param {Map} rooms - All active rooms
 * @param {Array} matchLogs - Match logs array
 * @param {Function} broadcastRoom - Function to broadcast room state
 * @param {Function} endGame - Function to end the game
 * @param {string} playerId - Player using hero power
 * @returns {boolean} - True if hero power used successfully
 */
function useHeroPower(rooms, matchLogs, broadcastRoom, endGame, playerId) {
  const room = findRoomByPlayerId(rooms, playerId);
  if (!room) return false;
  
  const player = findPlayer(room, playerId);
  if (!player) return false;
  if (room.state.activePlayer !== playerId) {
    send(player.ws, 'error', { message: 'Not your turn' });
    return false;
  }

  const power = HERO_POWERS[player.heroClass] || HERO_POWERS.mage;
  if (player.heroPowerUsed) {
    send(player.ws, 'error', { message: 'Hero power already used this turn' });
    return false;
  }
  if (player.mana < power.cost) {
    send(player.ws, 'error', { message: 'Not enough mana' });
    return false;
  }

  player.mana -= power.cost;
  player.heroPowerUsed = true;
  const opponent = opponentOf(room, playerId);

  if (power.action === 'heal') {
    const healed = Math.min(START_HP, player.heroHealth + power.amount) - player.heroHealth;
    player.heroHealth += healed;
    addMatchLog(matchLogs, room.id, `${player.name} used ${power.name} (+${healed} HP)`);
  } else if (power.action === 'draw') {
    const card = drawCard(player);
    if (card) player.hand.push(card);
    addMatchLog(matchLogs, room.id, `${player.name} used ${power.name}${card ? ' (drew a card)' : ' (deck empty)'}`);
  } else {
    opponent.heroHealth -= power.amount;
    addMatchLog(matchLogs, room.id, `${player.name} used ${power.name} on ${opponent.name} (${power.amount} damage)`);
  }

  if (opponent.heroHealth <= 0) {
    broadcastRoom(room);
    endGame(room, player, opponent, 'Hero Power');
    return true;
  }
  
  broadcastRoom(room);
  return true;
}

/**
 * Plays a card from hand
 * @param {Map} rooms - All active rooms
 * @param {Array} matchLogs - Match logs array
 * @param {Function} broadcastRoom - Function to broadcast room state
 * @param {Function} endGame - Function to end the game
 * @param {string} playerId - Player playing the card
 * @param {object} payload - Card UID and optional target
 * @returns {boolean} - True if card played successfully
 */
function playCard(rooms, matchLogs, broadcastRoom, endGame, playerId, payload) {
  const room = findRoomByPlayerId(rooms, playerId);
  if (!room) return false;
  
  const player = findPlayer(room, playerId);
  if (!player) return false;
  if (room.state.activePlayer !== playerId) {
    send(player.ws, 'error', { message: 'Not your turn' });
    return false;
  }

  const card = player.hand.find(c => c.uid === payload?.cardUid);
  if (!card) {
    send(player.ws, 'error', { message: 'Card not found' });
    return false;
  }

  const cost = card.cost || 0;
  if (player.mana < cost) {
    send(player.ws, 'error', { message: 'Not enough mana' });
    return false;
  }

  const opponent = opponentOf(room, playerId);

  // Validate spell targets BEFORE spending mana
  let spellTarget = null;
  if (card.type === 'spell' && card.name === 'Firebolt' && payload?.targetId) {
    spellTarget = opponent.battle.find(c => c.uid === payload.targetId);
    if (!spellTarget) {
      send(player.ws, 'error', { message: 'Invalid spell target' });
      return false;
    }
  }

  player.mana -= cost;
  player.hand = player.hand.filter(c => c.uid !== card.uid);

  if (card.type === 'spell') {
    if (card.name === 'Firebolt') {
      const damage = 3;
      if (spellTarget) {
        spellTarget.health -= damage;
        addMatchLog(matchLogs, room.id, `${player.name} cast Firebolt on ${spellTarget.name}`);
        if (spellTarget.health <= 0) {
          opponent.battle = opponent.battle.filter(c => c.uid !== spellTarget.uid);
        }
      } else {
        opponent.heroHealth -= damage;
        addMatchLog(matchLogs, room.id, `${player.name} cast Firebolt on ${opponent.name}`);
      }
    } else if (card.name === 'Healing Salve') {
      player.heroHealth = Math.min(START_HP, player.heroHealth + 3);
      addMatchLog(matchLogs, room.id, `${player.name} used Healing Salve (+3 HP)`);
    }
  } else {
    const played = initializeCreature(card);
    player.battle.push(played);
    addMatchLog(matchLogs, room.id, `${player.name} played ${card.name}`);
  }

  if (opponent.heroHealth <= 0) {
    broadcastRoom(room);
    endGame(room, player, opponent, 'Spell');
    return true;
  }
  
  broadcastRoom(room);
  return true;
}

/**
 * Attacks with a creature
 * @param {Map} rooms - All active rooms
 * @param {Array} matchLogs - Match logs array
 * @param {Function} broadcastRoom - Function to broadcast room state
 * @param {Function} endGame - Function to end the game
 * @param {string} playerId - Player attacking
 * @param {object} payload - Creature UID and target
 * @returns {boolean} - True if attack successful
 */
function attack(rooms, matchLogs, broadcastRoom, endGame, playerId, payload) {
  const room = findRoomByPlayerId(rooms, playerId);
  if (!room) return false;
  
  const player = findPlayer(room, playerId);
  if (!player) return false;
  if (room.state.activePlayer !== playerId) {
    send(player.ws, 'error', { message: 'Not your turn' });
    return false;
  }

  const creature = player.battle.find(c => c.uid === payload?.creatureUid);
  if (!creature) {
    send(player.ws, 'error', { message: 'Creature not found' });
    return false;
  }
  if (creature.canAttack === false) {
    send(player.ws, 'error', { message: 'This creature can\u2019t attack yet' });
    return false;
  }

  const opponent = opponentOf(room, playerId);
  const target = opponent.battle.find(c => c.uid === payload?.targetId);

  // Taunt check: must attack taunt creatures before going face
  if (!target && opponent.battle.some(c => c.taunt)) {
    send(player.ws, 'error', { message: 'A Taunt creature must be attacked first' });
    return false;
  }

  creature.canAttack = false;

  if (target) {
    target.health -= creature.attack;
    creature.health -= target.attack;
    addMatchLog(matchLogs, room.id, `${player.name}'s ${creature.name} attacked ${target.name}`);
    if (target.health <= 0) {
      opponent.battle = opponent.battle.filter(c => c.uid !== target.uid);
    }
    if (creature.health <= 0) {
      player.battle = player.battle.filter(c => c.uid !== creature.uid);
    }
  } else {
    opponent.heroHealth -= creature.attack;
    addMatchLog(matchLogs, room.id, `${player.name}'s ${creature.name} attacked ${opponent.name}`);
  }

  if (opponent.heroHealth <= 0) {
    broadcastRoom(room);
    endGame(room, player, opponent, 'Attack');
    return true;
  }
  
  broadcastRoom(room);
  return true;
}

module.exports = {
  send,
  addMatchLog,
  endTurn,
  useHeroPower,
  playCard,
  attack
};
