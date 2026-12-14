import {
  cycleSeconds,
  duration,
  keyTimes,
  type Service,
} from "./architectureMotion";

const surfaces: Record<Service, [string, string, string]> = {
  dashboard: ["#ffffff", "#edf8ed", "#bbd7c4"],
  api: ["#e4f2ff", "#aac9e3", "#789ab6"],
  database: ["#fae3a8", "#e5b463", "#bb8b46"],
  queue: ["#ffe4ba", "#efba93", "#cf8e72"],
  worker: ["#daf8db", "#aae1bf", "#80b79f"],
  mail: ["#f1e8ff", "#d7c7e5", "#b89ebb"],
  search: ["#ffffff", "#cce6ec", "#95bfcd"],
  slack: ["#f8e8f1", "#ead6e4", "#cda4bb"],
};

// Return to rest between arrivals, including when the database receives the receipt.
export function ArrivalAnimation({
  at,
  attribute = "opacity",
  rest = "0",
  peak = "1",
  translate = false,
}: {
  at: number[];
  attribute?: string;
  rest?: string;
  peak?: string;
  translate?: boolean;
}) {
  const times = keyTimes(
    0,
    ...at.flatMap((t) => [t - 0.12, t + 0.2, t + 0.86]),
    cycleSeconds,
  );
  const values = [rest, ...at.flatMap(() => [rest, peak, rest]), rest].join(
    ";",
  );
  const props = {
    dur: duration,
    repeatCount: "indefinite",
    keyTimes: times,
    values,
    calcMode: "spline",
    keySplines: [
      ...at.flatMap(() => ["0 0 1 1", ".2 0 .35 1", ".25 0 .35 1"]),
      "0 0 1 1",
    ].join(";"),
  };
  return translate ? (
    <animateTransform {...props} attributeName="transform" type="translate" />
  ) : (
    <animate {...props} attributeName={attribute} />
  );
}

