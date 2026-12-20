import { MISSIONS } from '../simulation/orbit/engine.js';

const patterns={
  rightAngle:{points:[[1,12],[3,3]],description:'서로 다른 궤도에서 두 위성이 90° 차이에 위치합니다.',caption:'90°'},
  opposition:{points:[[1,12],[3,6]],description:'서로 다른 궤도에서 두 위성이 180° 차이에 위치합니다.',caption:'180°'},
  cluster:{points:[[2,11],[2,12],[2,1]],description:'같은 궤도에서 자기 위성이 연속 세 방향에 놓입니다.'},
  doubleAlignment:{points:[[1,3],[3,3],[1,9],[3,9]],description:'두 방향 각각에 자기 위성이 두 기 이상 정렬됩니다.'},
  cross:{points:[[2,12],[2,3],[2,6],[2,9]],description:'90° 간격의 네 방향에 자기 위성이 하나 이상 놓입니다.'},
  grandAlignment:{points:[[1,3],[2,3],[3,3],[4,3]],description:'한 방향에 자기 위성이 네 기 이상 정렬됩니다.'},
};

export function missionPanel(ids,expanded) {
  if(!ids.length)return '<div class="hud-section-label">공개 임무</div><p class="hud-empty">모든 임무 완료</p>';
  return `<div class="hud-section-label">공개 임무</div><div class="hud-mission-list">${ids.map(id=>{
    const mission=MISSIONS[id],pattern=patterns[id];
    return `<div class="hud-mission-entry"><button class="hud-mission-card" data-mission="${id}" aria-expanded="${expanded===id}" aria-label="${mission.name} +${mission.vp}VP, ${pattern.description}"><canvas width="104" height="104" data-mission-diagram="${id}" aria-hidden="true"></canvas><span><b>${mission.name}</b>${pattern.caption?`<small>${pattern.caption}</small>`:''}</span><strong>+${mission.vp}<small>VP</small></strong></button>${expanded===id?`<p class="hud-mission-description">${pattern.description}</p>`:''}</div>`;
  }).join('')}</div>`;
}

export function drawMissionDiagrams(container) {
  const theme=getComputedStyle(container);
  const brass=theme.getPropertyValue('--ui-bronze').trim()||'#a58c70';
  const highlight=theme.getPropertyValue('--ui-bronze-light').trim()||'#c4ad91';
  for(const canvas of container.querySelectorAll('[data-mission-diagram]')) {
    const id=canvas.dataset.missionDiagram,pattern=patterns[id],ctx=canvas.getContext('2d');
    const center=52,radii=[9,19,29,39];
    ctx.clearRect(0,0,104,104);ctx.strokeStyle='#675943';ctx.lineWidth=1.5;
    for(const radius of radii){ctx.beginPath();ctx.arc(center,center,radius,0,Math.PI*2);ctx.stroke();}
    const active=new Set(pattern.points.map(([,d])=>d));
    for(let d=1;d<=12;d++) {
      const angle=d*Math.PI/6,highlight=active.has(d);ctx.beginPath();ctx.moveTo(center,center);
      ctx.lineTo(center+Math.sin(angle)*42,center-Math.cos(angle)*42);ctx.strokeStyle=highlight?brass:'#40382E';ctx.lineWidth=highlight?2:1;ctx.stroke();
    }
    for(const [ring,direction] of pattern.points) {
      const angle=direction*Math.PI/6,radius=radii[ring-1];
      ctx.beginPath();ctx.arc(center+Math.sin(angle)*radius,center-Math.cos(angle)*radius,5.5,0,Math.PI*2);
      ctx.fillStyle=highlight;ctx.fill();ctx.strokeStyle='#201810';ctx.lineWidth=1.3;ctx.stroke();
    }
  }
}
