import { PLAYER_COLORS } from '../simulation/player-colors.js';

export function styleResultPlayers(root) {
  for(const label of root.querySelectorAll('.result td, .result p, .result h2')) {
    const id=label.textContent.trim().match(/^P[1-6](?=\s|$)/)?.[0];
    if(!id)continue;
    const dot=document.createElement('i');dot.className='player-dot';dot.style.backgroundColor=PLAYER_COLORS[id];
    dot.setAttribute('aria-hidden','true');label.prepend(dot);
  }
}
