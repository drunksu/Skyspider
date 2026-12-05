/** 全部可调参数。改完后跑 `node tools/swing_bot.mjs` 看机器人指标。 */
export const CONFIG = {
  // 固定步长
  dt: 1 / 120,
  maxSubsteps: 10,

  // 角色
  radius: 0.5,
  height: 1.8,
  handHeight: 1.5,
  stepUp: 0.7,

  // 运动
  gravity: 26,
  maxSpeed: 60,
  airDrag: 0.02,
  runSpeed: 11,
  groundAccel: 70,
  groundDecel: 40,
  airAccel: 12,
  airSpeedLimit: 14,
  jumpSpeed: 10,
  coyoteTime: 0.12,
  jumpBuffer: 0.12,

  // 丝线
  ropeMinLen: 6,
  ropeMaxLen: 140,
  swingAccel: 5,
  clearance: 2.5,
  autoReelRate: 8,
  autoReelMin: 6,
  autoReelMax: 50,
  reelSpeed: 18,
  releaseBoost: 1.12,
  releaseUp: 4,
  jumpOffUp: 8,

  // 挂点
  aimRange: 140,
  searchRadius: 120,
  minRise: 4,
  minAnchorY: 9,
  minDist: 10,
  maxDist: 130,
  coneHalfAngle: (50 * Math.PI) / 180,
  prefDistMin: 25,
  prefDistMax: 80,
  prefRiseMin: 12,
  prefRiseMax: 60,
  skyAhead: 28,
  skyUp: 42,
  skyMinClear: 20,
  skyMaxRaise: 60,

  // 世界
  waterLevel: 1.0,
  cell: 40,
  margin: 200,

  // 相机
  mouseSens: 0.0022,
  keyTurnRate: 1.8,
  pitchMin: -1.2,
  pitchMax: 1.3,
  camHeight: 1.6,
  camDistMin: 7,
  camDistMax: 11,
  camSmooth: 20,
  fovMin: 62,
  fovMax: 76,
  fovSmooth: 6
};
