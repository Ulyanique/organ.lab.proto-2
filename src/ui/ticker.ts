import { useEffect, useRef } from "react";

type Fn = () => void;

const subs = new Set<Fn>();
let raf = 0;

function loop() {
  subs.forEach((f) => f());
  raf = requestAnimationFrame(loop);
}

export function subscribe(fn: Fn) {
  subs.add(fn);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => {
    subs.delete(fn);
    if (subs.size === 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/** Вызывает fn на каждом кадре, пока компонент смонтирован */
export function useFrame(fn: Fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => subscribe(() => ref.current()), []);
}
