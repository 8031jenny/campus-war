import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadBoardModels, instance } from './assets.js';
import { orbitPosition, mazeVertex, mazeCell, MAZE_CELL, ORBIT_FIRST, ORBIT_STEP, wallTransform, GAMEPLAY_VIEW_SIDE } from './coordinates.js';
import { WALLS } from '../../simulation/maze/geometry.js';
import { PLAYER_COLORS } from '../../simulation/player-colors.js';
import { createArena } from './arena.js';

const plane = new THREE.Plane(new THREE.Vector3(0,1,0),0);
const ringGeometry = new THREE.RingGeometry(.081,.09,32);
ringGeometry.rotateX(-Math.PI/2);
const vertexGeometry = new THREE.CylinderGeometry(.025,.025,.008,12);
const selectionMaterial = new THREE.MeshBasicMaterial({color:0xffd47e,side:THREE.DoubleSide});
const blockedMaterial = new THREE.MeshBasicMaterial({color:0xff5f64,side:THREE.DoubleSide});
const vertexMaterial = new THREE.MeshBasicMaterial({color:0xc9ab78,transparent:true,opacity:.62});
const fullOrbitMaterial=new THREE.MeshBasicMaterial({color:0xb29362,transparent:true,opacity:.63,side:THREE.DoubleSide,depthWrite:false});
const fullOrbitGeometry=Array.from({length:7},(_,index)=>{
  const radius=ORBIT_FIRST+index*ORBIT_STEP;
  return new THREE.RingGeometry(radius-.014,radius+.014,96).rotateX(-Math.PI/2);
});
const routeMaterials = Object.fromEntries(Object.entries(PLAYER_COLORS).map(([id,color]) =>
  [id,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.85})]));
const routeGeometry = new THREE.BoxGeometry(1,.006,.045);

function at(object, position) { object.position.set(...position); return object; }

function makeWall(models, wall, preview = null) {
  const type=wall.wall??wall.type;
  const transform=wallTransform(type,wall.rotation,wall.x,wall.y,WALLS[type].segments);
  const object=instance(models.pieces,`wall_${type}`,null,preview);
  at(object,transform.position); object.rotation.y=transform.rotation;
  return object;
}

