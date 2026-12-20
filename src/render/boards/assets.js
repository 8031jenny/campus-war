import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLAYER_COLORS } from '../../simulation/player-colors.js';

const loader = new GLTFLoader();
const files = new Map();
const coloredMaterials = new Map();
const ghostMaterials = new Map();

function load(file) {
  if (!files.has(file)) files.set(file, loader.loadAsync(`${import.meta.env.BASE_URL}models/${file}.glb`)
    .then(gltf => gltf.scene).catch(error => { files.delete(file); throw error; }));
  return files.get(file);
}

export async function loadBoardModels(kind) {
  const table = kind === 'orbit' ? 'orbit-table' : 'maze-table';
  const props = kind === 'orbit' ? 'satellites' : 'walls';
  const [board, pieces, markers, arena] = await Promise.all([load(table), load(props), load('markers'), load(`${kind}-arena`)]);
  return { board, pieces, markers, arena };
}

function recolor(material, owner) {
  if (!owner || !material.name.startsWith('Owner_')) return material;
  const key = `${material.uuid}:${owner}`;
  if (!coloredMaterials.has(key)) {
    const colored = material.clone();
    colored.name = `${material.name}_${owner}`;
    colored.color?.set(PLAYER_COLORS[owner]);
    if(material.name==='Owner_Glow') {
      colored.emissive?.set(PLAYER_COLORS[owner]);
      colored.emissiveIntensity=.32;
    }
    if(material.name==='Owner_Glass') {
      colored.attenuationColor?.set(PLAYER_COLORS[owner]);
      colored.thickness=.055;
      colored.attenuationDistance=.16;
    }
    coloredMaterials.set(key, colored);
  }
  return coloredMaterials.get(key);
}

function ghost(material, allowed) {
  const key = `${material.uuid}:${allowed}`;
  if (!ghostMaterials.has(key)) {
    const result = material.clone();
    result.transparent = true;
    result.opacity = .55;
    result.depthWrite = false;
    if ('transmission' in result) result.transmission = 0;
    if (!allowed) result.color?.set('#ff5555');
    ghostMaterials.set(key, result);
  }
  return ghostMaterials.get(key);
}

export function instance(source, name, owner, preview = null) {
  const template = source.getObjectByName(name);
  if (!template) throw new Error(`Missing GLB node: ${name}`);
  const model = template.clone(true);
  model.traverse(object => {
    if (!object.isMesh) return;
    const map = material => {
      const tinted = recolor(material, owner);
      return preview === null ? tinted : ghost(tinted, preview);
    };
    object.material = Array.isArray(object.material) ? object.material.map(map) : map(object.material);
    object.castShadow = preview === null;
    object.receiveShadow = true;
  });
  return model;
}
