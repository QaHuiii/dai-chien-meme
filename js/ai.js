(function (root) {
  root.MemePK = root.MemePK || {};

  class AIController {
    constructor(difficultyKey) {
      this.setDifficulty(difficultyKey || 'normal');
      this.reset();
    }

    setDifficulty(key) {
      const presets = root.MemePK.Config.AI_PRESETS;
      this.preset = presets[key] || presets.normal;
    }

    reset() {
      this.thinkTimer = 0.25;
      this.blockHoldTimer = 0;
      this.moveIntent = 0;
      this.lastEnemyAttackFrame = -1;
      // Contextual movement intent (NOT a cooldown — keeps dashes/jumps purposeful & readable)
      this.approachDashSteps = 0;
      this.retreatDashSteps = 0;
      this.cornerEscapeMode = false;
    }

    _isCornered(self) {
      const arena = root.MemePK.Config.ARENA;
      return self.x <= arena.LEFT_BOUND + 78 || self.x >= arena.RIGHT_BOUND - 78;
    }

    _getDashAccuracy() {
      // Difficulty scales tactical precision/probability ONLY — never locks out Dash/Jump with cooldowns
      const k = this.preset.key;
      if (k === 'easy') return 0.34;
      if (k === 'normal') return 0.62;
      if (k === 'hard') return 0.82;
      return 0.94; // boss
    }

    _setMoveDir(input, dir) {
      if (dir > 0) {
        input.right = true;
        input.left = false;
      } else if (dir < 0) {
        input.left = true;
        input.right = false;
      }
    }

    getInput(dt, self, opponent) {
      const input = {
        left: false,
        right: false,
        jumpPressed: false,
        fastFall: false,
        block: false,
        dash: false,
        dashDir: 0,
        dodge: false,
        jCombo: false,
        skill: null,
        skillDir: 0
      };
      if (!self || !opponent || self.state === 'ko' || opponent.state === 'ko') {
        return input;
      }

      const arena = root.MemePK.Config.ARENA;
      const groundY = arena.GROUND_Y;
      const onGround = self.y >= groundY - 1;
      const dx = opponent.x - self.x;
      const dist = Math.abs(dx);
      const dirToEnemy = dx >= 0 ? 1 : -1;
      const awayDir = -dirToEnemy;
      const cfg = this.preset;
      const precision = this._getDashAccuracy();
      const cornered = this._isCornered(self);

      // Reset air/corner flags cleanly on landing
      if (onGround) {
        this.cornerEscapeMode = false;
      }

      // Chain Punch (J) -> Kick (J) -> Skill 1 (K) smoothly when close
      if (self.state === 'skill' && self.activeSkill === 'punch' && self.frame >= 2 && dist <= 270) {
        if (!self.bufferedKick && self.cooldowns.kick <= 0 && Math.random() < Math.min(0.9, cfg.skillAggression + 0.15)) {
          input.skill = 'punch';
          input.skillDir = dirToEnemy;
          return input;
        }
        if (!self.bufferedTongue && self.cooldowns.skill1 <= 0 && Math.random() < cfg.skillAggression * 0.7) {
          input.skill = 'skill1';
          input.skillDir = dirToEnemy;
          return input;
        }
      } else if (self.state === 'skill' && self.activeSkill === 'kick' && self.frame >= 2 && dist <= 270 && self.cooldowns.skill1 <= 0 && !self.bufferedTongue) {
        if (Math.random() < cfg.skillAggression) {
          input.skill = 'skill1';
          input.skillDir = dirToEnemy;
          return input;
        }
      }

      // Ongoing block hold timer
      if (this.blockHoldTimer > 0) {
        this.blockHoldTimer -= dt;
        input.block = true;
        return input;
      }

      // Follow through with intentional chained dashes (0 cooldown, stops automatically once goal reached)
      if (self.canAct() && self.canDash()) {
        if (this.retreatDashSteps > 0) {
          if (dist < 420 && !cornered) {
            this.retreatDashSteps--;
            this._setMoveDir(input, awayDir);
            input.dash = true;
            input.dashDir = awayDir;
            return input;
          }
          this.retreatDashSteps = 0;
        } else if (this.approachDashSteps > 0) {
          if (dist > 220) {
            this.approachDashSteps--;
            this._setMoveDir(input, dirToEnemy);
            input.dash = true;
            input.dashDir = dirToEnemy;
            return input;
          }
          this.approachDashSteps = 0;
        }
      }

      // Smart airborne continuation: double-jump when escaping threat/corner OR fast-fall to land cleanly
      if (!onGround && self.canAct() && self.state === 'jump') {
        const threatClose = opponent.state === 'skill' && dist <= 320;
        if (this.cornerEscapeMode && self.jumpsRemaining === 1 && self.vy > -120) {
          this._setMoveDir(input, dirToEnemy);
          input.jumpPressed = true;
          this.cornerEscapeMode = false;
          return input;
        }
        if (threatClose && self.jumpsRemaining === 1 && self.vy > -80 && Math.random() < precision * 0.65) {
          this._setMoveDir(input, cornered ? dirToEnemy : awayDir);
          input.jumpPressed = true;
          return input;
        }
        // Fast-fall past apex when safe to drop back in and apply pressure (same fastFall mechanic as player!)
        if (opponent.state !== 'skill' && self.vy > 180 && dist < 340 && Math.random() < precision * 0.14) {
          this._setMoveDir(input, dirToEnemy);
          input.fastFall = true;
          return input;
        }
      }

      // Immediate defensive reflex (same 0-cooldown dash/jump available on ALL difficulties; probability scales with precision)
      if (opponent.state === 'skill' && self.canAct() && dist <= cfg.reactionRange) {
        if (this.lastEnemyAttackFrame !== opponent.frame && opponent.frame <= 2) {
          this.lastEnemyAttackFrame = opponent.frame;
          const threatRange = opponent.activeSkill === 'skill4' ? 580 : 350;

          if (opponent.activeSkill === 'skill4' && self.canDash() && Math.random() < cfg.blockChance * 0.68) {
            const escDir = cornered ? dirToEnemy : awayDir;
            this.retreatDashSteps = cornered ? 0 : (cfg.key === 'hard' || cfg.key === 'boss' ? 1 : 0);
            this._setMoveDir(input, escDir);
            input.dash = true;
            input.dashDir = escDir;
            return input;
          }

          if (self.canDodge && self.canDodge() && dist <= threatRange && Math.random() < cfg.blockChance * 0.35) {
            input.dodge = true;
            return input;
          }

          if (dist <= threatRange && Math.random() < cfg.blockChance) {
            self.faceToward(opponent.x);
            this.blockHoldTimer = opponent.activeSkill === 'skill4' ? 0.58 : 0.36;
            input.block = true;
            return input;
          }

          if ((opponent.activeSkill === 'skill1' || opponent.activeSkill === 'skill2') && self.jumpsRemaining > 0 && dist > 150 && Math.random() < precision * 0.55) {
            this._setMoveDir(input, cornered ? dirToEnemy : awayDir);
            input.jumpPressed = true;
            if (cornered) this.cornerEscapeMode = true;
            return input;
          }
        }
      } else if (opponent.state !== 'skill') {
        this.lastEnemyAttackFrame = -1;
      }

      // Periodic tactical decision
      this.thinkTimer -= dt;
      if (this.thinkTimer <= 0) {
        this.thinkTimer = cfg.thinkInterval * (0.75 + Math.random() * 0.5);

        if (self.canAct()) {
          // Corner escape via diagonal jump/double-jump or dash cross-up
          if (cornered && dist <= 230 && Math.random() < precision * 0.52) {
            if (self.canDash() && Math.random() < 0.55) {
              this._setMoveDir(input, dirToEnemy);
              input.dash = true;
              input.dashDir = dirToEnemy;
              return input;
            }
            if (self.jumpsRemaining > 0) {
              this._setMoveDir(input, dirToEnemy);
              input.jumpPressed = true;
              this.cornerEscapeMode = true;
              return input;
            }
          }

          // Purposeful approach dash (can chain 2 dashes from far range, 0 cooldown!)
          if (dist > 340 && self.canDash() && Math.random() < precision * 0.42) {
            this.approachDashSteps = dist > 580 ? 1 : 0;
            this._setMoveDir(input, dirToEnemy);
            input.dash = true;
            input.dashDir = dirToEnemy;
            return input;
          }

          // Tactical retreat dash when opponent gets right in face and AI is hurt/low energy
          if (dist < 140 && self.canDash() && self.hp < self.maxHp * 0.45 && !cornered && Math.random() < precision * 0.25) {
            this._setMoveDir(input, awayDir);
            input.dash = true;
            input.dashDir = awayDir;
            return input;
          }

          const agg = Math.random() < cfg.skillAggression;
          if (agg) {
            const s4Def = self.getSkillDef('skill4');
            const s3Def = self.getSkillDef('skill3');
            const s2Def = self.getSkillDef('skill2');
            const s4MaxDist = (s4Def && (s4Def.ultimateType === 'skydrop' || s4Def.ultimateType === 'okstamp' || s4Def.ultimateType === 'duckstampede' || s4Def.ultimateType === 'duckmarch' || s4Def.ultimateType === 'bsod' || s4Def.ultimateType === 'carrotmeteor' || s4Def.ultimateType === 'carrotbarrage' || s4Def.ultimateType === 'blizzard' || s4Def.ultimateType === 'lizardspam' || s4Def.ultimateType === 'timestop' || s4Def.ultimateType === 'soryegeton' || s4Def.ultimateType === 'goalrain' || s4Def.ultimateType === 'signstorm'))
              ? 950
              : ((s4Def && s4Def.ultimateType === 'seriouspunch') ? 860 : 520);
            const s3MaxDist = (s3Def && s3Def.pullToAttacker) ? 430 : ((s3Def && s3Def.energyDrain) ? 265 : 340);
            const s2MaxDist = (s2Def && (s2Def.type === 'projectile' || s2Def.teleportBehind || s2Def.burrowAmbush)) ? 950 : 315;

            if (self.canUseSkill('skill4') && dist >= 90 && dist <= s4MaxDist) {
              input.skill = 'skill4';
              input.skillDir = dirToEnemy;
              return input;
            }
            if (self.canUseSkill('skill3') && dist >= 120 && dist <= s3MaxDist && Math.random() < 0.72) {
              input.skill = 'skill3';
              input.skillDir = dirToEnemy;
              return input;
            }
            if (self.canUseSkill('skill2') && dist >= 100 && dist <= s2MaxDist && Math.random() < 0.75) {
              input.skill = 'skill2';
              input.skillDir = dirToEnemy;
              return input;
            }
            if (dist <= 275 && (self.canUseSkill('punch') || self.canUseSkill('skill1')) && Math.random() < 0.85) {
              input.skill = (self.jComboStage === 1 && self.canUseSkill('skill1')) || !self.canUseSkill('punch')
                ? 'skill1'
                : 'punch';
              input.skillDir = dirToEnemy;
              return input;
            }
          }

          if (dist > 250) {
            this.moveIntent = 1;
            // Diagonal approach jump (available on all difficulties, 0 cooldown)
            if (onGround && self.jumpsRemaining > 0 && Math.random() < 0.12 + precision * 0.10) {
              input.jumpPressed = true;
            }
          } else if (dist < 130) {
            this.moveIntent = Math.random() < 0.45 ? -1 : 0;
          } else {
            const roll = Math.random();
            if (roll < 0.5) this.moveIntent = 1;
            else if (roll < 0.74) this.moveIntent = -1;
            else this.moveIntent = 0;
          }
        }
      }

      if (this.moveIntent === 1) {
        this._setMoveDir(input, dirToEnemy);
      } else if (this.moveIntent === -1) {
        this._setMoveDir(input, awayDir);
      }

      return input;
    }
  }

  root.MemePK.AI = AIController;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AIController;
  }
})(typeof window !== 'undefined' ? window : globalThis);
