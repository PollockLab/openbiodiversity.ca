import maplibregl from 'maplibre-gl';
import { thresholdOf, valuesAt } from '../data/sdmCategories';
import { GLTF, M_PER_DEG, mul, offset, rad, rot, scale } from './sdmFlightMath';

// Animals in flight mode: for a few species, one to three oversized animals roam the cells the model rates suitable, ahead of the plane.
// Each model is a Sketchfab rig baked by scripts/flight-model/bake_animal.py: its skin plus sampled joint matrices for each clip it keeps (no deaths or hits),
// skinned here on the CPU, which is cheap for three animals. Each animal strings clips into behaviours (walk, graze, sit, lie, rear, howl...) picked at random.

const credit = (title: string, url: string, licence: string, author = 'WildMesh 3D') =>
  `<a href="${url}" target="_blank" rel="noopener noreferrer">${title}</a> by ${author} (${licence})`;
// A behaviour is a run of clips: [clip, seconds to loop it for (from, to)]; a clip baked as played-once (a transition) plays through once,
// and 'hold' keeps the last pose for that long (the frog sits between jumps)
type Step = [string, number?, number?];
// fly: metres above the ground it flies at (birds, bats); glide: m/s it travels whatever the clip, for models whose clip flaps or stands in place
// rate: how fast its clips play (2 = twice as fast), where the model's own timing looks sluggish
type Kind = { file: string; length: number; credit: string; behaviours: [number, Step[]][]; fly?: number; glide?: number; rate?: number };
const BEAR: Kind = {
  file: 'grizzly', length: 1300, credit: credit('Bear model', 'https://sketchfab.com/3d-models/realistic-animated-bear-3d-model-bffc3c87d2d148ff8533e1cc8a11c9f1', 'CC BY 4.0'),
  behaviours: [
    [4, [['Walk', 4, 10]]], [2, [['WalkSlow', 4, 8]]], [1, [['Trot', 3, 6]]], [0.5, [['Run', 2, 4]]],
    [1, [['Stand_Idle_01', 4, 7]]], [1, [['Stand_Idle_02', 4, 7]]], [2, [['Stand_Eating_01', 6, 10]]],
    [1, [['Trans_Stand_to_Sitting'], ['Sitting_Idle_01', 5, 9], ['Trans_Sitting_to_Stand']]],
    [1, [['Trans_Stand_to_Lying'], ['Lying_Idle_01', 5, 10], ['Trans_Lying_to_Stand']]],
    [1, [['Trans_Stand_to_StandHind'], ['StandHind_Idle_01', 3, 5], ['Trans_StandHind_to_Stand']]],
    [0.7, [['Trans_Stand_to_StandAngry'], ['Attack_StandAngry_01_High', 3, 3], ['Trans_StandAngry_to_Stand']]],
  ],
};
const ELK: Kind = {
  file: 'elk', length: 1400, credit: credit('Elk model', 'https://sketchfab.com/3d-models/realistic-animated-elk-3d-model-787834f9caa2474d9f1814b807c072d7', 'CC BY 4.0'),
  behaviours: [
    [4, [['Walk', 4, 10]]], [2, [['WalkSlow', 4, 8]]], [1, [['Trot', 3, 6]]], [0.5, [['Run', 2, 4]]],
    [2, [['Stand_Breathing_01', 4, 8]]], [3, [['Stand_Eating_01', 8, 12]]],
    [1, [['Trans_Stand_to_Lying'], ['Lying_Breathing_01', 5, 10], ['Trans_Lying_to_Stand']]], [0.5, [['JumpStand']]],
  ],
};
const WOLF: Kind = {
  file: 'wolf', length: 1250, credit: credit('Wolf model', 'https://sketchfab.com/3d-models/wolf-realistic-3d-model-demo-free-8840b859a566485c874a27b1731e1db8', 'CC BY-NC 4.0'),
  behaviours: [[4, [['Wolf|Wolf_WalkFast_F', 4, 10]]], [1, [['Wolf|Wolf_Howl', 6, 6]]]],
};
const GATOR: Kind = {
  file: 'alligator', length: 2200, credit: credit('Alligator model', 'https://sketchfab.com/3d-models/alligator-realistic-3d-model-demo-free-80af5463728149baba78b12f70f6ff5c', 'CC BY-NC 4.0'),
  behaviours: [[2, [['AmericanAligator|AmericanAlligator_Trot_F', 3, 7]]], [3, [['AmericanAligator|AmericanAlligator_Idle', 6, 12]]]],
};
// length: m nose to tail, drawn a little larger than the plane so they read from the air
const FOX: Kind = {
  file: 'fox', length: 1250, credit: credit('Fox model', 'https://sketchfab.com/3d-models/fox-realistic-3d-model-demo-free-83b1b144712c43d282d90c2fb15ba450', 'CC BY-NC 4.0'),
  behaviours: [[4, [['Fox|Fox_WalkFast_F', 4, 10]]], [2, [['Fox|Fox_Stand', 5, 9]]], [1, [['Fox|Fox_Howl', 5, 5]]]],
};
const RABBIT: Kind = {
  file: 'rabbit', length: 1300, credit: credit('Rabbit model', 'https://sketchfab.com/3d-models/rabbit-realistic-3d-model-demo-free-d70284ea0d7644988bdcd327c3ffb59a', 'CC BY-NC 4.0'),
  behaviours: [[3, [['Rabbit|Rabbit_WalkSlow_F', 3, 7]]], [3, [['Rabbit|Rabbit_Idle', 5, 10]]]],
};
const SNAKE: Kind = {
  file: 'rattlesnake', length: 2400, credit: credit('Rattlesnake model', 'https://sketchfab.com/3d-models/model-31a-timber-rattlesnake-86ea4c029d004fbcb2ccc9409f5579cc', 'CC BY-NC 4.0', 'DigitalLife3D'),
  behaviours: [[1, [['Locomotion', 6, 14]]]],
};
const SK = (name: string, url: string, author: string, licence: string) => credit(`${name} model`, `https://sketchfab.com/3d-models/${url}`, licence, author);
const BAT: Kind = { file: 'bat', length: 320, fly: 1500, glide: 450, credit: SK('Bat', 'bat-8719886cf8f645ca9d53d766976baf9c', 'Dzimge', 'CC BY 4.0'), behaviours: [[1, [['ArmatureAction', 8, 16]]]] };
const BIGHORN: Kind = {
  file: 'bighorn', length: 1300, credit: SK('Bighorn sheep', 'bighorn-sheep-d02aca356cfb4d5b9836b7c4663bd447', 'Nioma van der Steen', 'CC BY 4.0'),
  behaviours: [[3, [['Take 001', 4, 10]]], [1, [['Take 001', 1.25, 1.25], ['hold', 3, 6]]]],
};
const BISON: Kind = { file: 'bison', length: 1700, credit: SK('Bison', 'bison-9714db0a851548a39973cc53d088a270', 'kenchoo', 'CC BY-NC 4.0'), behaviours: [[1, [['Animation', 10, 20]]]] };
const TORTOISE: Kind = {
  file: 'tortoise', length: 1100, credit: SK('Tortoise', 'tortoise-stylized-3d-model-6962703a97874ca9adc45e02c66c73f1', 'AnimalMesh 3D', 'CC BY-NC 4.0'),
  behaviours: [[3, [['TurtleALL_Walk', 6, 12]]], [2, [['TurtleALL_Idle', 4, 8]]], [1, [['TurtleALL_Idle2', 5.3, 5.3]]], [1, [['TurtleALL_Yawn', 10, 10]]]],
};
const BLUEBIRD: Kind = { file: 'bluebird', length: 800, credit: SK('Eastern bluebird', 'eastern-blue-bird-c646531de6a3494faeaf2d3ce91b9dd2', 'kenchoo', 'CC BY 4.0'), behaviours: [[1, [['Animation', 6, 12]]]] };
const FROG: Kind = { file: 'frog', length: 800, credit: SK('Frog', 'frog-b3fb06508c5649fd8ecb30d79e2b9050', 'gooseg489', 'CC BY 4.0'), behaviours: [[1, [['Frog|Jump'], ['hold', 1, 4]]]] };
const HARE: Kind = {
  file: 'hare', length: 1300, credit: SK('Hare', 'hare-animation-81964b01002e480091cfa801a8d8e91d', 'hino', 'CC BY 4.0'),
  behaviours: [[3, [['bunny_walk', 3, 7]]], [2, [['bunny_idle', 3, 6]]], [2, [['bunny_eat', 4, 8]]]],
};
const TURTLE: Kind = { file: 'turtle', length: 1100, glide: 80, credit: SK('Painted turtle', 'model-64a-eastern-painted-turtle-154214dec4c14e959e975aa8d17b1578', 'DigitalLife3D', 'CC BY-NC 4.0'), behaviours: [[1, [['Swim Cycle', 10, 20]]]] };
const OWL: Kind = { file: 'owl', length: 650, fly: 1800, glide: 400, credit: SK('Owl', 'owl-86ec461ab6404628b10fcdc26ac004dd', 'kenchoo', 'CC BY-NC 4.0'), behaviours: [[1, [['Animation', 8, 16]]]] };
const POLAR: Kind = { file: 'polarbear', length: 1500, credit: SK('Polar bear', 'polar-bear-deeb7f4add9f4c36abaacdb73ce3e553', 'kenchoo', 'CC BY 4.0'), behaviours: [[1, [['Animation', 8, 16]]]] };
const BLACKBEAR: Kind = { file: 'blackbear', length: 1600, credit: SK('American black bear', 'american-black-bear-7c304db470dc4b9f801acf587962f1e5', 'ucdavisterc', 'CC BY 4.0'), behaviours: [[1, [['CINEMA_4D_Main', 10, 20]]]] };
const POLARCUB: Kind = {
  file: 'polarcub', length: 1100, credit: SK('Polar bear cub', 'polarbearbaby-stylized-3d-model-a4e3592990794276b6adb098d217f0de', 'AnimalMesh 3D', 'CC BY-NC 4.0'),
  behaviours: [[3, [['PolarBearBALL_Walk', 4, 8]]], [1, [['PolarBearBALL_Run', 2, 4]]], [2, [['PolarBearBALL_Idle', 3, 6]]], [1, [['PolarBearBALL_Idle2', 4, 4]]], [1, [['PolarBearBALL_Play', 4, 4]]]],
};
const ROBIN: Kind = { file: 'robin', length: 800, credit: SK('Robin', 'robin-dd04863288ed4c5ea0d444945a4f67c2', 'kenchoo', 'CC BY 4.0'), behaviours: [[1, [['anim', 6, 12]]]] };
const GULL: Kind = { file: 'seagull', length: 450, fly: 2000, glide: 500, rate: 2, credit: SK('Seagull', 'seagull-1d3b3cea037f4fb3bc9fbd72013bb94a', 'kenchoo', 'CC BY-NC-SA 4.0'), behaviours: [[1, [['Animation', 8, 16]]]] };
const SKUNK: Kind = { file: 'skunk', length: 1000, credit: SK('Skunk', 'skunk-sf-16941307b02a4a6da205d365b99a601d', 'kenchoo', 'CC BY 4.0'), behaviours: [[1, [['Animation', 10, 20]]]] };
const TURKEY: Kind = { file: 'turkey', length: 1200, credit: SK('Turkey', 'turkey-d25f243c08b54edf88eb95fde0e4e9a1', 'kenchoo', 'CC BY-NC 4.0'), behaviours: [[1, [['Animation', 8, 16]]]] };
const WOODPECKER: Kind = { file: 'woodpecker', length: 500, fly: 1200, glide: 350, credit: SK('Woodpecker', 'woodpecker-7b6c1f3b93c0489280dc693044acfc1f', 'kenchoo', 'CC BY-NC 4.0'), behaviours: [[1, [['Animation', 8, 16]]]] };
const RAT: Kind = {
  file: 'rat', length: 900, credit: SK('Black rat', 'black-rat-free-download-3db3acb4140d4de8bd62a171212bad9c', 'Nestaeric', 'CC BY 4.0'),
  behaviours: [[3, [['Mammals|walk_A1', 4, 8]]], [1, [['Mammals|run_A1', 2, 4]]], [2, [['Mammals|idle_A1', 2.7, 5.3]]], [2, [['Mammals|idle_A2', 3.3, 6.7]]]],
};
const CHIPMUNK: Kind = { file: 'chipmunk', length: 800, credit: SK('Chipmunk', 'animated-chipmunk-209cfae5e4c647df8fca2691647229ff', 'igor-lir', 'CC BY 4.0'), behaviours: [[1, [['GltfAnimation 0', 10, 20]]]] };
const CROC: Kind = {
  file: 'crocodile', length: 2400, credit: SK('Crocodile', 'crocodile-172fe452ff70488191ba92779e5f4c31', 'planeta-elefante', 'CC BY 4.0'),
  behaviours: [[2, [['crocodileidle', 6, 12]]], [1, [['crocodilerun', 2, 4]]]],
};
const DUCK: Kind = { file: 'duck', length: 900, credit: SK('Duck', 'duck-walk-free-415584bc3224484fba20a482592e2157', 'Nyilonelycompany', 'CC BY 4.0'), behaviours: [[1, [['walk', 6, 12]]]] };
const LIZARD: Kind = {
  file: 'lizard', length: 1000, credit: SK('Lizard', 'lizard-cf3ea8020d334756836b71359f3e5766', 'LostBoyz2078', 'CC BY 4.0'),
  behaviours: [[2, [['GltfAnimation 0', 2, 5]]], [1, [['GltfAnimation 0', 1.57, 1.57], ['hold', 2, 5]]]],
};
const GECKO: Kind = { file: 'gecko', length: 900, credit: SK('House gecko', 'model-58a-house-gecko-50eca44a12d84a39b500658f2f8d891e', 'DigitalLife3D', 'CC BY-NC 4.0'), behaviours: [[1, [['Cycle', 10, 20]]]] };
const HUMMINGBIRD: Kind = {
  file: 'hummingbird', length: 500, fly: 1000, glide: 150,
  credit: SK('Hummingbird', 'lowpoly-humming-bird-animated-abc35c5c30fc44c282188c3065a6daf0', 'alexi.smnd', 'CC BY 4.0'), behaviours: [[1, [['ArmatureAction.002', 8, 16]]]],
};
const MOOSE: Kind = {
  file: 'moose', length: 1600, credit: credit('Moose model', 'https://sketchfab.com/3d-models/moose-realistic-3d-model-demo-free-0ee3d3f1e02746c89d6a5754dfd2ee67', 'CC BY-NC 4.0'),
  behaviours: [[2, [['Moose|Moose_WalkFast_F', 4, 8]]], [1, [['Moose|Moose_Idle', 8, 16]]]],
};
const RACCOON: Kind = { file: 'raccoon', length: 1100, credit: SK('Raccoon', 'raccoon-0c7274543ea3466389f99b96c61eee0f', 'kenchoo', 'CC BY-NC 4.0'), behaviours: [[1, [['Animation', 10, 20]]]] };
const AM = (name: string, url: string) => SK(name, url, 'AnimalMesh 3D', 'CC BY-NC 4.0');
const COYOTE: Kind = {
  file: 'coyote', length: 1250, credit: AM('Coyote', 'coyote-stylized-3d-model-8f17efa3f18449698f330137b0d5c6bf'),
  behaviours: [[3, [['CoyoteALL_Walking', 4, 8]]], [1, [['CoyoteALL_Running', 2, 4]]], [2, [['CoyoteALL_Sniffing', 2, 4], ['CoyoteALL_Walking', 3, 6]]],
    [1, [['CoyoteALL_Idle', 6.65, 6.65]]], [1, [['CoyoteALL_Restless', 6, 6]]], [1, [['CoyoteALL_Howling', 7.3, 7.3]]]],
};
const LYNX: Kind = {
  file: 'lynx', length: 1250, credit: AM('Lynx', 'lynx-stylized-3d-model-97888e9d061049e9acd2e7afa3f7d151'),
  behaviours: [[3, [['LynxALL_Walk', 4, 8]]], [1, [['LynxALL_Run', 2, 4]]], [1, [['LynxALL_Stand', 4, 6]]], [1, [['LynxALL_Idle', 5.3, 5.3]]],
    [1, [['LynxALL_Idle2', 4, 4]]], [1, [['LynxALL_Idle3', 2.45, 4.9]]], [1, [['LynxALL_Idle4', 3.6, 3.6]]]],
};
const EAGLE: Kind = { file: 'eagle', length: 900, fly: 1500, glide: 450, credit: SK('Eagle', 'eagle-dc34aa716318405d974883908181fb41', 'kenchoo', 'CC BY-NC 4.0'), behaviours: [[1, [['Animation', 6, 12]]]] };
const VULTURE: Kind = {
  file: 'vulture', length: 800, fly: 1800, glide: 450, credit: AM('Vulture', 'buzzard-stylized-3d-model-9bf0cdd7586042588671a0b30c549f86'),
  behaviours: [[2, [['BUZZARDALL_Soaring', 6, 12]]], [1, [['BUZZARDALL_FlyLoop', 4.6, 9.2]]], [1, [['BUZZARDALL_SlowFly', 4, 8]]]],
};
const FLAMINGO: Kind = {
  file: 'flamingo', length: 1000, credit: AM('Flamingo', 'flamingo-stylized-3d-model-808c28d7aae34be6bb69ad8244f55d9f'),
  behaviours: [[3, [['Flamingo-ALL_Walk', 5, 10]]], [2, [['Flamingo-ALL_OneLEgBEnt', 6.65, 6.65]]], [2, [['Flamingo-ALL_BendIdle', 6.65, 6.65]]], [1, [['Flamingo-ALL_Sleep', 6.65, 13.3]]]],
};
const HAMSTER: Kind = {
  file: 'hamster', length: 800, credit: AM('Hamster', 'hamster-stylized-3d-model-a394437d826846cf9faa58b535c07e3a'),
  behaviours: [[3, [['HamsterALL_Walk', 3, 6]]], [1, [['HamsterALL_Run', 1.5, 3]]], [2, [['HamsterALL_Sniff', 10, 10]]], [2, [['HamsterALL_Idle', 4.3, 4.3]]]],
};
const PIGEON: Kind = {
  file: 'pigeon', length: 700, credit: AM('Pigeon', 'pigeon-stylized-3d-model-51c7c1b29950416aa7b90b204ae46c0f'),
  behaviours: [[3, [['PigeonALL_Walk', 3, 6]]], [2, [['PigeonALL_Peck', 2.3, 4.6]]], [1, [['PigeonALL_Idle', 2.65, 5.3]]], [1, [['PigeonALL_Cooing', 2, 4]]]],
};
const SANDMOUSE: Kind = {
  file: 'sandmouse', length: 800, credit: AM('Sand mouse', 'sandmouse-stylized-3d-model-8472b7dc8596409f9c3cd83dce9403e1'),
  behaviours: [[3, [['SandMouseALL_Walk', 3, 6]]], [1, [['SandMouseALL_Run', 1.5, 3]]], [2, [['SandMouseALL_Idle', 5, 10]]], [1, [['SandMouseALL_Idle2', 7.3, 7.3]]],
    [1, [['SandMouseALL_Idle3', 6.3, 6.3]]], [1, [['SandMouseALL_DigIn'], ['hold', 1, 3], ['SandMouseALL_DigOut']]]],
};
const NY = (name: string, url: string) => SK(name, url, 'Nyilonelycompany', 'CC BY-NC 4.0');
// These three have no walk (the deer only eats; the mink and the armadillo are still), so they stay where they are and turn now and then
const DEER: Kind = { file: 'deer', length: 1100, credit: NY('Deer', 'deer-non-commercial-211dee27721d4a92874a171b1e7869e0'), behaviours: [[1, [['AnimalArmature|AnimalArmature|Eating', 6, 12]]]] };
const MINK: Kind = { file: 'mink', length: 800, credit: NY('Mink', 'mink-lowpoly-18b390f0dcc943288cc0971e5328159f'), behaviours: [[1, [['Play', 5, 10]]]] };
const ARMADILLO: Kind = { file: 'armadillo', length: 900, credit: NY('Armadillo', 'armadillonon-commercial-5c80d7841d924059b8802f5c91af33ae'), behaviours: [[1, [['still', 5, 10]]]] };
// Now and then an animal turns out to be a yeti running past, about 2.5 m tall on the animals' scale. Its credit shows only while one is out.
// In development, ?yeti in the address makes every animal one
const YETI: Kind = {
  file: 'yeti', length: 1050, credit: SK('Yeti', 'yeti-8ad8a68750904be696ebc2fad26915c9', 'toro ardido modelos 3d', 'CC BY 4.0'), behaviours: [[1, [['yeti_run.anm', 30, 60]]]],
};
const YETI_ODDS = import.meta.env.DEV && new URLSearchParams(location.search).has('yeti') ? 1 : 1 / 1000;
// Generic stand-ins cover look-alikes (any small mouse, any vole); a model of one particular animal covers only that species
const FROGS = ['lithobates-areolatus', 'lithobates-berlandieri', 'lithobates-blairi', 'lithobates-capito', 'lithobates-chiricahuensis', 'lithobates-kauffeldi', 'lithobates-palustris',
  'lithobates-pipiens', 'lithobates-sphenocephalus', 'lithobates-sylvaticus', 'lithobates-tarahumarae', 'lithobates-yavapaiensis', 'rana-aurora', 'rana-boylii', 'rana-cascadae', 'rana-draytonii',
  'rana-luteiventris', 'rana-muscosa', 'rana-pretiosa', 'rana-sierrae', 'aquarana-catesbeianus', 'aquarana-clamitans', 'aquarana-grylio', 'aquarana-heckscheri', 'aquarana-septentrionalis',
  'aquarana-virgatipes'];
