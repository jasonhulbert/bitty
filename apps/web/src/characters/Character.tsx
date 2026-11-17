import { useEffect } from "react";
import { type Form, type Mood, SIZE, startCharacters } from "./engine.ts";

type Props = { form: Form; hue: number; mood?: Mood; size: number };

/** A live character. The shared renderer finds this canvas and draws into it every frame. */
export function Character({ form, hue, mood = "idle", size }: Props) {
  useEffect(startCharacters, []);
  return (
    <canvas
      className="character"
      width={SIZE}
      height={SIZE}
      style={{ width: size, height: size }}
      data-form={form}
      data-hue={hue}
      data-mood={mood}
    />
  );
}
