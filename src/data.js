// All game content: vehicles, wheels, upgrades, items, superpowers, achievements, tracks.

export const VEHICLES = [
  {
    id: 'zoomer', name: 'Zoomer', price: 0, color: '#ff3b3b',
    desc: 'A trusty little kart. Good at everything!',
    stats: { speed: 5, accel: 6, handling: 6, armor: 4 },
  },
  {
    id: 'drifter', name: 'Drift King', price: 500, color: '#2fd4ff',
    desc: 'Slides like butter. Drift boosts charge way faster.',
    stats: { speed: 6, accel: 6, handling: 9, armor: 3 }, perk: 'Drift boosts charge 40% faster',
  },
  {
    id: 'monster', name: 'Monster Truck', price: 1000, color: '#7ad13a',
    desc: 'HUGE wheels. Crushes crabs and plants without slowing down.',
    stats: { speed: 5, accel: 5, handling: 5, armor: 9 }, perk: 'Smashes crabs & plants, no slowdown',
  },
  {
    id: 'rocket', name: 'Rocket Racer', price: 1800, color: '#ffb000',
    desc: 'Strapped to two rockets. Fastest straight-line speed.',
    stats: { speed: 9, accel: 7, handling: 4, armor: 3 }, perk: 'Boosts last 30% longer',
  },
  {
    id: 'spiketank', name: 'Spike Tank', price: 2600, color: '#8a8f99',
    desc: 'Covered in spikes. Bonk racers and they spin out!',
    stats: { speed: 6, accel: 5, handling: 5, armor: 10 }, perk: 'Spikes immune + bumping racers spins them',
  },
  {
    id: 'hover', name: 'Hover Bike', price: 3600, color: '#c45cff',
    desc: 'Floats over grass, spikes and goo like they are not even there.',
    stats: { speed: 7, accel: 8, handling: 8, armor: 4 }, perk: 'Hovers over spikes, no grass slowdown',
  },
  {
    id: 'dragon', name: 'Dragon Machine', price: 5000, color: '#e0242a',
    desc: 'A car shaped like a dragon. The super meter fills twice as fast!',
    stats: { speed: 9, accel: 8, handling: 8, armor: 7 }, perk: 'Super meter fills 2x faster',
  },
];

export const WHEELS = [
  { id: 'basic', name: 'Basic Wheels', price: 0, desc: 'Round. Rolls. Works.', bonus: 'No bonus' },
  { id: 'slicks', name: 'Racing Slicks', price: 300, desc: 'Smooth racing tires.', bonus: '+4% top speed' },
  { id: 'knobby', name: 'Mud Knobbies', price: 400, desc: 'Grippy off-road tires.', bonus: 'Grass barely slows you' },
  { id: 'neon', name: 'Neon Glow', price: 600, desc: 'They glow in the dark!', bonus: '+12% handling' },
  { id: 'spiked', name: 'Spiked Wheels', price: 800, desc: 'Sharp, pointy, dangerous.', bonus: 'Spike traps cannot hurt you' },
  { id: 'flame', name: 'Flame Wheels', price: 1100, desc: 'Leave a trail of fire!', bonus: 'Boosts are 20% stronger' },
  { id: 'gold', name: 'Gold Rims', price: 1500, desc: 'Fancy and shiny.', bonus: 'Coins worth 1.5x' },
  { id: 'monster', name: 'Monster Tires', price: 2000, desc: 'Gigantic tires.', bonus: '+3 armor, smash plants' },
];

export const UPGRADES = [
  { id: 'engine', name: 'Engine', icon: '⚙️', desc: 'Higher top speed' },
  { id: 'turbo', name: 'Turbo', icon: '🔥', desc: 'Stronger boosts' },
  { id: 'handling', name: 'Handling', icon: '🎯', desc: 'Sharper turning' },
  { id: 'armor', name: 'Armor', icon: '🛡️', desc: 'Recover faster when hit' },
];
export const MAX_UPGRADE = 5;
export function upgradeCost(level) { return [150, 300, 500, 800, 1200][level] ?? Infinity; }

export const PAINTS = ['#ff3b3b', '#ff8a00', '#ffd400', '#7ad13a', '#00c48c', '#2fd4ff', '#2d6bff', '#c45cff', '#ff4fb5', '#ffffff', '#222631', '#8a8f99', '#e0242a', '#4b2e1e'];

export const ITEMS = {
  rocket: { name: 'Rocket', icon: '🚀' },
  mine: { name: 'Spike Bomb', icon: '💣' },
  nitro: { name: 'Nitro', icon: '⚡' },
  shield: { name: 'Shield', icon: '🛡️' },
  shockwave: { name: 'Shockwave', icon: '💥' },
  triple: { name: 'Triple Rockets', icon: '🎆' },
};

