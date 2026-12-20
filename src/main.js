import './style.css';
import './ui/competition-theme.css';
import { createMatch } from './simulation/local/controller.js';
import { orbitAdapter } from './simulation/local/orbit-adapter.js';
import { mazeAdapter } from './simulation/local/maze-adapter.js';
import { computeInWorker } from './simulation/local/worker-client.js';
import { createContest, eligibleContestChoices, chooseContestPlayer, chooseContestAI, finishContest } from './simulation/contest.js';
import { PLAYER_COLORS } from './simulation/player-colors.js';
import { createOrbitView } from './ui/orbit-view.js';
import { createMazeView } from './ui/maze-view.js';
import { showModelPreview } from './ui/model-preview.js';
import { hudImage } from './ui/hud.js';
import { loadBoardModels } from './render/boards/assets.js';
import { createBoard3D } from './render/boards/board3d.js';
import { createOnlineSession, createRemoteMatch, savedRoom } from './network/client.js';

const root=document.querySelector('#app');
// Temporary UI testing speed; production builds use the normal AI timing.
const aiDelayMs=import.meta.env.DEV?0:undefined;
let currentMatch=null,view=null,lobbyBoard=null,currentLoad=null,contest=null,contestHuman=null,decisionTimer=null;
let online=null,onlinePacket=null,onlineMatchId=null,onlineContestKey=null;
const humanId='P1';

