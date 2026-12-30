import { citationSchemas } from './citations.js';
import { smilesSchema } from './smiles.js';
// Shared input shapes for discovery and validation. Domain parsers check relationships
// such as ordered endpoints, valid tree topology and consistent coordinate systems.
var text = { type:'string', minLength:1 };
var name = { ...text, maxLength:60 };
var label = { ...text, maxLength:64 };
var object = { type:'object' };
var number = { type:'number' };
var scalar = { ...number, minimum:-1e9, maximum:1e9 };
function list(maxItems, items, minItems = 1) {
  return { type:'array', minItems, maxItems, items };
}
function tuple(...prefixItems) {
  return { type:'array', minItems:prefixItems.length, maxItems:prefixItems.length, prefixItems };
}
function shape(properties, required = Object.keys(properties)) {
  return { type:'object', properties, required };
}
function alternatives(properties, ...groups) {
  return { ...shape(properties, []), anyOf:groups.map(function (keys) { return {required:keys.split(' ')}; }) };
}
function plot(properties, required = Object.keys(properties)) {
  // The enclosing schema already validates the title, kind and optional version.
  return { ...shape({title:{},kind:{},rendererVersion:{},...properties},required), additionalProperties:false };
}
function values(limit, item, min) { return plot({ values:list(limit,item,min) }); }
function rectangularGrid(cell) {
  return plot({values:{...list(30,list(30,cell,2),2),rectangular:true}});
}
var grid = rectangularGrid(scalar);
var treeId = {...text,maxLength:64,pattern:'^[a-zA-Z0-9_-]+$'};
var tree = shape({ nodes:list(100,shape({id:treeId,label})), edges:list(150,tuple(treeId,treeId),0) });
export var variants = {
  'clay-tree': { syntax:{...tree,topology:{uniqueIds:true,uniqueEdges:true,acyclic:true,singleRoot:true,maxParents:1}},
    genealogy:{...tree,topology:{uniqueIds:true,uniqueEdges:true,acyclic:true}} },
  'clay-plot': {
    function:plot({expression:{...text,maxLength:256},min:scalar,max:{...scalar,greaterThan:'min'},
      parameters:{...object,forbidden:['x','pi','e'],maxProperties:32,additionalProperties:scalar}},['expression','min','max']),
    histogram:values(500,scalar),
    box:plot({values:{...list(500,tuple(label,scalar)),categoryGroups:[[0]]}}),
    interval:plot({values:{...list(100,{...tuple(label,scalar,scalar),orderedPairs:[[1,2]]}),uniqueLabelIndex:0}}),
    heatmap:plot({values:{...list(500,tuple(label,label,scalar)),categoryGroups:[[0],[1]],uniqueCoordinates:[0,1]}}),
    vector:values(400,tuple(scalar,scalar,scalar,scalar)),
    sankey:plot({values:{...list(100,tuple(label,label,{...scalar,minimum:0.000001})),categoryGroups:[[0,1]],maxCategories:40,acyclicEdges:[0,1]}}),
    contour:grid,
    surface:rectangularGrid({...number,minimum:-1000,maximum:1000}),
    scatter3d:values(24,list(3,{...number,minimum:-1000,maximum:1000},3))
  }
};

import { mathModes, geometryInputs, geometryModes } from './math-modes.js';

