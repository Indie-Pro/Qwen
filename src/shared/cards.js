// TCG Battle Arena - Card Database

const CARDS = [
  // Creatures - Basic
  { name: 'Footman', type: 'creature', cost: 1, attack: 1, health: 2, rarity: 'common' },
  { name: 'Knight', type: 'creature', cost: 3, attack: 3, health: 3, rarity: 'common' },
  { name: 'Champion', type: 'creature', cost: 5, attack: 5, health: 5, rarity: 'rare' },
  { name: 'Dragon', type: 'creature', cost: 7, attack: 7, health: 7, rarity: 'legendary' },
  { name: 'Goblin', type: 'creature', cost: 2, attack: 2, health: 1, rarity: 'common' },
  { name: 'Archer', type: 'creature', cost: 2, attack: 2, health: 2, rarity: 'common' },
  { name: 'Mage Apprentice', type: 'creature', cost: 2, attack: 2, health: 2, spellDamage: 1, rarity: 'rare' },
  { name: 'Guardian', type: 'creature', cost: 4, attack: 3, health: 5, taunt: true, rarity: 'common' },
  { name: 'Berserker', type: 'creature', cost: 4, attack: 5, health: 3, charge: true, rarity: 'rare' },
  { name: 'Assassin', type: 'creature', cost: 3, attack: 4, health: 2, stealth: true, rarity: 'rare' },
  { name: 'Healer', type: 'creature', cost: 3, attack: 2, health: 4, battlecry: 'heal2', rarity: 'common' },
  { name: 'War Golem', type: 'creature', cost: 6, attack: 6, health: 6, rarity: 'common' },
  
  // Creatures - Keywords
  { name: 'Shield Bearer', type: 'creature', cost: 2, attack: 1, health: 3, divineShield: true, taunt: true, rarity: 'rare' },
  { name: 'Windfury Harpy', type: 'creature', cost: 5, attack: 4, health: 5, windfury: true, rarity: 'epic' },
  { name: 'Spectral Wolf', type: 'creature', cost: 3, attack: 3, health: 3, stealth: true, deathrattle: 'summon2_1_1', rarity: 'rare' },
  { name: 'Battle Rager', type: 'creature', cost: 3, attack: 4, health: 3, battlecry: 'draw1', rarity: 'rare' },
  { name: 'Combo Striker', type: 'creature', cost: 2, attack: 2, health: 2, combo: '+2/+2', rarity: 'rare' },
  { name: 'Necromancer', type: 'creature', cost: 5, attack: 3, health: 5, deathrattle: 'resurrect1', rarity: 'epic' },
  { name: 'Weaponsmith', type: 'creature', cost: 4, attack: 2, health: 4, battlecry: 'weapon2_2', rarity: 'rare' },
  { name: 'Shadow Assassin', type: 'creature', cost: 4, attack: 5, health: 4, stealth: true, combo: 'destroy_minion', rarity: 'epic' },
  { name: 'Paladin Champion', type: 'creature', cost: 4, attack: 3, health: 4, divineShield: true, battlecry: 'buff1_1', rarity: 'epic' },
  { name: 'Phoenix', type: 'creature', cost: 6, attack: 5, health: 6, deathrattle: 'resurrect_self', rarity: 'legendary' },
  
  // Spells - Direct Damage
  { name: 'Firebolt', type: 'spell', cost: 2, effect: 'Deal 3 damage', target: 'any', rarity: 'common' },
  { name: 'Fireball', type: 'spell', cost: 4, effect: 'Deal 6 damage', target: 'any', rarity: 'rare' },
  { name: 'Hellfire', type: 'spell', cost: 5, effect: 'Deal 3 damage to all characters', target: 'aoe_all', rarity: 'epic' },
  { name: 'Arcane Explosion', type: 'spell', cost: 3, effect: 'Deal 2 damage to all enemy minions', target: 'aoe_enemy', rarity: 'common' },
  { name: 'Assassinate', type: 'spell', cost: 5, effect: 'Destroy an enemy minion', target: 'enemy_minion', rarity: 'rare' },
  
  // Spells - Healing & Buffs
  { name: 'Healing Salve', type: 'spell', cost: 2, effect: 'Restore 3 health', target: 'hero', rarity: 'common' },
  { name: 'Greater Heal', type: 'spell', cost: 5, effect: 'Restore 8 health', target: 'any', rarity: 'rare' },
  { name: 'Power Word', type: 'spell', cost: 2, effect: 'Give a minion +2/+6', target: 'minion', buff: { attack: 2, health: 6 }, rarity: 'common' },
  { name: 'Blessing of Kings', type: 'spell', cost: 4, effect: 'Give a minion +4/+4', target: 'minion', buff: { attack: 4, health: 4 }, rarity: 'rare' },
  { name: 'Inner Fire', type: 'spell', cost: 3, effect: 'Set minion attack equal to health', target: 'minion', effectType: 'set_attack_to_health', rarity: 'epic' },
  
  // Spells - Card Draw & Resurrection
  { name: 'Arcane Intellect', type: 'spell', cost: 3, effect: 'Draw 2 cards', target: 'self', drawCount: 2, rarity: 'common' },
  { name: 'Divine Favor', type: 'spell', cost: 4, effect: 'Draw until you have 3 cards', target: 'self', drawToCount: 3, rarity: 'rare' },
  { name: 'Ancestral Spirit', type: 'spell', cost: 2, effect: 'Give a minion \"Deathrattle: Resummon this minion\"', target: 'minion', effectType: 'grant_deathrattle_resurrect', rarity: 'epic' },
  { name: 'Resurrection', type: 'spell', cost: 3, effect: 'Summon a random friendly minion that died this game', target: 'self', effectType: 'resurrect_random', rarity: 'rare' },
  { name: 'Reincarnate', type: 'spell', cost: 2, effect: 'Destroy a minion, then return it to life with full health', target: 'friendly_minion', effectType: 'reincarnate', rarity: 'common' },
  
  // Spells - Weapons
  { name: 'Equip Dagger', type: 'spell', cost: 2, effect: 'Equip a 1/2 dagger', target: 'self', weapon: { attack: 1, durability: 2, name: 'Dagger' }, rarity: 'common' },
  { name: 'Equip Sword', type: 'spell', cost: 4, effect: 'Equip a 3/2 sword', target: 'self', weapon: { attack: 3, durability: 2, name: 'Longsword' }, rarity: 'rare' },
  { name: 'Equip Axe', type: 'spell', cost: 5, effect: 'Equip a 4/3 axe', target: 'self', weapon: { attack: 4, durability: 3, name: 'Battle Axe' }, rarity: 'epic' }
];

module.exports = CARDS;
