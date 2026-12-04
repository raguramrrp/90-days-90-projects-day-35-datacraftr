import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Crosshair,
  Eye,
  EyeOff,
  Hand,
  Hexagon,
  Layers,
  Maximize2,
  MousePointer2,
  Plus,
  Redo2,
  Save,
  Square,
  Tag,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch, fileStreamUrl } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { DatasetFile, ImageAnnotation, Label, Project } from '../types/api';

type ToolType = 'select' | 'bbox' | 'polygon' | 'mask' | 'point' | 'pan';

interface LocalAnnotation {
  uid: string;
  dbId?: number;
  label_id: number | null;
  label_name: string;
  tool_type: 'bbox' | 'polygon' | 'point' | 'classification' | 'mask';
  geometry_json: Record<string, any>;
  color: string;
  attributes: Array<{ key: string; value: string }>;
  visible: boolean;
  is_ai_generated?: boolean;
  confidence?: number | null;
}

function toLocal(a: ImageAnnotation): LocalAnnotation {
  return {
    uid: `db-${a.id}`,
    dbId: a.id,
    label_id: a.label_id ?? null,
    label_name: a.label_name || 'Unlabeled',
    tool_type: a.tool_type,
    geometry_json: a.geometry_json || {},
    color: a.color || '#28C7E8',
    attributes: (a.attributes || []).map((at) => ({ key: at.key, value: at.value })),
    visible: true,
    is_ai_generated: a.is_ai_generated,
    confidence: a.confidence,
  };
}

