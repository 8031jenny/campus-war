import { SATELLITES, validateAction, rankPlayers, legalActions, orbitIsFull } from '../simulation/orbit/engine.js';
import { PLAYER_COLORS } from '../simulation/player-colors.js';
import { createBoard3D } from '../render/boards/board3d.js';
import { createHudShell, playerCapsule, inventoryCard, actionButton, hudImage } from './hud.js';
import { missionPanel, drawMissionDiagrams } from './mission-diagrams.js';

const names={normal:'일반',generator:'발전',communication:'통신',observation:'관측',small:'소형'};
const symbols={normal:'●',generator:'＋',communication:'↔',observation:'◆',small:'•'};
const errors={INPUT_LOCKED:'지금은 행동할 수 없습니다.',TIME_EXPIRED:'시간이 종료되었습니다.',INSUFFICIENT_ENERGY:'에너지가 부족합니다.',
  ORBIT_FULL:'해당 궤도가 포화되었습니다.',SLOT_OCCUPIED:'이미 위성이 있습니다.',OUT_OF_STOCK:'공급이 소진되었습니다.',
  GENERATOR_LIMIT:'발전 위성은 참가자별 1기만 가능합니다.',CANNOT_WAIT_AGAIN:'대기 행동 중에는 다시 대기할 수 없습니다.'};

function playerMark(id) {return `<i class="player-dot" style="background:${PLAYER_COLORS[id]}"></i>${id}`;}

function resultMarkup(info) {
  if(info.stage==='settlement'&&info.settlement) {
    const settlement=info.settlement;
    return `<article class="hud-result-card settlement-card"><span class="lobby-kicker">ON-GENIUS</span><div class="hud-result-heading"><h2>${settlement.round} 라운드 정산</h2></div>
      <div class="settlement-rows"><div class="settlement-player settlement-labels"><b>참가자</b><span>에너지</span><span>승점</span></div>${settlement.players.map(player=>`<div class="settlement-player"><b><img class="hud-pin" src="${hudImage(`pin-${player.playerId}`)}" alt="">${player.playerId}</b><span>+${player.energy}<small>E</small></span><span>+${player.vp}<small>VP</small></span></div>`).join('')}</div>
      <details class="settlement-detail"><summary>상세 정산</summary><table><thead><tr><th>P</th><th>정렬 E</th><th>기본 VP</th><th>발전 E</th><th>통신 E</th><th>관측 VP</th><th>임무 VP</th></tr></thead><tbody>${settlement.players.map(p=>`<tr><td>${p.playerId}</td><td>${p.alignmentEnergy}</td><td>${p.baseAlignmentVP}</td><td>${p.generatorEnergy}</td><td>${p.communicationEnergy}</td><td>${p.observationVP}</td><td>${p.missionVP}</td></tr>`).join('')}</tbody></table></details><div class="settlement-footer"><div><small>자동 진행까지</small><strong data-settlement-countdown>—:—</strong></div><button class="settlement-skip" data-skip-settlement ${info.skipVoted?'disabled':''}>${info.online?`SKIP ${info.skipVotes.length}/${info.skipRequired}`:'SKIP'}</button></div></article>`;
  }
  if(info.stage==='finished') {
    return `<article class="hud-result-card"><div class="hud-result-heading"><h2>최종 순위</h2><small>경기 종료</small></div><div class="rank-rows">${rankPlayers(info.state).map(p=>`<div class="rank-player"><strong>${p.rank}위</strong><b>${playerMark(p.playerId)}</b><span>${p.vp} VP</span><span>${p.energy} E</span></div>`).join('')}</div></article>`;
  }
  return '';
}

function accessibleGrid(state,enabled,selected) {
  return `<div class="orbit-table" role="grid" aria-label="ORBIT 게임판"><span></span>${Array.from({length:12},(_,i)=>`<span class="axis">${String(i+1).padStart(2,'0')}</span>`).join('')}
    ${state.board.map((slots,orbit)=>`<span class="axis">${orbit+1}</span>${slots.map((piece,index)=>{
      const chosen=selected?.orbit===orbit+1&&selected.direction===index+1;
      return `<button data-orbit="${orbit+1}" data-direction="${index+1}" aria-label="궤도 ${orbit+1} 방향 ${index+1}" class="slot ${piece?'occupied':''} ${chosen?'selected':''}" ${piece?`style="--player-color:${PLAYER_COLORS[piece.owner]}"`:''} ${!enabled||piece||orbitIsFull(state,orbit+1)?'disabled':''}>${piece?`${symbols[piece.type]}<small>${piece.owner}</small>`:'·'}</button>`;
    }).join('')}`).join('')}</div>`;
}

