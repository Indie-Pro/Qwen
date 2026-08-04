// End-to-end test: bot game flow + matchmaking flow
const WebSocket = require('ws');
const URL = 'ws://localhost:8080';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let failures = [];
function assert(cond, msg){ if (cond){ console.log('  ✅', msg); } else { failures.push(msg); console.log('  ❌', msg); } }

async function botGameTest(){
  console.log('--- Bot game test ---');
  const ws = new WebSocket(URL);
  const messages = [];
  ws.on('message', d => messages.push(JSON.parse(d)));
  await new Promise(r => ws.on('open', r));

  let playerId;
  const waitFor = async (type, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout){
      const m = messages.find(x => x.type === type);
      if (m){ messages.splice(messages.indexOf(m), 1); return m; }
      await sleep(50);
    }
    throw new Error('Timed out waiting for ' + type);
  };

  const welcome = await waitFor('welcome');
  playerId = welcome.payload.playerId;

  ws.send(JSON.stringify({ type: 'startBotGame', payload: { name: 'TestPlayer' } }));
  const gs = await waitFor('gameStart');
  messages.length = 0; // drop the initial broadcastRoom 'state' sent at game start
  assert(gs.payload.isBotGame === true, 'gameStart isBotGame flag');
  assert(gs.payload.state.players.length === 2, 'two players in state');
  const me = gs.payload.state.players.find(p => p.id === playerId);
  assert(me && me.mana === 1 && me.maxMana === 1, 'first player has 1 mana');
  assert(me.hand.length === 5, 'starting hand of 5');
  const deckCount = me.deckCount;
  assert(typeof deckCount === 'number' && deckCount > 0, 'deckCount present');

  // Play first affordable creature
  const creature = me.hand.find(c => c.type === 'creature' && c.cost <= me.mana);
  if (creature){
    ws.send(JSON.stringify({ type: 'playCard', payload: { cardUid: creature.uid, targetId: null } }));
    await sleep(200);
    const st = await waitFor('state');
    const me2 = st.payload.state.players.find(p => p.id === playerId);
    assert(me2.battle.length === 1, 'creature played to battlefield');
    assert(me2.battle[0].maxHealth !== undefined, 'maxHealth set on creature');
  } else {
    console.log('  (no affordable creature in hand — skipping play test)');
  }

  // End turn, bot should act and end its turn back to us
  ws.send(JSON.stringify({ type: 'endTurn', payload: {} }));
  const state1 = await waitFor('state');
  assert(state1.payload.state.activePlayer !== playerId, 'turn passed to bot');
  assert(state1.payload.state.turn === 2, 'turn counter incremented');

  // Wait for bot to finish its turn (should return to us within ~6s)
  let backToUs = null;
  const start = Date.now();
  while (Date.now() - start < 10000){
    const m = messages.find(x => x.type === 'state' && x.payload.state.activePlayer === playerId);
    if (m){ backToUs = m; break; }
    await sleep(100);
  }
  assert(!!backToUs, 'bot ended its turn back to us');
  if (backToUs){
    const bot = backToUs.payload.state.players.find(p => p.id !== playerId);
    console.log('  Bot health after its turn:', bot.heroHealth, '| bot board:', bot.battle.map(c=>c.name).join(', ') || 'empty');
    assert(backToUs.payload.state.turn >= 3, 'turn advanced');
  }

  ws.close();
  return { ok: true };
}

async function matchmakingTest(){
  console.log('--- Matchmaking test (2 clients) ---');
  const a = new WebSocket(URL);
  const b = new WebSocket(URL);
  const ma = [], mb = [];
  a.on('message', d => ma.push(JSON.parse(d)));
  b.on('message', d => mb.push(JSON.parse(d)));
  await Promise.all([new Promise(r => a.on('open', r)), new Promise(r => b.on('open', r))]);

  await sleep(200);
  a.send(JSON.stringify({ type: 'findMatch', payload: { name: 'Alice' } }));
  await sleep(200);
  const startedA = ma.some(m => m.type === 'matchmakingStarted');
  assert(startedA, 'matchmakingStarted sent to A');

  b.send(JSON.stringify({ type: 'findMatch', payload: { name: 'Bob' } }));
  const waitG = async (msgs) => {
    const start = Date.now();
    while (Date.now() - start < 5000){
      const m = msgs.find(x => x.type === 'gameStart');
      if (m) return m;
      await sleep(50);
    }
    return null;
  };
  const gsA = await waitG(ma);
  const gsB = await waitG(mb);
  assert(!!gsA && !!gsB, 'both clients got gameStart');
  if (gsA && gsB){
    assert(gsA.payload.state.players.length === 2 && gsB.payload.state.players.length === 2, 'matched 2 players');
    assert(gsA.payload.state.activePlayer === gsB.payload.state.activePlayer, 'same active player');
    const names = gsA.payload.state.players.map(p => p.name).sort();
    assert(names[0] === 'Alice' && names[1] === 'Bob', 'player names in match');
  }
  a.close(); b.close();
  return { ok: true };
}

(async () => {
  try { await botGameTest(); } catch (e) { failures.push('botGameTest: ' + e.message); console.log('  ❌ botGameTest threw:', e.message); }
  try { await matchmakingTest(); } catch (e) { failures.push('matchmakingTest: ' + e.message); console.log('  ❌ matchmakingTest threw:', e.message); }
  console.log(failures.length ? `\n${failures.length} FAILURE(S):\n- ` + failures.join('\n- ') : '\nALL TESTS PASSED');
  process.exit(failures.length ? 1 : 0);
})();