var productMatrix = {...list(16,list(16,number)),rectangular:true};
var matrix = {...list(12,list(12,number)),rectangular:true};
var pair = tuple(number,number);
var component = {...number,minimum:-1e12,maximum:1e12,minimumNonzeroMagnitude:1e-12};
var operand = tuple(component,component);
var unitGroups = [['km','m','cm','mm','ft','in'],['kg','g','mg'],['h','min','s','ms']];
var units = {enum:unitGroups.flat()};
var substance = shape({
  formula:{...text,maxLength:80,pattern:'^[A-Za-z0-9()·.]+$'},
  smiles:smilesSchema,charge:{...text,maxLength:2,pattern:'^[0-9]?[+-]$'},isotope:{type:'integer',minimum:1,maximum:999}
},['formula']);
var passage = {...text,maxLength:3000};
var reading = {
  ...shape({
    original:passage,location:{...text,maxLength:200},translation:passage,
    translations:{type:'array',items:shape({text:passage,language:{...text,maxLength:50}},['text'])},
    notes:list(30,{...text,maxLength:1000},0)
  },['original']),
  exclusiveInputs:[['translation'],['translations']]
};
var atomCoordinate = {numericString:{type:'number',minimum:-100000,maximum:100000},type:['number','string'],pattern:'^[-+]?[0-9]+([.][0-9]+)?$',minimum:-100000,maximum:100000};
var atomTag = {...text,maxLength:12,pattern:'^[a-zA-Z0-9.?!_-]+$'};
var atom = {
  type:'array',minItems:4,maxItems:7,
  prefixItems:[{...text,maxLength:2,pattern:'^[A-Za-z]+$'},atomCoordinate,atomCoordinate,atomCoordinate],
  remainingItems:atomTag
};
var id = {...text,maxLength:30,pattern:'^[A-Za-z][A-Za-z0-9]*$'};
var position = {...number,minimum:-100,maximum:100};
var vertex = shape({x:position,y:position});
var parents = shape({points:tuple(id,id)});
var functionPlot = variants['clay-plot'].function;
var linkedPlot = shape({
  point:id,axis:{enum:['x','y']},
  parameter:{...text,maxLength:24,pattern:'^(?!(?:x|pi|e|constructor|prototype|abs|sin|cos|tan|sqrt|exp|log)$)[a-zA-Z][a-zA-Z0-9]*$'},
  plot:{
    ...functionPlot,required:['title','kind',...functionPlot.required],
    properties:{...functionPlot.properties,title:{...text,maxLength:120},kind:{enum:['function']},rendererVersion:{enum:[1]}}
  }
});
var construction = {
  ...shape({type:text,id,label:{...text,maxLength:20,pattern:'^[A-Za-z0-9]+$'}},['id','type']),
  byField:{field:'type',cases:{
    point:vertex,freePoint:vertex,line:parents,segment:parents,circle:shape({center:id,through:id}),
    intersection:shape({first:id,second:id,index:{enum:[0,1]}},['first','second']),
    perpendicular:shape({point:id,line:id}),
    measurement:{
      ...alternatives({first:id,second:id,points:list(20,id,2),measure:{enum:['angle','distance','area']}},'points','first second'),
      exclusiveInputs:[['points'],['first','second']],
      when:{field:'measure',equals:'angle',then:shape({points:tuple(id,id,id)}),
        otherwise:{when:{field:'measure',equals:'area',then:shape({points:list(20,id,3)}),
          otherwise:shape({points:tuple(id,id)},[])}}}
    }
  }}
};
variants['clay-academic'] = {
  math:{
    dimensions:[
      {left:'a',right:'b',relation:'product'},
      {left:'matrix',right:'other',relation:'product',operations:['multiply']},
      {left:'matrix',right:'other',relation:'equal',operations:['add','subtract']},
      {left:'matrix',relation:'square',operations:['det','inv']}
    ],
    when:{field:'operation',oneOf:['add','subtract','multiply'],then:{required:['other']}},
    forbidden:geometryInputs, exclusiveInputs:mathModes, ...alternatives({
    expression:{...text,maxLength:256},variables:{...object,additionalProperties:number,forbidden:['pi','e']},derivative:{...text,maxLength:128},variable:{...text,maxLength:1,pattern:'^[a-df-z]$'},
    polynomial:list(25,scalar),matrix,operation:{enum:['add','subtract','multiply','det','inv','transpose']},other:matrix,a:productMatrix,b:productMatrix,
    from:units,to:{...units,sameGroupAs:'from',groups:unitGroups},value:number,complex:tuple(operand,operand),operator:{enum:['+','-','*','/']}
  },'expression','derivative','polynomial','matrix operation','a b','from to value','complex operator') },
  geometry:{ construction:{uniqueIds:true,parents:'prior objects of the required type',linkedPoint:'freePoint'},
    exclusiveInputs:geometryModes, forbidden:mathModes.flat(), ...alternatives({
    objects:list(80,construction),points:list(3,list(2,{...number,minimum:0,maximum:100},2),3),
    radius:{...number,minimum:1,maximum:100},linkedPlot
  },'objects','points','radius') },
  citation:{exclusiveInputs:[['doi'],['bibtex'],['csl']], ...alternatives({
    doi:citationSchemas.doi,bibtex:citationSchemas.bibtex,csl:citationSchemas.csl
  },'doi','bibtex','csl')},
  text:{exclusiveInputs:[['tei'],['rows']], ...alternatives({tei:{...text,maxLength:30000},rows:list(80,reading)},'tei','rows')},
  structure:{exclusiveInputs:[['pdb'],['cif'],['atoms']], ...alternatives({
    pdb:text,cif:text,atoms:list(1500,atom)
  },'pdb','cif','atoms')},
  sequence:shape({rows:{...list(24,shape({name:{...text,maxLength:24,pattern:'^[^\\r\\n]+$'},sequence:{...text,maxLength:3000,pattern:'^[A-Z*-]+$'}})),alignedFields:['sequence']}}),
  reaction:shape({reactants:list(5,substance),products:list(5,substance),conditions:{type:'string',maxLength:80},reversible:{type:'boolean'}},['reactants','products'])
};

