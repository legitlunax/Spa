import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CompressionModal } from './components/CompressionModal';
import { FormForgeModal } from './components/FormForgeModal';
import { GeometryLabModal } from './components/GeometryLabModal';
import { HudOverlay } from './components/HudOverlay';
import { SpacetimeModal } from './components/SpacetimeModal';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { SoundEngine } from './game/audio';
import {
  calculateScore,
  evaluateSectorProgress,
  findNearMatchesForShape,
  flipBit,
  generateBitfield,
  scanActiveShapes,
} from './game/bitfield';
import {
  generateDynamicFormsField,
  generateStructuredGeometricField,
} from './game/compression';
import { BitformRenderer } from './game/renderer';
import {
  DIMENSIONS,
  FORM_BY_ID,
  FORMS_BY_DIMENSION,
  GEOMETRIC_FORMS,
  getSectorConfig,
  resolveFormDef,
} from './game/shapes';
import type {
  BitPolarity,
  Dimension,
  GameState,
  GeometricFormDef,
  HoverInfo,
  PlayMode,
  RunSnapshot,
  ShapeId,
  ShapeMatch,
  ToolMode,
} from './game/types';

const BEST_SCORE_KEY = 'bitform_best_score_v1';
const TITLE_SHOWCASE_SHAPES: readonly ShapeId[] = [
  'triangle',
  'cube',
  'tesseract',
  'hexeract',
  'hepteract',
];

function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage restriction
  }
}

function parseUrlConfig(): { autostart: boolean; seed: number | null; mode: PlayMode } {
  if (typeof window === 'undefined') {
    return { autostart: false, seed: null, mode: 'sector' };
  }
  const params = new URLSearchParams(window.location.search);
  const autostart = params.get('autostart') === '1';
  const seedRaw = params.get('seed');
  const parsedSeed = seedRaw !== null && seedRaw !== '' ? Number(seedRaw) : NaN;
  const seed = Number.isFinite(parsedSeed) ? Math.floor(parsedSeed) : null;
  const mode: PlayMode = params.get('mode') === 'sandbox' ? 'sandbox' : 'sector';
  return { autostart, seed, mode };
}

function createRandomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff) + 1;
}

function computeBottomInset(): number {
  if (typeof window === 'undefined') return 110;
  return window.innerWidth >= 640 ? 108 : 148;
}

