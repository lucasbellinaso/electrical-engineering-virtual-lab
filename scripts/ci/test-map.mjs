// Which tests and browser checks each part of the repository needs in a pull request (scripts/run-ci-tests.mjs).
// The import graph (dependency-graph.mjs) finds most consumers; this map adds what a graph cannot see: module test families,
// browser checks, and the shared or CI files whose change always runs everything. Main, the weekly run and manual runs are
// always complete, and the audit on main fails when a test reads a file that this map and the graph would not tie to it.

// Always run: integrity of the portal shell, offline mode, translations and this selection itself (a few seconds).
export const BASELINE = Object.freeze([
  'tests/ci-test-selection.test.mjs', 'tests/preservation.test.mjs', 'tests/i18n.test.mjs',
  'tests/theme.test.mjs', 'tests/ui-icons.test.mjs', 'tests/offline-manifest.test.mjs',
  'tests/offline-button.test.mjs', 'tests/offline-worker.test.mjs', 'tests/service-worker.test.mjs',
  'tests/canvas-workspace-image.test.mjs', 'tests/canvas-workspace-save.test.mjs',
  'tests/shared-editor-boundaries.test.mjs', 'tests/simulation-summary.test.mjs',
  // Checks the module preload list of every page, so it reads nearly every browser module.
  'tests/module-preload.test.mjs',
]);

// Shared infrastructure and CI configuration: a change here runs the full suite and every browser check.
// Entries ending in '/' are folders.
export const FULL = Object.freeze([
  'package.json', '.github/', 'scripts/ci/', 'scripts/run-ci-tests.mjs', 'scripts/check.mjs', 'scripts/lib/module-graph.mjs',
  'scripts/lib/browser-page.mjs', 'scripts/lib/browser-deadline.mjs', 'scripts/lib/browser-startup.mjs',
  'tests/helpers/harness.mjs',
  'assets/js/core/', 'assets/js/util.js', 'assets/js/graphics/', 'assets/js/workers/', 'assets/wasm/', 'native/',
  'assets/vendor/', 'assets/js/i18n.js', 'assets/js/common.js', 'assets/js/source-map.js', 'assets/js/virtual-files.js',
  'assets/js/engineering-notation.js',
]);

// Paths no test or check reads (the audit on main confirms it): they need only the baseline and the integrity checks.
export const NO_TESTS = Object.freeze([/\.md$/i, /^assets\/css\/[^/]+\.css$/, /^LICENSE$/]);

