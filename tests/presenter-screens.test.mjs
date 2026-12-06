import test from 'node:test';
import assert from 'node:assert/strict';
import {otherScreenBounds,requestScreenPlacement,placeOnScreen} from '../assets/js/presenter/screens.js';
test('selects another display with signed coordinates and available work area',()=>{
  const current={isPrimary:true,availLeft:0,availTop:0,availWidth:1366,availHeight:728};
  const projector={isPrimary:false,availLeft:-1920,availTop:-200,availWidth:1920,availHeight:1040};
  assert.deepEqual(otherScreenBounds({currentScreen:current,screens:[current,projector]}),{left:-1920,top:-200,width:1920,height:1040});
  assert.equal(otherScreenBounds({currentScreen:current,screens:[current]}),null);
  assert.equal(otherScreenBounds({currentScreen:current,screens:[current,{...projector,availWidth:NaN}]}),null);
});
test('requests only for supported secure multi-screen setups and tolerates denied permission',async()=>{
  let calls=0; const source={isSecureContext:true,screen:{isExtended:false},getScreenDetails(){calls++;return Promise.reject(new Error('denied'));}};
  assert.equal(await requestScreenPlacement(source),null); assert.equal(calls,0);
  source.screen.isExtended=true;
  assert.equal(await requestScreenPlacement(source),null); assert.equal(calls,1);
  source.isSecureContext=false;
  assert.equal(await requestScreenPlacement(source),null); assert.equal(calls,1);
  assert.equal(await requestScreenPlacement({isSecureContext:true,screen:{isExtended:true}}),null);
});
test('places only a live popup and safely falls back if movement is blocked',()=>{
  const calls=[],bounds={left:1366,top:0,width:1920,height:1040};
  const popup={closed:false,moveTo(...args){calls.push(['move',...args]);},resizeTo(...args){calls.push(['size',...args]);}};
  assert.equal(placeOnScreen(popup,bounds),true);
  assert.deepEqual(calls,[['move',1366,0],['size',1920,1040]]);
  popup.closed=true; assert.equal(placeOnScreen(popup,bounds),false);
  popup.closed=false; popup.moveTo=()=>{throw new Error('blocked');};assert.equal(placeOnScreen(popup,bounds),false);
});
