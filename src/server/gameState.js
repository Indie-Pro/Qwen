// TCG Battle Arena - Player and Game State Management

const { v4: uuidv4 } = require('uuid');
const { START_HP, HERO_POWERS, sanitizeClass } = require('../shared/constants');
const CARDS = require('../shared/cards');

/**
 * Creates a new player object
 * @param {string} playerId - Unique player identifier
 * @param {string} name - Player display name
 * @param {boolean} isBot - Whether this is an AI bot
 * @param {string} heroClass - The player's chosen class
 * @returns {object} - Player state object
 */
function createPlayer(playerId, name, isBot = false, heroClass = 'mage') {
  return {
    id: playerId,
    name,
    isBot,
    heroClass: sanitizeClass(heroClass),
    hand: [],
    battle: [],
    deck: [],
    mana: 0,
    maxMana: 0,
    heroHealth: START_HP,
    heroPowerUsed: false,
    ws: null,
    weapon: null,
    graveyard: [],
    cardsDrawnThisTurn: 0,
    comboTriggered: false
  };
}

/**
 * Returns player state, hiding hand from opponents
 * @param {object} p - Player object
 * @param {string} viewerId - ID of the player viewing this state
 * @returns {object} - Sanitized player state
 */
function playerState(p, viewerId) {
  const isOwner = p.id === viewerId;
  return {
    id: p.id,
    name: p.name,
    isBot: !!p.isBot,
    heroClass: p.heroClass,
    hand: isOwner ? p.hand : Array.from({ length: p.hand.length }, () => ({ hidden: true })),
    battle: p.battle,
    mana: p.mana,
    maxMana: p.maxMana,
    heroHealth: p.heroHealth,
    heroPowerUsed: p.heroPowerUsed,
    deckCount: p.deck.length,
    weapon: p.weapon,
    graveyardCount: p.graveyard.length
  };
}

/**
 * Builds complete room state for a viewer
 * @param {object} room - Room object
 * @param {string} viewerId - ID of the player viewing this state
 * @returns {object} - Complete room state
 */
function buildRoomState(room, viewerId) {
  return {
    players: room.players.map(p => playerState(p, viewerId)),
    activePlayer: room.state.activePlayer,
    turn: room.state.turn
  };
}

/**
 * Creates a shuffled deck of 20 cards with unique IDs
 * @returns {Array} - Array of card objects with uids
 */
function drawDeck() {
  const d = [];
  for (let i = 0; i < 20; i++) {
    const base = CARDS[Math.floor(Math.random() * CARDS.length)];
    d.push({ ...base, uid: uuidv4() });
  }
  return d;
}

/**
 * Draws a card from a player's deck
 * @param {object} player - Player object
 * @returns {object|null} - Drawn card or null if deck is empty
 */
function drawCard(player) {
  return player.deck.pop() || null;
}

/**
 * Initializes a creature card for play
 * @param {object} card - Base card data
 * @returns {object} - Initialized creature with battle state
 */
function initializeCreature(card) {
  return {
    ...card,
    canAttack: !!card.charge,
    maxHealth: card.health,
    taunt: !!card.taunt,
    divineShield: !!card.divineShield,
    stealth: !!card.stealth,
    windfury: !!card.windfury,
    hasAttackedThisTurn: false
  };
}

module.exports = {
  createPlayer,
  playerState,
  buildRoomState,
  drawDeck,
  drawCard,
  initializeCreature
};
