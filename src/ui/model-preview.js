import { createBoard3D } from '../render/boards/board3d.js';
import { createGame as createOrbit } from '../simulation/orbit/engine.js';
import { createGame as createMaze, applyAction, validatePlacement } from '../simulation/maze/engine.js';

function orbitSample() {
  const state=createOrbit({random:()=>0});
  const types=['normal','generator','communication','observation','small'];
  for(let ring=0;ring<5;ring++) for(let owner=0;owner<6;owner++) {
    const direction=(owner*2+ring)%12;
    state.board[ring+1][direction]={owner:`P${owner+1}`,type:types[ring]};
  }
  return {state,stage:'preview',human:null,actor:null,previewPins:true};
}

function mazeSample() {
  let state=createMaze({participants:['P1','P4']});
  const placements=[['basic',1,2,0],['straight',4,1,0],['long',1,4,0],['corner',5,3,1],
    ['branch',1,5,0],['enclosure',5,6,0],['bend',6,4,1]];
  for(const [wall,x,y,rotation] of placements) {
    const action={type:'place',wall,x,y,rotation};
    const error=validatePlacement(state,state.actor,action);
    if(error)throw new Error(`Model preview placement ${wall}: ${error}`);
    state=applyAction(state,state.actor,action).state;
  }
  return {state,stage:'preview',actor:null,human:null};
}

export function showModelPreview(root,kind) {
  const tableOnly=new URLSearchParams(location.search).get('view')==='table';
  root.innerHTML=`<section class="preview-page"><div class="game-header"><div><h1>${kind==='orbit'?'ORBIT':'미로설계자'} ${tableOnly?'게임판':'경기장'} 3D 확인</h1><p>모델 확인용 배치 · 실제 경기와 독립된 화면</p></div><a class="button-link" href="/">로비</a><a class="button-link" href="?preview=${kind==='orbit'?'maze':'orbit'}">${kind==='orbit'?'미로설계자':'ORBIT'} 경기장</a><a class="button-link" href="?preview=${kind}${tableOnly?'':'&view=table'}">${tableOnly?'전체 경기장':'게임판만 보기'}</a></div><div data-preview></div>${kind==='orbit'?'<p class="hint">6개의 좌석과 참가자 색상 압정 · 후면 대칭형 계단</p>':'<p class="hint">2개의 마주 보는 좌석과 독립된 데스매치 공간</p>'}</section>`;
  const board=createBoard3D(kind,undefined,{inspect:true,tableOnly});
  board.attach(root.querySelector('[data-preview]'));
  board.update(kind==='orbit'?orbitSample():mazeSample());
  return board;
}
