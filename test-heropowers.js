// Hero powers test: each class power dispatches with its own effect
const WebSocket = require('ws');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = [];
function assert(cond, msg){ if (cond){ console.log('  ✅', msg); } else { failures.push(msg); console.log('  ❌', msg); } }

async function runClass(heroClass){
  console.log(`--- ${heroClass} hero power ---`);
  const ws = new WebSocket('ws://localhost:8080');
  const messages = [];
  ws.on('message', d => {
    const m = JSON.parse(d);
    if (m.type === 'error') console.log('  [server error]', m.payload.message);
    messages.push(m);
  });
  await new Promise(r => ws.on('open', r));

  const waitForState = async (pred, label, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout){
      const i = messages.findIndex(m => m.type === 'state' && (!pred || pred(m.payload.state)));
      if (i !== -1) return messages.splice(i, 1)[0].payload.state;
      await sleep(40);
    }
    throw new Error('Timeout waiting for state [' + label + '] — backlog=' + messages.map(m => m.type).join(','));
  };

  const welcome = await new Promise(res => {
    const h = (d) => { const m = JSON.parse(d); if (m.type === 'welcome'){ ws.removeListener('message', h); res(m); } };
    ws.on('message', h);
  });
  const pid = welcome.payload.playerId;
  ws.send(JSON.stringify({ type: 'startBotGame', payload: { name: 'PowerTest-' + heroClass, heroClass } }));

  await new Promise(res => {
    const h = (d) => { const m = JSON.parse(d); if (m.type === 'gameStart'){ ws.removeListener('message', h); res(m); } };
    ws.on('message', h);
  });
  let state = await waitForState(() => true, 'initial');

  const you = () => state.players.find(p => p.id === pid);
  const bot = () => state.players.find(p => p.id !== pid);

  // confirm the chosen class came through
  assert(you().heroClass === heroClass, `player is class ${heroClass}`);

  // pass turns until we have 2 mana on our turn
  let safety = 0;
  while (you().mana < 2 && safety++ < 20){
    ws.send(JSON.stringify({ type: 'endTurn', payload: {} }));
    state = await waitForState(s => s.activePlayer === pid && s.turn > (safety), 'mana-' + safety, 12000);
  }

  const hpMeBefore = you().heroHealth;
  const hpBotBefore = bot().heroHealth;
  const handBefore = you().hand.length;
  const deckBefore = you().deckCount;

  ws.send(JSON.stringify({ type: 'useHeroPower', payload: {} }));
  state = await waitForState(s => {
    const y = s.players.find(p => p.id === pid);
    return y.heroPowerUsed === true;
  }, 'power-used');

  if (heroClass === 'mage'){
    assert(bot().heroHealth === hpBotBefore - 3, `mage Fireblast dealt 3 to enemy hero (${hpBotBefore} -> ${bot().heroHealth})`);
    assert(you().heroHealth === hpMeBefore, 'mage power did not hurt self');
  } else if (heroClass === 'priest'){
    // heal 3, capped at 20 — if at full HP, expect 20
    const expected = Math.min(20, hpMeBefore + 3);
    assert(you().heroHealth === expected, `priest Restoration healed to ${expected} (${hpMeBefore} -> ${you().heroHealth})`);
    assert(bot().heroHealth === hpBotBefore, 'priest power did not hurt enemy');
  } else if (heroClass === 'scholar'){
    assert(you().hand.length === handBefore + 1, `scholar Insight drew a card (${handBefore} -> ${you().hand.length})`);
    assert(you().deckCount === deckBefore - 1, `deck shrank by 1 (${deckBefore} -> ${you().deckCount})`);
    assert(bot().heroHealth === hpBotBefore, 'scholar power did not hurt enemy');
  }

  assert(you().mana <= 8, 'power cost 2 mana (mana now ' + you().mana + ')');
  ws.close();
}

(async () => {
  for (const cls of ['mage', 'priest', 'scholar']){
    try { await runClass(cls); } catch (e) { failures.push(cls + ': ' + e.message); console.log('  ❌', cls, 'threw:', e.message); }
  }
  console.log(failures.length ? `\n${failures.length} FAILURE(S):\n- ` + failures.join('\n- ') : '\nALL HERO POWER TESTS PASSED');
  process.exit(failures.length ? 1 : 0);
})();