export function ArchitectureIllustration({
  service,
  arrival,
}: {
  service: Service;
  arrival: number[];
}) {
  const [light, mid, shade] = surfaces[service];
  const paint = `url(#arch-surface-${service})`;
  return (
    <g>
      <defs>
        <linearGradient id={`arch-surface-${service}`} x2="100%" y2="70%">
          <stop stopColor={light} />
          <stop offset=".48" stopColor={mid} />
          <stop offset="1" stopColor={shade} />
        </linearGradient>
      </defs>
      <ellipse cx="65" cy="99" rx="40" ry="5" fill="#2b3b35" opacity=".09" />
      <g strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        {service === "dashboard" && (
          <g stroke="#215945">
            <path d="M15 24 22 19 115 29 115 88 108 94 15 83Z" fill="#86bba1" />
            <path d="M15 24 108 34 108 94 15 83Z" fill={paint} />
            <path d="M15 24 108 34 108 47 15 37Z" fill="#3f886d" />
            <path
              d="m22 31 1 .1m5 .6 1 .1m5 .6 1 .1"
              stroke="#e2f1dc"
              strokeWidth="3"
            />
            <path d="m25 48 27 3v20l-27-3Z" fill="#c7e2c1" />
            <path d="m25 49 13 12 14-9m11 4 31 3m-31 5 23 2" fill="none" />
            <path d="m25 75 65 7" stroke="#adc6b3" />
            <path
              d="m25 75 65 7"
              stroke="#308966"
              strokeWidth="3"
              pathLength="1"
              strokeDasharray="1"
              strokeDashoffset="1"
            >
              <animate
                attributeName="stroke-dashoffset"
                dur={duration}
                repeatCount="indefinite"
                keyTimes={keyTimes(0, 0.12, 0.85, 1.9, 2.25, cycleSeconds)}
                values="1;1;0;0;1;1"
              />
            </path>
          </g>
        )}
        {service === "api" && (
          <g stroke="#324c67">
            {[0, 27].map((offset) => (
              <g key={offset} transform={`translate(0 ${offset})`}>
                <path d="m16 32 32-17 62 13-31 18Z" fill="#c7dcec" />
                <path d="m16 32 63 14v19L16 51Z" fill={paint} />
                <path d="m79 46 31-18v19L79 65Z" fill="#688fa6" />
                <path d="m25 41 28 6m-28-1 18 4" stroke="#456681" />
                <circle cx="68" cy="52" r="2.3" fill="#e9f4ca" stroke="none" />
                <circle
                  cx="68"
                  cy="52"
                  r="5"
                  fill="#c4ffb7"
                  stroke="none"
                  opacity="0"
                >
                  <ArrivalAnimation at={arrival} peak=".85" />
                </circle>
              </g>
            ))}
          </g>
        )}
        {service === "database" && (
          <g stroke="#71512b">
            <path
              d="M26 31c0-10 18-17 39-17s39 7 39 17v47c0 10-18 18-39 18s-39-8-39-18Z"
              fill={paint}
            />
            <path
              d="M86 32q10-1 16-8v55q-3 8-16 11Z"
              fill="#c09455"
              stroke="none"
            />
            <g>
              <ArrivalAnimation at={arrival} translate rest="0 0" peak="0 -8" />
              <ellipse cx="65" cy="31" rx="39" ry="16" fill="#f4deb0" />
              <ellipse
                cx="65"
                cy="31"
                rx="24"
                ry="8"
                fill="none"
                stroke="#d7ae71"
              />
            </g>
            <path
              d="M26 47c0 9 18 17 39 17s39-8 39-17M26 63c0 10 18 17 39 17s39-7 39-17"
              fill="none"
            />
            <path
              d="m34 49 5 3m-5 14 5 3m-5 13 5 3"
              stroke="#fff0c9"
              strokeWidth="3"
            />
          </g>
        )}
        {service === "queue" && (
          <g stroke="#7b4939">
            {[34, 17, 0].map((offset, i) => (
              <g key={offset} transform={`translate(0 ${offset})`}>
                {offset === 0 && (
                  <ArrivalAnimation
                    at={arrival}
                    translate
                    rest="0 0"
                    peak="0 -8"
                  />
                )}
                <path
                  d="m15 38 46-23 52 18-46 26Z"
                  fill={i === 2 ? paint : "#e6ae90"}
                />
                <path d="m15 38 52 21v5L15 44Z" fill="#d79778" />
                <path d="m67 59 46-26v6L67 64Z" fill="#bb7961" />
              </g>
            ))}
            <g>
              <ArrivalAnimation at={arrival} translate rest="0 0" peak="0 -8" />
              <path d="m42 37 19-10 23 8-19 11Z" fill="#ffebd8" />
              <path d="m47 36 14 4 13-7" fill="none" />
            </g>
          </g>
        )}
        {service === "worker" && (
          <g stroke="#315c54">
            <path d="m16 63 44-23 51 16-44 26Z" fill="#c4dbbf" />
            <path
              d="m16 63 51 19v9L16 73Zm51 19 44-26v10L67 91Z"
              fill="#77a695"
            />
            {[0, 10, 20, 30].map((x) => (
              <g key={x} transform={`translate(${x} ${x * 0.35})`}>
                <path d="m24 76-6 4v4" fill="none" />
              </g>
            ))}
            {[0, 10, 20].map((x) => (
              <path
                key={x}
                d={`m${77 + x} ${88 - x * 0.55} 6 2 6-3`}
                fill="none"
              />
            ))}
            <path d="M41 33 70 18l21 13-30 54-21-12Z" fill="#6e9f8e" />
            <path d="m70 18 21 13v35L61 85V48Z" fill={paint} />
            <path
              d="m78 36-9 20 8-4-3 13 12-24-9 5Z"
              fill="#356d57"
              stroke="none"
            >
              <ArrivalAnimation
                at={arrival}
                attribute="fill"
                rest="#356d57"
                peak="#fff7ad"
              />
            </path>
          </g>
        )}
        {service === "mail" && (
          <g stroke="#5c4b63">
            <path d="m16 55 41-35q4-4 9 0l43 30-2 42-85 3Z" fill="#b7a7c1" />
            <g>
              <ArrivalAnimation
                at={arrival}
                translate
                rest="0 0"
                peak="0 -13"
              />
              <path d="m31 30 56-6 4 50-56 5Z" fill="#fff9e7" />
              <path d="m41 42 34-4m-33 12 23-3" fill="none" stroke="#bbab91" />
            </g>
            <path d="m16 55 47 19 46-24-2 42-85 3Z" fill={paint} />
            <path d="m22 95 31-28m54 25L75 67" fill="none" />
            <path d="m97 20 4-6m4 13 7-1" stroke="#af924e" strokeWidth="2.5" />
          </g>
        )}
        {service === "search" && (
          <g stroke="#40566a">
            <path d="m19 73 40-21 50 14-41 25Z" fill="#dae5eb" />
            <path
              d="m19 73 49 18v5L19 78Zm49 18 41-25v5L68 96Z"
              fill="#9bb7ca"
            />
            <g>
              <ArrivalAnimation at={arrival} translate rest="0 0" peak="6 -5" />
              <path d="m76 58 23 16q5 5 0 9-3 3-7 0L70 64Z" fill="#83a6bd" />
              <ellipse
                cx="59"
                cy="43"
                rx="26"
                ry="28"
                transform="rotate(-25 59 43)"
                fill="#97b9cc"
              />
              <ellipse
                cx="63"
                cy="42"
                rx="22"
                ry="24"
                transform="rotate(-25 63 42)"
                fill={paint}
              />
              <path
                d="M50 37q3-12 15-11m-11 22 18-3"
                stroke="#93b1be"
                fill="none"
                strokeWidth="3"
              />
            </g>
          </g>
        )}
        {service === "slack" && (
          <g stroke="#684958">
            <ArrivalAnimation at={arrival} translate rest="0 0" peak="0 -5" />
            <path
              d="m20 27 7-5 80 8v49l-7 5-48-4-18 12 2-14-16-2Z"
              fill="#bd9eaf"
            />
            <path d="m20 27 80 8v49l-51-5-16 12 2-14-15-1Z" fill={paint} />
            <path
              d="m56 42-5 25m19-24-5 25m-20-18 36 4m-38 6 36 4"
              fill="none"
              stroke="#795c75"
              strokeWidth="4.5"
            />
            <g opacity="0">
              <ArrivalAnimation at={arrival} />
              <circle cx="99" cy="30" r="9" fill="#ffce88" />
              <path d="M99 25v6m0 3v.2" strokeWidth="2.3" />
            </g>
          </g>
        )}
      </g>
    </g>
  );
}
