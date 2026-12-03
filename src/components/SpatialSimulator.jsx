import React, { useState, useRef, useCallback, useMemo } from 'react';
import ParameterInput from './ParameterInput';
import KPI from './KPI';
import { calcSpatialTwoRay } from '../calculations/doisRaios';
import './SpatialSimulator.css';

const ENVIRONMENTS = {
  open: {
    label: 'Área aberta / rural',
    min: 2.0,
    max: 2.0,
    value: 2.0,
  },
  los: {
    label: 'Edifício com visada (LOS)',
    min: 1.6,
    max: 1.8,
    value: 1.7,
  },
  warehouse: {
    label: 'Armazém',
    min: 1.8,
    max: 1.8,
    value: 1.8,
  },
  paperFactory: {
    label: 'Fábrica de papel / cereais',
    min: 1.8,
    max: 1.8,
    value: 1.8,
  },
  conference: {
    label: 'Sala de conferência',
    min: 2.09,
    max: 2.09,
    value: 2.09,
  },
  supermarket: {
    label: 'Supermercado',
    min: 2.2,
    max: 2.2,
    value: 2.2,
  },
  factoryNlos: {
    label: 'Fábrica sem visada (NLOS)',
    min: 2.0,
    max: 3.0,
    value: 2.5,
  },
  residential: {
    label: 'Ambiente residencial',
    min: 2.8,
    max: 2.8,
    value: 2.8,
  },
  officeNlos: {
    label: 'Escritório sem visada (NLOS)',
    min: 2.7,
    max: 4.3,
    value: 3.5,
  },
};

