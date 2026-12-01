// "Kitty is thinking (1:05)", and after 15 s a note that the model service is busy.
import { useEffect, useState } from 'preact/hooks';

export const formatWait = (s: number): string => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

/** Seconds since the component appeared, ticking once a second. */
export function useSeconds(): number {
  const [s, setS] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return s;
}

export function Waiting({ label }: { label: string }) {
  const s = useSeconds();
  return (
    <>
      <p class="thinking">{label}{s >= 3 ? ` (${formatWait(s)})` : ''}</p>
      {s >= 15 && <p class="slow" data-kitty="slow">The model service is busy, so this is taking longer than usual. It can take a few minutes.</p>}
    </>
  );
}
