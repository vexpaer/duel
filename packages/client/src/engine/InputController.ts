import { BUTTON, clamp, DEG_TO_RAD, MAX_PITCH_RAD, type UserCmd } from '@duel/core';
import { GAME_YAW_DEG_PER_COUNT, useSettingsStore } from '../store/settingsStore';

export interface InputCallbacks {
  onToggleBuyMenu?: () => void;
  onTogglePauseMenu?: () => void;
  onScoreboardChange?: (held: boolean) => void;
  onQuickSwitch?: () => void;
  onWeaponSlot?: (slot: number) => void;
  onPointerLockChange?: (locked: boolean) => void;
}

export class InputController {
  private canvas: HTMLCanvasElement | null = null;
  private callbacks: InputCallbacks;
  private keys = new Set<string>();
  private mouseButtons = 0;
  private wheelJumpPending = false;
  private pendingSlot = 255;
  private newDirPress = false;
  private fireLatch = false;
  private altLatch = false;
  private jumpLatch = false;
  private reloadLatch = false;
  private inspectLatch = false;
  private lastYawDelta = 0;
  private lastPitchDelta = 0;
  private seq = 0;

  yaw = 0;
  pitch = 0;
  pointerLocked = false;
  scoreboardHeld = false;

  private boundKeyDown = (e: KeyboardEvent) => this.onKeyDown(e);
  private boundKeyUp = (e: KeyboardEvent) => this.onKeyUp(e);
  private boundMouseDown = (e: MouseEvent) => this.onMouseDown(e);
  private boundMouseUp = (e: MouseEvent) => this.onMouseUp(e);
  private boundMouseMove = (e: MouseEvent) => this.onMouseMove(e);
  private boundWheel = (e: WheelEvent) => this.onWheel(e);
  private boundPointerLock = () => this.onPointerLockChange();
  private boundContextMenu = (e: MouseEvent) => e.preventDefault();

