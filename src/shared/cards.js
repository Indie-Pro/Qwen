// TCG Battle Arena - Card Database

const CARDS = [
  // Creatures
  { name: 'Footman', type: 'creature', cost: 1, attack: 1, health: 2 },
  { name: 'Knight', type: 'creature', cost: 3, attack: 3, health: 3 },
  { name: 'Champion', type: 'creature', cost: 5, attack: 5, health: 5 },
  { name: 'Dragon', type: 'creature', cost: 7, attack: 7, health: 7 },
  { name: 'Goblin', type: 'creature', cost: 2, attack: 2, health: 1 },
  { name: 'Archer', type: 'creature', cost: 2, attack: 2, health: 2 },
  { name: 'Mage Apprentice', type: 'creature', cost: 2, attack: 2, health: 2 },
  { name: 'Guardian', type: 'creature', cost: 4, attack: 3, health: 5, taunt: true },
  { name: 'Berserker', type: 'creature', cost: 4, attack: 5, health: 3, charge: true },
  { name: 'Assassin', type: 'creature', cost: 3, attack: 4, health: 2 },
  { name: 'Healer', type: 'creature', cost: 3, attack: 2, health: 4 },
  { name: 'War Golem', type: 'creature', cost: 6, attack: 6, health: 6 },
  
  // Spells
  { name: 'Firebolt', type: 'spell', cost: 2, effect: 'Deal 3 damage' },
  { name: 'Healing Salve', type: 'spell', cost: 2, effect: 'Restore 3 health' }
];

module.exports = CARDS;