export const ImageAnnotationPage: React.FC = () => {
  const { activeProjectId, setActiveProjectId, activeFileId, setActiveFileId, showToast } = useWorkspaceStore();

  const [projects, setProjects] = useState<Project[]>([]);
  const [files, setFiles] = useState<DatasetFile[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<number | null>(null);
  const [tool, setTool] = useState<ToolType>('bbox');

  const [anns, setAnns] = useState<LocalAnnotation[]>([]);
  const [deletedDbIds, setDeletedDbIds] = useState<number[]>([]);
  const [undoStack, setUndoStack] = useState<LocalAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<LocalAnnotation[][]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Canvas transform state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [imgSize, setImgSize] = useState({ w: 800, h: 500 });

  // Interactive drawing / dragging states
  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [polyPoints, setPolyPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [dragMode, setDragMode] = useState<
    | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | { kind: 'move'; uid: string; startX: number; startY: number; origGeom: Record<string, any> }
    | { kind: 'resize'; uid: string; corner: 'nw' | 'ne' | 'sw' | 'se'; origGeom: Record<string, any> }
    | null
  >(null);

  // Attribute editor
  const [attrKey, setAttrKey] = useState('');
  const [attrVal, setAttrVal] = useState('');

  useEffect(() => {
    apiFetch<Project[]>('/projects')
      .then((list) => {
        setProjects(list);
        const visionTypes = new Set(['Object Detection', 'Computer Vision', 'Image Classification', 'Semantic Segmentation']);
        const currentIsVision = list.some((p) => p.id === activeProjectId && visionTypes.has(p.project_type));
        if ((!activeProjectId || !currentIsVision) && list.length > 0) {
          const preferred = list.find((p) => visionTypes.has(p.project_type) && p.total_files > 0) || list.find((p) => visionTypes.has(p.project_type)) || list[0];
          setActiveProjectId(preferred.id);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!activeProjectId) {
      setFiles([]);
      setLabels([]);
      return;
    }
    Promise.all([
      apiFetch<DatasetFile[]>(`/projects/${activeProjectId}/files?modality=image`),
      apiFetch<Label[]>(`/projects/${activeProjectId}/labels`),
    ])
      .then(([flist, llist]) => {
        setFiles(flist);
        setLabels(llist);
        if (llist.length > 0 && !llist.some((l) => l.id === selectedLabelId)) {
          setSelectedLabelId(llist[0].id);
        }
        if (flist.length > 0) {
          if (!activeFileId || !flist.some((f) => f.id === activeFileId)) {
            setActiveFileId(flist[0].id);
          }
        } else {
          setActiveFileId(null);
        }
      })
      .catch(() => {});
  }, [activeProjectId]);

  const currentFile = useMemo(() => files.find((f) => f.id === activeFileId) || null, [files, activeFileId]);
  const currentIndex = useMemo(() => files.findIndex((f) => f.id === activeFileId), [files, activeFileId]);

  const loadFileAnnotations = useCallback(async (fid: number) => {
    try {
      const list = await apiFetch<ImageAnnotation[]>(`/annotations/image/file/${fid}`);
      setAnns(list.map(toLocal));
      setDeletedDbIds([]);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedUid(null);
      setDirty(false);
      setPolyPoints([]);
    } catch {
      setAnns([]);
    }
  }, []);

  useEffect(() => {
    if (currentFile) {
      setImgSize({ w: currentFile.width || 800, h: currentFile.height || 500 });
      loadFileAnnotations(currentFile.id);
    } else {
      setAnns([]);
    }
  }, [currentFile?.id]);

  const pushHistory = (nextAnns: LocalAnnotation[]) => {
    setUndoStack((prev) => [...prev.slice(-29), anns]);
    setRedoStack([]);
    setAnns(nextAnns);
    setDirty(true);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, anns]);
    setAnns(prev);
    setDirty(true);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, anns]);
    setAnns(next);
    setDirty(true);
  };

  const handleSave = async () => {
    if (!currentFile) return;
    setSaving(true);
    try {
      for (const dbId of deletedDbIds) {
        await apiFetch(`/annotations/image/${dbId}`, { method: 'DELETE' });
      }
      const updatedList: LocalAnnotation[] = [];
      for (const a of anns) {
        if (a.dbId) {
          const saved = await apiFetch<ImageAnnotation>(`/annotations/image/${a.dbId}`, {
            method: 'PATCH',
            body: JSON.stringify({
              label_id: a.label_id,
              geometry_json: a.geometry_json,
              color: a.color,
              attributes: a.attributes,
            }),
          });
          updatedList.push(toLocal(saved));
        } else {
          const saved = await apiFetch<ImageAnnotation>('/annotations/image', {
            method: 'POST',
            body: JSON.stringify({
              file_id: currentFile.id,
              label_id: a.label_id,
              tool_type: a.tool_type,
              geometry_json: a.geometry_json,
              color: a.color,
              attributes: a.attributes,
            }),
          });
          updatedList.push(toLocal(saved));
        }
      }
      setAnns(updatedList);
      setDeletedDbIds([]);
      setDirty(false);
      showToast('success', `Saved ${updatedList.length} annotation(s) for ${currentFile.filename}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSelected = useCallback(() => {
    if (!selectedUid) return;
    const target = anns.find((a) => a.uid === selectedUid);
    if (target?.dbId) {
      setDeletedDbIds((prev) => [...prev, target.dbId!]);
    }
    pushHistory(anns.filter((a) => a.uid !== selectedUid));
    setSelectedUid(null);
  }, [selectedUid, anns]);

  const handleFitScreen = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelected();
      } else if (e.key.toLowerCase() === 'b') {
        setTool('bbox');
      } else if (e.key.toLowerCase() === 'p') {
        setTool('polygon');
      } else if (e.key.toLowerCase() === 'm') {
        setTool('mask');
      } else if (e.key.toLowerCase() === 'k') {
        setTool('point');
      } else if (e.key.toLowerCase() === 'v') {
        setTool('select');
      } else if (e.key === '=' || e.key === '+') {
        setZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.25, +(z - 0.2).toFixed(2)));
      } else if (e.key === '0') {
        handleFitScreen();
      } else if (e.key === 'ArrowRight' && currentIndex >= 0 && currentIndex < files.length - 1) {
        setActiveFileId(files[currentIndex + 1].id);
      } else if (e.key === 'ArrowLeft' && currentIndex > 0) {
        setActiveFileId(files[currentIndex - 1].id);
      } else if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (labels[idx]) setSelectedLabelId(labels[idx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const activeLabel = labels.find((l) => l.id === selectedLabelId) || labels[0] || null;

  const clientToNorm = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    return {
      x: Math.max(0, Math.min(1, nx)),
      y: Math.max(0, Math.min(1, ny)),
    };
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!currentFile) return;
    if (tool === 'pan' || e.button === 1) {
      setDragMode({ kind: 'pan', startX: e.clientX, startY: e.clientY, origPanX: pan.x, origPanY: pan.y });
      return;
    }

    const pt = clientToNorm(e.clientX, e.clientY);

    if (tool === 'bbox') {
      setDrawStart(pt);
      setDraftBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
    } else if (tool === 'point') {
      const uid = `new-${Date.now()}`;
      const newAnn: LocalAnnotation = {
        uid,
        label_id: activeLabel?.id ?? null,
        label_name: activeLabel?.name ?? 'Point',
        tool_type: 'point',
        geometry_json: { x: +pt.x.toFixed(4), y: +pt.y.toFixed(4) },
        color: activeLabel?.color ?? '#28C7E8',
        attributes: [],
        visible: true,
      };
      pushHistory([...anns, newAnn]);
      setSelectedUid(uid);
    } else if (tool === 'polygon' || tool === 'mask') {
      setPolyPoints((prev) => [...prev, pt]);
    } else if (tool === 'select') {
      setSelectedUid(null);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragMode?.kind === 'pan') {
      setPan({
        x: dragMode.origPanX + (e.clientX - dragMode.startX),
        y: dragMode.origPanY + (e.clientY - dragMode.startY),
      });
      return;
    }

    const pt = clientToNorm(e.clientX, e.clientY);

    if (tool === 'bbox' && drawStart) {
      const x = Math.min(drawStart.x, pt.x);
      const y = Math.min(drawStart.y, pt.y);
      const w = Math.abs(pt.x - drawStart.x);
      const h = Math.abs(pt.y - drawStart.y);
      setDraftBox({ x, y, w, h });
      return;
    }

    if (dragMode?.kind === 'move') {
      const dx = pt.x - dragMode.startX;
      const dy = pt.y - dragMode.startY;
      const g = dragMode.origGeom;
      setAnns((prev) =>
        prev.map((a) => {
          if (a.uid !== dragMode.uid) return a;
          if (a.tool_type === 'bbox') {
            const nx = Math.max(0, Math.min(1 - g.width, g.x + dx));
            const ny = Math.max(0, Math.min(1 - g.height, g.y + dy));
            return { ...a, geometry_json: { ...g, x: +nx.toFixed(4), y: +ny.toFixed(4) } };
          }
          if (a.tool_type === 'point') {
            return {
              ...a,
              geometry_json: {
                x: +Math.max(0, Math.min(1, g.x + dx)).toFixed(4),
                y: +Math.max(0, Math.min(1, g.y + dy)).toFixed(4),
              },
            };
          }
          return a;
        }),
      );
      setDirty(true);
    } else if (dragMode?.kind === 'resize') {
      const g = dragMode.origGeom;
      let x1 = g.x;
      let y1 = g.y;
      let x2 = g.x + g.width;
      let y2 = g.y + g.height;
      if (dragMode.corner.includes('w')) x1 = Math.min(x2 - 0.01, pt.x);
      if (dragMode.corner.includes('e')) x2 = Math.max(x1 + 0.01, pt.x);
      if (dragMode.corner.includes('n')) y1 = Math.min(y2 - 0.01, pt.y);
      if (dragMode.corner.includes('s')) y2 = Math.max(y1 + 0.01, pt.y);
      setAnns((prev) =>
        prev.map((a) =>
          a.uid === dragMode.uid
            ? {
                ...a,
                geometry_json: {
                  x: +x1.toFixed(4),
                  y: +y1.toFixed(4),
                  width: +(x2 - x1).toFixed(4),
                  height: +(y2 - y1).toFixed(4),
                },
              }
            : a,
        ),
      );
      setDirty(true);
    }
  };

  const handleCanvasMouseUp = () => {
    if (dragMode && (dragMode.kind === 'move' || dragMode.kind === 'resize')) {
      setUndoStack((prev) => [...prev.slice(-29), anns]);
    }
    setDragMode(null);

    if (tool === 'bbox' && drawStart && draftBox) {
      if (draftBox.w >= 0.01 && draftBox.h >= 0.01) {
        const uid = `new-${Date.now()}`;
        const newAnn: LocalAnnotation = {
          uid,
          label_id: activeLabel?.id ?? null,
          label_name: activeLabel?.name ?? 'Object',
          tool_type: 'bbox',
          geometry_json: {
            x: +draftBox.x.toFixed(4),
            y: +draftBox.y.toFixed(4),
            width: +draftBox.w.toFixed(4),
            height: +draftBox.h.toFixed(4),
          },
          color: activeLabel?.color ?? '#28C7E8',
          attributes: [],
          visible: true,
        };
        pushHistory([...anns, newAnn]);
        setSelectedUid(uid);
      }
      setDrawStart(null);
      setDraftBox(null);
    }
  };

  const finishPolygon = () => {
    if (polyPoints.length < 3) {
      showToast('info', 'Polygon/Mask needs at least 3 vertices.');
      return;
    }
    const uid = `new-${Date.now()}`;
    const ttype = tool === 'mask' ? 'mask' : 'polygon';
    const newAnn: LocalAnnotation = {
      uid,
      label_id: activeLabel?.id ?? null,
      label_name: activeLabel?.name ?? (ttype === 'mask' ? 'Mask' : 'Polygon'),
      tool_type: ttype,
      geometry_json: {
        points: polyPoints.map((p) => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4) })),
      },
      color: activeLabel?.color ?? '#7955F5',
      attributes: [],
      visible: true,
    };
    pushHistory([...anns, newAnn]);
    setSelectedUid(uid);
    setPolyPoints([]);
  };

  const handleImageClassify = () => {
    if (!activeLabel) {
      showToast('error', 'Define or select a label class first.');
      return;
    }
    const uid = `new-${Date.now()}`;
    const newAnn: LocalAnnotation = {
      uid,
      label_id: activeLabel.id,
      label_name: activeLabel.name,
      tool_type: 'classification',
      geometry_json: { whole_image: true },
      color: activeLabel.color,
      attributes: [],
      visible: true,
    };
    pushHistory([...anns, newAnn]);
    setSelectedUid(uid);
  };

  const handleRunAI = async () => {
    if (!activeProjectId || !currentFile) return;
    try {
      const res = await apiFetch<{ status: string; message: string; suggestions_created: number }>(
        `/projects/${activeProjectId}/ai/suggest`,
        {
          method: 'POST',
          body: JSON.stringify({ file_ids: [currentFile.id], task_mode: 'object_detection' }),
        },
      );
      showToast(res.status === 'model_unavailable' ? 'info' : 'success', res.message);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'AI request failed.');
    }
  };

  const selectedAnn = anns.find((a) => a.uid === selectedUid) || null;

  return (
    <div className="space-y-4">
      {/* Top Workspace Bar */}
      <div className="glass-panel rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={activeProjectId ?? ''}
            onChange={(e) => setActiveProjectId(Number(e.target.value) || null)}
            className="glass-input rounded-xl px-3 py-1.5 text-xs"
          >
            <option value="">Select Project...</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={currentIndex <= 0}
              onClick={() => currentIndex > 0 && setActiveFileId(files[currentIndex - 1].id)}
              className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] hover:text-white disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs text-[#F4F6FF] px-2">
              {currentFile ? `${currentFile.filename} (${currentIndex + 1}/${files.length})` : 'No image selected'}
            </span>
            <button
              type="button"
              disabled={currentIndex < 0 || currentIndex >= files.length - 1}
              onClick={() => currentIndex < files.length - 1 && setActiveFileId(files[currentIndex + 1].id)}
              className="p-1.5 rounded-lg glass-tile text-[#A6B0CA] hover:text-white disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            className="p-2 rounded-xl glass-tile text-[#A6B0CA] hover:text-white disabled:opacity-40"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Y)"
            className="p-2 rounded-xl glass-tile text-[#A6B0CA] hover:text-white disabled:opacity-40"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
            className="p-2 rounded-xl glass-tile text-[#A6B0CA] hover:text-white"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs text-[#A6B0CA] w-11 text-center">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
            className="p-2 rounded-xl glass-tile text-[#A6B0CA] hover:text-white"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleFitScreen}
            title="Fit to screen (0)"
            className="p-2 rounded-xl glass-tile text-[#A6B0CA] hover:text-white"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRunAI}
            disabled={!currentFile}
            className="px-3 py-2 rounded-xl glass-tile text-xs font-semibold text-[#28C7E8] hover:border-[#28C7E8]/50 flex items-center gap-1.5 disabled:opacity-40"
          >
            <Cpu className="w-3.5 h-3.5" /> AI Suggest
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!currentFile || saving}
            className="px-4 py-2 rounded-xl btn-primary-gradient text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : dirty ? 'Save*' : 'Save'}
          </button>
        </div>
      </div>

      {/* Main Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Tool Rail */}
        <div className="lg:col-span-1 glass-panel rounded-2xl p-2 flex lg:flex-col items-center gap-2 justify-center lg:justify-start">
          {[
            { id: 'select' as const, icon: MousePointer2, title: 'Select / Move / Resize (V)' },
            { id: 'bbox' as const, icon: Square, title: 'Bounding Box (B)' },
            { id: 'polygon' as const, icon: Hexagon, title: 'Polygon (P)' },
            { id: 'mask' as const, icon: Layers, title: 'Segmentation Mask (M)' },
            { id: 'point' as const, icon: Crosshair, title: 'Point / Keypoint (K)' },
            { id: 'pan' as const, icon: Hand, title: 'Pan Canvas' },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                onClick={() => setTool(item.id)}
                className={`p-2.5 rounded-xl transition ${
                  tool === item.id ? 'nav-pill-active text-white' : 'text-[#A6B0CA] hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
          <button
            type="button"
            title="Classify Whole Image (C)"
            onClick={handleImageClassify}
            className="p-2.5 rounded-xl text-[#20D6B0] hover:bg-[#20D6B0]/15"
          >
            <Tag className="w-4 h-4" />
          </button>
        </div>

        {/* Central Interactive Canvas */}
        <div className="lg:col-span-8 glass-panel rounded-2xl p-3 flex flex-col">
          {(tool === 'polygon' || tool === 'mask') && polyPoints.length > 0 && (
            <div className="mb-2 px-3 py-1.5 rounded-xl glass-tile flex items-center justify-between text-xs">
              <span>{polyPoints.length} vertices placed. Click Finish to save shape.</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPolyPoints([])} className="text-rose-300">
                  Cancel
                </button>
                <button type="button" onClick={finishPolygon} className="text-[#28D69A] font-semibold">
                  Finish Shape
                </button>
              </div>
            </div>
          )}

          <div
            ref={containerRef}
            className="relative flex-1 min-h-[430px] rounded-xl bg-[#050914] border border-white/10 overflow-hidden flex items-center justify-center select-none"
          >
            {!currentFile ? (
              <div className="text-center text-xs text-[#A6B0CA] p-6">
                No image files in this project yet. Import images in Import Dataset to start annotating.
              </div>
            ) : (
              <div
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                  aspectRatio: `${imgSize.w} / ${imgSize.h}`,
                }}
                className="relative max-w-full max-h-[500px] w-full"
              >
                <img
                  src={fileStreamUrl(currentFile.id)}
                  alt={currentFile.filename}
                  draggable={false}
                  onLoad={(e) => {
                    const el = e.currentTarget;
                    if (el.naturalWidth && el.naturalHeight) {
                      setImgSize({ w: el.naturalWidth, h: el.naturalHeight });
                    }
                  }}
                  className="w-full h-full object-contain pointer-events-none block"
                />

                <svg
                  ref={svgRef}
                  viewBox="0 0 1 1"
                  preserveAspectRatio="none"
                  onMouseDown={handleCanvasMouseDown}
                  onMouseMove={handleCanvasMouseMove}
                  onMouseUp={handleCanvasMouseUp}
                  onDoubleClick={() => {
                    if ((tool === 'polygon' || tool === 'mask') && polyPoints.length >= 3) finishPolygon();
                  }}
                  className={`absolute inset-0 w-full h-full ${
                    tool === 'pan' ? 'cursor-grab' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
                  }`}
                >
                  {anns
                    .filter((a) => a.visible)
                    .map((a) => {
                      const isSel = a.uid === selectedUid;
                      if (a.tool_type === 'bbox') {
                        const { x = 0, y = 0, width = 0, height = 0 } = a.geometry_json;
                        return (
                          <g key={a.uid}>
                            <rect
                              x={x}
                              y={y}
                              width={width}
                              height={height}
                              fill={a.color}
                              fillOpacity={isSel ? 0.24 : 0.12}
                              stroke={a.color}
                              strokeWidth={isSel ? 0.006 : 0.0035}
                              onMouseDown={(ev) => {
                                if (tool !== 'select') return;
                                ev.stopPropagation();
                                setSelectedUid(a.uid);
                                const pt = clientToNorm(ev.clientX, ev.clientY);
                                setDragMode({
                                  kind: 'move',
                                  uid: a.uid,
                                  startX: pt.x,
                                  startY: pt.y,
                                  origGeom: { ...a.geometry_json },
                                });
                              }}
                            />
                            <text x={x + 0.005} y={Math.max(0.025, y - 0.006)} fill={a.color} fontSize="0.024" fontWeight="700">
                              {a.label_name}
                              {a.confidence != null ? ` ${(a.confidence * 100).toFixed(0)}%` : ''}
                            </text>
                            {isSel &&
                              tool === 'select' &&
                              ([
                                ['nw', x, y],
                                ['ne', x + width, y],
                                ['sw', x, y + height],
                                ['se', x + width, y + height],
                              ] as const).map(([corner, cx, cy]) => (
                                <circle
                                  key={corner}
                                  cx={cx}
                                  cy={cy}
                                  r={0.011}
                                  fill="#FFFFFF"
                                  stroke={a.color}
                                  strokeWidth={0.003}
                                  className="cursor-nwse-resize"
                                  onMouseDown={(ev) => {
                                    ev.stopPropagation();
                                    setDragMode({
                                      kind: 'resize',
                                      uid: a.uid,
                                      corner,
                                      origGeom: { ...a.geometry_json },
                                    });
                                  }}
                                />
                              ))}
                          </g>
                        );
                      }

                      if ((a.tool_type === 'polygon' || a.tool_type === 'mask') && Array.isArray(a.geometry_json.points)) {
                        const ptsStr = a.geometry_json.points.map((p: any) => `${p.x},${p.y}`).join(' ');
                        return (
                          <polygon
                            key={a.uid}
                            points={ptsStr}
                            fill={a.color}
                            fillOpacity={a.tool_type === 'mask' ? 0.38 : 0.18}
                            stroke={a.color}
                            strokeWidth={isSel ? 0.006 : 0.0035}
                            onMouseDown={(ev) => {
                              if (tool !== 'select') return;
                              ev.stopPropagation();
                              setSelectedUid(a.uid);
                            }}
                          />
                        );
                      }

                      if (a.tool_type === 'point') {
                        const { x = 0.5, y = 0.5 } = a.geometry_json;
                        return (
                          <g
                            key={a.uid}
                            onMouseDown={(ev) => {
                              if (tool !== 'select') return;
                              ev.stopPropagation();
                              setSelectedUid(a.uid);
                              const pt = clientToNorm(ev.clientX, ev.clientY);
                              setDragMode({
                                kind: 'move',
                                uid: a.uid,
                                startX: pt.x,
                                startY: pt.y,
                                origGeom: { ...a.geometry_json },
                              });
                            }}
                          >
                            <circle cx={x} cy={y} r={0.012} fill={a.color} stroke="#FFFFFF" strokeWidth={0.003} />
                            <text x={x + 0.015} y={y} fill={a.color} fontSize="0.022" fontWeight="700">
                              {a.label_name}
                            </text>
                          </g>
                        );
                      }

                      return null;
                    })}

                  {/* Active draft bounding box */}
                  {draftBox && (
                    <rect
                      x={draftBox.x}
                      y={draftBox.y}
                      width={draftBox.w}
                      height={draftBox.h}
                      fill={activeLabel?.color || '#28C7E8'}
                      fillOpacity={0.18}
                      stroke={activeLabel?.color || '#28C7E8'}
                      strokeWidth={0.004}
                      strokeDasharray="0.01 0.008"
                    />
                  )}

                  {/* Active draft polygon */}
                  {polyPoints.length > 0 && (
                    <polyline
                      points={polyPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="none"
                      stroke={activeLabel?.color || '#7955F5'}
                      strokeWidth={0.004}
                    />
                  )}
                </svg>
              </div>
            )}
          </div>

          {/* Thumbnail Strip */}
          {files.length > 0 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {files.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFileId(f.id)}
                  className={`relative w-16 h-12 rounded-lg overflow-hidden shrink-0 border-2 transition ${
                    f.id === currentFile?.id ? 'border-[#28C7E8]' : 'border-white/10 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={fileStreamUrl(f.id, true)} alt={f.filename} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Inspector: Labels, Annotations & Attributes */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-4 space-y-4">
          <div>
            <h3 className="text-xs font-bold text-[#F4F6FF] mb-2">Active Class Label</h3>
            <div className="flex flex-wrap gap-1.5">
              {labels.length === 0 ? (
                <span className="text-[11px] text-[#A6B0CA]">Add labels in Projects first.</span>
              ) : (
                labels.map((lbl, idx) => (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => setSelectedLabelId(lbl.id)}
                    className={`px-2.5 py-1 rounded-full text-xs flex items-center gap-1.5 border transition ${
                      selectedLabelId === lbl.id
                        ? 'border-white text-white bg-white/15'
                        : 'border-white/15 text-[#A6B0CA] hover:text-white'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: lbl.color }} />
                    <span>{lbl.name}</span>
                    <span className="text-[10px] opacity-60">{idx + 1}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="border-t border-white/10 pt-3">
            <h3 className="text-xs font-bold text-[#F4F6FF] mb-2">Annotations ({anns.length})</h3>
            <div className="space-y-1.5 max-h-52 overflow-y-auto">
              {anns.length === 0 ? (
                <p className="text-[11px] text-[#A6B0CA]">Draw on the canvas to create annotations.</p>
              ) : (
                anns.map((a) => (
                  <div
                    key={a.uid}
                    onClick={() => setSelectedUid(a.uid)}
                    className={`p-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer border ${
                      a.uid === selectedUid ? 'border-[#28C7E8] bg-[#28C7E8]/10' : 'border-white/10 glass-tile'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: a.color }} />
                      <div className="truncate">
                        <div className="font-semibold text-[#F4F6FF] truncate">{a.label_name}</div>
                        <div className="text-[10px] text-[#A6B0CA]">{a.tool_type}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() =>
                          setAnns((prev) =>
                            prev.map((item) => (item.uid === a.uid ? { ...item, visible: !item.visible } : item)),
                          )
                        }
                        className="p-1 text-[#A6B0CA] hover:text-white"
                      >
                        {a.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (a.dbId) setDeletedDbIds((d) => [...d, a.dbId!]);
                          pushHistory(anns.filter((item) => item.uid !== a.uid));
                        }}
                        className="p-1 text-rose-300 hover:text-rose-200"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {selectedAnn && (
            <div className="border-t border-white/10 pt-3 space-y-2.5">
              <h3 className="text-xs font-bold text-[#F4F6FF]">Edit Selected</h3>
              <div className="flex items-center gap-2">
                <select
                  value={selectedAnn.label_id ?? ''}
                  onChange={(e) => {
                    const lid = Number(e.target.value) || null;
                    const lbl = labels.find((l) => l.id === lid);
                    pushHistory(
                      anns.map((item) =>
                        item.uid === selectedAnn.uid
                          ? {
                              ...item,
                              label_id: lid,
                              label_name: lbl?.name || item.label_name,
                              color: lbl?.color || item.color,
                            }
                          : item,
                      ),
                    );
                  }}
                  className="flex-1 glass-input rounded-lg px-2 py-1.5 text-xs"
                >
                  {labels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <input
                  type="color"
                  value={selectedAnn.color}
                  onChange={(e) =>
                    pushHistory(
                      anns.map((item) => (item.uid === selectedAnn.uid ? { ...item, color: e.target.value } : item)),
                    )
                  }
                  className="w-8 h-8 rounded-lg bg-transparent border border-white/20 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] text-[#A6B0CA]">Attributes</div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={attrKey}
                    onChange={(e) => setAttrKey(e.target.value)}
                    placeholder="Key"
                    className="w-1/2 glass-input rounded-lg px-2 py-1 text-[11px]"
                  />
                  <input
                    type="text"
                    value={attrVal}
                    onChange={(e) => setAttrVal(e.target.value)}
                    placeholder="Value"
                    className="w-1/2 glass-input rounded-lg px-2 py-1 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!attrKey.trim() || !attrVal.trim()) return;
                      pushHistory(
                        anns.map((item) =>
                          item.uid === selectedAnn.uid
                            ? { ...item, attributes: [...item.attributes, { key: attrKey.trim(), value: attrVal.trim() }] }
                            : item,
                        ),
                      );
                      setAttrKey('');
                      setAttrVal('');
                    }}
                    className="px-2 rounded-lg glass-tile text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {selectedAnn.attributes.map((at, idx) => (
                  <div key={idx} className="flex items-center justify-between px-2 py-1 rounded-lg bg-white/5 text-[11px]">
                    <span>
                      {at.key}: <strong>{at.value}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        pushHistory(
                          anns.map((item) =>
                            item.uid === selectedAnn.uid
                              ? { ...item, attributes: item.attributes.filter((_, i) => i !== idx) }
                              : item,
                          ),
                        )
                      }
                      className="text-rose-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