// Modules: paths they own, extra test files (by name) and browser checks. A path owned by a module never falls back to
// the full suite by itself; the graph still adds every test that imports or reads it.
export const MODULES = Object.freeze({
  evlm: {paths: ['assets/js/evlm/', 'docs/evlm/', 'experiments/evlm-demo/'], tests: /^evlm-/},
  fastsim: {
    paths: ['assets/js/fastsim/', 'assets/js/component-library/', 'experiments/fast-sim/', 'assets/js/editor/domains/fastsim'],
    tests: /^(?:fastsim-|component-library\.|component-help\.|evlm-catalog\.)/, browser: ['canvas', 'canvas-fastsim-editor', 'canvas-fastsim-offline', 'canvas-fastsim-tour', 'canvas-sep-sharing'],
  },
  scripts: {
    paths: ['assets/js/script/', 'experiments/scripts/', 'experiments/script-studio/', 'experiments/script-studio-poc/',
      'assets/js/math-notation/', 'assets/js/c-compiler/', 'experiments/c-wasm/', 'tests/script-studio/'],
    tests: /^(?:script-|c-)/, browser: ['scripts', 'scripts-sharing'],
  },
  spice: {
    paths: ['assets/js/circuits/', 'assets/js/schematic/', 'experiments/circuit-editor/', 'assets/js/editor/domains/'],
    tests: /^(?:spice-|circuit-|netlist-|xyce-|ltspice-|schematic-|linear-|nonlinear-|component-help\.)/, browser: ['canvas', 'solver'],
  },
  siso: {paths: ['simulators/control-systems/'], tests: /^(?:siso-|mrac-|laplace-|buck-pid)/},
  canvas: {
    paths: ['assets/js/editor/', 'assets/js/ui/canvas-workspace.js', 'assets/js/ui/simulation-types.js', 'assets/js/annotations/'],
    tests: /^(?:editor-|canvas-|circuit-editor-)/, browser: ['canvas', 'canvas-fastsim-editor', 'canvas-fastsim-offline', 'canvas-fastsim-tour', 'canvas-sep-sharing'],
  },
  presenter: {paths: ['assets/js/presenter/', 'assets/presenter/'], tests: /^(?:presenter-|lecture-presenter\.)/, browser: ['scripts', 'lecture', 'lecture-setup', 'lecture-editor']},
  // Integrated simulators: the legacy tests read every page of simulators/ to check translations and full-page mode.
  legacy: {paths: ['simulators/'], tests: /^(?:legacy-|lesson-view\.|lecture-embedded-app\.)/},
  // The names of these files are only known when the test reads the catalog.
  lectureApps: {paths: ['data/lecture-apps/'], tests: /^lecture-embedded-app\./, browser: ['lecture', 'lecture-setup', 'lecture-editor']},
  // EEVL Desktop: the Node tests of the host; the Electron runtime itself runs in .github/workflows/desktop.yml.
  desktop: {paths: ['desktop/'], tests: /^desktop-/},
  electromagnetics: {paths: ['simulators/electromagnetics/', 'docs/validation/electrostatics.md', 'docs/validation/magnetostatics.md'], tests: /^(?:electrostatics|magnetostatics)\./},
  // Inventário de evidências de validação (V0 do plano #1101): o teste lista estas pastas para conferir a cobertura.
  validationInventory: {
    paths: ['docs/validation/', 'scripts/validation/', 'scripts/validacao-ieee30/', 'scripts/validacao-distribuicao/', 'scripts/emt-vs-rms/'],
    tests: /^validation-inventory\./,
  },
});

