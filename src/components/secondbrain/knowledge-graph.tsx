"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Maximize2, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GraphEdge, GraphNode } from "@/lib/api";

interface SimNode extends GraphNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
}

interface KnowledgeGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
}

const TAG_PALETTE_LIGHT = [
  "#4f46e5", // indigo
  "#0284c7", // sky
  "#059669", // emerald
  "#d97706", // amber
  "#7c3aed", // violet
  "#0d9488", // teal
  "#e11d48", // rose
  "#475569", // slate
];

const TAG_PALETTE_DARK = [
  "#818cf8",
  "#38bdf8",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#2dd4bf",
  "#fb7185",
  "#94a3b8",
];

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function KnowledgeGraphCanvas({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
}: KnowledgeGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const simNodesRef = useRef<SimNode[]>([]);
  const transformRef = useRef({ x: 0, y: 0, scale: 1 });
  const dragRef = useRef<{
    mode: "none" | "node" | "pan";
    nodeId?: string;
    startX: number;
    startY: number;
    origTx: number;
    origTy: number;
    moved: boolean;
  }>({ mode: "none", startX: 0, startY: 0, origTx: 0, origTy: 0, moved: false });
  const hoveredRef = useRef<string | null>(null);
  const selectedRef = useRef<string | null>(selectedNodeId);

  useEffect(() => {
    selectedRef.current = selectedNodeId;
  }, [selectedNodeId]);

  useEffect(() => {
    hoveredRef.current = hoveredId;
  }, [hoveredId]);

  // Adjacency map for neighborhood highlighting
  const adjacency = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const e of edges) {
      if (!map.has(e.source)) map.set(e.source, new Set());
      if (!map.has(e.target)) map.set(e.target, new Set());
      map.get(e.source)!.add(e.target);
      map.get(e.target)!.add(e.source);
    }
    return map;
  }, [edges]);

  // Initialize / update force simulation nodes cleanly on graph change
  useEffect(() => {
    const palette = isDark ? TAG_PALETTE_DARK : TAG_PALETTE_LIGHT;
    const prevMap = new Map(simNodesRef.current.map((n) => [n.id, n]));
    const count = Math.max(1, nodes.length);
    const ringRadius = Math.min(240, 80 + count * 12);

    simNodesRef.current = nodes.map((node, idx) => {
      const prev = prevMap.get(node.id);
      const angle = (idx / count) * Math.PI * 2;
      const color =
        node.primary_tag === "untagged"
          ? isDark
            ? "#64748b"
            : "#64748b"
          : palette[hashString(node.primary_tag) % palette.length];
      return {
        ...node,
        x: prev ? prev.x : Math.cos(angle) * ringRadius,
        y: prev ? prev.y : Math.sin(angle) * ringRadius,
        vx: prev ? prev.vx * 0.2 : 0,
        vy: prev ? prev.vy * 0.2 : 0,
        radius: Math.min(18, 6.5 + Math.sqrt(node.degree + 1) * 2.5),
        color,
      };
    });
  }, [nodes, isDark]);

  // Main animation & physics loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = container.clientWidth || 800;
    let height = container.clientHeight || 540;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = container.clientWidth || 800;
      height = container.clientHeight || 540;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;

    const tick = () => {
      const simNodes = simNodesRef.current;
      const byId = new Map(simNodes.map((n) => [n.id, n]));
      const dragNodeId = dragRef.current.mode === "node" ? dragRef.current.nodeId : null;

      // 1. Repulsion between node pairs
      const repulsion = 2600;
      for (let i = 0; i < simNodes.length; i += 1) {
        const a = simNodes[i];
        for (let j = i + 1; j < simNodes.length; j += 1) {
          const b = simNodes[j];
          const dx = b.x - a.x || 0.01;
          const dy = b.y - a.y || 0.01;
          const distSq = Math.max(120, dx * dx + dy * dy);
          const force = repulsion / distSq;
          const dist = Math.sqrt(distSq);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          if (a.id !== dragNodeId) {
            a.vx -= fx;
            a.vy -= fy;
          }
          if (b.id !== dragNodeId) {
            b.vx += fx;
            b.vy += fy;
          }
        }
      }

      // 2. Spring attraction along edges
      for (const e of edges) {
        const s = byId.get(e.source);
        const t = byId.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const targetDist = e.has_wikilink ? 105 : 135;
        const stiffness = e.has_wikilink ? 0.032 : 0.018 * Math.max(0.4, e.weight);
        const delta = (dist - targetDist) * stiffness;
        const fx = (dx / dist) * delta;
        const fy = (dy / dist) * delta;
        if (s.id !== dragNodeId) {
          s.vx += fx;
          s.vy += fy;
        }
        if (t.id !== dragNodeId) {
          t.vx -= fx;
          t.vy -= fy;
        }
      }

      // 3. Centering gravity & velocity integration
      for (const n of simNodes) {
        if (n.id === dragNodeId) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx += -n.x * 0.004;
        n.vy += -n.y * 0.004;
        n.vx *= 0.84;
        n.vy *= 0.84;
        n.x += Math.max(-14, Math.min(14, n.vx));
        n.y += Math.max(-14, Math.min(14, n.vy));
      }

      // 4. Render frame
      ctx.clearRect(0, 0, width, height);
      const tf = transformRef.current;
      const focusId = hoveredRef.current ?? selectedRef.current;
      const focusNeighbors = focusId ? adjacency.get(focusId) : null;

      ctx.save();
      ctx.translate(width / 2 + tf.x, height / 2 + tf.y);
      ctx.scale(tf.scale, tf.scale);

      // Draw edges (solid wikilinks vs dashed AI semantic links)
      for (const e of edges) {
        const s = byId.get(e.source);
        const t = byId.get(e.target);
        if (!s || !t) continue;

        const isConnectedToFocus =
          !focusId || e.source === focusId || e.target === focusId;

        ctx.beginPath();
        if (e.edge_type === "semantic") {
          ctx.setLineDash([5, 4]);
          const alpha = isConnectedToFocus
            ? Math.max(0.35, Math.min(0.9, e.weight))
            : 0.08;
          ctx.strokeStyle = isDark
            ? `rgba(129, 140, 248, ${alpha})`
            : `rgba(79, 70, 229, ${alpha})`;
          ctx.lineWidth = isConnectedToFocus ? 1.5 : 1;
        } else if (e.edge_type === "both") {
          ctx.setLineDash([]);
          const alpha = isConnectedToFocus ? 0.85 : 0.12;
          ctx.strokeStyle = isDark
            ? `rgba(52, 211, 153, ${alpha})`
            : `rgba(5, 150, 105, ${alpha})`;
          ctx.lineWidth = isConnectedToFocus ? 2.2 : 1.2;
        } else {
          ctx.setLineDash([]);
          const alpha = isConnectedToFocus ? 0.65 : 0.1;
          ctx.strokeStyle = isDark
            ? `rgba(203, 213, 225, ${alpha})`
            : `rgba(51, 65, 85, ${alpha})`;
          ctx.lineWidth = isConnectedToFocus ? 1.8 : 1;
        }

        ctx.moveTo(s.x, s.y);
        ctx.lineTo(t.x, t.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw nodes & crisp labels
      for (const n of simNodes) {
        const isFocused = n.id === focusId;
        const isNeighbor = Boolean(focusNeighbors?.has(n.id));
        const dimmed = Boolean(focusId && !isFocused && !isNeighbor);

        ctx.globalAlpha = dimmed ? 0.22 : 1;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle = n.color;
        ctx.fill();

        if (isFocused || n.id === selectedRef.current) {
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = isDark ? "#ffffff" : "#0f172a";
          ctx.stroke();
        }

        // Draw title labels
        if (!dimmed || tf.scale > 1.15) {
          ctx.font = `${isFocused ? "600 " : "500 "}11px "Geist Variable", ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillStyle = isDark ? "#e2e8f0" : "#1e293b";
          const label =
            n.title.length > 26 ? `${n.title.slice(0, 24)}…` : n.title;
          ctx.fillText(label, n.x, n.y + n.radius + 4);
        }
      }

      ctx.globalAlpha = 1;
      ctx.restore();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [edges, adjacency, isDark]);

  // Coordinate helper: client -> simulation world coords
  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const tf = transformRef.current;
    return {
      x: (clientX - rect.left - rect.width / 2 - tf.x) / tf.scale,
      y: (clientY - rect.top - rect.height / 2 - tf.y) / tf.scale,
    };
  };

  const hitTestNode = (worldX: number, worldY: number): SimNode | null => {
    const simNodes = simNodesRef.current;
    for (let i = simNodes.length - 1; i >= 0; i -= 1) {
      const n = simNodes[i];
      const dx = worldX - n.x;
      const dy = worldY - n.y;
      if (dx * dx + dy * dy <= (n.radius + 6) * (n.radius + 6)) {
        return n;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const world = screenToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(world.x, world.y);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit) {
      dragRef.current = {
        mode: "node",
        nodeId: hit.id,
        startX: e.clientX,
        startY: e.clientY,
        origTx: transformRef.current.x,
        origTy: transformRef.current.y,
        moved: false,
      };
    } else {
      dragRef.current = {
        mode: "pan",
        startX: e.clientX,
        startY: e.clientY,
        origTx: transformRef.current.x,
        origTy: transformRef.current.y,
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag.mode === "node" && drag.nodeId) {
      const dx = Math.abs(e.clientX - drag.startX);
      const dy = Math.abs(e.clientY - drag.startY);
      if (dx > 3 || dy > 3) drag.moved = true;
      const world = screenToWorld(e.clientX, e.clientY);
      const node = simNodesRef.current.find((n) => n.id === drag.nodeId);
      if (node) {
        node.x = world.x;
        node.y = world.y;
      }
      return;
    }

    if (drag.mode === "pan") {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
      transformRef.current.x = drag.origTx + dx;
      transformRef.current.y = drag.origTy + dy;
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(world.x, world.y);
    setHoveredId(hit?.id ?? null);
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    if (!drag.moved) {
      if (drag.mode === "node" && drag.nodeId) {
        onSelectNode(drag.nodeId);
      } else if (drag.mode === "pan") {
        onSelectNode(null);
      }
    }
    dragRef.current = { mode: "none", startX: 0, startY: 0, origTx: 0, origTy: 0, moved: false };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    const next = Math.max(0.35, Math.min(3.0, transformRef.current.scale * factor));
    transformRef.current.scale = next;
  };

  const zoomBy = (factor: number) => {
    transformRef.current.scale = Math.max(
      0.35,
      Math.min(3.0, transformRef.current.scale * factor)
    );
  };

  const resetView = () => {
    transformRef.current = { x: 0, y: 0, scale: 1 };
  };

  return (
    <div ref={containerRef} className="dot-grid-bg relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className={hoveredId ? "h-full w-full cursor-pointer" : "h-full w-full cursor-grab"}
      />

      {/* Legend Overlay (Bottom Left) */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-md border border-border bg-background/90 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 bg-foreground/70" />
          Wikilink
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-primary" />
          AI Semantic
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 bg-success" />
          Both
        </span>
      </div>

      {/* Zoom Controls (Bottom Right) */}
      <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-md border border-border bg-background/90 p-1 backdrop-blur-xs">
        <Button size="icon-sm" variant="ghost" onClick={() => zoomBy(1.2)} aria-label="Zoom in">
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={() => zoomBy(0.82)} aria-label="Zoom out">
          <Minus className="h-3.5 w-3.5" />
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={resetView} aria-label="Reset graph view">
          <Maximize2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
