import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGestureSmoother,
  createHandKinematicsAnalyzer,
  estimateOpenness,
} from '../src/gesture/gestureMath.ts';

function makeHand(mode = 'open', scale = 1.0, offsetX = 0.5, offsetY = 0.5) {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  const put = (index, x, y, z = 0) => {
    points[index] = {
      x: offsetX + x * scale,
      y: offsetY - y * scale,
      z: z * scale,
    };
  };
  // 掌骨基准点
  put(0, 0, -1.0, 0);
  put(5, -0.55, 0.0, 0);
  put(9, -0.15, 0.15, 0);
  put(13, 0.25, 0.05, 0);
  put(17, 0.58, -0.15, 0);

  if (mode === 'open') {
    put(4, -1.4, -0.2);
    put(8, -0.8, 1.5);
    put(12, -0.25, 1.9);
    put(16, 0.3, 1.7);
    put(20, 0.85, 1.2);
  } else if (mode === 'fist') {
    put(4, -0.2, -0.35);
    put(8, -0.3, -0.2);
    put(12, -0.1, -0.1);
    put(16, 0.1, -0.12);
    put(20, 0.3, -0.2);
  } else if (mode === 'ok-pinch') {
    // 拇指 #4 与食指 #8 紧密捏合，但中指 #12、无名指 #16、小指 #20 保持舒展！
    put(4, -0.52, 0.52, -0.05);
    put(8, -0.48, 0.56, -0.04);
    put(12, -0.20, 1.88, 0);
    put(16, 0.30, 1.72, 0);
    put(20, 0.84, 1.22, 0);
  }
  return points;
}

test('1. 合成关键点的张手大于 0.95，握拳小于 0.05', () => {
  const openPts = makeHand('open', 1, 0, 0);
  const fistPts = makeHand('fist', 1, 0, 0);
  assert.ok(estimateOpenness(openPts, openPts) > 0.95);
  assert.ok(estimateOpenness(fistPts, fistPts) < 0.05);
});

test('2. 三维手掌整体平移、旋转和缩放后张开度不变', () => {
  const points = makeHand('open', 1, 0, 0).map((p, i) => (i === 12 ? { ...p, y: -0.9 } : p));
  const expected = estimateOpenness(points, points);
  for (const scale of [0.015, 0.05, 0.2, 2.5]) {
    const transformed = points.map((p) => ({
      x: (p.x * Math.cos(0.8) - p.y * Math.sin(0.8)) * scale + 0.4,
      y: (p.x * Math.sin(0.8) + p.y * Math.cos(0.8)) * scale - 0.7,
      z: p.z * scale + 0.3,
    }));
    assert.ok(Math.abs(estimateOpenness(transformed, transformed) - expected) < 1e-10);
  }
});

test('3. 图像坐标后备路径会纠正非正方形画幅', () => {
  const points = makeHand('open', 1, 0, 0);
  const expected = estimateOpenness(points, points);
  for (const aspect of [4 / 3, 16 / 9, 0.75]) {
    const image = points.map((p) => ({ x: p.x * 0.2 + 0.5, y: p.y * 0.2 * aspect + 0.5, z: p.z * 0.2 }));
    assert.ok(Math.abs(estimateOpenness(image, null, aspect) - expected) < 1e-10);
  }
});

test('4. 丢手、无效关键点和退化手掌不产生跳变', () => {
  assert.equal(estimateOpenness(null), null);
  assert.equal(estimateOpenness([]), null);
  const bad = makeHand('open', 1, 0, 0);
  bad[8].x = NaN;
  assert.equal(estimateOpenness(bad), null);
  assert.equal(estimateOpenness(Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))), null);
  const filter = createGestureSmoother(0.65);
  assert.equal(filter.update(null, 0), 0.65);
  assert.equal(filter.update(null, 10), 0.65);
  assert.equal(filter.update(NaN, 20), 0.65);
});

