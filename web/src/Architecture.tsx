import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Dialog } from "./components";
import {
  ArchitectureIllustration,
  ArrivalAnimation,
} from "./ArchitectureIllustration";
import {
  cycleSeconds,
  duration,
  handoffs,
  keyTimes,
  playbackRate,
  type Handoff,
  type Service,
} from "./architectureMotion";
import "./architecture.css";

type Point = readonly [number, number];
type RouteKind = "delivery" | "records" | "branch";

interface Station {
  id: Service;
  name: string;
  role: string;
  desktop: Point;
  portrait: Point;
}

// Coordinates locate the centre of each illustration; labels and ports stay in the same SVG.
const stations: Station[] = [
  {
    id: "dashboard",
    name: "React dashboard",
    role: "Compose email",
    desktop: [90, 55],
    portrait: [94, 47],
  },
  {
    id: "api",
    name: "Express API",
    role: "Check schedule",
    desktop: [270, 55],
    portrait: [306, 47],
  },
  {
    id: "database",
    name: "PostgreSQL",
    role: "Save schedule",
    desktop: [450, 55],
    portrait: [306, 173],
  },
  {
    id: "queue",
    name: "Redis",
    role: "Wait until due",
    desktop: [630, 55],
    portrait: [94, 173],
  },
  {
    id: "worker",
    name: "BullMQ worker",
    role: "Send email",
    desktop: [810, 55],
    portrait: [94, 299],
  },
  {
    id: "mail",
    name: "Ethereal",
    role: "Preview email",
    desktop: [990, 55],
    portrait: [306, 299],
  },
  {
    id: "search",
    name: "Elasticsearch",
    role: "Mailbox search",
    desktop: [270, 222],
    portrait: [306, 454],
  },
  {
    id: "slack",
    name: "Slack",
    role: "Limit alerts",
    desktop: [810, 222],
    portrait: [94, 454],
  },
];

interface Connection {
  kind: RouteKind;
  label: string;
  desktop: string;
  portrait: string;
  route: Handoff["route"];
}

const connections: Connection[] = [
  {
    kind: "delivery",
    route: "submit",
    label: "Dashboard submits the batch to Express",
    desktop: "M143 55 H214",
    portrait: "M136 47 H260",
  },
  {
    kind: "delivery",
    route: "save",
    label: "Express commits the batch to PostgreSQL",
    desktop: "M323 55 H394",
    portrait: "M306 119 V139",
  },
  {
    kind: "delivery",
    route: "enqueue",
    label: "The worker publishes saved tasks to Redis",
    desktop: "M503 55 H574",
    portrait: "M264 173 H140",
  },
  {
    kind: "delivery",
    route: "due",
    label: "Redis releases a due job to the worker",
    desktop: "M683 55 H754",
    portrait: "M94 245 V265",
  },
  {
    kind: "records",
    route: "records",
    label:
      "The worker checks sender quotas and records delivery results in PostgreSQL",
    desktop: "M791 132 V144 Q791 159 776 159 H465 Q450 159 450 144 V132",
    portrait: "M136 292 C182 292 223 192 260 186",
  },
  {
    kind: "delivery",
    route: "smtp",
    label: "The worker sends through Ethereal SMTP",
    desktop: "M863 55 H934",
    portrait: "M136 299 H260",
  },
  {
    kind: "branch",
    route: "search",
    label: "Express queries Elasticsearch",
    desktop: "M270 132 V196",
    portrait:
      "M350 47 H361 Q377 47 377 63 V403 Q377 419 361 419 H322 Q306 419 306 430",
  },
  {
    kind: "branch",
    route: "alert",
    label: "The worker sends optional rate-limit alerts to Slack",
    desktop: "M810 132 V196",
    portrait: "M94 371 V429",
  },
];

const latestFirst = [...handoffs].reverse();
const portraitQuery = window.matchMedia("(max-width: 820px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribeLayout(listener: () => void) {
  portraitQuery.addEventListener("change", listener);
  return () => portraitQuery.removeEventListener("change", listener);
}

const symbols: Record<Handoff["symbol"], string> = {
  mail: "M-6-4h12v8H-6z m0 0 6 4 6-4",
  document: "M-4-6h6l3 3v9h-9z M-2 0h5M-2 3h4",
  clock: "M0-5.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11 M0-3v3l2 1",
  shield: "M0-6 5-4v4q0 4-5 6-5-2-5-6v-4z",
  check: "m-5 0 3 3 7-7",
  search: "M-1.5-5.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8 M2 2l4 4",
  bell: "M-5 3q2-2 2-5a3 3 0 0 1 6 0q0 3 2 5z M-1 5h2",
};

