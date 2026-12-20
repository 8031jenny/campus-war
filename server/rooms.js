import { randomInt, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { createMatch } from '../src/simulation/local/controller.js';
import { orbitAdapter } from '../src/simulation/local/orbit-adapter.js';
import { mazeAdapter } from '../src/simulation/local/maze-adapter.js';
import { createContest, chooseContestAI, chooseContestPlayer, finishContest } from '../src/simulation/contest.js';

const IDS=Array.from({length:6},(_,index)=>`P${index+1}`);
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function computeAI(request,done){
  const worker=new Worker(new URL('./ai-thread.js',import.meta.url));
  worker.once('message',result=>{worker.terminate();done(result.error??null,result.action);});
  worker.once('error',error=>{worker.terminate();done(error.message);});
  worker.postMessage(request);
  return ()=>worker.terminate();
}

export function attachRooms(io,{aiDelayMs,settlementMs=12000,introTimeout=20000,decisionTimeout=30000,entryTimeout=15000,compute=computeAI,rotationMs=500,random=Math.random,publicUrl=null}={}){
  const rooms=new Map();
  const inviteBase=publicUrl&&['https:','http:'].includes(new URL(publicUrl).protocol)?new URL(publicUrl).origin:null;
  const replyError=(error)=>({ok:false,error});
  const connected=room=>[...room.members.values()].filter(member=>member.socketId);
  const isConnected=(room,id)=>Boolean(room.members.get(id)?.socketId);
  const pair=room=>[room.contest?.last,room.contest?.opponent];
  function code(){let value;do{value=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');}while(rooms.has(value));return value;}

  function publicPacket(room,member){
    const inMaze=room.kind==='maze';
    const participant=!inMaze||pair(room).includes(member.id);
    const watching=participant||room.watchers.has(member.id)||room.phase==='finished';
    let match=null;
    if(room.match&&watching){
      match=room.match.snapshot(participant?member.id:null);
      if(room.kind==='orbit')match.state=orbitAdapter.publicState(match.state);
      const now=room.match.now();
      match={...match,deadline:match.deadline===null?null:Math.max(0,match.deadline-now),stageDeadline:match.stageDeadline==null?null:Math.max(0,match.stageDeadline-now),
        humanIds:connected(room).map(m=>m.id),online:true};
    }
    return {code:room.code,you:member.id,host:room.host,inviteBase,phase:inMaze&&!watching?'selection':room.phase,kind:watching?room.kind:null,
      matchId:room.matchId,match,contest:room.contest,decisionRemaining:room.decisionDeadline?Math.max(0,room.decisionDeadline-Date.now()):null,
      members:IDS.map(id=>({id,human:room.members.has(id),connected:isConnected(room,id)})),
      skipVotes:[...room.skipVotes],skipRequired:connected(room).length};
  }
  function publish(room){for(const member of connected(room))io.to(member.socketId).emit('room:update',publicPacket(room,member));}
  function clearPhaseTimer(room){clearTimeout(room.phaseTimer);room.phaseTimer=null;room.decisionDeadline=null;}
  function removeRoom(room){clearPhaseTimer(room);clearTimeout(room.cleanupTimer);room.match?.dispose();rooms.delete(room.code);}
  function scheduleCleanup(room){clearTimeout(room.cleanupTimer);if(!connected(room).length)room.cleanupTimer=setTimeout(()=>removeRoom(room),180000);}
  function getMember(socket){const room=rooms.get(socket.data.roomCode);const member=room?.members.get(socket.data.playerId);return member?.socketId===socket.id?{room,member}:null;}
  function attach(socket,room,member){
    member.socketId=socket.id;socket.data.roomCode=room.code;socket.data.playerId=member.id;clearTimeout(room.cleanupTimer);
    if(room.phase==='waiting'&&!isConnected(room,room.host))room.host=member.id;
    return {ok:true,code:room.code,playerId:member.id,token:member.token};
  }
  function leave(socket,explicit=false){
    const found=getMember(socket);if(!found)return;
    const {room,member}=found;member.socketId=null;socket.data.roomCode=null;socket.data.playerId=null;
    if(room.phase==='waiting'&&explicit)room.members.delete(member.id);
    if(room.host===member.id&&room.phase==='waiting')room.host=connected(room)[0]?.id??room.host;
    if(room.phase==='waiting'&&!room.members.size){removeRoom(room);return;}
    if(explicit&&!connected(room).length){removeRoom(room);return;}
    scheduleCleanup(room);publish(room);
    if(room.match?.snapshot().stage==='intro')maybeStart(room);
    if(room.phase==='selection'&&room.contest?.actor===member.id)scheduleDecision(room);
    if(room.phase==='selection'&&room.contest?.phase==='deathmatchReady')maybeMaze(room);
    maybeSkip(room);
  }
  function activeHumans(room){return connected(room).filter(m=>room.kind!=='maze'||pair(room).includes(m.id));}
  function maybeStart(room){
    if(room.match?.snapshot().stage!=='intro')return;
    if(activeHumans(room).every(member=>room.ready.has(member.id))){clearPhaseTimer(room);room.match.startTurn();}
  }
  function startMatch(room,kind){
    clearPhaseTimer(room);room.match?.dispose();room.kind=kind;room.phase=kind;room.matchId++;room.ready=new Set();room.skipVotes=new Set();room.skipRound=null;
    if(kind==='orbit'){room.contest=null;room.watchers=new Set();}
    const match=createMatch({adapter:kind==='orbit'?orbitAdapter:mazeAdapter,human:null,isHuman:id=>isConnected(room,id),
      options:kind==='maze'?{participants:pair(room)}:{},random,computeAI:compute,aiDelayMs,rotationMs,settlementMs,onChange:info=>{
        if(room.match!==match)return;
        if(info.stage==='settlement'&&room.skipRound!==info.settlement.round){room.skipRound=info.settlement.round;room.skipVotes.clear();}
        if(info.stage==='finished'&&kind==='orbit'&&room.phase==='orbit'){
          room.contest=createContest(info.state,null);room.phase='selection';scheduleDecision(room);
        }else if(info.stage==='finished'&&kind==='maze'&&!info.state.result?.draw&&room.phase==='maze'){
          room.contest=finishContest(room.contest,info.state.result);room.phase='finished';clearPhaseTimer(room);
        }
        publish(room);
      }});
    room.match=match;match.reset({deferStart:true});
    room.phaseTimer=setTimeout(()=>{room.phaseTimer=null;match.startTurn();},introTimeout);
    maybeStart(room);
  }
  function scheduleDecision(room){
    clearPhaseTimer(room);const current=room.contest;if(!current)return;
    if(current.phase==='replay'){
      room.phaseTimer=setTimeout(()=>startMatch(room,'orbit'),10000);return;
    }
    if(current.phase==='deathmatchReady'){
      room.watchers=new Set();room.entryReady=new Set();room.decisionDeadline=Date.now()+entryTimeout;
      room.phaseTimer=setTimeout(()=>startMatch(room,'maze'),entryTimeout);return;
    }
    if(!current.actor)return;
    const delay=isConnected(room,current.actor)?decisionTimeout:(aiDelayMs??2000);
    room.decisionDeadline=Date.now()+delay;
    room.phaseTimer=setTimeout(()=>{
      if(room.contest!==current)return;
      advanceChoice(room,current.actor,chooseContestAI(current));
    },delay);
  }
  function advanceChoice(room,actor,target){
    const next=chooseContestPlayer(room.contest,actor,target);if(!next)return replyError('INVALID_CHOICE');
    room.contest=next;scheduleDecision(room);publish(room);return {ok:true};
  }
  function maybeMaze(room){
    if(room.contest?.phase!=='deathmatchReady'||room.kind!=='orbit')return;
    const humanPair=pair(room).filter(id=>isConnected(room,id));
    if(humanPair.every(id=>room.entryReady.has(id))&&(humanPair.length||room.watchers.size))startMatch(room,'maze');
  }
  function maybeSkip(room){
    if(room.match?.snapshot().stage!=='settlement')return;
    const humans=connected(room);if(humans.length&&humans.every(m=>room.skipVotes.has(m.id)))room.match.skipSettlement();
  }

  io.on('connection',socket=>{
    function handle(event,fn){socket.on(event,(payload={},ack=()=>{})=>{
      if(typeof ack!=='function')return;
      try{ack(fn(payload??{}));}catch(error){console.error(event,error.message);ack(replyError('SERVER_ERROR'));}
    });}
    handle('room:create',()=>{
      if(getMember(socket))return replyError('ALREADY_IN_ROOM');
      if(rooms.size>=100)return replyError('SERVER_BUSY');
      const room={code:code(),members:new Map(),host:'P1',phase:'waiting',kind:null,match:null,matchId:0,contest:null,watchers:new Set(),skipVotes:new Set(),ready:new Set()};
      const member={id:'P1',token:randomUUID(),socketId:null};room.members.set(member.id,member);rooms.set(room.code,room);
      const result=attach(socket,room,member);publish(room);return result;
    });
    handle('room:join',({code:roomCode})=>{
      if(getMember(socket))return replyError('ALREADY_IN_ROOM');
      const room=rooms.get(String(roomCode).toUpperCase().trim());if(!room)return replyError('ROOM_NOT_FOUND');
      if(room.phase!=='waiting')return replyError('ROOM_STARTED');
      const id=IDS.find(id=>!room.members.has(id));if(!id)return replyError('ROOM_FULL');
      const member={id,token:randomUUID(),socketId:null};room.members.set(id,member);
      const result=attach(socket,room,member);publish(room);return result;
    });
    handle('room:resume',({code:roomCode,token})=>{
      const room=rooms.get(roomCode),member=room&&[...room.members.values()].find(m=>m.token===token);
      if(!member)return replyError('ROOM_NOT_FOUND');
      const existing=getMember(socket);if(existing&&existing.room!==room)return replyError('ALREADY_IN_ROOM');
      if(member.socketId&&member.socketId!==socket.id){const previous=io.sockets.sockets.get(member.socketId);if(previous){previous.data.roomCode=null;previous.disconnect(true);}}
      const result=attach(socket,room,member);if(room.phase==='selection'&&room.contest?.actor===member.id)scheduleDecision(room);publish(room);return result;
    });
    handle('room:leave',()=>{leave(socket,true);return {ok:true};});
    handle('room:start',()=>{
      const found=getMember(socket);if(!found)return replyError('NOT_IN_ROOM');
      const {room,member}=found;if(room.phase!=='waiting'||room.host!==member.id)return replyError('HOST_ONLY');
      startMatch(room,'orbit');return {ok:true};
    });
    handle('match:ready',({matchId})=>{
      const found=getMember(socket);if(!found)return replyError('NOT_IN_ROOM');
      const {room,member}=found;if(matchId!==room.matchId)return replyError('STALE_MATCH');
      room.ready.add(member.id);maybeStart(room);return {ok:true};
    });
    handle('match:action',({matchId,turnToken,revision,action})=>{
      const found=getMember(socket);if(!found)return replyError('NOT_IN_ROOM');
      const {room,member}=found;if(!room.match||!['orbit','maze'].includes(room.phase)||matchId!==room.matchId)return replyError('STALE_MATCH');
      const info=room.match.snapshot(member.id);
      if(info.turnToken!==turnToken||info.revision!==revision)return replyError('STALE_TURN');
      const result=room.match.submitFor(member.id,action);return result.ok?{ok:true}:replyError(result.error);
    });
    handle('match:skip',({matchId,round})=>{
      const found=getMember(socket);if(!found)return replyError('NOT_IN_ROOM');
      const {room,member}=found;if(matchId!==room.matchId||room.match?.snapshot().stage!=='settlement'||room.skipRound!==round)return replyError('STALE_TURN');
      room.skipVotes.add(member.id);maybeSkip(room);publish(room);return {ok:true};
    });
    handle('contest:choose',({target,phase,matchId})=>{
      const found=getMember(socket);if(!found||found.room.phase!=='selection'||!found.room.contest?.actor)return replyError('INVALID_CHOICE');
      if(found.room.contest.phase!==phase||found.room.matchId!==matchId)return replyError('STALE_TURN');
      return advanceChoice(found.room,found.member.id,target);
    });
    handle('contest:enter',()=>{
      const found=getMember(socket);if(!found)return replyError('NOT_IN_ROOM');
      const {room,member}=found;if(room.contest?.phase!=='deathmatchReady')return replyError('STALE_MATCH');
      room.watchers.add(member.id);room.entryReady.add(member.id);maybeMaze(room);publish(room);return {ok:true};
    });
    handle('contest:replay',()=>{
      const found=getMember(socket);if(!found||found.room.contest?.phase!=='replay')return replyError('STALE_MATCH');
      if(found.room.host!==found.member.id)return replyError('HOST_ONLY');startMatch(found.room,'orbit');return {ok:true};
    });
    socket.on('disconnect',()=>leave(socket));
  });
  return {rooms,dispose(){for(const room of rooms.values())removeRoom(room);}};
}
