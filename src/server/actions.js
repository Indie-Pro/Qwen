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

  // Reset per-turn tracking
  player.cardsDrawnThisTurn = 0;
  player.comboTriggered = false;

  const idx = room.players.findIndex(p => p.id === playerId);
  const next = room.players[(idx + 1) % room.players.length];

  // New turn setup
  next.maxMana = Math.min(MAX_MANA, next.maxMana + 1);
  next.mana = next.maxMana;
  next.heroPowerUsed = false;
  next.cardsDrawnThisTurn = 0;
  next.comboTriggered = false;
  next.battle.forEach(c => { 
    c.canAttack = true; 
    c.hasAttackedThisTurn = false;
    // Windfury: reset attack counter for double attacks
    if (c.windfury) {
      c.attacksThisTurn = 0;
    }
  });
  
  const card = drawCard(next);
  if (card) {
    next.hand.push(card);
    next.cardsDrawnThisTurn++;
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

  // Combo check: has another card been played this turn?
  let comboActive = player.cardsDrawnThisTurn > 0 || player.comboTriggered;
  
  const cost = card.cost || 0;
  if (player.mana < cost) {
    send(player.ws, 'error', { message: 'Not enough mana' });
    return false;
  }

  const opponent = opponentOf(room, playerId);

  // Validate spell targets BEFORE spending mana
  let spellTarget = null;
  let buffTarget = null;
  let weaponTarget = null;
  
  if (card.type === 'spell') {
    if (card.target === 'any' && payload?.targetId) {
      spellTarget = opponent.battle.find(c => c.uid === payload.targetId);
      if (!spellTarget) {
        spellTarget = player.battle.find(c => c.uid === payload.targetId);
      }
      if (!spellTarget && payload.targetId !== 'hero') {
        send(player.ws, 'error', { message: 'Invalid spell target' });
        return false;
      }
    } else if (card.target === 'minion' && payload?.targetId) {
      buffTarget = player.battle.find(c => c.uid === payload.targetId);
      if (!buffTarget) {
        buffTarget = opponent.battle.find(c => c.uid === payload.targetId);
      }
      if (!buffTarget) {
        send(player.ws, 'error', { message: 'Invalid minion target' });
        return false;
      }
    } else if (card.target === 'enemy_minion' && payload?.targetId) {
      spellTarget = opponent.battle.find(c => c.uid === payload.targetId);
      if (!spellTarget) {
        send(player.ws, 'error', { message: 'Invalid enemy minion target' });
        return false;
      }
    } else if (card.target === 'friendly_minion' && payload?.targetId) {
      buffTarget = player.battle.find(c => c.uid === payload.targetId);
      if (!buffTarget) {
        send(player.ws, 'error', { message: 'Invalid friendly minion target' });
        return false;
      }
    }
  }

  player.mana -= cost;
  player.hand = player.hand.filter(c => c.uid !== card.uid);
  player.comboTriggered = true;

  if (card.type === 'spell') {
    handleSpell(rooms, matchLogs, broadcastRoom, endGame, player, opponent, card, spellTarget, buffTarget);
  } else {
    const played = initializeCreature(card);
    
    // Battlecry effects
    if (card.battlecry) {
      handleBattlecry(player, opponent, card.battlecry, played);
    }
    
    // Combo bonus
    if (card.combo && comboActive) {
      applyComboBonus(played, card.combo);
      addMatchLog(matchLogs, room.id, `${player.name}'s ${card.name} triggered Combo!`);
    }
    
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
 * Handles spell effects
 */
function handleSpell(rooms, matchLogs, broadcastRoom, endGame, player, opponent, card, spellTarget, buffTarget) {
  const room = findRoomByPlayerId(rooms, player.id);
  
  // Direct damage spells
  if (card.name === 'Firebolt') {
    const damage = 3 + (getSpellDamage(player) || 0);
    if (spellTarget) {
      dealDamageToMinion(spellTarget, damage, player, opponent, matchLogs, room);
      addMatchLog(matchLogs, room.id, `${player.name} cast Firebolt on ${spellTarget.name}`);
    } else {
      opponent.heroHealth -= damage;
      addMatchLog(matchLogs, room.id, `${player.name} cast Firebolt on ${opponent.name}`);
    }
  } else if (card.name === 'Fireball') {
    const damage = 6 + (getSpellDamage(player) || 0);
    if (spellTarget) {
      dealDamageToMinion(spellTarget, damage, player, opponent, matchLogs, room);
    } else {
      opponent.heroHealth -= damage;
      addMatchLog(matchLogs, room.id, `${player.name} cast Fireball on ${opponent.name}`);
    }
  } else if (card.name === 'Hellfire') {
    const damage = 3 + (getSpellDamage(player) || 0);
    // Damage all characters
    opponent.heroHealth -= damage;
    player.heroHealth -= damage;
    opponent.battle.forEach(c => c.health -= damage);
    player.battle.forEach(c => c.health -= damage);
    addMatchLog(matchLogs, room.id, `${player.name} cast Hellfire!`);
    cleanupDeadMinions(player, opponent);
  } else if (card.name === 'Arcane Explosion') {
    const damage = 2 + (getSpellDamage(player) || 0);
    opponent.battle.forEach(c => c.health -= damage);
    addMatchLog(matchLogs, room.id, `${player.name} cast Arcane Explosion!`);
    cleanupDeadMinions(opponent, player);
  } else if (card.name === 'Assassinate') {
    if (spellTarget) {
      spellTarget.health = -999;
      addMatchLog(matchLogs, room.id, `${player.name} assassinated ${spellTarget.name}`);
      cleanupDeadMinions(player, opponent);
    }
  }
  // Healing spells
  else if (card.name === 'Healing Salve') {
    player.heroHealth = Math.min(START_HP, player.heroHealth + 3);
    addMatchLog(matchLogs, room.id, `${player.name} used Healing Salve (+3 HP)`);
  } else if (card.name === 'Greater Heal') {
    if (spellTarget && spellTarget.maxHealth) {
      spellTarget.health = Math.min(spellTarget.maxHealth, spellTarget.health + 8);
      addMatchLog(matchLogs, room.id, `${player.name} healed ${spellTarget.name} for 8`);
    } else {
      player.heroHealth = Math.min(START_HP, player.heroHealth + 8);
      addMatchLog(matchLogs, room.id, `${player.name} used Greater Heal (+8 HP)`);
    }
  }
  // Buff spells
  else if (card.buff && buffTarget) {
    buffTarget.attack += card.buff.attack;
    buffTarget.health += card.buff.health;
    buffTarget.maxHealth = (buffTarget.maxHealth || buffTarget.health) + card.buff.health;
    addMatchLog(matchLogs, room.id, `${player.name} buffed ${buffTarget.name}`);
  } else if (card.effectType === 'set_attack_to_health' && buffTarget) {
    buffTarget.attack = buffTarget.health;
    addMatchLog(matchLogs, room.id, `${player.name} set ${buffTarget.name}'s attack to ${buffTarget.health}`);
  }
  // Card draw spells
  else if (card.drawCount) {
    for (let i = 0; i < card.drawCount; i++) {
      const drawn = drawCard(player);
      if (drawn) {
        player.hand.push(drawn);
        player.cardsDrawnThisTurn++;
      }
    }
    addMatchLog(matchLogs, room.id, `${player.name} drew ${card.drawCount} cards`);
  } else if (card.drawToCount) {
    while (player.hand.length < card.drawToCount) {
      const drawn = drawCard(player);
      if (drawn) {
        player.hand.push(drawn);
        player.cardsDrawnThisTurn++;
      } else break;
    }
    addMatchLog(matchLogs, room.id, `${player.name} drew until ${card.drawToCount} cards`);
  }
  // Weapon spells
  else if (card.weapon) {
    player.weapon = {
      name: card.weapon.name,
      attack: card.weapon.attack,
      durability: card.weapon.durability,
      uid: require('uuid').v4()
    };
    addMatchLog(matchLogs, room.id, `${player.name} equipped ${card.weapon.name}`);
  }
  // Resurrection spells
  else if (card.effectType === 'resurrect_random' && player.graveyard.length > 0) {
    const randomCard = player.graveyard[Math.floor(Math.random() * player.graveyard.length)];
    const resurrected = initializeCreature(randomCard);
    player.battle.push(resurrected);
    addMatchLog(matchLogs, room.id, `${player.name} resurrected ${randomCard.name}`);
  } else if (card.effectType === 'reincarnate' && buffTarget) {
    // Destroy and resummon with full health
    player.battle = player.battle.filter(c => c.uid !== buffTarget.uid);
    const reincarnated = initializeCreature(buffTarget);
    reincarnated.health = reincarnated.maxHealth;
    reincarnated.canAttack = false;
    player.battle.push(reincarnated);
    addMatchLog(matchLogs, room.id, `${player.name} reincarnated ${buffTarget.name}`);
  } else if (card.effectType === 'grant_deathrattle_resurrect' && buffTarget) {
    buffTarget.deathrattle = 'resurrect_self';
    addMatchLog(matchLogs, room.id, `${player.name} granted deathrattle to ${buffTarget.name}`);
  }
}

/**
 * Gets total spell damage bonus from minions
 */
function getSpellDamage(player) {
  return player.battle.filter(c => c.spellDamage).reduce((sum, c) => sum + c.spellDamage, 0);
}

/**
 * Deals damage to a minion, handling divine shield
 */
function dealDamageToMinion(minion, damage, attacker, defender, matchLogs, room) {
  if (minion.divineShield) {
    minion.divineShield = false;
    addMatchLog(matchLogs, room.id, `${minion.name}'s Divine Shield blocked the damage`);
  } else {
    minion.health -= damage;
  }
}

/**
 * Cleans up dead minions and triggers deathrattles
 */
function cleanupDeadMinions(owner, opponent) {
  const deadOwner = owner.battle.filter(c => c.health <= 0);
  const deadOpponent = opponent.battle.filter(c => c.health <= 0);
  
  // Trigger deathrattles
  [...deadOwner, ...deadOpponent].forEach(minion => {
    if (minion.deathrattle) {
      handleDeathrattle(minion, owner, opponent);
    }
  });
  
  // Move to graveyard and remove from battle
  deadOwner.forEach(m => {
    owner.graveyard.push(m);
    owner.battle = owner.battle.filter(c => c.uid !== m.uid);
  });
  deadOpponent.forEach(m => {
    opponent.graveyard.push(m);
    opponent.battle = opponent.battle.filter(c => c.uid !== m.uid);
  });
}

/**
 * Handles deathrattle effects
 */
function handleDeathrattle(minion, owner, opponent) {
  if (minion.deathrattle === 'summon2_1_1') {
    // Summon two 1/1 wolves
    for (let i = 0; i < 2; i++) {
      owner.battle.push({
        name: 'Wolf Token',
        attack: 1,
        health: 1,
        maxHealth: 1,
        canAttack: false,
        taunt: false
      });
    }
  } else if (minion.deathrattle === 'resurrect_self') {
    // Resummon the minion with full health
    const resurrected = initializeCreature(minion);
    resurrected.health = resurrected.maxHealth;
    resurrected.canAttack = false;
    owner.battle.push(resurrected);
  } else if (minion.deathrattle === 'resurrect1') {
    // Summon a random 1-cost minion
    owner.battle.push({
      name: 'Skeleton',
      attack: 1,
      health: 1,
      maxHealth: 1,
      canAttack: false
    });
  }
}

/**
 * Handles battlecry effects
 */
function handleBattlecry(player, opponent, battlecryType, sourceMinion) {
  if (battlecryType === 'heal2') {
    player.heroHealth = Math.min(START_HP, player.heroHealth + 2);
  } else if (battlecryType === 'draw1') {
    const drawn = drawCard(player);
    if (drawn) {
      player.hand.push(drawn);
      player.cardsDrawnThisTurn++;
    }
  } else if (battlecryType === 'weapon2_2') {
    player.weapon = {
      name: 'Smith Hammer',
      attack: 2,
      durability: 2,
      uid: require('uuid').v4()
    };
  } else if (battlecryType === 'buff1_1') {
    // Buff a random friendly minion
    const targets = player.battle.filter(c => c.uid !== sourceMinion.uid);
    if (targets.length > 0) {
      const target = targets[0];
      target.attack += 1;
      target.health += 1;
      target.maxHealth = (target.maxHealth || target.health) + 1;
    }
  }
}

/**
 * Applies combo bonus to a minion
 */
function applyComboBonus(minion, comboEffect) {
  if (comboEffect === '+2/+2') {
    minion.attack += 2;
    minion.health += 2;
    minion.maxHealth = (minion.maxHealth || minion.health) + 2;
  }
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