function Transfer({
  path,
  handoff,
  kind,
}: {
  path: string;
  handoff: Handoff;
  kind: RouteKind;
}) {
  const { start, end, symbol } = handoff;
  const travelTimes = keyTimes(0, start, end, cycleSeconds);
  const ease = "0 0 1 1;.38 0 .27 1;0 0 1 1";
  return (
    <g className={`arch-pass ${kind}`} aria-hidden="true">
      <path
        d={path}
        className="arch-trail"
        pathLength="1"
        strokeDasharray="1 1"
        strokeDashoffset="1"
        opacity="0"
      >
        <animate
          attributeName="stroke-dashoffset"
          dur={duration}
          repeatCount="indefinite"
          values="1;1;0;0"
          keyTimes={travelTimes}
          calcMode="spline"
          keySplines={ease}
        />
        <animate
          attributeName="opacity"
          dur={duration}
          repeatCount="indefinite"
          values="0;0;.92;.92;0;0"
          keyTimes={keyTimes(
            0,
            start,
            start + 0.15,
            end,
            end + 0.35,
            cycleSeconds,
          )}
        />
      </path>
      <g className={`arch-transfer ${kind}`} opacity="0">
        <animateMotion
          dur={duration}
          repeatCount="indefinite"
          path={path}
          keyPoints="0;0;1;1"
          keyTimes={travelTimes}
          calcMode="spline"
          keySplines={ease}
        />
        <animate
          attributeName="opacity"
          dur={duration}
          repeatCount="indefinite"
          values="0;0;1;1;0;0"
          keyTimes={keyTimes(
            0,
            start,
            start + 0.14,
            end - 0.14,
            end,
            cycleSeconds,
          )}
        />
        <circle r="16" className="arch-aura" />
        <rect x="-10" y="-9" width="20" height="18" rx="5" />
        <path d={symbols[symbol]} className="arch-symbol" />
      </g>
    </g>
  );
}

