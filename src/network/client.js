import { io } from 'socket.io-client';

const storageKey='campus-war-room';
export function savedRoom(){try{return JSON.parse(sessionStorage.getItem(storageKey));}catch{return null;}}
function store(value){try{if(value)sessionStorage.setItem(storageKey,JSON.stringify(value));else sessionStorage.removeItem(storageKey);}catch{}}

export function createOnlineSession({onUpdate,onStatus,onError,onLost,credentials=null}){
  const socket=io({autoConnect:false,timeout:8000,reconnection:true});
  let identity=credentials,closing=false;
  const request=(event,payload={})=>new Promise(resolve=>{
    if(!socket.connected){resolve({ok:false,error:'DISCONNECTED'});return;}
    socket.timeout(10000).emit(event,payload,(error,result)=>resolve(error?{ok:false,error:'NO_RESPONSE'}:result));
  });
  socket.on('room:update',packet=>{if(!closing)onUpdate(packet);});
  socket.on('disconnect',()=>{if(!closing)onStatus('서버 연결이 끊겼습니다. 재연결 중…');});
  socket.on('connect_error',()=>{if(!closing)onStatus('서버 연결을 확인하는 중…');});
  socket.on('connect',async()=>{
    if(!identity)return;
    const response=await request('room:resume',identity);
    if(closing)return;
    if(!response.ok){identity=null;store(null);onLost(response.error);}
    else onStatus('');
  });
  function connect(){
    if(socket.connected)return Promise.resolve(true);
    return new Promise(resolve=>{
      const done=connected=>{clearTimeout(timer);socket.off('connect',success);socket.off('connect_error',fail);resolve(connected);};
      const success=()=>done(true),fail=()=>done(false);
      const timer=setTimeout(()=>done(false),10000);
      socket.once('connect',success);socket.once('connect_error',fail);socket.connect();
    });
  }
  async function join(event,payload){
    onStatus('온라인 서버 연결 중…');
    if(!await connect()){onError('DISCONNECTED');return {ok:false};}
    const result=await request(event,payload);
    if(result.ok){identity={code:result.code,token:result.token};store(identity);onStatus('');}
    else onError(result.error);
    return result;
  }
  async function send(event,payload){const result=await request(event,payload);if(!result.ok)onError(result.error);return result;}
  return {create:()=>join('room:create',{}),join:code=>join('room:join',{code}),send,
    resume(){socket.connect();},
    close({leave=true}={}){closing=true;if(leave)store(null);if(leave&&socket.connected)request('room:leave').finally(()=>socket.disconnect());else socket.disconnect();},
    connected:()=>socket.connected};
}

// The existing 3D views read this same match interface. Only the server can apply actions.
export function createRemoteMatch(session,onChange,onError){
  let current,matchId,pending=false,disposed=false;
  function receive(packet){
    if(disposed||!packet.match)return;
    matchId=packet.matchId;const now=performance.now(),info=packet.match;
    current={...info,deadline:info.deadline===null?null:now+info.deadline,stageDeadline:info.stageDeadline===null?null:now+info.stageDeadline,
      skipVotes:packet.skipVotes,skipRequired:packet.skipRequired,skipVoted:packet.skipVotes.includes(packet.you)};
    pending=false;
  }
  function snapshot(){return {...current,canAct:current.canAct&&!pending&&session.connected()};}
  function submit(action){
    if(disposed||pending||!snapshot().canAct)return {ok:false,error:'INPUT_LOCKED'};
    pending=true;const {turnToken,revision}=current;
    session.send('match:action',{matchId,turnToken,revision,action}).then(result=>{
      if(disposed)return;pending=false;onChange();
    });
    onChange();return {ok:true};
  }
  return {receive,snapshot,submit,now:()=>performance.now(),reset(){},
    startTurn(){session.send('match:ready',{matchId});},
    skipSettlement(){if(current.stage!=='settlement'||current.skipVoted)return false;session.send('match:skip',{matchId,round:current.settlement.round});return true;},
    dispose(){disposed=true;}};
}
