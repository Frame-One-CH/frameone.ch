// The endless pan behind the canvas grid: an eased position, a per-item lag,
// and a wrap that repeats the lattice in both axes without reflowing the DOM.

const DEFAULTS = {
  ease: 0.05,
  // 1 is no stagger; lower drags the tail further behind.
  staggerFalloff: 0.25,
  // Pixels of outstanding pan before the stagger reaches full strength, so
  // small moves stay in lockstep.
  staggerEngage: 200,
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// How far outside the viewport a tile is kept before the wrap recycles it.
// The stagger draws a tile at x - lag, so recycling this early means its slot
// is filled before the gap can show.
export const WRAP_MARGIN = 300;

// The whole steps that bring a tile back within the margin of an extent.
const wrapShift = (position, size, extent, step) => {
  let shift = 0;

  while (position + shift + size + WRAP_MARGIN < 0) {
    shift += step;
  }

  while (position + shift - WRAP_MARGIN > extent) {
    shift -= step;
  }

  return shift;
};

export class CanvasPan {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };

    this.viewport = { width: 0, height: 0 };
    this.resize();

    this.current = { x: 0, y: 0 };
    this.target = { x: 0, y: 0 };
    // Last frame's position; the stagger reads direction and speed off it.
    this.last = { x: 0, y: 0 };

    // Per item, what the pan alone tracks: the whole steps the wrap has moved
    // it by, and how far behind the shared pan it is drawn. Lag is drawn
    // from, never wrapped on: the wrap must see every tile at the same
    // position or they fold over at different moments and the lattice tears.
    this.tiles = new Map();
    this.step = { x: 0, y: 0 };
    this.isFrozen = false;
  }

  resize() {
    this.viewport.width = window.innerWidth;
    this.viewport.height = window.innerHeight;
  }

  // Called on every build, so a rebuilt grid never pans against stale geometry.
  setItems(items, step) {
    this.tiles = new Map(
      items.map((item) => [item, { wrapX: 0, wrapY: 0, lagX: 0, lagY: 0 }]),
    );
    this.step = step;
  }

  // Both axes together: a half-applied origin tears the wrap next frame.
  moveTo(x, y) {
    this.current.x = this.target.x = this.last.x = x;
    this.current.y = this.target.y = this.last.y = y;
  }

  to(x, y) {
    this.target.x = x;
    this.target.y = y;
  }

  by(dx, dy) {
    this.to(this.target.x + dx, this.target.y + dy);
  }

  // Hold the pan still while something else owns the screen. An in-flight
  // ease jumps to its target first, so whatever takes over measures the
  // position that was asked for: tabbing to an off-screen tile starts a glide
  // that Enter would otherwise interrupt mid-flight. The redraw commits the
  // cleared lag along with it.
  freeze() {
    this.isFrozen = true;

    this.moveTo(this.target.x, this.target.y);

    this.tiles.forEach((tile) => {
      tile.lagX = 0;
      tile.lagY = 0;
    });

    this.render();
  }

  thaw() {
    this.isFrozen = false;
  }

  positionOf(item) {
    const { wrapX, wrapY } = this.tiles.get(item);

    return {
      x: item.x + this.current.x + wrapX,
      y: item.y + this.current.y + wrapY,
    };
  }

  // Tiles on screen, optionally widened by a margin. The wrap keeps a tile
  // alive until it is WRAP_MARGIN clear of an edge, so anything measuring
  // against what the viewer can actually see has to ask for that margin too.
  visibleItems(margin = 0) {
    const { width, height } = this.viewport;

    return [...this.tiles.keys()].filter((item) => {
      const { x, y } = this.positionOf(item);

      return (
        x > -item.width - margin &&
        x < width + margin &&
        y > -item.height - margin &&
        y < height + margin
      );
    });
  }

  advance() {
    if (this.isFrozen) {
      return false;
    }

    const { ease } = this.options;

    this.current.x += (this.target.x - this.current.x) * ease;
    this.current.y += (this.target.y - this.current.y) * ease;

    this.trackStagger();

    return true;
  }

  // Let every tile fall behind the shared pan by an amount that grows with how
  // far downstream it sits. Lag is a position easing back to zero, so a tile
  // trails during a throw and is flush again once the pan stops.
  trackStagger() {
    const { staggerFalloff, staggerEngage, ease } = this.options;

    const movedX = this.current.x - this.last.x;
    const movedY = this.current.y - this.last.y;

    this.last.x = this.current.x;
    this.last.y = this.current.y;

    // How much of the throw is still to come; the stagger fades in with it.
    const outstanding = Math.hypot(
      this.target.x - this.current.x,
      this.target.y - this.current.y,
    );
    const engagement = staggerEngage
      ? Math.min(outstanding / staggerEngage, 1)
      : 0;

    const speed = Math.hypot(movedX, movedY);

    // Below a pixel a frame the direction is noise, so the grid settles.
    const dirX = speed > 1 ? movedX / speed : 0;
    const dirY = speed > 1 ? movedY / speed : 0;

    const { width, height } = this.viewport;
    const reach = Math.hypot(width, height) / 2;

    this.tiles.forEach((tile, item) => {
      let share = 0;

      if (engagement && reach) {
        const { x, y } = this.positionOf(item);

        // Where the tile sits along the direction of travel, -1 trailing to 1
        // leading. The pan moves opposite the content, hence the flipped sign.
        const alongX = x + item.width / 2 - width / 2;
        const alongY = y + item.height / 2 - height / 2;
        const along = -(alongX * dirX + alongY * dirY) / reach;

        const downstream = clamp((along + 1) / 2, 0, 1);

        share = downstream * engagement * (1 - staggerFalloff);
      }

      // Take on this frame's share, then shed what is carried. The two balance
      // during a throw; the second wins once it stops.
      tile.lagX += movedX * share - tile.lagX * ease;
      tile.lagY += movedY * share - tile.lagY * ease;
    });
  }

  // Wrap each item around the viewport by whole tiles. Lag reaches the
  // transform only: in the wrap maths it would tear the lattice.
  render() {
    const { width, height } = this.viewport;

    this.tiles.forEach((tile, item) => {
      const { x, y } = this.positionOf(item);

      const shiftX = wrapShift(x, item.width, width, this.step.x);
      const shiftY = wrapShift(y, item.height, height, this.step.y);

      tile.wrapX += shiftX;
      tile.wrapY += shiftY;

      item.el.style.transform = `translate3d(${x + shiftX - tile.lagX}px, ${
        y + shiftY - tile.lagY
      }px, 0)`;
    });
  }
}
