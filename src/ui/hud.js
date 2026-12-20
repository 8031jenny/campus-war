import { PLAYER_COLORS } from '../simulation/player-colors.js';

export const hudImage = name => `${import.meta.env.BASE_URL}hud/${name}.png`;

export function formatCountdown(deadline, now) {
  if(deadline===null||deadline===undefined)return '—:—';
  const seconds=Math.max(0,Math.ceil((deadline-now)/1000));
  return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
}

export function playerCapsule(player, info, metric) {
  const active=info.actor===player.id && (info.stage==='turn'||info.stage==='animation');
  return `<div class="hud-player ${active?'is-active':''}" data-player="${player.id}" style="--owner-color:${PLAYER_COLORS[player.id]}">
    <img class="hud-pin" src="${hudImage(`pin-${player.id}`)}" alt="" draggable="false">
    <div class="hud-player-id"><b>${player.id}</b><small>${player.id===info.human?'나':info.humanIds?.includes(player.id)?'참가자':'AI'}</small></div>
    <div class="hud-player-metric">${metric}</div>
  </div>`;
}

export function inventoryCard({id,kind,name,stock,cost,selected,disabled,label,imageName}) {
  return `<button class="hud-inventory-card ${selected?'is-selected':''}" data-${kind}="${id}" ${disabled?'disabled':''} aria-pressed="${selected}" aria-label="${label}">
    <span class="hud-stock" aria-hidden="true" title="남은 재고">${stock==='∞'?stock:`×${stock}`}</span>
    <img src="${hudImage(imageName??`${kind}-${id}`)}" alt="" draggable="false">
    <span class="hud-card-name">${name}</span>${cost===undefined?'':`<span class="hud-card-cost">${cost}<small>E</small></span>`}
  </button>`;
}

export function actionButton({attributes,label,icon,primary=false,disabled=false}) {
  return `<button ${attributes} class="hud-action ${primary?'is-primary':''}" ${disabled?'disabled':''} aria-label="${label}"><span class="hud-action-icon" aria-hidden="true">${icon}</span><span>${label}</span></button>`;
}

