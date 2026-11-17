import "./lab.css";
import { useState } from "react";
import { Character } from "../characters/Character.tsx";
import { FORMS, MOODS, type Mood } from "../characters/engine.ts";
import { hueStyle } from "../participants.ts";

const HUES = [228, 318, 172, 268, 28];

const MOOD_LABELS: Record<Mood, string> = {
  idle: "Idle",
  thinking: "Thinking",
  tool: "Using a tool",
  writing: "Writing",
};

/** A place to tune the characters. Every shape is shown in each activity state. */
export function Lab() {
  const [mood, setMood] = useState<Mood>("thinking");
  const [hueShift, setHueShift] = useState(0);

  return (
    <div className="lab">
      <header>
        <h1>Characters</h1>
        <fieldset className="segmented">
          <legend>Activity</legend>
          {MOODS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === mood}
              onClick={() => setMood(option)}
            >
              {MOOD_LABELS[option]}
            </button>
          ))}
        </fieldset>
        <label>
          Shift colors
          <input
            type="range"
            min={0}
            max={359}
            value={hueShift}
            onChange={(event) => setHueShift(Number(event.target.value))}
          />
        </label>
      </header>
      <div className="cast">
        {FORMS.map((form, index) => {
          const hue = ((HUES[index] ?? 228) + hueShift) % 360;
          return (
            <figure key={form} style={hueStyle(hue)}>
              <Character form={form} hue={hue} mood={mood} size={240} />
              <figcaption>{form}</figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}