function clearScene(){
  clearTimeout(decisionTimer);decisionTimer=null;
  currentMatch?.dispose();view?.dispose();lobbyBoard?.dispose();
  currentMatch=null;view=null;lobbyBoard=null;
}
function closeOnline(){online?.close();online=null;onlinePacket=null;onlineMatchId=null;onlineContestKey=null;}
function lobby(){
  closeOnline();
  currentLoad=null;clearScene();contest=null;contestHuman=null;
  root.classList.remove('game-app');root.classList.add('lobby-app');
  root.innerHTML=`<div class="lobby-scene"></div><div class="lobby-shade"></div><main class="lobby-menu"><h1>ON-GENIUS</h1>
  <button id="start-contest" class="lobby-primary">경연 참가하기</button><button id="online-toggle">온라인 대전</button><button id="practice-toggle">AI 대전 연습하기</button>
  <section id="online-options" hidden><button id="room-create">방 만들기</button><label for="room-code">초대 코드</label><div class="online-join"><input id="room-code" maxlength="6" autocomplete="off" placeholder="ABC123"><button id="room-join">참가</button></div><p id="online-message" role="status"></p></section>
  <section id="practice-options" hidden><button id="start-orbit">ORBIT 경기 시작</button><button id="start-maze">미로설계자 경기 시작</button></section>
  <p id="lobby-error" role="alert"></p><div class="lobby-preview-links"><a href="?preview=orbit">ORBIT 경기장</a><a href="?preview=maze">미로설계자 경기장</a></div></main>`;
  lobbyBoard=createBoard3D('orbit',undefined,{lobby:true});lobbyBoard.attach(root.querySelector('.lobby-scene'));
  lobbyBoard.update({state:orbitAdapter.start({},Math.random),human:'P1',stage:'intro',actor:null});
  root.querySelector('#start-contest').onclick=()=>startOrbit(humanId,true);
  root.querySelector('#online-toggle').onclick=()=>openOnline();
  root.querySelector('#room-create').onclick=()=>connectOnline('create');
  root.querySelector('#room-join').onclick=()=>connectOnline('join');
  root.querySelector('#practice-toggle').onclick=()=>{root.querySelector('#online-options').hidden=true;const panel=root.querySelector('#practice-options');panel.hidden=!panel.hidden;};
  root.querySelector('#start-orbit').onclick=()=>startOrbit(humanId);
  root.querySelector('#start-maze').onclick=()=>startMaze(humanId,[humanId,'P2']);
}
const onlineErrors={ROOM_NOT_FOUND:'방을 찾을 수 없습니다. 초대 코드를 확인하세요.',ROOM_FULL:'방이 가득 찼습니다.',ROOM_STARTED:'이미 시작한 경기입니다.',ALREADY_IN_ROOM:'이미 방에 참가했습니다.',HOST_ONLY:'방장만 시작할 수 있습니다.',DISCONNECTED:'온라인 서버에 연결할 수 없습니다.',NO_RESPONSE:'서버 응답이 지연되고 있습니다.',STALE_TURN:'현재 차례가 변경되었습니다.',INPUT_LOCKED:'현재 행동할 수 없습니다.',SERVER_BUSY:'서버가 혼잡합니다.'};
function onlineStatus(message){
  let element=root.querySelector('#online-message,.online-connection');
  if(!element&&message){element=document.createElement('p');element.className='online-connection';element.setAttribute('role','status');root.append(element);}
  if(element){element.textContent=message;if(element.classList.contains('online-connection'))element.hidden=!message;}
}
function onlineError(error){onlineStatus(onlineErrors[error]??'요청을 처리할 수 없습니다. 다시 시도하세요.');}
function openOnline(code=''){
  const panel=root.querySelector('#online-options');if(!panel)return;panel.hidden=false;
  root.querySelector('#practice-options').hidden=true;if(code)root.querySelector('#room-code').value=code;
}
function makeSession(credentials=null){
  const session=createOnlineSession({credentials,onUpdate:packet=>{if(online===session)receiveOnline(packet);},onStatus:message=>{onlineStatus(message);if(onlineMatchId!==null)view?.draw();},onError:onlineError,onLost:error=>{if(online===session){lobby();openOnline();onlineError(error);}}});
  online=session;return session;
}
async function connectOnline(method){
  const input=root.querySelector('#room-code'),code=input?.value.trim().toUpperCase()??'';
  if(method==='join'&&!/^[A-Z0-9]{6}$/.test(code)){onlineStatus('6자리 방 코드를 입력하세요.');return;}
  if(onlinePacket)return;
  const session=online??makeSession();
  const buttons=[...root.querySelectorAll('#room-create,#room-join')];buttons.forEach(button=>button.disabled=true);
  const result=await (method==='create'?session.create():session.join(code));
  if(!result.ok)buttons.forEach(button=>button.disabled=false);
}
function renderWaitingRoom(packet){
  const menu=root.querySelector('.lobby-menu');if(!menu)return;
  const invite=new URL(packet.inviteBase??location.href);invite.search='';invite.searchParams.set('room',packet.code);
  const members=packet.members.map(p=>`<div class="room-member" style="--owner-color:${PLAYER_COLORS[p.id]}"><img src="${hudImage(`pin-${p.id}`)}" alt=""><div><b>${p.id}${p.id===packet.you?' · 나':''}${p.id===packet.host?' · 방장':''}</b><small>${p.connected?'참가 중':p.human?'연결 대기':'AI'}</small></div></div>`).join('');
  menu.innerHTML=`<span class="lobby-kicker">온라인 경연</span><h2>대기실</h2><div class="room-code"><small>방 코드</small><strong>${packet.code}</strong></div><div class="room-members">${members}</div><input class="room-invite" aria-label="초대 링크" readonly value="${invite.href}"><button data-copy-room>초대 링크 복사</button>${packet.you===packet.host?'<button data-start-room class="lobby-primary">경기 시작</button>':'<p>방장 시작 대기 중</p>'}<button data-leave-room>나가기</button><p id="online-message" role="status"></p>`;
  menu.querySelector('[data-copy-room]').onclick=async()=>{try{await navigator.clipboard.writeText(invite.href);onlineStatus('초대 링크를 복사했습니다.');}catch{menu.querySelector('.room-invite').select();onlineStatus('초대 링크를 복사해 공유하세요.');}};
  menu.querySelector('[data-leave-room]').onclick=lobby;
  const start=menu.querySelector('[data-start-room]');if(start)start.onclick=()=>{start.disabled=true;online.send('room:start').then(result=>{if(!result.ok)start.disabled=false;});};
}
function receiveOnline(packet){
  onlinePacket=packet;contestHuman=packet.you;
  if(packet.phase==='waiting'){renderWaitingRoom(packet);return;}
  if(packet.match){
    if(onlineMatchId!==packet.matchId){
      clearScene();root.classList.remove('lobby-app');onlineMatchId=packet.matchId;
      const remote=createRemoteMatch(online,()=>{if(currentMatch===remote)view?.draw();},onlineError);remote.receive(packet);currentMatch=remote;
      view=packet.kind==='orbit'?createOrbitView(root,remote,lobby):createMazeView(root,remote,lobby);view.draw();
      if(packet.match.stage==='intro')view.playEntrance(()=>{if(currentMatch===remote)remote.startTurn();});
    }else{currentMatch.receive(packet);view.draw();}
  }
  contest=packet.contest;
  if(packet.phase==='selection'||packet.phase==='finished'){
    const key=JSON.stringify([packet.matchId,contest?.phase,contest?.actor,contest?.last,contest?.opponent,contest?.winner]);
    if(key!==onlineContestKey){onlineContestKey=key;renderContest();}
  }else{root.querySelector('.contest-overlay')?.remove();onlineContestKey=null;}
}
async function prepareBoard(kind){
  const token=Symbol();currentLoad=token;
  for(const button of root.querySelectorAll('button'))button.disabled=true;
  const message=root.querySelector('#lobby-error');if(message)message.textContent='경기장 입장 준비 중…';
  try{await loadBoardModels(kind);}catch(error){console.error(error);}
  return currentLoad===token;
}
function beginMatch(match,matchView){
  currentMatch=match;view=matchView;root.classList.remove('lobby-app');
  match.reset({deferStart:true});matchView.playEntrance(()=>{if(currentMatch===match)match.startTurn();});
}
async function startOrbit(human,competition=false){
  if(online&&!onlinePacket)closeOnline();
  if(!await prepareBoard('orbit'))return;
  clearScene();contest=null;contestHuman=competition?human:null;
  let handled=false;
  const match=createMatch({adapter:orbitAdapter,human,computeAI:computeInWorker,aiDelayMs,settlementMs:12000,onChange:info=>{
    view.draw();
    if(competition&&info.stage==='finished'&&!handled){handled=true;contest=createContest(info.state,human);renderContest();}
  }});
  beginMatch(match,createOrbitView(root,match,lobby));
}
async function startMaze(human,participants,competition=false){
  if(online&&!onlinePacket)closeOnline();
  if(!await prepareBoard('maze'))return;
  clearScene();let handled=false;
  const match=createMatch({adapter:mazeAdapter,human,options:{participants},computeAI:computeInWorker,aiDelayMs,onChange:info=>{
    view.draw();
    if(!competition&&info.stage!=='finished')handled=false;
    if(info.stage==='finished'&&!info.state.result?.draw&&!handled){handled=true;if(competition){contest=finishContest(contest,info.state.result);renderContest();}else renderPracticeResult(info.state.result);}
  }});
  beginMatch(match,createMazeView(root,match,lobby));
}
function renderContest(){
  clearTimeout(decisionTimer);root.querySelector('.contest-overlay')?.remove();
  const state=contest;if(!state)return;
  if(state.phase==='finished'){renderContestMatchResult(state);return;}
  const phase=state.phase,choices=eligibleContestChoices(state),mine=state.actor===contestHuman;
  const title={resolveLast:'공동 최하위 지목',grant:'생명의 징표',nominate:'데스매치 상대 지목',deathmatchReady:'데스매치 참가자',replay:'메인매치 재경기'}[phase];
  const description={resolveLast:`${state.actor}가 공동 최하위 중 한 명을 지목합니다.`,grant:`${state.actor}가 생명의 징표를 줄 참가자를 선택합니다.`,nominate:`${state.last}가 데스매치 상대를 지목합니다.`,deathmatchReady:`${state.last} · ${state.opponent} / 미로설계자`,replay:'보호받지 않은 참가자가 두 명 미만이므로 ORBIT을 다시 진행합니다.'}[phase];
  const overlay=document.createElement('section');overlay.className=`contest-overlay contest-${phase}`;overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label',title);
  const target=`<svg class="nomination-target" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="13"/><circle cx="20" cy="20" r="17"/><path d="M20 0v10m0 20v10M0 20h10m20 0h10"/></svg>`;
  const cards=state.ranking.map(p=>{const id=p.playerId,protectedPlayer=state.protected.includes(id),selected=state.last===id||state.opponent===id;return `<button class="contest-player ${protectedPlayer?'is-protected':''} ${selected?'is-nominated':''}" style="--owner-color:${PLAYER_COLORS[id]}" data-choice="${id}" ${mine&&choices.includes(id)?'':'disabled'}>${target}<img src="${hudImage(`pin-${id}`)}" alt=""><strong>${id}</strong><span>${p.rank}위 · ${p.vp} VP</span><small>${protectedPlayer?'생명의 징표':selected?'데스매치':state.bottom.includes(id)?'최하위 후보':''}</small></button>`;}).join('');
  const participant=[state.last,state.opponent].includes(contestHuman);
  const actions=phase==='deathmatchReady'?`<button data-enter class="contest-primary">${participant?'데스매치 입장':'관전하기'}</button><button data-leave>나가기</button>`:phase==='replay'?`${!online||onlinePacket.you===onlinePacket.host?'<button data-replay class="contest-primary">재경기</button>':''}<button data-leave>나가기</button>`:'';
  const choosingHuman=onlinePacket?.members.some(member=>member.id===state.actor&&member.connected);
  overlay.innerHTML=`<article class="contest-dialog"><span class="lobby-kicker">ON-GENIUS</span><h2>${title}</h2><p>${description}</p><div class="contest-players">${cards}</div>${state.actor&&!mine?`<p class="contest-thinking">${state.actor}${choosingHuman?'':' AI'} 선택 중…</p>`:''}<div class="contest-actions">${actions}</div></article>`;
  root.append(overlay);
  function choose(target){if(online){online.send('contest:choose',{target,phase,matchId:onlinePacket.matchId});return;}if(contest!==state)return;const next=chooseContestPlayer(state,state.actor,target);if(next){contest=next;renderContest();}}
  overlay.querySelectorAll('[data-choice]').forEach(button=>button.onclick=()=>choose(button.dataset.choice));
  if(!online&&state.actor&&!mine)decisionTimer=setTimeout(()=>choose(chooseContestAI(state)),aiDelayMs??2000);
  const enter=overlay.querySelector('[data-enter]');if(enter)enter.onclick=()=>{if(online){enter.disabled=true;enter.textContent='입장 준비 중…';online.send('contest:enter').then(result=>{if(!result.ok)enter.disabled=false;});}else startMaze(participant?contestHuman:null,[state.last,state.opponent],true);};
  const leave=overlay.querySelector('[data-leave]');if(leave)leave.onclick=lobby;
  const replay=overlay.querySelector('[data-replay]');if(replay)replay.onclick=()=>online?online.send('contest:replay'):startOrbit(contestHuman,true);
}
function renderContestMatchResult(state){
  const overlay=document.createElement('section');overlay.className='contest-overlay contest-match-result';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label','데스매치 경기 결과');
  overlay.innerHTML=`<article class="contest-dialog"><span class="lobby-kicker">ON-GENIUS</span><h2>데스매치 경기 결과</h2>${mazeComparison(state.mazeResult)}<div class="contest-actions"><button data-routes>경로 확인</button><button data-next-result class="contest-primary">다음</button></div></article>`;
  overlay.querySelector('[data-routes]').onclick=()=>showMazeRoutes(overlay);
  overlay.querySelector('[data-next-result]').onclick=()=>{overlay.remove();renderContestFinal(state);};
  root.append(overlay);
}
function renderContestFinal(state){
  const eliminated=state.eliminated===contestHuman;
  const overlay=document.createElement('section');overlay.className='contest-overlay contest-finished';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label','최종 경연 결과');
  const personal=eliminated?'당신은 이번 회전에서 탈락하셨습니다. 이곳을 떠나주세요.':'당신은 이번 회전에서 생존하셨습니다.';
  const cards=state.ranking.map(p=>`<button class="contest-player ${state.eliminated===p.playerId?'is-eliminated':''}" style="--owner-color:${PLAYER_COLORS[p.playerId]}" data-choice="${p.playerId}" disabled><img src="${hudImage(`pin-${p.playerId}`)}" alt=""><strong>${p.playerId}</strong><small>${state.eliminated===p.playerId?'탈락':'생존'}</small></button>`).join('');
  overlay.innerHTML=`<article class="contest-dialog"><span class="lobby-kicker">ON-GENIUS</span><h2>최종 경연 결과</h2><p>${state.eliminated} 탈락 · 5명 생존</p><div class="contest-players">${cards}</div><p class="contest-personal ${eliminated?'is-eliminated':''}">${personal}</p><div class="contest-actions"><button data-leave class="contest-primary">로비로 돌아가기</button></div></article>`;
  overlay.querySelector('[data-leave]').onclick=lobby;root.append(overlay);
}
function mazeComparison(result){
  return `<div class="maze-comparison">${result.players.map(p=>`<div style="--owner-color:${p.color}"><b><img src="${hudImage(`pin-${p.id}`)}" alt="">${p.id} ${p.id===result.winner?'승리':''}</b><strong>${p.moves}<small> 칸</small></strong><span>${p.arrived?'도착':'미도착'}</span></div>`).join('')}</div>`;
}
function renderPracticeResult(result){
  const overlay=document.createElement('section');overlay.className='contest-overlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label','미로설계자 경기 결과');
  overlay.innerHTML=`<article class="contest-dialog"><span class="lobby-kicker">ON-GENIUS</span><h2>${result.winner} 승리</h2>${mazeComparison(result)}<div class="contest-actions"><button data-routes>경로 확인</button><button data-leave>로비로 돌아가기</button></div></article>`;
  overlay.querySelector('[data-routes]').onclick=()=>showMazeRoutes(overlay);overlay.querySelector('[data-leave]').onclick=lobby;root.append(overlay);
}
function showMazeRoutes(overlay){
  overlay.remove();const card=root.querySelector('.maze-result-card');if(!card)return;
  if(contest?.phase==='finished')root.querySelector('[data-reset]').hidden=true;
  const button=document.createElement('button');button.className='maze-result-reopen';button.textContent='결과 다시 보기';
  button.onclick=()=>{button.remove();root.append(overlay);};card.append(button);
}
setInterval(()=>view?.tick(),200);
const preview=new URLSearchParams(location.search).get('preview');
if(preview==='orbit'||preview==='maze')showModelPreview(root,preview);else{
  const invite=new URLSearchParams(location.search).get('room');const previous=savedRoom();lobby();
  if(invite)openOnline(invite.toUpperCase());
  if(previous&&(!invite||previous.code===invite.toUpperCase())){openOnline(previous.code);makeSession(previous).resume();}
}