test('5. 滤波逐渐收敛，不瞬间跳到目标；细小波动会被忽略', () => {
  const filter = createGestureSmoother(0);
  const first = filter.update(1, 0);
  assert.ok(first > 0 && first < 0.5);
  for (let i = 1; i <= 60; i++) filter.update(1, i / 30);
  assert.ok(filter.value > 0.98 && filter.value <= 1);
  const saved = filter.value;
  assert.equal(filter.update(saved - 0.005, 2.1), saved);
});

test('6. 不同采样频率下的平滑速度接近', () => {
  function run(fps) {
    const filter = createGestureSmoother(0);
    filter.update(null, 0);
    for (let i = 1; i <= fps; i++) filter.update(0.8, i / fps);
    return filter.value;
  }
  assert.ok(Math.abs(run(15) - run(30)) < 0.005);
});

test('7. 👌 正交捏合与 ✊ 握拳严格无冲突：捏合锁定高开度，握拳不误触发捏合且正常闭合', () => {
  const analyzer = createHandKinematicsAnalyzer(0.92);
  // 先张手稳定数帧
  for (let i = 0; i < 6; i++) {
    const openH = makeHand('open', 0.16, 0.5, 0.5);
    const res = analyzer.update(openH, openH, i * 0.066);
    assert.equal(res.isPinching, false);
  }
  // 切换为 👌 捏合：应识别为 isPinching=true 且张开度保持 >= 0.85 不塌陷
  let pinchTel = null;
  for (let i = 6; i < 14; i++) {
    const okH = makeHand('ok-pinch', 0.16, 0.5, 0.5);
    pinchTel = analyzer.update(okH, okH, i * 0.066);
  }
  assert.equal(pinchTel.isPinching, true);
  assert.ok(pinchTel.openness > 0.85, `Expected openness > 0.85 during OK pinch, got ${pinchTel.openness}`);

  // 切换为 ✊ 握拳：四指收拢应立即解除 isPinching 并平滑闭合到 < 0.08
  let fistTel = null;
  for (let i = 14; i < 40; i++) {
    const fistH = makeHand('fist', 0.16, 0.5, 0.5);
    fistTel = analyzer.update(fistH, fistH, i * 0.066);
  }
  assert.equal(fistTel.isPinching, false);
  assert.ok(fistTel.openness < 0.06, `Expected fist openness < 0.06, got ${fistTel.openness}`);
});

test('8. 含羞护核突刺检测：首次入画热身期不误触，稳定后突然高速扑近触发 isStartleTriggered', () => {
  const analyzer = createHandKinematicsAnalyzer(0.9);
  // 入画前 12 帧即使尺寸变化也不误触发
  for (let i = 0; i < 12; i++) {
    const h = makeHand('open', 0.12 + i * 0.002, 0.5, 0.5);
    const res = analyzer.update(h, h, i * 0.05);
    assert.equal(res.isStartleTriggered, false);
  }
  // 第 13 帧突然向镜头猛扑（表观尺寸在 0.05s 内从 0.142 暴涨至 0.28）
  const lungeH = makeHand('open', 0.28, 0.5, 0.5);
  const lungeRes = analyzer.update(lungeH, lungeH, 12 * 0.05);
  assert.equal(lungeRes.isStartleTriggered, true);
  assert.ok(lungeRes.lungeRate > 1.38);
});

test('9. 横向快速挥手注入角动量，缓慢移动不误触发挥手', () => {
  const analyzer = createHandKinematicsAnalyzer(0.92);
  for (let i = 0; i < 5; i++) {
    const h = makeHand('open', 0.16, 0.5 + i * 0.003, 0.5);
    const res = analyzer.update(h, h, i * 0.05);
    assert.equal(res.swipeVelocityX, 0);
  }
  // 0.05s 内在画面中横向大跨度挥掌
  const swipeH = makeHand('open', 0.16, 0.36, 0.5);
  const swipeRes = analyzer.update(swipeH, swipeH, 5 * 0.05);
  assert.ok(Math.abs(swipeRes.swipeVelocityX) > 0.3);
});
