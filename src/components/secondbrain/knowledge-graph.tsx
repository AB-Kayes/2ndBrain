"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Map as MapIcon, Maximize2, Minus, Plus } from "lucide-react";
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

interface MinimapBounds {
  minX: number;
  minY: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

interface KnowledgeGraphProps {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
}

const MINIMAP_W = 192;
const MINIMAP_H = 128;
const MINIMAP_PAD = 12;

const TAG_PALETTE_LIGHT = [
  "#4f46e5",
  "#0284c7",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#0d9488",
  "#e11d48",
  "#475569",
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
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const [showMinimap, setShowMinimap] = useState(true);

  const simNodesRef = useRef<SimNode[]>([]);
  const alphaRef = useRef(1.0);
  const transformRef = useRef({ x: 0, y: 0, scale: 1 });
  const minimapBoundsRef = useRef<MinimapBounds>({
    minX: -240,
    minY: -180,
    scale: 0.35,
    offsetX: MINIMAP_PAD,
    offsetY: MINIMAP_PAD,
  });
  const minimapDragRef = useRef<{
    active: boolean;
    grabOffsetWorldX: number;
    grabOffsetWorldY: number;
  }>({ active: false, grabOffsetWorldX: 0, grabOffsetWorldY: 0 });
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
  const showMinimapRef = useRef(showMinimap);

  const updateZoomLabel = (scale: number) => {
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(scale * 100)}%`;
    }
  };

  useEffect(() => {
    selectedRef.current = selectedNodeId;
  }, [selectedNodeId]);

  useEffect(() => {
    showMinimapRef.current = showMinimap;
  }, [showMinimap]);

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
          ? "#64748b"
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
    // Reheat simulation gently so layout settles quickly then idles
    alphaRef.current = 1.0;
  }, [nodes, isDark]);

  // Main animation, cooled physics, and crisp monochrome minimap loop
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

      const mm = minimapRef.current;
      if (mm) {
        mm.width = Math.floor(MINIMAP_W * dpr);
        mm.height = Math.floor(MINIMAP_H * dpr);
        mm.style.width = `${MINIMAP_W}px`;
        mm.style.height = `${MINIMAP_H}px`;
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let rafId = 0;

    const tick = () => {
      const simNodes = simNodesRef.current;
      const byId = new Map(simNodes.map((n) => [n.id, n]));
      const dragNodeId = dragRef.current.mode === "node" ? dragRef.current.nodeId : null;

      // Cooled physics: run force simulation only while active (instant zero-jitter pan/zoom!)
      if (alphaRef.current > 0.008 || dragNodeId) {
        const alpha = dragNodeId ? Math.max(alphaRef.current, 0.35) : alphaRef.current;
        const repulsion = 2600 * alpha;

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

        for (const e of edges) {
          const s = byId.get(e.source);
          const t = byId.get(e.target);
          if (!s || !t) continue;
          const dx = t.x - s.x;
          const dy = t.y - s.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const targetDist = e.has_wikilink ? 105 : 135;
          const stiffness = (e.has_wikilink ? 0.036 : 0.02 * Math.max(0.4, e.weight)) * alpha;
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

        for (const n of simNodes) {
          if (n.id === dragNodeId) {
            n.vx = 0;
            n.vy = 0;
            continue;
          }
          n.vx += -n.x * 0.004 * alpha;
          n.vy += -n.y * 0.004 * alpha;
          n.vx *= 0.82;
          n.vy *= 0.82;
          n.x += Math.max(-16, Math.min(16, n.vx));
          n.y += Math.max(-16, Math.min(16, n.vy));
        }

        if (!dragNodeId) {
          alphaRef.current *= 0.982;
        }
      }

      // Render main canvas
      ctx.clearRect(0, 0, width, height);
      const tf = transformRef.current;
      const focusId = hoveredRef.current ?? selectedRef.current;
      const focusNeighbors = focusId ? adjacency.get(focusId) : null;

      ctx.save();
      ctx.translate(width / 2 + tf.x, height / 2 + tf.y);
      ctx.scale(tf.scale, tf.scale);

      for (const e of edges) {
        const s = byId.get(e.source);
        const t = byId.get(e.target);
        if (!s || !t) continue;

        const isConnectedToFocus = !focusId || e.source === focusId || e.target === focusId;

        ctx.beginPath();
        if (e.edge_type === "semantic") {
          ctx.setLineDash([5, 4]);
          const alpha = isConnectedToFocus ? Math.max(0.35, Math.min(0.9, e.weight)) : 0.08;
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

        if (!dimmed || tf.scale > 1.15) {
          ctx.font = `${isFocused ? "600 " : "500 "}11px "Geist Variable", ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillStyle = isDark ? "#e2e8f0" : "#1e293b";
          const label = n.title.length > 26 ? `${n.title.slice(0, 24)}…` : n.title;
          ctx.fillText(label, n.x, n.y + n.radius + 4);
        }
      }

      ctx.globalAlpha = 1;
      ctx.restore();

      // Render monochrome Minimap (anchored to graph bounds for 1:1 non-wobbling drag!)
      const mmCanvas = minimapRef.current;
      if (showMinimapRef.current && mmCanvas) {
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.floor(MINIMAP_W * dpr);
        const targetH = Math.floor(MINIMAP_H * dpr);
        if (mmCanvas.width !== targetW || mmCanvas.height !== targetH) {
          mmCanvas.width = targetW;
          mmCanvas.height = targetH;
        }
        const mctx = mmCanvas.getContext("2d");
        if (mctx) {
          mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          mctx.clearRect(0, 0, MINIMAP_W, MINIMAP_H);

          // Active viewport rectangle in simulation world coords
          const viewLeft = (-width / 2 - tf.x) / tf.scale;
          const viewRight = (width / 2 - tf.x) / tf.scale;
          const viewTop = (-height / 2 - tf.y) / tf.scale;
          const viewBottom = (height / 2 - tf.y) / tf.scale;

          // Keep bounds locked while dragging minimap so pointer tracks 1:1 with zero drift
          if (!minimapDragRef.current.active) {
            let gMinX = Infinity;
            let gMaxX = -Infinity;
            let gMinY = Infinity;
            let gMaxY = -Infinity;

            for (const n of simNodes) {
              if (n.x < gMinX) gMinX = n.x;
              if (n.x > gMaxX) gMaxX = n.x;
              if (n.y < gMinY) gMinY = n.y;
              if (n.y > gMaxY) gMaxY = n.y;
            }
            if (!Number.isFinite(gMinX)) {
              gMinX = -200;
              gMaxX = 200;
              gMinY = -140;
              gMaxY = 140;
            }

            // Generous margin around the graph so viewport box sits naturally inside minimap
            const padX = Math.max(140, (gMaxX - gMinX) * 0.25);
            const padY = Math.max(110, (gMaxY - gMinY) * 0.25);
            const minX = Math.min(gMinX - padX, viewLeft - 20);
            const maxX = Math.max(gMaxX + padX, viewRight + 20);
            const minY = Math.min(gMinY - padY, viewTop - 20);
            const maxY = Math.max(gMaxY + padY, viewBottom + 20);

            const spanX = Math.max(260, maxX - minX);
            const spanY = Math.max(180, maxY - minY);
            const usableW = MINIMAP_W - MINIMAP_PAD * 2;
            const usableH = MINIMAP_H - MINIMAP_PAD * 2;
            const mScale = Math.min(usableW / spanX, usableH / spanY);
            const offsetX = MINIMAP_PAD + (usableW - spanX * mScale) / 2;
            const offsetY = MINIMAP_PAD + (usableH - spanY * mScale) / 2;

            minimapBoundsRef.current = { minX, minY, scale: mScale, offsetX, offsetY };
          }

          const b = minimapBoundsRef.current;
          const toMmX = (wx: number) => b.offsetX + (wx - b.minX) * b.scale;
          const toMmY = (wy: number) => b.offsetY + (wy - b.minY) * b.scale;

          // Monochrome hairline edges
          mctx.strokeStyle = isDark
            ? "rgba(226, 232, 240, 0.16)"
            : "rgba(15, 23, 42, 0.14)";
          mctx.lineWidth = 0.8;
          mctx.beginPath();
          for (const e of edges) {
            const s = byId.get(e.source);
            const t = byId.get(e.target);
            if (!s || !t) continue;
            mctx.moveTo(toMmX(s.x), toMmY(s.y));
            mctx.lineTo(toMmX(t.x), toMmY(t.y));
          }
          mctx.stroke();

          // Monochrome node dots
          const baseDotColor = isDark
            ? "rgba(226, 232, 240, 0.52)"
            : "rgba(15, 23, 42, 0.48)";
          const activeDotColor = isDark ? "#f8fafc" : "#0f172a";

          for (const n of simNodes) {
            const isSelected = n.id === selectedRef.current || n.id === hoveredRef.current;
            mctx.beginPath();
            mctx.arc(toMmX(n.x), toMmY(n.y), isSelected ? 3.0 : 2.0, 0, Math.PI * 2);
            mctx.fillStyle = isSelected ? activeDotColor : baseDotColor;
            mctx.fill();
          }

          // Monochrome viewport frame (clamped neatly inside minimap borders)
          const vx = toMmX(viewLeft);
          const vy = toMmY(viewTop);
          const vw = (viewRight - viewLeft) * b.scale;
          const vh = (viewBottom - viewTop) * b.scale;

          mctx.fillStyle = isDark
            ? "rgba(248, 250, 252, 0.08)"
            : "rgba(15, 23, 42, 0.06)";
          mctx.strokeStyle = isDark
            ? "rgba(248, 250, 252, 0.72)"
            : "rgba(15, 23, 42, 0.72)";
          mctx.lineWidth = 1.25;
          mctx.fillRect(vx, vy, vw, vh);
          mctx.strokeRect(vx, vy, vw, vh);
        }
      }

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
      alphaRef.current = Math.max(alphaRef.current, 0.45);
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
      e.currentTarget.style.cursor = "grabbing";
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
      if (Math.abs(e.clientX - drag.startX) > 3 || Math.abs(e.clientY - drag.startY) > 3) {
        drag.moved = true;
      }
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
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
      transformRef.current.x = drag.origTx + dx;
      transformRef.current.y = drag.origTy + dy;
      return;
    }

    const world = screenToWorld(e.clientX, e.clientY);
    const hit = hitTestNode(world.x, world.y);
    const nextHover = hit?.id ?? null;
    if (hoveredRef.current !== nextHover) {
      hoveredRef.current = nextHover;
      e.currentTarget.style.cursor = nextHover ? "pointer" : "grab";
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag.moved) {
      if (drag.mode === "node" && drag.nodeId) {
        onSelectNode(drag.nodeId);
      } else if (drag.mode === "pan") {
        onSelectNode(null);
      }
    }
    dragRef.current = { mode: "none", startX: 0, startY: 0, origTx: 0, origTy: 0, moved: false };
    e.currentTarget.style.cursor = hoveredRef.current ? "pointer" : "grab";
  };

  // Snappy cursor-anchored wheel zoom with zero React re-renders
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const tf = transformRef.current;

    const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
    const factor = Math.exp(-clampedDelta * 0.0024);
    const nextScale = Math.max(0.28, Math.min(3.5, tf.scale * factor));
    const ratio = nextScale / tf.scale;

    // Anchor zoom directly under the mouse pointer
    const cx = e.clientX - rect.left - rect.width / 2;
    const cy = e.clientY - rect.top - rect.height / 2;
    tf.x = cx - (cx - tf.x) * ratio;
    tf.y = cy - (cy - tf.y) * ratio;
    tf.scale = nextScale;
    updateZoomLabel(nextScale);
  };

  // Convert minimap pointer position to world coordinates
  const minimapClientToWorld = (clientX: number, clientY: number) => {
    const mm = minimapRef.current;
    if (!mm) return { x: 0, y: 0 };
    const rect = mm.getBoundingClientRect();
    const b = minimapBoundsRef.current;
    return {
      x: b.minX + (clientX - rect.left - b.offsetX) / b.scale,
      y: b.minY + (clientY - rect.top - b.offsetY) / b.scale,
    };
  };

  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const world = minimapClientToWorld(e.clientX, e.clientY);
    const tf = transformRef.current;
    const container = containerRef.current;
    const w = container?.clientWidth || 800;
    const h = container?.clientHeight || 540;

    const viewCenterX = -tf.x / tf.scale;
    const viewCenterY = -tf.y / tf.scale;
    const halfW = w / 2 / tf.scale;
    const halfH = h / 2 / tf.scale;

    const clickedInsideViewport =
      Math.abs(world.x - viewCenterX) <= halfW && Math.abs(world.y - viewCenterY) <= halfH;

    if (clickedInsideViewport) {
      // Grab the viewport frame cleanly with zero jump!
      minimapDragRef.current = {
        active: true,
        grabOffsetWorldX: world.x - viewCenterX,
        grabOffsetWorldY: world.y - viewCenterY,
      };
    } else {
      // Snap-center immediately to clicked area, then allow smooth drag
      minimapDragRef.current = {
        active: true,
        grabOffsetWorldX: 0,
        grabOffsetWorldY: 0,
      };
      tf.x = -world.x * tf.scale;
      tf.y = -world.y * tf.scale;
    }
  };

  const handleMinimapPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = minimapDragRef.current;
    if (!drag.active) return;
    e.stopPropagation();
    const world = minimapClientToWorld(e.clientX, e.clientY);
    const tf = transformRef.current;
    tf.x = -(world.x - drag.grabOffsetWorldX) * tf.scale;
    tf.y = -(world.y - drag.grabOffsetWorldY) * tf.scale;
  };

  const handleMinimapPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    minimapDragRef.current.active = false;
  };

  const zoomBy = (factor: number) => {
    const tf = transformRef.current;
    const next = Math.max(0.28, Math.min(3.5, tf.scale * factor));
    const ratio = next / tf.scale;
    tf.x *= ratio;
    tf.y *= ratio;
    tf.scale = next;
    updateZoomLabel(next);
  };

  const fitView = () => {
    const simNodes = simNodesRef.current;
    const container = containerRef.current;
    if (!container || simNodes.length === 0) {
      transformRef.current = { x: 0, y: 0, scale: 1 };
      updateZoomLabel(1);
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of simNodes) {
      minX = Math.min(minX, n.x - 45);
      maxX = Math.max(maxX, n.x + 45);
      minY = Math.min(minY, n.y - 45);
      maxY = Math.max(maxY, n.y + 45);
    }
    const spanX = Math.max(200, maxX - minX);
    const spanY = Math.max(160, maxY - minY);
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 540;
    const fitScale = Math.max(0.28, Math.min(1.6, Math.min((w - 80) / spanX, (h - 80) / spanY)));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    transformRef.current = {
      x: -centerX * fitScale,
      y: -centerY * fitScale,
      scale: fitScale,
    };
    updateZoomLabel(fitScale);
  };

  return (
    <div ref={containerRef} className="dot-grid-bg relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={fitView}
        onWheel={handleWheel}
        className="h-full w-full cursor-grab"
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

      {/* Monochrome Minimap + Zoom Controls Stack (Bottom Right) */}
      <div className="absolute right-3 bottom-3 flex flex-col items-end gap-2">
        {showMinimap && (
          <div className="overflow-hidden rounded-md border border-border bg-background/94 shadow-xs backdrop-blur-xs">
            <div className="flex items-center justify-between border-b border-border/70 px-2 py-1 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
              <span>Minimap</span>
              <span ref={zoomLabelRef}>100%</span>
            </div>
            <canvas
              ref={minimapRef}
              width={MINIMAP_W}
              height={MINIMAP_H}
              onPointerDown={handleMinimapPointerDown}
              onPointerMove={handleMinimapPointerMove}
              onPointerUp={handleMinimapPointerUp}
              title="Click or drag viewport box to pan"
              className="block cursor-move"
            />
          </div>
        )}

        <div className="flex items-center gap-1 rounded-md border border-border bg-background/94 p-1 backdrop-blur-xs">
          <Button
            size="icon-sm"
            variant={showMinimap ? "secondary" : "ghost"}
            onClick={() => setShowMinimap((v) => !v)}
            aria-label="Toggle minimap"
            title={showMinimap ? "Hide minimap" : "Show minimap"}
          >
            <MapIcon className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in">
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out">
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={fitView} aria-label="Fit graph to view" title="Fit graph to view (or double-click canvas)">
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
