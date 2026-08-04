# TCG Battle Arena - Refactored Codebase

This document describes the refactoring changes made to improve code organization, maintainability, and extensibility.

## Project Structure

### Before (Monolithic)
```
/workspace
├── server.js       (664 lines - all server logic in one file)
├── client.js       (1385 lines)
├── cards.json
├── package.json
└── ...
```

### After (Modular)
```
/workspace
├── src/
│   ├── shared/
│   │   ├── constants.js    # Game constants and shared utilities
│   │   └── cards.js        # Card database
│   ├── server/
│   │   ├── index.js        # Main server entry point & WebSocket handling
│   │   ├── gameState.js    # Player and game state management
│   │   ├── roomManager.js  # Room and matchmaking logic
│   │   ├── actions.js      # Game actions (play card, attack, hero power)
│   │   └── botAI.js        # Bot AI logic
│   └── client/             # (Future: refactored client code)
├── server.js               # Legacy server (preserved for compatibility)
├── client.js
├── cards.json              # Legacy (now using src/shared/cards.js)
├── package.json            # Updated with new start script
└── ...
```

## Module Breakdown

### `src/shared/constants.js`
- **Purpose**: Centralized game constants and shared utilities
- **Exports**:
  - `START_HP`, `MAX_MANA`, `START_HAND`, `FORFEIT_GRACE_MS`
  - `HERO_POWERS` - Hero class abilities configuration
  - `BOT_CLASSES` - Available classes for bots
  - `sanitizeClass()` - Input validation helper

### `src/shared/cards.js`
- **Purpose**: Single source of truth for card definitions
- **Benefits**: Easy to add/modify cards without touching game logic

### `src/server/gameState.js`
- **Purpose**: Player creation and state management
- **Key Functions**:
  - `createPlayer()` - Initialize player objects
  - `playerState()` - Generate sanitized player state (hides opponent's hand)
  - `buildRoomState()` - Assemble complete room state for a viewer
  - `drawDeck()` / `drawCard()` - Deck management
  - `initializeCreature()` - Prepare creatures for battle

### `src/server/roomManager.js`
- **Purpose**: Room lifecycle and player matching
- **Key Functions**:
  - `createRoom()` / `createInitialState()` - Room setup
  - `findRoomByPlayerId()` / `findPlayer()` - Lookup utilities
  - `opponentOf()` - Get opposing player
  - `joinRoom()` - Player join logic
  - `createBotGame()` - Bot match setup

### `src/server/actions.js`
- **Purpose**: Core game actions with validation
- **Key Functions**:
  - `send()` - WebSocket message helper
  - `addMatchLog()` - Match logging
  - `endTurn()` - Turn transition logic
  - `useHeroPower()` - Hero power activation
  - `playCard()` - Card playing with target validation
  - `attack()` - Combat resolution with taunt rules

### `src/server/botAI.js`
- **Purpose**: AI bot decision making
- **Key Functions**:
  - `scheduleBotTurn()` - Delayed bot action scheduling
  - `botTakeTurn()` - Complete turn logic (spells, creatures, attacks, hero power)

### `src/server/index.js`
- **Purpose**: Server entry point, WebSocket handling, and orchestration
- **Responsibilities**:
  - WebSocket server setup
  - Connection handling
  - Message routing
  - Static file serving
  - Persistence (deck/match log storage)
  - Matchmaking queue management
  - Game lifecycle coordination

## Benefits of Refactoring

### 1. **Separation of Concerns**
Each module has a single, well-defined responsibility, making the code easier to understand and modify.

### 2. **Testability**
Individual modules can be unit tested in isolation without spinning up the entire server.

### 3. **Maintainability**
- Bug fixes are localized to specific modules
- New features can be added without modifying unrelated code
- Clear module boundaries reduce merge conflicts

### 4. **Extensibility**
- Adding new card types or game mechanics only requires changes to relevant modules
- Bot AI can be improved independently
- Multiple bot strategies could be implemented as separate modules

### 5. **Documentation**
- JSDoc comments provide inline documentation
- Module exports serve as clear APIs
- Each file has a clear purpose stated at the top

## Running the Server

### New Refactored Server
```bash
npm start
# or
node src/server/index.js
```

### Legacy Server (preserved for compatibility)
```bash
npm run start:legacy
# or
node server.js
```

## Migration Notes

- The original `server.js` remains unchanged for backward compatibility
- `cards.json` is still used by the legacy server; the refactored version uses `src/shared/cards.js`
- Client-side code (`client.js`) remains unchanged and works with both server versions
- All existing WebSocket message types and protocols are preserved

## Future Improvements

1. **Client Refactoring**: Apply similar modularization to `client.js`
2. **TypeScript Migration**: Add type safety with TypeScript
3. **Unit Tests**: Add comprehensive test coverage for each module
4. **Database Integration**: Replace JSON file persistence with a proper database
5. **Configuration**: Externalize configuration (ports, game rules) to environment variables or config files