const RATS = ['neotoma-albigula', 'neotoma-bryanti', 'neotoma-cinerea', 'neotoma-devia', 'neotoma-floridana', 'neotoma-fuscipes', 'neotoma-lepida', 'neotoma-leucodon', 'neotoma-macrotis',
  'neotoma-magister', 'neotoma-mexicana', 'neotoma-micropus', 'neotoma-stephensi', 'oryzomys-couesi', 'oryzomys-palustris', 'sigmodon-arizonae', 'sigmodon-fulviventer', 'sigmodon-hispidus',
  'sigmodon-ochrognathus'];
const MICE = ['baiomys-taylori', 'chaetodipus-baileyi', 'chaetodipus-californicus', 'chaetodipus-eremicus', 'chaetodipus-fallax', 'chaetodipus-formosus', 'chaetodipus-hispidus',
  'chaetodipus-intermedius', 'chaetodipus-nelsoni', 'chaetodipus-penicillatus', 'chaetodipus-rudinoris', 'chaetodipus-spinatus', 'dipodomys-agilis', 'dipodomys-californicus', 'dipodomys-compactus',
  'dipodomys-deserti', 'dipodomys-elator', 'dipodomys-heermanni', 'dipodomys-ingens', 'dipodomys-merriami', 'dipodomys-microps', 'dipodomys-nitratoides', 'dipodomys-ordii', 'dipodomys-panamintinus',
  'dipodomys-simulans', 'dipodomys-spectabilis', 'dipodomys-stephensi', 'microdipodops-megacephalus', 'microdipodops-pallidus', 'napaeozapus-insignis', 'ochrotomys-nuttalli', 'onychomys-arenicola',
  'onychomys-leucogaster', 'onychomys-torridus', 'perognathus-amplus', 'perognathus-fasciatus', 'perognathus-flavescens', 'perognathus-flavus', 'perognathus-inornatus', 'perognathus-longimembris',
  'perognathus-merriami', 'perognathus-parvus', 'peromyscus-attwateri', 'peromyscus-boylii', 'peromyscus-californicus', 'peromyscus-crinitus', 'peromyscus-eremicus', 'peromyscus-fraterculus',
  'peromyscus-gossypinus', 'peromyscus-gratus', 'peromyscus-keeni', 'peromyscus-leucopus', 'peromyscus-maniculatus', 'peromyscus-melanotis', 'peromyscus-merriami', 'peromyscus-nasutus',
  'peromyscus-pectoralis', 'peromyscus-polionotus', 'peromyscus-truei', 'podomys-floridanus', 'reithrodontomys-fulvescens', 'reithrodontomys-humulis', 'reithrodontomys-megalotis',
  'reithrodontomys-montanus', 'reithrodontomys-raviventris', 'zapus-hudsonius', 'zapus-princeps', 'zapus-trinotatus'];