// Each entry corresponds to one job in checks.yml. Shared pages and explicit paths remain conservative;
// a browser check script itself belongs only to the job(s) that execute it.
export const BROWSER = Object.freeze({
  'canvas': {
    pages: [
      'experiments/circuit-editor/index.html', 'experiments/fast-sim/index.html', 'experiments/widgets-canvas/index.html',
    ],
    scripts: [
      'scripts/check-circuit-editor-browser.mjs', 'scripts/check-canvas-parity-browser.mjs',
      'scripts/check-disabled-components-browser.mjs', 'scripts/check-spice-libraries-browser.mjs', 'scripts/check-widgets-browser.mjs', 'scripts/check-spice-widgets-browser.mjs',
    ],
    paths: [
      'assets/css/',
    ],
  },
  'canvas-fastsim-editor': {
    pages: [
      'experiments/fast-sim/index.html',
    ],
    scripts: [
      'scripts/check-conductor-marks-browser.mjs', 'scripts/check-fastsim-libraries-browser.mjs', 'scripts/check-fastsim-examples-menu-browser.mjs', 'scripts/check-fastsim-widgets-browser.mjs', 'scripts/check-fastsim-commands-browser.mjs', 'scripts/check-fastsim-live-examples-browser.mjs', 'scripts/check-fastsim-scope-browser.mjs', 'scripts/check-fastsim-acceptance-browser.mjs', 'scripts/check-eevl-libraries-browser.mjs',
      'scripts/check-fastsim-symbol-browser.mjs', 'scripts/check-fastsim-symbol-edit-browser.mjs',
      'scripts/check-fastsim-parameters-browser.mjs', 'scripts/check-fastsim-timer-browser.mjs', 'scripts/check-fastsim-scenarios-browser.mjs',
      'scripts/check-component-groups-browser.mjs', 'scripts/check-fastsim-link-browser.mjs',
      'scripts/check-fastsim-protected-browser.mjs', 'scripts/check-ieee33-browser.mjs', 'scripts/check-canvas-settle-browser.mjs',
    ],
    paths: [
      'assets/css/', 'assets/libraries/',
    ],
  },
  'canvas-fastsim-offline': {
    pages: [
      'experiments/fast-sim/index.html', 'experiments/fast-sim/help.html',
    ],
    scripts: [
      'scripts/check-help-browser.mjs', 'scripts/check-fastsim-offline-browser.mjs', 'scripts/check-page-loading-browser.mjs',
    ],
    paths: [
      'assets/css/', 'experiments/fast-sim/examples/',
      'assets/js/help/components/fastsim/', 'assets/js/offline.js',
      'service-worker.js', 'data/offline-manifest.json',
      'scripts/build-offline-manifest.mjs', 'locales/',
    ],
  },
  'canvas-fastsim-tour': {
    pages: [
      'experiments/fast-sim/index.html',
    ],
    scripts: [
      'scripts/check-guided-tour-browser.mjs', 'scripts/check-fastsim-tour-browser.mjs',
    ],
    paths: [
      'assets/css/', 'experiments/fast-sim/tour/',
      'assets/js/ui/guided-tour', 'tests/browser/guided-tour-demo.html',
      'tests/browser/guided-tour-demo.css',
    ],
  },
  'canvas-sep-sharing': {
    pages: [
      'experiments/fast-sim/index.html', 'experiments/lecture-l2/index.html',
    ],
    scripts: [
      'scripts/check-fastsim-lesson-browser.mjs', 'scripts/check-fastsim-widgets-lecture-browser.mjs', 'scripts/check-cite-reminder-browser.mjs',
      'scripts/check-papers-browser.mjs', 'scripts/check-fastsim-reader-browser.mjs',
      'scripts/check-fastsim-work-browser.mjs', 'scripts/check-sep-region-browser.mjs',
      'scripts/check-sep-context-browser.mjs', 'scripts/check-sep-custom-block-browser.mjs',
      'scripts/check-sep-custom-profile-browser.mjs', 'scripts/check-sep-converters-browser.mjs',
      'scripts/check-sep-library-browser.mjs', 'scripts/check-sep-hvdc-flow-browser.mjs', 'scripts/check-sep-insert-context-browser.mjs',
      'scripts/check-sep-transformer-browser.mjs', 'scripts/check-sep-bases-browser.mjs',
    ],
    paths: [
      'assets/css/', 'tests/browser/lesson-host.html',
      'tests/browser/lesson-host.js',
    ],
  },
  'scripts-sharing': {
    pages: [
      'experiments/scripts/index.html',
    ],
    scripts: [
      'scripts/check-script-links-browser.mjs', 'scripts/check-script-research-browser.mjs',
      'scripts/check-scripts-lesson-browser.mjs',
    ],
    paths: [
      'assets/css/', 'tests/browser/',
      'tests/browser/lesson-host.html', 'tests/browser/lesson-host.js',
      'assets/js/lesson-start.js',
    ],
  },
  'scripts': {
    pages: [
      'experiments/scripts/index.html',
    ],
    scripts: [
      'scripts/check-script-studio-browser.mjs', 'scripts/check-worker-browser.mjs',
      'scripts/check-ai-connection-browser.mjs', 'scripts/bench-script-studio.mjs',
    ],
    paths: [
      'scripts/lib/', 'tests/browser/',
      'assets/css/',
    ],
  },
  'solver': {
    pages: [
      'scripts/benchmarks/browser.html', 'scripts/benchmarks/spice-browser.html',
      'scripts/benchmarks/xyce-linear-browser.html',
    ],
    scripts: [
      'scripts/vendor-spice-solver.mjs', 'scripts/vendor-spice-foundation.mjs',
      'scripts/check-worker-browser.mjs', 'scripts/vendor-spice-schematic.mjs',
      'scripts/check-schematic-browser.mjs', 'scripts/benchmarks/check-browser.mjs',
    ],
    paths: [
      'scripts/benchmarks/', 'simulators/electrical-circuits/',
      'tests/browser/',
    ],
  },
  'lecture': {
    pages: [
      'experiments/lecture-l2/index.html', 'simulators/digital-communications/entropy-coding/index.html',
      'simulators/digital-communications/digital-modulation/index.html', 'simulators/digital-communications/adaptive-streaming/index.html',
      'simulators/signal-processing/image-compression-dct/index.html',
    ],
    scripts: [
      'scripts/check-lecture-embedded-browser.mjs', 'scripts/build-lecture-apps.mjs',
    ],
    paths: [
      'assets/js/lecture/embedded/', 'tests/browser/mirror-webgl.html',
      'tests/browser/mirror-webgl.js', 'tests/browser/mirror-frames.html',
      'tests/browser/mirror-frames.js', 'service-worker.js',
      'assets/js/offline.js', 'data/offline-manifest.json',
      'locales/', 'assets/css/main.css',
      'assets/css/lesson-view.css', 'data/lecture-apps/',
      'simulators/digital-communications/entropy-coding/', 'simulators/digital-communications/digital-modulation/',
      'simulators/digital-communications/adaptive-streaming/', 'simulators/signal-processing/image-compression-dct/',
    ],
  },
  'lecture-setup': {
    pages: [
      'experiments/lecture-l2/index.html', 'simulators/digital-communications/entropy-coding/index.html',
      'simulators/digital-communications/digital-modulation/index.html', 'simulators/digital-communications/adaptive-streaming/index.html',
      'simulators/signal-processing/image-compression-dct/index.html',
    ],
    scripts: [
      'scripts/check-lecture-script-browser.mjs', 'scripts/build-lecture-engine.mjs',
      'scripts/check-lecture-app-setup-browser.mjs', 'scripts/build-lecture-apps.mjs',
    ],
    paths: [
      'assets/js/lecture/embedded/', 'tests/browser/mirror-webgl.html',
      'tests/browser/mirror-webgl.js', 'tests/browser/mirror-frames.html',
      'tests/browser/mirror-frames.js', 'service-worker.js',
      'assets/js/offline.js', 'data/offline-manifest.json',
      'locales/', 'assets/css/main.css',
      'assets/css/lesson-view.css', 'data/lecture-apps/', 'data/lecture-script-engine.json',
      'simulators/digital-communications/entropy-coding/', 'simulators/digital-communications/digital-modulation/',
      'simulators/digital-communications/adaptive-streaming/', 'simulators/signal-processing/image-compression-dct/',
    ],
  },
  'lecture-editor': {
    pages: [
      'experiments/lecture-l2/index.html', 'simulators/digital-communications/entropy-coding/index.html',
      'simulators/digital-communications/digital-modulation/index.html', 'simulators/digital-communications/adaptive-streaming/index.html',
      'simulators/signal-processing/image-compression-dct/index.html', 'experiments/lecture-l2/presenter.html',
    ],
    scripts: [
      'scripts/check-lecture-calculated-browser.mjs', 'scripts/check-lecture-calculated-form-browser.mjs', 'scripts/check-lecture-score-browser.mjs', 'scripts/check-lecture-rubric-browser.mjs', 'scripts/check-lecture-scorm-browser.mjs', 'scripts/lib/lecture-scorm.mjs', 'scripts/check-lecture-moodle-xml-browser.mjs',
      'scripts/check-lecture-lock-browser.mjs', 'scripts/check-lecture-password-browser.mjs',
      'scripts/check-lecture-algorithm-browser.mjs', 'scripts/check-lecture-narration-browser.mjs', 'scripts/check-lecture-notes-browser.mjs', 'scripts/check-lecture-guides-browser.mjs', 'scripts/check-lecture-pdf-browser.mjs', 'scripts/check-lecture-pdf-apps-browser.mjs',
      'scripts/check-lecture-offline-browser.mjs', 'scripts/check-lecture-code-browser.mjs', 'scripts/check-lecture-color-browser.mjs',
      'scripts/check-lecture-presenter-browser.mjs', 'scripts/check-lecture-presenter-apps-browser.mjs',
      'scripts/check-lecture-sim-parts-browser.mjs',
    ],
    paths: [
      'assets/js/lesson-start.js', 'experiments/fast-sim/examples/anti-windup.evlm',
      'assets/js/lecture/embedded/', 'tests/browser/mirror-webgl.html',
      'tests/browser/mirror-webgl.js', 'tests/browser/mirror-frames.html',
      'tests/browser/mirror-frames.js', 'service-worker.js',
      'assets/js/offline.js', 'data/offline-manifest.json',
      'locales/', 'assets/css/main.css',
      'assets/css/lesson-view.css', 'data/lecture-apps/', 'data/lecture-script-engine.json',
      'simulators/digital-communications/entropy-coding/', 'simulators/digital-communications/digital-modulation/',
      'simulators/digital-communications/adaptive-streaming/', 'simulators/signal-processing/image-compression-dct/',
      'assets/js/lecture/', 'experiments/lecture-l2/',
    ],
  },
});