const SystemMap = memo(function SystemMap({
  svg,
  portrait,
}: {
  svg: RefObject<SVGSVGElement | null>;
  portrait: boolean;
}) {
  const layout = portrait ? "portrait" : "desktop";
  return (
    <svg
      ref={svg}
      className="arch-map"
      viewBox={portrait ? "0 0 400 516" : "0 0 1080 262"}
      role="img"
      aria-labelledby="architecture-map-title architecture-map-description"
    >
      <title id="architecture-map-title">Outbox system architecture</title>
      <desc id="architecture-map-description">
        React submits a schedule to Express. PostgreSQL stores it and the worker
        publishes delayed jobs to Redis. Due jobs return to the worker for quota
        checks, Ethereal delivery and a saved receipt. Express uses
        Elasticsearch for search. Slack receives optional rate-limit alerts.
      </desc>
      <defs>
        {(["delivery", "records", "branch"] as const).map((kind) => (
          <marker
            key={kind}
            id={`arch-tip-${kind}`}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="8"
            markerHeight="8"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path className={`arch-arrow ${kind}`} d="m2 1 6 4-6 4" />
          </marker>
        ))}
      </defs>
      <rect
        className="arch-support-band"
        x="0"
        y={portrait ? 395 : 181}
        width="100%"
        height={portrait ? 121 : 81}
      />
      <text
        className="arch-support-title"
        x={portrait ? 200 : 22}
        y={portrait ? 412 : 227}
        textAnchor={portrait ? "middle" : "start"}
      >
        Supporting services
      </text>
      {connections.map((link) => (
        <g key={link.label}>
          <title>{link.label}</title>
          <path
            className={`arch-wire ${link.kind}`}
            d={link[layout]}
            markerEnd={`url(#arch-tip-${link.kind})`}
          />
          {link.route === "records" && !portrait && (
            <text
              className="arch-edge-label"
              x="620"
              y="152"
              textAnchor="middle"
            >
              Check limits · Save result
            </text>
          )}
          {handoffs
            .filter((handoff) => handoff.route === link.route)
            .map((handoff) => (
              <Transfer
                key={handoff.start}
                path={link[layout]}
                kind={link.kind}
                handoff={handoff}
              />
            ))}
        </g>
      ))}
      {stations.map((station) => {
        const [x, y] = station[layout];
        const supporting = station.id === "search" || station.id === "slack";
        const inlineLabel = supporting && !portrait;
        const width = supporting ? 54 : portrait ? 80 : 96;
        const textX = inlineLabel ? 37 : 0;
        const roleY = inlineLabel ? -1 : supporting ? 32 : portrait ? 47 : 49;
        const nameY = roleY + (supporting ? 17 : 19);
        const arrivals =
          station.id === "dashboard"
            ? [0.25]
            : handoffs
                .filter((h) => h.receiver === station.id)
                .map((h) => h.end);
        return (
          <g key={station.id} transform={`translate(${x} ${y})`}>
            <g
              transform={`translate(0 ${width * 0.24}) scale(${width / 108} ${width / 560})`}
            >
              <circle className="arch-landing" r="43" opacity="0">
                <ArrivalAnimation at={arrivals} peak=".65" />
                <ArrivalAnimation
                  at={arrivals}
                  attribute="r"
                  rest="39"
                  peak="60"
                />
              </circle>
            </g>
            <svg
              x={-width / 2}
              y={-width * 0.43}
              width={width}
              height={width * 0.86}
              viewBox="0 0 128 110"
              overflow="visible"
              aria-hidden="true"
            >
              <ArchitectureIllustration
                service={station.id}
                arrival={arrivals}
              />
            </svg>
            <g
              textAnchor={inlineLabel ? "start" : "middle"}
              className={supporting ? "arch-support-label" : undefined}
            >
              <text className="arch-station-role" x={textX} y={roleY}>
                {station.role}
              </text>
              <text className="arch-station-name" x={textX} y={nameY}>
                {station.name}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
});

function DeliveryDiagram({
  svg,
  portrait,
  playing,
  setPlaying,
}: {
  svg: RefObject<SVGSVGElement | null>;
  portrait: boolean;
  playing: boolean;
  setPlaying: (playing: boolean) => void;
}) {
  const [caption, setCaption] = useState(handoffs[0].caption);
  useEffect(() => {
    const read = () => {
      if (document.hidden || !svg.current) return;
      const position =
        (svg.current.getCurrentTime() * playbackRate) % cycleSeconds;
      const handoff = latestFirst.find((item) => position >= item.start);
      setCaption((handoff ?? handoffs[0]).caption);
    };
    read();
    if (!playing) return;
    const timer = window.setInterval(read, 100);
    return () => window.clearInterval(timer);
  }, [svg, playing]);

  function replay() {
    svg.current!.setCurrentTime(0);
    if (!document.hidden) svg.current!.unpauseAnimations();
    setCaption(handoffs[0].caption);
    setPlaying(true);
  }
  return (
    <figure className="arch-board">
      <figcaption>Email delivery</figcaption>
      <div className="arch-buttons">
        <button
          type="button"
          aria-label={playing ? "Pause animation" : "Play animation"}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={replay}>
          <RotateCcw size={15} />
          Replay
        </button>
      </div>
      <SystemMap svg={svg} portrait={portrait} />
      <p className="arch-caption">{caption}</p>
    </figure>
  );
}

export function Architecture({ close }: { close: () => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [playing, setPlaying] = useState(() => !reducedMotion.matches);
  const portrait = useSyncExternalStore(
    subscribeLayout,
    () => portraitQuery.matches,
  );

  useLayoutEffect(() => {
    const diagram = svg.current!;
    diagram.setCurrentTime(0);
  }, []);

  useLayoutEffect(() => {
    const diagram = svg.current!;
    function sync() {
      if (playing && !document.hidden) diagram.unpauseAnimations();
      else diagram.pauseAnimations();
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [playing]);

  useEffect(() => {
    const honourPreference = () => {
      if (reducedMotion.matches) setPlaying(false);
    };
    reducedMotion.addEventListener("change", honourPreference);
    return () => reducedMotion.removeEventListener("change", honourPreference);
  }, []);

  return (
    <Dialog variant="architecture" title="Project architecture" close={close}>
      <div className="arch-walkthrough">
        <DeliveryDiagram
          svg={svg}
          portrait={portrait}
          playing={playing}
          setPlaying={setPlaying}
        />
        <dl className="arch-notes">
          <div>
            <dt>Send limits</dt>
            <dd>
              The worker spaces out emails and pauses when the sender reaches
              the hourly limit.
            </dd>
          </div>
          <div>
            <dt>After a restart</dt>
            <dd>The worker reads saved schedules and restores missing jobs.</dd>
          </div>
        </dl>
        <a href="/outbox-architecture.svg" target="_blank" rel="noreferrer">Open the full architecture diagram ↗</a>
      </div>
    </Dialog>
  );
}