const VOLES = ['arborimus-albipes', 'arborimus-longicaudus', 'arborimus-pomo', 'clethrionomys-californicus', 'clethrionomys-gapperi', 'clethrionomys-rutilus', 'dicrostonyx-groenlandicus',
  'lemmiscus-curtatus', 'lemmus-trimucronatus', 'microtus-californicus', 'microtus-chrotorrhinus', 'microtus-longicaudus', 'microtus-mexicanus', 'microtus-miurus', 'microtus-montanus',
  'microtus-ochrogaster', 'microtus-oregoni', 'microtus-pennsylvanicus', 'microtus-pinetorum', 'microtus-richardsoni', 'microtus-townsendii', 'microtus-xanthognathus', 'phenacomys-intermedius',
  'phenacomys-ungava', 'synaptomys-borealis', 'synaptomys-cooperi'];
const CHIPMUNKS = ['neotamias-alpinus', 'neotamias-amoenus', 'neotamias-canipes', 'neotamias-cinereicollis', 'neotamias-dorsalis', 'neotamias-merriami', 'neotamias-minimus', 'neotamias-obscurus',
  'neotamias-ochrogenys', 'neotamias-palmeri', 'neotamias-panamintinus', 'neotamias-quadrimaculatus', 'neotamias-quadrivittatus', 'neotamias-ruficaudus', 'neotamias-rufus', 'neotamias-senex',
  'neotamias-siskiyou', 'neotamias-sonomae', 'neotamias-speciosus', 'neotamias-townsendii', 'neotamias-umbrinus', 'tamias-striatus'];
