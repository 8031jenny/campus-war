import { rankPlayers } from './orbit/engine.js';

export function createContest(orbitState,human) {
  const ranking=rankPlayers(orbitState);
  const winners=ranking.filter(p=>p.rank===1).map(p=>p.playerId);
  const bottom=ranking.filter(p=>p.rank===ranking.at(-1).rank).map(p=>p.playerId);
  const judge=winners.includes(human)?human:winners[0];
  const state={ranking,winners,bottom,judge,protected:[...winners],last:null,opponent:null,phase:'resolveLast',actor:judge};
  if(ranking.length-winners.length<2)return {...state,phase:'replay',actor:null};
  return bottom.length===1?afterLast({...state,last:bottom[0]}):state;
}

function afterLast(state) {
  if(state.winners.length===1&&state.ranking.length-state.protected.length>2)
    return {...state,phase:'grant',actor:state.winners[0]};
  return {...state,phase:'nominate',actor:state.last};
}

export function eligibleContestChoices(state) {
  const ids=state.ranking.map(p=>p.playerId);
  if(state.phase==='resolveLast')return state.bottom.filter(id=>!state.protected.includes(id));
  if(state.phase==='grant'||state.phase==='nominate')return ids.filter(id=>id!==state.last&&!state.protected.includes(id));
  return [];
}

export function chooseContestPlayer(state,actor,target) {
  if(actor!==state.actor||!eligibleContestChoices(state).includes(target))return null;
  if(state.phase==='resolveLast')return afterLast({...state,last:target});
  if(state.phase==='grant')return {...state,protected:[...state.protected,target],phase:'nominate',actor:state.last};
  return {...state,opponent:target,phase:'deathmatchReady',actor:null};
}

export function chooseContestAI(state) {
  const choices=eligibleContestChoices(state);
  return state.phase==='grant'?choices[0]:choices.at(-1);
}

export function finishContest(state,result) {
  if(state.phase!=='deathmatchReady'||!result||result.draw||![state.last,state.opponent].includes(result.winner))return null;
  const eliminated=result.winner===state.last?state.opponent:state.last;
  return {...state,phase:'finished',winner:result.winner,eliminated,mazeResult:result,survivors:state.ranking.map(p=>p.playerId).filter(id=>id!==eliminated)};
}
