import { WALLS, wallSegments, validatePlacement, validateAction } from '../simulation/maze/engine.js';
import { segmentKey, sameCell } from '../simulation/maze/geometry.js';
import { createBoard3D } from '../render/boards/board3d.js';
import { createHudShell, playerCapsule, inventoryCard, actionButton } from './hud.js';

const errors={OUTSIDE_BOARD:'판 안쪽의 경계에만 설치할 수 있습니다.',OVERLAPPING_WALL:'기존 벽과 겹칩니다.',
  PATH_BLOCKED:'양쪽 참가자의 도착 경로를 유지해야 합니다.',OUT_OF_STOCK:'이 벽은 재고가 없습니다.',
  WALL_COLLISION:'벽을 통과할 수 없습니다.',NOT_ADJACENT:'상하좌우 인접 칸으로만 이동하세요.',SAME_CELL:'같은 칸입니다.',
  INPUT_LOCKED:'지금은 행동할 수 없습니다.',TIME_EXPIRED:'시간이 종료되었습니다.'};
const directions={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};

function navigationStatus(player,info) {
  if(info.state.phase==='finished')return player.status==='arrived'?'도착':'미도착';
  if(info.human===null&&info.state.phase==='navigation')return `${player.moves??0}칸 · ${{moving:'탐색 중',arrived:'도착',timeout:'미도착',pending:'대기'}[player.status]??'대기'}`;
  if(player.id===info.human) {
    return {moving:'탐색 중',arrived:'도착',timeout:'시간 종료',pending:'대기'}[player.status]??'대기';
  }
  if(player.id===info.actor)return '탐색 중';
  return info.state.order.indexOf(player.id)<info.state.order.indexOf(info.actor)?'탐색 종료':'대기';
}

function resultMarkup(state) {
  if(!state.result)return '';
  return `<article class="hud-result-card maze-result-card"><div class="hud-result-heading"><h2>${state.result.draw?'무승부':`${state.result.winner} 승리`}</h2><small>${state.result.draw?'자동 재경기':'경기 결과'}</small></div>
    <div class="rank-rows">${state.result.players.map(p=>`<div class="rank-player"><b><i class="player-dot" style="background:${p.color}"></i>${p.id}</b><span>${p.arrived?'도착':'미도착'}</span><span>${p.moves}칸</span></div>`).join('')}</div><p class="hud-result-note">각 참가자의 실제 경로를 게임판에서 확인하세요.</p></article>`;
}

function accessibleGrid(state,me,enabled,placement,invalid,anchor) {
  const designing=state.phase==='design',moving=state.phase==='navigation';
  const preview=new Set(placement?wallSegments(placement.wall,placement.rotation,placement.x,placement.y).map(segmentKey):[]);
  const segments=new Map(state.walls.flatMap(piece=>piece.segments.map(segment=>[segmentKey(segment),piece])));
  const routeMarkers=new Map();
  for(const route of state.result?.players??(moving?state.players.filter(p=>Array.isArray(p.path)):[]))route.path.forEach((cell,index)=>{
    const key=cell.join(',');if(!routeMarkers.has(key))routeMarkers.set(key,[]);
    routeMarkers.get(key).push({id:route.id,color:route.color,index});
  });
  const board=[];
  for(let row=0;row<=16;row++)for(let col=0;col<=16;col++) {
    if(row%2&&col%2) {
      const x=(col-1)/2,y=(row-1)/2,start=state.players.find(p=>sameCell(p.start,[x,y])),goal=state.players.find(p=>sameCell(p.goal,[x,y]));
      const here=moving&&me.position&&sameCell(me.position,[x,y]);
      const labels=[start?`출발 ${start.id}`:'',goal?`도착 ${goal.id}`:''].filter(Boolean).join(' ');
      const markers=(routeMarkers.get(`${x},${y}`)??[]).map(marker=>`<span class="route-marker" style="background:${marker.color}">${marker.id}:${marker.index}</span>`).join('');
      const style=start||goal?`style="box-shadow:inset 0 0 0 3px ${(start??goal).color}"`:'';
      board.push(`<button class="maze-cell ${here?'here':''}" ${style} data-cell="${x},${y}" aria-label="칸 ${x+1},${y+1} ${labels}" ${enabled&&moving?'':'disabled'}>${here?'●':labels?`<small>${labels}</small>`:''}${markers}</button>`);
    } else if(!(row%2)&&!(col%2)) {
      const x=col/2,y=row/2;
      board.push(`<button class="maze-vertex ${anchor?.[0]===x&&anchor?.[1]===y?'selected':''}" data-anchor="${x},${y}" aria-label="벽 기준점 ${x},${y}" ${enabled&&designing?'':'disabled'}></button>`);
    } else {
      const horizontal=!(row%2),key=horizontal?`h:${(col-1)/2}:${row/2}`:`v:${col/2}:${(row-1)/2}`;
      const piece=segments.get(key),isPreview=preview.has(key)&&enabled&&designing;
      const color=piece?state.players.find(p=>p.id===piece.owner).color:isPreview?(invalid?'#ba5147':'#c9ab78'):'';
      board.push(`<span class="maze-edge ${horizontal?'horizontal':'vertical'} ${piece?'wall':''} ${isPreview?'preview':''}" ${color?`style="--wall-color:${color}"`:''}>${piece?`<i>${piece.id.slice(5)}</i>`:''}</span>`);
    }
  }
  return `<div class="maze-board" aria-label="미로설계자 게임판">${board.join('')}</div>`;
}