export const POWERS = [
  {
    id: 'megaboost', name: 'Mega Boost', icon: '🚀', color: '#ffb000',
    desc: 'Blast forward super fast and nothing can hurt you.',
    unlock: null, unlockText: 'Unlocked from the start',
  },
  {
    id: 'giant', name: 'Giant Mode', icon: '🦖', color: '#7ad13a',
    desc: 'Your car grows HUGE and squashes everything it touches.',
    unlock: { stat: 'crabs', goal: 15 }, unlockText: 'Smash 15 crab monsters',
  },
  {
    id: 'tornado', name: 'Tornado', icon: '🌪️', color: '#9ad7ff',
    desc: 'A tornado spins around you and flings away anything close.',
    unlock: { stat: 'driftTime', goal: 90 }, unlockText: 'Drift for 90 seconds total',
  },
  {
    id: 'lightning', name: 'Lightning Storm', icon: '⚡', color: '#fff04a',
    desc: 'Zap every racer ahead of you (and stun dragons!).',
    unlock: { stat: 'plants', goal: 40 }, unlockText: 'Run into 40 plants',
  },
  {
    id: 'freeze', name: 'Time Freeze', icon: '⏱️', color: '#5ad2ff',
    desc: 'Everything else moves in slow motion for a while.',
    unlock: { stat: 'wins', goal: 3 }, unlockText: 'Win 3 races',
  },
  {
    id: 'hyper', name: 'Hyper Drive', icon: '🌈', color: '#ff4fb5',
    desc: 'Rainbow speed! Ram racers to send them flying.',
    unlock: { stat: 'ultraBoosts', goal: 12 }, unlockText: 'Get 12 purple ULTRA drift boosts',
  },
  {
    id: 'wings', name: 'Dragon Wings', icon: '🐉', color: '#ff3b3b',
    desc: 'Sprout dragon wings and FLY over everything.',
    unlock: { stat: 'volcanoWins', goal: 1 }, unlockText: 'Win a race on Dragon Volcano',
  },
];

export const ACHIEVEMENTS = [
  { id: 'first', name: 'Vroom Vroom', desc: 'Finish your first race', stat: 'races', goal: 1, reward: 150 },
  { id: 'winner', name: 'Champion', desc: 'Win a race', stat: 'wins', goal: 1, reward: 300 },
  { id: 'crab5', name: 'Crab Cracker', desc: 'Smash 5 crab monsters', stat: 'crabs', goal: 5, reward: 150 },
  { id: 'plants20', name: 'Lawn Mower', desc: 'Run into 20 plants', stat: 'plants', goal: 20, reward: 150 },
  { id: 'boom', name: 'Boom Boom', desc: 'Hit racers with items 10 times', stat: 'itemHits', goal: 10, reward: 250 },
  { id: 'barrels', name: 'Kaboom Expert', desc: 'Blow up 25 barrels', stat: 'barrels', goal: 25, reward: 200 },
  { id: 'coins', name: 'Coin Collector', desc: 'Pick up 300 coins on the track', stat: 'trackCoins', goal: 300, reward: 300 },
  { id: 'air', name: 'Air Time', desc: 'Do 15 jump tricks', stat: 'tricks', goal: 15, reward: 200 },
  { id: 'speed', name: 'Speed Demon', desc: 'Go faster than 300 km/h', stat: 'topSpeed', goal: 300, reward: 250 },
  { id: 'dragonzap', name: 'Dragon Tamer', desc: 'Stun 3 dragons', stat: 'dragonsStunned', goal: 3, reward: 400 },
  { id: 'allwins', name: 'Legend', desc: 'Win on every track', stat: 'tracksWon', goal: 4, reward: 1000 },
];

export const DIFFICULTIES = [
  { id: 'easy', name: 'Easy', ai: 0.78, coinMul: 0.8, aware: 0.55 },
  { id: 'normal', name: 'Normal', ai: 0.88, coinMul: 1, aware: 0.7 },
  { id: 'hard', name: 'Crazy', ai: 0.98, coinMul: 1.6, aware: 0.85 },
];

export const PLACE_REWARD = [500, 350, 250, 180, 120, 80];