  constructor(callbacks: InputCallbacks = {}) {
    this.callbacks = callbacks;
  }

  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    this.canvas = canvas;
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    window.addEventListener('mousemove', this.boundMouseMove);
    window.addEventListener('wheel', this.boundWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.boundPointerLock);
    canvas.addEventListener('contextmenu', this.boundContextMenu);
  }

  detach(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
    window.removeEventListener('wheel', this.boundWheel);
    document.removeEventListener('pointerlockchange', this.boundPointerLock);
    if (this.canvas) {
      this.canvas.removeEventListener('contextmenu', this.boundContextMenu);
    }
    this.canvas = null;
    this.keys.clear();
    this.mouseButtons = 0;
    this.clearLatches();
    this.pointerLocked = false;
  }

  private clearLatches(): void {
    this.fireLatch = false;
    this.altLatch = false;
    this.jumpLatch = false;
    this.reloadLatch = false;
    this.inspectLatch = false;
    this.wheelJumpPending = false;
    this.newDirPress = false;
    this.lastYawDelta = 0;
    this.lastPitchDelta = 0;
  }

  setAngles(yaw: number, pitch = 0): void {
    this.yaw = yaw;
    this.pitch = clamp(pitch, -MAX_PITCH_RAD, MAX_PITCH_RAD);
    this.lastYawDelta = 0;
    this.lastPitchDelta = 0;
  }

  consumeLookDelta(): { dx: number; dy: number } {
    const dx = this.lastYawDelta;
    const dy = this.lastPitchDelta;
    this.lastYawDelta = 0;
    this.lastPitchDelta = 0;
    return { dx, dy };
  }

  requestLock(): void {
    const el = this.canvas;
    if (!el || document.pointerLockElement === el) return;
    try {
      const res = (el as unknown as { requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void }).requestPointerLock({
        unadjustedMovement: true,
      });
      if (res && typeof (res as Promise<void>).catch === 'function') {
        void (res as Promise<void>).catch(() => {
          try {
            el.requestPointerLock();
          } catch {
            // ignore
          }
        });
      }
    } catch {
      try {
        el.requestPointerLock();
      } catch {
        // ignore in headless/restricted browsers
      }
    }
  }

  exitLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
  }

  private onPointerLockChange(): void {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    if (!this.pointerLocked) {
      this.keys.clear();
      this.mouseButtons = 0;
      this.clearLatches();
    }
    this.callbacks.onPointerLockChange?.(this.pointerLocked);
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.repeat) return;
    const kb = useSettingsStore.getState().keybinds;

    if (e.code === kb.buyMenu) {
      e.preventDefault();
      this.callbacks.onToggleBuyMenu?.();
      return;
    }
    if (e.code === 'Escape') {
      this.callbacks.onTogglePauseMenu?.();
      return;
    }
    if (e.code === kb.scoreboard) {
      e.preventDefault();
      if (!this.scoreboardHeld) {
        this.scoreboardHeld = true;
        this.callbacks.onScoreboardChange?.(true);
      }
      return;
    }

    if (!this.keys.has(e.code)) {
      if (
        e.code === kb.forward ||
        e.code === kb.backward ||
        e.code === kb.left ||
        e.code === kb.right
      ) {
        this.newDirPress = true;
      }
      if (e.code === kb.jump) this.jumpLatch = true;
      if (e.code === kb.reload) this.reloadLatch = true;
      if (e.code === kb.inspect) this.inspectLatch = true;

      if (e.code === kb.quickSwitch) {
        this.callbacks.onQuickSwitch?.();
      } else if (e.code === 'Digit1') {
        this.pendingSlot = 0;
        this.callbacks.onWeaponSlot?.(0);
      } else if (e.code === 'Digit2') {
        this.pendingSlot = 1;
        this.callbacks.onWeaponSlot?.(1);
      } else if (e.code === 'Digit3') {
        this.pendingSlot = 2;
        this.callbacks.onWeaponSlot?.(2);
      } else if (e.code === 'Digit4') {
        this.callbacks.onWeaponSlot?.(4); // cycles/selects grenades via GameClient
      } else if (e.code === 'Digit5') {
        this.pendingSlot = 5;
        this.callbacks.onWeaponSlot?.(5);
      } else if (e.code === 'Digit6') {
        this.pendingSlot = 3;
        this.callbacks.onWeaponSlot?.(3);
      } else if (e.code === 'Digit7') {
        this.pendingSlot = 6;
        this.callbacks.onWeaponSlot?.(6);
      }
    }

    this.keys.add(e.code);
  }

  private onKeyUp(e: KeyboardEvent): void {
    const kb = useSettingsStore.getState().keybinds;
    this.keys.delete(e.code);
    if (e.code === kb.scoreboard) {
      this.scoreboardHeld = false;
      this.callbacks.onScoreboardChange?.(false);
    }
  }

  private onMouseDown(e: MouseEvent): void {
    if (!this.pointerLocked) return;
    if (e.button === 0) {
      this.mouseButtons |= 1;
      this.fireLatch = true;
    }
    if (e.button === 2) {
      this.mouseButtons |= 2;
      this.altLatch = true;
    }
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button === 0) this.mouseButtons &= ~1;
    if (e.button === 2) this.mouseButtons &= ~2;
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.pointerLocked) return;
    const s = useSettingsStore.getState();
    const degPerCount = GAME_YAW_DEG_PER_COUNT[s.sensGame] * s.sensValue;
    const radPerCount = degPerCount * DEG_TO_RAD;
    const dx = -e.movementX * radPerCount;
    const dy = -e.movementY * radPerCount;
    this.yaw += dx;
    this.pitch = clamp(this.pitch + dy, -MAX_PITCH_RAD, MAX_PITCH_RAD);
    this.lastYawDelta += dx;
    this.lastPitchDelta += dy;
  }

  private onWheel(e: WheelEvent): void {
    if (!this.pointerLocked) return;
    const kb = useSettingsStore.getState().keybinds;
    if (kb.jumpWheelDown && e.deltaY > 0) {
      this.wheelJumpPending = true;
    }
  }

  setPendingSlot(slot: number): void {
    this.pendingSlot = slot;
  }

  sampleUserCmd(tick: number, subtick = 0.5, activeUiOverlay = false): UserCmd {
    const kb = useSettingsStore.getState().keybinds;
    this.seq++;

    if (activeUiOverlay) {
      this.fireLatch = false;
      this.altLatch = false;
      this.jumpLatch = false;
      this.reloadLatch = false;
      this.inspectLatch = false;
      this.wheelJumpPending = false;
      this.newDirPress = false;
      const slot = this.pendingSlot;
      this.pendingSlot = 255;
      return {
        seq: this.seq,
        tick,
        subtick,
        yaw: this.yaw,
        pitch: this.pitch,
        forwardMove: 0,
        sideMove: 0,
        buttons: 0,
        weaponSlot: slot,
        abilityTrigger: 0,
        hasNewDirectionalPress: false,
      };
    }

    const fwd = (this.keys.has(kb.forward) ? 1 : 0) - (this.keys.has(kb.backward) ? 1 : 0);
    const side = (this.keys.has(kb.right) ? 1 : 0) - (this.keys.has(kb.left) ? 1 : 0);

    let buttons = 0;
    if (this.keys.has(kb.jump) || this.wheelJumpPending || this.jumpLatch) buttons |= BUTTON.JUMP;
    if (this.keys.has(kb.crouch)) buttons |= BUTTON.CROUCH;
    if (this.keys.has(kb.walk)) buttons |= BUTTON.WALK;
    if (this.keys.has(kb.sprint)) buttons |= BUTTON.SPRINT;
    if ((this.mouseButtons & 1) || this.fireLatch) buttons |= BUTTON.FIRE;
    if ((this.mouseButtons & 2) || this.altLatch) buttons |= BUTTON.ALT_FIRE;
    if (this.keys.has(kb.reload) || this.reloadLatch) buttons |= BUTTON.RELOAD;
    if (this.keys.has(kb.inspect) || this.inspectLatch) buttons |= BUTTON.INSPECT;

    const slot = this.pendingSlot;
    this.pendingSlot = 255;
    this.wheelJumpPending = false;
    this.fireLatch = false;
    this.altLatch = false;
    this.jumpLatch = false;
    this.reloadLatch = false;
    this.inspectLatch = false;
    const hasNewDir = this.newDirPress;
    this.newDirPress = false;

    return {
      seq: this.seq,
      tick,
      subtick,
      yaw: this.yaw,
      pitch: this.pitch,
      forwardMove: fwd,
      sideMove: side,
      buttons,
      weaponSlot: slot,
      abilityTrigger: 0,
      hasNewDirectionalPress: hasNewDir,
    };
  }
}
