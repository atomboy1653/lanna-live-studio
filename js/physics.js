/**
 * 2nd-order damped spring and pendulum chain physics for hair, earrings, and body inertia.
 */
(function (global) {
  "use strict";

  const NS = (global.LannaStudio = global.LannaStudio || {});

  class Spring1D {
    constructor(stiffness = 120, damping = 12, mass = 1.0) {
      this.stiffness = stiffness;
      this.damping = damping;
      this.mass = mass;
      this.value = 0;
      this.velocity = 0;
      this.target = 0;
    }

    impulse(dv) {
      this.velocity += dv;
    }

    step(dt, target = this.target, stiffnessScale = 1.0) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.033);
      const k = this.stiffness * stiffnessScale;
      const force = (target - this.value) * k - this.velocity * this.damping;
      const accel = force / this.mass;
      this.velocity += accel * safeDt;
      this.value += this.velocity * safeDt;
      return this.value;
    }
  }

  class Spring2D {
    constructor(stiffness = 110, damping = 11) {
      this.x = new Spring1D(stiffness, damping);
      this.y = new Spring1D(stiffness, damping);
    }

    impulse(dx, dy) {
      this.x.impulse(dx);
      this.y.impulse(dy);
    }

    step(dt, tx = 0, ty = 0, stiffnessScale = 1.0) {
      return {
        x: this.x.step(dt, tx, stiffnessScale),
        y: this.y.step(dt, ty, stiffnessScale),
      };
    }
  }

  class PhysicsRig {
    constructor() {
      this.prevHeadX = 0;
      this.prevHeadY = 0;
      this.prevHeadZ = 0;
      this.time = 0;

      this.backHairLeft = new Spring2D(58, 7.2);
      this.backHairRight = new Spring2D(56, 7.0);
      this.frontHairLeft = new Spring2D(92, 8.6);
      this.frontHairRight = new Spring2D(88, 8.4);
      this.bangs = new Spring2D(135, 11.5);
      this.earringLeft = new Spring1D(115, 6.2);
      this.earringRight = new Spring1D(110, 6.0);
      this.bodyLag = new Spring2D(46, 8.8);
    }

    impulseAll(strength = 1.0) {
      this.backHairLeft.impulse(-22 * strength, 8 * strength);
      this.backHairRight.impulse(22 * strength, 8 * strength);
      this.frontHairLeft.impulse(-26 * strength, 10 * strength);
      this.frontHairRight.impulse(26 * strength, 10 * strength);
      this.bangs.impulse(14 * strength, 16 * strength);
      this.earringLeft.impulse(-24 * strength);
      this.earringRight.impulse(24 * strength);
    }

    step(dt, params, settings) {
      const safeDt = Math.min(Math.max(dt, 0.001), 0.033);
      this.time += safeDt;

      const physicsAmount = settings.hairPhysics ?? 1.0;
      const breeze = settings.breeze ?? 0.35;

      const vx = (params.angleX - this.prevHeadX) / safeDt;
      const vy = (params.angleY - this.prevHeadY) / safeDt;
      const vz = (params.angleZ - this.prevHeadZ) / safeDt;
      this.prevHeadX = params.angleX;
      this.prevHeadY = params.angleY;
      this.prevHeadZ = params.angleZ;

      const windMain =
        (Math.sin(this.time * 1.35) * 0.65 +
          Math.sin(this.time * 2.41 + 1.1) * 0.35) *
        breeze;
      const windSecondary =
        (Math.sin(this.time * 1.72 + 0.7) * 0.6 +
          Math.cos(this.time * 2.95) * 0.4) *
        breeze;

      const tiltShift = -params.angleZ * 0.45 - params.angleX * 0.25;
      const nodShift = params.angleY * 0.22;
      const scale = Math.max(0.25, 1.35 - physicsAmount * 0.35);

      this.backHairLeft.step(
        safeDt,
        (tiltShift - vx * 0.08 + windMain * 9.5) * physicsAmount,
        (nodShift - vy * 0.05 + windSecondary * 2.5) * physicsAmount,
        scale
      );
      this.backHairRight.step(
        safeDt,
        (tiltShift - vx * 0.08 + windSecondary * 9.5) * physicsAmount,
        (nodShift - vy * 0.05 + windMain * 2.5) * physicsAmount,
        scale
      );
      this.frontHairLeft.step(
        safeDt,
        (-params.angleZ * 0.55 - vx * 0.065 + windMain * 6.5) * physicsAmount,
        (nodShift - vy * 0.04) * physicsAmount,
        scale
      );
      this.frontHairRight.step(
        safeDt,
        (-params.angleZ * 0.55 - vx * 0.065 + windSecondary * 6.5) * physicsAmount,
        (nodShift - vy * 0.04) * physicsAmount,
        scale
      );
      this.bangs.step(
        safeDt,
        (-vx * 0.03 + windMain * 2.2) * physicsAmount,
        (-vy * 0.035 + Math.sin(this.time * 1.9) * breeze * 1.4) * physicsAmount,
        scale
      );

      const earDrive = (-params.angleZ * 0.7 - vx * 0.09 - vz * 0.12) * physicsAmount;
      this.earringLeft.step(safeDt, earDrive + windMain * 4.2, scale);
      this.earringRight.step(safeDt, earDrive + windSecondary * 4.2, scale);

      this.bodyLag.step(safeDt, params.angleX * 0.28, params.angleY * 0.16, 1.0);
    }
  }

  NS.Spring1D = Spring1D;
  NS.Spring2D = Spring2D;
  NS.PhysicsRig = PhysicsRig;
})(window);