// Tracks: control points (x, z) for a closed Catmull-Rom loop, plus theme + population.
export const TRACKS = [
  {
    id: 'jungle', name: 'Jungle Jam', emoji: '🌴',
    desc: 'Plants everywhere! Smash through them.',
    unlockText: null,
    points: [[0, 0], [110, -30], [210, -10], [260, 70], [220, 150], [140, 160], [90, 220], [0, 260], [-110, 240], [-170, 160], [-165, 80], [-155, 5], [-100, -35]],
    theme: {
      sky: 0x8fd8ff, fog: 0xbfe8ff, ground: 0x4caf3c, shoulder: 0x8b6a3e, wall: 'tires',
      sun: 0xfff2d0, hemiTop: 0xcdeeff, hemiBottom: 0x4a7a2a, scenery: ['jungleTree', 'jungleTree', 'bushBig', 'rock'],
      plants: ['bush', 'flower', 'mushroom', 'bush', 'flower'], music: 0,
    },
    pop: { crabs: 4, plants: 70, chompers: 4, spikes: 3, saws: 1, barrels: 6, dragons: 1, ramps: 2, pads: 3, items: 3, coins: 7 },
  },
  {
    id: 'cove', name: 'Crab Cove', emoji: '🦀',
    desc: 'A sunny beach invaded by crab monsters.',
    unlockText: 'Finish top 3 in Jungle Jam',
    points: [[0, 0], [130, 10], [220, 80], [200, 180], [100, 190], [40, 130], [-40, 170], [-140, 230], [-230, 170], [-220, 60], [-130, 30], [-96, -45], [-40, -45]],
    theme: {
      sky: 0x6ec8ff, fog: 0xd8f2ff, ground: 0xf0d58c, shoulder: 0xe2c070, wall: 'logs',
      sun: 0xffffff, hemiTop: 0xd8f2ff, hemiBottom: 0xc9a65a, scenery: ['palm', 'palm', 'rock', 'umbrella'], water: true,
      plants: ['bush', 'flower', 'cactus', 'flower'], music: 1,
    },
    pop: { crabs: 11, plants: 40, chompers: 2, spikes: 3, saws: 1, barrels: 7, dragons: 1, ramps: 2, pads: 3, items: 3, coins: 7 },
  },
  {
    id: 'canyon', name: 'Spike Canyon', emoji: '🌵',
    desc: 'Sharp spikes, buzz saws and cactus. Ouch!',
    unlockText: 'Finish top 3 in Crab Cove',
    points: [[0, 0], [120, 0], [180, -70], [270, -40], [280, 60], [200, 110], [220, 200], [130, 260], [40, 200], [-40, 250], [-150, 210], [-160, 110], [-135, 69], [-150, 10], [-80, -40]],
    theme: {
      sky: 0xffc58a, fog: 0xffd9a8, ground: 0xd98c4a, shoulder: 0xb8703a, wall: 'rocks',
      sun: 0xfff0d0, hemiTop: 0xffe0b0, hemiBottom: 0x8a4a20, scenery: ['mesa', 'cactusBig', 'rock', 'cactusBig'],
      plants: ['cactus', 'cactus', 'flower', 'bush'], music: 2,
    },
    pop: { crabs: 4, plants: 45, chompers: 3, spikes: 8, saws: 4, barrels: 9, dragons: 2, ramps: 3, pads: 3, items: 3, coins: 7 },
  },
  {
    id: 'volcano', name: 'Dragon Volcano', emoji: '🌋',
    desc: 'Lava, fire and THREE angry dragons.',
    unlockText: 'Finish top 3 in Spike Canyon',
    points: [[0, 0], [140, -20], [230, 40], [210, 140], [270, 230], [180, 300], [80, 265], [0, 201], [-80, 255], [-170, 230], [-230, 120], [-170, 45], [-182, -36], [-100, -70]],
    theme: {
      sky: 0x3a1a2a, fog: 0x5a2030, ground: 0x2a2026, shoulder: 0x4a2a22, wall: 'lava',
      sun: 0xffb080, hemiTop: 0xff9a70, hemiBottom: 0x401010, scenery: ['volcanoRock', 'deadTree', 'lavaPool', 'volcanoRock'], night: true,
      plants: ['mushroom', 'chomperOnly', 'bush', 'mushroom'], music: 3,
    },
    pop: { crabs: 5, plants: 35, chompers: 6, spikes: 5, saws: 3, barrels: 10, dragons: 3, ramps: 3, pads: 4, items: 3, coins: 7 },
  },
];

export const AI_NAMES = [
  { name: 'Blaze', color: '#ff6a00' },
  { name: 'Crabby Joe', color: '#ff3b6b' },
  { name: 'Turbo Tina', color: '#2fd4ff' },
  { name: 'Spike', color: '#9aa0aa' },
  { name: 'Zippy', color: '#ffd400' },
  { name: 'Mega Max', color: '#7ad13a' },
  { name: 'Lava Lou', color: '#c45cff' },
  { name: 'Dash', color: '#ffffff' },
];
