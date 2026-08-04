// TCG Battle Arena - Bot AI

const { findPlayer, opponentOf } = require('./roomManager');
const { HERO_POWERS } = require('../shared/constants');

/**
 * Schedules a bot turn with a delay
 * @param {object} room - Room object
 * @param {Function} botTakeTurn - Function to execute bot turn
 * @param {number} delayMs - Delay in milliseconds
 */
function scheduleBotTurn(room, botTakeTurn, delayMs) {
  clearTimeout(room.botTimer);
  room.botTimer = setTimeout(() => botTakeTurn(room), delayMs);
}

/**
 * Executes a bot's turn logic
 * @param {object} room - Room object  
 * @param {Map} rooms - All active rooms
 * @param {Array} matchLogs - Match logs array
 * @param {Function} broadcastRoom - Function to broadcast room state
 * @param {Function} endGame - Function to end the game
 * @param {Function} onPlayCard - Function to play a card
 * @param {Function} onAttack - Function to attack
 * @param {Function} onUseHeroPower - Function to use hero power
 * @param {Function} onEndTurn - Function to end turn
 */
function botTakeTurn(room, rooms, matchLogs, broadcastRoom, endGame, onPlayCard, onAttack, onUseHeroPower, onEndTurn) {
  if (room.ended || !rooms.has(room.id)) return;
  
  const bot = findPlayer(room, room.state.activePlayer);
  if (!bot || !bot.isBot) return;
  
  const human = opponentOf(room, bot.id);

  // 1. Play spells: Firebolt to clear low-health creatures or finish enemy
  const firebolt = bot.hand.find(c => c.name === 'Firebolt');
  if (firebolt && bot.mana >= firebolt.cost) {
    const target = human.battle.find(c => c.health <= 2);
    if (target) {
      onPlayCard(rooms, matchLogs, broadcastRoom, endGame, bot.id, { cardUid: firebolt.uid, targetId: target.uid });
    } else if (human.heroHealth <= 2) {
      onPlayCard(rooms, matchLogs, broadcastRoom, endGame, bot.id, { cardUid: firebolt.uid, targetId: null });
    }
  }
  
  if (room.ended) return;
  
  const salve = bot.hand.find(c => c.name === 'Healing Salve');
  if (salve && bot.mana >= salve.cost && bot.heroHealth <= 12) {
    onPlayCard(rooms, matchLogs, broadcastRoom, endGame, bot.id, { cardUid: salve.uid, targetId: null });
  }

  // 2. Play creatures (cheapest first, while affordable)
  if (!room.ended) {
    const creatures = bot.hand
      .filter(c => c.type === 'creature' && c.cost <= bot.mana)
      .sort((a, b) => a.cost - b.cost);
    
    for (const card of creatures) {
      if (room.ended) return;
      onPlayCard(rooms, matchLogs, broadcastRoom, endGame, bot.id, { cardUid: card.uid, targetId: null });
    }
  }

  // 3. Attack: taunt creatures first, then face
  if (!room.ended) {
    for (const creature of [...bot.battle]) {
      if (room.ended) return;
      if (creature.canAttack === false) continue;
      
      const taunts = human.battle.filter(c => c.taunt);
      if (taunts.length) {
        onAttack(rooms, matchLogs, broadcastRoom, endGame, bot.id, { 
          creatureUid: creature.uid, 
          targetId: taunts[0].uid 
        });
      } else {
        onAttack(rooms, matchLogs, broadcastRoom, endGame, bot.id, { 
          creatureUid: creature.uid, 
          targetId: null 
        });
      }
    }
  }

  // 4. Hero power if mana allows (class-appropriate)
  const power = HERO_POWERS[bot.heroClass] || HERO_POWERS.mage;
  if (!room.ended && bot.mana >= power.cost && !bot.heroPowerUsed) {
    const worthIt = power.action === 'damage' ? human.heroHealth > 0
      : power.action === 'heal' ? bot.heroHealth <= 14
      : bot.hand.length < 8;
    
    if (worthIt) {
      onUseHeroPower(rooms, matchLogs, broadcastRoom, endGame, bot.id);
    }
  }

  // 5. End turn
  if (!room.ended) {
    onEndTurn(rooms, matchLogs, broadcastRoom, bot.id);
  }
}

module.exports = {
  scheduleBotTurn,
  botTakeTurn
};