const LIZARDS = ['anolis-carolinensis', 'aspidoscelis-burti', 'aspidoscelis-exsanguis', 'aspidoscelis-flagellicauda', 'aspidoscelis-gularis', 'aspidoscelis-hyperythrus', 'aspidoscelis-inornatus',
  'aspidoscelis-laredoensis', 'aspidoscelis-neomexicanus', 'aspidoscelis-neotesselatus', 'aspidoscelis-septemvittata', 'aspidoscelis-sexlineata', 'aspidoscelis-sonorae', 'aspidoscelis-tesselatus',
  'aspidoscelis-tigris', 'aspidoscelis-uniparens', 'aspidoscelis-velox', 'basiliscus-vittatus', 'callisaurus-draconoides', 'cophosaurus-texanus', 'crotaphytus-bicinctores', 'crotaphytus-collaris',
  'crotaphytus-nebrius', 'crotaphytus-reticulatus', 'crotaphytus-vestigium', 'dipsosaurus-dorsalis', 'elgaria-coerulea', 'elgaria-kingii', 'elgaria-multicarinata', 'gambelia-copeii', 'gambelia-sila',
  'gambelia-wislizenii', 'gerrhonotus-infernalis', 'holbrookia-elegans', 'holbrookia-lacerata', 'holbrookia-maculata', 'holbrookia-propinqua', 'petrosaurus-mearnsi', 'plestiodon-anthracinus',
  'plestiodon-callicephalus', 'plestiodon-egregius', 'plestiodon-fasciatus', 'plestiodon-gilberti', 'plestiodon-inexpectatus', 'plestiodon-laticeps', 'plestiodon-multivirgatus',
  'plestiodon-obsoletus', 'plestiodon-septentrionalis', 'plestiodon-skiltonianus', 'plestiodon-tetragrammus', 'sauromalus-ater', 'sceloporus-arenicolus', 'sceloporus-clarkii', 'sceloporus-graciosus',
  'sceloporus-grammicus', 'sceloporus-jarrovii', 'sceloporus-magister', 'sceloporus-merriami', 'sceloporus-occidentalis', 'sceloporus-olivaceus', 'sceloporus-orcutti', 'sceloporus-poinsettii',
  'sceloporus-serrifer', 'sceloporus-slevini', 'sceloporus-undulatus', 'sceloporus-vandenburgianus', 'sceloporus-variabilis', 'sceloporus-virgatus', 'sceloporus-woodi', 'scincella-lateralis',
  'uma-notata', 'uma-scoparia', 'urosaurus-graciosus', 'urosaurus-nigricaudus', 'urosaurus-ornatus', 'uta-stansburiana', 'xantusia-henshawi', 'xantusia-vigilis'];
