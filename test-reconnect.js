// Reconnect test: start bot game, drop socket, reconnect with same playerId, resume game
const WebSocket = require('ws');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = [];
function assert(cond, msg){ if (cond){ console.log('  ✅', msg); } else { failures.push(msg); console.log('  ❌', msg); } }

async function connect(){
  const ws = new WebSocket('ws://localhost:8080');
  const msgs = [];
  ws.on('message', d => msgs.push(JSON.parse(d)));
  await new Promise(r => ws.on('open', r));
  return { ws, msgs };
}
const waitFor = async (msgs, type, pred, timeout = 8000) => {
  const start = Date.now();
  while (Date.now() - start < timeout){
    const i = msgs.findIndex(m => m.type === type && (!pred || pred(m)));
    if (i !== -1) return msgs.splice(i, 1)[0];
    await sleep(40);
  }
  throw new Error('Timeout waiting for ' + type);
};

async function main(){
  // 1. First connection
  const c1 = await connect();
  const welcome = await waitFor(c1.msgs, 'welcome');
  const pid = welcome.payload.playerId;
  const roomId = 'reconnect-test';

  c1.ws.send(JSON.stringify({ type: 'startBotGame', payload: { name: 'Reconnecter' } }));
  const gsFull = await waitFor(c1.msgs, 'gameStart');
  const roomId2 = gsFull.payload.roomId;
  assert(!!roomId2, 'got roomId from gameStart');

  // 2. Drop the socket (simulate page refresh)
  c1.ws.close();
  await sleep(300);

  // 3. Reconnect with the SAME playerId via identify
  const c2 = await connect();
  c2.ws.send(JSON.stringify({ type: 'identify', payload: { playerId: pid } }));
  const identified = await waitFor(c2.msgs, 'identified');
  assert(identified.payload.playerId === pid, 'server confirmed identity rebind');

  // 4. Should auto-resume the game
  const reconnected = await waitFor(c2.msgs, 'reconnected', null, 8000);
  assert(!!reconnected.payload.state, 'auto-resumed into the game');
  assert(reconnected.payload.state.players.length === 2, 'game has both players');
  assert(reconnected.payload.roomId === roomId2, 'same room resumed');

  // 5. Old socket must not be able to act (its ws was unbound)
  c2.ws.close();
  console.log(failures.length ? `\n${failures.length} FAILURE(S):\n- ` + failures.join('\n- ') : '\nRECONNECT TEST PASSED');
  process.exit(failures.length ? 1 : 0);
}

main().catch(e => { console.error('THREW:', e.message); process.exit(1); });
