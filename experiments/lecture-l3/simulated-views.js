/**
 * Two simulated views of one session, for the L3 checks. Real applications arrive in L5.
 * The source is embedded in the generated lesson, so it must not use anything outside its own body.
 */
export function simulatedViews(document) {
  const window = document.defaultView;
  // The session lives outside the slides: the only owner of the state.
  const session = { tau: 2, runs: 0, curve: [], listeners: new Set() };
  const run = tau => {
    session.tau = tau;
    session.runs++;
    session.curve = Array.from({ length: 101 }, (_, index) => 1 - Math.exp(-index / 10 / tau));
    for (const listener of session.listeners) listener();
  };
  window.lectureSession = session;
  const watch = listener => {
    session.listeners.add(listener);
    listener();
    return () => session.listeners.delete(listener);
  };
  const snapshot = name => () => {
    const text = document.createElement('span');
    text.dataset.snapshot = name;
    text.textContent = `τ = ${session.tau} s`;
    return text;
  };

  return {
    controle: {
      snapshot: snapshot('controle'),
      mount(container) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'range';
        [input.min, input.max, input.step] = [1, 5, 1];
        const value = document.createElement('output');
        label.append('τ (s) ', input, value);
        container.append(label);
        input.addEventListener('input', () => run(input.valueAsNumber));
        const stop = watch(() => { input.value = session.tau; value.textContent = ` ${session.tau}`; });
        if (!session.runs) run(session.tau);
        return { unmount: stop };
      },
    },
    curva: {
      snapshot: snapshot('curva'),
      mount(container, { scale }) {
        const canvas = document.createElement('canvas');
        const output = document.createElement('output');
        canvas.style.setProperty('width', '400px');
        canvas.style.setProperty('height', '200px');
        canvas.style.setProperty('display', 'block');
        container.append(canvas, output);
        const draw = () => {
          const ratio = scale * window.devicePixelRatio;
          canvas.width = Math.round(400 * ratio);
          canvas.height = Math.round(200 * ratio);
          const context = canvas.getContext('2d');
          context.scale(ratio, ratio);
          context.strokeStyle = window.getComputedStyle(container).color;
          context.lineWidth = 2;
          context.beginPath();
          session.curve.forEach((level, index) => context.lineTo(index * 4, 195 - level * 180));
          context.stroke();
          output.textContent = `τ = ${session.tau} s`;
        };
        canvas.addEventListener('pointermove', event => {
          const box = canvas.getBoundingClientRect();
          canvas.dataset.point = [(event.clientX - box.x) * 400 / box.width, (event.clientY - box.y) * 200 / box.height].map(Math.round).join();
        });
        const stop = watch(draw);
        return { resize(next) { scale = next.scale; draw(); }, unmount: stop };
      },
    },
  };
}