export function createOrbitView(root,match,onExit) {
  let satellite='normal',selected=null,expandedMission=null,error='';
  const board3d=createBoard3D('orbit',intent=>{
    const info=match.snapshot();
    if(!info.canAct)return;
    if(!satellite){error='먼저 위성을 선택하세요.';draw();return;}
    selected={orbit:intent.orbit,direction:intent.direction};error='';draw();
  });
  const hud=createHudShell(root,{kind:'orbit',match,board3d,onExit,onReset:()=>{
    satellite='normal';selected=null;expandedMission=null;error='';match.reset();
  }});

  function draw() {
    const info=match.snapshot(),{state,human,actor,stage,settlement}=info;
    const enabled=info.canAct;
    const can=action=>enabled&&validateAction(state,human,action)===null;
    const available=enabled?new Set(legalActions(state,human).filter(action=>action.type==='launch').map(action=>action.satellite)):new Set();
    if(!enabled){selected=null;error='';}
    else if(!available.has(satellite)) {
      satellite=Object.keys(SATELLITES).find(id=>available.has(id))??null;
      selected=null;
    }
    const action=selected&&satellite?{type:'launch',satellite,...selected}:null;
    const invalid=action&&validateAction(state,human,action);
    const round=String(settlement?.round??state.round).padStart(2,'0');
    const phase=stage==='settlement'?'정산':stage==='animation'?'회전':stage==='finished'?'종료':state.phase==='waiting'?'대기 행동':'라운드';
    hud.renderStatus(info,`<small>${phase}</small><strong>${round}<em>/</em>14</strong>`);
    hud.players.innerHTML=state.players.map(player=>{
      const waiting=state.waiting.includes(player.id)&&(state.phase==='regular'||state.waiting.indexOf(player.id)>=state.turnIndex);
      const done=Boolean(settlement)||state.finished||(!waiting&&(state.phase==='waiting'||state.order.indexOf(player.id)<state.turnIndex));
      const status=done?'완료':waiting?'대기':'미진행';
      return playerCapsule(player,info,`<span class="turn-check ${done?'is-done':waiting?'is-waiting':''}" title="${status}" aria-label="${status}">${done?'✓':waiting?'◷':'○'}</span><span><b>${player.energy}</b><small>E</small></span><span><b>${player.vp}</b><small>VP</small></span>`);
    }).join('');

    if(!state.activeMissions.includes(expandedMission))expandedMission=null;
    hud.missions.innerHTML=missionPanel(state.activeMissions,expandedMission);
    drawMissionDiagrams(hud.missions);
    hud.missions.querySelectorAll('[data-mission]').forEach(button=>button.onclick=()=>{
      expandedMission=expandedMission===button.dataset.mission?null:button.dataset.mission;draw();
    });
    hud.inventory.innerHTML=`<div class="hud-section-label">위성 선택</div><div class="hud-inventory-grid satellites-grid">${Object.entries(SATELLITES).map(([id,spec])=>inventoryCard({id,kind:'satellite',name:names[id],stock:state.supply[id]??'∞',cost:spec.cost,imageName:`satellite-${id}-${human}`,selected:satellite===id&&enabled,disabled:!available.has(id),label:`${names[id]} 위성, ${spec.cost}E, 재고 ${state.supply[id]??'무제한'}`})).join('')}</div>`;
    hud.inventory.querySelectorAll('[data-satellite]').forEach(button=>button.onclick=()=>{satellite=button.dataset.satellite;error='';draw();});
    hud.actions.innerHTML=[
      actionButton({attributes:'data-action="charge"',label:'충전 +3E',icon:'↯',disabled:!can({type:'charge'})}),
      actionButton({attributes:'data-action="launch"',label:'발사',icon:'↗',primary:true,disabled:!action||!can(action)}),
      actionButton({attributes:'data-action="wait"',label:'대기 -2E',icon:'◷',disabled:!can({type:'wait'})}),
    ].join('');
    const full=state.board.map((_,i)=>i+1).filter(orbit=>orbitIsFull(state,orbit)&&!(stage==='animation'&&info.animation?.orbit===orbit));
    hud.secondary.textContent=full.length?`포화 궤도 ${full.join(' · ')}`:'';
    const message=error||(enabled?(action?(invalid?errors[invalid]??invalid:`${selected.orbit}번 궤도 · ${String(selected.direction).padStart(2,'0')} 방향`):satellite?'궤도와 방향을 선택하세요.':'충전으로 에너지를 확보하세요.'):'');
    hud.setFeedback(message,Boolean(error||invalid));
    hud.actions.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>{
      const choice=button.dataset.action==='launch'?action:{type:button.dataset.action};
      error='';selected=null;
      const result=match.submit(choice);
      if(!result.ok){error=errors[result.error]??result.error;draw();}
    });
    hud.accessibleContent.innerHTML=accessibleGrid(state,enabled,selected);
    hud.accessibleContent.querySelectorAll('[data-orbit]').forEach(button=>button.onclick=()=>{
      if(!satellite){error='먼저 위성을 선택하세요.';draw();return;}
      selected={orbit:Number(button.dataset.orbit),direction:Number(button.dataset.direction)};error='';draw();
    });
    hud.result.innerHTML=resultMarkup(info);
    const skip=hud.result.querySelector('[data-skip-settlement]');if(skip)skip.onclick=()=>match.skipSettlement();
    board3d.update(info,action?{...selected,satellite,allowed:can(action)}:null);
    hud.tick();
  }
  return {draw,tick:hud.tick,playEntrance:board3d.playEntrance,dispose:hud.dispose};
}
