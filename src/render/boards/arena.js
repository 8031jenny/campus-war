import * as THREE from 'three';
import { instance } from './assets.js';

export function createArena(models, kind) {
  const root=instance(models.arena,kind==='orbit'?'OrbitArena':'MazeArena');
  const sections=[],anchors=[],seats=[],lights=[],roomLights=[];
  let roof=null;
  root.traverse(object=>{
    if(object.userData.outwardX!==undefined)sections.push(object);
    if(object.userData.isRoof)roof=object;
    const originalName=object.userData.name??object.name;
    const seat=originalName.match(/^SeatMarker_(\d+)/);
    if(seat)anchors[Number(seat[1])-1]=object;
    const chair=originalName.match(/^Seat_(\d+)(?:\.\d+)?$/);
    if(chair)seats[Number(chair[1])-1]=object;
    if(object.userData.arenaLight)lights.push(object);
    if(object.isMesh) {
      object.castShadow=object.name.startsWith('Chair_')||object.name.startsWith('StairsAndRails');
      object.receiveShadow=true;
    }
  });
  // Physical fixtures are part of the exported GLB. Only their matching warm
  // illumination is instantiated here, so there are no extra accent sources.
  for(const marker of lights) {
    const isCeiling=marker.userData.arenaLight==='ceiling';
    if(isCeiling)continue; // Board key light also provides ceiling illumination in the overhead view.
    const light=new THREE.PointLight('#f6c091',4.5,2.5,2);
    marker.add(light);roomLights.push(light);
  }
  root.updateMatrixWorld(true);
  const seatPositions=anchors.map((anchor,index)=>{
    const position=(seats[index]??anchor).getWorldPosition(new THREE.Vector3());
    if(seats[index])position.y+=.67;
    return position;
  });
  function updateVisibility(camera,roomView) {
    for(const light of roomLights)light.visible=roomView;
    for(const section of sections) {
      const p=section.userData;
      const outside=camera.position.x*p.outwardX+camera.position.z*p.outwardZ>p.planeDistance+.08;
      section.visible=!outside;
    }
    if(roof)roof.visible=roomView&&camera.position.y<root.userData.roofHeight-.08;
  }
  return {root,seatPositions,updateVisibility};
}
