// The switchable night look (js/night-look.js): default Current, URL parsing, a hard zero at midday and golden hour,
// three distinct positions at the two dark hours, and uniform values that leave today's picture unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNightLook, nightLookValues, setNightLookUniforms, NIGHT_LOOK_NAMES, NIGHT_LOOK_TABLE, linearRGB } from '../js/night-look.js';
import { readFileSync } from 'node:fs';

test('?nightlook parses 0, 1, 2 and 3; absent or anything else is the default, Mixed (3)', () => {
  assert.equal(parseNightLook(''), 3);
  assert.equal(parseNightLook('?nightlook=0'), 0);
  assert.equal(parseNightLook('?nightlook=1'), 1);
  assert.equal(parseNightLook('?a=b&nightlook=2'), 2);
  assert.equal(parseNightLook('?nightlook=3'), 3);
  for (const bad of ['?nightlook=4', '?nightlook=-1', '?nightlook=deep', '?nightlook=', '?nightlift=1'])
    assert.equal(parseNightLook(bad), 3, bad);
  assert.deepEqual(NIGHT_LOOK_NAMES, ['Current', 'Balanced', 'Deep', 'Mixed']);
});

test('midday and golden hour are untouched at every position; Current is untouched at every hour', () => {
  for (const position of [0, 1, 2, 3]) for (const hour of ['midday', 'golden', 'unknown'])
    assert.equal(nightLookValues(position, hour), null, `${position} ${hour}`);
  for (const hour of ['twilight', 'midnight']) assert.equal(nightLookValues(0, hour), null);
  assert.equal(nightLookValues(4, 'midnight'), null);
});

test('Balanced and Deep are distinct and Deep goes further toward the live build at both dark hours', () => {
  for (const hour of ['twilight', 'midnight']) {
    const b = nightLookValues(1, hour), d = nightLookValues(2, hour);
    assert.ok(b && d);
    assert.ok(d.hemiIntensity < b.hemiIntensity, hour);
    assert.ok(d.env <= b.env, hour);
    assert.ok(NIGHT_LOOK_TABLE[hour][2].hemi > NIGHT_LOOK_TABLE[hour][1].hemi, hour);
    for (const v of [b, d]) {
      // blends stay between today's colours and the live build's (linear RGB)
      for (const c of [...v.hemiSky, ...v.hemiGround, ...v.roadFill, ...v.bridge.sky, ...v.bridge.ground]) assert.ok(Number.isFinite(c) && c >= 0);
      assert.ok(v.wet > 0 && v.wet <= 1 && v.pools > 0 && v.pools <= 1);
    }
  }
  // the dusk dome blend applies at blue hour only
  assert.equal(nightLookValues(1, 'midnight').sky, 0);
  assert.equal(nightLookValues(2, 'midnight').sky, 0);
  assert.ok(nightLookValues(1, 'twilight').sky > 0);
});

test('the bridge exponent undoes the look contrast exactly in the grade formula', () => {
  for (const hour of ['twilight', 'midnight']) for (const position of [1, 2]) {
    const v = nightLookValues(position, hour), c = v.contrast, c0 = c * (1 + v.bridge.invert), e = v.bridge.exposure;
    for (const y of [0.002, 0.02, 0.18, 0.9]) {
      const graded = (Y, k) => Y * e * (Y * e / 0.18) ** (k - 1);
      const compensated = y * (y * e / 0.18) ** v.bridge.invert;
      assert.ok(Math.abs(graded(compensated, c) / graded(y, c0) - 1) < 1e-9, `${hour} ${position} ${y}`);
    }
  }
});

test('setNightLookUniforms(null) writes exactly today\'s values', () => {
  const u = () => ({ value: 7 });
  const v3 = () => ({ value: { x: 9, set(...a) { [this.x, this.y, this.z] = a; } } });
  const uniforms = { uLookWet: u(), uLookPools: u(), uLookRoadFill: v3(), uLookBridgeSky: v3(), uLookBridgeGround: v3(),
    uLookBridgeInvert: u(), uLookExposure: u(), uLookPlaces: u() };
  setNightLookUniforms(uniforms, null);
  for (const key of ['uLookWet', 'uLookPools', 'uLookBridgeInvert', 'uLookPlaces']) assert.equal(uniforms[key].value, 0, key);
  assert.equal(uniforms.uLookExposure.value, 1);
  for (const key of ['uLookRoadFill', 'uLookBridgeSky', 'uLookBridgeGround'])
    assert.deepEqual([uniforms[key].value.x, uniforms[key].value.y, uniforms[key].value.z], [0, 0, 0], key);
  setNightLookUniforms(uniforms, nightLookValues(2, 'midnight'));
  assert.equal(uniforms.uLookPlaces.value, 1);
  assert.ok(uniforms.uLookWet.value > 0 && uniforms.uLookBridgeInvert.value < 0);
});

test('linearRGB matches the sRGB transfer used by THREE.Color.setHex', () => {
  const [r, g, b] = linearRGB(0xffdec2);
  assert.equal(r, 1);
  assert.ok(Math.abs(g - 0.7304607) < 1e-6 && Math.abs(b - 0.5394796) < 1e-6);
});

test('the look reaches the game only through boot-time uniforms and the existing hooks', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.match(main, /parseNightLook\(location\.search\)/);
  assert.doesNotMatch(main, /KeyL/);
  assert.doesNotMatch(main, /nightlook.*nightlift|nightlift.*nightlook/);
  const lighting = readFileSync(new URL('../js/lighting.js', import.meta.url), 'utf8');
  assert.match(lighting, /this\.uOldSky = uniform\(0\)/);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /nightlook|night-look/i);
});

test('Mixed (3) is exactly Balanced at blue hour and exactly Deep at night, value for value', () => {
  assert.deepEqual(nightLookValues(3, 'twilight'), { ...nightLookValues(1, 'twilight'), position: 3, name: 'Mixed' });
  assert.deepEqual(nightLookValues(3, 'midnight'), { ...nightLookValues(2, 'midnight'), position: 3, name: 'Mixed' });
  assert.equal(NIGHT_LOOK_TABLE.twilight[3], NIGHT_LOOK_TABLE.twilight[1]);
  assert.equal(NIGHT_LOOK_TABLE.midnight[3], NIGHT_LOOK_TABLE.midnight[2]);
});

test('no in-game switch: no key or HUD line cycles the look (owner: "no switching with L in live game")', () => {
  const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /selectNightLook\(\(nightLook \+ 1\)/);
  assert.doesNotMatch(main, /Night look:/);
  assert.match(main, /\[0, 1, 2, 3\]\.includes\(position\)/);
  const hud = readFileSync(new URL('../js/euc-hud.js', import.meta.url), 'utf8');
  assert.doesNotMatch(hud, /announce/);
});
