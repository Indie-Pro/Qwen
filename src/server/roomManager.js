// TCG Battle Arena - Room and Matchmaking Management

const { createPlayer, buildRoomState } = require('./gameState');
const { START_HAND, HERO_POWERS, BOT_CLASSES } = require('../shared/constants');
const { drawDeck, drawCard } = require('./gameState');

/**
 * Creates an empty initial game state
 * @returns {object} - Initial state object
 */
function createInitialState() {
  return { players: [], activePlayer: null, turn: 0 };
}

/**
 * Creates a new room
 * @param {string} roomId - Unique room identifier
 * @returns {object} - New room object
 */
function createRoom(roomId) {
  return { 
    id: roomId, 
    players: [], 
    state: createInitialState(), 
    ended: false 
  };
}

/**
 * Finds a room by player ID
 * @param {Map} rooms - Map of all rooms
 * @param {string} playerId - Player ID to search for
 * @returns {object|null} - Room object or null if not found
 */
function findRoomByPlayerId(rooms, playerId) {
  for (const room of rooms.values()) {
    if (room.players.some(p => p.id === playerId)) return room;
  }
  return null;
}

/**
 * Finds a player in a room
 * @param {object} room - Room object
 * @param {string} playerId - Player ID to find
 * @returns {object|undefined} - Player object or undefined
 */
function findPlayer(room, playerId) {
  return room.players.find(p => p.id === playerId);
}

/**
 * Gets the opponent of a player in a room
 * @param {object} room - Room object
 * @param {string} playerId - Player ID
 * @returns {object|undefined} - Opponent player object
 */
function opponentOf(room, playerId) {
  return room.players.find(p => p.id !== playerId);
}

/**
 * Joins a player to a room
 * @param {object} room - Room object
 * @param {object} player - Player object
 * @returns {boolean} - True if join successful, false if room full
 */
function joinRoom(room, player) {
  if (room.players.length >= 2) return false;
  room.players.push(player);
  return true;
}

/**
 * Starts a bot vs player game
 * @param {string} roomId - Room ID
 * @param {object} player - Human player object
 * @returns {object} - Room with bot added
 */
function createBotGame(roomId, player) {
  const room = createRoom(roomId);
  const botClass = BOT_CLASSES[Math.floor(Math.random() * BOT_CLASSES.length)];
  const bot = createPlayer(
    require('uuid').v4(), 
    'Bot', 
    true, 
    botClass
  );
  room.players.push(player, bot);
  return room;
}

module.exports = {
  createInitialState,
  createRoom,
  findRoomByPlayerId,
  findPlayer,
  opponentOf,
  joinRoom,
  createBotGame
};
