import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ComponentType } from 'react';
import { Engine, ZOOM_LEVELS, type EngineSnapshot } from './core/engine';
import { buildWorld } from './world';
import { WORLD_BOUNDS } from './world/constants';
import type { LightingMood, WeatherMood } from './world/materials';
import { Navigator } from './ui/Navigator';
import {
  IconClose,
  IconCloud,
  IconDistrict,
  IconFog,
  IconFullscreen,
  IconMenu,
  IconMute,
  IconPin,
  IconRain,
  IconRegion,
  IconReset,
  IconSound,
  IconSun,
  IconZoomIn,
  IconZoomOut,
} from './ui/icons';

/* ------------------------------------------------------------------ */

function useEngineSnapshot(engine: Engine | null): EngineSnapshot | null {
  const subscribe = useCallback(
    (fn: () => void) => (engine ? engine.subscribe(fn) : () => undefined),
    [engine],
  );
  const getSnapshot = useCallback(() => engine?.getSnapshot() ?? null, [engine]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/* ------------------------------------------------------------------ */

const LIGHTING_MENU: { id: LightingMood; label: string }[] = [
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'golden', label: 'Golden Hour' },
];

const WEATHER_MENU: { id: WeatherMood; label: string; icon: ComponentType<{ size?: number }> }[] = [
  { id: 'clear', label: 'Clear', icon: IconSun },
  { id: 'overcast', label: 'Overcast', icon: IconCloud },
  { id: 'rain', label: 'Rain', icon: IconRain },
  { id: 'fog', label: 'Fog', icon: IconFog },
];

/* ------------------------------------------------------------------ */

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const [ready, setReady] = useState(false);
  const [worldMs, setWorldMs] = useState(0);
  const [menu, setMenu] = useState<'none' | 'light' | 'weather' | 'sound' | 'places'>('none');

  const snap = useEngineSnapshot(engineRef.current);

  /* ---- build the world and start the engine ---- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { world, elapsed } = buildWorld();
    setWorldMs(Math.round(elapsed));
    const engine = new Engine(canvas, world);
    engineRef.current = engine;
    // a small hook so the world can be inspected from the console
    (window as unknown as { __amsterdam?: unknown }).__amsterdam = { engine, world };
    engine.applyUrlState(window.location.search);
    engine.start();
    // give the first frame a moment before the curtain lifts
    const params = new URLSearchParams(window.location.search);
    const skipIntro = params.get('intro') === '0';
    const t = window.setTimeout(() => {
      setReady(true);
      if (!skipIntro) engine.startIntro();
    }, 260);
    return () => {
      window.clearTimeout(t);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  /* ---- close menus on outside click / escape ---- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu('none');
        engineRef.current?.clearLandmark();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const engine = engineRef.current;

  const toggleFullscreen = useCallback(() => {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().catch(() => undefined);
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  const bounds = useMemo(
    () => ({ minX: WORLD_BOUNDS.minX, minY: WORLD_BOUNDS.minY, maxX: WORLD_BOUNDS.maxX, maxY: WORLD_BOUNDS.maxY }),
    [],
  );

  return (
    <div className="stage">
      <canvas ref={canvasRef} />

      <div className="grain" />

      {/* ---------- title ---------- */}
      <header className="titleblock">
        <h1>AMSTERDAM</h1>
        <div className="rule" />
        <h2>1665 — THE DUTCH GOLDEN AGE</h2>
        <p>An illustrated journey through the Dutch Republic.</p>
      </header>

      {/* ---------- toolbar ---------- */}
      <div className="toolbar">
        <div className="group panel">
          <button
            className={`iconbtn ${menu === 'light' ? 'on' : ''}`}
            onClick={() => setMenu(menu === 'light' ? 'none' : 'light')}
            title="Lighting"
            aria-label="Lighting"
          >
            <IconSun />
            <span className="label">Light</span>
          </button>
          <button
            className={`iconbtn ${menu === 'weather' ? 'on' : ''}`}
            onClick={() => setMenu(menu === 'weather' ? 'none' : 'weather')}
            title="Weather"
            aria-label="Weather"
          >
            <IconCloud />
            <span className="label">Weather</span>
          </button>
          <button
            className={`iconbtn ${snap?.soundOn ? 'on' : ''}`}
            onClick={() => {
              setMenu(menu === 'sound' ? 'none' : 'sound');
              void engine?.toggleSound();
            }}
            title="Sound"
            aria-label="Sound"
          >
            {snap?.soundOn ? <IconSound /> : <IconMute />}
            <span className="label">Sound</span>
          </button>
          <button className="iconbtn" onClick={toggleFullscreen} title="Fullscreen" aria-label="Fullscreen">
            <IconFullscreen />
          </button>
        </div>

        {menu === 'light' && snap && (
          <div className="menu panel">
            <div className="menuhead">Hour of the day</div>
            {LIGHTING_MENU.map((m) => (
              <button
                key={m.id}
                className={snap.lighting === m.id ? 'active' : ''}
                onClick={() => {
                  engine?.setLighting(m.id);
                  setMenu('none');
                }}
              >
                <span>{m.label}</span>
                {snap.lighting === m.id && <span className="tick">●</span>}
              </button>
            ))}
          </div>
        )}

        {menu === 'weather' && snap && (
          <div className="menu panel">
            <div className="menuhead">Condition of the sky</div>
            {WEATHER_MENU.map((m) => {
              const Ic = m.icon;
              return (
                <button
                  key={m.id}
                  className={snap.weather === m.id ? 'active' : ''}
                  onClick={() => {
                    engine?.setWeather(m.id);
                    setMenu('none');
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Ic size={13} /> {m.label}
                  </span>
                  {snap.weather === m.id && <span className="tick">●</span>}
                </button>
              );
            })}
          </div>
        )}

        {menu === 'sound' && snap && (
          <div className="menu panel">
            <div className="menuhead">Soundscape</div>
            <div className="volume">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(snap.volume * 100)}
                onChange={(e) => engine?.setVolume(Number(e.target.value) / 100)}
                aria-label="Volume"
              />
              <span style={{ fontSize: 10, color: 'var(--ink-faint)' }}>
                {Math.round(snap.volume * 100)}%
              </span>
            </div>
            <hr />
            <button
              className={!snap.soundOn ? 'active' : ''}
              onClick={() => {
                void engine?.toggleSound();
                setMenu('none');
              }}
            >
              <span>{snap.soundOn ? 'Mute ambience' : 'Enable ambience'}</span>
              {!snap.soundOn && <span className="tick">○</span>}
            </button>
          </div>
        )}
      </div>

      {/* ---------- landmark panel ---------- */}
      {snap?.landmark && (
        <aside className="infopanel panel" role="dialog" aria-label={snap.landmark.title}>
          <button className="close" onClick={() => engine?.clearLandmark()} aria-label="Close">
            <IconClose size={14} />
          </button>
          <div className="band">
            <h3>{snap.landmark.title}</h3>
            <div className="loc">{snap.landmark.location}</div>
          </div>
          <div className="body">
            <p>{snap.landmark.description}</p>
            <p className="detail">{snap.landmark.details}</p>
          </div>
        </aside>
      )}

      {/* ---------- places drawer ---------- */}
      {menu === 'places' && snap && (
        <nav className="drawer panel" aria-label="Districts">
          <div className="menuhead">Districts of the world</div>
          {snap.districts.map((d) => (
            <button
              key={d.id}
              className={snap.districtId === d.id ? 'active' : ''}
              onClick={() => {
                engine?.focusDistrict(d.id);
                setMenu('none');
              }}
            >
              {d.name}
              <span className="sub">{d.subtitle}</span>
            </button>
          ))}
        </nav>
      )}

      {/* ---------- bottom bar ---------- */}
      <div className="bottombar">
        <div className="zoomgroup panel">
          <button
            className="iconbtn"
            onClick={() => engine?.zoomIn()}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <IconZoomIn />
          </button>
          <button
            className="iconbtn"
            onClick={() => engine?.zoomOut()}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <IconZoomOut />
          </button>
          <div className="zoomlevels" role="group" aria-label="Detail level">
            {ZOOM_LEVELS.map((l) => (
              <button
                key={l.id}
                className={`pip ${snap?.zoomLevel === l.id ? 'on' : ''}`}
                title={l.label}
                aria-label={l.label}
                onClick={() => {
                  const d = snap?.districts.find((x) => x.id === snap.districtId);
                  engine?.moveTo(d?.x ?? 0, d?.y ?? 0, l.zoom);
                }}
              />
            ))}
          </div>
          <span className="sep" />
          <button
            className="iconbtn wide"
            onClick={() => engine?.resetView()}
            title="Whole world"
            aria-label="Whole world"
          >
            <IconReset />
            <span className="label">World</span>
          </button>
          <button
            className="iconbtn wide"
            onClick={() => engine?.regionalView()}
            title="Regional view"
            aria-label="Regional view"
          >
            <IconRegion />
            <span className="label">Region</span>
          </button>
          <button
            className="iconbtn wide"
            onClick={() => engine?.districtView()}
            title="District view"
            aria-label="District view"
          >
            <IconDistrict />
            <span className="label">District</span>
          </button>
          <span className="sep" />
          <button
            className={`iconbtn ${menu === 'places' ? 'on' : ''}`}
            onClick={() => setMenu(menu === 'places' ? 'none' : 'places')}
            title="Places"
            aria-label="Places"
          >
            {menu === 'places' ? <IconClose /> : <IconMenu />}
            <span className="label">Places</span>
          </button>
        </div>

        {snap && (
          <div className="districtplate panel">
            <div className="name">{snap.districtName}</div>
            {snap.districtSubtitle && <div className="sub">{snap.districtSubtitle}</div>}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
          {snap && (
            <Navigator
              engine={engine!}
              bounds={bounds}
              districts={snap.districts}
              camera={engine?.camera ?? { fx: 0, fy: 0, zoom: 1 }}
              width={snap.canvasWidth}
              height={snap.canvasHeight}
            />
          )}
        </div>
      </div>

      {/* ---------- hover label ---------- */}
      {snap?.hoverLandmark && !snap.landmark && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: 118,
            transform: 'translateX(-50%)',
            pointerEvents: 'none',
            zIndex: 3,
          }}
        >
          <div className="hint panel">
            <IconPin size={12} /> <b>{snap.hoverLandmark.title}</b> — click to read
          </div>
        </div>
      )}

      {/* ---------- intro ---------- */}
      {snap?.introActive && (
        <div className="intro">
          <div className="scrim" />
          <div className="caption" key={snap.introPhase}>
            <div className="phase">{snap.introPhaseName}</div>
            <div className="line">{snap.introPhaseCaption}</div>
          </div>
          <div className="track">
            <i style={{ width: `${Math.round(snap.introProgress * 100)}%` }} />
          </div>
          <button className="skip" onClick={() => engine?.skipIntro()}>
            Skip
          </button>
        </div>
      )}

      {/* ---------- loader ---------- */}
      <div className={`loader ${ready ? 'done' : ''}`}>
        <div className="mark">AMSTERDAM</div>
        <div className="bar">
          <i />
        </div>
        <div className="note">{ready ? `World built in ${worldMs} ms` : 'Raising the city'}</div>
      </div>

      {ready && !snap?.introActive && !snap?.interacted && (
        <div className="hint panel">
          Scroll to zoom · drag to pan · click a landmark to read · double-click to move in
        </div>
      )}
    </div>
  );
}