const WOODPECKERS = ['colaptes-auratus', 'colaptes-chrysoides', 'dryobates-nuttallii', 'dryobates-pubescens', 'dryobates-scalaris', 'hylatomus-pileatus', 'leuconotopicus-albolarvatus',
  'leuconotopicus-arizonae', 'leuconotopicus-borealis', 'leuconotopicus-villosus', 'melanerpes-aurifrons', 'melanerpes-carolinus', 'melanerpes-erythrocephalus', 'melanerpes-formicivorus',
  'melanerpes-lewis', 'melanerpes-uropygialis', 'picoides-arcticus', 'picoides-tridactylus', 'sphyrapicus-nuchalis', 'sphyrapicus-ruber', 'sphyrapicus-thyroideus', 'sphyrapicus-varius'];
const HUMMINGBIRDS = ['amazilia-yucatanensis', 'archilochus-alexandri', 'archilochus-colubris', 'calothorax-lucifer', 'calypte-anna', 'calypte-costae', 'cynanthus-latirostris', 'eugenes-fulgens',
  'leucolia-violiceps', 'selasphorus-calliope', 'selasphorus-platycercus', 'selasphorus-rufus', 'selasphorus-sasin'];
const BATS = ['antrozous-pallidus', 'choeronycteris-mexicana', 'corynorhinus-rafinesquii', 'corynorhinus-townsendii', 'diphylla-ecaudata', 'enchisthenes-hartii', 'eptesicus-fuscus', 'euderma-maculatum',
  'eumops-perotis', 'eumops-underwoodi', 'idionycteris-phyllotis', 'lasionycteris-noctivagans', 'lasiurus-blossevillii', 'lasiurus-borealis', 'lasiurus-cinereus', 'lasiurus-ega', 'lasiurus-intermedius',
  'lasiurus-seminolus', 'lasiurus-xanthinus', 'leptonycteris-nivalis', 'leptonycteris-yerbabuenae', 'macrotus-californicus', 'molossus-molossus', 'mormoops-megalophylla', 'nycticeius-humeralis',
  'nyctinomops-femorosaccus', 'nyctinomops-macrotis', 'tadarida-brasiliensis', 'myotis-auriculus', 'myotis-austroriparius', 'myotis-californicus', 'myotis-ciliolabrum', 'myotis-evotis', 'myotis-grisescens',
  'myotis-lucifugus', 'myotis-melanorhinus', 'myotis-occultus', 'myotis-septentrionalis', 'myotis-sodalis', 'myotis-thysanodes', 'myotis-velifer', 'myotis-volans', 'myotis-yumanensis'];
const GECKOS = ['coleonyx-brevis', 'coleonyx-variegatus', 'phyllodactylus-nocticolus', 'phyllodactylus-xanti'];
const GULLS = ['larus-californicus', 'larus-canus', 'larus-delawarensis', 'larus-glaucescens', 'larus-glaucoides', 'larus-hyperboreus', 'larus-marinus', 'larus-occidentalis', 'larus-smithsonianus'];
const many = (kind: Kind | Kind[], slugs: string[]) => Object.fromEntries(slugs.map((s) => [s, kind]));
// A species with two models (the polar bear and its cub) gets both, turning up at random
const HERDS: Record<string, Kind | Kind[]> = {
  // one species each
  'ursus-arctos': BEAR, 'ursus-americanus': BLACKBEAR, 'canis-lupus': WOLF, 'alligator-mississippiensis': GATOR, 'crocodylus-acutus': CROC, 'alces-alces': MOOSE,
  'bison-bison': BISON, 'ovis-canadensis': BIGHORN, 'ursus-maritimus': [POLAR, POLARCUB], 'procyon-lotor': RACCOON, 'lynx-canadensis': LYNX,
  'meleagris-gallopavo': TURKEY, 'turdus-migratorius': ROBIN, 'phoenicopterus-ruber': FLAMINGO, 
  'anas-platyrhynchos': DUCK, 'dasypus-mexicanus': ARMADILLO,
  // the model's own species and its near-identical relatives in the same genus
  ...many(SKUNK, ['mephitis-mephitis', 'mephitis-macroura']), ...many(FOX, ['vulpes-velox', 'vulpes-macrotis']), ...many(TORTOISE, ['gopherus-agassizii', 'gopherus-morafkai', 'gopherus-polyphemus']),
  ...many(PIGEON, ['patagioenas-fasciata', 'patagioenas-flavirostris', 'patagioenas-leucocephala']), ...many(GULL, GULLS), ...many(CHIPMUNK, CHIPMUNKS),
  ...many(ELK, ['cervus-canadensis', 'rangifer-tarandus']), ...many(COYOTE, ['canis-latrans', 'canis-rufus']), ...many(BLUEBIRD, ['sialia-sialis', 'sialia-mexicana']),
  ...many(OWL, ['bubo-virginianus', 'strix-varia', 'strix-occidentalis', 'strix-nebulosa']), ...many(TURTLE, ['emydoidea-blandingii', 'graptemys-gibbonsi', 'graptemys-pearlensis', 'graptemys-pulchra']),
  ...many(EAGLE, ['haliaeetus-leucocephalus', 'aquila-chrysaetos']),
  ...many(DEER, ['odocoileus-virginianus', 'odocoileus-hemionus']),
  ...many(MINK, ['neogale-vison', 'neogale-frenata', 'mustela-erminea', 'mustela-nivalis', 'mustela-nigripes', 'martes-americana', 'martes-pennanti']),
  ...many(VULTURE, ['cathartes-aura', 'coragyps-atratus', 'gymnogyps-californianus']),
  // whole groups that look alike from the air
  ...many(WOODPECKER, WOODPECKERS), ...many(HUMMINGBIRD, HUMMINGBIRDS), ...many(GECKO, GECKOS),
  ...many(SNAKE, ['crotalus-adamanteus', 'crotalus-atrox', 'crotalus-cerastes', 'crotalus-horridus', 'crotalus-lepidus', 'crotalus-mitchellii', 'crotalus-molossus', 'crotalus-oreganus', 'crotalus-pricei',
    'crotalus-ruber', 'crotalus-scutulatus', 'crotalus-tigris', 'crotalus-viridis', 'crotalus-willardi', 'sistrurus-catenatus', 'sistrurus-miliarius']),
  // generic stand-ins
  ...many(RABBIT, ['sylvilagus-aquaticus', 'sylvilagus-audubonii', 'sylvilagus-bachmani', 'sylvilagus-floridanus', 'sylvilagus-nuttallii', 'sylvilagus-obscurus', 'sylvilagus-palustris', 'brachylagus-idahoensis']),
  ...many(HARE, ['lepus-alleni', 'lepus-americanus', 'lepus-arcticus', 'lepus-californicus', 'lepus-callotis', 'lepus-othus', 'lepus-townsendii']),
  ...many(BAT, BATS),
  ...many(FROG, FROGS), ...many(RAT, RATS), ...many(SANDMOUSE, MICE), ...many(HAMSTER, VOLES), ...many(LIZARD, LIZARDS),
};
export const hasHerd = (slug: string) => slug in HERDS;