export function createMazeView(root,match,onExit) {
  let wall='basic',rotation=0,anchor=null,error='',lastActor=null,lastPhase=null;
  const board3d=createBoard3D('maze',intent=>{
    const info=match.snapshot();
    if(!info.canAct)return;
    if(intent.type==='anchor'&&info.state.phase==='design')selectAnchor(intent.x,intent.y);
    else if(intent.type==='cell'&&info.state.phase==='navigation')submit({type:'move',to:[intent.x,intent.y]});
  });
  const hud=createHudShell(root,{kind:'maze',match,board3d,onExit,onReset:()=>{
    wall='basic';rotation=0;anchor=null;error='';lastActor=null;lastPhase=null;match.reset();
  }});
  function selectAnchor(x,y) {
    if(!wall){error='먼저 벽 조각을 선택하세요.';draw();return;}
    anchor=[x,y];error='';draw();
  }
  function submit(action) {
    error='';
    const result=match.submit(action);
    if(!result.ok){error=errors[result.error]??result.error;draw();}
  }
  function rotate() {
    const info=match.snapshot();
    if(!info.canAct||info.state.phase!=='design'||!wall)return;
    rotation=(rotation+1)%4;error='';draw();
  }
  function cancelSelection() {wall=null;anchor=null;rotation=0;error='';draw();}
  function moveBy([dx,dy]) {
    const info=match.snapshot();
    if(!info.canAct||info.state.phase!=='navigation')return;
    const player=info.state.players.find(p=>p.id===info.human);
    [dx,dy]=board3d.screenDelta(dx,dy);
    submit({type:'move',to:[player.position[0]+dx,player.position[1]+dy]});
  }
  function keydown(event) {
    if(event.target instanceof HTMLElement&&['INPUT','SELECT','TEXTAREA'].includes(event.target.tagName))return;
    const info=match.snapshot();
    if(!info.canAct)return;
    if(info.state.phase==='design'&&event.key.toLowerCase()==='r'&&!event.repeat){event.preventDefault();rotate();}
    else if(info.state.phase==='design'&&event.key==='Escape'){event.preventDefault();cancelSelection();}
    else if(info.state.phase==='navigation'&&Object.hasOwn(directions,event.key)){event.preventDefault();moveBy(directions[event.key]);}
  }

  function draw() {
    const info=match.snapshot(),{state,actor,human,stage}=info;
    const me=state.players.find(p=>p.id===human)??state.players[0],designing=state.phase==='design',moving=state.phase==='navigation';
    const enabled=info.canAct;
    if(actor!==lastActor||state.phase!==lastPhase){anchor=null;rotation=0;error='';lastActor=actor;lastPhase=state.phase;}
    if(wall&&me.inventory[wall]===0)wall=Object.keys(WALLS).find(type=>me.inventory[type]>0)??null;
    const placement=anchor&&wall?{type:'place',wall,rotation,x:anchor[0],y:anchor[1]}:null;
    const invalid=placement?validatePlacement(state,human,placement):null;
    const used=state.players.reduce((sum,p)=>sum+p.used,0);
    const progress=designing?`<small>벽 설치</small><strong>${String(Math.min(22,used+1)).padStart(2,'0')}<em>/</em>22</strong>`:
      moving?`<small>길 찾기</small><strong>${human===null?'관전':`이동 ${me.moves??0}<em>칸</em>`}</strong>`:`<small>경기 결과</small><strong>${state.attempt}회차</strong>`;
    hud.renderStatus(info,progress,moving&&actor!==human?`${actor}${info.humanTurn?'':' AI'} 길 찾는 중`:info.notice);
    hud.players.innerHTML=state.players.map(p=>{
      const count=Object.values(p.inventory).reduce((a,b)=>a+b,0);
      return playerCapsule(p,info,designing?`<span><b>${count}</b><small>벽</small></span>`:`<span class="hud-player-state">${navigationStatus(p,info)}</span>`);
    }).join('');
    hud.missions.innerHTML='';

    if(human===null){hud.inventory.innerHTML='';hud.actions.innerHTML='';hud.secondary.innerHTML='';hud.setFeedback('');}
    else if(designing) {
      hud.inventory.innerHTML=`<div class="hud-section-label">벽 선택</div><div class="hud-inventory-grid walls-grid">${Object.entries(WALLS).map(([id,spec])=>inventoryCard({id,kind:'wall',name:spec.name,stock:me.inventory[id],selected:wall===id&&enabled,disabled:!enabled||me.inventory[id]===0,label:`${spec.name} ${me.inventory[id]}개`})).join('')}</div>`;
      hud.inventory.querySelectorAll('[data-wall]').forEach(button=>button.onclick=()=>{wall=button.dataset.wall;rotation=0;error='';draw();});
      hud.actions.innerHTML=[
        actionButton({attributes:'data-rotate',label:'회전',icon:'↻',disabled:!enabled||!wall}),
        actionButton({attributes:'data-place',label:'설치',icon:'◆',primary:true,disabled:!enabled||!placement||Boolean(invalid)}),
        actionButton({attributes:'data-cancel',label:'취소',icon:'×',disabled:!enabled||!wall}),
      ].join('');
      hud.actions.querySelector('[data-rotate]').onclick=rotate;
      hud.actions.querySelector('[data-place]').onclick=()=>submit(placement);
      hud.actions.querySelector('[data-cancel]').onclick=cancelSelection;
      hud.secondary.innerHTML=`<span>R · ${rotation*90}°</span><button data-pass ${enabled?'':'disabled'}>패스</button>`;
      hud.secondary.querySelector('[data-pass]').onclick=()=>submit({type:'pass'});
      hud.setFeedback(error||(enabled?(placement?(invalid?errors[invalid]??invalid:'설치 가능한 위치입니다.'):wall?'격자 교차점을 선택하세요.':'벽 조각을 선택하세요.') : ''),Boolean(error||invalid));
    } else if(moving) {
      hud.inventory.innerHTML='';
      hud.actions.innerHTML=`<div class="hud-move-pad">${[['0,-1','↑','위'],['-1,0','←','왼쪽'],['0,1','↓','아래'],['1,0','→','오른쪽']].map(([vector,icon,name])=>`<button data-move="${vector}" aria-label="${name} 이동" ${enabled?'':'disabled'}>${icon}</button>`).join('')}</div>`;
      hud.actions.querySelectorAll('[data-move]').forEach(button=>button.onclick=()=>moveBy(button.dataset.move.split(',').map(Number)));
      hud.secondary.innerHTML='<span>방향키 또는 인접 칸 클릭</span>';
      hud.setFeedback(error,Boolean(error));
    } else {
      hud.inventory.innerHTML='';hud.actions.innerHTML='';hud.secondary.innerHTML='';hud.setFeedback('');
    }
    hud.accessibleContent.innerHTML=accessibleGrid(state,me,enabled,placement,invalid,anchor);
    hud.accessibleContent.querySelectorAll('[data-anchor]').forEach(button=>button.onclick=()=>selectAnchor(...button.dataset.anchor.split(',').map(Number)));
    hud.accessibleContent.querySelectorAll('[data-cell]').forEach(button=>button.onclick=()=>submit({type:'move',to:button.dataset.cell.split(',').map(Number)}));
    hud.result.innerHTML=resultMarkup(state);
    board3d.update(info,placement?{...placement,allowed:!invalid}:null);
    hud.tick();
  }
  window.addEventListener('keydown',keydown);
  return {draw,tick:hud.tick,playEntrance:board3d.playEntrance,dispose:()=>{window.removeEventListener('keydown',keydown);hud.dispose();}};
}