export function createBoard3D(kind, onIntent = () => {}, {inspect=false,tableOnly=false,lobby=false} = {}) {
  const host=document.createElement('div'); host.className='board3d-shell';
  const surface=document.createElement('div'); surface.className='board3d-surface'; surface.setAttribute('aria-label',kind==='orbit'?'ORBIT 3D 게임판':'미로설계자 3D 게임판');
  const toolbar=document.createElement('div'); toolbar.className='board3d-toolbar';
  const status=document.createElement('span'); status.className='board3d-status'; status.textContent='3D 모델 로딩 중…';
  const angleButton=document.createElement('button'); angleButton.type='button'; angleButton.textContent='사선 보기';
  const topButton=document.createElement('button');topButton.type='button';topButton.textContent='상단 보기';
  const frontButton=document.createElement('button');frontButton.type='button';frontButton.textContent='정면 사선';
  const roomButton=document.createElement('button');roomButton.type='button';roomButton.textContent='경기장 보기';
  toolbar.append(status,roomButton,angleButton);if(inspect)toolbar.append(frontButton,topButton);host.append(surface,toolbar);
  let renderer, models, arena, info, selection, disposed=false, frame=null, observer=null, controls=null, roomControls=null;
  let roomMode=false;
  let entrance=null, pendingEntrance=null, seatX=0,seatZ=1,seatRadius=3;
  let rotationGroup=null, rotationStarted=0, rotationKey=null;
  let targetTilt=0, tilt=.76, previousFrame=0, dirty=true,lastLobbyFrame=0;
  const scene=new THREE.Scene(); scene.background=new THREE.Color('#080c12');
  const camera=new THREE.OrthographicCamera(-2.5,2.5,2.5,-2.5,.05,30);
  const roomCamera=new THREE.PerspectiveCamera(51,1,.08,45);
  let activeCamera=camera;
  const raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2(), point=new THREE.Vector3();
  const staticGroup=new THREE.Group(), dynamicGroup=new THREE.Group();scene.add(staticGroup,dynamicGroup);
  const side=inspect?(kind==='orbit'?5.05:3.92):GAMEPLAY_VIEW_SIDE[kind];
  const hemi=new THREE.HemisphereLight(0xf5e6d2,0x34271f,.78); scene.add(hemi);
  const key=new THREE.DirectionalLight(0xffeee0,2.15); key.position.set(-2,8,3);key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-5;key.shadow.camera.right=5;key.shadow.camera.top=5;key.shadow.camera.bottom=-5;key.shadow.normalBias=.016;scene.add(key);
  const fill=new THREE.DirectionalLight(0xffead4,.65);fill.position.set(4,5,-2); scene.add(fill);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(20,20),new THREE.MeshStandardMaterial({color:'#0b1017',roughness:.90}));ground.rotation.x=-Math.PI/2;ground.position.y=-1.004;ground.receiveShadow=true;scene.add(ground);
  let pmrem, environment;

  function resize() {
    if(!renderer) return;
    const width=Math.max(surface.clientWidth,1),height=Math.max(surface.clientHeight,1);
    const ratio=width/height;
    const viewSide=!inspect&&width<600?(kind==='orbit'?5.6:4.6):side;
    camera.left=-viewSide*Math.max(ratio,1)/2;camera.right=-camera.left;
    camera.top=viewSide*Math.max(1/ratio,1)/2;camera.bottom=-camera.top;camera.updateProjectionMatrix();
    host.dataset.viewSide=String(viewSide);
    roomCamera.aspect=ratio;roomCamera.updateProjectionMatrix();
    renderer.setSize(width,height,false);
    dirty=true;
  }
  function orient() {
    if(inspect)return;
    camera.position.set(seatX*7*Math.sin(tilt),7*Math.cos(tilt),seatZ*7*Math.sin(tilt));
    camera.up.set(-seatX*Math.cos(tilt),Math.sin(tilt),-seatZ*Math.cos(tilt));camera.lookAt(0,-.06,0);
  }
  function alignSeat(){
    const index=info?.state.players.findIndex(p=>p.id===info.human)??-1;
    const position=arena?.seatPositions[Math.max(0,index)];
    if(position){seatRadius=Math.hypot(position.x,position.z);seatX=position.x/seatRadius;seatZ=position.z/seatRadius;}
    host.dataset.seatX=seatX;host.dataset.seatZ=seatZ;orient();
  }
  function playEntrance(done){
    if(disposed)return;
    if(!renderer){done();return;}
    if(!arena){pendingEntrance=done;return;}
    alignSeat();roomMode=true;activeCamera=roomCamera;roomControls.enabled=false;
    host.dataset.entrance='true';entrance={start:performance.now(),done};dirty=true;
  }
  function animateEntrance(time){
    const elapsed=time-entrance.start, radius=seatRadius;
    const angle=Math.atan2(seatX,seatZ), arc=((angle-Math.PI+3*Math.PI)%(2*Math.PI))-Math.PI;
    const smooth=t=>t*t*(3-2*t);
    if(elapsed<2300){
      const t=smooth(Math.min(1,elapsed/2300));const a=Math.PI+arc*t;
      const r=radius+(kind==='orbit'?1.6:1.0)*(1-t)**3;
      roomCamera.position.set(Math.sin(a)*r,.45,Math.cos(a)*r);roomCamera.up.set(0,1,0);roomCamera.fov=58;
    }else{
      const t=smooth(Math.min(1,(elapsed-2300)/1900));
      roomCamera.position.set(seatX*radius*(1-t),.45+6.55*t,seatZ*radius*(1-t));
      roomCamera.up.set(-seatX*t,1-t,-seatZ*t).normalize();roomCamera.fov=58+(THREE.MathUtils.radToDeg(2*Math.atan(camera.top/7))-58)*t;
      if(t>=1){const done=entrance.done;entrance=null;tilt=targetTilt=0;orient();returnToBoard();host.dataset.entrance='false';done();return;}
    }
    roomCamera.lookAt(0,-.06,0);roomCamera.updateProjectionMatrix();dirty=true;
  }
  function loop(time) {
    if(disposed || !renderer) return;
    if(lobby&&time-lastLobbyFrame<50){frame=requestAnimationFrame(loop);return;}
    if(lobby)lastLobbyFrame=time;
    const delta=previousFrame?Math.min((time-previousFrame)/1000,.05):.016;previousFrame=time;
    const movingCamera=inspect||roomMode?false:tilt!==targetTilt;
    if(entrance)animateEntrance(time);
    else if(lobby){roomMode=true;activeCamera=roomCamera;const a=time*.000035;roomCamera.position.set(Math.sin(a)*6.4,2.65,Math.cos(a)*6.4);roomCamera.up.set(0,1,0);roomCamera.fov=58;roomCamera.lookAt(0,.25,0);roomCamera.updateProjectionMatrix();dirty=true;}
    else if(roomMode)roomControls?.update();
    else if(!inspect) {tilt+=(targetTilt-tilt)*Math.min(delta*8,1); if(Math.abs(targetTilt-tilt)<.002)tilt=targetTilt;orient();}
    else controls?.update();
    if(rotationGroup) {
      dirty=true;
      const progress=Math.min(1,(time-rotationStarted)/500);
      rotationGroup.rotation.y=(Math.PI/6)*(1-progress)**2;
      if(progress===1) rotationGroup=null;
    }
    if(dirty||movingCamera) {arena?.updateVisibility(activeCamera,roomMode);renderer.render(scene,activeCamera);dirty=false;}
    frame=requestAnimationFrame(loop);
  }
  function drawOrbit() {
    const {state,stage,animation}=info;
    state.board.forEach((slots,orbitIndex)=>{
      const orbit=new THREE.Group();dynamicGroup.add(orbit);
      slots.forEach((piece,directionIndex)=>{
        if(!piece)return;
        const model=instance(models.pieces,piece.type,piece.owner);
        at(model,orbitPosition(orbitIndex+1,directionIndex+1));
        orbit.add(model);
      });
      if(stage==='animation'&&animation?.orbit===orbitIndex+1) {
        const key=`${state.round}:${info.log?.length??0}:${animation.orbit}`;
        if(rotationKey!==key) {rotationStarted=performance.now();rotationKey=key;}
        rotationGroup=orbit;
        orbit.rotation.y=(Math.PI/6)*(1-Math.min(1,(performance.now()-rotationStarted)/500))**2;
      }
      if(slots.filter(Boolean).length>=state.playerCount && !(stage==='animation'&&animation?.orbit===orbitIndex+1)) {
        const full=new THREE.Mesh(fullOrbitGeometry[orbitIndex],fullOrbitMaterial);full.position.y=.012;
        dynamicGroup.add(full);
      }
    });
    if(selection?.orbit && info.canAct) {
      const position=orbitPosition(selection.orbit,selection.direction);
      const marker=at(new THREE.Mesh(ringGeometry,selection.allowed?selectionMaterial:blockedMaterial),[position[0],.01,position[2]]);
      dynamicGroup.add(marker);
      const ghost=instance(models.pieces,selection.satellite,info.human,selection.allowed);
      at(ghost,position);dynamicGroup.add(ghost);
    }
    if(info.previewPins&&!arena?.root.visible) {
      for(const [index,id] of Object.keys(PLAYER_COLORS).entries()) {
        const pin=instance(models.markers,'Pin',id);pin.scale.setScalar(1.12);
        pin.position.set((index-2.5)*.29,-1.004,2.34);dynamicGroup.add(pin);
      }
    }
  }
  function drawMaze() {
    const {state}=info;
    const junctions=new Set();
    for(const wall of state.walls) {
      const counts=new Map();
      for(const [x1,y1,x2,y2] of wall.segments) for(const key of [`${x1},${y1}`,`${x2},${y2}`]) counts.set(key,(counts.get(key)??0)+1);
      const joins=[...counts].filter(([,count])=>count>1).map(([key])=>key);
      const model=makeWall(models,wall);
      if(joins.some(key=>junctions.has(key)))model.position.y+=.014;
      joins.forEach(key=>junctions.add(key));dynamicGroup.add(model);
    }
    const designing=state.phase==='design';
    for(const player of state.players) {
      const goal=instance(models.markers,'Goal',player.id);at(goal,mazeCell(...player.goal));dynamicGroup.add(goal);
      const start=instance(models.markers,'Goal',player.id);start.scale.setScalar(.65);at(start,mazeCell(...player.start));dynamicGroup.add(start);
      const cell=designing?player.start:player.position;
      if(cell) {const pin=instance(models.markers,'Pin',player.id);at(pin,mazeCell(...cell));dynamicGroup.add(pin);}
    }
    if(designing && info.canAct) {
      const anchors=new THREE.InstancedMesh(vertexGeometry,vertexMaterial,81);const matrix=new THREE.Matrix4();let n=0;
      for(let y=0;y<=8;y++) for(let x=0;x<=8;x++) {const [vx,,vz]=mazeVertex(x,y);matrix.makeTranslation(vx,.009,vz);anchors.setMatrixAt(n++,matrix);}
      dynamicGroup.add(anchors);
      if(selection?.wall) dynamicGroup.add(makeWall(models,selection,selection.allowed));
    }
    const routes=state.result?.players??(state.phase==='navigation'?state.players.filter(player=>Array.isArray(player.path)):[]);
    for(const player of routes) {
      for(let i=1;i<player.path.length;i++) {
        const [x1,,z1]=mazeCell(...player.path[i-1]),[x2,,z2]=mazeCell(...player.path[i]);
        const route=new THREE.Mesh(routeGeometry,routeMaterials[player.id]);
        const distinct=routes.length>1?(player.id===state.players[0].id?-.026:.026):0;
        route.position.set((x1+x2)/2+(z1===z2?0:distinct),.012+(player.id===state.players[0].id?0:.007),(z1+z2)/2+(x1===x2?0:distinct));
        route.scale.x=Math.hypot(x2-x1,z2-z1);route.rotation.y=-Math.atan2(z2-z1,x2-x1);dynamicGroup.add(route);
      }
    }
  }
  function rebuild() {
    if(!models||!info||disposed)return;
    dynamicGroup.clear();rotationGroup=null;
    if(kind==='orbit')drawOrbit();else drawMaze();
    if(arena?.root.visible)for(const [index,position] of arena.seatPositions.entries()) {
      const player=info.state.players[index];if(!player||!position)continue;
      const marker=instance(models.markers,'Pin',player.id);marker.scale.setScalar(2.6);
      marker.position.copy(position);dynamicGroup.add(marker);
    }
    dirty=true;
  }
  function handlePointer(event) {
    if(roomMode||!info?.canAct||!models)return;
    const bounds=renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX-bounds.left)/bounds.width*2-1,-(event.clientY-bounds.top)/bounds.height*2+1);
    raycaster.setFromCamera(pointer,camera);if(!raycaster.ray.intersectPlane(plane,point))return;
    if(kind==='orbit') {
      const radius=Math.hypot(point.x,point.z),orbit=Math.round((radius-ORBIT_FIRST)/ORBIT_STEP)+1;
      if(orbit<1||orbit>7)return;
      const angle=Math.atan2(point.x,-point.z),raw=(Math.round(angle/(Math.PI/6))+12)%12,direction=raw||12;
      const [x,,z]=orbitPosition(orbit,direction);
      if(Math.hypot(x-point.x,z-point.z)>.14)return;
      onIntent({type:'slot',orbit,direction});
    } else if(info.state.phase==='design') {
      const x=Math.round(point.x/MAZE_CELL+4),y=Math.round(point.z/MAZE_CELL+4);
      if(x>=0&&x<=8&&y>=0&&y<=8)onIntent({type:'anchor',x,y});
    } else if(info.state.phase==='navigation') {
      const x=Math.floor(point.x/MAZE_CELL+4),y=Math.floor(point.z/MAZE_CELL+4);
      if(x>=0&&x<8&&y>=0&&y<8)onIntent({type:'cell',x,y});
    }
  }
  function inspectView(top=false,front=false) {
    if(!controls)return;
    returnToBoard();
    controls.enableDamping=false;controls.update();
    camera.zoom=kind==='maze' && !top && !front ? .78 : 1;
    // Forty-five degree elevation removes the exaggerated foreshortening of
    // the earlier low inspection angle. Equal X/Z offsets give a symmetric view.
    if(top)camera.position.set(0,7,.001);
    else if(front)camera.position.set(0,5.85,6.2);
    else camera.position.set(4.4,5.85,4.4);
    controls.target.set(0,top?0:-.38,0);camera.up.set(0,1,0);camera.updateProjectionMatrix();
    controls.update();controls.enableDamping=true;dirty=true;
  }
  function returnToBoard() {
    roomMode=false;activeCamera=camera;
    host.dataset.roomView='false';roomButton.textContent='경기장 보기';
    if(roomControls)roomControls.enabled=false;
    if(controls)controls.enabled=true;
    if(!inspect) {targetTilt=0;angleButton.textContent='사선 보기';}
    hemi.intensity=.78;key.intensity=2.15;fill.intensity=.65;scene.environmentIntensity=.65;
    if(arena)arena.root.visible=!tableOnly||!inspect;
    ground.visible=!arena?.root.visible;
    rebuild();
    resize();dirty=true;
  }
  function roomView() {
    if(!roomControls)return;
    roomMode=true;activeCamera=roomCamera;host.dataset.roomView='true';roomButton.textContent='게임판 보기';
    if(arena)arena.root.visible=true;
    ground.visible=!arena;
    if(controls)controls.enabled=false;
    hemi.intensity=.58;key.intensity=1.70;fill.intensity=.48;scene.environmentIntensity=.48;
    roomControls.enabled=true;roomControls.enableDamping=false;roomControls.update();
    if(kind==='orbit') {
      roomCamera.fov=58;roomCamera.position.set(0,3.05,9.4);roomControls.target.set(0,2.15,-1.1);
    } else {
      roomCamera.fov=51;roomCamera.position.set(0,2.0,5.9);roomControls.target.set(0,.54,-.75);
    }
    roomCamera.up.set(0,1,0);roomCamera.updateProjectionMatrix();
    roomControls.update();roomControls.enableDamping=true;rebuild();resize();dirty=true;
  }
  roomButton.onclick=()=>{if(roomMode){if(inspect)inspectView(true);else returnToBoard();}else roomView();};
  angleButton.onclick=()=>{
    if(inspect)inspectView(false);
    else {if(roomMode)returnToBoard();targetTilt=targetTilt===0?1.0:0;angleButton.textContent=targetTilt?'상단 보기':'사선 보기';}
  };
  topButton.onclick=()=>inspectView(true);
  frontButton.onclick=()=>inspectView(false,true);
  try {
    renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});
    renderer.setPixelRatio(lobby ? .85 : Math.min(window.devicePixelRatio||1,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.NeutralToneMapping;renderer.toneMappingExposure=1.0;
    renderer.shadowMap.enabled=!lobby;renderer.shadowMap.type=THREE.PCFShadowMap;
    if(lobby)renderer.transmissionResolutionScale=.5;
    surface.append(renderer.domElement);renderer.domElement.setAttribute('aria-label','3D 조작 화면');
    roomControls=new OrbitControls(roomCamera,renderer.domElement);
    roomControls.enabled=false;roomControls.enableDamping=true;roomControls.dampingFactor=.09;
    roomControls.minDistance=3;roomControls.maxDistance=24;roomControls.maxPolarAngle=Math.PI/2+.06;
    roomControls.addEventListener('change',()=>{dirty=true;});
    if(lobby){toolbar.hidden=true;roomMode=true;activeCamera=roomCamera;}
    else if(inspect) {
      controls=new OrbitControls(camera,renderer.domElement);
      controls.enableDamping=true;controls.dampingFactor=.09;controls.minZoom=.5;controls.maxZoom=5;
      controls.minPolarAngle=.001;controls.maxPolarAngle=Math.PI/2+.10;
      controls.addEventListener('change',()=>{dirty=true;});
      renderer.domElement.style.cursor='grab';
      if(tableOnly)inspectView(false);else roomView();
    } else renderer.domElement.addEventListener('pointerdown',handlePointer);
    pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();environment=pmrem.fromScene(room,.04);scene.environment=environment.texture;scene.environmentIntensity=.65;room.dispose();
    observer=new ResizeObserver(resize);observer.observe(surface);resize();orient();frame=requestAnimationFrame(loop);
    loadBoardModels(kind).then(loaded=>{
      if(disposed)return;models=loaded;
      const table=instance(models.board,kind==='orbit'?'OrbitTable':'MazeTable');staticGroup.add(table);
      arena=createArena(models,kind);staticGroup.add(arena.root);arena.root.visible=!tableOnly||roomMode;
      ground.visible=!arena.root.visible;
      status.textContent=inspect?'드래그 회전 · 휠 확대/축소 · 우클릭 드래그 이동':'3D 모델 준비 완료';host.dataset.ready='true';alignSeat();rebuild();if(pendingEntrance){const done=pendingEntrance;pendingEntrance=null;playEntrance(done);}
    }).catch(error=>{if(!disposed){status.textContent='3D 모델 로딩 실패 · 아래 2D 판을 이용하세요';console.error(error);pendingEntrance?.();pendingEntrance=null;}});
  } catch(error) {status.textContent='WebGL 초기화 실패 · 아래 2D 판을 이용하세요';console.error(error);}
  return {
    attach(container){container.append(host);resize();},
    update(next,nextSelection=null){info=next;selection=nextSelection;if(!inspect&&!lobby)alignSeat();rebuild();},
    playEntrance,
    screenDelta(dx,dy){return [Math.round(dx*seatZ+dy*seatX),Math.round(-dx*seatX+dy*seatZ)];},
    toggleRoomView(){if(roomMode){if(inspect)inspectView(true);else returnToBoard();}else roomView();return roomMode;},
    dispose(){disposed=true; if(frame!==null)cancelAnimationFrame(frame);observer?.disconnect();controls?.dispose();roomControls?.dispose();renderer?.domElement.removeEventListener('pointerdown',handlePointer);environment?.dispose();pmrem?.dispose();renderer?.dispose();ground.geometry.dispose();ground.material.dispose();host.remove();},
  };
}