const MAX = 3; // animals alive at once, so one to three are on screen
const NEAR = 5000, FAR = 16000; // m from the plane where new animals appear
const GAP = [3, 7]; // s between one animal appearing and the next, so they turn up now and then
const SPACING = 3000; // m between animals
const DROP = 30000; // m: animals this far away make room for new ones ahead
const CONE = 20, OUT = 32; // degrees either side of the heading where animals appear, and beyond which (past NEAR) they are out of view and make room
const CHECK = 1.5; // s between each animal's look at the cell it is walking into
const TILE_Z = 7; // raw suitability tiles: 512 px at z7 is about 300-600 m a pixel in Canada
const FADE = 0.3; // s to blend from one clip into the next

type Prim = { pos: Float32Array; normal: Int8Array; uv: Float32Array; joints: Uint8Array; weights: Uint8Array; index: Uint16Array | Uint32Array; material: number };
type Clip = { name: string; start: number; count: number; duration: number; stride: number; loop: boolean };
type Model = { prims: Prim[]; images: ImageBitmap[]; materials: number[]; joints: number; poses: Float32Array; clips: Map<string, Clip> };

const loadModel = async (file: string): Promise<Model> => {
  const buf = await (await fetch(`${import.meta.env.BASE_URL}models/animals/${file}.glb`)).arrayBuffer();
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
  const jsonLen = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 20 + jsonLen + 8;
  const at = (v: number) => bin + (doc.bufferViews[v].byteOffset ?? 0);
  // Copies, so every array is aligned whatever its offset in the file
  const accessor = <T,>(i: number): T => {
    const a = doc.accessors[i], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as 'VEC3']!;
    const C = ({ 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array, 5120: Int8Array } as unknown as Record<number, Float32ArrayConstructor>)[a.componentType];
    const start = at(a.bufferView) + (a.byteOffset ?? 0);
    return new C(buf.slice(start, start + a.count * n * C.BYTES_PER_ELEMENT)) as unknown as T;
  };
  const extras = doc.scenes[0].extras;
  return {
    prims: doc.meshes[0].primitives.map((p: { attributes: Record<string, number>; indices: number; material: number }) => ({
      pos: accessor(p.attributes.POSITION), normal: accessor(p.attributes.NORMAL), uv: accessor(p.attributes.TEXCOORD_0),
      joints: accessor(p.attributes.JOINTS_0), weights: accessor(p.attributes.WEIGHTS_0), index: accessor(p.indices), material: p.material,
    })),
    images: await Promise.all(doc.images.map((im: { bufferView: number; mimeType: string }) =>
      createImageBitmap(new Blob([new Uint8Array(buf, at(im.bufferView), doc.bufferViews[im.bufferView].byteLength)], { type: im.mimeType })))),
    materials: doc.materials.map((m: { pbrMetallicRoughness: { baseColorTexture: { index: number } } }) => doc.textures[m.pbrMetallicRoughness.baseColorTexture.index].source),
    joints: extras.joints, poses: accessor(extras.poses), clips: new Map((extras.clips as Clip[]).map((c) => [c.name, c])),
  };
};