const DEFAULT_ANCHORS = [
  { id: 1, label: 'A1', x: 15, y: 15, Gr: 0, hr: 2, customGr: false, customHr: false },
  { id: 2, label: 'A2', x: 85, y: 15, Gr: 0, hr: 2, customGr: false, customHr: false },
  { id: 3, label: 'A3', x: 85, y: 65, Gr: 0, hr: 2, customGr: false, customHr: false },
  { id: 4, label: 'A4', x: 15, y: 65, Gr: 0, hr: 2, customGr: false, customHr: false },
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

  // Drag state: null | { type: 'tracked' } | { type: 'anchor', id: number }
  const [draggingTarget, setDraggingTarget] = useState(null);

  // Sidebar sub-tab: 'source' | 'ground' | 'antennas'
  const [sidebarTab, setSidebarTab] = useState('source');

  // Path-loss exponent n reference mode
  const [nMode, setNMode] = useState('reference');
  const [environment, setEnvironment] = useState('open');
  const selectedEnvironment = ENVIRONMENTS[environment];

  // Simulation result & error
  const [simResult, setSimResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const svgRef = useRef(null);

  const areaWidth = Math.max(1, parseFloat(areaSize.width) || 100);
  const areaHeight = Math.max(1, parseFloat(areaSize.height) || 80);

  // SVG geometry constants
  const vbWidth = 700;
  const vbHeight = 500;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 42;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;

  const clientToMeters = useCallback(
    (clientX, clientY) => {
      const svg = svgRef.current;
      if (!svg) return null;

      const rect = svg.getBoundingClientRect();
      const clickVbX = ((clientX - rect.left) / rect.width) * vbWidth;
      const clickVbY = ((clientY - rect.top) / rect.height) * vbHeight;

      const normX = clamp((clickVbX - padLeft) / plotW, 0, 1);
      const normY = clamp(1 - (clickVbY - padTop) / plotH, 0, 1);

      return {
        x: round2(normX * areaWidth),
        y: round2(normY * areaHeight),
      };
    },
    [areaWidth, areaHeight, plotW, plotH]
  );

  // Update number of anchor nodes
  const handleAnchorCountChange = useCallback(
    (rawCount) => {
      const count = clamp(parseInt(rawCount, 10) || 1, 1, 20);
      setAnchors((prev) => {
        if (count === prev.length) return prev;
        if (count < prev.length) {
          return prev.slice(0, count);
        }
        const next = [...prev];
        const firstAnchor = prev[0] || { Gr: 0, hr: 2 };
        for (let i = prev.length; i < count; i++) {
          const pos = generateDefaultAnchorPos(i, areaWidth, areaHeight);
          next.push({
            id: i + 1,
            label: `A${i + 1}`,
            x: pos.x,
            y: pos.y,
            Gr: firstAnchor.Gr,
            hr: firstAnchor.hr,
            customGr: false,
            customHr: false,
          });
        }
        return next;
      });
      setSimResult(null);
    },
    [areaWidth, areaHeight]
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
          return { ...a, [axis]: round2(clamp(num, 0, max)) };
        })
      );
      setSimResult(null);
    },
    [areaWidth, areaHeight]
  );

  // Update a specific anchor's Gr or hr (A1 propagates to non-customized anchors)
  const handleAnchorPropChange = useCallback((id, prop, rawVal) => {
    const customFlag = prop === 'Gr' ? 'customGr' : 'customHr';
    setAnchors((prev) =>
      prev.map((a) => {
        if (a.id === id) {
          return {
            ...a,
            [prop]: rawVal,
            ...(id !== 1 ? { [customFlag]: true } : {}),
          };
        }
        if (id === 1 && !a[customFlag]) {
          return { ...a, [prop]: rawVal };
        }
        return a;
      })
    );
    setSimResult(null);
  }, []);

  // Update tracked node coordinate
  const handleTrackedCoordChange = useCallback(
    (axis, rawVal) => {
      const num = parseFloat(rawVal);
      if (rawVal === '' || Number.isNaN(num)) {
        setTrackedNode((prev) => ({ ...prev, [axis]: rawVal }));
      } else {
        const max = axis === 'x' ? areaWidth : areaHeight;
        setTrackedNode((prev) => ({
          ...prev,
          [axis]: round2(clamp(num, 0, max)),
        }));
      }
      setSimResult(null);
    },
    [areaWidth, areaHeight]
  );

  // Environment / n handlers
  const handleEnvironmentChange = useCallback(
    (key) => {
      setEnvironment(key);
      onParamChange('n', ENVIRONMENTS[key].value);
      setSimResult(null);
    },
    [onParamChange]
  );

  const handleModeChange = useCallback(
    (mode) => {
      setNMode(mode);
      if (mode === 'reference') {
        onParamChange('n', selectedEnvironment.value);
        setSimResult(null);
      }
    },
    [onParamChange, selectedEnvironment.value]
  );

  const handleReferenceValueChange = useCallback(
    (value) => {
      const n = parseFloat(value);
      if (
        !Number.isNaN(n) &&
        n >= selectedEnvironment.min &&
        n <= selectedEnvironment.max
      ) {
        onParamChange('n', value);
        setSimResult(null);
      }
    },
    [onParamChange, selectedEnvironment.min, selectedEnvironment.max]
  );

  // Fluid drag handlers on SVG
  const startDrag = useCallback((e, target) => {
    e.stopPropagation();
    e.preventDefault();
    if (svgRef.current && svgRef.current.setPointerCapture) {
      try {
        svgRef.current.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    }
    setDraggingTarget(target);
  }, []);

  const handlePointerMove = useCallback(
    (e) => {
      if (!draggingTarget) return;
      const pos = clientToMeters(e.clientX, e.clientY);
      if (!pos) return;

      if (draggingTarget.type === 'tracked') {
        setTrackedNode(pos);
      } else if (draggingTarget.type === 'anchor') {
        setAnchors((prev) =>
          prev.map((a) =>
            a.id === draggingTarget.id ? { ...a, x: pos.x, y: pos.y } : a
          )
        );
      }
      setSimResult(null);
    },
    [draggingTarget, clientToMeters]
  );

  const stopDrag = useCallback((e) => {
    if (!draggingTarget) return;
    if (svgRef.current && svgRef.current.releasePointerCapture) {
      try {
        svgRef.current.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer was not captured
      }
    }
    setDraggingTarget(null);
  }, [draggingTarget]);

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
        const aGr = parseFloat(a.Gr);
        const aHr = parseFloat(a.hr);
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
        if (Number.isNaN(aGr)) {
          setErrorMsg(`Ganho inválido para a antena ${a.label}.`);
          return;
        }
        if (Number.isNaN(aHr) || aHr <= 0) {
          setErrorMsg(`A altura (hr) da antena ${a.label} deve ser positiva.`);
          return;
        }
        validAnchors.push({ ...a, x: ax, y: ay, Gr: aGr, hr: aHr });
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

  const toSvgX = (x) =>
    padLeft + (clamp(parseFloat(x) || 0, 0, areaWidth) / areaWidth) * plotW;
  const toSvgY = (y) =>
    padTop +
    (1 - clamp(parseFloat(y) || 0, 0, areaHeight) / areaHeight) * plotH;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const txSvgX = toSvgX(trackedNode.x);
  const txSvgY = toSvgY(trackedNode.y);

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-tabs spatial-sidebar-tabs">
          <button
            type="button"
            className={`sidebar-tab ${sidebarTab === 'source' ? 'active' : ''}`}
            onClick={() => setSidebarTab('source')}
          >
            Área e Fonte
          </button>
          <button
            type="button"
            className={`sidebar-tab ${sidebarTab === 'ground' ? 'active' : ''}`}
            onClick={() => setSidebarTab('ground')}
          >
            Solo e n
          </button>
          <button
            type="button"
            className={`sidebar-tab ${sidebarTab === 'antennas' ? 'active' : ''}`}
            onClick={() => setSidebarTab('antennas')}
          >
            Antenas
          </button>
        </div>

        <form onSubmit={handleSimulate}>
          {sidebarTab === 'source' && (
            <>
              <p className="section-title">Área Retangular</p>
              <div className="coord-row">
                <div className="coord-field">
                  <label htmlFor="areaWidth">Largura X (m)</label>
                  <input
                    id="areaWidth"
                    type="number"
                    min="1"
                    step="any"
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
                    step="any"
                    value={areaSize.height}
                    onChange={(e) => {
                      setAreaSize((prev) => ({
                        ...prev,
                        height: e.target.value,
                      }));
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
                    step="0.01"
                    value={trackedNode.x}
                    onChange={(e) =>
                      handleTrackedCoordChange('x', e.target.value)
                    }
                  />
                </div>
                <div className="coord-field">
                  <label htmlFor="trackedY">Posição Y (m)</label>
                  <input
                    id="trackedY"
                    type="number"
                    min="0"
                    max={areaHeight}
                    step="0.01"
                    value={trackedNode.y}
                    onChange={(e) =>
                      handleTrackedCoordChange('y', e.target.value)
                    }
                  />
                </div>
              </div>

              <ParameterInput
                id="sp-Pt"
                label="Potência de transmissão (Pt)"
                unit="dBm"
                value={params.Pt}
                onChange={(v) => {
                  onParamChange('Pt', v);
                  setSimResult(null);
                }}
                tooltip="Potência do sinal emitido pela fonte (Tracked Node), em dBm."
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
                tooltip="Ganho da antena transmissora da fonte em relação a uma antena isotrópica."
              />

              <ParameterInput
                id="sp-ht"
                label="Altura da fonte (ht)"
                unit="m"
                value={params.ht}
                onChange={(v) => {
                  onParamChange('ht', v);
                  setSimResult(null);
                }}
                tooltip="Altura da fonte de emissão em relação ao solo."
              />

              <ParameterInput
                id="sp-f"
                label="Frequência de operação (f)"
                unit="Hz"
                value={params.f}
                onChange={(v) => {
                  onParamChange('f', v);
                  setSimResult(null);
                }}
                tooltip="Frequência do sinal emitido pela fonte."
              />
            </>
          )}

          {sidebarTab === 'ground' && (
            <>
              <p className="section-title">Propriedades do Solo</p>
              <ParameterInput
                id="sp-eps"
                label="Permissividade relativa (εr)"
                unit="—"
                value={params.eps}
                onChange={(v) => {
                  onParamChange('eps', v);
                  setSimResult(null);
                }}
                tooltip="Permissividade elétrica relativa do solo."
              />

              <ParameterInput
                id="sp-mu"
                label="Permeabilidade magnética (μr)"
                unit="—"
                value={params.mu}
                onChange={(v) => {
                  onParamChange('mu', v);
                  setSimResult(null);
                }}
                tooltip="Permeabilidade magnética relativa do solo."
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
                tooltip="Condutividade elétrica do solo em Siemens por metro."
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
                tooltip="Desvio padrão da altura das irregularidades do terreno."
              />

              <p className="section-title">Expoente de perda de percurso (n)</p>
              <div className="n-mode-selector">
                <button
                  type="button"
                  className={`n-mode-btn ${nMode === 'reference' ? 'active' : ''}`}
                  onClick={() => handleModeChange('reference')}
                >
                  Referência
                </button>
                <button
                  type="button"
                  className={`n-mode-btn ${nMode === 'custom' ? 'active' : ''}`}
                  onClick={() => handleModeChange('custom')}
                >
                  Personalizado
                </button>
              </div>

              {nMode === 'reference' && (
                <>
                  <label className="propagation-label" htmlFor="sp-environment">
                    Ambiente de propagação
                  </label>
                  <select
                    id="sp-environment"
                    className="propagation-select"
                    value={environment}
                    onChange={(e) => handleEnvironmentChange(e.target.value)}
                  >
                    {Object.entries(ENVIRONMENTS).map(([key, env]) => (
                      <option key={key} value={key}>
                        {env.label}
                      </option>
                    ))}
                  </select>

                  <div className="n-reference-info">
                    {selectedEnvironment.min === selectedEnvironment.max ? (
                      <>
                        <span>Valor de referência</span>
                        <strong>n = {selectedEnvironment.value}</strong>
                      </>
                    ) : (
                      <>
                        <span>Intervalo de referência</span>
                        <strong>
                          {selectedEnvironment.min} ≤ n ≤{' '}
                          {selectedEnvironment.max}
                        </strong>
                        <label
                          className="propagation-label"
                          htmlFor="sp-referenceN"
                        >
                          Escolha o valor de n
                        </label>
                        <input
                          id="sp-referenceN"
                          className="propagation-input"
                          type="number"
                          min={selectedEnvironment.min}
                          max={selectedEnvironment.max}
                          step="0.01"
                          value={params.n}
                          onChange={(e) =>
                            handleReferenceValueChange(e.target.value)
                          }
                        />
                      </>
                    )}
                  </div>
                </>
              )}

              {nMode === 'custom' && (
                <>
                  <label className="propagation-label" htmlFor="sp-customN">
                    Valor personalizado de n
                  </label>
                  <input
                    id="sp-customN"
                    className="propagation-input"
                    type="number"
                    min="0.1"
                    max="10"
                    step="0.01"
                    value={params.n}
                    onChange={(e) => {
                      onParamChange('n', e.target.value);
                      setSimResult(null);
                    }}
                  />
                </>
              )}

              <div className="n-current-value">
                <span>Valor atual de n</span>
                <strong>{Number(params.n).toFixed(2)}</strong>
              </div>
            </>
          )}

          {sidebarTab === 'antennas' && (
            <>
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

              <p className="propagation-hint">
                O ganho (Gr) e a altura (hr) de <strong>A1</strong> são aplicados
                por padrão às demais antenas, mas você pode alterá-los
                individualmente em cada antena.
              </p>

              <div className="anchor-list">
                {anchors.map((anchor) => (
                  <div key={anchor.id} className="anchor-card">
                    <div className="anchor-card-header">
                      <span className="anchor-badge">{anchor.label}</span>
                      {anchor.id === 1 && (
                        <span className="anchor-default-tag">Padrão</span>
                      )}
                    </div>

                    <div className="anchor-fields-grid">
                      <label className="anchor-mini-field">
                        <span>X (m)</span>
                        <input
                          type="number"
                          aria-label={`${anchor.label} X`}
                          min="0"
                          max={areaWidth}
                          step="0.01"
                          value={anchor.x}
                          onChange={(e) =>
                            handleAnchorCoordChange(
                              anchor.id,
                              'x',
                              e.target.value
                            )
                          }
                        />
                      </label>
                      <label className="anchor-mini-field">
                        <span>Y (m)</span>
                        <input
                          type="number"
                          aria-label={`${anchor.label} Y`}
                          min="0"
                          max={areaHeight}
                          step="0.01"
                          value={anchor.y}
                          onChange={(e) =>
                            handleAnchorCoordChange(
                              anchor.id,
                              'y',
                              e.target.value
                            )
                          }
                        />
                      </label>
                      <label className="anchor-mini-field">
                        <span>Gr (dB)</span>
                        <input
                          type="number"
                          aria-label={`${anchor.label} Gr`}
                          step="any"
                          value={anchor.Gr}
                          onChange={(e) =>
                            handleAnchorPropChange(
                              anchor.id,
                              'Gr',
                              e.target.value
                            )
                          }
                        />
                      </label>
                      <label className="anchor-mini-field">
                        <span>hr (m)</span>
                        <input
                          type="number"
                          aria-label={`${anchor.label} hr`}
                          min="0.01"
                          step="any"
                          value={anchor.hr}
                          onChange={(e) =>
                            handleAnchorPropChange(
                              anchor.id,
                              'hr',
                              e.target.value
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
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
          <div className="spatial-canvas-wrap">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${vbWidth} ${vbHeight}`}
              className={`spatial-svg ${draggingTarget ? 'dragging' : ''}`}
              onPointerMove={handlePointerMove}
              onPointerUp={stopDrag}
              onPointerCancel={stopDrag}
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
                const simAnchor = simResult?.anchors.find(
                  (s) => s.id === anchor.id
                );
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
                        {simAnchor.distance.toFixed(2)} m
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Tracked Node (Signal Source) — draggable */}
              <g
                className="spatial-tracked-node draggable-node"
                onPointerDown={(e) => startDrag(e, { type: 'tracked' })}
              >
                <circle cx={txSvgX} cy={txSvgY} r="15" className="tracked-pulse" />
                <circle cx={txSvgX} cy={txSvgY} r="8" className="tracked-dot" />
                <text
                  x={txSvgX}
                  y={txSvgY - 16}
                  textAnchor="middle"
                  className="tracked-label"
                >
                  Fonte ({Number(trackedNode.x).toFixed(2)},{' '}
                  {Number(trackedNode.y).toFixed(2)})
                </text>
              </g>

              {/* Anchor Nodes (Receiver Antennas) — draggable */}
              {anchors.map((anchor) => {
                const ax = toSvgX(anchor.x);
                const ay = toSvgY(anchor.y);
                const simAnchor = simResult?.anchors.find(
                  (s) => s.id === anchor.id
                );
                const isBest =
                  strongestAnchor && strongestAnchor.id === anchor.id;
                const isDragging =
                  draggingTarget?.type === 'anchor' &&
                  draggingTarget.id === anchor.id;

                return (
                  <g
                    key={`node-${anchor.id}`}
                    className="spatial-anchor-node draggable-node"
                    onPointerDown={(e) =>
                      startDrag(e, { type: 'anchor', id: anchor.id })
                    }
                  >
                    <circle
                      cx={ax}
                      cy={ay}
                      r={isDragging ? 13 : 10}
                      className={`anchor-dot ${isBest ? 'best' : ''} ${isDragging ? 'selected' : ''}`}
                    />
                    <text
                      x={ax}
                      y={ay + 3.5}
                      textAnchor="middle"
                      className="anchor-dot-text"
                    >
                      {anchor.label}
                    </text>

                    {simAnchor && (
                      <g transform={`translate(${ax}, ${ay + 22})`}>
                        <rect
                          x="-40"
                          y="-11"
                          width="80"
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
                          {simAnchor.Pr.toFixed(2)} dBm
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <p className="hint">
            Segure e arraste a <strong>Fonte (Tracked Node)</strong> ou qualquer{' '}
            <strong>Antena (A1, A2...)</strong> com o mouse dentro da área
            retangular, ou ajuste as coordenadas na barra lateral.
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
              Posicione a fonte e as antenas e clique em{' '}
              <strong>⚡ Simular</strong> para calcular a potência recebida em
              cada antena.
            </p>
          ) : (
            <div className="results-table-wrap">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Antena</th>
                    <th>Coordenadas (X, Y)</th>
                    <th>Gr / hr</th>
                    <th>Distância Horizontal (d)</th>
                    <th>Potência Recebida (Pr)</th>
                    <th>Fator Multipercurso (|F|²)</th>
                    <th>Reflexão Efetiva (|Γ|)</th>
                  </tr>
                </thead>
                <tbody>
                  {simResult.anchors.map((a) => {
                    const isBest =
                      strongestAnchor && strongestAnchor.id === a.id;
                    return (
                      <tr key={a.id} className={isBest ? 'best-row' : ''}>
                        <td>
                          <strong>{a.label}</strong>
                        </td>
                        <td>
                          ({a.x.toFixed(2)} m, {a.y.toFixed(2)} m)
                        </td>
                        <td>
                          {a.Gr.toFixed(1)} dB / {a.hr.toFixed(2)} m
                        </td>
                        <td>{a.distance.toFixed(2)} m</td>
                        <td className="pr-cell">
                          {Number.isFinite(a.Pr)
                            ? `${a.Pr.toFixed(2)} dBm`
                            : '−∞ dBm'}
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