function triple(minimum, maximum) {
  return list(3,{...number,minimum,maximum},3);
}
// GIS uses projected pairs, unlike the standalone map which also accepts altitude.
var geographic = tuple({...number,minimum:-180,maximum:180},{...number,minimum:-85.05112878,maximum:85.05112878});
var path = list(300,geographic,2);
var region = list(12,{...list(301,geographic,4),closedRing:true});
var gisCoordinates = {
  Point:geographic,MultiPoint:list(300,geographic),LineString:path,MultiLineString:list(12,path),
  Polygon:region,MultiPolygon:list(12,region)
};
var gisCases = {};
Object.keys(gisCoordinates).forEach(function (type) {
  var coordinates = gisCoordinates[type];
  if (['MultiLineString','Polygon','MultiPolygon'].includes(type)) {
    coordinates = {...coordinates,maxTotalPoints:300};
  }
  gisCases[type] = shape({coordinates});
});
function layerCoordinates(coordinates) {
  return {forbidden:['geojson'],properties:{layers:list(12,shape({points:list(300,coordinates)}))}};
}
var edge = Math.PI * 6378137;
var metre = {...number,minimum:-edge,maximum:edge};
var gridPair = tuple({...number,minimum:100000,maximum:900000},{...number,minimum:0,maximum:10000000});
var gisFeature = shape({
  type:{enum:['Feature']},geometry:{type:'object',byField:{field:'type',cases:gisCases}},
  // featureLayers uses the first truthy label, then generates a layer number.
  properties:{when:{
    field:'layer',truthy:true,then:{properties:{layer:name}},
    otherwise:{when:{field:'name',truthy:true,then:{properties:{name}}}}
  }}
},['type','geometry']);
var gisLayer = {
  ...shape({name,type:text,points:list(300,pair)}),forbidden:['lines','polygons'],
  byField:{field:'type',cases:{points:{},line:shape({points:list(300,pair,2)}),polygon:shape({points:list(300,pair,3)})}}
};
var colour = {...text,maxLength:7,pattern:'^#[A-Fa-f0-9]{6}$'};
var circuitTypes = ['inductor','ground','xor','resistor','capacitor','battery','diode','switch','and','or','not','nand','nor','xnor'];
var x = {...number,minimum:0,maximum:640};
var y = {...number,minimum:0,maximum:360};
var crs = {...text,pattern:'^EPSG:(4326|3857|32[67](0[1-9]|[1-5][0-9]|60))$'};
variants['clay-engineering'] = {
  timing:shape({signals:{...list(16,{
    exclusiveInputs:[['bits'],['bus']], required:['name'], anyOf:[{required:['bits']},{required:['bus']}],
    type:'object',properties:{name:{...text,maxLength:12},bits:{...text,maxLength:96,pattern:'^[01xXzZ]+$'},bus:list(96,{...text,maxLength:16})}
  }),alignedFields:['bits','bus']},sampleNs:{...number,minimum:1e-6,maximum:1e9}},['signals']),
  circuit:shape({
    parts:list(48,shape({
      type:{enum:circuitTypes},x:{...number,minimum:30,maximum:610},y:{...number,minimum:40,maximum:330},
      angle:{enum:[0,90,180,270]},label:name
    },['type','x','y'])),
    wires:list(160,tuple(x,y,x,y)),junctions:list(160,tuple(x,y))
  },['parts','wires']),
  gis:{
    maxLongitudeSpan:180,
    when:{field:'crs',equals:'EPSG:3857',then:layerCoordinates(tuple(metre,metre)),otherwise:{
      when:{field:'crs',pattern:'^EPSG:32[67]',then:layerCoordinates(gridPair),
        otherwise:{properties:{layers:list(12,shape({points:list(300,geographic)}))}}}
    }},
    exclusiveInputs:[['geojson'],['layers']], ...alternatives({
    geojson:shape({type:{enum:['FeatureCollection']},features:list(12,gisFeature)}),layers:list(12,gisLayer),
    crs,outputCrs:crs
  },'geojson','layers')},
  sky:shape({epoch:name,source:name,objects:list(200,shape({
    name,ra:{...number,minimum:0,maximum:360},dec:{...number,minimum:-90,maximum:90},mag:{...number,minimum:-30,maximum:40}
  })),frame:{enum:['J2000']},lines:{...list(240,list(2,{type:'integer',minimum:0,maximum:199},2)),indicesInto:'objects'}},['epoch','source','objects']),
  fits:shape({source:name,base64:{...text,maxLength:98000},hdu:{type:'integer',minimum:0,maximum:15}},['source','base64']),
  planets:shape({
    utc:{...text,format:'utc-second',maxLength:20,pattern:'^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'},
    bodies:{...list(10,{enum:['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto']}),uniqueItems:true}
  }),
  cad:shape({title:name,parts:list(12,shape({
    type:{enum:['box','sphere','cylinder']},size:list(3,{type:'integer',minimum:1,maximum:1000},3),
    position:triple(-1000,1000),rotation:triple(-1000,1000),color:colour
  },['type','size']))}),
  crystal:shape({title:name,cell:triple(0.1,100),angles:triple(0.01,179.99),atoms:list(12,shape({xyz:triple(0,1),label:name,color:colour},['xyz']))},['title','cell','atoms'])
};

