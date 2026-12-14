import { zone } from "./time";

const hours = Array.from({ length: 12 }, (_, i) => String(i + 1));
const ticks = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

export function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
}

export function StartTimeFields({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [date, clock] = value.split("T");
  const [hour, minute, second] = clock.split(":");
  const period = Number(hour) < 12 ? "AM" : "PM";
  const hour12 = Number(hour) % 12 || 12;
  function changeHour(next: number, half: string) {
    const hour24 = (next % 12) + (half === "PM" ? 12 : 0);
    onChange(`${date}T${String(hour24).padStart(2, "0")}:${minute}:${second}`);
  }
  return (
    <>
      <label>
        Start date
        <input
          type="date"
          name="startDate"
          value={date}
          required
          onChange={(event) => onChange(`${event.target.value}T${clock}`)}
        />
      </label>
      <fieldset className="time-picker">
        <legend>Start time</legend>
        <div className="time-fields">
          <label>
            Hour
            <select
              value={hour12}
              onChange={(e) => changeHour(Number(e.target.value), period)}
            >
              {hours.map((h) => (
                <option key={h}>{h}</option>
              ))}
            </select>
          </label>
          <label>
            Minute
            <select
              value={minute}
              onChange={(e) =>
                onChange(`${date}T${hour}:${e.target.value}:${second}`)
              }
            >
              {ticks.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Second
            <select
              value={second}
              onChange={(e) =>
                onChange(`${date}T${hour}:${minute}:${e.target.value}`)
              }
            >
              {ticks.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            AM/PM
            <select
              value={period}
              onChange={(e) => changeHour(hour12, e.target.value)}
            >
              <option>AM</option>
              <option>PM</option>
            </select>
          </label>
        </div>
        <small className="field-hint">
          Local time · {zone.replaceAll("_", " ")}
        </small>
      </fieldset>
    </>
  );
}
