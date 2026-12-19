// Canvas force-directed graph: physics, pan, zoom, drag, hover and selection. No dependency.
// React only passes data and filters in, and gets the clicked node back.

export type MapNode = { id: string; type: string; label: string; site: string | null; date: string | null; unpaid?: boolean };
export type MapEdge = { s: string; t: string; rel: string; conf: number };

type P = MapNode & { x: number; y: number; vx: number; vy: number; deg: number; r: number; pinned?: boolean };
type L = { a: P; b: P; conf: number };

const EDGE = "rgba(120,113,108,0.28)";
const ACCENT = "#2563eb";

export class MapEngine {
  private ctx: CanvasRenderingContext2D;
  private nodes: P[] = [];
  private links: L[] = [];
  private near = new Map<string, Set<string>>();
  private hiddenTypes = new Set<string>();
  private hiddenSites = new Set<string>();
  private matches: Set<string> | null = null;
  private selected: string | null = null;
  private hover: P | null = null;
  private view = { x: 0, y: 0, k: 1 };
  private target: { x: number; y: number; k: number } | null = null;
  private alpha = 0;
  private autoFit = true;
  private raf = 0;
  private drag: { node: P | null; x: number; y: number; moved: boolean } | null = null;
  private observer: ResizeObserver;
  private pad = 0; // width hidden by the profile panel on the right
  private w = 0;
  private h = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private colors: Record<string, string>,
    private onSelect: (id: string | null) => void,
  ) {
    this.ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.up);
    canvas.addEventListener("pointerleave", this.leave);
    canvas.addEventListener("wheel", this.wheel, { passive: false });
    this.resize();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.canvas.removeEventListener("pointerdown", this.down);
    this.canvas.removeEventListener("pointermove", this.move);
    this.canvas.removeEventListener("pointerup", this.up);
    this.canvas.removeEventListener("pointerleave", this.leave);
    this.canvas.removeEventListener("wheel", this.wheel);
  }

  /** Replace the graph. Nodes already on screen keep their place, so the change looks continuous. */
  setData(nodes: MapNode[], edges: MapEdge[]) {
    let old = new Map(this.nodes.map((n) => [n.id, n]));
    // A mostly new graph starts from scratch; a small change keeps the nodes where they are.
    if (nodes.filter((n) => !old.has(n.id)).length > nodes.length / 2) old = new Map();
    const spread = 30 * Math.sqrt(nodes.length);
    this.nodes = nodes.map((n) => {
      const o = old.get(n.id);
      const angle = Math.random() * 2 * Math.PI;
      const dist = Math.sqrt(Math.random()) * spread;
      return { ...n, x: o?.x ?? Math.cos(angle) * dist, y: o?.y ?? Math.sin(angle) * dist, vx: 0, vy: 0, deg: 0, r: 4 };
    });
    const byId = new Map(this.nodes.map((n) => [n.id, n]));
    this.near = new Map(this.nodes.map((n) => [n.id, new Set<string>()]));
    this.links = [];
    for (const e of edges) {
      const a = byId.get(e.s);
      const b = byId.get(e.t);
      if (!a || !b || a === b) continue;
      this.links.push({ a, b, conf: e.conf });
      a.deg++;
      b.deg++;
      this.near.get(a.id)?.add(b.id);
      this.near.get(b.id)?.add(a.id);
    }
    for (const n of this.nodes) n.r = Math.min(13, 3.2 + Math.sqrt(n.deg) * 1.5);
    this.hover = null;
    this.alpha = 1;
    // Untangle before the first paint, so the map opens already readable and then settles smoothly.
    const fresh = this.nodes.filter((n) => !old.has(n.id)).length;
    if (fresh > this.nodes.length / 2) {
      for (let i = 0; i < 420; i++) {
        this.physics();
        this.alpha *= 0.995;
      }
      this.alpha = Math.max(this.alpha, 0.3);
      const t = this.fitTarget();
      if (t) this.view = t;
    }
    this.autoFit = true;
    this.kick();
  }

  setFilters(hiddenTypes: Set<string>, hiddenSites: Set<string>) {
    this.hiddenTypes = hiddenTypes;
    this.hiddenSites = hiddenSites;
    this.kick();
  }

  setMatches(ids: Set<string> | null) {
    this.matches = ids;
    this.kick();
  }

  setSelected(id: string | null, center = false) {
    this.selected = id;
    const n = id ? this.nodes.find((x) => x.id === id) : null;
    if (n && center) {
      this.autoFit = false;
      const k = Math.max(this.view.k, 1.4);
      this.target = { x: -n.x * k - this.pad / 2, y: -n.y * k, k };
    }
    this.kick();
  }

  /** Tell the engine how much of the right side is covered, so it frames the graph in what is left. */
  setPanel(width: number) {
    this.pad = width;
    this.kick();
  }

  fit() {
    this.autoFit = true;
    this.target = null;
    this.kick();
  }

  zoom(factor: number) {
    this.autoFit = false;
    this.target = { x: this.view.x * factor, y: this.view.y * factor, k: Math.min(6, Math.max(0.08, this.view.k * factor)) };
    this.kick();
  }

  visibleCounts() {
    const nodes = this.nodes.filter((n) => this.shown(n)).length;
    const edges = this.links.filter((l) => this.shown(l.a) && this.shown(l.b)).length;
    return { nodes, edges };
  }

  // ---------- internals ----------
  private shown(n: P) {
    return !this.hiddenTypes.has(n.type) && !this.hiddenSites.has(n.site ?? "Commun");
  }

  private resize() {
    const ratio = window.devicePixelRatio || 1;
    const box = this.canvas.getBoundingClientRect();
    this.w = box.width;
    this.h = box.height;
    this.canvas.width = Math.round(box.width * ratio);
    this.canvas.height = Math.round(box.height * ratio);
    this.kick();
  }

  private kick() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = () => {
    let busy = false;
    if (this.alpha > 0.015) {
      this.physics();
      this.alpha *= 0.988;
      busy = true;
    }
    if (this.autoFit) this.target = this.fitTarget() ?? this.target;
    if (this.target) {
      const t = this.target;
      const ease = 0.14;
      this.view.x += (t.x - this.view.x) * ease;
      this.view.y += (t.y - this.view.y) * ease;
      this.view.k += (t.k - this.view.k) * ease;
      if (Math.abs(t.k - this.view.k) > 0.001 || Math.abs(t.x - this.view.x) > 0.5 || Math.abs(t.y - this.view.y) > 0.5) busy = true;
      else if (!this.autoFit) this.target = null;
    }
    this.draw();
    if (busy) this.raf = requestAnimationFrame(this.frame);
  };

  private fitTarget() {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const n of this.nodes) {
      if (!this.shown(n)) continue;
      x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y);
    }
    if (!(x0 < x1) || !this.w) return null;
    const free = Math.max(200, this.w - this.pad);
    const k = Math.min(2.2, 0.92 * Math.min(free / (x1 - x0 + 80), this.h / (y1 - y0 + 80)));
    return { x: (-(x0 + x1) / 2) * k - this.pad / 2, y: (-(y0 + y1) / 2) * k, k };
  }

  private physics() {
    const ns = this.nodes;
    const a = this.alpha;
    for (let i = 0; i < ns.length; i++) {
      const p = ns[i];
      for (let j = i + 1; j < ns.length; j++) {
        const q = ns[j];
        let dx = p.x - q.x;
        let dy = p.y - q.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > 90000) continue;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        const f = (a * 700) / d2;
        p.vx += dx * f; p.vy += dy * f; q.vx -= dx * f; q.vy -= dy * f;
      }
    }
    for (const l of this.links) {
      const dx = l.b.x - l.a.x;
      const dy = l.b.y - l.a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((d - 34) / d) * 0.32 * Math.max(a, 0.12);
      const wa = 1 / Math.max(1, Math.sqrt(l.a.deg));
      const wb = 1 / Math.max(1, Math.sqrt(l.b.deg));
      l.a.vx += dx * f * wa; l.a.vy += dy * f * wa; l.b.vx -= dx * f * wb; l.b.vy -= dy * f * wb;
    }
    for (const n of ns) {
      n.vx -= n.x * 0.012 * a;
      n.vy -= n.y * 0.012 * a;
      n.vx = Math.max(-45, Math.min(45, n.vx * 0.78));
      n.vy = Math.max(-45, Math.min(45, n.vy * 0.78));
      if (n.pinned) continue;
      n.x += n.vx;
      n.y += n.vy;
    }
  }

  private draw() {
    const { ctx, view } = this;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.translate(this.w / 2 + view.x, this.h / 2 + view.y);
    ctx.scale(view.k, view.k);
    const focusId = this.hover?.id ?? this.selected;
    const lit = focusId ? this.near.get(focusId) : null;
    const isLit = (n: P) => !focusId || n.id === focusId || !!lit?.has(n.id);
    const found = (n: P) => !this.matches || this.matches.has(n.id);

    ctx.lineWidth = 1 / view.k;
    for (const l of this.links) {
      if (!this.shown(l.a) || !this.shown(l.b)) continue;
      const on = focusId && (l.a.id === focusId || l.b.id === focusId);
      if (on) continue;
      ctx.strokeStyle = EDGE;
      ctx.globalAlpha = focusId || this.matches ? 0.35 : 1;
      ctx.setLineDash(l.conf < 1 ? [4 / view.k, 4 / view.k] : []);
      ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (focusId) {
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 2 / view.k;
      for (const l of this.links) {
        if (!(l.a.id === focusId || l.b.id === focusId) || !this.shown(l.a) || !this.shown(l.b)) continue;
        ctx.setLineDash(l.conf < 1 ? [5 / view.k, 4 / view.k] : []);
        ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    for (const n of this.nodes) {
      if (!this.shown(n)) continue;
      ctx.globalAlpha = isLit(n) && found(n) ? 1 : 0.16;
      ctx.fillStyle = this.colors[n.type] ?? "#78716c";
      const r = Math.max(n.r, 2.8 / view.k); // never smaller than 2.8 px on screen
      ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 2 * Math.PI); ctx.fill();
      if (n.unpaid) { ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 2 / view.k; ctx.stroke(); }
      if (n.id === this.selected) {
        ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2.5 / view.k;
        ctx.beginPath(); ctx.arc(n.x, n.y, r + 3 / view.k, 0, 2 * Math.PI); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Labels: the focused node and its neighbours, search matches, then everything once zoomed in.
    const size = 12 / view.k;
    ctx.font = `500 ${size}px system-ui, sans-serif`;
    ctx.textBaseline = "middle";
    let budget = 60;
    for (const n of this.nodes) {
      if (!this.shown(n)) continue;
      const main = n.id === focusId;
      const wanted = main || (focusId ? lit?.has(n.id) && (lit.size <= 14 || view.k > 1.1) : this.matches ? this.matches.has(n.id) : view.k > 1.5 || (n.type === "employee" && view.k > 0.55));
      if (!wanted || (!main && budget-- <= 0)) continue;
      const text = n.label.length > 30 ? `${n.label.slice(0, 29)}…` : n.label;
      const x = n.x + n.r + 5 / view.k;
      ctx.lineWidth = 3.5 / view.k;
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.strokeText(text, x, n.y);
      ctx.fillStyle = main ? "#0f172a" : "#44403c";
      ctx.fillText(text, x, n.y);
    }
  }

  private world(e: PointerEvent | WheelEvent) {
    const box = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - box.left - this.w / 2 - this.view.x) / this.view.k,
      y: (e.clientY - box.top - this.h / 2 - this.view.y) / this.view.k,
    };
  }

  private pick(e: PointerEvent) {
    const p = this.world(e);
    let best: P | null = null;
    let bestD = Infinity;
    for (const n of this.nodes) {
      if (!this.shown(n)) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y) - n.r;
      if (d < 7 / this.view.k && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  private down = (e: PointerEvent) => {
    this.canvas.setPointerCapture(e.pointerId);
    const node = this.pick(e);
    if (node) node.pinned = true;
    this.drag = { node, x: e.clientX, y: e.clientY, moved: false };
  };

  private move = (e: PointerEvent) => {
    if (!this.drag) {
      const h = this.pick(e);
      if (h !== this.hover) {
        this.hover = h;
        this.canvas.style.cursor = h ? "pointer" : "grab";
        this.kick();
      }
      return;
    }
    const dx = e.clientX - this.drag.x;
    const dy = e.clientY - this.drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
    if (!this.drag.moved) return;
    this.autoFit = false;
    this.target = null;
    if (this.drag.node) {
      const p = this.world(e);
      this.drag.node.x = p.x;
      this.drag.node.y = p.y;
      this.alpha = Math.max(this.alpha, 0.25);
    } else {
      this.view.x += dx;
      this.view.y += dy;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    }
    this.kick();
  };

  private up = () => {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.node) d.node.pinned = false;
    if (!d.moved) this.onSelect(d.node ? d.node.id : null);
  };

  private leave = () => {
    if (this.hover && !this.drag) { this.hover = null; this.kick(); }
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.autoFit = false;
    this.target = null;
    const before = this.world(e);
    const k = Math.min(6, Math.max(0.08, this.view.k * Math.exp(-e.deltaY * 0.0015)));
    this.view.x += before.x * (this.view.k - k);
    this.view.y += before.y * (this.view.k - k);
    this.view.k = k;
    this.kick();
  };
}
