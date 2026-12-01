// node tests/landing_animation.cjs
// Exercise the real animation script through successful texture load and frames.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../assets/landing.js'), 'utf8');

function check({withMenu = false, reduced = false, width = 1000} = {}) {
  const frames = new Map(), classes = new Set(), rotations = [];
  let nextFrame = 0, image, intersection, draws = 0;
  function element(extra = {}) {
    return {events: {}, hidden: true, firstElementChild: {},
      addEventListener(type, fn) { (this.events[type] ||= []).push(fn); },
      fire(type, event = {}) { for (const fn of this.events[type] || []) fn(event); },
      setAttribute() {}, ...extra};
  }
  const globe = {clientWidth: width, classList: {
    add(name) { classes.add(name); }, remove(name) { classes.delete(name); }
  }};
  const gl = new Proxy({}, {get(target, key) {
    if (key === 'getShaderParameter' || key === 'getProgramParameter') return () => true;
    if (key === 'uniform1f') return (location, angle) => rotations.push(angle);
    if (key === 'drawArrays') return () => { draws++; };
    return () => ({});
  }});
  const canvas = element({parentElement: globe, getContext: () => gl});
  const control = element();
  const menu = withMenu ? element({open:false,
    showModal() { this.open = true; }, close() { this.open = false; this.fire('close'); }
  }) : null;
  const opener = withMenu ? element() : null, closer = withMenu ? element() : null;
  const motion = element({matches:reduced});
  const document = element({hidden:false, body:{classList:{add(){},remove(){}}},
    querySelector: selector => ({'#site-menu':menu, '#menu-toggle':opener, '#menu-close':closer,
      '#globe-canvas':canvas, '#motion-toggle':control, '.hero':{}}[selector])});
  vm.runInNewContext(source, {
    document, matchMedia: () => motion, devicePixelRatio: 1,
    requestAnimationFrame(fn) { frames.set(++nextFrame,fn); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
    Image: class { constructor() { image=this; } },
    ResizeObserver: class { constructor(fn) { this.fn=fn; } observe() { this.fn(); } },
    IntersectionObserver: class { constructor(fn) { intersection=fn; } observe() {} }
  });
  image.onload();
  assert.ok(classes.has('is-ready'), 'successful image load keeps animated canvas visible');
  assert.equal(control.hidden,false,'animation control is available');
  if (reduced) {
    assert.equal(frames.size,0,'reduced motion starts paused');
    control.fire('click');
  }
  function frame(time) {
    const callbacks=[...frames.values()]; frames.clear(); callbacks.forEach(fn=>fn(time));
  }
  assert.equal(frames.size,1,'animation starts after image load');
  frame(100); frame(150); frame(200);
  assert.ok(draws>=3 && rotations.at(-1)>rotations[0], 'successive frames rotate the globe');
  control.fire('click'); assert.equal(frames.size,0,'pause stops animation');
  control.fire('click'); assert.equal(frames.size,1,'play resumes animation');
  document.hidden=true; document.fire('visibilitychange'); assert.equal(frames.size,0);
  document.hidden=false; document.fire('visibilitychange'); assert.equal(frames.size,1);
  intersection([{isIntersecting:false}]); assert.equal(frames.size,0);
  intersection([{isIntersecting:true}]); assert.equal(frames.size,1);
  if (withMenu) {
    opener.fire('click'); assert.equal(frames.size,0,'opening a restored menu pauses globe');
    menu.close(); assert.equal(frames.size,1,'closing menu resumes globe');
  }
  canvas.fire('webglcontextlost',{preventDefault(){}});
  assert.equal(frames.size,0); assert.equal(control.hidden,true);
  assert.equal(classes.has('is-ready'),false,'lost WebGL context shows static poster');
}
function run() {
  check(); check({width:390}); check({withMenu:true}); check({reduced:true});
  console.log('Homepage globe: desktop/mobile, absent/restored menu, rotation, pause/resume and fallback passed.');
}
module.exports=run;
if(require.main===module) run();
