// node tests/gravity_controls.cjs (regenerate the export first)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
async function check(validation) {
  const root = path.join(__dirname, '..');
  const nb = JSON.parse(fs.readFileSync(path.join(root, 'notebooks/20261018_gravity.ipynb'), 'utf8'));
  const source = nb.cells[7].source.join('');
  const html = fs.readFileSync(path.join(root, 'output/20261018_gravity.html'), 'utf8');
  const model = JSON.parse(html.match(/const model = (.+);/)[1]);
  const geometryScript = source.split('geometry_script = r"""')[1].split('""".replace')[0].replace('__MODEL__', JSON.stringify(model));
  const controlsScript = source.split('controls_script = r"""')[1].split('"""')[0].replace('{plot_id}', 'gravity-plot');
  const elements = {}, listeners = {}, events = {}, frames = new Map();
  let nextFrame = 0, resizeTimer, relayouts = 0, restyles = 0, cameraWrites = 0;
  const traceWrites = Array(7).fill(0);
  const clone = x => JSON.parse(JSON.stringify(x));
  for (const id of ['play','phase','phase-value','depth','depth-value','earth-well','speed','orbit','reset-view','status','model-note','day']) {
    elements[id] = {value: id === 'speed' ? '1' : '', checked: true, attrs: {}, disabled: true,
      setAttribute(key, value) { this.attrs[key] = value; },
      addEventListener(type, fn) { listeners[id+':'+type] = fn; }};
  }
  const gd = elements['gravity-plot'] = {
    parentElement: {clientWidth: 354, clientHeight: 468}, clientHeight: 468,
    layout: {scene: {camera: clone(model.camera)}},
    on(type, fn) { events[type] = fn; },
    addEventListener(type, fn) { listeners['plot:'+type] = fn; }
  };
  let nativeCamera = clone(model.camera);
  const renderer = {
    glplot: {contextLost: false}, traces: {},
    camera: {_ortho: false, lookAt(eye, center, up) {
      cameraWrites++;
      const vector = a => ({x:a[0],y:a[1],z:a[2]});
      nativeCamera = {eye:vector(eye),center:vector(center),up:vector(up),projection:{type:'perspective'}};
    }},
    saveLayout(layout) { layout.scene.camera = clone(nativeCamera); }
  };
  gd._fullLayout = {scene:{_scene:renderer}};
  const window = {innerWidth:390,
    matchMedia: () => ({matches:false, addEventListener(type, fn) { listeners.motion = fn; }}),
    addEventListener(type, fn) { listeners['window:'+type] = fn; }};
  const document = {readyState:'complete', hidden:false, getElementById:id=>elements[id],
    addEventListener(type, fn) { listeners['document:'+type] = fn; }};
  const context = {console, window, document,
    requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn) { resizeTimer=fn; }, clearTimeout() { resizeTimer=null; },
    Plotly: {version:'4.1.1',
      async relayout(target, update) {
        relayouts++;
        if (update['scene.camera']) { nativeCamera=clone(update['scene.camera']); target.layout.scene.camera=clone(nativeCamera); }
        events.plotly_relayout?.(update);
      },
      async restyle(target, update, indices) {
        restyles++;
        for (const i of indices) {
          for (const key of ['x','y','z','visible']) target.data[i][key]=update[key][i];
          Object.assign(target._fullData[i], target.data[i]);
        }
      }
    }};
  vm.createContext(context);
  vm.runInContext(geometryScript, context);
  const geometry = vm.runInContext('gravityModel', context);
  if (validation) {
    assert.equal(JSON.stringify(model), JSON.stringify(validation.model));
    function compare(a,b) {
      if (Array.isArray(a)) { assert.equal(a.length,b.length); a.forEach((v,i)=>compare(v,b[i])); }
      else if (a === null) assert.equal(b,null);
      else assert.ok(Math.abs(a-b)<1e-10, `${a} != ${b}`);
    }
    for (const item of validation.cases) {
      const actual=geometry.scene(item.phase,item.depth,item.gain);
      for (const axis of ['x','y','z']) compare(actual[axis],item.geometry[axis]);
    }
  }
  const initial = geometry.scene(model.initialPhase,model.defaultDepth,model.defaultGain);
  gd.data = Array.from({length:7}, (_,i)=>({uid:'trace'+i,visible:true,x:initial.x[i],y:initial.y[i],z:initial.z[i]}));
  gd._fullData = gd.data.map(trace=>({...trace}));
  gd.data.forEach((trace,i)=>renderer.traces[trace.uid]={update() { traceWrites[i]++; }});
  const settle = async () => { for(let i=0;i<12;i++) await Promise.resolve(); };
  async function frame(now) {
    await settle();
    const callbacks = [...frames.values()]; frames.clear();
    callbacks.forEach(fn=>fn(now)); await settle();
  }
  const distance = camera => Math.hypot(...['x','y','z'].map(a=>camera.eye[a]-camera.center[a]));
  vm.runInContext(controlsScript, context); await settle();
  assert.equal(elements.play.textContent,'Pause');
  const mobileFactor = 1.7*Math.max(1,468/354)/1.3;
  assert.ok(Math.abs(distance(gd.layout.scene.camera)/distance(model.camera)-mobileFactor)<1e-10,
    'mobile default uses 30% greater magnification');
  const mobileCamera=clone(gd.layout.scene.camera);
  await frame(0); await frame(40); await frame(80);
  assert.equal(restyles,0,'playback avoids full restyles');
  assert.equal(traceWrites[2],0,'stationary Sun is not uploaded');
  assert.equal(traceWrites[1],0,'solar orbit is not uploaded');
  assert.ok(traceWrites[0]>0 && traceWrites[3]>0 && traceWrites[5]>0);
  const phaseBefore=elements.phase.value;
  const event = data => ({preventDefault(){},stopImmediatePropagation(){},...data});
  for(let i=0;i<100;i++) listeners['plot:wheel'](event({deltaY:-1,deltaMode:0}));
  await frame(120);
  assert.equal(cameraWrites,1,'wheel burst becomes one lightweight camera update');
  assert.ok(distance(gd.layout.scene.camera)<distance(mobileCamera));
  const zoomed=clone(gd.layout.scene.camera);
  await frame(160); await frame(200);
  assert.equal(JSON.stringify(gd.layout.scene.camera),JSON.stringify(zoomed),'animation preserves zoom');
  assert.notEqual(elements.phase.value,phaseBefore,'animation continues while zooming');
  const touch = (id,x,y)=>({identifier:id,clientX:x,clientY:y});
  listeners['plot:touchstart'](event({touches:[touch(1,100,100),touch(2,200,100)]}));
  listeners['plot:touchmove'](event({touches:[touch(1,50,100),touch(2,250,100)]}));
  await frame(240);
  assert.ok(Math.abs(distance(gd.layout.scene.camera)-distance(zoomed)/2)<1e-10,'pinch zooms during playback');
  listeners['plot:touchend'](event({touches:[touch(1,50,100)]}));
  const pinched=clone(gd.layout.scene.camera);
  listeners['plot:touchmove'](event({touches:[touch(1,50,100)]}));
  await frame(280);
  for(const axis of ['x','y','z']) assert.ok(Math.abs(gd.layout.scene.camera.up[axis]-pinched.up[axis])<1e-10,'no tilt snap');
  listeners['plot:touchmove'](event({touches:[touch(1,75,105)]})); await frame(320);
  assert.ok(Math.abs(distance(gd.layout.scene.camera)-distance(pinched))<1e-10,'rotation retains zoom');
  const rotated=clone(gd.layout.scene.camera);
  elements.depth.value='1.6'; listeners['depth:input'](); await settle();
  assert.equal(restyles,1,'depth refreshes static orbit through public API');
  assert.equal(JSON.stringify(gd.layout.scene.camera),JSON.stringify(rotated));
  elements.orbit.checked=false; listeners['orbit:change'](); await settle();
  assert.equal(gd.data[6].visible,false);
  const lunarWrites=traceWrites[6]; await frame(360);
  assert.equal(traceWrites[6],lunarWrites,'hidden lunar orbit is not uploaded');
  listeners['reset-view:click'](); await frame(400);
  assert.equal(elements.play.textContent,'Pause','reset does not pause');
  assert.ok(Math.abs(distance(gd.layout.scene.camera)-distance(mobileCamera))<1e-10);
  const beforeResize=relayouts;
  listeners['window:resize'](); resizeTimer(); await settle();
  assert.equal(relayouts,beforeResize,'unchanged viewport is not resized');
  window.innerWidth=844; gd.parentElement.clientWidth=808;
  listeners['window:resize'](); resizeTimer(); await settle();
  assert.equal(JSON.stringify(gd.layout.scene.camera),JSON.stringify(mobileCamera),'resize preserves chosen camera');
  elements.phase.value='90'; listeners['phase:input'](); await settle();
  assert.equal(elements.play.textContent,'Play','scrubbing pauses playback');
  context.Plotly.version='future';
  elements.phase.value='100'; const beforeFallback=restyles;
  listeners['phase:input'](); await settle();
  assert.equal(restyles,beforeFallback+1,'unknown renderer uses public API');
  assert.ok(!elements.play.disabled);
  context.Plotly.version='4.1.1';
  listeners['play:click'](); await frame(440);
  document.hidden=true; listeners['document:visibilitychange']();
  assert.equal(frames.size,0,'hidden tabs stop scheduling playback');
  document.hidden=false; listeners['document:visibilitychange']();
  assert.ok(frames.size>0,'visible tabs resume playback');
  listeners.motion({matches:true});
  assert.equal(elements.play.textContent,'Play','reduced motion pauses playback');
  assert.equal(frames.size,0);
  console.log('Gravity: geometry parity, mobile framing, live zoom/rotation, frame coalescing, playback, controls and fallback passed.');
}
module.exports=check;
if(require.main===module) check().catch(error=>{console.error(error);process.exitCode=1;});
