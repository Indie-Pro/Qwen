// TCG Battle Arena - Game Constants and Shared Types

const START_HP = 20;
const MAX_MANA = 10;
const START_HAND = 5;
const FORFEIT_GRACE_MS = 30000; // window to reconnect after disconnect
const MAX_MATCH_LOGS = 100; // Limit in-memory logs for performance
const PERSISTED_LOGS_LIMIT = 50; // Limit persisted logs

// Class hero powers, selectable in the lobby before a match
const HERO_POWERS = {
  mage:    { name: 'Fireblast',   desc: 'Deal 3 damage to the enemy hero',        action: 'damage', amount: 3, cost: 2 },
  priest:  { name: 'Restoration', desc: 'Restore 3 health to your hero',          action: 'heal',   amount: 3, cost: 2 },
  scholar: { name: 'Insight',     desc: 'Draw a card',                             action: 'draw',   amount: 1, cost: 2 }
};

const BOT_CLASSES = ['mage', 'priest', 'scholar'];

/**
 * Sanitizes a class selection, defaulting to 'mage' if invalid
 * @param {string} c - The class name to sanitize
 * @returns {string} - A valid class name
 */
function sanitizeClass(c) {
  return HERO_POWERS[c] ? c : 'mage';
}

module.exports = {
  START_HP,
  MAX_MANA,
  START_HAND,
  FORFEIT_GRACE_MS,
  MAX_MATCH_LOGS,
  PERSISTED_LOGS_LIMIT,
  HERO_POWERS,
  BOT_CLASSES,
  sanitizeClass
};
