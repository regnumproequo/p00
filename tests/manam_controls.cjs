// Run with: node tests/manam_controls.cjs
// Exercise the notebook's actual callbacks without a browser/WebGL dependency.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function check() {
  const notebook = JSON.parse(fs.readFileSync(path.join(__dirname, '../notebooks/20261027_typology_3d.ipynb'), 'utf8'));
  const source = notebook.cells.map(cell => cell.source.join('')).find(cell => cell.includes('post_script='));
  const script = source.split('post_script="""')[1].split('""".replace')[0]
    .replace('__TOP_CAMERA__', '{"eye":{"x":0,"y":0,"z":2.5}}')
    .replace('__EXPORT_CONFIG__', '{}');
  const handlers = {}, plotEvents = {};
  const camera = {eye: {x: 1.3, y: 1.65, z: .85}};
  const terrain = {layout: {scene: {camera}}, parentElement: {clientWidth: 366},
    data: [{contours: {z: {show: false}}}, {}, {}, {visible: false, contours: {z: {show: false}}}, {}],
    on(type, fn) { plotEvents[type] = fn; },
    addEventListener(type, fn, options) {
      assert.equal(options.capture, true);
      assert.equal(options.passive, false);
      handlers[type] = fn;
    }};
  const ids = ['terrain-reset', 'terrain-overhead', 'terrain-contours', 'terrain-source', 'terrain-zoom-in', 'terrain-zoom-out'];
  const buttons = ids.map(id => ({id, disabled: false, attrs: {},
    setAttribute(key, value) { this.attrs[key] = value; }, closest() { return this; }}));
  let click, resize, timer;
  const controls = {addEventListener(type, fn) { click = fn; }, querySelectorAll() { return buttons; }};
  const elements = Object.fromEntries(buttons.map(button => [button.id, button]));
  Object.assign(elements, {'manam-terrain': terrain, 'terrain-controls': controls});
  const changes = [];
  const window = {innerWidth: 390, innerHeight: 844, addEventListener(type, fn) { resize = fn; }};
  const context = {window, document: {getElementById: id => elements[id]},
    requestAnimationFrame: fn => setImmediate(() => fn(0)),
    setTimeout(fn) { timer = fn; }, clearTimeout() { timer = undefined; },
    Plotly: {
      async relayout(target, update) {
        changes.push(update);
        if (update['scene.camera']) target.layout.scene.camera = update['scene.camera'];
        plotEvents.plotly_relayout?.(update);
      },
      async react(target, data, layout) { target.data = data; target.layout = layout; },
      async restyle(target, update, indices) {
        indices.forEach((index, i) => {
          if ('visible' in update) target.data[index].visible = update.visible[i];
          if ('contours.z.show' in update) target.data[index].contours.z.show = update['contours.z.show'];
        });
      }
    }};
  vm.runInNewContext(script, context);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].height, 480);
  const mobileEye = terrain.layout.scene.camera.eye.x;
  window.innerHeight = 740;
  resize(); timer();
  assert.equal(changes.length, 1, 'browser-bar resize must not redraw');
  terrain.layout.scene.camera = {eye: {x: 9, y: 8, z: 7}};
  plotEvents.plotly_relayout({'scene.camera': terrain.layout.scene.camera});
  window.innerWidth = 844;
  terrain.parentElement.clientWidth = 780;
  resize(); timer();
  assert.equal(changes.length, 2);
  assert.equal(terrain.layout.scene.camera.eye.x, 9, 'orientation change must preserve camera');
  await click({target: buttons[2]});
  assert.equal(terrain.data[0].contours.z.show, true);
  assert.equal(terrain.data[3].contours.z.show, true);
  assert.equal(buttons[2].attrs['aria-pressed'], 'true');
  const enabledUid = terrain.data[0].uid;
  await click({target: buttons[2]});
  assert.equal(terrain.data[0].contours.z.show, false);
  assert.equal(terrain.data[3].contours.z.show, false);
  assert.notEqual(terrain.data[0].uid, enabledUid, 'discard the renderer retaining old contour geometry');
  assert.equal(buttons[2].attrs['aria-pressed'], 'false');
  await click({target: buttons[3]});
  assert.equal(terrain.data[0].visible, false);
  assert.equal(terrain.data[3].visible, true);
  assert.equal(terrain.data[4].visible, true);
  await click({target: buttons[3]});
  assert.equal(terrain.data[0].visible, true);
  assert.equal(terrain.data[3].visible, false);
  await click({target: buttons[1]});
  assert.equal(terrain.layout.scene.camera.eye.z, 2.5);
  await click({target: buttons[4]});
  assert.equal(terrain.layout.scene.camera.eye.z, 2, 'zoom in from overhead');
  await click({target: buttons[5]});
  assert.equal(terrain.layout.scene.camera.eye.z, 2.5, 'zoom out from overhead');
  await click({target: buttons[2]});
  await click({target: buttons[3]});
  window.innerWidth = 390;
  await click({target: buttons[0]});
  assert.equal(terrain.layout.scene.camera.eye.x, mobileEye);
  assert.equal(changes.at(-1)['scene.dragmode'], 'turntable');
  assert.ok(buttons.every(button => !button.disabled));
  assert.equal(terrain.data[0].contours.z.show, false, 'reset clears contours');
  assert.equal(terrain.data[3].visible, false, 'reset clears source mode');
  const flush = () => vm.runInNewContext('cameraTask', context);
  const distance = () => Math.hypot(...Object.values(terrain.layout.scene.camera.eye));
  function event(extra) {
    return {preventDefault() { this.prevented = true; },
      stopImmediatePropagation() { this.stopped = true; }, ...extra};
  }
  let before = distance();
  const wheel = event({deltaY: -100, deltaMode: 0});
  handlers.wheel(wheel); await flush();
  assert.ok(wheel.prevented && wheel.stopped);
  assert.ok(distance() < before, 'wheel up zooms in');
  before = distance();
  handlers.wheel(event({deltaY: 100, deltaMode: 0})); await flush();
  assert.ok(distance() > before, 'wheel down zooms out');
  const touch = (id, x, y) => ({identifier: id, clientX: x, clientY: y});
  before = distance();
  handlers.touchstart(event({touches: [touch(1, 100, 100), touch(2, 200, 100)]}));
  handlers.touchmove(event({touches: [touch(1, 50, 100), touch(2, 250, 100)]}));
  await flush();
  assert.ok(Math.abs(distance() - before / 2) < 1e-10, 'pinch apart zooms in');
  before = distance();
  handlers.touchend(event({touches: [touch(1, 50, 100)]}));
  handlers.touchmove(event({touches: [touch(1, 55, 105)]}));
  await flush();
  assert.ok(Math.abs(distance() - before) < 1e-10, 'pinch-to-drag keeps zoom');
  handlers.touchcancel(event({touches: []}));
  assert.equal(vm.runInNewContext('gesture', context), null);
  // A supported renderer must use its lightweight camera path, coalescing an
  // input burst rather than laying out the entire plot once per input event.
  let cameraWrites = 0;
  let nativeCamera;
  const makeScene = () => ({
    camera: {_ortho: false, lookAt(eye, center, up) {
      cameraWrites++;
      const vector = values => ({x: values[0], y: values[1], z: values[2]});
      nativeCamera = {eye: vector(eye), center: vector(center), up: vector(up)};
    }},
    glplot: {contextLost: false},
    saveLayout(layout) { layout.scene.camera = nativeCamera; }
  });
  context.Plotly.version = '4.1.1';
  terrain._fullLayout = {scene: {_scene: makeScene()}};
  const previousRelayouts = changes.length;
  before = distance();
  for (let i = 0; i < 100; i++) handlers.wheel(event({deltaY: -1, deltaMode: 0}));
  assert.equal(cameraWrites, 0, 'input events wait for the next frame');
  await flush();
  assert.equal(cameraWrites, 1, '100 input events collapse into one camera update');
  assert.equal(changes.length, previousRelayouts, 'gestures do not run full relayout');
  assert.ok(Math.abs(distance() - before * Math.exp(-.2)) < 1e-10, 'coalescing retains total zoom');
  terrain._fullLayout.scene._scene = makeScene();
  handlers.touchstart(event({touches: [touch(1, 100, 100)]}));
  for (let i = 1; i <= 30; i++) handlers.touchmove(event({touches: [touch(1, 100 + i, 100)]}));
  await flush();
  assert.equal(cameraWrites, 2, 'rotation also coalesces on the replacement scene');
  assert.equal(changes.length, previousRelayouts);
  context.Plotly.version = 'future-version';
  handlers.wheel(event({deltaY: 1, deltaMode: 0})); await flush();
  assert.equal(changes.length, previousRelayouts + 1, 'unrecognized renderer uses public API');
  assert.equal(cameraWrites, 2);
  console.log('Manam: frame coalescing, native camera path/fallback, zoom, touch, contours, reset and resize passed.');
}
module.exports = check;
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
