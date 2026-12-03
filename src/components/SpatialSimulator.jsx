import React, { useState, useRef, useCallback, useMemo } from 'react';
import ParameterInput from './ParameterInput';
import KPI from './KPI';
import { calcSpatialTwoRay } from '../calculations/doisRaios';
import './SpatialSimulator.css';

const DEFAULT_ANCHORS = [
  { id: 1, label: 'A1', x: 15, y: 15 },
  { id: 2, label: 'A2', x: 85, y: 15 },
  { id: 3, label: 'A3', x: 85, y: 65 },
  { id: 4, label: 'A4', x: 15, y: 65 },
];

const DEFAULT_TRACKED = { x: 50, y: 40 };

function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

/**
 * Generate a default position inside the rectangle for newly added anchors.
 */
function generateDefaultAnchorPos(index, width, height) {
  const angle = (index * 2.39996) % (2 * Math.PI);
  const rx = width * 0.35;
  const ry = height * 0.35;
  return {
    x: round2(clamp(width / 2 + rx * Math.cos(angle), 1, width - 1)),
    y: round2(clamp(height / 2 + ry * Math.sin(angle), 1, height - 1)),
  };
}

export default function SpatialSimulator({
  params,
  onParamChange,
  validateTwoRayParams,
}) {
  // Rectangular area dimensions (meters)
  const [areaSize, setAreaSize] = useState({ width: 100, height: 80 });

  // Anchor nodes & Tracked node
  const [anchors, setAnchors] = useState(DEFAULT_ANCHORS);
  const [trackedNode, setTrackedNode] = useState(DEFAULT_TRACKED);

  // Placement mode: 'tracked' | 'anchor'
  const [placementMode, setPlacementMode] = useState('tracked');
  const [selectedAnchorId, setSelectedAnchorId] = useState(1);

  // Sidebar sub-tab: 'nodes' | 'model'
  const [sidebarTab, setSidebarTab] = useState('nodes');

  // Simulation result & error
  const [simResult, setSimResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const svgRef = useRef(null);

  const areaWidth = Math.max(1, parseFloat(areaSize.width) || 100);
  const areaHeight = Math.max(1, parseFloat(areaSize.height) || 80);

  // Update number of anchor nodes
  const handleAnchorCountChange = useCallback(
    (rawCount) => {
      const count = clamp(parseInt(rawCount, 10) || 1, 1, 20);
      setAnchors((prev) => {
        if (count === prev.length) return prev;
        if (count < prev.length) {
          const sliced = prev.slice(0, count);
          if (!sliced.some((a) => a.id === selectedAnchorId)) {
            setSelectedAnchorId(sliced[0].id);
          }
          return sliced;
        }
        const next = [...prev];
        for (let i = prev.length; i < count; i++) {
          const pos = generateDefaultAnchorPos(i, areaWidth, areaHeight);
          next.push({
            id: i + 1,
            label: `A${i + 1}`,
            x: pos.x,
            y: pos.y,
          });
        }
        return next;
      });
      setSimResult(null);
    },
    [areaWidth, areaHeight, selectedAnchorId]
  );

  // Update a specific anchor's coordinate
  const handleAnchorCoordChange = useCallback(
    (id, axis, rawVal) => {
      const num = parseFloat(rawVal);
      setAnchors((prev) =>
        prev.map((a) => {
          if (a.id !== id) return a;
          if (rawVal === '' || Number.isNaN(num)) {
            return { ...a, [axis]: rawVal };
          }
          const max = axis === 'x' ? areaWidth : areaHeight;
          return { ...a, [axis]: clamp(num, 0, max) };
        })
      );
      setSimResult(null);
    },
    [areaWidth, areaHeight]
  );

  // Update tracked node coordinate
  const handleTrackedCoordChange = useCallback(
    (axis, rawVal) => {
      const num = parseFloat(rawVal);
      if (rawVal === '' || Number.isNaN(num)) {
        setTrackedNode((prev) => ({ ...prev, [axis]: rawVal }));
      } else {
        const max = axis === 'x' ? areaWidth : areaHeight;
        setTrackedNode((prev) => ({ ...prev, [axis]: clamp(num, 0, max) }));
      }
      setSimResult(null);
    },
    [areaWidth, areaHeight]
  );

  // Handle click inside the rectangular SVG area
  const handleAreaClick = useCallback(
    (e) => {
      const svg = svgRef.current;
      if (!svg) return;

      const rect = svg.getBoundingClientRect();
      // SVG inner plot margins (in viewBox units)
      const padLeft = 52;
      const padRight = 24;
      const padTop = 24;
      const padBottom = 42;
      const vbWidth = 700;
      const vbHeight = 500;

      const plotW = vbWidth - padLeft - padRight;
      const plotH = vbHeight - padTop - padBottom;

      const clickVbX = ((e.clientX - rect.left) / rect.width) * vbWidth;
      const clickVbY = ((e.clientY - rect.top) / rect.height) * vbHeight;

      const normX = clamp((clickVbX - padLeft) / plotW, 0, 1);
      const normY = clamp(1 - (clickVbY - padTop) / plotH, 0, 1);

      const xMeters = round2(normX * areaWidth);
      const yMeters = round2(normY * areaHeight);

      if (placementMode === 'tracked') {
        setTrackedNode({ x: xMeters, y: yMeters });
      } else {
        setAnchors((prev) =>
          prev.map((a) =>
            a.id === selectedAnchorId ? { ...a, x: xMeters, y: yMeters } : a
          )
        );
      }
      setSimResult(null);
    },
    [areaWidth, areaHeight, placementMode, selectedAnchorId]
  );

  // Run Two-Ray simulation for all anchor nodes
  const handleSimulate = useCallback(
    (e) => {
      if (e) e.preventDefault();
      setErrorMsg('');

      const w = parseFloat(areaSize.width);
      const h = parseFloat(areaSize.height);
      if (Number.isNaN(w) || w <= 0 || Number.isNaN(h) || h <= 0) {
        setErrorMsg('As dimensões da área retangular devem ser positivas.');
        return;
      }

      const tx = parseFloat(trackedNode.x);
      const ty = parseFloat(trackedNode.y);
      if (
        Number.isNaN(tx) ||
        Number.isNaN(ty) ||
        tx < 0 ||
        tx > w ||
        ty < 0 ||
        ty > h
      ) {
        setErrorMsg(
          'As coordenadas da fonte (Tracked Node) devem estar dentro da área.'
        );
        return;
      }

      const validAnchors = [];
      for (const a of anchors) {
        const ax = parseFloat(a.x);
        const ay = parseFloat(a.y);
        if (
          Number.isNaN(ax) ||
          Number.isNaN(ay) ||
          ax < 0 ||
          ax > w ||
          ay < 0 ||
          ay > h
        ) {
          setErrorMsg(
            `As coordenadas da antena ${a.label} devem estar dentro da área.`
          );
          return;
        }
        validAnchors.push({ ...a, x: ax, y: ay });
      }

      const modelError = validateTwoRayParams();
      if (modelError) {
        setErrorMsg(modelError);
        return;
      }

      const numParams = {
        Pt: parseFloat(params.Pt),
        Gt: parseFloat(params.Gt),
        Gr: parseFloat(params.Gr),
        ht: parseFloat(params.ht),
        hr: parseFloat(params.hr),
        f: parseFloat(params.f),
        eps: parseFloat(params.eps),
        mu: parseFloat(params.mu),
        sigma: parseFloat(params.sigma),
        s: parseFloat(params.s),
        n: parseFloat(params.n),
      };

      try {
        const result = calcSpatialTwoRay(
          numParams,
          { x: tx, y: ty },
          validAnchors
        );
        setSimResult(result);
      } catch (err) {
        setErrorMsg(`Erro na simulação: ${err.message}`);
      }
    },
    [areaSize, trackedNode, anchors, params, validateTwoRayParams]
  );

  // Best anchor KPI
  const strongestAnchor = useMemo(() => {
    if (!simResult || !simResult.anchors.length) return null;
    return simResult.anchors.reduce((best, curr) =>
      curr.Pr > best.Pr ? curr : best
    );
  }, [simResult]);

  // SVG geometry helpers
  const vbWidth = 700;
  const vbHeight = 500;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 42;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;

  const toSvgX = (x) => padLeft + (clamp(parseFloat(x) || 0, 0, areaWidth) / areaWidth) * plotW;
  const toSvgY = (y) => padTop + (1 - clamp(parseFloat(y) || 0, 0, areaHeight) / areaHeight) * plotH;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const txSvgX = toSvgX(trackedNode.x);
  const txSvgY = toSvgY(trackedNode.y);

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-tabs">
          <button
            type="button"
            className={`sidebar-tab ${sidebarTab === 'nodes' ? 'active' : ''}`}
            onClick={() => setSidebarTab('nodes')}
          >
            Área e Nós
          </button>
          <button
            type="button"
            className={`sidebar-tab ${sidebarTab === 'model' ? 'active' : ''}`}
            onClick={() => setSidebarTab('model')}
          >
            Modelo 2 Raios
          </button>
        </div>

        <form onSubmit={handleSimulate}>
          {sidebarTab === 'nodes' && (
            <>
              <p className="section-title">Área Retangular</p>
              <div className="coord-row">
                <div className="coord-field">
                  <label htmlFor="areaWidth">Largura X (m)</label>
                  <input
                    id="areaWidth"
                    type="number"
                    min="1"
                    step="1"
                    value={areaSize.width}
                    onChange={(e) => {
                      setAreaSize((prev) => ({ ...prev, width: e.target.value }));
                      setSimResult(null);
                    }}
                  />
                </div>
                <div className="coord-field">
                  <label htmlFor="areaHeight">Comprimento Y (m)</label>
                  <input
                    id="areaHeight"
                    type="number"
                    min="1"
                    step="1"
                    value={areaSize.height}
                    onChange={(e) => {
                      setAreaSize((prev) => ({ ...prev, height: e.target.value }));
                      setSimResult(null);
                    }}
                  />
                </div>
              </div>

              <p className="section-title">Fonte de Sinal (Tracked Node)</p>
              <div className="coord-row">
                <div className="coord-field">
                  <label htmlFor="trackedX">Posição X (m)</label>
                  <input
                    id="trackedX"
                    type="number"
                    min="0"
                    max={areaWidth}
                    step="0.1"
                    value={trackedNode.x}
                    onChange={(e) => handleTrackedCoordChange('x', e.target.value)}
                  />
                </div>
                <div className="coord-field">
                  <label htmlFor="trackedY">Posição Y (m)</label>
                  <input
                    id="trackedY"
                    type="number"
                    min="0"
                    max={areaHeight}
                    step="0.1"
                    value={trackedNode.y}
                    onChange={(e) => handleTrackedCoordChange('y', e.target.value)}
                  />
                </div>
              </div>

              <p className="section-title">Antenas Receptoras (Anchor Nodes)</p>
              <div className="anchor-count-row">
                <label htmlFor="anchorCount">Número de antenas:</label>
                <input
                  id="anchorCount"
                  type="number"
                  min="1"
                  max="20"
                  step="1"
                  value={anchors.length}
                  onChange={(e) => handleAnchorCountChange(e.target.value)}
                />
              </div>

              <div className="anchor-list">
                {anchors.map((anchor) => {
                  const isSelected =
                    placementMode === 'anchor' && selectedAnchorId === anchor.id;
                  return (
                    <div
                      key={anchor.id}
                      className={`anchor-item ${isSelected ? 'selected' : ''}`}
                    >
                      <button
                        type="button"
                        className="anchor-badge"
                        title={`Selecionar ${anchor.label} para posicionar no clique`}
                        onClick={() => {
                          setPlacementMode('anchor');
                          setSelectedAnchorId(anchor.id);
                        }}
                      >
                        {anchor.label}
                      </button>
                      <input
                        type="number"
                        aria-label={`${anchor.label} X`}
                        min="0"
                        max={areaWidth}
                        step="0.1"
                        value={anchor.x}
                        onChange={(e) =>
                          handleAnchorCoordChange(anchor.id, 'x', e.target.value)
                        }
                      />
                      <input
                        type="number"
                        aria-label={`${anchor.label} Y`}
                        min="0"
                        max={areaHeight}
                        step="0.1"
                        value={anchor.y}
                        onChange={(e) =>
                          handleAnchorCoordChange(anchor.id, 'y', e.target.value)
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {sidebarTab === 'model' && (
            <>
              <p className="section-title">Parâmetros do Modelo de Dois Raios</p>
              <ParameterInput
                id="sp-Pt"
                label="Potência de transmissão (Pt)"
                unit="dBm"
                value={params.Pt}
                onChange={(v) => {
                  onParamChange('Pt', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-Gt"
                label="Ganho do transmissor (Gt)"
                unit="dB"
                value={params.Gt}
                onChange={(v) => {
                  onParamChange('Gt', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-Gr"
                label="Ganho do receptor (Gr)"
                unit="dB"
                value={params.Gr}
                onChange={(v) => {
                  onParamChange('Gr', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-ht"
                label="Altura do transmissor (ht)"
                unit="m"
                value={params.ht}
                onChange={(v) => {
                  onParamChange('ht', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-hr"
                label="Altura do receptor (hr)"
                unit="m"
                value={params.hr}
                onChange={(v) => {
                  onParamChange('hr', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-f"
                label="Frequência (f)"
                unit="Hz"
                value={params.f}
                onChange={(v) => {
                  onParamChange('f', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-eps"
                label="Permissividade relativa (εr)"
                unit="—"
                value={params.eps}
                onChange={(v) => {
                  onParamChange('eps', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-sigma"
                label="Condutividade elétrica (σ)"
                unit="S/m"
                value={params.sigma}
                onChange={(v) => {
                  onParamChange('sigma', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-s"
                label="Rugosidade do terreno (s)"
                unit="m"
                value={params.s}
                onChange={(v) => {
                  onParamChange('s', v);
                  setSimResult(null);
                }}
              />
              <ParameterInput
                id="sp-n"
                label="Expoente de perda (n)"
                unit="—"
                value={params.n}
                onChange={(v) => {
                  onParamChange('n', v);
                  setSimResult(null);
                }}
              />
            </>
          )}

          <button className="calc-btn" type="submit">
            ⚡ Simular
          </button>

          {errorMsg && <div className="error-msg">{errorMsg}</div>}
        </form>
      </aside>

      <main className="main">
        {/* KPI Summary */}
        <div className="info-strip">
          <KPI
            label="Comprimento de onda (λ)"
            value={simResult ? simResult.lambda.toExponential(3) : '—'}
            sub="metros"
            tooltip="Calculado pelo modelo de dois raios como c / f."
          />
          <KPI
            label="Distância de transição (Rb)"
            value={simResult ? simResult.breakpoint.toFixed(1) : '—'}
            sub="metros"
            tooltip="Breakpoint do modelo de dois raios: Rb = 4·ht·hr / λ."
          />
          <KPI
            label="Antenas simuladas"
            value={anchors.length}
            sub="anchor nodes"
            tooltip="Quantidade de antenas receptoras posicionadas na área retangular."
          />
          <KPI
            label="Maior potência recebida"
            value={strongestAnchor ? `${strongestAnchor.Pr.toFixed(2)}` : '—'}
            sub={strongestAnchor ? `dBm (${strongestAnchor.label})` : 'dBm'}
            tooltip="Antena receptora que recebeu o sinal mais forte após a simulação."
          />
        </div>

        {/* Interactive Rectangular Area */}
        <div className="spatial-card">
          <div className="spatial-toolbar">
            <div className="mode-toggle">
              <button
                type="button"
                className={`mode-btn ${placementMode === 'tracked' ? 'active tracked' : ''}`}
                onClick={() => setPlacementMode('tracked')}
              >
                🎯 Posicionar Fonte (Tracked Node)
              </button>
              <button
                type="button"
                className={`mode-btn ${placementMode === 'anchor' ? 'active anchor' : ''}`}
                onClick={() => setPlacementMode('anchor')}
              >
                📡 Posicionar Antena (Anchor)
              </button>
            </div>

            {placementMode === 'anchor' && (
              <div className="anchor-selector">
                <label htmlFor="activeAnchorSelect">Antena ativa:</label>
                <select
                  id="activeAnchorSelect"
                  value={selectedAnchorId}
                  onChange={(e) => setSelectedAnchorId(Number(e.target.value))}
                >
                  {anchors.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} ({Number(a.x).toFixed(1)} m, {Number(a.y).toFixed(1)} m)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="spatial-canvas-wrap">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${vbWidth} ${vbHeight}`}
              className="spatial-svg"
              onClick={handleAreaClick}
            >
              {/* Plot background */}
              <rect
                x={padLeft}
                y={padTop}
                width={plotW}
                height={plotH}
                className="spatial-rect-bg"
              />

              {/* Grid lines & axis ticks */}
              {gridTicks.map((t) => {
                const gx = padLeft + t * plotW;
                const gy = padTop + (1 - t) * plotH;
                const xVal = (t * areaWidth).toFixed(0);
                const yVal = (t * areaHeight).toFixed(0);
                return (
                  <g key={t}>
                    <line
                      x1={gx}
                      y1={padTop}
                      x2={gx}
                      y2={padTop + plotH}
                      className="spatial-grid-line"
                    />
                    <text
                      x={gx}
                      y={padTop + plotH + 18}
                      textAnchor="middle"
                      className="spatial-axis-text"
                    >
                      {xVal} m
                    </text>

                    <line
                      x1={padLeft}
                      y1={gy}
                      x2={padLeft + plotW}
                      y2={gy}
                      className="spatial-grid-line"
                    />
                    <text
                      x={padLeft - 8}
                      y={gy + 4}
                      textAnchor="end"
                      className="spatial-axis-text"
                    >
                      {yVal} m
                    </text>
                  </g>
                );
              })}

              {/* Rectangular border */}
              <rect
                x={padLeft}
                y={padTop}
                width={plotW}
                height={plotH}
                className="spatial-rect-border"
              />

              {/* Signal links from Tracked Node to Anchor Nodes */}
              {anchors.map((anchor) => {
                const ax = toSvgX(anchor.x);
                const ay = toSvgY(anchor.y);
                const simAnchor = simResult?.anchors.find((s) => s.id === anchor.id);
                const midX = (txSvgX + ax) / 2;
                const midY = (txSvgY + ay) / 2;

                return (
                  <g key={`link-${anchor.id}`}>
                    <line
                      x1={txSvgX}
                      y1={txSvgY}
                      x2={ax}
                      y2={ay}
                      className={`spatial-link ${simAnchor ? 'simulated' : ''}`}
                    />
                    {simAnchor && (
                      <text
                        x={midX}
                        y={midY - 6}
                        textAnchor="middle"
                        className="spatial-link-label"
                      >
                        {simAnchor.distance.toFixed(1)} m
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Tracked Node (Signal Source) */}
              <g className="spatial-tracked-node">
                <circle cx={txSvgX} cy={txSvgY} r="14" className="tracked-pulse" />
                <circle cx={txSvgX} cy={txSvgY} r="7" className="tracked-dot" />
                <text
                  x={txSvgX}
                  y={txSvgY - 14}
                  textAnchor="middle"
                  className="tracked-label"
                >
                  Fonte ({Number(trackedNode.x).toFixed(1)}, {Number(trackedNode.y).toFixed(1)})
                </text>
              </g>

              {/* Anchor Nodes (Receiver Antennas) */}
              {anchors.map((anchor) => {
                const ax = toSvgX(anchor.x);
                const ay = toSvgY(anchor.y);
                const simAnchor = simResult?.anchors.find((s) => s.id === anchor.id);
                const isBest = strongestAnchor && strongestAnchor.id === anchor.id;
                const isSelected =
                  placementMode === 'anchor' && selectedAnchorId === anchor.id;

                return (
                  <g
                    key={`node-${anchor.id}`}
                    className="spatial-anchor-node"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPlacementMode('anchor');
                      setSelectedAnchorId(anchor.id);
                    }}
                  >
                    <circle
                      cx={ax}
                      cy={ay}
                      r={isSelected ? 12 : 9}
                      className={`anchor-dot ${isBest ? 'best' : ''} ${isSelected ? 'selected' : ''}`}
                    />
                    <text
                      x={ax}
                      y={ay + 4}
                      textAnchor="middle"
                      className="anchor-dot-text"
                    >
                      {anchor.label}
                    </text>

                    {simAnchor && (
                      <g transform={`translate(${ax}, ${ay + 22})`}>
                        <rect
                          x="-38"
                          y="-11"
                          width="76"
                          height="18"
                          rx="5"
                          className={`anchor-pr-pill ${isBest ? 'best' : ''}`}
                        />
                        <text
                          x="0"
                          y="2"
                          textAnchor="middle"
                          className="anchor-pr-text"
                        >
                          {simAnchor.Pr.toFixed(1)} dBm
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <p className="hint">
            Clique na área retangular para posicionar a{' '}
            <strong>{placementMode === 'tracked' ? 'Fonte (Tracked Node)' : `Antena ${anchors.find((a) => a.id === selectedAnchorId)?.label ?? ''}`}</strong>{' '}
            ou edite as coordenadas na barra lateral.
          </p>
        </div>

        {/* Simulation Results Table */}
        <div className="spatial-results-card">
          <div className="results-header">
            <h3>Resultados por Antena Receptora (Modelo de Dois Raios)</h3>
            {simResult && (
              <span className="results-badge">Simulação atualizada</span>
            )}
          </div>

          {!simResult ? (
            <p className="results-empty">
              Posicione a fonte e as antenas e clique em <strong>⚡ Simular</strong> para calcular a potência recebida em cada antena.
            </p>
          ) : (
            <div className="results-table-wrap">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Antena</th>
                    <th>Coordenadas (X, Y)</th>
                    <th>Distância Horizontal (d)</th>
                    <th>Potência Recebida (Pr)</th>
                    <th>Fator Multipercurso (|F|²)</th>
                    <th>Reflexão Efetiva (|Γ|)</th>
                  </tr>
                </thead>
                <tbody>
                  {simResult.anchors.map((a) => {
                    const isBest = strongestAnchor && strongestAnchor.id === a.id;
                    return (
                      <tr key={a.id} className={isBest ? 'best-row' : ''}>
                        <td>
                          <strong>{a.label}</strong>
                        </td>
                        <td>
                          ({a.x.toFixed(2)} m, {a.y.toFixed(2)} m)
                        </td>
                        <td>{a.distance.toFixed(2)} m</td>
                        <td className="pr-cell">
                          {Number.isFinite(a.Pr) ? `${a.Pr.toFixed(2)} dBm` : '−∞ dBm'}
                        </td>
                        <td>{a.F.toFixed(4)}</td>
                        <td>{a.Gamma.toFixed(4)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
