// Rules test: play card, charge attack, hero power, firebolt
const WebSocket = require('ws');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failures = [];
function assert(cond, msg){ if (cond){ console.log('  ✅', msg); } else { failures.push(msg); console.log('  ❌', msg); } }

async function main(){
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
  ws.send(JSON.stringify({ type: 'startBotGame', payload: { name: 'RulesTest', heroClass: 'mage' } }));

  await new Promise(res => {
    const h = (d) => { const m = JSON.parse(d); if (m.type === 'gameStart'){ ws.removeListener('message', h); res(m); } };
    ws.on('message', h);
  });
  let state = await waitForState(() => true, 'initial');

  const you = () => state.players.find(p => p.id === pid);
  const bot = () => state.players.find(p => p.id !== pid);

  // --- Turn 1: play the cheapest creature we can afford ---
  const affordable = you().hand
    .filter(c => c.type === 'creature' && c.cost <= you().mana)
    .sort((a, b) => a.cost - b.cost);
  if (affordable.length){
    const card = affordable[0];
    ws.send(JSON.stringify({ type: 'playCard', payload: { cardUid: card.uid, targetId: null } }));
    state = await waitForState(s => {
      const y = s.players.find(p => p.id === pid);
      return y.battle.length === 1;
    }, 'creature-on-board');
    const played = you().battle[0];
    assert(!!played, 'creature is on board');
    assert(played.canAttack === !!card.charge, card.charge ? 'charge creature can attack same turn' : 'creature without charge has summoning sickness');
  } else {
    console.log('  (no affordable creature in opening hand)');
  }

  // --- End turn; wait for bot to finish; come back ---
  ws.send(JSON.stringify({ type: 'endTurn', payload: {} }));
  state = await waitForState(s => s.activePlayer === pid && s.turn >= 3, 'back-to-us', 12000);
  const hpBotBefore = bot().heroHealth;

  // --- Hero power (mage Fireblast, 3 damage) with 2 mana ---
  if (you().mana >= 2){
    ws.send(JSON.stringify({ type: 'useHeroPower', payload: {} }));
    state = await waitForState(s => {
      const b = s.players.find(p => p.id !== pid);
      return b.heroHealth < hpBotBefore;
    }, 'hero-power');
    assert(bot().heroHealth === hpBotBefore - 3, 'mage hero power dealt 3 damage (got ' + (hpBotBefore - bot().heroHealth) + ')');
  } else {
    console.log('  (only ' + you().mana + ' mana — hero power skipped)');
  }

  // --- Play Brawler (if affordable) and attack face ---
  const brawler = you().hand.find(c => c.name === 'Brawler' && c.cost <= you().mana);
  if (brawler){
    ws.send(JSON.stringify({ type: 'playCard', payload: { cardUid: brawler.uid, targetId: null } }));
    state = await waitForState(s => {
      const y = s.players.find(p => p.id === pid);
      return y.battle.some(c => c.name === 'Brawler');
    }, 'brawler-played');
    const myBrawler = you().battle.find(c => c.name === 'Brawler');
    assert(myBrawler.canAttack === true, 'Brawler (Charge) can attack same turn');
    if (myBrawler){
      const botHp = bot().heroHealth;
      ws.send(JSON.stringify({ type: 'attack', payload: { creatureUid: myBrawler.uid, targetId: null } }));
      state = await waitForState(s => s.players.find(p => p.id !== pid).heroHealth < botHp, 'brawler-attack');
      assert(bot().heroHealth === botHp - 3, `Brawler dealt 3 to face (bot hp ${bot().heroHealth})`);
    }
  } else {
    console.log('  (no affordable Brawler — charge attack skipped)');
  }

  // --- Firebolt: kill a bot creature with <=3 hp ---
  const bolt = you().hand.find(c => c.name === 'Firebolt' && c.cost <= you().mana);
  const target = bot().battle.find(c => c.health <= 3);
  if (bolt && target){
    const hpBefore = target.health;
    ws.send(JSON.stringify({ type: 'playCard', payload: { cardUid: bolt.uid, targetId: target.uid } }));
    state = await waitForState(s => {
      const b = s.players.find(p => p.id !== pid);
      const t = b.battle.find(c => c.uid === target.uid);
      return t ? t.health < hpBefore : true;
    }, 'firebolt');
    const stillThere = bot().battle.find(c => c.uid === target.uid);
    assert(hpBefore > 3 ? (stillThere && stillThere.health === hpBefore - 3) : !stillThere,
      hpBefore > 3 ? 'firebolt dealt 3 to creature' : 'firebolt killed creature (hp ' + hpBefore + ')');
  } else {
    console.log('  (no firebolt/valid target — firebolt test skipped)');
  }

  ws.close();
  console.log(failures.length ? `\n${failures.length} FAILURE(S):\n- ` + failures.join('\n- ') : '\nALL RULES TESTS PASSED');
  process.exit(failures.length ? 1 : 0);
}

main().catch(e => { console.error('THREW:', e.message); process.exit(1); });
