import { Game } from './Game.js';

const TIPS = [
  'Coral Beach comes alive at dusk: the neon on Ocean Drive switches on as the sun sets.',
  'Boats, jet skis and kayaks can be rented at the marinas and beach huts.',
  'Lose the police by breaking line of sight and staying out of the search zone.',
  'Properties earn passive income. Check the map for "For Sale" signs.',
  'Seashells are hidden all over the Keys. Collect them all for a reward.',
];
const fill = document.getElementById('ld-fill');
const label = document.getElementById('ld-label');
document.getElementById('ld-tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];

const game = new Game(document.getElementById('app'));
window.__game = game;
game.load((p, l) => { fill.style.width = `${Math.round(p * 100)}%`; if (l) label.textContent = l; })
  .then(() => {
    label.textContent = 'Ready';
    const btn = document.getElementById('ld-start');
    btn.hidden = false;
    const go = () => {
      document.getElementById('loading').classList.add('done');
      game.input.lock();
      game.onStart?.();
    };
    btn.addEventListener('click', go, { once: true });
    game.start();
  })
  .catch((e) => { console.error(e); label.textContent = 'Error: ' + e.message; });