// Narrow only well-defined, feature-local paths. Their page is shared by many Chromium jobs, so
// the page import graph alone would unnecessarily select every FastSim job. Node selection is unaffected.
// New/unknown/shared paths do not use this override; deletions always fail closed.
export const BROWSER_SCOPED = Object.freeze([
  {paths: ['experiments/fast-sim/tour/'],
    groups: ['canvas-fastsim-tour', 'canvas-fastsim-offline']},
  {paths: ['experiments/fast-sim/help.html', 'experiments/fast-sim/help.js', 'experiments/fast-sim/help.css',
    'experiments/fast-sim/help-locales.json', 'assets/js/help/components/fastsim/'],
    groups: ['canvas-fastsim-offline', 'canvas-fastsim-tour']},
]);

// A selected extensive check normally runs smoke on a PR. These direct changes require full coverage even in a PR.
// Shared/unmapped/removed changes and all main/weekly/manual runs also require every extensive check.
export const BROWSER_FULL = Object.freeze({
  'canvas-fastsim-offline': [
    'scripts/check-fastsim-offline-browser.mjs', 'scripts/build-offline-manifest.mjs', 'scripts/update-sw-version.mjs',
    'data/offline-manifest.json', 'service-worker.js', 'assets/js/offline.js', 'assets/js/fastsim/', 'assets/js/evlm/',
    'assets/js/c-compiler/', 'experiments/fast-sim/examples.js', 'experiments/fast-sim/examples/', 'locales/',
    'experiments/fast-sim/help.html', 'experiments/fast-sim/help.js', 'experiments/fast-sim/help-locales.json',
    'assets/js/help/components/fastsim/',
  ],
  'canvas-fastsim-tour': [
    'scripts/check-fastsim-tour-browser.mjs', 'scripts/check-guided-tour-browser.mjs', 'experiments/fast-sim/tour/',
    'assets/js/ui/guided-tour-core.js', 'assets/js/ui/guided-tour-text.js', 'assets/js/ui/guided-tour.js',
    'assets/css/guided-tour.css', 'assets/css/editor-shell.css', 'assets/css/main.css',
    'experiments/fast-sim/index.html', 'experiments/fast-sim/fast-sim.css', 'experiments/fast-sim/locales.json', 'locales/',
    'tests/browser/guided-tour-demo.html', 'tests/browser/guided-tour-demo.css',
  ],
});

// Above this share of the full Node suite's time a pull request runs every Node file, split into the full set of groups.
// Browser coverage is independent of this threshold.
export const FULL_SHARE = 0.6;
export const FULL_SHARDS = 4;
// Three serial lanes per GitHub runner match the previous default of three concurrent test files on a 4-core runner.
export const NODE_LANES = 3;
// Selective plans use one runner per this many estimated summed seconds, capped at FULL_SHARDS.
export const SPLIT_SECONDS = 150;