export default function App() {
  const urlConfig = useMemo(() => parseUrlConfig(), []);

  const [gameState, setGameState] = useState<GameState>(() =>
    urlConfig.autostart ? 'playing' : 'title'
  );
  const [playMode, setPlayMode] = useState<PlayMode>(urlConfig.mode);
  const [sectorLevel, setSectorLevel] = useState<number>(1);
  const [activeDimension, setActiveDimension] = useState<Dimension>('2D');
  const [selectedShapes, setSelectedShapes] = useState<ShapeId[]>(() =>
    urlConfig.autostart ? [] : [...TITLE_SHOWCASE_SHAPES]
  );
  const [threshold, setThreshold] = useState<number>(1.0);
  const [polarity, setPolarity] = useState<BitPolarity>(1);
  const [toolMode, setToolMode] = useState<ToolMode>('flip');
  const [showNearHints, setShowNearHints] = useState<boolean>(true);
  const [flipsRemaining, setFlipsRemaining] = useState<number>(
    () => getSectorConfig(1).bitFlipBudget
  );
  const [synthesizedCount, setSynthesizedCount] = useState<number>(0);
  const [zoom, setZoom] = useState<number>(1);
  const [muted, setMuted] = useState<boolean>(false);
  const [bestScore, setBestScore] = useState<number>(() => loadBestScore());
  const [matches, setMatches] = useState<ShapeMatch[]>([]);
  const [customForms, setCustomForms] = useState<GeometricFormDef[]>([]);
  const [forgeOpen, setForgeOpen] = useState<boolean>(false);
  const [compressOpen, setCompressOpen] = useState<boolean>(false);
  const [labOpen, setLabOpen] = useState<boolean>(false);
  const [spacetimeOpen, setSpacetimeOpen] = useState<boolean>(false);
  const [gridVersion, setGridVersion] = useState<number>(0);
  const [countsByShape, setCountsByShape] = useState<Record<string, number>>(() => {
    const empty: Record<string, number> = {};
    for (const f of GEOMETRIC_FORMS) empty[f.id] = 0;
    return empty;
  });
  const [synthesisToast, setSynthesisToast] = useState<{ label: string; color: string } | null>(
    null
  );
  const [snapshot, setSnapshot] = useState<RunSnapshot>({
    score: 0,
    bestScore: 0,
    sectorLevel: 1,
    sectorName: getSectorConfig(1).name,
    totalFormsDrawn: 0,
    synthesizedCount: 0,
    elapsedSeconds: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BitformRenderer | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const coordRef = useRef<HTMLSpanElement | null>(null);
  const gridRef = useRef<Uint8Array>(generateBitfield(urlConfig.seed ?? 202604));
  const sectorStartTimeRef = useRef<number>(performance.now());
  const victoryTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  const customFormsMap = useMemo(() => {
    const map: Record<string, GeometricFormDef> = {};
    for (const f of customForms) map[f.id] = f;
    return map;
  }, [customForms]);

  const allFormsById = useMemo(
    () => ({
      ...FORM_BY_ID,
      ...customFormsMap,
    }),
    [customFormsMap]
  );

  const allFormsList = useMemo(() => [...GEOMETRIC_FORMS, ...customForms], [customForms]);

  const stateRef = useRef({
    gameState,
    playMode,
    sectorLevel,
    activeDimension,
    selectedShapes,
    customForms,
    customFormsMap,
    forgeOpen,
    compressOpen,
    labOpen,
    spacetimeOpen,
    threshold,
    polarity,
    toolMode,
    flipsRemaining,
    synthesizedCount,
    showNearHints,
    bestScore,
    matches,
  });
  stateRef.current = {
    gameState,
    playMode,
    sectorLevel,
    activeDimension,
    selectedShapes,
    customForms,
    customFormsMap,
    forgeOpen,
    compressOpen,
    labOpen,
    spacetimeOpen,
    threshold,
    polarity,
    toolMode,
    flipsRemaining,
    synthesizedCount,
    showNearHints,
    bestScore,
    matches,
  };

  const sector = useMemo(() => getSectorConfig(sectorLevel), [sectorLevel]);
  const score = useMemo(
    () => calculateScore(matches, synthesizedCount, customFormsMap),
    [matches, synthesizedCount, customFormsMap]
  );
  const sectorProgress = useMemo(
    () => evaluateSectorProgress(sector, countsByShape),
    [sector, countsByShape]
  );

  useEffect(() => {
    document.body.dataset.state = gameState;
  }, [gameState]);

  const runScanAndRender = useCallback(
    (
      nextSelected: readonly ShapeId[],
      nextThreshold: number,
      nextPolarity: BitPolarity,
      opts: {
        triggerSweep?: boolean;
        sweepColor?: string;
        showHints?: boolean;
        customMapOverride?: Record<string, GeometricFormDef>;
      } = {}
    ) => {
      const grid = gridRef.current;
      const customMap = opts.customMapOverride ?? stateRef.current.customFormsMap;
      const { matches: found, countsByShape: counts } = scanActiveShapes(grid, nextSelected, {
        threshold: nextThreshold,
        polarity: nextPolarity,
        nonOverlapping: true,
        customForms: customMap,
      });

      const hintsEnabled = opts.showHints ?? stateRef.current.showNearHints;
      const nearHints =
        hintsEnabled && nextSelected.length > 0 && nextThreshold >= 0.99
          ? nextSelected.flatMap((id) => findNearMatchesForShape(grid, id, nextPolarity, 6, customMap))
          : [];

      setMatches(found);
      setCountsByShape(counts);

      rendererRef.current?.setData(grid, found, nearHints, nextPolarity, {
        triggerSweep: opts.triggerSweep,
        sweepColor: opts.sweepColor,
        showNearHints: hintsEnabled,
        customForms: customMap,
      });

      return { found, counts };
    },
    []
  );

  useEffect(() => {
    if (gameState === 'playing' && score > bestScore) {
      setBestScore(score);
      saveBestScore(score);
    }
  }, [gameState, score, bestScore]);

  useEffect(() => {
    if (gameState !== 'playing' || playMode !== 'sector') return;
    if (!sectorProgress.isComplete) return;
    if (victoryTimerRef.current !== null) return;

    const currentScore = calculateScore(matches, synthesizedCount, customFormsMap);
    const nextBest = Math.max(bestScore, currentScore);
    const elapsedSec = (performance.now() - sectorStartTimeRef.current) / 1000;

    victoryTimerRef.current = window.setTimeout(() => {
      victoryTimerRef.current = null;
      soundRef.current?.playSectorClear();
      setSnapshot({
        score: currentScore,
        bestScore: nextBest,
        sectorLevel,
        sectorName: sector.name,
        totalFormsDrawn: sectorProgress.totalFound,
        synthesizedCount,
        elapsedSeconds: elapsedSec,
      });
      document.body.dataset.state = 'gameover';
      setGameState('gameover');
    }, 550);

    return () => {
      if (victoryTimerRef.current !== null) {
        clearTimeout(victoryTimerRef.current);
        victoryTimerRef.current = null;
      }
    };
  }, [
    gameState,
    playMode,
    sectorProgress.isComplete,
    sectorProgress.totalFound,
    matches,
    synthesizedCount,
    bestScore,
    sectorLevel,
    sector.name,
  ]);

  useEffect(() => {
    soundRef.current = new SoundEngine();

    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BitformRenderer(canvas, {
      onHoverChange: (info: HoverInfo) => {
        const el = coordRef.current;
        if (!el) return;
        if (!info.inBounds) {
          el.textContent = 'Hover bitfield to inspect 0/1';
          return;
        }
        const hoverForm = info.matchedShape
          ? resolveFormDef(info.matchedShape, stateRef.current.customFormsMap)
          : undefined;
        const shapeNote = hoverForm ? ` · ${hoverForm.dimension} ${hoverForm.name}` : '';
        el.textContent = `X:${String(info.bitX).padStart(3, '0')} Y:${String(info.bitY).padStart(3, '0')} · BIT ${info.bitValue}${shapeNote}`;
      },
      onZoomChange: (z: number) => {
        setZoom(z);
      },
    });
    rendererRef.current = renderer;

    const initialState: GameState = urlConfig.autostart ? 'playing' : 'title';
    renderer.setGameState(initialState);
    if (initialState === 'playing') {
      renderer.setViewportInsets(54, computeBottomInset());
      runScanAndRender([], 1.0, 1, { triggerSweep: false });
    } else {
      renderer.setViewportInsets(0, 0);
      runScanAndRender(TITLE_SHOWCASE_SHAPES, 1.0, 1, { triggerSweep: true, sweepColor: '#295CE0' });
    }

    const handleWindowResize = () => {
      if (stateRef.current.gameState !== 'title') {
        renderer.setViewportInsets(54, computeBottomInset());
      }
    };
    window.addEventListener('resize', handleWindowResize);

    return () => {
      window.removeEventListener('resize', handleWindowResize);
      renderer.destroy();
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setGameState(gameState);
    if (gameState === 'title') {
      renderer.setViewportInsets(0, 0);
    } else {
      renderer.setViewportInsets(54, computeBottomInset());
    }
  }, [gameState]);

  const showToast = useCallback((label: string, color: string) => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    setSynthesisToast({ label, color });
    toastTimerRef.current = window.setTimeout(() => {
      setSynthesisToast(null);
      toastTimerRef.current = null;
    }, 1700);
  }, []);

  const startGame = useCallback(
    (overrideMode?: PlayMode, nextSectorLevel = 1) => {
      if (victoryTimerRef.current !== null) {
        clearTimeout(victoryTimerRef.current);
        victoryTimerRef.current = null;
      }
      const mode = overrideMode ?? stateRef.current.playMode;
      const cfg = getSectorConfig(nextSectorLevel);

      const seed =
        nextSectorLevel === 1 && urlConfig.seed !== null ? urlConfig.seed : createRandomSeed();
      gridRef.current = generateBitfield(seed);
      setGridVersion((v) => v + 1);

      // Default active dimension to the first required shape's dimension for that sector
      const startDim: Dimension =
        mode === 'sector' && cfg.requiredShapes.length > 0
          ? FORM_BY_ID[cfg.requiredShapes[0]].dimension
          : '2D';

      setPlayMode(mode);
      setSectorLevel(nextSectorLevel);
      setActiveDimension(startDim);
      setSelectedShapes([]);
      setThreshold(cfg.threshold);
      setPolarity(1);
      setFlipsRemaining(cfg.bitFlipBudget);
      setSynthesizedCount(0);
      sectorStartTimeRef.current = performance.now();

      document.body.dataset.state = 'playing';
      setGameState('playing');
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      const renderer = rendererRef.current;
      if (renderer) {
        renderer.setViewportInsets(54, computeBottomInset());
        renderer.setGameState('playing');
        renderer.resetCamera();
      }

      runScanAndRender([], cfg.threshold, 1, { triggerSweep: true, sweepColor: '#181C22' });
      soundRef.current?.playFieldShuffle();
    },
    [runScanAndRender, urlConfig.seed]
  );

  const toggleShape = useCallback(
    (shapeId: ShapeId) => {
      const cur = stateRef.current;
      if (cur.gameState !== 'playing') return;

      const exists = cur.selectedShapes.includes(shapeId);
      const next = exists
        ? cur.selectedShapes.filter((id) => id !== shapeId)
        : [...cur.selectedShapes, shapeId];

      setSelectedShapes(next);
      const form = resolveFormDef(shapeId, cur.customFormsMap);
      const { counts } = runScanAndRender(next, cur.threshold, cur.polarity, {
        triggerSweep: !exists,
        sweepColor: form?.color ?? '#295CE0',
      });
      soundRef.current?.playShapeSelect(shapeId, !exists, counts[shapeId] ?? 0);
    },
    [runScanAndRender]
  );

  const handleCreateCustomForm = useCallback(
    (newForm: GeometricFormDef) => {
      const cur = stateRef.current;
      const nextCustomList = [...cur.customForms, newForm];
      const nextCustomMap: Record<string, GeometricFormDef> = {
        ...cur.customFormsMap,
        [newForm.id]: newForm,
      };
      const nextSelected = cur.selectedShapes.includes(newForm.id)
        ? cur.selectedShapes
        : [...cur.selectedShapes, newForm.id];

      setCustomForms(nextCustomList);
      setActiveDimension('Custom');
      setSelectedShapes(nextSelected);
      setForgeOpen(false);

      const { counts } = runScanAndRender(nextSelected, cur.threshold, cur.polarity, {
        triggerSweep: true,
        sweepColor: newForm.color,
        customMapOverride: nextCustomMap,
      });
      const foundCount = counts[newForm.id] ?? 0;
      soundRef.current?.playShapeSelect(newForm.id, true, foundCount);
      showToast(
        `${newForm.name} added · ${foundCount} ${foundCount === 1 ? 'match' : 'matches'} drawn`,
        newForm.color
      );
    },
    [runScanAndRender, showToast]
  );

  const stepDimension = useCallback((delta: number) => {
    setActiveDimension((prev) => {
      const idx = DIMENSIONS.indexOf(prev);
      const nextIdx = (idx + delta + DIMENSIONS.length) % DIMENSIONS.length;
      return DIMENSIONS[nextIdx];
    });
  }, []);

  const clearShapes = useCallback(() => {
    const cur = stateRef.current;
    if (cur.selectedShapes.length === 0) return;
    setSelectedShapes([]);
    runScanAndRender([], cur.threshold, cur.polarity, { triggerSweep: false });
  }, [runScanAndRender]);

  const changeThreshold = useCallback(
    (nextThreshold: number) => {
      const cur = stateRef.current;
      setThreshold(nextThreshold);
      runScanAndRender(cur.selectedShapes, nextThreshold, cur.polarity, {
        triggerSweep: cur.selectedShapes.length > 0,
        sweepColor: '#295CE0',
      });
    },
    [runScanAndRender]
  );

  const changePolarity = useCallback(
    (nextPolarity: BitPolarity) => {
      const cur = stateRef.current;
      setPolarity(nextPolarity);
      runScanAndRender(cur.selectedShapes, cur.threshold, nextPolarity, {
        triggerSweep: cur.selectedShapes.length > 0,
        sweepColor: '#181C22',
      });
    },
    [runScanAndRender]
  );

  const toggleHints = useCallback(() => {
    const cur = stateRef.current;
    const next = !cur.showNearHints;
    setShowNearHints(next);
    runScanAndRender(cur.selectedShapes, cur.threshold, cur.polarity, {
      triggerSweep: false,
      showHints: next,
    });
  }, [runScanAndRender]);

  const shuffleField = useCallback(() => {
    const cur = stateRef.current;
    gridRef.current = generateBitfield(createRandomSeed());
    setGridVersion((v) => v + 1);
    if (cur.playMode === 'sector') {
      setFlipsRemaining(getSectorConfig(cur.sectorLevel).bitFlipBudget);
    }
    setSynthesizedCount(0);
    runScanAndRender(cur.selectedShapes, cur.threshold, cur.polarity, {
      triggerSweep: true,
      sweepColor: '#295CE0',
    });
    soundRef.current?.playFieldShuffle();
  }, [runScanAndRender]);

  const loadStructuredGeometricField = useCallback(() => {
    const cur = stateRef.current;
    const allAvailable = [...GEOMETRIC_FORMS, ...cur.customForms];
    gridRef.current = generateStructuredGeometricField(createRandomSeed(), allAvailable, 95, 0);
    setGridVersion((v) => v + 1);
    setSynthesizedCount(0);
    runScanAndRender(cur.selectedShapes, cur.threshold, cur.polarity, {
      triggerSweep: true,
      sweepColor: '#128567',
    });
    soundRef.current?.playFieldShuffle();
  }, [runScanAndRender]);

  const loadDynamicFormsField = useCallback(() => {
    const cur = stateRef.current;
    gridRef.current = generateDynamicFormsField(createRandomSeed());
    setGridVersion((v) => v + 1);
    setSynthesizedCount(0);
    runScanAndRender(cur.selectedShapes, cur.threshold, cur.polarity, {
      triggerSweep: true,
      sweepColor: '#7A3EC4',
    });
    soundRef.current?.playFieldShuffle();
  }, [runScanAndRender]);

  const handleProjectBitfield = useCallback(
    (bits: Uint8Array, label: string, accentColor: string) => {
      const cur = stateRef.current;
      const copy = new Uint8Array(bits.length);
      copy.set(bits);
      gridRef.current = copy;
      setGridVersion((v) => v + 1);
      setSynthesizedCount(0);
      runScanAndRender(cur.selectedShapes, cur.threshold, cur.polarity, {
        triggerSweep: true,
        sweepColor: accentColor,
      });
      soundRef.current?.playFieldShuffle();
      showToast(label, accentColor);
    },
    [runScanAndRender, showToast]
  );

  const handlePause = useCallback(() => {
    const cur = stateRef.current;
    if (cur.gameState !== 'playing') return;
    const currentScore = calculateScore(cur.matches, cur.synthesizedCount, cur.customFormsMap);
    const cfg = getSectorConfig(cur.sectorLevel);
    setSnapshot({
      score: currentScore,
      bestScore: Math.max(cur.bestScore, currentScore),
      sectorLevel: cur.sectorLevel,
      sectorName: cfg.name,
      totalFormsDrawn: cur.matches.length,
      synthesizedCount: cur.synthesizedCount,
      elapsedSeconds: (performance.now() - sectorStartTimeRef.current) / 1000,
    });
    document.body.dataset.state = 'paused';
    setGameState('paused');
  }, []);

  const handleResume = useCallback(() => {
    document.body.dataset.state = 'playing';
    setGameState('playing');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  const handleReturnToTitle = useCallback(() => {
    if (victoryTimerRef.current !== null) {
      clearTimeout(victoryTimerRef.current);
      victoryTimerRef.current = null;
    }
    document.body.dataset.state = 'title';
    setGameState('title');
    setSelectedShapes([...TITLE_SHOWCASE_SHAPES]);
    runScanAndRender(TITLE_SHOWCASE_SHAPES, 1.0, 1, {
      triggerSweep: true,
      sweepColor: '#295CE0',
    });
  }, [runScanAndRender]);

  const handleSwitchToSandbox = useCallback(() => {
    setPlayMode('sandbox');
    document.body.dataset.state = 'playing';
    setGameState('playing');
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = soundRef.current ? soundRef.current.toggleMute() : !muted;
    setMuted(nextMuted);
  }, [muted]);

  const handleBitClick = useCallback(
    (bitX: number, bitY: number) => {
      const cur = stateRef.current;
      if (cur.gameState !== 'playing') return;
      if (cur.playMode === 'sector' && cur.flipsRemaining <= 0) {
        showToast('No bit flips left in this sector · Press R for New Bits', '#C77A12');
        return;
      }

      const prevMatchIds = new Set(cur.matches.map((m) => m.id));
      const newVal = flipBit(gridRef.current, bitX, bitY);
      setGridVersion((v) => v + 1);
      if (cur.playMode === 'sector') {
        setFlipsRemaining((f) => Math.max(0, f - 1));
      }

      const { found } = runScanAndRender(cur.selectedShapes, cur.threshold, cur.polarity, {
        triggerSweep: false,
      });

      const newlyFormed = found.filter((m) => !prevMatchIds.has(m.id));
      if (newlyFormed.length > 0) {
        const first = newlyFormed[0];
        const form = resolveFormDef(first.shapeId, cur.customFormsMap);
        const accent = form?.color ?? '#295CE0';
        setSynthesizedCount((c) => c + newlyFormed.length);
        rendererRef.current?.spawnBurst(bitX + 0.5, bitY + 0.5, accent, 20);
        soundRef.current?.playSynthesisChord(first.shapeId);
        showToast(
          `Synthesized ${form ? `${form.dimension} ${form.name}` : first.shapeId} (+120)`,
          accent
        );
      } else {
        rendererRef.current?.spawnBurst(
          bitX + 0.5,
          bitY + 0.5,
          newVal === 1 ? '#181C22' : '#8A8478',
          6
        );
        soundRef.current?.playBitFlip(newVal);
      }
    },
    [runScanAndRender, showToast]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const cur = stateRef.current;
      if (e.repeat || cur.forgeOpen || cur.compressOpen || cur.labOpen || cur.spacetimeOpen) return;

      if (cur.gameState === 'title') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startGame();
        }
        return;
      }

      if (cur.gameState === 'paused') {
        if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
          e.preventDefault();
          handleResume();
        }
        return;
      }

      if (cur.gameState === 'gameover') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startGame('sector', cur.sectorLevel + 1);
        }
        return;
      }

      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        handlePause();
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleToggleMute();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        shuffleField();
        return;
      }
      if (e.key === '[') {
        e.preventDefault();
        stepDimension(-1);
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        stepDimension(1);
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        rendererRef.current?.zoomBy(1.45);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        rendererRef.current?.zoomBy(1 / 1.45);
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        rendererRef.current?.resetCamera();
        return;
      }

      // Hotkeys 1..9 toggle geometric forms inside the currently active dimension
      const dimForms =
        cur.activeDimension === 'Custom'
          ? [...FORMS_BY_DIMENSION.Custom, ...cur.customForms]
          : FORMS_BY_DIMENSION[cur.activeDimension];
      const formMatch = dimForms.find((f) => f.hotkey === e.key);
      if (formMatch) {
        e.preventDefault();
        toggleShape(formMatch.id);
      }
    };

    const clearPointerState = () => {
      dragStateRef.current.active = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', clearPointerState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', clearPointerState);
    };
  }, [
    startGame,
    handlePause,
    handleResume,
    handleToggleMute,
    shuffleField,
    stepDimension,
    toggleShape,
  ]);

  const onCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (stateRef.current.gameState !== 'playing') return;
    if (e.button !== 0 && e.button !== 1) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
  }, []);

  const onCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    renderer.updatePointer(e.clientX, e.clientY, true);

    const drag = dragStateRef.current;
    if (!drag.active || stateRef.current.gameState !== 'playing') return;

    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    const distFromStart = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);

    if (distFromStart > 5) {
      drag.moved = true;
    }

    if (drag.moved && (stateRef.current.toolMode === 'pan' || renderer.getZoom() > 1.05)) {
      renderer.panByPixels(dx, dy);
    }
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
  }, []);

  const onCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const drag = dragStateRef.current;
      dragStateRef.current.active = false;

      if (stateRef.current.gameState !== 'playing') return;
      if (drag.moved) return;

      const renderer = rendererRef.current;
      if (!renderer) return;

      if (stateRef.current.toolMode === 'flip') {
        const cell = renderer.clientToBitCell(e.clientX, e.clientY);
        if (cell) {
          handleBitClick(cell.bitX, cell.bitY);
        }
      }
    },
    [handleBitClick]
  );

  const onCanvasPointerLeave = useCallback(() => {
    rendererRef.current?.updatePointer(-1, -1, false);
  }, []);

  const onCanvasWheel = useCallback((e: React.WheelEvent<HTMLCanvasElement>) => {
    if (stateRef.current.gameState !== 'playing') return;
    const renderer = rendererRef.current;
    const canvas = canvasRef.current;
    if (!renderer || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
    renderer.zoomBy(factor, e.clientX - rect.left, e.clientY - rect.top);
  }, []);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#EFECE4]">
      <canvas
        ref={canvasRef}
        data-testid="bitfield-canvas"
        aria-label="256 by 256 binary bitfield canvas"
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp}
        onPointerLeave={onCanvasPointerLeave}
        onWheel={onCanvasWheel}
        className={`fixed inset-0 w-full h-full block touch-none ${
          gameState === 'playing'
            ? toolMode === 'pan'
              ? 'cursor-grab active:cursor-grabbing'
              : 'cursor-crosshair'
            : 'cursor-default'
        }`}
      />

      {gameState === 'playing' &&
        selectedShapes.length === 0 &&
        !forgeOpen &&
        !compressOpen &&
        !labOpen &&
        !spacetimeOpen && (
        <div className="hidden sm:block fixed left-1/2 bottom-[122px] -translate-x-1/2 z-10 pointer-events-none">
          <div className="bg-[#181C22] text-[#F7F5F0] text-xs font-medium px-3.5 py-2 rounded-md shadow-md whitespace-nowrap">
            Pick a dimension (2D–7D, Mythic, or Custom) and select a form below to scan the 256×256 bits
          </div>
        </div>
      )}

      {gameState === 'playing' && synthesisToast && (
        <div className="fixed left-1/2 top-[66px] -translate-x-1/2 z-20 pointer-events-none">
          <div
            className="px-3.5 py-1.5 rounded-md text-xs font-semibold text-[#F7F5F0] shadow-md whitespace-nowrap"
            style={{ backgroundColor: synthesisToast.color }}
          >
            {synthesisToast.label}
          </div>
        </div>
      )}

      {gameState === 'title' && (
        <TitleScreen
          playMode={playMode}
          onSelectMode={setPlayMode}
          onStart={() => startGame(playMode, 1)}
          bestScore={bestScore}
        />
      )}

      {gameState !== 'title' && (
        <HudOverlay
          playMode={playMode}
          sector={sector}
          sectorProgress={sectorProgress}
          score={score}
          activeDimension={activeDimension}
          selectedShapes={selectedShapes}
          customForms={customForms}
          allFormsById={allFormsById}
          countsByShape={countsByShape}
          threshold={threshold}
          polarity={polarity}
          toolMode={toolMode}
          flipsRemaining={flipsRemaining}
          zoom={zoom}
          muted={muted}
          showNearHints={showNearHints}
          coordRef={coordRef}
          onSelectDimension={setActiveDimension}
          onToggleShape={toggleShape}
          onOpenForge={() => setForgeOpen(true)}
          onOpenCompress={() => setCompressOpen(true)}
          onOpenImageLab={() => setLabOpen(true)}
          onOpenSpacetime={() => setSpacetimeOpen(true)}
          onClearShapes={clearShapes}
          onChangeThreshold={changeThreshold}
          onChangePolarity={changePolarity}
          onChangeToolMode={setToolMode}
          onToggleHints={toggleHints}
          onZoomIn={() => rendererRef.current?.zoomBy(1.5)}
          onZoomOut={() => rendererRef.current?.zoomBy(1 / 1.5)}
          onResetZoom={() => rendererRef.current?.resetCamera()}
          onShuffleField={shuffleField}
          onToggleMute={handleToggleMute}
          onPause={handlePause}
        />
      )}

      <FormForgeModal
        open={forgeOpen}
        grid={gridRef.current}
        threshold={threshold}
        polarity={polarity}
        existingCustomCount={customForms.length}
        onClose={() => setForgeOpen(false)}
        onCreateForm={handleCreateCustomForm}
      />

      <CompressionModal
        open={compressOpen}
        grid={gridRef.current}
        gridVersion={gridVersion}
        allForms={allFormsList}
        selectedShapes={selectedShapes}
        onClose={() => setCompressOpen(false)}
        onLoadDynamicField={loadDynamicFormsField}
        onLoadStructuredField={loadStructuredGeometricField}
        onLoadRandomField={shuffleField}
      />

      <GeometryLabModal
        open={labOpen}
        existingCustomCount={customForms.length}
        onClose={() => setLabOpen(false)}
        onProjectBitfield={handleProjectBitfield}
        onForgeCustomForm={handleCreateCustomForm}
      />

      <SpacetimeModal
        open={spacetimeOpen}
        liveGrid={gridRef.current}
        onClose={() => setSpacetimeOpen(false)}
        onProjectBitfield={handleProjectBitfield}
      />

      <StatusModal
        gameState={gameState}
        playMode={playMode}
        snapshot={snapshot}
        onResume={handleResume}
        onRestart={() => startGame(playMode, sectorLevel)}
        onNextSector={() => startGame('sector', sectorLevel + 1)}
        onSwitchToSandbox={handleSwitchToSandbox}
        onReturnToTitle={handleReturnToTitle}
      />
    </div>
  );
}