export function createHudShell(root,{kind,match,board3d,onExit,onReset}) {
  root.classList.add('game-app');
  root.innerHTML=`<div class="match-stage match-${kind}">
    <div class="hud-scene" data-board3d></div>
    <div class="hud-edge-shade" aria-hidden="true"></div>
    <div class="hud-overlay">
      <header class="hud-topbar"><div class="hud-game-title"><svg class="hud-laurel" viewBox="0 0 32 44" aria-hidden="true"><path d="M28 40C14 31 8 17 6 3"/><path d="M8 12C1 12 1 5 3 2c4 2 6 6 5 10m5 10C6 21 2 17 3 13c5 1 9 4 10 9m8 10C13 32 8 28 8 24c6 0 11 3 13 8M10 14c5-3 7-8 5-12-4 3-6 7-5 12m6 13c5-3 7-7 5-12-4 3-6 7-5 12m9 10c4-2 6-7 4-11-4 2-6 6-4 11"/></svg><div><span>ON-GENIUS</span><h1>${kind==='orbit'?'ORBIT':'미로설계자'}</h1></div><svg class="hud-laurel hud-laurel-right" viewBox="0 0 32 44" aria-hidden="true"><path d="M28 40C14 31 8 17 6 3"/><path d="M8 12C1 12 1 5 3 2c4 2 6 6 5 10m5 10C6 21 2 17 3 13c5 1 9 4 10 9m8 10C13 32 8 28 8 24c6 0 11 3 13 8M10 14c5-3 7-8 5-12-4 3-6 7-5 12m6 13c5-3 7-7 5-12-4 3-6 7-5 12m9 10c4-2 6-7 4-11-4 2-6 6-4 11"/></svg></div></header>
      <section class="hud-status" aria-label="현재 경기 상태"></section>
      <section class="hud-players player-strip" aria-label="참가자"></section>
      <div class="hud-utilities"><button data-room-toggle>경기장 보기</button><button data-menu-toggle aria-expanded="false">메뉴</button>
        <div class="hud-menu" hidden><button data-accessible-toggle>2D 조작</button><button data-reset>다시 시작</button><button data-exit>로비</button></div>
      </div>
      <section class="hud-missions" aria-label="공개 임무"></section>
      <section class="hud-inventory" aria-label="게임 오브젝트 선택"></section>
      <section class="hud-controls" aria-label="행동"><div class="hud-feedback" role="status"></div><div class="hud-actions"></div><div class="hud-secondary"></div></section>
      <section class="hud-result" aria-live="polite"></section>
      <section class="hud-accessible" hidden aria-label="2D 조작판"><div class="hud-accessible-header"><b>2D 좌표 조작판</b><button data-accessible-close>닫기</button></div><div data-accessible-content></div></section>
    </div>
  </div>`;
  const find=selector=>root.querySelector(selector);
  const status=find('.hud-status'),players=find('.hud-players'),missions=find('.hud-missions'),inventory=find('.hud-inventory');
  const actions=find('.hud-actions'),feedback=find('.hud-feedback'),secondary=find('.hud-secondary'),result=find('.hud-result');
  const accessible=find('.hud-accessible'),accessibleContent=find('[data-accessible-content]');
  const roomToggle=find('[data-room-toggle]'),menuToggle=find('[data-menu-toggle]'),menu=find('.hud-menu');
  board3d.attach(find('[data-board3d]'));
  function closeMenu(){menu.hidden=true;menuToggle.setAttribute('aria-expanded','false');}
  roomToggle.onclick=()=>{
    const room=board3d.toggleRoomView();roomToggle.textContent=room?'게임판 보기':'경기장 보기';
    find('.match-stage').classList.toggle('is-room-overview',room);
  };
  menuToggle.onclick=()=>{menu.hidden=!menu.hidden;menuToggle.setAttribute('aria-expanded',String(!menu.hidden));};
  find('[data-exit]').onclick=()=>{closeMenu();onExit();};
  find('[data-reset]').onclick=()=>{closeMenu();accessible.hidden=true;onReset();};
  find('[data-accessible-toggle]').onclick=()=>{accessible.hidden=false;closeMenu();};
  find('[data-accessible-close]').onclick=()=>{accessible.hidden=true;};

  function renderStatus(info,progress,label=info.notice) {
    roomToggle.disabled=info.stage==='intro';
    find('.match-stage').classList.toggle('is-entering',info.stage==='intro');
    if(info.online)find('[data-reset]').hidden=true;
    if(info.human===null){find('[data-reset]').hidden=true;menuToggle.textContent='관전 종료';menuToggle.onclick=onExit;}
    const color=PLAYER_COLORS[info.actor]??'#B2A28A';
    status.innerHTML=`<div class="hud-status-actor"><i class="hud-status-dot" style="--owner-color:${color}"></i><div><strong id="turn-status" role="status">${label}</strong>${info.canAct?`<small>${info.human}</small>`:''}</div></div><div class="hud-status-progress">${progress}</div><div class="hud-status-clock"><strong id="remaining">—:—</strong><small>남은 시간</small></div>`;
    tick();
  }
  function tick() {
    const clock=find('#remaining');if(!clock)return;
    const info=match.snapshot(),deadline=info.deadline??info.stageDeadline;
    const remaining=deadline==null?null:Math.max(0,Math.ceil((deadline-match.now())/1000));
    clock.textContent=formatCountdown(deadline,match.now());
    const settlementClock=find('[data-settlement-countdown]');if(settlementClock)settlementClock.textContent=clock.textContent;
    clock.classList.toggle('is-warning',info.stage==='turn'&&remaining!==null&&remaining<=10);
    clock.classList.toggle('is-critical',info.stage==='turn'&&remaining!==null&&remaining<=5);
  }

  return {status,players,missions,inventory,actions,feedback,secondary,result,accessibleContent,renderStatus,tick,
    setFeedback(message,invalid=false){feedback.textContent=message;feedback.classList.toggle('is-invalid',invalid);},
    dispose(){board3d.dispose();root.classList.remove('game-app');}};
}
