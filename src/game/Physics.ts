/**
 * The Rapier world for the cabinet you play: the cabinet's static walls, the
 * plushies, and the claw's prongs. Fixed 120 Hz steps, small-object tuning
 * (everything here is centimetres, not metres).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { G_CLAW, G_PLUSH, G_STATIC, groups } from './consts';
import type { Box } from './Cabinet';

export { RAPIER };

export const STEP = 1 / 120;

/** plush stuffing: light, so a 15 cm bear weighs about 120 g */
const PLUSH_DENSITY = 135;

export class Physics {
  readonly world: RAPIER.World;

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = STEP;
    const ip = this.world.integrationParameters;
    ip.numSolverIterations = 8;
    // plushies are ~10 cm across: tell the solver, so its tolerances scale down
    ip.lengthUnit = 0.1;
  }

  addBoxes(boxes: Box[]) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const b of boxes) {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz)
          .setTranslation(b.x, b.y, b.z)
          .setFriction(0.8)
          .setCollisionGroups(groups(G_STATIC, G_PLUSH | G_CLAW)),
        body,
      );
    }
  }

  addPlush(colliders: [number, number, number, number][], pos: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number; w: number }) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(rot)
        .setLinearDamping(0.35)
        .setAngularDamping(0.9)
        // a soft toy barely bounces and doesn't roll far
        .setCanSleep(true),
    );
    for (const [x, y, z, r] of colliders) {
      this.world.createCollider(
        RAPIER.ColliderDesc.ball(r)
          .setTranslation(x, y, z)
          .setDensity(PLUSH_DENSITY)
          .setFriction(0.95)
          .setRestitution(0.12)
          .setCollisionGroups(groups(G_PLUSH, G_STATIC | G_PLUSH | G_CLAW))
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setContactForceEventThreshold(0.6),
        body,
      );
    }
    return body;
  }

  remove(body: RAPIER.RigidBody) { this.world.removeRigidBody(body); }
}
