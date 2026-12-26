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
    tests: /^(?:fastsim-|component-library\.|component-help\.|evlm-catalog\.)/, browser: ['canvas'],
  },
  scripts: {
    paths: ['assets/js/script/', 'experiments/scripts/', 'experiments/script-studio/', 'experiments/script-studio-poc/',
      'assets/js/math-notation/', 'assets/js/c-compiler/', 'experiments/c-wasm/', 'tests/script-studio/'],
    tests: /^(?:script-|c-)/, browser: ['scripts'],
  },
  spice: {
    paths: ['assets/js/circuits/', 'assets/js/schematic/', 'experiments/circuit-editor/', 'assets/js/editor/domains/'],
    tests: /^(?:spice-|circuit-|netlist-|xyce-|ltspice-|schematic-|linear-|nonlinear-|component-help\.)/, browser: ['canvas', 'solver'],
  },
  siso: {paths: ['simulators/control-systems/'], tests: /^(?:siso-|mrac-|laplace-|buck-pid)/},
  canvas: {
    paths: ['assets/js/editor/', 'assets/js/ui/canvas-workspace.js', 'assets/js/ui/simulation-types.js', 'assets/js/annotations/'],
    tests: /^(?:editor-|canvas-|circuit-editor-)/, browser: ['canvas'],
  },
  presenter: {paths: ['assets/js/presenter/', 'assets/presenter/'], tests: /^(?:presenter-|lecture-presenter\.)/, browser: ['scripts', 'lecture']},
  // Integrated simulators: the legacy tests read every page of simulators/ to check translations and full-page mode.
  legacy: {paths: ['simulators/'], tests: /^(?:legacy-|lesson-view\.|lecture-embedded-app\.)/},
  // The names of these files are only known when the test reads the catalog.
  lectureApps: {paths: ['data/lecture-apps/'], tests: /^lecture-embedded-app\./, browser: ['lecture']},
  electromagnetics: {paths: ['simulators/electromagnetics/', 'docs/validation/electrostatics.md', 'docs/validation/magnetostatics.md'], tests: /^(?:electrostatics|magnetostatics)\./},
});

// Browser checks, grouped by the pages they open. A group runs when a change reaches its pages or scripts (graph) or one of
// its paths; the jobs of checks.yml carry the same names.
export const BROWSER = Object.freeze({
  canvas: {
    pages: ['experiments/circuit-editor/index.html', 'experiments/fast-sim/index.html'],
    scripts: ['scripts/check-circuit-editor-browser.mjs', 'scripts/check-canvas-parity-browser.mjs', 'scripts/check-conductor-marks-browser.mjs', 'scripts/check-guided-tour-browser.mjs', 'scripts/check-fastsim-tour-browser.mjs', 'scripts/check-fastsim-libraries-browser.mjs', 'scripts/check-spice-libraries-browser.mjs'],
    paths: ['assets/css/'],
  },
  scripts: {
    pages: ['experiments/scripts/index.html'],
    scripts: ['scripts/check-script-studio-browser.mjs', 'scripts/check-worker-browser.mjs', 'scripts/bench-script-studio.mjs'],
    paths: ['scripts/lib/', 'tests/browser/', 'assets/css/'],
  },
  solver: {
    pages: ['scripts/benchmarks/browser.html', 'scripts/benchmarks/spice-browser.html', 'scripts/benchmarks/xyce-linear-browser.html'],
    scripts: ['scripts/check-worker-browser.mjs', 'scripts/vendor-spice-solver.mjs', 'scripts/vendor-spice-foundation.mjs',
      'scripts/vendor-spice-schematic.mjs', 'scripts/check-schematic-browser.mjs', 'scripts/benchmarks/check-browser.mjs'],
    paths: ['scripts/benchmarks/', 'simulators/electrical-circuits/', 'tests/browser/'],
  },
  // Applications in a lesson, inside its file or prepared by the teacher, and the editor offline: their frame, policy and worker only exist in a browser.
  lecture: {
    pages: ['experiments/lecture-l2/index.html', 'simulators/digital-communications/entropy-coding/index.html',
      'simulators/digital-communications/adaptive-streaming/index.html', 'simulators/signal-processing/image-compression-dct/index.html'],
    scripts: ['scripts/check-lecture-embedded-browser.mjs', 'scripts/check-lecture-app-setup-browser.mjs', 'scripts/build-lecture-apps.mjs', 'scripts/check-lecture-offline-browser.mjs', 'scripts/check-lecture-presenter-browser.mjs', 'scripts/check-lecture-presenter-apps-browser.mjs'],
    // Read when a lesson is saved, and not imported by any page.
    paths: ['assets/js/lecture/embedded/', 'tests/browser/mirror-webgl.html', 'tests/browser/mirror-webgl.js', 'tests/browser/mirror-frames.html', 'tests/browser/mirror-frames.js', 'service-worker.js', 'assets/js/offline.js', 'data/offline-manifest.json', 'locales/', 'assets/css/main.css', 'assets/css/lesson-view.css',
      'simulators/digital-communications/entropy-coding/', 'simulators/digital-communications/adaptive-streaming/',
      'simulators/signal-processing/image-compression-dct/'],
  },
});

// Above this share of the full suite's time a pull request runs everything, split into the full set of groups.
export const FULL_SHARE = 0.6;
export const FULL_SHARDS = 4;
// A selection estimated above this many seconds of summed file time (about a third of that in wall time) uses two groups.
export const SPLIT_SECONDS = 150;