var bpm = {...number,minimum:40,maximum:240};
function chords(count) {
  var fret = {enum:[null,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24]};
  return shape({frets:list(64,list(count,fret,count))});
}
var price = {...number, minimum:-1e12, maximum:1e12};
var chess = alternatives({pgn:{type:'string',maxLength:6000},fen:text},'pgn','fen');
var go = shape({sgf:{...text,maxLength:7999}});
variants['clay-specialised'] = {
  diff:shape({before:{type:'string',maxLines:500},after:{type:'string',maxLines:500}}),
  json:shape({value:{maxNodes:1000,maxDepth:16}}),
  candles:shape({
    rows:list(500,{
      ...tuple({type:'string',maxLength:60},price,price,price,price,{...price,minimum:0}),
      // Both opening and closing prices must be within the day's low and high.
      orderedPairs:[[3,1],[1,2],[3,4],[4,2]]
    }),
    period:{type:'integer',minimum:1,maximum:500,maximumFromLength:'rows'}
  },['rows']),
  pgn:{...chess,properties:{...chess.properties,variations:list(4,chess,0)}},
  sgf:{...go,properties:{...go.properties,variations:list(4,go,0)}},
  midi:{forbidden:['timeUnit'],exclusiveInputs:[['smf'],['events','bpm']],...alternatives({smf:{...text,maxLength:64000},events:list(384,tuple(
    {type:'integer',minimum:0,maximum:127}, {...number,minimum:0,maximum:256}, {...number,minimum:0.01,maximum:64}
  )),bpm},'events','smf')},
  tab:{forbidden:['timeUnit'], ...shape({instrument:{enum:['guitar','bass']},frets:list(64,{type:'array'}),bpm},['frets']),
    when:{field:'instrument',equals:'bass',then:chords(4),otherwise:chords(6)}},
  musicxml:{forbidden:['timeUnit'],...shape({xml:{...text,maxLength:24000},bpm},['xml'])},
  audio:shape({rate:{type:'integer',minimum:8000,maximum:48000},samples:list(48000,{...number,minimum:-1,maximum:1},64)})
};
