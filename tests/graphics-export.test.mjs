import test from 'node:test';
import assert from 'node:assert/strict';
import {contourPath} from '../assets/js/graphics/truetype-outline.js';
import {pngDimensions,pngWithDpi,svgDataUrl,decodeSvgDataUrl} from '../assets/js/graphics/image-export.js';
test('TrueType contours preserve implicit on-curve points and closing curves',()=>{
 assert.equal(contourPath([{x:0,y:0,on:true},{x:10,y:20,on:false},{x:20,y:20,on:false},{x:30,y:0,on:true}]),'M0 0Q10 20 15 20Q20 20 30 0Z');
 assert.equal(contourPath([{x:0,y:0,on:false},{x:10,y:10,on:false}]),'M5 5Q0 0 5 5Q10 10 5 5Z');
});
test('PNG DPI and Unicode SVG URLs',async()=>{
 assert.deepEqual(pngDimensions(640,480,300),{width:2000,height:1500});
 assert.throws(()=>pngDimensions(640,480,1e9));assert.throws(()=>pngDimensions(0,1));
 const s='<svg>α ω π</svg>';assert.equal(decodeSvgDataUrl(svgDataUrl(s)),s);
 const b=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH6kAAAAASUVORK5CYII=','base64'));
 const out=Buffer.from(await pngWithDpi(b,600).arrayBuffer());const i=out.indexOf('pHYs');assert.equal(out.readUInt32BE(i+4),23622);assert.equal(out.readUInt32BE(i+8),23622);assert.equal(out[i+12],1);
 assert.throws(()=>pngWithDpi(b.slice(0,-1),96));
});
