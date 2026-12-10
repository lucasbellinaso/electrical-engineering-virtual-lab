import test from 'node:test';
import assert from 'node:assert/strict';
import {identifierLatex,createNotationRegistry} from '../assets/js/math-notation/identifiers.js';
import {splitMathText,mathTextLatex} from '../assets/js/graphics/math-text.js';
import {coordinateTransform} from '../assets/js/graphics/figure-coordinates.js';
import {resolveFigureStyle,figureSize,seriesAppearance,plotlyStyle} from '../assets/js/graphics/figure-styles.js';
import {createFigureEditor} from '../assets/js/graphics/figure-editor.js';
test('notation follows shape, without interpreting time or suffixes',()=>{
 assert.equal(identifierLatex('i_L',[1,1000]),'i_{L}');
 assert.equal(identifierLatex('ω_n',[3,1]),'\\omega_{n}');
 assert.equal(identifierLatex('V_ref',[1,1]),'V_{\\mathrm{ref}}');
 assert.equal(identifierLatex('A',[2,2]),'\\mathbf{A}');
 const r=createNotationRegistry();r.set('x','\\mathbf{x}');assert.equal(r.get('x',[1,3]),'\\mathbf{x}');r.delete('x');assert.equal(r.get('x',[1,3]),'x');
 assert.throws(()=>identifierLatex('x',[2,-1]));assert.throws(()=>identifierLatex('x;evil'));
});
test('mixed text delimiters and literal escape',()=>{
 assert.deepEqual(splitMathText('Voltage $v_o$ (V)'),[{kind:'plain',value:'Voltage '},{kind:'latex',value:'v_o'},{kind:'plain',value:' (V)'}]);
 assert.equal(mathTextLatex('cost \\$5 & 10%'),'\\text{cost \\$5 \\& 10\\%}');
 assert.throws(()=>splitMathText('$x'));
});
const frame={figure:{x:0,y:0,width:400,height:200},axes:{main:{rect:{x:50,y:20,width:300,height:150},x:{scale:'log',range:[1,100]},y:{range:[10,-10]}}}};
test('coordinates are invertible, including reversed and logarithmic axes',()=>{
 const m=coordinateTransform(frame,{space:'data'});assert.deepEqual(m.toSvg({x:10,y:0}),{x:200,y:95});assert.deepEqual(m.fromSvg({x:200,y:95}),{x:10,y:0});assert.throws(()=>m.toSvg({x:0,y:0}));
 assert.deepEqual(coordinateTransform(frame).toSvg({x:0,y:1}),{x:0,y:0});
});
test('styles compose in order, independent copies and real physical dimensions',()=>{
 const s=resolveFigureStyle(['science','ieee','bright']);assert.equal(s.fontPt,8);assert.equal(s.dpi,600);assert.equal(s.palette[0],'#4477AA');assert.equal(seriesAppearance(s,1).dash,'dash');assert.ok(Math.abs(figureSize(s).width-316.8)<1e-10);s.palette[0]='bad';assert.equal(resolveFigureStyle('bright').palette[0],'#4477AA');
 assert.equal(plotlyStyle(resolveFigureStyle('ieee')).xaxis.ticks,'inside');assert.throws(()=>resolveFigureStyle('bad'));assert.throws(()=>resolveFigureStyle('science',{widthMm:0}));
});
test('editor transactions preserve data anchors, cancel and undo/redo',()=>{
 const e=createFigureEditor([{id:'a',type:'text',text:'x',space:'data',points:[{x:10,y:0}]}]);e.select('a');e.begin(frame);e.transform({dx:150,dy:0,scale:2,rotation:30});e.finish();assert.equal(e.get()[0].points[0].x,100);assert.equal(e.get()[0].fontSize,32);e.undo();assert.equal(e.get()[0].points[0].x,10);e.redo();assert.equal(e.get()[0].rotation,30);e.begin(frame);e.transform({dx:-100});e.finish(false);assert.equal(e.get()[0].points[0].x,100);assert.throws(()=>e.add({id:'a',type:'text',text:'dup',points:[{x:0,y:0}]}));
});

test('figure text transport distinguishes mixed, literal and explicit math',async()=>{
 const {figureText,decodeFigureText}=await import('../assets/js/graphics/figure-text.js');
 assert.equal(figureText('plain'),'plain');
 assert.deepEqual(decodeFigureText(figureText('x $v_o$ (V)')),{mode:'mixed',value:'x $v_o$ (V)'});
 assert.deepEqual(decodeFigureText(figureText('$5','none')),{mode:'plain',value:'$5'});
 assert.deepEqual(decodeFigureText(figureText('x_1','latex')),{mode:'latex',value:'x_1'});
});

test("Interpreter 'latex' accepts $...$ delimiters (MATLAB style) and bare math", () => {
 assert.deepEqual(splitMathText('$t\;(\\mathrm{ms})$','latex'),[{kind:'latex',value:'t\;(\\mathrm{ms})'}]);
 assert.deepEqual(splitMathText('v $v_C$ (V)','latex').map(p=>p.kind),['plain','latex','plain']);
 assert.deepEqual(splitMathText('x_1^2','latex'),[{kind:'latex',value:'x_1^2'}]);
 assert.equal(mathTextLatex('$v_C$','latex'),'{v_C}');
});