// Skinned on the CPU each frame; the model is 1 unit long, feet at 0
const VS = `
attribute vec3 a_pos; attribute vec3 a_normal; attribute vec2 a_uv;
uniform mat4 u_matrix; uniform mat4 u_rot; uniform vec3 u_light;
varying vec2 v_uv; varying float v_light;
void main() {
  vec3 n = normalize((u_rot * vec4(a_normal, 0.0)).xyz);
  v_light = 0.6 + 0.4 * max(dot(n, u_light), 0.0) + 0.1 * n.z;
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;
const FS = `
precision mediump float;
uniform sampler2D u_tex;
varying vec2 v_uv; varying float v_light;
void main() { gl_FragColor = vec4(texture2D(u_tex, v_uv).rgb * v_light, 1.0); }`;

type GL = WebGLRenderingContext | WebGL2RenderingContext;
// What an animal is doing: behaviour and step, the clip's clock, how long to keep looping it, and the pose it is blending out of
type Animal = {
  lng: number; lat: number; heading: number; check: number; turning: boolean;
  behaviour: Step[]; step: number; t: number; until: number; clip: Clip | null; hold: boolean; pose: Float32Array; from: Float32Array; fade: number;
};
type Pilot = { lng: number; lat: number; heading: number };

// One herd for each of the species' models, sharing the cap of MAX animals in all
export const startHerd = (map: maplibregl.Map, slug: string, cog: string) => {
  const herds: ReturnType<typeof startKind>[] = [];
  const alive = () => herds.reduce((n, h) => n + h.count(), 0);
  const yeti = startKind(map, slug, cog, YETI, '-yeti', alive, { rare: true });
  const swap = (lng: number, lat: number) => Math.random() < YETI_ODDS && yeti.place(lng, lat);
  [HERDS[slug]].flat().forEach((kind, i) => herds.push(startKind(map, slug, cog, kind, i ? `-${i}` : '', alive, { swap })));
  herds.push(yeti);
  return { tick: (dt: number, pilot: Pilot) => herds.forEach((h) => h.tick(dt, pilot)), stop: () => herds.forEach((h) => h.stop()), count: alive };
};

// Adds a herd's layer and credit under the plane; tick moves it each frame, stop takes it away.
// swap: offered each new animal's place first, and takes it (the yeti) when it returns true. rare: the herd never spawns by itself,
// only through place, and its credit is added with its first animal
const startKind = (map: maplibregl.Map, slug: string, cog: string, kind: Kind, id: string, alive: () => number,
  { swap, rare }: { swap?: (lng: number, lat: number) => boolean; rare?: boolean } = {}) => {
  const animals: Animal[] = [];
  let model: Model | null = null, cut = Infinity, spawning = false, stopped = false, wait = 0;
  thresholdOf(slug).then((t) => { cut = Math.max(t, 50); });
  const ground = (lng: number, lat: number) => map.queryTerrainElevation([lng, lat]) ?? 0;
  const suitable = (v: number | undefined) => v !== undefined && v >= cut;
  const total = kind.behaviours.reduce((s, [w]) => s + w, 0);
  const pick = () => { let r = Math.random() * total; for (const [w, steps] of kind.behaviours) if ((r -= w) <= 0) return steps; return kind.behaviours[0][1]; };

  // Starts step i of the animal's behaviour (a new behaviour past its end), blending out of the pose it holds now
  const begin = (a: Animal, i: number, fresh = false) => {
    if (i >= a.behaviour.length) { a.behaviour = pick(); i = 0; }
    const [name, lo, hi] = a.behaviour[i];
    a.step = i; a.t = 0;
    if (name === 'hold' && a.clip) { a.hold = true; a.until = (lo ?? 1) + Math.random() * ((hi ?? lo ?? 1) - (lo ?? 1)); return; }
    const clip = model!.clips.get(name) ?? null;
    a.clip = clip; a.hold = false;
    if (!clip) { a.until = 0; return; }
    a.t = fresh && clip.loop ? Math.random() * clip.duration : 0;
    a.until = clip.loop ? (lo ?? clip.duration) + Math.random() * ((hi ?? lo ?? clip.duration) - (lo ?? clip.duration)) : clip.duration;
    if (!fresh) { a.from.set(a.pose); a.fade = FADE; }
  };
  // The clip's pose at its clock: two sampled poses blended, then blended again out of the last clip while it fades
  const posed = (a: Animal) => {
    if (a.hold) return;
    const c = a.clip!, n = model!.joints * 12, poses = model!.poses;
    const f = c.loop ? ((a.t % c.duration) / c.duration) * c.count : Math.min(a.t / c.duration, 1) * (c.count - 1);
    const k = Math.min(Math.floor(f), c.count - 1), k2 = c.loop ? (k + 1) % c.count : Math.min(k + 1, c.count - 1), m = f - k;
    const p0 = (c.start + k) * n, p1 = (c.start + k2) * n, fade = a.fade > 0 ? a.fade / FADE : 0;
    for (let i = 0; i < n; i++) {
      const v = poses[p0 + i] * (1 - m) + poses[p1 + i] * m;
      a.pose[i] = fade ? v * (1 - fade) + a.from[i] * fade : v;
    }
  };

  // A new animal on a suitable cell in the arc ahead of the plane that the camera sees, now and then
  const spawn = async (pilot: Pilot) => {
    spawning = true;
    const pts: [number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const d = NEAR + Math.sqrt(Math.random()) * (FAR - NEAR), b = (pilot.heading + (Math.random() * 2 - 1) * CONE) * rad;
      pts.push(offset(pilot.lng, pilot.lat, Math.sin(b) * d, Math.cos(b) * d));
    }
    const values = await valuesAt(cog, pts, TILE_Z).catch(() => []);
    spawning = false;
    if (stopped || !model) return;
    const i = pts.findIndex(([lng, lat], i) => suitable(values[i]) && !animals.some((a) => metres(a, lng, lat) < SPACING));
    if (i < 0 || alive() >= MAX) return;
    wait = GAP[0] + Math.random() * (GAP[1] - GAP[0]);
    if (!swap?.(...pts[i])) add(...pts[i]);
  };
  const add = (lng: number, lat: number) => {
    const n = model!.joints * 12;
    const a: Animal = { lng, lat, heading: Math.random() * 360, check: Math.random() * CHECK, turning: false,
      behaviour: pick(), step: 0, t: 0, until: 0, clip: null, hold: false, pose: new Float32Array(n), from: new Float32Array(n), fade: 0 };
    begin(a, 0, true);
    animals.push(a);
    map.triggerRepaint();
  };
  const place = (lng: number, lat: number) => {
    if (stopped || !model || animals.length >= MAX) return false;
    if (!map.getSource(credit)) showCredit();
    add(lng, lat);
    return true;
  };
  // Every so often a moving animal looks at the cell ahead and turns back if the model rates it unsuitable, so it stays in its habitat
  const look = async (a: Animal) => {
    a.turning = true;
    const h = a.heading * rad, [v] = await valuesAt(cog, [offset(a.lng, a.lat, Math.sin(h) * kind.length * 1.5, Math.cos(h) * kind.length * 1.5)], TILE_Z).catch(() => [undefined]);
    if (cut !== Infinity && !suitable(v)) a.heading = (a.heading + 150 + Math.random() * 60) % 360;
    a.turning = false;
  };

  const tick = (dt: number, pilot: Pilot) => {
    for (let i = animals.length - 1; i >= 0; i--) {
      const a = animals[i];
      a.t += dt * (kind.rate ?? 1); a.fade = Math.max(0, a.fade - dt);
      if (a.t >= a.until) begin(a, a.step + 1);
      // Only the walking clips move it, at the pace of their stride; a new behaviour sometimes sets off a new way
      const c = a.clip, speed = !c || a.hold ? 0 : kind.glide ?? (c.stride ? (c.stride * kind.length) / c.duration : 0);
      if (speed) {
        const h = a.heading * rad, step = speed * dt;
        [a.lng, a.lat] = offset(a.lng, a.lat, Math.sin(h) * step, Math.cos(h) * step);
        if ((a.check -= dt) < 0 && !a.turning) { a.check = CHECK; look(a); }
      } else if (a.t < dt) a.heading = (a.heading + (Math.random() * 2 - 1) * 60 + 360) % 360;
      const east = (a.lng - pilot.lng) * M_PER_DEG * Math.cos(pilot.lat * rad), north = (a.lat - pilot.lat) * M_PER_DEG, d = Math.hypot(east, north);
      const off = Math.abs(((Math.atan2(east, north) / rad - pilot.heading + 540) % 360) - 180);
      if (d > DROP || (d > NEAR && off > OUT)) animals.splice(i, 1);
    }
    wait -= dt;
    if (!rare && !spawning && wait <= 0 && alive() < MAX && cut !== Infinity && model) spawn(pilot);
  };

  // Linear blend skinning into each animal's own vertex buffers
  const skin = (pose: Float32Array, p: Prim, pos: Float32Array, nor: Float32Array) => {
    const { pos: src, normal, joints, weights } = p;
    for (let v = 0, n = src.length / 3; v < n; v++) {
      let m0 = 0, m1 = 0, m2 = 0, m3 = 0, m4 = 0, m5 = 0, m6 = 0, m7 = 0, m8 = 0, m9 = 0, m10 = 0, m11 = 0;
      for (let k = 0; k < 4; k++) {
        const w = weights[v * 4 + k];
        if (!w) break;
        const j = joints[v * 4 + k] * 12, f = w / 255;
        m0 += pose[j] * f; m1 += pose[j + 1] * f; m2 += pose[j + 2] * f; m3 += pose[j + 3] * f; m4 += pose[j + 4] * f; m5 += pose[j + 5] * f;
        m6 += pose[j + 6] * f; m7 += pose[j + 7] * f; m8 += pose[j + 8] * f; m9 += pose[j + 9] * f; m10 += pose[j + 10] * f; m11 += pose[j + 11] * f;
      }
      const x = src[v * 3], y = src[v * 3 + 1], z = src[v * 3 + 2], nx = normal[v * 4], ny = normal[v * 4 + 1], nz = normal[v * 4 + 2];
      pos[v * 3] = m0 * x + m3 * y + m6 * z + m9; pos[v * 3 + 1] = m1 * x + m4 * y + m7 * z + m10; pos[v * 3 + 2] = m2 * x + m5 * y + m8 * z + m11;
      nor[v * 3] = m0 * nx + m3 * ny + m6 * nz; nor[v * 3 + 1] = m1 * nx + m4 * ny + m7 * nz; nor[v * 3 + 2] = m2 * nx + m5 * ny + m8 * nz;
    }
  };

  type Part = { pos: WebGLBuffer[]; nor: WebGLBuffer[]; uv: WebGLBuffer; index: WebGLBuffer; count: number; type: number; material: number; scratch: [Float32Array, Float32Array] };
  let program: WebGLProgram | null = null;
  let parts: { prims: Part[]; textures: WebGLTexture[] } | null = null;
  let loc: { pos: number; normal: number; uv: number; u: Record<string, WebGLUniformLocation | null> };
  const light = (() => { const v = [-0.45, -0.35, 0.82], l = Math.hypot(...v); return new Float32Array(v.map((x) => x / l)); })();
  const upload = (gl: GL, m: Model) => {
    const uint32 = 'bindVertexArray' in gl || !!gl.getExtension('OES_element_index_uint');
    const array = (data: ArrayBufferView | number, target: number, usage: number = gl.STATIC_DRAW) => {
      const b = gl.createBuffer()!; gl.bindBuffer(target, b);
      if (typeof data === 'number') gl.bufferData(target, data, usage); else gl.bufferData(target, data, usage);
      return b;
    };
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const textures = m.images.map((im) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    });
    parts = {
      prims: m.prims.map((p) => ({
        // One pair of vertex buffers for each of the MAX animals, refilled every frame
        pos: Array.from({ length: MAX }, () => array(p.pos.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW)), nor: Array.from({ length: MAX }, () => array(p.pos.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW)),
        uv: array(p.uv, gl.ARRAY_BUFFER), index: array(p.index instanceof Uint32Array && !uint32 ? new Uint16Array(p.index) : p.index, gl.ELEMENT_ARRAY_BUFFER),
        count: p.index.length, type: p.index instanceof Uint32Array && uint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, material: p.material,
        scratch: [new Float32Array(p.pos.length), new Float32Array(p.pos.length)],
      })),
      textures,
    };
  };

  const layer: maplibregl.CustomLayerInterface = {
    id: `flight-animals${id}`,
    type: 'custom',
    renderingMode: '3d',
    onAdd(_m, gl) {
      const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const p = gl.createProgram()!;
      gl.attachShader(p, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(p);
      program = p;
      loc = { pos: gl.getAttribLocation(p, 'a_pos'), normal: gl.getAttribLocation(p, 'a_normal'), uv: gl.getAttribLocation(p, 'a_uv'),
        u: Object.fromEntries(['u_matrix', 'u_rot', 'u_light', 'u_tex'].map((u) => [u, gl.getUniformLocation(p, u)])) };
      loadModel(kind.file).then((m) => { model = m; map.triggerRepaint(); }).catch((e) => console.warn('flight: animal model failed to load', e));
    },
    render(gl, args) {
      if (!program || !model) return;
      if (!parts) upload(gl, model);
      if (!parts || !animals.length) return;
      if ('bindVertexArray' in gl) gl.bindVertexArray(null); else gl.getExtension('OES_vertex_array_object')?.bindVertexArrayOES(null);
      gl.useProgram(program);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.u.u_tex, 0);
      gl.uniform3fv(loc.u.u_light, light);
      for (const l of [loc.pos, loc.normal, loc.uv]) gl.enableVertexAttribArray(l);
      const main = args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, len = kind.length;
      animals.forEach((a, slot) => {
        if (!a.clip) return;
        posed(a);
        // Stand on the slope: height and pitch from the ground under the head and the tail
        const h = a.heading * rad, fx = Math.sin(h) * len / 2, fy = Math.cos(h) * len / 2;
        const front = ground(...offset(a.lng, a.lat, fx, fy)), back = ground(...offset(a.lng, a.lat, -fx, -fy));
        const pitch = kind.fly ? 0 : Math.atan2(front - back, len), alt = kind.fly ? Math.max(front, back) + kind.fly : (front + back) / 2;
        const world = mul(mul(main, map.transform.getMatrixForModel([a.lng, a.lat], alt) as unknown as ArrayLike<number>), rot(0, -Math.PI / 2));
        const attitude = mul(mul(rot(2, -h), rot(0, pitch)), GLTF);
        gl.uniformMatrix4fv(loc.u.u_matrix, false, new Float32Array(mul(world, mul(attitude, scale(len)))));
        gl.uniformMatrix4fv(loc.u.u_rot, false, new Float32Array(attitude));
        model!.prims.forEach((p, i) => {
          const part = parts!.prims[i], [pos, nor] = part.scratch;
          skin(a.pose, p, pos, nor);
          gl.bindTexture(gl.TEXTURE_2D, parts!.textures[model!.materials[part.material]]);
          for (const [l, b, data, size] of [[loc.pos, part.pos[slot], pos, 3], [loc.normal, part.nor[slot], nor, 3], [loc.uv, part.uv, null, 2]] as const) {
            gl.bindBuffer(gl.ARRAY_BUFFER, b);
            if (data) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
            gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0);
          }
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, part.index);
          gl.drawElements(gl.TRIANGLES, part.count, part.type, 0);
        });
      });
      for (const l of [loc.pos, loc.normal, loc.uv]) gl.disableVertexAttribArray(l);
    },
    onRemove(_m, gl) {
      for (const p of parts?.prims ?? []) for (const b of [...p.pos, ...p.nor, p.uv, p.index]) gl.deleteBuffer(b);
      for (const t of parts?.textures ?? []) gl.deleteTexture(t);
      for (const im of model?.images ?? []) im.close();
      if (program) gl.deleteProgram(program);
    },
  };
  map.addLayer(layer);
  // The model's credit joins the map's attribution while flying (only sources in use are credited)
  const credit = `flight-animal-credit${id}`;
  const showCredit = () => {
    map.addSource(credit, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: kind.credit });
    map.addLayer({ id: credit, type: 'circle', source: credit });
  };
  if (!rare) showCredit();

  const stop = () => {
    stopped = true;
    animals.length = 0;
    if (map.getLayer(`flight-animals${id}`)) map.removeLayer(`flight-animals${id}`);
    if (map.getLayer(credit)) map.removeLayer(credit);
    if (map.getSource(credit)) map.removeSource(credit);
  };
  return { tick, stop, place, count: () => animals.length };
};

const metres = (a: { lng: number; lat: number }, lng: number, lat: number) =>
  Math.hypot((a.lng - lng) * M_PER_DEG * Math.cos(lat * rad), (a.lat - lat) * M_PER_DEG);
