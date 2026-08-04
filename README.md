# ⚔️ TCG Battle Arena

A full-featured multiplayer Trading Card Game prototype with WebSocket support, matchmaking, bot AI, and persistent storage.

## Features Implemented

### Core Gameplay ✅
- **Play Cards**: Click or drag cards from hand to battlefield (pays mana cost)
- **Attack Resolution**: Select creatures to attack opponent creatures or face
- **Life Totals**: Both players start at 20 HP, displayed with hero avatars
- **Win/Loss Detection**: Game ends when HP reaches 0, opponent disconnects, or deck out
- **Turn System**: Mana crystals increase each turn (max 10), draw phase, attack phase
- **Taunt Mechanic**: Must attack taunt creatures before going face
- **Charge Keyword**: Creatures with Charge can attack immediately
- **Hero Power**: 2 mana ability that deals 1 damage to opponent
- **Spell Targeting**: Firebolt requires target selection

### Enhanced UI ✅
- **Clickable Cards**: Full interaction with hover effects and animations
- **Drag & Drop**: Drag cards to play, creatures to attack
- **Animations**: Card hover effects, turn indicator pulse, attack glow
- **Tooltips**: Hover over cards to see detailed information
- **Responsive Design**: Works on desktop and tablet
- **Visual Feedback**: Turn indicators, mana crystals, health displays

### Multiplayer Features ✅
- **Matchmaking Queue**: Find random opponents automatically
- **Custom Rooms**: Create private rooms with room codes
- **Reconnection Handling**: Rejoin games after disconnection (60s window)
- **Disconnect Detection**: Automatic loss for disconnected players

### Persistence ✅
- **Save Decks**: Store custom deck configurations
- **Match Logs**: View history of all played games
- **Data Storage**: JSON files in `/data` directory

### Single Player ✅
- **Bot AI**: Simple AI that plays creatures and attacks intelligently
- **Practice Mode**: Test strategies against the bot

### Deployment Ready ✅
- **Dockerfile**: Containerized deployment
- **Static File Server**: Built-in HTTP server on port 3000
- **WebSocket Server**: Real-time communication on port 8080
- **Render/Heroku Compatible**: Standard Node.js setup

## Quick Start

### Local Development
```bash
npm install
npm start
```
Then open http://localhost:3000 in your browser.

### Docker Deployment
```bash
docker build -t tcg-battle-arena .
docker run -p 3000:3000 -p 8080:8080 tcg-battle-arena
```

### Deploy to Render
1. Push code to GitHub
2. Create new Web Service on Render
3. Set build command: `npm install`
4. Set start command: `npm start`
5. Add environment variables if needed

## How to Play

1. **Connect** to the server
2. **Choose mode**: 
   - Play vs Bot (single player)
   - Find Match (matchmaking)
   - Create/Join Room (custom game)
3. **Your Turn**:
   - Click cards to play them (costs mana)
   - Click creatures to select attack target
   - Use Hero Power for 1 damage (costs 2 mana)
4. **End Turn** when done
5. **Win** by reducing opponent's health to 0!

## Card Types

- **Creature**: Attack/Health stats, can attack once per turn
- **Spell**: One-time effects (Firebolt, Healing Salve)

## Keywords

- **Charge**: Can attack the same turn it's played
- **Taunt**: Opponent must attack this creature first

## Architecture

```
┌─────────────┐     WebSocket      ┌─────────────┐
│   Browser   │ ◄───────►         │   Node.js   │
│   Client    │     Port 8080      │   Server    │
├─────────────┤                    ├─────────────┤
│ HTML/CSS/JS │                    │ server.js   │
│ - Game UI   │                    │ - Game Logic│
│ - Drag/Drop │                    │ - Matchmaking│
│ - Tooltips  │                    │ - Bot AI    │
└─────────────┘                    │ - Persistence│
                                   └─────────────┘
                                          │
                                   ┌──────▼──────┐
                                   │ /data       │
                                   │ - decks.json│
                                   │ - match_logs│
                                   └─────────────┘
```

## API Messages

### Client → Server
- `createRoom`, `joinRoom`: Room management
- `findMatch`, `cancelMatchmaking`: Matchmaking
- `startBotGame`: Practice mode
- `playCard`: Play a card from hand
- `attack`: Attack with a creature
- `useHeroPower`: Use hero ability
- `reconnect`: Rejoin after disconnect
- `saveDeck`, `getDeck`: Deck persistence
- `getMatchLogs`: View match history

### Server → Client
- `welcome`, `rooms`: Lobby updates
- `gameStart`, `state`: Game state updates
- `gameOver`: Match result
- `opponentDisconnected`, `opponentReconnected`: Connection status
- `deckSaved`, `deckList`, `matchLogs`: Persistence data

## Tech Stack

- **Frontend**: Vanilla JavaScript, CSS3 Animations
- **Backend**: Node.js, WebSocket (ws library)
- **Storage**: JSON file persistence
- **Deployment**: Docker, compatible with Render/Heroku

## License

MIT - Free for educational and personal use
