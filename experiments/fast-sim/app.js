import {guardReload} from '../../assets/js/ui/reload-guard.js?v=1.1.183';
import {createExampleLinks, exampleURL, requestedExample} from '../../assets/js/ui/example-links.js?v=1.1.183';
import {createCCompiler} from '../../assets/js/c-compiler/index.js';
import {simpleCSource, simpleCSignature, simpleCEntryPoints, bytesToBase64, simpleCDiagnostics} from '../../assets/js/fastsim/simple-c.js';
import {buildIntegratorPanel} from './integrator-panel.js';
import {buildFilterPanel} from './filter-panel.js';
import {AUTO_DOMAIN} from '../../assets/js/fastsim/blocks.js';
import {buildLutPanel} from './lut-panel.js';
import {buildFsmPanel} from './fsm-panel.js';
import {findFunction, ensureFunction, nlssSkeleton} from './script-functions.js';
import {findDefinition, describeOrigin} from '../../assets/js/editor/param-origin.js?v=1.1.183';
import {parseEngineeringQuantity, formatScientificNumber} from '../../assets/js/engineering-notation.js?v=1.1.183';
// EEVL FastSim (experimental page): block/circuit diagram editor + model tables + scripts + simulation settings + results, for the fast
// switched-systems simulator (docs/FAST-SIM.md). The diagram is the generic editor (assets/js/editor/) with the `fastsim` domain; the model
// is the `eevl-fastsim-model` JSON of section 3. The simulation runs in a module Worker (assets/js/fastsim/sim-worker.js). No eval, no innerHTML.
import {canDisable, createDocument, fromJSON, emptyState, componentPorts, descriptorPorts, endpointPosition, isGroupName, paramActiveByWhen} from '../../assets/js/editor/document.js?v=1.1.183';
import {isDrawingType} from '../../assets/js/editor/drawing.js?v=1.1.183';
import {whenActive} from '../../assets/js/fastsim/param-when.js';
import {createCommandStack} from '../../assets/js/editor/commands.js?v=1.1.183';
import {parseBundleDomain} from '../../assets/js/editor/conductors.js?v=1.1.183';
import {hasUniProfile, drawnPinMessage, groupsOf} from '../../assets/js/editor/port-profile.js?v=1.1.183';
import {FASTSIM_CATEGORIES, FASTSIM_DOMAIN_ID, LABEL_TYPES, vectorPinsOf} from '../../assets/js/editor/domains/fastsim.js?v=1.1.183';
import {METER_PALETTE_PREVIEW} from '../../assets/js/editor/meter-symbols.js?v=1.1.183';
import {buildThermalPanel} from '../../assets/js/editor/domains/fastsim-thermal-panel.js?v=1.1.183';
import {sepLibrary, compatibility, profileCompatibility, defaultVariant, contextualSymbol, SEP_REGION_TYPE, setSepProfileProvider} from '../../assets/js/editor/regions.js?v=1.1.183';
import {sepProfileProviderFor} from '../../assets/js/editor/sep-profile.js?v=1.1.183';
import {INSERT_DEFAULTS, uniParams, viewForRegion} from '../../assets/js/editor/view/region-interaction.js?v=1.1.183';
import {regionsOfState} from '../../assets/js/editor/region-component.js?v=1.1.183';
import {planRmsFigures} from '../../assets/js/fastsim/sep-rms-plots.js?v=1.1.183';
import {createSharedRunsView} from '../../assets/js/ui/saved-runs-shared.js?v=1.1.183';
import {rmsRunResult} from '../../assets/js/fastsim/sep-rms-result.js?v=1.1.183';
import {regionMessage} from '../../assets/js/editor/region-messages.js?v=1.1.183';
import {fastsimSymbolRenderer, refreshWidgetFaces} from '../../assets/js/editor/domains/fastsim-view.js?v=1.1.183';
import {channelOf, initialValue, isScope} from '../../assets/js/editor/widgets/contract.js?v=1.1.183';
import {isFastSimWidget, isFastSimCommand, contractTypeOf, scenarioCommands, widgetParamsOf, widgetSignalNames} from '../../assets/js/editor/domains/fastsim-widgets.js?v=1.1.183';
import {attachFaceController} from '../../assets/js/editor/widgets/face-controller.js?v=1.1.183';
import {controlPortItems} from '../../assets/js/editor/control-port-commands.js?v=1.1.183';
import {mountModeToggle} from '../../assets/js/editor/widgets/dom.js?v=1.1.183';
import {widgetRunState} from '../../assets/js/editor/widgets/run-state.js?v=1.1.183';
import {sinkState, seriesFromSnapshot, seriesFromResult} from '../../assets/js/editor/widgets/sink-feed.js?v=1.1.183';
import {setScriptPinInfo} from '../../assets/js/editor/domains/fastsim-script-pins.js?v=1.1.183';
import {mountCanvasToolbar, mountDrawingToolbar} from '../../assets/js/editor/view/toolbar.js?v=1.1.183';
import {createEditorView} from '../../assets/js/editor/view/editor-view.js?v=1.1.183';
import {componentHelpUrl} from '../../assets/js/help/component-help.js';
import {createFigurePanel} from '../../assets/js/ui/figures/figures.js?v=1.1.183';
import {tranWaveformSpec, acBodeSpec, curvesSpec} from '../../assets/js/circuits/analysis-figures.js';
import {strokeIcon} from '../../assets/js/ui/icons.js?v=1.1.183';
import {safeStore, resolveLanguage as resolveSavedLanguage, createThemeApplier} from '../../assets/js/ui/editor-prefs.js?v=1.1.183';
import {createPaletteCategories} from '../../assets/js/ui/palette-categories.js?v=1.1.183';
import {mountSimulationTypes, mountSimulationSummary, formatEventResolution} from '../../assets/js/ui/simulation-types.js?v=1.1.183';
import {initDockShell, stackChromePx} from '../../assets/js/ui/editor-shell.js?v=1.1.183';
import {mountConsolePanel} from '../../assets/js/ui/console-panel.js?v=1.1.183';
import {initMobile} from '../../assets/js/ui/editor-mobile.js?v=1.1.183';
import {estimateBytes} from '../../assets/js/ui/state-size.js?v=1.1.183';
import {createSavedRuns, snapshotRun, overlayRuns} from '../../assets/js/ui/saved-runs.js?v=1.1.183';

guardReload();
import {createSavedRunsPanel} from '../../assets/js/ui/saved-runs-panel.js?v=1.1.183';
import {createFigureGallery} from '../../assets/js/ui/figures/figure-gallery.js?v=1.1.183';
import {createComparePanel} from '../../assets/js/ui/compare-panel.js?v=1.1.183';
import {createDocTabs} from '../../assets/js/ui/doc-tabs.js?v=1.1.183';
import {mountCanvasWorkspace, confirmCanvasClose, pickCanvasImage, saveCanvasProject} from '../../assets/js/ui/canvas-workspace.js?v=1.1.183';
import {enhanceIntegerField} from '../../assets/js/ui/int-stepper.js?v=1.1.183';
import {commandNames, isCommandNet} from './wire-style.js?v=1.1.183';
import {estimateMinTs} from '../../assets/js/fastsim/min-ts.js';
import {screenCurves, samplesCsv, pathCurve} from '../../assets/js/fastsim/scope-samples.js?v=1.1.183';
import {parseSignalText, signalCsv, fileOf, tableName} from '../../assets/js/fastsim/signal-file.js?v=1.1.183';
import {aliasMatches} from '../../assets/js/editor/palette-aliases.js?v=1.1.183';
import {createFolderPanel} from '../../assets/js/ui/folder-panel.js?v=1.1.183';
import {summarizeSignals, signalSeries} from '../../assets/js/fastsim/workspace-summary.js';
import {createWorkspacePanel} from './workspace-panel.js?v=1.1.183';
import {MODEL_FORMAT, MODEL_VERSION, MAX_FILE_BYTES, SIM_FIELDS, SIM_FLAGS, INTEGRATION_CHOICES, simulationTimes, newModel, checkModel, isNumericParam, runMessage, fileStem} from './model-core.js?v=1.1.183';
import {createModelPanel} from './model-panel.js?v=1.1.183';
import {bindAppsMenu, bindHeaderMenu} from '../../assets/js/ui/apps-menu.js';
import {createFontPicker, FONT_LABEL, FONT_SIZES, parseFont} from '../../assets/js/ui/font-preferences.js';
import {appendScriptLines} from '../../assets/js/ui/context-menu.js?v=1.1.183';
import {createAnalysisMenu} from '../../assets/js/ui/analysis-menu.js?v=1.1.183';
import {viewBoxToShow, sceneBox} from '../../assets/js/ui/workspace-origin.js?v=1.1.183';
import {fastSimOrigin} from '../../assets/js/fastsim/signal-origin.js?v=1.1.183';
import {createCodeEditor} from '../../assets/js/ui/code-editor.js?v=1.1.183';
import {createLibraryStore} from '../../assets/js/component-library/store.js';
import {createLibraryCatalog} from '../../assets/js/component-library/catalog.js';
import {fetchLibrary} from '../../assets/js/component-library/link.js';
import {createOfficialLibraries} from '../../assets/js/component-library/official.js';
import {fetchLinkedText, linkRevision, linkSource, pageLink, shareLink, besideFixed, besideLink, linkPath} from '../../assets/js/remote-file.js';
import {createOpenLinkDialog} from '../../assets/js/ui/open-link-dialog.js';
import {MAX_COMMANDS, MAX_SCENARIOS, RUN_SETTINGS, activeScenario, addScenario, changedFrom, complete, controlled, fold, followNames, isOff, offId, partsOf, releaseKey, removeScenario, renameScenario, rowsOf, sameValue, setCommands, setSave, settingsIn, snapshot, twin, unfold, updateScenario, valuesOf, valueText} from '../../assets/js/fastsim/scenarios.js';
import {createScenarioPanel} from './scenario-panel.js';
import {createContingencyPanel} from './contingency-panel.js';
import {openedBy} from '../../assets/js/fastsim/sep-contingency.js';
import {runScenarios, threadsToUse} from './scenario-runs.js';
import {circuitSign, createScenarioResults, fileName, resultsBudget, uniqueNames, valuesSign, writeFolders} from './scenario-results.js';
import {zipStore} from '../../assets/js/zip-store.js';
import {EEVL_VERSION, localDay, otherVersion, testedLabel, testedNow} from '../../assets/js/eevl-version.js';
import {createShareLinkDialog} from '../../assets/js/ui/share-link-dialog.js';
import {createLibraryVersionDialog} from '../../assets/js/ui/library-version-dialog.js';
import {comparable, copyText as copyBlockText, diffText} from '../../assets/js/evlm/library-update.js';
import {classifyChange} from '../../assets/js/evlm/compile-fastsim.js';
import {collectFilesAsync, fileRefs, isLink} from '../../assets/js/evlm/files.js';
import {isFolderOnly, packModel, packRemoteFiles, remoteFiles} from '../../assets/js/evlm/pack.js';
import {sha256Text} from '../../assets/js/evlm/sha256.js';
import {localText} from '../../assets/js/component-library/format.js';
import {componentFromModel, missingPorts, readComponent, placeComponent, updateComponent, usedSubmodels} from '../../assets/js/fastsim/component-library.js';
import {choiceOf, placeText, updateText} from '../../assets/js/fastsim/component-text.js';
import {createLibraryPanel, updateNote} from '../../assets/js/ui/component-library-panel.js?v=1.1.183';
import {createSubmodelPanel} from './submodel-panel.js?v=1.1.183';
import {createSymbolMode} from './symbol-mode.js?v=1.1.183';
import {externalFromState, symbolDocument, symbolRefusal} from '../../assets/js/evlm/symbol-edit.js?v=1.1.183';
import {MAX_SYMBOL_DRAWINGS} from '../../assets/js/evlm/symbol-drawings.js';
import {copyText, createLockBar, mayEditParam, mayEditSimulation, mayRemoveProbe, originText, publicationState} from './protection.js?v=1.1.183';
import {createFastSimRegistry, subKeyOf, subTypeName, extractSubmodel, sameConnectivity, newSubmodel, renameSubmodel, reconcileModel, portsLost, submodelUsers, listSubPorts, KEY_RE} from '../../assets/js/fastsim/submodel.js';
import {DEFAULT_SIM, flattenModel, toNetlist} from '../../assets/js/fastsim/model.js';
import {basesReport, baseLabelPlan, basesView, formatVoltage} from '../../assets/js/editor/region-bases-model.js?v=1.1.183';
import {busbarNamer, busbarBaseInfo, basesWithBusbar} from '../../assets/js/editor/busbar-base.js?v=1.1.183';
import {createBaseLabelLayer} from './base-labels.js?v=1.1.183';
import {createRegionFlow} from './region-flow.js?v=1.1.183';
import {createVoltageColors} from './voltage-colors.js?v=1.1.183';
import {isFaultStudy, isFlowRegion, onlyFlowRegionsOf, needsColdStartNotice} from '../../assets/js/editor/region-flow-model.js?v=1.1.183';
import '../../assets/js/fastsim/pu-guard.js';   // the editor refuses a pu value for a member without a valid zone base (B5)
import {puIssues, regionsOf as puRegionsOf} from '../../assets/js/editor/region-pu-fields.js?v=1.1.183';
import {conversionToSI, rebaseConversion, formatConversion} from '../../assets/js/editor/region-conversions.js?v=1.1.183';
import {renderBasesPanel} from '../../assets/js/editor/view/region-bases-panel.js?v=1.1.183';
import {PROBE_VARS, passiveProbeVars, probeSignalNames, probeDomainOfPort} from '../../assets/js/fastsim/probe-vars.js';
import {createProbeLayer, probeGlyphSvg, netRef, netOfRef, probePin, freeName} from './probe-layer.js?v=1.1.183';
import {createLineImpedance} from './line-impedance.js?v=1.1.183';
import {createLiveBuffer, liveSignals} from '../../assets/js/fastsim/live-buffer.js?v=1.1.183';
import {EXAMPLES, EXAMPLE_CATEGORIES, fetchExample} from './examples.js?v=1.1.183';
import {createEvlmDocument, EvlmEditError} from '../../assets/js/evlm/edit.js';
import {modelIrregularities} from '../../assets/js/fastsim/text-model.js?v=1.1.183';
import {createSettleEdit} from '../../assets/js/fastsim/settle-edit.js';
import {evlmSaveText, writeDrawnWires, simulateBlock, diagramSteps} from '../../assets/js/evlm/fastsim-sync.js';
import {prepareDocumentRun} from '../../assets/js/evlm/fastsim-run.js';
import {formatCheck} from '../../assets/js/evlm/checks.js';
import {buildSimpleC} from '../../assets/js/fastsim/simple-c-build.js';
import {buildCFunction} from '../../assets/js/fastsim/c-function-build.js';
import {resolveFolderSources} from '../../assets/js/fastsim/folder-sources.js';
import {createCFunctionPanel} from './c-function-panel.js';
import {createBlackBoxPanel} from './blackbox-panel.js';
import {programmableBlocks} from '../../assets/js/fastsim/programmable-blocks.js';
import {superviseWorker} from '../../assets/js/workers/heartbeat.js';
/** The last run of each document ({ir, model}): Simulate takes only the numbers that changed into it (fastsim-run.js). */
const lastRuns = new WeakMap();
import {printEvlmModel} from '../../assets/js/evlm/fastsim-print.js';
import {componentModelCatalog, looksLikeComponentModel} from '../../assets/js/fastsim/component-models.js?v=1.1.183';
import {initFolderSearch} from '../../assets/js/ui/folder-search.js?v=1.1.183';
import {downloadBlob} from '../../assets/js/util.js?v=1.1.183';
import {registerPWA} from '../../assets/js/common.js';
import {setupOfflineButton} from '../../assets/js/offline.js';
import {setupCiteButton} from '../../assets/js/cite-button.js';
import {workCitations} from '../../assets/js/citation.js';
import {personName} from '../../assets/js/evlm/work.js';
import {createWorkDialog} from '../../assets/js/ui/work-dialog.js?v=1.1.183';
import {attachInheritTs} from './inherit-ts-panel.js';
import {estimateInheritedTs} from '../../assets/js/fastsim/inherit-ts-estimate.js';
import {parseRecord, serializeRecord, reduceRecord, inviteKind, parseTourLocation} from '../../assets/js/ui/guided-tour-core.js?v=1.1.138';
import {createMirrorPresenter} from '../../assets/js/presenter/mirror-presenter.js?v=1.1.107';
import {connectLesson, createLessonAsk, flowFromLesson, joinLessonGroup, lessonFigures, lessonFlow, lessonRun, lessonRunOf, readLessonStart} from '../../assets/js/lesson-start.js?v=1.1.184';

const LANGS = ['pt-BR', 'en', 'es'];
// In a slide of EEVL Lecture (?lesson=1): the lean view, which the lesson starts from the model and the figures it keeps (lesson-start.js).
const lessonStart = readLessonStart(location.search);
const devLayoutQuery = new URLSearchParams(location.search).get('devLayout');
const devLayout = !lessonStart && ['1', 'hierarchy'].includes(devLayoutQuery);
let devHierarchy = devLayout && devLayoutQuery === 'hierarchy';
// The profile belongs to the active tab, even before it has an EVLM document.
let tabHierarchy = devHierarchy;
// In a slide each frame shows one part of the simulation; the editor of the lesson (setup=1) keeps the whole application.
const LESSON_PARTS = ['circuit', 'figure', 'workspace', 'params'];
const lessonPartName = lessonStart && !lessonStart.setup ? (LESSON_PARTS.includes(lessonStart.part) ? lessonStart.part : 'circuit') : '';
const WORKER_URL = new URL('../../assets/js/fastsim/sim-worker.js', import.meta.url);
const $ = (sel) => document.querySelector(sel);
const el = (tag, props = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const store = safeStore;
const FONT_KEY = 'eevl-fastsim-font';
let fontKey = parseFont(store.get(FONT_KEY));
function applyFont() {
  document.documentElement.style.setProperty('--eevl-code-font-size', `${FONT_SIZES[fontKey]}px`);
}
applyFont();

// ---------- i18n (per-app locales.json: {lang:{key:text}}, "{name}" placeholders, fallback en -> key) ----------
let locales = {en: {}}, lang = 'en';
const tr = (key, params = {}) => {
  const raw = locales[lang]?.[key] ?? locales.en?.[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
};
const i18n = {t: tr};
const resolveLanguage = () => resolveSavedLanguage(store, LANGS);
let drawingToolbar, workspaceToolbar;
function translateStatic() {
  document.documentElement.lang = lang;
  document.title = tr('pageTitle');
  for (const n of document.querySelectorAll('[data-m]')) if (!n.dataset.icon) n.textContent = tr(n.dataset.m);
  for (const n of document.querySelectorAll('[data-icon]')) {
    const label = tr(n.dataset.m), tip = n.dataset.mTip ? tr(n.dataset.mTip) : label;
    n.title = tip; n.setAttribute('aria-label', label);
  }
  for (const n of document.querySelectorAll('[data-m-title]')) n.title = tr(n.dataset.mTitle);
  for (const n of document.querySelectorAll('[data-m-ph]')) n.placeholder = tr(n.dataset.mPh);
  for (const n of document.querySelectorAll('[data-m-aria]')) n.setAttribute('aria-label', tr(n.dataset.mAria));
  drawingToolbar?.refreshLabels(lang);
  workspaceToolbar?.refreshLabels();
  consolePanel?.refreshLabels();
  document.dispatchEvent(new CustomEvent('languagechange'));   // the shared offline button re-reads its labels
}
const system = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = createThemeApplier(system);

// ---------- diagram editor ----------
const registry = createFastSimRegistry();
const doc = createDocument({domain: FASTSIM_DOMAIN_ID, registry});
const stack = createCommandStack(doc);
let modelLoads = 0;   // models loaded into the page (a file, a tab, an applied text): part of the revision of the AI chat
const modelRevision = () => `${projectTabs.activeId}:${projectTabs.revision}:${modelLoads}`;
/** Protected mode (protection.js): null in a free model. `loading`: the page itself is putting a model in the editor, which no lock stops. */
let lock = null, loading = 0, lockBar = null;
stack.setGuard((next) => {
  if (loading) return null;
  if (lock) { lockBar?.flash(); return tr('lock.refused'); }
  const why = symbolView && next ? symbolRefusal(next, doc.state) : null;   // a symbol takes only drawings and texts, up to its limit
  return why ? tr(why, {max: MAX_SYMBOL_DRAWINGS}) : null;
});
const whileLoading = (fn) => { loading++; try { return fn(); } finally { loading--; } };
/** True, with the reason said, when the open model is protected: for the changes that do not go through the command stack. */
function refuseLocked() { if (!lock) return false; say(tr('lock.refusedLong')); lockBar?.flash(); return true; }
let lastPlotNames = [], view, shell, mobile, figures, folder, wsPanel, lastResult = null, wsFig = 0, modelPanel, subPanel, codeEditor, textEditor, analysisMenu, textDirty = false, undrawn = null, textConfirm = null, evlmDoc = null, evlmGenerated = false, path = [], symbolView = false, symbolMode = null, activeType = null, model = newModel(), script = 'init', selectedKeys = [];
setSepProfileProvider(sepProfileProviderFor(() => model.submodels));   // D5: o perfil SEP que um componente personalizado declara (e que as peças sustentam) vale na região

/** Everything a run left in the page: results, workspace rows, figures, stats. The model and its inputs are not touched. */
let simStale = false;
function clearSimulationResults({silent = false} = {}) {
  runId++;
  const hadResults = $('#run-sim').disabled || lastResult || shownFigs.length || !$('#run-stats').hidden;
  if (worker || $('#run-sim').disabled) endRun();
  liveRun = null;
  lastResult = null; lastPlotNames = [];
  endCollect(); scopes.clear(); scopeData = null; widgetRunState.clear();   // the visualization widgets go back to blank
  window.__fastSimLastResult = null;
  syncSaveRun(); syncScriptRun();
  sigInfo = {};
  netMemo.state = null;
  $('#run-stats').hidden = true;
  clearReader(); wsPanel?.clear();
  if (figures && shownFigs.length) figures.apply({type: 'fig', ops: shownFigs.map((id) => ({op: 'close', id})), current: 0});
  shownFigs = []; wsFig = 0; simStale = false; scnShown = null;
  if (hadResults && !silent) say(tr('run.stale'));
}
/** An edit of the model or settings. A run in progress is cancelled and its partial output dropped; finished results of THIS tab are kept
 *  and marked as older than the edit (figure titles say so), until the next run replaces them. */
/** Shortest Ts among the sampled / PWM systems: estimated from the diagram while editing (debounced), exact (engine) after a run. */
let minTsEstimate = null, minTsExact = null, minTsTimer = 0;
function scheduleMinTs() {
  minTsExact = null;
  clearTimeout(minTsTimer);
  minTsTimer = setTimeout(() => { try { minTsEstimate = estimateMinTs(buildModel())?.Ts ?? null; } catch { minTsEstimate = null; } simulationSummary?.refresh(); }, 300);
}
function invalidateSimulationResults() {
  lessonModelEdited();
  scheduleMinTs(); refreshScenarios(); syncRegionFlow();
  if (worker || $('#run-sim').disabled) { clearSimulationResults(); return; }
  runId++;
  sigInfo = {}; netMemo.state = null;
  if (simStale || !(lastResult || shownFigs.length)) return;
  simStale = true;
  if (figures && shownFigs.length) {
    const {active, figures: open} = figures.exportState();
    const ops = open.filter((f) => shownFigs.includes(f.id)).map(({id, spec}) => ({op: 'set', id, spec: staleSpec(spec)}));
    if (ops.length) figures.apply({type: 'fig', ops, current: active});
  }
  say(tr('run.staleKept'));
}
const staleSpec = (spec) => ({...spec, sgtitle: [tr('run.staleFigure'), spec.sgtitle].filter(Boolean).join(' · ')});

/** Simulation state of a project tab (doc-tabs registerState): last result, figures and what the Workspace/stats show. */
let lastStatsArgs = null;
function captureSim() {
  const flow = regionFlow?.capture() ?? null;
  if (!figures || running() || !(lastResult || shownFigs.length || flow)) return null;
  return {flow, lastResult, figures: figures.exportState(), shownFigs: [...shownFigs], wsFig, nextFig, sigInfo, stale: simStale, stats: lastStatsArgs};
}
function restoreSim(state) {
  if (!figures) return;
  clearSimulationResults({silent: true});
  figures.importState(state?.figures ?? null);
  nextFig = state?.nextFig ?? 1; regionFlow?.restore(state?.flow);
  if (!state) { lastStatsArgs = null; renderCompare(); return; }
  lastResult = state.lastResult; window.__fastSimLastResult = lastResult;
  if (lastResult) showWorkspace(lastResult);
  shownFigs = [...state.shownFigs]; wsFig = state.wsFig; sigInfo = state.sigInfo ?? {}; simStale = !!state.stale;
  lastStatsArgs = state.stats ?? null;
  if (lastStatsArgs) showStats(...lastStatsArgs);
  netMemo.state = null; try { view.refresh(); } catch { /* the drawing refreshes with the next edit */ }
  renderCompare();
}

// Project tabs (assets/js/ui/doc-tabs.js): each open project keeps a snapshot of its model; the bar shows with two or more.
let exampleLinks;
/** Milestones the guided tour (tour/) can wait for; a plain document event, so nothing changes when the tour is not loaded. */
const tourEvent = (name) => document.dispatchEvent(new CustomEvent('fastsim:tour-event', {detail: name}));
let activeOrigin = null, tourTabId = null;
let onTabsChanged = () => {};   // the Compare tab lists the saved runs of the other tabs: it redraws when a tab opens, closes or is left (set where the Compare tab is built)
// The document of each tab that is not on the screen, with its drawing, its history and the text applied without a drawing. A snapshot is plain data (it is copied to duplicate a tab), so it
// holds only the key; the tab that comes back first takes the document, and a duplicate makes its own from the texts.
const keptDocuments = new Map();
let documentKey = 0;
// The selector applies only to new documents; editing or revisiting an open document keeps its profile.
const createLayoutDocument = (text, options = {}, hierarchy = tabHierarchy) => createEvlmDocument(text, {...options, ...(hierarchy === true && devLayout ? {hierarchy: true} : {})});
function keepDocument() {
  if (!evlmDoc) return null;
  for (const [k, kept] of keptDocuments) if (kept.evlmDoc === evlmDoc) keptDocuments.delete(k);
  keptDocuments.set(++documentKey, {evlmDoc, undrawn: appliedUndrawn() ? undrawn : null});
  if (keptDocuments.size > 40) keptDocuments.delete(keptDocuments.keys().next().value);   // of tabs already closed; one still open makes its document again
  return documentKey;
}
function takeDocument(snap) {
  tabHierarchy = devLayout && snap.evlmHierarchy === true;
  const kept = keptDocuments.get(snap.evlmKey);
  keptDocuments.delete(snap.evlmKey);
  if (kept) { ({evlmDoc, undrawn} = kept); return; }
  evlmDoc = snap.evlmText == null ? null : createLayoutDocument(snap.evlmText, {lang}); undrawn = null;
  if (snap.undrawnText != null) { const v = (evlmDoc ?? createLayoutDocument(snap.undrawnText, {lang})).setText(snap.undrawnText, {accept: () => false}); if (v.layout?.refused) undrawn = {text: snap.undrawnText, view: v}; }
}
const projectTabs = createDocTabs({onChange: id => { activeOrigin = id ?? null; exampleLinks?.select(id); onTabsChanged(); tourEvent('tab:changed'); }, host: document.getElementById('doc-tabs'), tr,
  alwaysShow:true, onNew:newModelAction,
  requestClose:(name) => confirmCanvasClose(name, lang), save:saveModelFile,
  capture: () => ({model:structuredClone(wholeModel()), path:[...path], symbolView, history:stack.captureSession(), viewport:view.getViewBox(), selection:view.getSelection(), script, textDraft:textEditor?.getText(), textDirty, lock, evlmText:evlmDoc?.drawnText ?? evlmDoc?.text ?? null, evlmGenerated, evlmHierarchy: tabHierarchy, undrawnText:appliedUndrawn() ? undrawn.text : null, evlmKey:keepDocument()}),
  restore: (snap) => {
    lock = null;
    loadModel(structuredClone(snap.model), tr('file.openUndo'), {silent: true});
    path = [...snap.path]; symbolView = path.length > 0 && !!snap.symbolView;
    if (path.length) showContext(tr('file.openUndo'));
    stack.restoreSession(snap.history);
    view.setViewBox(snap.viewport); view.setSelection(snap.selection);
    const role = snap.script === 'reader' ? 'post' : snap.script, scripts = tabLists.scripts;   // the analysis comes back with the lock, below
    if (scripts) scripts.select(scripts.tabs.find((t) => t.dataset.script === role)); else { script = role; showScript(); }
    textEditor?.setText(snap.textDraft ?? ''); textDirty = snap.textDirty;
    evlmGenerated = !!snap.evlmGenerated; takeDocument(snap);   // after setText: the text applied without a drawing is the one of this tab, never another's
    setLock(snap.lock ?? null); leaveAutoOp();
  },
  isPristine: () => !path.length && !doc.state.components.length && !model.netlist && !textDirty});
const typeLabel = (name) => { const s = tr('type.' + name); return s === 'type.' + name ? registry.getType(name).label : s; };
const defaultParams = (d) => Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
/** Miniatura do item; `region` (a Região SEP ativa) dá a ela o símbolo do contexto, o mesmo que o componente terá no Canvas. */
function previewSvg(name, region = null, reg = registry, extra = null, {icon = true} = {}) {
  const d = reg.getType(name), pv = METER_PALETTE_PREVIEW[name] ?? null, out = fastsimSymbolRenderer({id: 'P', type: name, domainId: d.domainId, position: {x: 0, y: 0}, rotation: pv?.rotation ?? 0, mirror: false, params: {...defaultParams(d), ...(region || compatibility(name, null).reason === 'needs-region' ? INSERT_DEFAULTS[name] : null), ...(region && hasUniProfile(name) && (compatibility(name, null).reason === 'needs-region' || viewForRegion(region) === 'uni') ? (viewForRegion(region) === 'uni' ? uniParams(name) : {view: 'conv'}) : {}), ...(region && viewForRegion(region) === 'uni' && subKeyOf(name) !== null && d.singleFrame === true ? {view: 'uni'} : {}), ...pv?.params, ...extra}}, {...(region ? {region} : {}), icon});   // `icon`: a submodel's own palette picture, when it writes one
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), m = 6;
  svg.setAttribute('viewBox', `${out.bbox.x - m} ${out.bbox.y - m} ${out.bbox.w + 2 * m} ${out.bbox.h + 2 * m}`);
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false'); svg.append(out.node);
  return svg;
}
const CAT_KEY = 'eevl-fast-sim-categories';
/** Collapsed categories {id: true}; remembered per viewer. Without a saved state only the first category is open. */
let catState = (() => { try { const o = JSON.parse(store.get(CAT_KEY)); if (o && typeof o === 'object') return o; } catch { /* default */ } return null; })();
const saveCats = () => store.set(CAT_KEY, JSON.stringify(catState));
const {applyCats, filterPalette, toggleAllCats, groups: paletteGroups} = createPaletteCategories({$, tr, getCatState: () => catState, saveCats, aliasMatches, groups: {store, key: 'eevl-fast-sim-hidden-groups'}});
/** "Conversores": starts as an identified three-phase bundle (Agrupar fases A, B, C); the Type menu of the inspector swaps it for Separar. */
const CONVERTER_PRESET = Object.freeze({n: 3, as: 'bundle', conductors: 'ABC'});
function addCategory(box, id, title, items) {
  const sec = el('section', {class: 'fs-cat', 'data-cat': id}), grid = el('div', {class: 'ce-palette-list', id: 'fs-grid-' + id});
  const h = el('h3'), b = el('button', {type: 'button', class: 'fs-cat-btn', 'aria-controls': grid.id, 'aria-expanded': 'true', id: 'fs-cat-' + id});
  b.append(el('span', {class: 'fs-cat-ico'}), el('span', {class: 'fs-cat-name'}, title), el('span', {class: 'fs-cat-count'}, String(items.length)));
  b.addEventListener('click', () => { catState[id] = !catState[id]; saveCats(); applyCats(); });
  h.append(b); sec.append(h, grid);
  let lastGroup = null;
  if (id === 'sep') grid.append(el('p', {class: 'fs-sep-ctx', id: 'sep-context', role: 'status'}, sepContextText()), el('p', {class: 'fs-sep-ctx fs-sep-note'}, tr('sep.note')));
  for (const {name, label, special, group, groupLabel, disabled, reason, preset, sepId} of items) {
    if (group && group !== lastGroup) { lastGroup = group; grid.append(el('h4', {class: 'fs-sub', 'data-group': group}, groupLabel)); }
    const p = el('button', {type: 'button', class: 'ce-pal', 'data-type': name ?? '', 'aria-pressed': String(activeType === name)});
    if (group) p.setAttribute('data-sep-item', '1');
    if (sepId === 'converters') p.dataset.sepId = sepId;
    if (preset) p.dataset.preset = JSON.stringify(preset);
    if (disabled) setPalOff(p, reason ?? '');
    try { if (name) p.append(special === 'probe' ? probeGlyphSvg() : previewSvg(name, activeRegionObj(), registry, sepId === 'converters' ? CONVERTER_PRESET : null)); } catch (e) { console.warn('preview', name, e); }
    p.append(el('span', {}, label));
    const tip = special === 'probe' ? tr('palette.probeTip') : tr('tip.' + name);
    if (!disabled && name && tip !== 'tip.' + name) p.title = tip;
    if (special === 'probe') { p.setAttribute('aria-pressed', String(probeArmed)); p.addEventListener('click', () => { armProbeTool(); mobile?.toCanvas(); view.svg.focus({preventScroll: true}); }); grid.append(p); continue; }
    p.addEventListener('click', () => { if (p.getAttribute('aria-disabled') === 'true') { say(p.dataset.reasonText ?? ''); return; } const armed = p.dataset.armType || name; if (p.dataset.sepId === 'converters') pendingModel = {type: armed, params: CONVERTER_PRESET, converter: true}; else if (pendingModel?.converter) pendingModel = null; activeType = armed; view.setTool('insert', {type: armed, keep: !mobile?.isPhone(), preset: p.dataset.preset ? JSON.parse(p.dataset.preset) : null}); markPalette(); mobile?.toCanvas(); view.svg.focus({preventScroll: true}); });
    grid.append(p);
  }
  box.append(sec);
}
/**
 * Item da paleta indisponível no contexto atual: `aria-disabled` em vez de `disabled` (o botão nativo desabilitado sai do foco, não mostra o motivo ao teclado nem ao
 * toque). O botão continua na mesma posição, em cinza-claro; o motivo vai no `title`, em `aria-description` e na linha de status ao ativá-lo.
 */
function setPalOff(b, text) { b.classList.add('is-disabled'); b.setAttribute('aria-disabled', 'true'); b.dataset.reasonText = text; b.title = text; b.setAttribute('aria-description', text); b.setAttribute('aria-pressed', 'false'); }
function setPalOn(b, tip = '') { b.classList.remove('is-disabled'); b.removeAttribute('aria-disabled'); b.removeAttribute('aria-description'); delete b.dataset.reasonText; b.title = tip; }
/** Região SEP ativa (a da última interação do usuário) ou null: define o contexto da biblioteca. */
function activeRegionObj() { const id = view?.getActiveRegion?.(); return id ? regionsOfState(doc.state).regions.find((r) => r.id === id) ?? null : null; }
const reasonText = (code) => tr('sep.reason.' + code);
/** Itens da categoria SEP para o contexto atual (`sepLibrary`): grupos, itens inativos com o motivo, sem seletor global de visualização. */
function sepItems() {
  const region = activeRegionObj(), known = new Set(registry.typeNames({includeHidden: true}));
  const out = [];
  for (const {group, items} of sepLibrary(region, {known})) for (const it of items) {
    const type = it.variants?.[0] ?? it.ref;
    out.push({name: it.ref ? type : null, preset: it.preset ?? null, sepId: it.id, label: tr('sep.item.' + it.id), group, groupLabel: tr('sep.group.' + group),
      disabled: !it.enabled, reason: it.enabled ? '' : reasonText(it.reason)});
  }
  return out;
}
/** Atualiza a biblioteca ao mudar a região ativa ou as configurações dela: categoria SEP e itens conforme a análise (compatibilidade, com o motivo). */
function refreshSepContext() {
  const region = activeRegionObj(), sec = document.querySelector('.fs-cat[data-cat="sep"]');
  if (sec) {
    const was = catState?.sep;
    const box = sec.parentElement, fresh = document.createElement('div'); box.insertBefore(fresh, sec); sec.remove();
    addCategory(fresh, 'sep', tr('cat.sep'), sepItems()); while (fresh.firstChild) box.insertBefore(fresh.firstChild, fresh); fresh.remove();
    if (catState) catState.sep = was; applyCats();
  }
  applyPaletteContext(region);
}
/** Aplica o contexto da região ativa a TODOS os botões da paleta (compatibilidade, motivo, miniatura, bibliotecas e submodelos locais); também depois de reconstruir a paleta (idioma, biblioteca, submodelos). */
function applyPaletteContext(region = activeRegionObj()) {
  for (const b of document.querySelectorAll('.ce-pal[data-type]:not([data-sep-item])')) {
    const type = b.dataset.type; if (!type || type === PROBE_ITEM || !registry.hasType(type)) continue;
    // o botão é da FAMÍLIA: habilitado se há ao menos uma variante compatível; a ferramenta é armada com a primeira delas, ou com a trifásica no desenho unifilar (miniatura e inserção coincidem)
    const armed = type === SEP_REGION_TYPE ? (region ? null : type) : defaultVariant(type, region);
    const c = armed ? {ok: true} : type === SEP_REGION_TYPE ? {ok: false, reason: 'no-nesting'} : compatibility(type, region);
    if (armed) b.dataset.armType = armed; else delete b.dataset.armType;
    if (!c.ok) setPalOff(b, reasonText(c.reason)); else if (b.getAttribute('aria-disabled') === 'true') setPalOn(b, tr('tip.' + type) !== 'tip.' + type ? tr('tip.' + type) : '');
  }
  // as miniaturas dos itens com símbolo contextual passam a mostrar o símbolo do contexto atual (unifilar dentro de uma região)
  for (const b of document.querySelectorAll('.ce-pal[data-type]')) {
    const type = b.dataset.type, svg = b.querySelector('svg'), shown = b.dataset.armType || type;
    if (!type || type === PROBE_ITEM || !svg || !registry.hasType(shown) || (contextualSymbol(shown, {id: 'probe'}).context !== 'unifilar' && !hasUniProfile(shown) && (b.dataset.thumb ?? type) === shown)) continue;
    try { svg.replaceWith(previewSvg(shown, region, registry, b.dataset.sepId === 'converters' ? CONVERTER_PRESET : null)); b.dataset.thumb = shown; } catch (e) { console.warn('preview', shown, e); }
  }
  syncLibraryButtons(region);
  filterPalette();
}
let sepKey = '';
/** Só reconstrói a biblioteca quando muda o contexto: a região ativa, o modo, a análise ou a representação dela. */
function syncSepContext() { const r = activeRegionObj(), key = r ? `${r.id}|${r.mode}|${r.analysis}|${r.representation}|${r.drawing}` : ''; if (key !== sepKey) { sepKey = key; refreshSepContext(); } syncSepBases(); syncBaseLabels(); syncRegionFlow(); syncPuIssues(); }
let netlistMemo = null;
const isElectricalPin = (type, pin, params) => { const d = registry.hasType(type) ? registry.getType(type) : null; return !!d && descriptorPorts(d, params).some((p) => p.id === pin && p.domain === 'electrical'); };
/** Relatório de bases de uma região sobre a rede do documento atual (a netlist é refeita só quando o documento muda); null se a rede não pode ser montada. */
/** Netlist ao vivo do documento atual (uma por estado). */
function liveNetlist() {
  if (!netlistMemo || netlistMemo.state !== doc.state) netlistMemo = {state: doc.state, netlist: toNetlist({diagram: doc.toJSON()}, registry, {live: true})};
  return netlistMemo.netlist;
}
/** Nome da barra desenhada (busbar) de um pino, para o painel "Bases e zonas"; sem barras ou com a netlist falhando, nenhum pino tem nome. */
function busNamerNow() { try { return busbarNamer(doc.state, registry, liveNetlist()); } catch { return () => null; } }
/** Propriedades da barra desenhada: tensão de base da zona dela. Escreve na lista `bases` da região, a mesma do painel "Bases e zonas". */
function buildBusbarBasePanel(comp, {h, t}) {
  if (comp.type !== 'busbar') return null;
  let netlist, info;
  try { netlist = liveNetlist(); info = busbarBaseInfo(doc.state, registry, comp.id, {regions: regionsOfState(doc.state).regions, netlist, reportOf}); } catch (e) { console.warn('busbar base', e); return null; }
  const box = h('div', {class: 'fs-bus-base'}, h('h4', {class: 'eev-param-group', text: t('bus.base.title')}));
  if (!info.region) { box.append(h('p', {class: 'eev-field-hint', role: 'status', text: t('bus.base.noregion')})); return box; }
  const k = info.region.units?.voltage === 'V' ? 1 : 1e3, unit = k === 1 ? 'V' : 'kV', id = `bus-base-${comp.id}`;
  const input = h('input', {id, type: 'number', step: 'any', min: '0', class: 'eev-input', value: info.manual === null ? '' : Number(info.manual / k), 'aria-label': `${t('bus.base.title')} (${unit})`});
  box.append(h('label', {for: id, class: 'eev-field-hint', text: `${unit}: `}), input, h('p', {class: 'eev-field-hint', text: t('bus.base.hint', {region: info.region.id})}));
  const zone = h('p', {class: 'eev-field-hint', role: 'status', 'data-zone': ''});
  const showZone = () => { zone.textContent = info.Vb === null ? t('bus.base.nozone') : t('bus.base.zone', {vb: formatVoltage(info.Vb, unit), source: tr('bases.source.' + info.source)}); };
  showZone(); box.append(zone);
  input.addEventListener('change', () => {
    const raw = input.value.trim(), v = raw === '' ? null : Number((Number(raw) * k).toPrecision(12));
    if (v !== null && !(Number.isFinite(v) && v > 0)) { input.value = info.manual === null ? '' : Number(info.manual / k); say(t('bus.base.invalid')); return; }
    try { stack.setParam(info.region.id, 'bases', basesWithBusbar(info.region, info, netlist, v)); } catch (e) { say(e.message); input.value = info.manual === null ? '' : Number(info.manual / k); return; }
    try { netlist = liveNetlist(); info = busbarBaseInfo(doc.state, registry, comp.id, {regions: regionsOfState(doc.state).regions, netlist, reportOf}); showZone(); } catch (e) { console.warn('busbar base', e); }   // a janela segue aberta; só a linha da zona muda
  });
  return box;
}
function reportOf(region) {
  try {
    if (!netlistMemo || netlistMemo.state !== doc.state) netlistMemo = {state: doc.state, netlist: toNetlist({diagram: doc.toJSON()}, registry, {live: true})};
    return basesReport(region, netlistMemo.netlist, {lang, isElectrical: isElectricalPin});
  } catch (e) { console.warn('bases', e); return null; }
}
/** Valores em pu ou % que não valem agora (componente fora de região, região apagada, zona sem base): aviso imediato e persistente; a simulação para com o mesmo motivo. */
function syncPuIssues() {
  const box = $('#pu-issues');
  if (!box) return;
  let list = [];
  if (doc.state.components.some((c) => Object.values(c.params ?? {}).some((v) => typeof v === 'string' && /(pu|%)\s*$/i.test(v)))) {
    try {
      if (!netlistMemo || netlistMemo.state !== doc.state) netlistMemo = {state: doc.state, netlist: toNetlist({diagram: doc.toJSON()}, registry, {live: true})};
      list = puIssues(netlistMemo.netlist, puRegionsOf(doc.state.components), {lang, isElectrical: isElectricalPin});
    } catch (e) { console.warn('pu', e); }
  }
  box.hidden = !list.length;
  box.textContent = list.length ? `${tr('pu.issues')} ${list.map((i) => i.text).join(' ')}` : '';
}
/**
 * Tensão de base (V) de cada porta desenhada de uma região, para colorir por nível de tensão: a das bases declaradas (painel Bases e zonas) ou, sem elas, a nominal do último
 * fluxo de potência que convergiu. A porta agrupada do desenho unifilar vale pelo pino de fase de menor índice do grupo.
 */
function regionVoltage(region) {
  const report = reportOf(region), flow = regionFlow?.stateOf(region), nominal = new Map();
  if (flow?.result?.ok && !flow.stale) for (const b of flow.result.buses) if (b.Vnom) for (const pin of b.pins) nominal.set(pin, b.Vnom);
  return (componentId, portId) => {
    const c = doc.getComponent(componentId), pin = `${componentId}.${(c && groupsOf(c.type, c.params).find((g) => g.group === portId)?.pins?.[0]) ?? portId}`;
    return (report?.declared ? report.pins.get(pin)?.Vb : null) ?? nominal.get(pin) ?? null;
  };
}
let baseLabelLayer = null, baseLabelFrame = 0, voltageColors = null;
/** Fluxo de potência das Regiões SEP (region-flow.js): resultados por região, anotações sobre o desenho e painel. */
let regionFlow = null;
const flowRegions = () => regionsOfState(doc.state).regions.filter(isFlowRegion);
const isRmsRegion = (r) => r.mode === 'rms' && r.analysis === 'rms-dynamics';
const rmsRegions = () => regionsOfState(doc.state).regions.filter(isRmsRegion);
/** Região que o painel do fluxo mostra: a ativa ou, sem região ativa, a única do documento. */
function flowPanelRegion() { const r = activeRegionObj(), all = r ? [] : flowRegions(); return r ? (isFlowRegion(r) ? r : null) : all.length === 1 ? all[0] : null; }
function syncRegionFlow() {
  const box = $('#sep-flow'), r = path.length ? null : flowPanelRegion();
  analysisTypeButtons?.refresh(); regionFlow?.refresh();
  if (!box || !regionFlow) return;
  box.hidden = !r;
  if (r) { const key = isFaultStudy(r) ? 'sc.summary' : 'flow.summary', title = $('#sep-flow > summary'); title.dataset.m = key; title.textContent = tr(key); }
  if (!r || !box.open) return;
  const focused = document.activeElement?.id, body = $('#sep-flow-body');
  regionFlow.renderPanel(body, r);
  if (focused) body.querySelector(`#${CSS.escape(focused)}`)?.focus();
}
/** Rótulos de Vb sobre as barras das regiões com bases declaradas; agrupa várias mudanças seguidas em um só desenho. */
function syncBaseLabels() {
  if (!baseLabelLayer || baseLabelFrame) return;
  baseLabelFrame = requestAnimationFrame(() => {
    baseLabelFrame = 0;
    const labels = [];
    for (const r of regionsOfState(doc.state).regions) {
      if (!r.base || !(r.base.anchor || r.base.points.length || r.base.decisions.length)) continue;
      const report = reportOf(r);
      if (report?.declared) labels.push(...baseLabelPlan(r, report, (componentId, portId) => endpointPosition(doc.state, registry, {componentId, portId})));
    }
    baseLabelLayer.redraw(labels); regionFlow?.refresh(); voltageColors?.refresh();
  });
}
let basesSig = null;
/** Painel de bases e zonas da região ativa: só aparece com uma região ativa e só calcula aberto; reconstrói quando o documento ou o idioma mudam. */
function syncSepBases(force = false) {
  const box = $('#sep-bases'), r = activeRegionObj();
  if (!box) return;
  box.hidden = !r;
  if (!r) { basesSig = null; return; }
  if (!box.open) { basesSig = null; return; }
  if (!force && basesSig && basesSig.state === doc.state && basesSig.lang === lang && basesSig.id === r.id) return;
  basesSig = {state: doc.state, lang, id: r.id};
  const isElectrical = (type, pin, params) => { const d = registry.hasType(type) ? registry.getType(type) : null; return !!d && descriptorPorts(d, params).some((p) => p.id === pin && p.domain === 'electrical'); };
  const {report, conversions: conv, error} = basesView(r, () => toNetlist({diagram: doc.toJSON()}, registry, {live: true}), {lang, isElectrical});   // uma só compilação; se falha, o painel segue sem relatório
  if (error) console.warn('bases', error);
  const body = $('#sep-bases-body'), focused = document.activeElement?.id;
  const siText = (v) => String(Number(v.toPrecision(10)));   // os parâmetros R, L e C do FastSim são texto (aceitam expressões)
  const guard = (fn) => { try { fn(); } catch (e) { say(e.message, 'error'); } };
  const save = (list) => stack.setParam(r.id, 'conversions', JSON.stringify(list.map(formatConversion)));
  const actions = {
    // aplica o parâmetro em SI e guarda a origem na mesma operação (um único desfazer)
    register: (id, value, unit) => guard(() => {
      const cand = conv?.candidates.find((c) => c.id === id); if (!cand || cand.Vb === null || cand.Sb === null) throw new Error(tr('conv.nobase'));
      const c = {component: id, param: cand.param, value, unit, Sb: cand.Sb, Vb: cand.Vb}, si = conversionToSI(c, cand.type, {fNom: r.fNom});
      if (si === null || !Number.isFinite(si)) throw new Error(tr('conv.invalid'));
      stack.transaction('conversão para pu', () => { stack.setParam(id, cand.param, siText(si)); save([...(r.conversions ?? []).filter((x) => !(x.component === id && x.param === cand.param)), c]); });
    }),
    // base mudou: `physical` refaz o número em pu e conserva o valor físico; `reinterpret` conserva o número em pu e muda o parâmetro
    rebase: (index, mode) => guard(() => {
      const row = conv?.rows.find((x) => x.index === index), cand = row && conv.candidates.find((c) => c.id === row.conversion.component);
      if (!row || !cand || cand.Vb === null) throw new Error(tr('conv.nobase'));
      const next = rebaseConversion(row.conversion, {Sb: cand.Sb, Vb: cand.Vb}, {mode}), list = (r.conversions ?? []).map((x, i) => (i === index ? next : x));
      stack.transaction('rebase de conversão', () => {
        if (mode === 'reinterpret') { const si = conversionToSI(next, cand.type, {fNom: r.fNom}); if (si === null || !Number.isFinite(si)) throw new Error(tr('conv.invalid')); stack.setParam(cand.id, cand.param, siText(si)); }
        save(list);
      });
    }),
    remove: (index) => guard(() => save((r.conversions ?? []).filter((_, i) => i !== index))),
  };
  renderBasesPanel(body, {region: r, report, tr, conversions: conv, actions, busOf: busNamerNow(), busbars: doc.state.components.filter((c) => c.type === 'busbar').map((c) => c.id), setParam: (name, value) => { try { stack.setParam(r.id, name, value); } catch (e) { say(e.message, 'error'); } }});
  if (focused) body.querySelector(`#${CSS.escape(focused)}`)?.focus();
}
const sepContextText = () => { const r = activeRegionObj(); return r ? tr('sep.context.region').replace('{id}', r.id) : tr('sep.context.none'); };
function buildPalette() {
  const box = $('#palette'); box.replaceChildren();
  if (symbolView) { box.append(el('p', {class: 'ce-hint fs-symbol-hint'}, tr('sym.paletteHint'))); return; }
  if (!catState) catState = Object.fromEntries(FASTSIM_CATEGORIES.slice(1).map((c) => [c.id, true]));
  for (const cat of FASTSIM_CATEGORIES) addCategory(box, cat.id, tr('cat.' + cat.id), [...cat.types, ...(cat.id === 'io' ? [PROBE_ITEM] : [])].map((name) => name === PROBE_ITEM ? {name, special: 'probe', label: tr('palette.probe')} : ({name, label: name === 'saturation' ? tr('palette.nonlinear') : name === 'abc2dq' ? tr('palette.clarkepark') : name === 'real2complex' ? tr('palette.complex') : typeLabel(name)})));
  // Sistemas Elétricos de Potência (SEP): categoria permanente; nesta etapa só a própria Região SEP (a biblioteca unifilar completa vem da A4)
  addCategory(box, 'sep', tr('cat.sep'), sepItems());
  for (const e of libraries.entries) if (e.enabled && e.library?.components.some(forFastSim)) addLibraryCategory(box, e);
  const subKeys = Object.keys(model.submodels ?? {}).filter((k) => registry.hasType(subTypeName(k)));
  if (subKeys.length) addCategory(box, 'submodels', tr('cat.submodels'), subKeys.map((k) => ({name: subTypeName(k), label: k})));
  applyPaletteContext();
}
// ---------- component libraries (docs/EVLIB.md): one palette category per library; placing a component copies it into the model ----------
const libraries = createLibraryCatalog({store: createLibraryStore()});
let libraryPanel = null, placedFromLibrary = null;
const readComponents = new Map();   // component text -> what readComponent says of it, with its preview registry
function libraryComponent(text) {
  let r = readComponents.get(text);
  if (!r) {
    try { r = readComponent(text, {lang}); } catch (e) { r = {ok: false, submodels: {}, problems: [{line: 1, message: String(e?.message ?? e)}]}; }
    if (readComponents.size > 500) readComponents.clear();
    readComponents.set(text, r);
  }
  return r;
}
const forFastSim = (c) => c.simulators.includes('fastsim');   // the others have a model for EEVL Spice only
const libraryCatId = (id) => 'lib:' + id;
/** A component is read and drawn when its button is about to show: a palette with hundreds of them opens as fast as an empty one. */
const libraryPreviews = new IntersectionObserver((seen) => {
  for (const {isIntersecting, target: b} of seen) {
    if (!isIntersecting) continue;
    libraryPreviews.unobserve(b);
    const c = libraries.entries.find((e) => e.id === b.dataset.library)?.library?.components.find((x) => x.name === b.dataset.component);
    if (!c || !b.isConnected) continue;
    const r = libraryComponent(c.text);
    if (!r.ok) { b.disabled = true; b.classList.add('is-disabled'); b.title = r.problems[0] ? libraryPanel?.problemText(r.problems[0]) ?? '' : ''; continue; }
    try { r.registry ??= createFastSimRegistry(r.submodels); b.prepend(previewSvg(subTypeName(r.key), null, r.registry)); } catch (e) { console.warn('preview', c.name, e); }
  }
}, {rootMargin: '200px'});
/** The category of a library. */
function addLibraryCategory(box, entry) {
  const id = libraryCatId(entry.id), title = localText(entry.library.title, lang, entry.library.name);
  addCategory(box, id, title, []);
  const sec = box.lastElementChild, grid = sec.querySelector('.ce-palette-list');
  sec.classList.add('fs-lib'); sec.querySelector('.fs-cat-count').textContent = String(entry.library.components.filter(forFastSim).length);
  sec.querySelector('.fs-cat-btn').title = tr('lib.categoryTip', {name: title});
  for (const c of entry.library.components.filter(forFastSim)) {
    const label = localText(c.title, lang, c.name), b = el('button', {type: 'button', class: 'ce-pal', 'data-type': `${id}/${c.name}`, 'data-library': entry.id, 'data-component': c.name, 'aria-pressed': 'false'});
    b.append(el('span', {}, label)); b.title = [localText(c.description, lang), tr('lib.placeTip', {name: label})].filter(Boolean).join('\n');
    b.dataset.tip = b.title;
    b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') === 'true') { say(b.dataset.reasonText ?? ''); return; } placeFromLibrary(entry, c, label); });
    grid.append(b);
  }
  for (const b of grid.children) libraryPreviews.observe(b);
  syncLibraryButtons(activeRegionObj());
}
/** O perfil SEP conferido de um componente de biblioteca (lido uma vez por botão), ou null: sem declaração, ou uma que as peças não sustentam. */
const libraryProfiles = new WeakMap();
function libraryProfile(b) {
  if (libraryProfiles.has(b)) return libraryProfiles.get(b);
  const c = libraries.entries.find((e) => e.id === b.dataset.library)?.library?.components.find((x) => x.name === b.dataset.component);
  let p = null;
  try { const r = c ? libraryComponent(c.text) : null; p = r?.ok ? sepProfileProviderFor(() => r.submodels)(subTypeName(r.key)) : null; } catch { p = null; }
  libraryProfiles.set(b, p);
  return p;
}
/** D5: com uma região ativa, um componente de biblioteca fica em cinza com o motivo, salvo se declara um perfil SEP conferido que sirva à região; fora dela, volta ao normal. */
function syncLibraryButtons(region) {
  for (const b of document.querySelectorAll('.ce-pal[data-library]')) {
    const k = region ? profileCompatibility(libraryProfile(b), region) : {ok: true};
    if (!k.ok) setPalOff(b, reasonText(k.reason)); else if (b.getAttribute('aria-disabled') === 'true') setPalOn(b, b.dataset.tip ?? '');
  }
}
/** Copies one component (and only what is inside it) into the model's submodels and arms the insertion of an instance. */
const provenanceOf = ({id, library: lib, origin = ''}, c, r) => ({library: id, title: localText(lib.title, lang, lib.name), version: lib.version, component: c.name, sha256: r.sha256,
  ...(lib.authors.length ? {authors: lib.authors.map(personName).join('; ')} : {}), ...(lib.license ? {license: lib.license} : {}), ...(origin ? {origin} : {})});
const libraryError = (e) => libraryPanel.problemText(e?.kind ? {kind: e.kind, params: e.params} : {message: String(e?.message ?? e)});
/**
 * A component with choices (`variants`, a structural parameter, `component(...)`) lives in the model's text, which holds all of them: the
 * diagram's changes are written there first, `change(doc)` puts the block in, and from then on the document is a text whose lines are kept.
 * Returns what `change` returned, or null with the reason said.
 */
function changeText(change) {
  if (modelEvlmText({withDraft: false}) === null) return null;
  const wasGenerated = evlmGenerated;
  try {
    // a text just printed may name things in its own way: the diagram is then drawn from it, so that the next changes find their lines
    if (wasGenerated && diagramSteps(evlmDoc.view, wholeModel(), {lang}).steps.length) loadModel(checkModel(evlmDoc.view.model).model, tr('file.openUndo'));
    const r = change(evlmDoc);
    evlmGenerated = false; showDocumentText();
    return r;
  } catch (e) { say(libraryError(e)); return null; }
}
/** The submodels of a view, ready for the page. */
const subsOfView = (v, keys) => Object.fromEntries(keys.map((k) => [k, normalizeSub(structuredClone(v.model.submodels[k]))]));
/** The text as Save would write it now, read from a copy; null when the model has no text of its own. */
function writtenView() {
  if (!textView()) return null;
  const create = (t) => createLayoutDocument(t, {lang});
  return create(evlmSaveText({doc: create(evlmDoc.text), generated: false, model: wholeModel(), lang, create, print: (m) => printEvlmModel(m).text}).text).view;
}
/** Changes the copy `key` for the one the library has now. The instances keep their wires and the values of the parameters that still exist. */
function updateCopy(key, {entry, component: c}) {
  if (refuseLocked()) return false;
  if (path.length) { say(tr('lib.updateRoot')); return false; }
  const r = libraryComponent(c.text), name = localText(c.title, lang, c.name);
  if (!r.ok) { say(libraryPanel.problemText(r.problems[0])); return false; }
  captureContext();
  const byText = r.choices || choiceOf(textView()?.ir, [key, ...usedSubmodels(model.submodels, key)]), missing = byText ? missingPorts(model.submodels[key], r) : [];
  const u = !byText ? updateComponent(model, key, r, provenanceOf(entry, c, r)) : missing.length ? {missing} : changeText((d) => { const {view: v} = updateText(d, key, r, provenanceOf(entry, c, r)); return {submodels: subsOfView(v, Object.keys(v.model.submodels))}; });
  if (!u) return false;
  if (u.missing) { say(tr('lib.updatePorts', {name, ports: u.missing.join(', ')})); return false; }
  if (!byText) for (const s of Object.values(u.submodels)) normalizeSub(s);
  model.submodels = u.submodels; registry.setSubmodels(model.submodels);
  const type = subTypeName(key), params = registry.getType(type).params;
  for (const m of [model, ...Object.values(model.submodels)]) for (const x of m.diagram?.components ?? []) if (x.type === type) x.params = Object.fromEntries(Object.entries(params).map(([k, d]) => [k, Object.hasOwn(x.params ?? {}, k) ? x.params[k] : d.default]));
  showContext(tr('lib.updateUndo', {name})); invalidateSimulationResults(); projectTabs.markDirty(); buildPalette(); subPanel?.refresh();
  say(tr('lib.updated', {name, version: entry.library.version}));
  return true;
}
function placeFromLibrary(entry, c, label) {
  if (refuseLocked()) return;
  const r = libraryComponent(c.text);
  if (!r.ok) { say(libraryPanel.problemText(r.problems[0])); return; }
  // D5: na região, só um componente que declara um perfil SEP conferido e que serve a ela; senão nada é copiado para o modelo
  const region = activeRegionObj(), fit = region ? profileCompatibility(sepProfileProviderFor(() => r.submodels)(subTypeName(r.key)), region) : {ok: true};
  if (!fit.ok) { say(reasonText(fit.reason)); return; }
  dropUnplaced();
  captureContext();
  const p = !r.choices ? placeComponent(model.submodels, r, provenanceOf(entry, c, r)) : changeText((d) => { const before = d.text, wasGenerated = evlmGenerated, x = placeText(d, r, provenanceOf(entry, c, r)); return {...x, before, wasGenerated, submodels: {...model.submodels, ...subsOfView(x.view, x.added)}}; });
  if (!p) return;
  if (path.some((k) => k === p.key || usedSubmodels(p.submodels, p.key).includes(k))) { say(tr('lib.err.insideItself', {name: label})); return; }
  if (!r.choices) for (const k of p.added) normalizeSub(p.submodels[k]);
  model.submodels = p.submodels; registry.setSubmodels(model.submodels);
  if (p.added.length) buildPalette();
  subPanel?.refresh();
  const type = subTypeName(p.key);
  activeType = type; view.setTool('insert', {type, keep: !mobile?.isPhone()}); markPalette(); mobile?.toCanvas(); view.svg.focus({preventScroll: true});
  placedFromLibrary = p.added.length ? {added: p.added, state: doc.state, model, ...(r.choices ? {text: {doc: evlmDoc, after: evlmDoc.text, before: p.before, wasGenerated: p.wasGenerated}} : {})} : null;
  say(tr(p.added.length ? 'lib.placing' : 'lib.placingAgain', {name: label}));
}
/** The insertion was given up before anything changed in the diagram: the copy it brought goes away with it. */
function dropUnplaced() {
  const p = placedFromLibrary; placedFromLibrary = null;
  if (!p || p.model !== model || p.state !== doc.state) return;
  const next = {...model.submodels}; for (const k of p.added) delete next[k];
  model.submodels = next; registry.setSubmodels(next); buildPalette(); subPanel?.refresh();
  const t = p.text;   // and its block leaves the text, when nobody wrote there meanwhile
  if (t && t.doc === evlmDoc && evlmDoc.text === t.after) { evlmDoc.setText(t.before); evlmGenerated = t.wasGenerated; showDocumentText(); }
}
/** The current text's own view of the model, when the diagram comes from an .evlm (what it says about loops and variants). */
const textView = () => (evlmDoc && !evlmGenerated && !evlmDoc.view.stale ? evlmDoc.view : null);
/** «Adicionar à biblioteca»: a submodel (`key`) or, with null, the main model itself. */
function addToLibrary(key) {
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  captureContext();
  const m = key === null ? model : model.submodels[key];
  if (!m) return;
  if (!listSubPorts(m).ports.length) { const t = tr('lib.err.noPorts'); subPanel.error(t); say(t); return; }
  subPanel.error('');
  libraryPanel.openAdd({name: key ?? (model.name || 'modelo'), title: m.title ?? {}, make: (name, title, libraryId) => {
    // a copy that goes back to its own library is that library's component again; one from another library keeps the credit
    const strip = (s) => { if (s?.provenance?.library !== libraryId) return s; const {provenance, ...rest} = s; void provenance; return rest; };
    const source = key === null ? strip(model) : {...model, submodels: {...model.submodels, [key]: strip(model.submodels[key])}};
    return componentFromModel(source, key, {name, title, view: writtenView()});
  }});
}
/** What the manager offers to add: the open submodel, or the main model when it has ports. */
function openModelForLibrary() {
  if (path.length) return {label: path.at(-1), add: () => addToLibrary(path.at(-1))};
  return doc.state.components.some((c) => c.type === 'port') ? {label: model.name || tr('sub.rootModel'), add: () => addToLibrary(null)} : null;
}
/** Os trabalhos a citar do modelo aberto e dos submodelos que ele usa, para o botão Citar. */
function worksToCite() {
  captureContext();
  return usedSubmodels(model.submodels ?? {}, null, model).map((k) => {
    const m = model.submodels[k], c = workCitations(citedModel(m, k));
    return {component: localText(m.title, lang, k), references: [...(c.paper ? [c.paper.text || c.paper.abnt] : []), ...c.references]};
  });
}
/** O que o modelo diz do próprio trabalho, para o botão Citar. `url`: onde o leitor o encontra, quando veio de um link ou dos exemplos. */
function citedModel(m = model, fallback = tr('sub.rootModel')) {
  const url = m !== model ? '' : lock?.kind === 'link' && lock.origin ? shareLink(location.href, lock.origin, {sha256: lock.sha256}) : lock?.kind === 'example' && activeOrigin ? exampleURL(location.href, activeOrigin) : '';
  return {title: localText(m.title, lang, m.name || fallback), component: m.name || fallback, work: m.work ? {...m.work, authors: (m.work.authors ?? []).map(personName)} : null, references: m.references ?? [], date: m.tested?.date ?? '', url};
}
/** Propriedades de um submodelo: a descrição dele e, se veio de uma biblioteca, de qual. */
function subInfoPanel(comp) {
  const key = subKeyOf(comp.type), m = key === null ? null : model.submodels?.[key], about = localText(m?.description, lang), o = m?.provenance;
  const works = m?.references ?? [];
  if (!about && !o && !works.length) return null;
  const box = el('div', {class: 'fs-sub-info'});
  if (about) box.append(el('p', {class: 'eev-field-hint', 'data-about': ''}, about));
  for (const work of works) box.append(el('p', {class: 'eev-field-hint', 'data-work': ''}, tr('lib.citeWork', {work})));
  if (o) box.append(el('p', {class: 'eev-field-hint', 'data-origin': ''}, [tr('lib.from', {component: o.component ?? key, title: o.title || o.library, version: o.version ?? '?'}), o.authors, o.license].filter(Boolean).join(' · ')));
  const newer = libraries.newerThan(o, (t) => libraryComponent(t).sha256);
  if (newer) box.append(updateNote({tr, version: newer.entry.library.version, run: () => { if (updateCopy(key, newer)) view.inspector.show(comp.id); }}));
  return box;
}
function mountLibraries() {
  libraryPanel = createLibraryPanel({tr, getLang: () => lang, catalog: libraries, groups: paletteGroups, fetchLink: fetchLibrary, official: createOfficialLibraries(), guideUrl: 'help.html#u-libraries', simulator: 'fastsim', say, check: libraryComponent, getOpenModel: openModelForLibrary,
    download: (name, text) => download(name, 'text/plain', text)});
  $('#palette-libraries').addEventListener('click', () => libraryPanel.open());
  let shown = false;   // without libraries, before and now, the palette is already right
  libraries.subscribe((entries) => { if (shown || entries.length) buildPalette(); shown = entries.length > 0; });
  document.addEventListener('languagechange', () => readComponents.clear());   // the problems are written in the page's language
  libraries.load().catch((e) => { console.warn('libraries', e); });
}
function markPalette() { for (const b of document.querySelectorAll('.ce-pal')) b.setAttribute('aria-pressed', String(b.dataset.type === PROBE_ITEM ? probeArmed : b.dataset.type === activeType)); }
function syncToolButtons() {
  const tool = view.getTool();
  for (const [id, t] of [['select', 'select'], ['wire', 'wire'], ['erase', 'erase']]) $('#tool-' + id).setAttribute('aria-pressed', String(tool === t));
  if (tool !== 'insert') { activeType = null; pendingModel = null; dropUnplaced(); }
  probeArmed = tool === 'pick';
  markPalette();
}
// ---------- wire probes (docs/FAST-SIM.md section 13) ----------
let probeLayer = null;
const probeList = () => (path.length ? [] : (model.probes ??= []));
function removeProbe(name) {
  if (!mayRemoveProbe(lock, name)) { refuseLocked(); return; }
  model.probes = probeList().filter((p) => p.name !== name);
  probeLayer.redraw(); say(tr('probe.removed', {name}));
}
const PROBE_ITEM = 'wire-probe';   // palette id of the Probe (not a diagram type: it arms the pick tool that creates the same `model.probes` entry as the wire menu)
let probeArmed = false;
/** The diagram net a pick on a wire, junction or pin belongs to, or null. */
function netOfHit(hit) {
  if (!hit) return null;
  const nets = doc.nets();
  if (hit.kind === 'segment' || hit.kind === 'vertex') return nets.find((n) => n.wires.includes(hit.wireId)) ?? null;
  if (hit.kind === 'port') return nets.find((n) => n.ports.some((q) => q.componentId === hit.componentId && q.portId === hit.portId)) ?? null;
  if (hit.kind === 'junction') { const w = doc.state.wires.find((x) => x.from?.junctionId === hit.id || x.to?.junctionId === hit.id); return w ? nets.find((n) => n.wires.includes(w.id)) ?? null : null; }
  return null;
}
/** A pick on a component pin of an electrical, mechanical or thermal port records all the variables of that port (probe-vars.js); signal pins and wires record the net. */
function pinProbe(hit) {
  const c = doc.getComponent(hit.componentId), port = c && componentPorts(registry, c).find((q) => q.id === hit.portId);
  const dom = c && !registry.getType(c.type).netLabel ? probeDomainOfPort(port) : null;
  return dom ? {ref: `${hit.componentId}.${hit.portId}`, vars: lock ? passiveProbeVars(dom, c.type) : [...PROBE_VARS[dom]], noCurrent: !!lock && dom === 'e' && !passiveProbeVars(dom, c.type).includes('i')} : null;   // protected: only what is read without a series sensor, which changes the circuit that is solved
}
/** Probe item of the palette: click a wire or a pin to put a probe there (the same probe as the wire menu "Probe this net"); stays armed until Esc. */
function armProbeTool() {
  if (path.length) { say(tr('probe.inSub')); return; }
  view.setTool('pick', {hint: tr('probe.hint'), onPick: (hit) => {
    const net = netOfHit(hit);
    if (!net) { say(tr('probe.pickNone')); return; }
    toggleProbeAt(net.id, hit.kind === 'port' ? pinProbe(hit) : null);
  }});
}
/** Marks the net as probed, or removes the probe it already has. */
function toggleProbeAt(netId, pin = null) {
  if (path.length) { say(tr('probe.inSub')); return; }
  const net = doc.nets().find((n) => n.id === netId); if (!net) return;
  const ref = pin?.ref ?? netRef(net, registry, doc);
  if (!ref) { say(tr('probe.noPort')); return; }
  const list = probeList(), ex = pin ? list.find((p) => p.net === ref) : list.find((p) => !p.vars && netOfRef(probePin(p), doc)?.id === netId);
  if (ex) { removeProbe(ex.name); return; }
  const p = {net: ref, name: freeName(net, list), ...(pin?.vars ? {vars: pin.vars} : {})};
  model.probes = [...list, p]; probeLayer.redraw(); say(tr(p.vars ? 'probe.addedVars' : 'probe.added', {name: p.name, net: ref, vars: p.vars?.join(', ')}) + (pin?.noCurrent ? ` ${tr('lock.noCurrent')}` : ''));
  tourEvent('probe:added');
}

// ---------- status, console ----------
const SIM_STATE_BUDGET = 100 * 1024 * 1024;   // bytes of results kept for the tabs that are not open (the least recently used lose theirs first)
const say = (text) => { $('#run-status').textContent = text; };
/** The bottom panel (assets/js/ui/console-panel.js, shared with Spice) has two tabs: Warnings (kind 'warn' | 'error': diagnostics, errors, simulation warnings; it also holds "Shortcuts and gestures") and Output (everything else: script output, run log, run statistics). */
let consolePanel;
const log = (text, kind = 'info') => consolePanel.log(text, kind);
const CONSOLE_HELP = [{titleKey: 'helpTitle', itemKeys: [1, 2, 3, 4, 5, 6, 7].map((i) => 'help.' + i)}];
function mountConsole() {
  consolePanel = mountConsolePanel({host: $('#panel-console'), tr, getLang: () => lang, getShell: () => shell, say, help: CONSOLE_HELP});
  consolePanel.outPane.append($('#run-stats'));
}

// ---------- model <-> UI ----------
/** The whole model as it is now: tables + scripts + settings + the diagram (the editor's own JSON). */
const ctxModel = () => (path.length ? model.submodels[path.at(-1)] : model);
/** The analysis of who reads the model (Scripts tab, «Minha análise»): it is of this project tab and never of the model. */
let readerCode = '';
const scriptText = (key, m = ctxModel()) => (key === 'reader' ? readerCode : m.scripts?.[key] ?? '');
/** The text of the editor goes to where it belongs: the script of the model `m`, or the reader's analysis. */
function keepScript(m = ctxModel()) {
  const text = codeEditor ? codeEditor.getText() : scriptText(script, m);
  if (script === 'reader') { readerCode = text; syncLockSoon(); } else m.scripts = {...m.scripts, [script]: text};
}
/** Copies the UI (tables, current script, diagram) into the model being edited: the root model or the open submodel. */
function captureContext() {
  const c = ctxModel();
  Object.assign(c, modelPanel.getTables(c));
  keepScript(c);
  if (symbolView) { c.external = externalFromState(doc.state, c.external, listSubPorts(c).ports.map((p) => p.name)); return c; }   // the Canvas holds the symbol: the circuit was kept when it was opened
  c.diagram = c.netlist ? null : doc.toJSON();   // netlist mode (text): the netlist is authoritative, there is no diagram to capture
  if (!path.length) { c.format = MODEL_FORMAT; c.version = MODEL_VERSION; }
  return c;
}
/** The whole model as it is now (the root model, also while a submodel is open: the root diagram was saved when the submodel was entered). */
function buildModel() { captureContext(); return model; }
/** The same, to be kept (a file, another tab): from inside a submodel, its instances follow the pins as they are now, as on the way out of it. */
const wholeModel = () => (path.length ? reconcileModel(buildModel()) : buildModel());
const normalizeSub = (s) => Object.assign(s, {constants: s.constants ?? {}, parameters: s.parameters ?? {}, states: s.states ?? {}, title: s.title ?? {}, description: s.description ?? {},
  scripts: {init: '', functions: '', post: '', ...(s.scripts ?? {})}, external: s.external ?? {ports: [], symbol: {}}, submodels: s.submodels ?? {}});
let analysisTypeButtons = null, simulationSummary = null;
/** Fields of the DC and AC analyses: [key, kind] with kind 'num' (text number), 'int', 'pick' (select filled when the dialog opens) or 'names' (signal names, empty = the probes). */
const AN_FIELDS = {dc: [['param', 'pick'], ['start', 'num'], ['stop', 'num'], ['points', 'int'], ['out', 'names']],
  ac: [['input', 'pick'], ['amp', 'num'], ['out', 'names'], ['fstart', 'num'], ['fstop', 'num'], ['points', 'int'], ['settle', 'int'], ['measure', 'int']]};
function analysisFields(host) {
  const typeSel = el('select', {id: 'sim-type', 'aria-describedby': 'sim-type-hint'}), hint = el('p', {class: 'ce-hint', id: 'sim-type-hint'});
  for (const k of AN_TYPES) typeSel.append(el('option', {value: k}, tr('an.' + k)));
  typeSel.value = an.type;
  const trow = el('div', {class: 'ce-sim-field'}); trow.append(el('label', {for: 'sim-type'}, tr('sim.type')), typeSel, hint); host.append(trow);
  analysisTypeButtons = mountSimulationTypes(typeSel, {label:()=>tr('sim.type'), unavailable: {op: () => (flowRegions().length ? '' : tr('an.opNeedsRegion')), ...Object.fromEntries([...FUTURE_ANALYSES].map((k) => [k, () => tr('an.futureTip')]))}});
  for (const kind of ['dc', 'ac']) {
    const grp = el('fieldset', {class: 'ce-sim-group', id: 'sim-an-' + kind}); grp.append(el('legend', {}, tr('an.' + kind)));
    for (const [key, type] of AN_FIELDS[kind]) {
      const id = `sim-${kind}-${key}`, field = el('div', {class: 'ce-sim-field'});
      const input = type === 'pick' ? el('select', {id}) : el('input', {id, type: 'text', inputmode: type === 'names' ? 'text' : 'decimal', autocomplete: 'off', spellcheck: 'false'});
      if (type !== 'pick') input.value = typeof an[kind][key] === 'number' && (type === 'num') ? formatScientificNumber(an[kind][key]) : String(an[kind][key]);
      const read = () => { an[kind][key] = type === 'num' || type === 'int' ? input.value.trim().replace(',', '.') : input.value.trim(); if (type === 'num' || type === 'int') { try { parseEngineeringQuantity(input.value, kind === 'ac' && ['fstart','fstop'].includes(key) ? 'Hz' : ''); input.removeAttribute('aria-invalid'); } catch { input.setAttribute('aria-invalid', 'true'); } } saveAn(); };
      input.addEventListener(type === 'pick' ? 'change' : 'input', () => { read(); invalidateSimulationResults(); });
      field.append(el('label', {for: id}, tr(`${kind}.${key}`)), input, el('p', {class: 'ce-hint'}, tr(`${kind}.${key}Hint`))); grp.append(field);
      if (type === 'int') { input.min = '1'; enhanceIntegerField(input, {minusLabel: tr('inspector.stepDown'), plusLabel: tr('inspector.stepUp')}); }
    }
    host.append(grp);
  }
  typeSel.addEventListener('change', () => { analysisPicked = true; setAnalysisType(typeSel.value); });
}
/** The pick lists follow the model: parameters for the DC sweep, signal outputs of the diagram for the AC input. */
function fillAnLists() {
  const fill = (id, values, want) => {
    const sel = $(id); if (!sel) return;
    sel.replaceChildren(...values.map((v) => el('option', {value: v}, v)));
    sel.value = values.includes(want) ? want : (values[0] ?? '');
    return sel.value;
  };
  const params = Object.entries(buildModel().parameters ?? {}).filter(([, p]) => isNumericParam(p)).map(([k]) => k);   // a text or a switch has no sweep
  an.dc.param = fill('#sim-dc-param', params, an.dc.param) ?? '';
  const outs = [];
  for (const c of doc.state.components) {
    if (LABEL_TYPES.includes(c.type)) continue;
    for (const q of doc.ports(c.id)) if (q.kind === 'signal-out') outs.push(`${c.id}.${q.id}`);
  }
  an.ac.input = fill('#sim-ac-input', outs, an.ac.input) ?? '';
  saveAn();
  simulationSummary?.refresh();
}
function showSimFields() {
  const host = $('#sim-fields'); host.replaceChildren();
  analysisFields(host);
  const advanced = el('details', {class: 'fs-adv'}, ''); advanced.append(el('summary', {}, tr('sim.advanced')));
  const timing = el('p', {class: 'ce-hint', id: 'sim-times', 'aria-live': 'polite'});
  const refreshTimes = () => {
    const {steps, stop, last, recordStep} = simulationTimes(model.simulation);
    const seconds = t => Number(t.toPrecision(12));
    timing.textContent = tr('sim.times', {steps, stop: seconds(stop), last: seconds(last)});
    const interval = host.querySelector('#sim-recordInterval');
    const decimation = host.querySelector('#sim-decimation');
    const manual = recordStep !== undefined && interval?.getAttribute('aria-invalid') !== 'true';
    if (decimation) {
      decimation.disabled = manual;
      const row = decimation.closest('.ce-sim-field');
      row.hidden = manual;
      if (manual) {
        decimation.value = String(model.simulation.decimation);
        decimation.removeAttribute('aria-invalid');
        row.querySelector('.ce-sim-err').hidden = true;
      }
    }
    if (manual) timing.textContent += ' ' + tr('sim.recordStep', {step: seconds(recordStep * 1e6)});
    timing.hidden = an.type !== 'tran' || contOn || !!host.querySelector('#sim-tStop[aria-invalid=true], #sim-dt[aria-invalid=true], #sim-decimation[aria-invalid=true], #sim-recordInterval[aria-invalid=true]');
  };
  const diodeMode = el('select', {id: 'sim-diodeLocalization', 'aria-describedby': 'sim-diode-hint'});
  for (const value of ['off', 'fast', 'precise']) diodeMode.append(el('option', {value}, tr('sim.diode.' + value)));
  diodeMode.value = model.simulation.diodeLocalization ?? 'fast';
  diodeMode.addEventListener('change', () => {
    model.simulation.diodeLocalization = diodeMode.value;
    projectTabs.markDirty();
    invalidateSimulationResults();
  });
  const diodeField = el('div', {class: 'ce-sim-field'});
  diodeField.append(el('label', {for: diodeMode.id}, tr('sim.diodeLocalization')), diodeMode,
    el('p', {class: 'ce-hint', id: 'sim-diode-hint'}, tr('sim.diodeHint')));
  const resolution = el('select', {id: 'sim-resolution', 'aria-describedby': 'sim-resolution-hint'});
  const divisions = [64, 128, 256];
  const preset = divisions.find(n => 1 / n === model.simulation.eventQuant);
  resolution.append(el('option', {value: 'auto'}, tr('sim.resolutionAuto')),
    ...divisions.map(n => el('option', {value: String(n)}, 'dt / ' + n)),
    el('option', {value: 'custom'}, tr('sim.resolutionCustom')));
  resolution.value = model.simulation.autoEventQuant ? 'auto' : String(preset ?? 'custom');
  const resolutionField = el('div', {class: 'ce-sim-field'});
  resolutionField.append(el('label', {for: resolution.id}, tr('sim.resolution')), resolution,
    el('p', {class: 'ce-hint', id: 'sim-resolution-hint'}, tr('sim.resolutionHint')));
  for (const f of SIM_FIELDS) {
    const id = 'sim-' + f.key, err = el('p', {class: 'ce-sim-err', id: id + '-err', hidden: true});
    const input = el('input', {id, type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': err.id, 'data-key': f.key});
    const isRecording = f.key === 'recordInterval';
    input.value = isRecording ? (model.simulation[f.key] ? String(Number((model.simulation[f.key] * 1e6).toPrecision(15))) : '') : (typeof model.simulation[f.key] === 'number' && Number.isFinite(model.simulation[f.key]) ? formatScientificNumber(model.simulation[f.key]) : String(model.simulation[f.key]));
    if (isRecording) {
      input.placeholder = tr('sim.recordAuto');
      input.setAttribute('aria-describedby', err.id + ' ' + id + '-hint');
    }
    input.addEventListener('input', () => {
      const raw = input.value.trim();
      let v;
      try {
        if (isRecording) {
          const numeric = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(raw);
          v = raw === '' ? 0 : numeric ? Number(raw.replace(',', '.')) * 1e-6 : parseEngineeringQuantity(raw, 's');
        } else v = parseEngineeringQuantity(raw, ['tStop','dt'].includes(f.key) ? 's' : '');
      } catch { v = NaN; }
      const ok = (raw !== '' || isRecording) && Number.isFinite(v) && v >= f.min && (f.zero || v > 0) && (!f.int || Number.isInteger(v)) && (f.max === undefined || v <= f.max);
      input.dataset.numericInvalid = String(!ok);
      input.toggleAttribute('aria-invalid', !ok); if (!ok) input.setAttribute('aria-invalid', 'true');
      err.hidden = ok; err.textContent = ok ? '' : tr('sim.invalid', {name: tr('sim.' + f.key)});
      if (ok) { model.simulation = {...model.simulation, [f.key]: v}; projectTabs.markDirty(); }
      refreshTimes();
      invalidateSimulationResults();
    });
    const field = el('div', {class: 'ce-sim-field'});
    field.append(el('label', {for: id}, tr('sim.' + f.key)), input, err);
    if (isRecording) field.append(el('p', {class: 'ce-hint', id: id + '-hint'}, tr('sim.recordIntervalHint')));
    if (f.int) { input.min = String(f.min); enhanceIntegerField(input, {minusLabel: tr('inspector.stepDown'), plusLabel: tr('inspector.stepUp')}); }
    if (f.key === 'eventQuant') {
      const events = host.querySelector('#sim-switchingEvents');
      field.append(el('p', {class: 'ce-hint'}, tr('sim.eventQuantHint')));
      const sync = () => {
        resolution.disabled = diodeMode.disabled = !events.checked;
        const custom = events.checked && resolution.value === 'custom';
        field.hidden = !custom;
        if (!custom) {
          input.value = String(model.simulation.eventQuant);
          input.removeAttribute('aria-invalid');
          err.hidden = true;
        }
      };
      resolution.addEventListener('change', () => {
        const n = Number(resolution.value);
        model.simulation.autoEventQuant = resolution.value === 'auto';
        if (divisions.includes(n)) model.simulation.eventQuant = 1 / n;
        sync();
        projectTabs.markDirty(); invalidateSimulationResults();
      });
      events.addEventListener('change', sync);
      resolutionField.after(field);
      sync();
    } else if (f.advanced) { field.append(el('p', {class: 'ce-hint'}, tr('sim.' + f.key + 'Hint'))); advanced.append(field); } else host.append(field);
    if (f.key === 'dt') field.append(timing);
    if (f.key === 'dt') for (const k of SIM_FLAGS) {
      const cid = 'sim-' + k, box = el('input', {id: cid, type: 'checkbox', 'data-key': k, 'aria-describedby': cid + '-hint'});
      box.checked = !!model.simulation[k];
      box.addEventListener('change', () => { model.simulation = {...model.simulation, [k]: box.checked}; projectTabs.markDirty(); invalidateSimulationResults(); syncExec(); });
      const row = el('div', {class: 'ce-sim-field fs-check'});
      row.append(box, el('label', {for: cid}, tr('sim.' + k)), el('p', {class: 'ce-hint', id: cid + '-hint'}, tr('sim.' + k + 'Hint')));
      host.append(row);
      if (k === 'switchingEvents') host.append(resolutionField, diodeField);
    }
  }
  const coupling = el('select', {id: 'sim-physicalCoupling', 'aria-describedby': 'sim-physicalCoupling-hint'});
  for (const value of ['explicit', 'predictive']) coupling.append(el('option', {value}, tr('sim.physical.' + value)));
  coupling.value = model.simulation.physicalCoupling ?? 'explicit';
  coupling.addEventListener('change', () => {
    model.simulation.physicalCoupling = coupling.value;
    projectTabs.markDirty();
    invalidateSimulationResults();
  });
  const physicalField = el('div', {class: 'ce-sim-field'});
  physicalField.append(el('label', {for: coupling.id}, tr('sim.physicalCoupling')), coupling,
    el('p', {class: 'ce-hint', id: 'sim-physicalCoupling-hint'}, tr('sim.physicalHint')));
  host.querySelector('#sim-autoDecimation').parentElement.before(physicalField);
  // integration rule of the integrator blocks: the choice states its cost (time) and benefit (stability)
  const sel = el('select', {id: 'sim-integration', 'aria-describedby': 'sim-integration-hint'}), note = el('p', {class: 'ce-hint', id: 'sim-integration-hint'});
  for (const m of INTEGRATION_CHOICES) sel.append(el('option', {value: m}, tr('integ.' + m + '.name')));
  const showNote = () => { note.textContent = tr('integ.' + sel.value + '.info'); };
  sel.value = INTEGRATION_CHOICES.includes(model.simulation.integration) ? model.simulation.integration : 'tustin'; showNote();
  sel.addEventListener('change', () => { model.simulation = {...model.simulation, integration: sel.value}; projectTabs.markDirty(); invalidateSimulationResults(); showNote(); });
  const field = el('div', {class: 'ce-sim-field'}); field.append(el('label', {for: 'sim-integration'}, tr('sim.integration')), sel, note, el('p', {class: 'ce-hint'}, tr('sim.integrationHint')));
  physicalField.after(field);
  // execution: live plot, continuous (scope) simulation with its window, real-time pacing
  const grp = el('fieldset', {class: 'ce-sim-group', id: 'sim-exec'}); grp.append(el('legend', {}, tr('sim.run')));
  const check = (id, key, label, hint, get, set) => {
    const box = el('input', {id, type: 'checkbox', 'aria-describedby': id + '-hint'}); box.checked = get();
    box.addEventListener('change', () => { set(box.checked); keepRun(key, box.checked ? '1' : '0'); syncExec(); });
    const row = el('div', {class: 'ce-sim-field fs-check'}); row.append(box, el('label', {for: id}, tr(label)), el('p', {class: 'ce-hint', id: id + '-hint'}, tr(hint))); grp.append(row);
  };
  check('sim-live', LIVE_KEY, 'sim.live', 'sim.liveHint', () => liveOn, (v) => { liveOn = v; });
  check('sim-continuous', CONT_KEY, 'sim.continuous', 'sim.continuousHint', () => contOn, (v) => { contOn = v; });
  const win = el('input', {id: 'sim-window', type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'sim-window-hint'}); win.value = String(windowSec);
  win.addEventListener('input', () => { let v; try { v = parseEngineeringQuantity(win.value, 's'); } catch { v = NaN; } const ok = Number.isFinite(v) && v > 0; win.setAttribute('aria-invalid', String(!ok)); if (!ok) return; windowSec = v; keepRun(WIN_KEY, String(v)); });
  const wrow = el('div', {class: 'ce-sim-field'}); wrow.append(el('label', {for: 'sim-window'}, tr('sim.window')), win, el('p', {class: 'ce-hint', id: 'sim-window-hint'}, tr('sim.windowHint'))); grp.append(wrow);
  check('sim-realtime', RT_KEY, 'sim.realtime', 'sim.realtimeHint', () => realtimeOn, (v) => { realtimeOn = v; });
  host.append(grp);
  refreshTimes();
  host.onchange = refreshTimes;
  syncExec();
  if (advanced.childElementCount > 1) host.append(advanced);
  if (!mayEditSimulation(lock, model)) lockSimFields(host);
}
/** Protected model with the run settings not released: they can be read, not changed. How the run is shown (live, scope window) is the reader's. */
function lockSimFields(host) {
  for (const f of host.querySelectorAll('input, select')) if (!f.closest('#sim-exec, #sim-an-dc, #sim-an-ac') && f.id !== 'sim-type') f.disabled = true;
  host.prepend(el('p', {class: 'ce-hint fs-sim-locked', role: 'note'}, tr('lock.sim')));
}
/** Continuous mode ignores the stop time and needs the scope window; real time only matters then. */
function syncExec() {
  const tt = an.type;
  analysisTypeButtons?.refresh();
  const fields = $('#sim-fields'); if (fields) fields.dataset.analysis = tt;   // the operating point has none of the time options (editor-shell.css)
  for (const k of ['dc', 'ac']) { const g = $('#sim-an-' + k); if (g) g.hidden = tt !== k; }
  const ex = $('#sim-exec'); if (ex) ex.hidden = tt !== 'tran';
  const hint = $('#sim-type-hint'); if (hint) hint.textContent = tr('an.' + tt + 'Hint');
  const tstop = $('#sim-tStop'); if (tstop) tstop.disabled = tt === 'ac' || (tt === 'tran' && contOn) || !mayEditSimulation(lock, model);
  const w = $('#sim-window'); if (w) w.disabled = !contOn;
  const rt = $('#sim-realtime'); if (rt) rt.disabled = !contOn;
  const ct = $('#sim-continuous'); if (ct) ct.disabled = false;
  simulationSummary?.refresh();
}
/** Escolheu-se o tipo de simulação nesta visita? Sem escolha, um desenho que é só de Regiões SEP de fluxo ou curto-circuito roda como ponto de operação (`runSimulation`). */
let analysisPicked = false, autoOp = false, coldStart = null;   // autoOp: o ponto de operação foi escolhido aqui, não pela pessoa nem pelo arquivo
/** Todo componente do desenho pertence a uma região que o ponto de operação resolve. */
function onlyFlowRegions() { return onlyFlowRegionsOf(doc.state.components, flowRegions()); }
/** Desfaz a escolha automática do ponto de operação quando a condição dela deixa de valer: a região passou ao modo EMT, o desenho ganhou uma parte a simular no tempo, ou a aba é outra. A escolha da pessoa fica. */
function leaveAutoOp() { if (an.type === 'op' && autoOp && !analysisPicked && !onlyFlowRegions()) { setAnalysisType('tran'); autoOp = false; } }
/** O erro do motor com os nomes das portas desenhadas (a porta agrupada, não cada fase). */
const engineError = (msg) => tr('run.error', {message: drawnPinMessage(msg.message ?? '?', (id) => doc.getComponent(id))});
function setAnalysisType(type) {
  if (FUTURE_ANALYSES.has(type)) { const sel0 = $('#sim-type'); if (sel0) sel0.value = an.type; return; }
  an.type = type; saveAn(); invalidateSimulationResults(); syncSimIcon();
  const sel = $('#sim-type'); if (sel) sel.value = type;
  syncExec();
}
/** Makes a floating window draggable by its title bar (`handleSel`); `onMove({x, y})` lets the caller remember where the person left it. */
function dragWindow(win, handleSel, onMove) {
  win.addEventListener('pointerdown', (e) => {
    const bar = e.target.closest?.(handleSel);
    if (!bar || e.target.closest('button') || e.button > 0 || mobile?.isPhone()) return;
    const r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId); win.dataset.dragging = '1';
    const move = (ev) => {
      const x = Math.max(4, Math.min(innerWidth - 80, ev.clientX - dx)), y = Math.max(4, Math.min(innerHeight - 48, ev.clientY - dy));
      Object.assign(win.style, {left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto', transform: 'none', maxHeight: `${innerHeight - y - 8}px`}); onMove?.({x, y});
    };
    const end = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end); delete win.dataset.dragging; };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  });
}
let simWinPos = null;
function placeSimDialog() {
  const d = $('#sim-dialog');
  if (!d.open) return;
  // Drop desktop coordinates on narrow screens and remeasure after a resize.
  const pos = mobile?.isPhone() ? null : simWinPos;
  d.style.maxHeight = '';
  const {width, height} = d.getBoundingClientRect();
  const x = Math.max(4, Math.min(innerWidth - width - 4, pos?.x ?? (innerWidth - width) / 2));
  const y = Math.max(4, Math.min(innerHeight - height - 8, pos?.y ?? (innerHeight - height) / 2));
  Object.assign(d.style, {left: `${x}px`, top: `${y}px`, transform: 'none', maxHeight: `${innerHeight - y - 8}px`});
}
function openSimDialog() {
  const d = $('#sim-dialog'); if (running() || d.open) return;
  fillAnLists(); d.showModal(); placeSimDialog();
}
const simValid = () => !document.querySelector('#sim-fields [aria-invalid="true"]');
/** ▶ of the init and post tabs (no ▶ on `functions`: it runs during the simulation). post needs the signals of a finished simulation. */
let scriptRunning = false;
function syncScriptRun() {
  const b = $('#script-run'); if (!b) return;
  b.hidden = script === 'functions';
  const needs = script !== 'init' && !lastResult?.t?.length;
  b.disabled = scriptRunning || needs || worker !== null;
  const text = needs ? tr('scriptRun.needsRun') : tr('scriptRun.run');
  b.title = text; b.setAttribute('aria-label', text);
}
async function runScriptTab() {
  const role = script; if (role === 'functions' || scriptRunning || running()) return;
  if (codeEditor) keepScript();
  if (role === 'reader') return runReader(true);
  if (role === 'post' && !lastResult?.t?.length) return;
  const status = $('#script-run-status');
  const stop = (text, kind) => { scriptRunning = false; status.textContent = text; syncScriptRun(); if (kind) log(text, kind); };
  if (modelPanel.hasErrors()) { stop(tr('run.invalid', {message: tr('tab.model')}), 'error'); return; }
  if (path.length) { stop(tr('sub.runInRoot'), 'warn'); return; }
  const m = buildModel(), check = checkModel(m);
  if (!check.ok) { stop(tr('run.invalid', {message: check.message}), 'error'); return; }
  scriptRunning = true; status.textContent = tr('scriptRun.running'); syncScriptRun();
  const out = runMessage(m, m.diagram);
  out.type = 'script'; out.role = role; out.engine = kernelEngine();
  out.scenario = activeScenario(scenarioList(), currentValues(), scnLast)?.name ?? '';
  if (role === 'post') out.result = {t: lastResult.t, signals: lastResult.signals, times: lastResult.times ?? {}};
  const w = new Worker(WORKER_URL, {type: 'module'});
  const timer = setTimeout(() => { w.terminate(); stop(tr('run.error', {message: 'timeout'}), 'error'); }, 30000);   // an endless loop in the script must not freeze the page
  const done = () => { clearTimeout(timer); w.terminate(); };
  w.onerror = (e) => { e.preventDefault?.(); done(); stop(tr('run.noWorker', {message: e.message || e.filename || '?'}), 'error'); };
  w.onmessage = (ev) => {
    const msg = ev.data ?? {};
    if (msg.type === 'error') { done(); stop(tr('run.error', {message: msg.message ?? '?'}), 'error'); showReferenceError(msg); return; }
    if (msg.type !== 'scriptResult') return;
    done();
    for (const line of msg.output ?? []) log(line);
    saveScenarioFiles({files: msg.files}, '');
    if (lastResult) { lastResult.workspace = msg.workspace; drawRows(lastResult); }
    else wsPanel.setRows(msg.workspace);
    if (msg.figures?.length) { try { showResults({figures: msg.figures}); } catch (e) { log(tr('run.error', {message: String(e?.message ?? e)}), 'error'); } if (mobile?.isPhone()) mobile.showPanel('ws'); }
    stop(tr('scriptRun.done')); log(`${tr('script.' + role)}: ${tr('scriptRun.done')}`);
    tourEvent('script:ran');
  };
  w.postMessage(out);
}
// ---------- the reader's analysis: another run, after the scripts of the author, over the same signals (runReaderScript in assets/js/fastsim/runner.js) ----------
let readerRows = [], readerFigs = [], readerWorker = null;
const READER_FIG = 2 ** 50;   // past any number a script gives to a figure: the figures of the reader are A1, A2... and never take the place of the author's
function clearReader() {
  readerWorker?.terminate(); readerWorker = null; readerRows = [];
  if (figures && readerFigs.length) figures.apply({type: 'fig', ops: readerFigs.map((id) => ({op: 'close', id})), current: 0});
  readerFigs = [];
}
const drawRows = (msg) => wsPanel.setRows([...(msg.workspace ?? []), ...summarizeSignals(msg.t, msg.signals, msg.rates), ...readerRows]);
/** Runs the analysis over the result on screen: by its ▶ (`asked`), and by itself after each simulation. An error in it is only its own. */
function runReader(asked = false) {
  if (path.length || !readerCode.trim() || !lastResult?.t?.length || running()) return;
  const m = buildModel(), check = checkModel(m), status = $('#script-run-status'), result = lastResult; if (!check.ok) return;
  clearReader(); drawRows(result);
  const w = readerWorker = new Worker(WORKER_URL, {type: 'module'}), timer = setTimeout(() => stop(tr('reader.error', {message: 'timeout'}), 'error'), 60000);
  const stop = (text, kind) => { clearTimeout(timer); w.terminate(); if (readerWorker !== w) return; readerWorker = null; status.textContent = script === 'reader' ? text : ''; if (kind) { log(text, kind); say(text); } };
  if (script === 'reader') status.textContent = tr('scriptRun.running');
  w.onerror = (e) => { e.preventDefault?.(); stop(tr('run.noWorker', {message: e.message || e.filename || '?'}), 'error'); };
  w.onmessage = ({data: msg = {}}) => {
    if (readerWorker !== w) return;
    if (msg.type === 'error') { stop(tr('reader.error', {message: msg.message ?? '?'}), 'error'); return; }
    if (msg.type !== 'readerResult') return;
    for (const line of msg.output ?? []) log(`${tr('script.reader')}: ${line}`);
    if (asked) saveScenarioFiles({files: msg.files}, '');
    readerRows = [...msg.rows, ...msg.changed.map((r) => ({...r, name: tr('reader.changed', {name: r.name})}))].map((r) => ({...r, group: 'reader'})); drawRows(result);
    const specs = figureSpecs({figures: [{type: 'fig', ops: msg.figureOps ?? []}]}), before = figures.exportState().active;
    if (specs.length) { readerFigs = specs.map((_, i) => READER_FIG + i + 1); figures.apply({type: 'fig', ops: specs.map((spec, i) => ({op: 'set', id: readerFigs[i], spec: {...spec, id: readerFigs[i], tab: `A${i + 1}`}})), current: readerFigs.at(-1)}); if (!asked && shownFigs.includes(before)) figures.select(before); }
    if (msg.error) stop(tr('reader.error', {message: msg.error}), 'error'); else stop(tr('scriptRun.done'));
    lessonRunEnded();
    if (asked && specs.length && mobile?.isPhone()) mobile.showPanel('ws');
    tourEvent('script:ran');
  };
  const out = runMessage(m, m.diagram);
  w.postMessage({...out, type: 'reader', code: readerCode, engine: kernelEngine(), scenario: activeScenario(scenarioList(), currentValues(), scnLast)?.name ?? '', result: {t: result.t, signals: result.signals, times: result.times ?? {}, scriptVars: result.scriptVars}});
}
function showScript() {
  syncScriptRun();
  codeEditor?.setReadOnly(!!lock && script !== 'reader');
  analysisMenu?.setVisible(script === 'post' || script === 'reader'); analysisMenu?.refresh();
  codeEditor?.setLabel(tr('script.' + script));
  $('#script-hint').textContent = tr(`script.${script}Hint`);
}
/** «Minha análise» shows in a protected model, and in a free one that already has an analysis (a copy); only in the main model. */
function syncReaderTab() {
  const b = $('#stab-reader'), list = tabLists.scripts; if (!b) return;
  b.hidden = path.length > 0 || !(lock || readerCode.trim());
  if (b.hidden && script === 'reader') list?.select(list.tabs.find((t) => t.dataset.script === 'post'));   // selectScript keeps the text
}
function selectScript(key) {
  keepScript();
  script = key;
  codeEditor?.setText(scriptText(key)); showScript();
}
/** Put a validated model in every part of the page (tables, scripts, settings, diagram) as one undoable diagram change. */
function loadModel(m, undoLabel, {silent = false} = {}) {
  modelLoads++;
  m = structuredClone(m);   // the page changes its model in place; the one given may be the view of the document, which stays what the text says
  clearSimulationResults({silent}); regionFlow?.clear();
  sigInfo = {};
  let loaded = null;
  const previous = registry.submodels;
  const subs = Object.fromEntries(Object.entries(m.submodels ?? {}).map(([k, s]) => [k, normalizeSub(s)]));
  registry.setSubmodels(subs);
  try { if (m.diagram) loaded = fromJSON(m.diagram, registry); }   // throws EditorError with a readable message: nothing changes then
  catch (e) { registry.setSubmodels(previous); throw e; }
  model = {...m, submodels: subs, scripts: {...m.scripts}, simulation: {...m.simulation}};
  path = []; symbolView = false;
  whileLoading(() => stack.applyState(loaded ? loaded.state : emptyState(FASTSIM_DOMAIN_ID), undoLabel));
  undrawn = null;   // another model on the screen: a text applied before it no longer counts as applied
  symbolMode?.leave();   // only now: the diagram and the types of the registry are of the same model
  stack.clearHistory();
  modelPanel.setModel(model); showSimFields();
  syncReaderTab(); codeEditor?.setText(scriptText(script, model));
  buildPalette(); renderCrumb(); subPanel?.refresh(); probeLayer?.redraw(); syncBaseLabels();
  view.fitInitial(); view.svg.focus({preventScroll: true});
  refreshTextState(); refreshScenarios();
}

// ---------- submodels: navigation, creation, rename, delete ----------
function renderCrumb() {
  const nav = $('#crumb'); nav.replaceChildren();
  nav.hidden = path.length === 0;
  const items = [{label: tr('sub.rootModel'), depth: 0}, ...path.map((k, i) => ({label: k, depth: i + 1}))];
  items.forEach((it, i) => {
    if (i) nav.append(el('span', {class: 'fs-crumb-sep', 'aria-hidden': 'true'}, '›'));
    const last = i === items.length - 1, b = el('button', {type: 'button', class: 'ce-btn fs-crumb-btn', 'data-depth': it.depth, 'aria-current': last ? 'page' : undefined}, it.label);
    if (last) b.disabled = true; else b.addEventListener('click', () => goToDepth(it.depth));
    nav.append(b);
  });
  if (!path.length) return;
  const group = el('span', {class: 'fs-symbol-switch', role: 'group', 'aria-label': tr('sym.switch')});
  for (const on of [false, true]) {
    const b = el('button', {type: 'button', class: 'ce-btn', 'data-symbol': String(on), 'aria-pressed': String(on === symbolView), title: tr(on ? 'sym.symbolTip' : 'sym.circuitTip')}, tr(on ? 'sym.symbol' : 'sym.circuit'));
    b.addEventListener('click', () => setSymbolView(on)); group.append(b);
  }
  nav.append(group);
}
/** Puts the context model (root or submodel) in every part of the page. */
function showContext(label) {
  clearSimulationResults();
  const c = ctxModel(); if (path.length) normalizeSub(c);
  const loaded = c.diagram && !symbolView ? fromJSON(c.diagram, registry) : null;
  view.setTool('select');
  whileLoading(() => stack.applyState(symbolView ? symbolDocument(c.external, emptyState(FASTSIM_DOMAIN_ID)) : loaded ? loaded.state : emptyState(FASTSIM_DOMAIN_ID), label));
  stack.clearHistory();
  modelPanel.setModel(c);
  syncReaderTab(); codeEditor?.setText(scriptText(script, c));
  buildPalette(); renderCrumb(); subPanel.refresh();
  if (symbolView) symbolMode.enter(); else { symbolMode?.leave(); view.fitInitial(); }
  view.svg.focus({preventScroll: true});
  probeLayer?.redraw(); syncBaseLabels();
}
/** Circuit <-> symbol of the open submodel, in the same Canvas (symbol-mode.js). */
function setSymbolView(on) {
  if (!path.length || on === symbolView) return;
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  captureContext();
  symbolView = on;
  showContext(tr(on ? 'sym.open' : 'sym.close'));
  $(`#crumb [data-symbol="${on}"]`)?.focus();
  say(tr(on ? 'sym.opened' : 'sym.closed', {name: path.at(-1)}));
}
function openSub(key) {
  if (!model.submodels[key]) return;
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  captureContext(); symbolView = false;
  path.push(key);
  showContext(tr('sub.openUndo', {name: key}));
  say(tr('sub.opened', {name: key}));
}
/** Saves the open submodel and returns to depth `depth` (0 = root model): instances are reconciled with the new interface. */
function goToDepth(depth) {
  if (depth >= path.length) return;
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  captureContext();
  registry.setSubmodels(model.submodels);
  reconcileModel(model);
  while (path.length > depth) path.pop();
  symbolView = false;
  showContext(tr('sub.closeUndo'));
  say(tr('sub.closed'));
}
const instanceKeyAt = (k) => { const id = k?.startsWith('c:') ? k.slice(2) : null; return id ? subKeyOf(doc.getComponent(id)?.type) : null; };
function openSelected() {
  const key = selectedKeys.map(instanceKeyAt).find(Boolean);
  if (key) openSub(key); else subPanel.error(tr('sub.noInstance'));
}
function checkNewKey(key) {
  if (!KEY_RE.test(key)) { subPanel.error(tr('sub.badKey')); return false; }
  if (model.submodels[key]) { subPanel.error(tr('sub.exists', {name: key})); return false; }
  subPanel.error(''); return true;
}
function createSubmodel(key) {
  if (refuseLocked()) return;
  if (!checkNewKey(key)) return;
  captureContext();
  model.submodels[key] = normalizeSub(newSubmodel(key));
  registry.setSubmodels(model.submodels);
  buildPalette(); subPanel.refresh(); say(tr('sub.created', {name: key}));
}
function submodelFromSelection(key) {
  if (refuseLocked()) return;
  if (!checkNewKey(key)) return;
  const ids = selectedKeys.filter((k) => k.startsWith('c:')).map((k) => k.slice(2));
  if (!ids.length) { subPanel.error(tr('sub.nothingSelected')); return; }
  try {
    const c = captureContext(), lib = model.submodels;
    const r = extractSubmodel({diagram: c.diagram, selection: ids, key, parent: {constants: c.constants, parameters: c.parameters, states: c.states}, submodels: lib});
    const next = {...lib, [key]: normalizeSub(r.submodel)};
    const check = sameConnectivity(flattenModel(c, lib), flattenModel({...c, diagram: r.diagram}, next), r.instanceId);
    if (!check.ok) throw new Error(tr('sub.verifyFail', {detail: [...check.missing, ...check.extra].slice(0, 3).join(' | ')}));
    registry.setSubmodels(next);
    model.submodels = next;
    stack.applyState(fromJSON(r.diagram, registry).state, tr('sub.extractUndo', {name: key}));
    c.diagram = r.diagram;
    buildPalette(); subPanel.refresh();
    say(tr('sub.extracted', {name: key, id: r.instanceId, n: ids.length}));
  } catch (e) { registry.setSubmodels(model.submodels); subPanel.error(String(e?.message ?? e)); }
}
function renameSub(from, to) {
  if (refuseLocked()) return;
  if (path.length) { subPanel.error(tr('sub.onlyRoot')); return; }
  if (!KEY_RE.test(to)) { subPanel.error(tr('sub.badKey')); return; }
  if (to !== from && model.submodels[to]) { subPanel.error(tr('sub.exists', {name: to})); return; }
  captureContext();
  renameSubmodel(model, from, to);
  registry.setSubmodels(model.submodels);
  showContext(tr('sub.renameUndo')); subPanel.error(''); say(tr('sub.renamed', {from, to}));
}
function deleteSub(key) {
  if (refuseLocked()) return;
  if (path.length) { subPanel.error(tr('sub.onlyRoot')); return; }
  captureContext();
  const users = submodelUsers(model, key);
  if (users.length) { subPanel.error(tr('sub.inUse', {name: key, users: users.map((u) => u || tr('sub.rootModel')).join(', ')})); return; }
  delete model.submodels[key];
  registry.setSubmodels(model.submodels);
  buildPalette(); subPanel.refresh(); subPanel.error(''); say(tr('sub.deleted', {name: key}));
}

// ---------- signal files (blocks "from file" and "to file") ----------
/** Properties of the file blocks: the button that loads a table, or the one that writes the CSV of the last run. */
function buildFilePanel(comp, {h, t}) {
  if (comp.type === 'from_file' && usesModelFiles(comp)) return modelFilesPanel(comp, {h, t});
  if (comp.type === 'from_file') {
    const input = h('input', {type: 'file', accept: '.csv,.txt,.tsv,.dat,text/csv,text/plain', hidden: true});
    const rows = String(comp.params.fileData ?? '').split(';').filter(Boolean);
    const info = h('p', {class: 'eev-field-hint', text: rows.length ? t('file.table', {rows: rows.length, columns: rows[0].trim().split(/\s+/).length}) : t('file.none')});
    const button = h('button', {type: 'button', class: 'eev-btn', text: t('file.choose')});
    button.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const f = input.files?.[0]; if (!f) return;
      try {
        const {data} = parseSignalText(await f.text());
        stack.setParam(comp.id, 'fileData', data); stack.setParam(comp.id, 'file', f.name);
      } catch (e) { info.textContent = t('file.error', {name: f.name, message: e.message}); info.setAttribute('role', 'alert'); }
    });
    if (!rows.length || path.length || lock) return h('div', {class: 'eev-actions fs-files'}, button, input, info);
    const several = h('button', {type: 'button', class: 'eev-btn', 'data-act': 'several', title: t('file.severalTip'), text: t('file.several')});
    several.addEventListener('click', () => useSeveralFiles(comp));
    return h('div', {class: 'eev-actions fs-files'}, button, several, input, info);
  }
  if (comp.type === 'to_file') {
    const button = h('button', {type: 'button', class: 'eev-btn', text: t('file.download')});
    button.addEventListener('click', () => { if (saveSignalFile(comp.params.file || comp.id)) document.dispatchEvent(new CustomEvent('eevl-export')); else say(tr('file.noData')); });
    return h('div', {class: 'eev-actions'}, button);
  }
  return null;
}
/** Whether a "from file" block reads a file kept in the model (`model.files`) and not a table of its own. */
const usesModelFiles = (comp) => !String(comp.params.fileData ?? '').trim() && (Object.hasOwn(model.parameters ?? {}, comp.params.file) || Object.hasOwn(model.files ?? {}, comp.params.file));
/** Values and choices of parameters of the main model changed by the page: in the table, in the model, and out of date results. */
function putParameters(change) {
  Object.assign(model, modelPanel.getTables(model)); change(model.parameters); modelPanel.setModel(model);
  invalidateSimulationResults(); if (!lock) projectTabs.markDirty();
}
const quoted = (name) => `'${name.replace(/'/g, "''")}'`;
/** The table of the block goes to the files of the model, and a new parameter says which one it reads: that parameter is what a scenario changes. */
function useSeveralFiles(comp) {
  if (refuseLocked() || path.length || modelPanel.hasErrors()) return;
  const file = freeFile(tableName(comp.params.file || comp.id + '.csv'), comp.params.fileData), taken = new Set([...Object.keys(modelPanel.getTables(model).parameters), ...Object.keys(model.constants ?? {}), ...doc.state.components.map((c) => c.id)]);
  let name = `${tr('file.param')}_${comp.id}`.replace(/\W/g, '_'); while (taken.has(name)) name += '_';
  model.files = {...model.files, [file]: comp.params.fileData};
  putParameters((p) => { p[name] = {value: quoted(file), choices: [file], description: tr('file.paramLabel', {id: comp.id})}; });
  if (scnBase) scnBase[name] = quoted(file);   // from here on a change of it is a change of a scenario
  stack.transaction(tr('file.several'), (s) => { s.setParam(comp.id, 'fileData', ''); s.setParam(comp.id, 'file', name); });
  view.inspector.refresh?.(true); say(tr('file.severalDone', {name}));
}
/** A name for a table among the files of the model: the same when the table is the same, another when it is not. */
function freeFile(name, data) {
  const all = model.files ?? {}, dot = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length;
  let out = name; for (let n = 2; Object.hasOwn(all, out) && all[out] !== data; n++) out = `${name.slice(0, dot)}_${n}${name.slice(dot)}`;
  return out;
}
/** Properties of a "from file" block that reads the files of the model: which one (the value of the parameter), one more, and one less. */
function modelFilesPanel(comp, {h, t}) {
  const key = comp.params.file, p = modelPanel.getTables(model).parameters[key] ?? model.parameters?.[key], file = fileOf(key, p ? {[key]: p.value} : {}), data = model.files?.[file], rows = String(data ?? '').split(';').filter(Boolean);
  const info = h('p', {class: 'eev-field-hint', text: rows.length ? t('file.table', {rows: rows.length, columns: rows[0].trim().split(/\s+/).length}) : t('file.missing', {name: file})});
  if (!p) return h('div', {class: 'eev-actions'}, h('p', {class: 'eev-field-hint', text: file}), info);
  const list = h('select', {class: 'eev-input', 'aria-label': t('file.which')}), names = [...new Set([...(p.choices ?? []), file])], set = (value, choices = p.choices) => { putParameters((all) => { all[key] = {...all[key], value: quoted(value), ...(choices ? {choices} : {})}; }); view.inspector.refresh?.(true); };
  for (const n of names) list.append(h('option', {value: n, text: n}));
  list.value = file; list.disabled = !!lock && p.open !== true; list.addEventListener('change', () => set(list.value));
  const box = h('div', {class: 'eev-actions fs-files'}, list), hint = h('p', {class: 'eev-field-hint', text: t('file.byScenario', {name: key})});
  if (!lock && !path.length) {
    const input = h('input', {type: 'file', multiple: true, accept: '.csv,.txt,.tsv,.dat,text/csv,text/plain', hidden: true}), add = h('button', {type: 'button', class: 'eev-btn', 'data-act': 'add-file', text: t('file.add')});
    add.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const added = [];
      for (const f of input.files ?? []) {
        try { const {data: table} = parseSignalText(await f.text()), n = freeFile(tableName(f.name), table); model.files = {...model.files, [n]: table}; added.push(n); }
        catch (e) { info.textContent = t('file.error', {name: f.name, message: e.message}); info.setAttribute('role', 'alert'); return; }
      }
      if (added.length) set(added.at(-1), [...new Set([...names, ...added])]);
    });
    box.append(add, input);
    if (names.length > 1) {
      const drop = h('button', {type: 'button', class: 'eev-btn', 'data-act': 'drop-file', text: t('file.drop', {name: file})});
      drop.addEventListener('click', () => {
        const used = (model.scenarios ?? []).filter((s) => fileOf(key, s.values) === file && Object.hasOwn(s.values, key));
        if (used.length) { info.textContent = t('file.inScenario', {name: file, scenarios: used.map((s) => s.label).join(', ')}); info.setAttribute('role', 'alert'); return; }
        const left = names.filter((n) => n !== file); set(left[0], left);
        const read = new Set([...Object.values(model.parameters).flatMap((x) => [fileOf('v', {v: x.value}), ...(x.choices ?? [])]), ...[model, ...Object.values(model.submodels ?? {})].flatMap((m) => (m === model ? doc.state : m.diagram)?.components ?? []).filter((c) => c.type === 'from_file').map((c) => c.params.file)]);
        if (!read.has(file)) { const {[file]: gone, ...rest} = model.files ?? {}; void gone; if (Object.keys(rest).length) model.files = rest; else delete model.files; }
      });
      box.append(drop);
    }
  }
  box.append(info, hint);
  return box;
}
/** Downloads the CSV of what the "to file" block `file` recorded in the last run; false when there is nothing. */
function saveSignalFile(file, r = lastResult, scenario = '') {
  const name = String(file).replace(/\.csv$/i, '');
  if (!r?.signals?.[name]) return false;
  const columns = signalSeries(name, r.signals[name]).map(({label, y}) => ({label, y, t: r.times?.[name]}));
  download(name.replace(/[^\p{L}\p{N} ._-]+/gu, '_') + (scenario ? '-' + scenario.replace(/[^\p{L}\p{N} ._-]+/gu, '_') : '') + '.csv', 'text/csv', signalCsv(r.t, columns));
  return true;
}
/** After a run: the files of the "to file" blocks set to be written on each run (root diagram). */
function saveRunFiles(msg, components, scenario = '') {
  for (const c of components) if (c.type === 'to_file' && c.params.save !== 'button') saveSignalFile(c.params.file || c.id, msg, scenario);
}

// ---------- files ----------
function download(name, mime, text) {
  downloadBlob(new Blob([text], {type: mime + ';charset=utf-8'}), name, 2000);
}
/**
 * The .evlm text of the model in the editor (docs/FAST-SIM-TEXT.md, "Salvar"; evlmSaveText). Text edited in the Text tab and not applied is
 * what is saved, as typed, even with a syntax error, and the document stays the one of the drawing on the screen (`withDraft`; "Gerar do diagrama" leaves it out). A document the editor generated and
 * nobody wrote in is printed again from the model, so components can still be added, removed and reconnected; a document someone wrote gets
 * the diagram's changes in their own lines, and a change the text cannot hold faithfully stops the save with the reason.
 * Returns the text, or null (with the reason said and logged) when nothing can be written.
 */
function modelEvlmText({withDraft = true} = {}) {
  try {
    const r = evlmSaveText({doc: evlmDoc, generated: evlmGenerated, dirtyText: withDraft && textDirty && textEditor ? textEditor.getText() : null,
      model: wholeModel(), lang, create: (t) => createLayoutDocument(t, {lang}), print: (m) => printEvlmModel(m).text});
    evlmDoc = r.doc; evlmGenerated = r.generated;
    for (const n of r.notes) log(n, 'warn');
    // a structural parameter changed in the table (a count of phases, say): the diagram is drawn again from the text that now holds it
    if (r.redraw && evlmDoc.view.model) loadView(evlmDoc.view);
    return r.text;
  } catch (e) {
    const message = e instanceof EvlmEditError && e.kind === 'diagram' ? tr('text.notWritten', {message: e.message}) : String(e?.message ?? e);
    say(message); log(message, 'error');
    return null;
  }
}
async function saveModelFile(asNew = false) {
  const text = modelEvlmText();
  if (text === null) return false;
  const ok=await saveCanvasProject({text,extension:'evlm',mime:'text/plain',projectTabs,getLang:()=>lang,asNew:asNew===true,onError:(e)=>say(e.message)});
  if(ok)say(tr('file.saved', {name:projectTabs.activeName+'.evlm'}));
  return ok;
}
/** Opens model text (JSON or .evlm) in a new project tab (an untouched empty tab is reused). Returns {ok, message?}. */
// ---------- "Buscar na pasta": component models (JSON) of the folder fill the level-2 parameters of a diode / IGBT / MOSFET block ----------
let folderSearch = null, pendingModel = null, modelCatalog = {items: [], problems: []};
const allowedParams = (kind) => Object.keys(registry.getType(kind)?.params ?? {});
async function loadModelCatalog() {
  const files = await folder.readFiles((n) => /\.json$/i.test(n));
  modelCatalog = componentModelCatalog(files, allowedParams);
  return modelCatalog;
}
/** Fills block `id` with the model: level 2 (basic) and the file's values, as ONE undoable change. */
function applyModelTo(id, item) {
  try {
    stack.transaction(tr('model.applyUndo', {name: item.name}), (s) => {
      s.setParam(id, 'level', 'basic');
      for (const [k, v] of Object.entries(item.params)) s.setParam(id, k, v);
    });
    view.inspector.refresh?.(true); say(tr('model.applied', {name: item.name, id}));
    return {ok: true};
  } catch (e) { return {ok: false, message: e.message}; }
}
/** open: from the palette (no `id`): picks fill the selected block of that kind, or start inserting a new one with the values; from a block's inspector: that block. */
async function openModelSearch({id = null, kind = ''} = {}) {
  if (!folderSearch) folderSearch = initFolderSearch({tr, getItems: () => (modelCatalogReady ? modelCatalog.items : null), kinds: ['', 'diode', 'igbt', 'mosfet'], onInsert: (item) => {
    const sel = selectedKeys.filter((k) => k.startsWith('c:')).map((k) => k.slice(2)).find((cid) => doc.getComponent(cid)?.type === item.kind);
    if (sel) return applyModelTo(sel, item);
    pendingModel = {type: item.kind, params: {level: 'basic', ...item.params}}; activeType = item.kind; view.setTool('insert', {type: item.kind, keep: false}); markPalette(); mobile?.toCanvas();
    say(tr('model.placeHint', {name: item.name})); return {ok: true};
  }});
  modelCatalogReady = !!(await folder.hasFolder?.()); if (modelCatalogReady) await loadModelCatalog();
  folderSearch.open(id ? {kind, pick: (item) => (item.kind === kind ? applyModelTo(id, item) : {ok: false, message: tr('model.wrongKind', {kind})})} : {});
}
let modelCatalogReady = false;
function openModelText(text, name, tabName, origin, protect = null) {
  if (/\.evlib$/i.test(name) || /^(\s|%[^\n]*\n)*evlib\b/.test(text)) { libraryPanel.offer(text, name); return {ok: true}; }   // opening a library shows its summary; Install puts it in the palette
  if (looksLikeComponentModel(text)) { say(tr('model.isComponentModel', {name})); return {ok: false, message: tr('model.isComponentModel', {name})}; }
  return projectTabs.open({origin, name: tabName ?? name.replace(/\.(json|evlm|eevl)$/i, ''), load: () => openModelTextHere(text, name, protect, devHierarchy)});
}
/** Protects the open model ({kind, ...}) or frees it (null), and shows it in every part of the page. */
function setLock(next) {
  lock = next;
  if (lock && view && view.tool !== 'select') view.setTool('select');
  codeEditor?.setReadOnly(!!lock && script !== 'reader'); textEditor?.setReadOnly(!!lock); syncReaderTab();
  if (modelPanel) { modelPanel.refreshLabels(); showSimFields(); }
  subPanel?.refresh(); symbolMode?.draw(); syncLock(); refreshScenarios();
}
function syncLock() {
  const released = Object.values(model.parameters ?? {}).filter((p) => p.open === true).length + (model.simulation?.open === true ? 1 : 0);
  const other = otherVersion(model.tested?.version);
  lockBar?.show(lock, released, [authorsNote(model.work?.authors), testedNote(model.tested)].filter(Boolean).join(' '), {states: lockStates(), version: other?.url || other?.doi ? {text: tr(`version.${other.kind}`, {version: model.tested.version}), href: other.url || `https://doi.org/${other.doi}`} : null});
  for (const id of ['#menu-tested', '#menu-work']) $(id)?.toggleAttribute('hidden', !!lock);
  const b = $('#menu-lock'); if (b) { b.hidden = !!lock && lock.kind !== 'own'; b.textContent = tr(lock ? 'lock.unlock' : 'lock.lock'); }
}
/** The run settings that are not values of a scenario, as one text. */
const simulationSign = () => { const {tStop, dt, decimation, open, ...rest} = model.simulation ?? {}; void tStop; void dt; void decimation; void open; return JSON.stringify(Object.entries({...DEFAULT_SIM, ...rest}).sort(([a], [b]) => (a < b ? -1 : 1))); };
/** The state of what is open, or of a run with `values` (each scenario of several that run together). */
const lockStates = (values = null) => (!lock || lock.kind === 'own' || !modelPanel ? [] : publicationState(lock, {values: values ?? currentValues(), simulation: simulationSign(), scenarios: scenarioList().map(valuesOf), probes: authorProbes(), analysis: !!readerCode.trim()}));
let lockFrame = 0;
/** The bar again after a change of a value, a probe or the analysis. */
function syncLockSoon() { if (!lock) return; cancelAnimationFrame(lockFrame); lockFrame = requestAnimationFrame(syncLock); }
/** Who made the model, for the bar: up to two names. The rest is in Cite. */
const authorsNote = (authors = []) => (authors.length ? tr('work.by', {names: authors.length > 2 ? `${personName(authors[0])} et al.` : authors.map(personName).join(', ')}) : '');
/** With which EEVL the author tested the model, and whether this is another version. Empty when the model does not say. */
const testedNote = (tested) => (testedLabel(tested) ? tr({open: 'tested.other', archived: 'tested.other', newer: 'tested.newer', unknown: 'tested.unknown'}[otherVersion(tested.version)?.kind] ?? 'tested.with', {tested: testedLabel(tested), version: EEVL_VERSION}) : '');
/** Writes in the model the version of EEVL, the day and every run setting: only after a run of the model as it is now, or it would not be true. */
function recordTested() {
  if (refuseLocked()) return;
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  if (textDirty) { say(tr('tested.pendingText')); return; }
  if (!lastResult || simStale) { say(tr('tested.runFirst')); return; }
  model.tested = testedNow(); model.simulation = {...DEFAULT_SIM, ...model.simulation};
  projectTabs.markDirty(); say(tr('tested.done', {tested: testedLabel(model.tested)}));
}
/** ⋯ → Dados do trabalho…: authors, version, license and publication of the open model (or of the open submodel). */
const workDialog = createWorkDialog({tr, onSave: ({title, work}) => {
  if (refuseLocked()) return;
  const m = ctxModel(), {[lang]: old = '', ...others} = m.title ?? {};
  if (title !== old) { Object.assign(m, modelPanel.getTables(m)); m.title = {...others, ...(title ? {[lang]: title} : {})}; modelPanel.setModel(m); }   // the tables keep the title they loaded
  if (work) m.work = work; else delete m.work;
  projectTabs.markDirty(); say(tr('work.saved'));
}});
function editWork() {
  if (refuseLocked()) return;
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  if (textDirty) { say(tr('work.pendingText')); return; }
  const m = ctxModel(); workDialog.show({title: m.title?.[lang] ?? '', work: m.work});
}
const authorProbes = () => (model.probes ?? []).map((p) => p.name);
/** The owner locks (against slips in class or in a talk) and unlocks the open project; nothing of this goes to the file. */
function toggleOwnLock() {
  if (lock) { if (lock.kind === 'own') { setLock(null); say(tr('lock.unlocked')); } return; }
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }
  if (textDirty) { say(tr('lock.pendingText')); return; }
  captureContext(); setLock({kind: 'own', probes: authorProbes()}); say(tr('lock.locked'));
}
/** A free copy in a tab of its own, with the reader's values and probes; the protected model stays in its tab. */
function copyLocked() {
  if (!lock) return;
  if (modelPanel.hasErrors()) { say(tr('run.invalid', {message: tr('tab.model')})); return; }   // a value typed wrong would be left out of the copy
  let said = 'lock.copied';
  const from = lock, r = projectTabs.duplicate();
  if (r && r.ok === false) { say(r.message); return; }
  setLock(null);
  projectTabs.setActiveName(tr('lock.copyName', {name: projectTabs.activeName.replace(/ \(\d+\)$/, '')}));
  if (from.kind === 'link') {   // where it came from goes in the text of the main model, so the copy never passes for the original
    goToDepth(0);
    const text = modelEvlmText();
    if (text !== null) { evlmDoc = createLayoutDocument(copyText(text, from, tr('lock.copyOf')), {lang}); evlmGenerated = false; showDocumentText(); }
    else said = 'lock.copiedNoOrigin';   // the reason is in the console
  }
  projectTabs.markDirty(); say(tr(said, {origin: from.origin ?? ''}));
}
/** Back to the model as it was opened: values, probes and results of the reader are left. */
function restoreLocked() {
  if (!lock?.text) return;
  const r = openModelTextHere(lock.text, lock.name, lock);
  if (r.ok) { projectTabs.markClean(); say(tr('lock.restored')); }
}
function openModelTextHere(text, name, protect = null, hierarchy = tabHierarchy) {
  const previous = lock;
  lock = null;
  const r = readModelText(text, name, hierarchy);
  setLock(!r.ok ? previous : protect ? {...protect, text, name, probes: authorProbes(), base: {values: currentValues(), simulation: simulationSign()}} : null);
  if (r.ok) { tabHierarchy = devLayout && hierarchy === true; startScenarios(); }
  return r;
}
function readModelText(text, name, hierarchy = tabHierarchy) {
  try {
    if (text.length > MAX_FILE_BYTES) throw new Error(tr('file.tooBig', {mb: MAX_FILE_BYTES / 1048576}));
    const isText = /\.(evlm|eevl)$/i.test(name) || /^(\s|%[^\n]*\n)*(evlm|model)\b/.test(text);
    if (isText) {
      if (!/^(\s|%[^\n]*\n)*evlm\b/.test(text) && /^(\s|%[^\n]*\n)*model\b/.test(text)) throw new Error(tr('text.oldForm'));
      const d = createLayoutDocument(text, {lang}, hierarchy), v = d.view;
      textEditor?.setText(text); textDirty = true; showViewProblems(v);
      if (!v.model) { selectTab('edit', 'model'); throw new Error(tr('text.item', v.problems.syntax[0])); }
      const r = checkModel(v.model);
      if (!r.ok) throw new Error(r.message);
      loadModel(r.model, tr('file.openUndo'));
      evlmDoc = d; evlmGenerated = false; textEditor?.setText(text); textDirty = false; showViewProblems(v);
      reportLayout(v);
      say(v.layout?.refused ? tr('layout.undrawn') : v.mode === 'generated' ? tr('text.appliedLayout', {placed: v.layout.placed, nets: v.layout.netsRouted}) : tr('text.loadedAsText'));
      return {ok: true};
    }
    const r = checkModel(JSON.parse(text));
    if (!r.ok) throw new Error(r.message);
    loadModel(r.model, tr('file.openUndo'));
    evlmDoc = null; evlmGenerated = false;   // a .json model has no text yet: saving makes its .evlm document
    reportLayout({layout: {diagnostics: modelIrregularities(r.model)}});
  } catch (e) {
    const message = String(e?.message ?? e); say(tr('file.error', {name, message})); log(tr('file.error', {name, message}), 'error');
    return {ok: false, message};
  }
  say(tr('file.opened', {name})); log(tr('file.opened', {name}));
  return {ok: true};
}
function newModelAction() { projectTabs.open({name: tr('tabs.untitled'), reusePristine:false, load: () => { setLock(null); loadModel(newModel(), tr('file.newUndo')); evlmDoc = null; evlmGenerated = false; tabHierarchy = devHierarchy; startScenarios(); return {ok: true}; }}); say(tr('file.newDone')); }
async function openExample(id) {
  const ex = EXAMPLES.find((e) => e.id === id); if (!ex) return {ok: false};
  const name = tr('example.name.' + id);
  say(tr('example.loading'));
  try {
    const data = await fetchExample(ex), r = openModelText(typeof data === 'string' ? data : JSON.stringify(data), ex.format === 'text' ? `${id}.evlm` : name, name, id, {kind: 'example'});
    if (ex.run && r?.ok !== false) setTabRun(ex.run);
    return r;
  }
  catch (e) { const message = String(e?.message ?? e); say(tr('example.error', {name, message})); log(tr('example.error', {name, message}), 'error'); return {ok: false, message}; }
}

// ---------- open by link (docs/FAST-SIM.md, "Abrir por link") ----------
const linkErrorText = (e) => tr('link.err.' + (e?.kind ?? 'linkNetwork'), e?.params ?? {});
/**
 * The .evlm files a model asks for beside it (`component('x.evlm')`), joined to its text: the same way for a link and for a folder. `read(path)` gives the text of one of them.
 * -> {text, joined: how many files, left: the ones that were not read}.
 */
async function joinFiles(text, path, read) {
  if (!fileRefs(text, {links: true}).length) return joinRemote({text, joined: 0, left: [], libraries: {}, changed: [], refused: []});
  // a biblioteca de um link (`library('https://.../x.evlib')`, docs/evlm/PLANO.md etapa 15) é baixada das mesmas três origens de Abrir de link; o resto, como antes
  const readAny = async (p) => { if (!isLink(p)) return read(p); try { return (await fetchLinkedText(p)).text; } catch (e) { return e.kind === 'tooBig' ? {error: 'fileTooLarge'} : null; } };
  const {files} = await collectFilesAsync(text, {path, read: readAny, links: true, programs: false}), {text: whole, packed, left, changed, libraries: accepted, refused} = packModel(text, {path, files});
  // only the libraries read and accepted (their sha256= matches) go to the palette; one refused is said, never shown or offered as an update
  const libraries = Object.fromEntries(accepted.filter((p) => typeof files[p] === 'string').map((p) => [p, files[p]]));
  return joinRemote({text: whole, joined: new Set(packed.map((p) => p.path)).size, left, libraries, changed, refused: refused.map((r) => r.ref)});
}
/**
 * The text files of the section `files` (`remote('https://.../limit.h', name='limit.h')`, docs/evlm/PLANO.md etapa 15), downloaded from the three origins of «Abrir de link»
 * and put in the model as fences, so it opens offline. A .wasm stays in the project folder (not here), and one of a private repository (`auth='github'`, etapa 18) is not read.
 */
async function joinRemote(all) {
  const wanted = remoteFiles(all.text);
  if (!wanted.length) return all;
  const got = {};
  for (const f of wanted) {   // each address once; a declaration is of its own model (pack.js, packRemoteFiles)
    if (f.auth || f.fenced || isFolderOnly(f.name) || got[f.url]) continue;   // the copy already in the model is kept (Decisão 24); a .wasm stays in the project folder
    try { got[f.url] = {text: (await fetchLinkedText(f.url)).text}; } catch { /* stays as a link: listed in `left` */ }
  }
  const p = packRemoteFiles(all.text, got);
  return {...all, text: p.text, joined: all.joined + p.packed.length, left: [...all.left, ...p.left]};
}
/** Reads a file beside a linked one: same repository, same revision (remote-file.js). Null when it is not there. */
const readBeside = (url) => async (path) => { const at = besideLink(url, path); if (!at) return null; try { return (await fetchLinkedText(at)).text; } catch (e) { return e.kind === 'tooBig' ? {error: 'fileTooLarge'} : null; } };
/** `url`: the link they came from, to say when what was joined was not checked and may be another next time. */
const joinedText = ({joined, left, refused = []}, url = '') => [joined ? tr('files.joined', {n: joined}) : '', joined && url && !besideFixed(url) ? tr('files.moving') : '', left.length ? tr('files.left', {files: left.join(', ')}) : '', refused.length ? tr('files.refused', {files: refused.join(', ')}) : ''].filter(Boolean).join(' ');
/**
 * The libraries a model names (`library(...)`, from the folder or by link) are shown in the palette as the model opens (docs/BIBLIOTECAS-COMPONENTES.md, Decisão 24): a new
 * one is installed, the same one is already there, and the copies of the components the model uses are already in it. Another version of one that is installed stays as it
 * is (Bibliotecas… changes it), and a file that is not a library is only said.
 */
async function showModelLibraries(all) {
  const shown = [], notes = [];
  for (const [p, text] of Object.entries(all.libraries ?? {})) {
    const c = libraries.check(text, {lang}), name = c.library ? localText(c.library.title, lang, c.library.name) : p.split('/').pop();
    if (!c.ok || c.status === 'changed') { notes.push(tr(c.ok ? 'lib.shownOther' : 'lib.fileBad', {name})); continue; }
    try { if (c.status === 'new') await libraries.install(text, {lang}); shown.push(name); } catch (e) { notes.push(libraryError(e)); }
  }
  const t = [shown.length ? tr('lib.shownFromModel', {names: shown.join(', ')}) : '', ...notes].filter(Boolean).join(' ');
  if (t) { say(t); log(t); }
}
/**
 * The new version notice (docs/evlm/PLANO.md, etapa 16): the copies in the model whose library changed since they were made (`all.changed`, from pack.js) are offered
 * Update, Keep and See changes. Nothing changes before Update; each copy is updated as «Atualizar a cópia» does (wires and parameter values stay).
 */
const libraryVersionDialog = createLibraryVersionDialog({tr});
function offerLibraryVersions(all) {
  const changes = (all.changed ?? []).filter((c) => model.submodels?.[c.name]);
  if (!changes.length) return;
  const docAtOpen = evlmDoc;
  libraryVersionDialog.show(changes.map((c) => ({name: c.name, library: localText(c.info.title, lang, c.info.name), version: c.version})), {
    diffOf: (i) => { const c = changes[i], before = copyBlockText(docAtOpen?.text ?? '', c.name); return before === null ? '' : diffText(comparable(before, c.component), comparable(c.text, c.component)); },
    update: () => {
      if (evlmDoc !== docAtOpen) { say(tr('libv.moved')); return []; }
      const done = [];
      for (const c of changes) {
        const component = {name: c.component, title: c.info.components.find((x) => x.name === c.component)?.title ?? {}, text: c.text};
        if (updateCopy(c.name, {entry: {id: c.library, library: c.info, origin: c.ref}, component})) done.push(c.name);   // the copy keeps the origin it came from
      }
      if (done.length) { const t = tr('libv.updated', {names: done.join(', ')}); say(t); log(t); }
      return done;
    },
  });
}
/** A model of the open folder. With files beside it, what opens is a copy with everything, under another name: the files of the folder stay as they are. */
async function openFolderModel(text, name, path) {
  if (!/\.evlm$/i.test(name) || (!fileRefs(text, {links: true}).length && !remoteFiles(text).length)) return openModelText(text, name);
  const all = await joinFiles(text, path, (p) => folder.readPath(p)), r = openModelText(all.text, all.joined ? name.replace(/(\.evlm)$/i, `_${tr('files.suffix')}$1`) : name);
  if (r?.ok) { say(joinedText(all)); log(joinedText(all)); await showModelLibraries(all); offerLibraryVersions(all); }
  return r?.ok && all.joined ? {...r, detached: true} : r;
}
/** Downloads an .evlm from a public link and opens it in a tab of its own. Nothing of it runs before Simulate, and saving never touches the origin. */
async function openModelLink(link) {
  let file;
  try { file = await fetchLinkedText(link); } catch (e) { return {ok: false, message: linkErrorText(e)}; }
  if (!/^\uFEFF?(\s|%[^\n]*\n)*(evlm|evlib)\b/.test(file.text)) return {ok: false, message: tr('link.err.linkNotModel')};
  // the address of a Gist ends in `raw`: the name of the tab is then the model's own
  const name = /\.(evlm|evlib)$/i.test(file.name) ? file.name : `${/^\s*(?:model|library)\s+([A-Za-z]\w*)/m.exec(file.text)?.[1] ?? 'model'}.${/^\uFEFF?(\s|%[^\n]*\n)*evlib\b/.test(file.text) ? 'evlib' : 'evlm'}`;
  const all = /\.evlm$/i.test(name) ? await joinFiles(file.text, linkPath(file.url), readBeside(file.url)) : {text: file.text, joined: 0, left: []};
  const r = await openModelText(all.text, name, undefined, undefined, {kind: 'link', origin: file.url, sha256: file.sha256 ?? ''});
  if (!r?.ok) return {ok: false, message: r?.message ?? tr('link.err.linkNotModel')};
  if (!/\.evlib$/i.test(name)) { const key = file.sha256 ? 'link.openedPinned' : 'link.opened'; say([tr(key, {name, from: linkSource(file.url)}), joinedText(all, file.url)].filter(Boolean).join(' ')); log([tr(key, {name, from: file.url}), joinedText(all, file.url)].filter(Boolean).join(' ')); }
  await showModelLibraries(all); offerLibraryVersions(all);
  return {ok: true};
}
const openLinkDialog = createOpenLinkDialog({tr, openLink: openModelLink});
/** The model of `?model=<link>`; when it cannot be opened, the dialog shows the link and the reason. */
async function openPageLink() {
  let link = null;
  try { link = pageLink(location.href); } catch (e) { openLinkDialog.show('', linkErrorText(e)); return; }
  if (!link) return;
  say(tr('link.loading'));
  const r = await openModelLink(link);
  if (!r.ok) { say(r.message); openLinkDialog.show(link, r.message); }
}

/** What the open model means as Save would write it, read from a copy: the document and its history stay as they are. Null when it cannot be written. */
function openModelIr() {
  try {
    const create = (t) => createLayoutDocument(t, {lang});
    return create(evlmSaveText({doc: evlmDoc && create(evlmDoc.text), generated: evlmGenerated, dirtyText: textDirty && textEditor ? textEditor.getText() : null, model: buildModel(), lang, create, print: (m) => printEvlmModel(m).text}).text).view.ir;
  } catch { return null; }
}
/** Save writes every run setting; a file written by hand may leave out the ones that have the default value. */
const withSimDefaults = (ir) => ({...ir, models: {...ir.models, [ir.root]: {...ir.models[ir.root], simulation: {type: 'transient', ...DEFAULT_SIM, ...ir.models[ir.root].simulation}}}});
/** What the dialog "Compartilhar modelo" says of a published file: whether it opens, whether it is the open model, and whether its address can change. */
async function checkSharedModel(link) {
  let file;
  try { file = await fetchLinkedText(link); } catch (e) { return {ok: false, message: linkErrorText(e)}; }
  const published = /^\uFEFF?(\s|%[^\n]*\n)*evlm\b/.test(file.text) ? createEvlmDocument(file.text, {lang}).view : null;
  if (!published) return {ok: false, message: tr('link.err.linkNotModel')};
  if (!published.model) return {ok: false, message: tr('share.syntax', {message: published.problems.syntax[0]?.message ?? ''})};
  const {fixed: revision, ref} = linkRevision(file.url), notes = [], add = (kind, key, params) => notes.push({kind, text: tr(key, params)});
  const beside = await joinFiles(file.text, linkPath(file.url), readBeside(file.url)), whole = beside.joined ? createEvlmDocument(beside.text, {lang}).view : published;   // with the files beside it, as it opens
  const runs = !beside.left.length && whole.canSimulate;   // the text for a paper only says it simulates when that was checked
  const fixed = revision && (!(beside.joined || beside.left.length) || besideFixed(file.url));   // the whole of it: with files beside it that may change, or that are missing and may appear, it is not a fixed version
  if (beside.joined) add('ok', 'share.joined', {n: beside.joined});
  if (beside.left.length) add('warn', 'share.files', {files: beside.left.join(', ')});
  else if (runs) add('ok', 'share.opens');
  else add('warn', 'share.cannotRun', {message: [...whole.problems.validation.filter((p) => p.severity === 'error'), ...whole.problems.engine][0]?.message ?? ''});
  if (!projectIsEmpty()) {
    const ir = openModelIr();
    if (ir && whole.ir) add(...(['none', 'graphic'].includes(classifyChange(withSimDefaults(ir), withSimDefaults(whole.ir)).kind) ? ['ok', 'share.same'] : ['warn', 'share.different']));
  }
  if (/\brng\s*\(\s*['"]shuffle['"]/i.test(beside.text)) add('warn', 'share.shuffle');   // without rng, a draw always starts from the same seed
  if (revision && !fixed) add('warn', 'share.besideMoving'); else add(fixed ? 'ok' : 'warn', fixed ? 'share.fixed' : 'share.moving', {ref: ref || linkSource(file.url), commit: ref.slice(0, 7)});
  const main = published.ir?.models?.[published.ir.root]?.simulation ?? {}, left = Object.keys(DEFAULT_SIM).filter((k) => !(k in main));
  if (!published.model.work?.authors) add('warn', 'share.noAuthors');
  if (!testedLabel(published.model.tested)) add('warn', 'share.untested');
  else if (left.length) add('warn', 'share.leftOut', {tested: testedLabel(published.model.tested), names: left.join(', ')});
  else add('ok', 'share.tested', {tested: testedLabel(published.model.tested)});
  const title = published.model.title?.[lang] || published.model.name || file.name;
  return {ok: true, notes, fixed, build: ({pin}) => {
    const sha256 = pin ? sha256Text(file.text) : '', url = shareLink(location.href, file.url, {sha256});
    return {link: url, readme: `[${tr('share.readme', {title: title.replace(/([\\[\]])/g, '\\$1')})}](${url})`,
      article: tr(`share.article${runs ? '' : 'Open'}${fixed ? 'Fixed' : ''}`, {title, link: url, file: file.url, commit: ref}) + (sha256 ? ` SHA-256: ${sha256}.` : '')
        + (testedLabel(published.model.tested) ? ` ${tr('tested.with', {tested: testedLabel(published.model.tested)})}` : '')};
  }};
}
const shareLinkDialog = createShareLinkDialog({tr, check: checkSharedModel, say});

// ---------- text tab (docs/FAST-SIM-TEXT.md) ----------
/** Lists errors and warnings under the editor (text + line/column, no innerHTML). */
function showProblems(errors, warnings = []) {
  const box = $('#text-problems'); box.replaceChildren();
  for (const [list, key, kind] of [[errors, 'text.errors', 'error'], [warnings, 'text.warnings', 'warn']]) {
    if (!list.length) continue;
    const ul = el('ul'); for (const e of list.slice(0, 50)) ul.append(el('li', {'data-kind': kind}, tr('text.item', e)));
    box.append(el('h4', {}, tr(key, {n: list.length})), ul);
  }
  box.hidden = !box.childElementCount;
}
/** The problems of an .evlm view in the Text tab: syntax and meaning errors, then warnings and what the FastSim does not run yet. */
function showViewProblems(v) {
  const p = v.problems;
  showProblems([...p.syntax, ...p.validation.filter((e) => e.severity === 'error'), ...(v.stale ? [] : layoutErrors(v))], [...p.validation.filter((e) => e.severity !== 'error'), ...p.engine]);
}
/**
 * The checks of the last run (evlm/checks.js) under the Text tab, each with its line in the document as it is now (found by its name,
 * so a line moved since the run is the line shown), and in the console: ✓ or ✗, what was measured and the limit.
 */
/** Each check in the output, also when the Text tab is closed. */
const logChecks = (results, head = '') => { for (const r of results ?? []) log(head + formatCheck(r, lang), r.passed ? 'info' : 'warn'); };
function showChecks(results) {
  const box = $('#text-problems');
  box.querySelector('[data-checks]')?.remove();
  if (!results?.length) { box.hidden = !box.childElementCount; return; }
  const v = evlmDoc?.view, lines = new Map((v?.ir?.models?.[v.root]?.checks ?? []).map((c) => [c.name, c.source?.line]));
  const passed = results.filter((r) => r.passed).length, sec = el('section', {'data-checks': ''}), ul = el('ul');
  for (const r of results) {
    const line = lines.get(r.name) ?? r.line, text = formatCheck(r, lang);
    ul.append(el('li', {'data-kind': r.passed ? 'ok' : 'warn'}, line ? tr('text.checkItem', {line, text}) : text));
    log(text, r.passed ? 'info' : 'warn');
  }
  sec.append(el('h4', {}, tr('text.checks', {passed, n: results.length})), ul);
  box.append(sec); box.hidden = false;
  log(tr('run.checks', {passed, n: results.length}), passed === results.length ? 'info' : 'warn');
}
/** Shows the netlist-mode notice (no diagram) in the Text tab. */
function refreshTextState() {
  const n = $('#text-notice'), mode = !!(model.netlist && !model.diagram);
  n.hidden = !mode; n.textContent = mode ? tr('text.netlistMode') : '';
  textConfirm = null;
}
function generateText() {
  if (path.length) { say(tr('text.inSubmodel')); return; }
  const text = modelEvlmText({withDraft: false});
  if (text === null) return;
  textEditor.setText(text); textDirty = false; showViewProblems(evlmDoc.view); textConfirm = null; say(tr('text.generated'));
}
/** The text becomes the document's new revision (one step of its undo) and the diagram is drawn again from it. Returns {ok, message}. */
function applyText() {
  if (refuseLocked()) return {ok: false, message: tr('lock.refusedLong')};
  if (path.length) { say(tr('text.inSubmodel')); return {ok: false, message: tr('text.inSubmodel')}; }
  const text = textEditor.getText();
  if (!/^(\s|%[^\n]*\n)*evlm\b/.test(text) && /^(\s|%[^\n]*\n)*model\b/.test(text)) { say(tr('text.oldForm')); return {ok: false, message: tr('text.oldForm')}; }
  // a text whose drawing would break a hard rule does not replace the drawing on the screen: document, netlist and drawing stay, and the text waits in its tab
  const drawn = doc.state.components.length > 0, keep = (v) => drawn && !!v.layout?.refused;
  const d = evlmDoc ?? createLayoutDocument(text, {lang}), v = d.setText(text, {accept: (next) => !keep(next)});
  showViewProblems(v);
  if (keep(v)) {
    undrawn = {text, view: v}; textDirty = true;
    reportLayout(v); say(tr('layout.kept')); log(tr('layout.kept'), 'error');
    return {ok: false, message: tr('layout.kept')};
  }
  evlmDoc = d; evlmGenerated = false;   // text written by a person: from now on its changes go into their own lines
  if (v.stale || !v.model) { const message = v.problems.syntax[0] ? tr('text.item', v.problems.syntax[0]) : tr('text.staleDiagram'); say(message); return {ok: false, message}; }
  const r = checkModel(v.model);
  if (!r.ok) { say(tr('run.invalid', {message: r.message})); return {ok: false, message: tr('run.invalid', {message: r.message})}; }
  try { loadModel(r.model, tr('file.openUndo')); } catch (e) { say(String(e?.message ?? e)); return {ok: false, message: String(e?.message ?? e)}; }
  startScenarios();
  if (d.view === v) try { writeDrawnWires(d, {lang}); } catch (e) { if (!(e instanceof EvlmEditError)) throw e; log(tr('text.notWritten', {message: e.message}), 'warn'); }   // the wires drawn again for the new positions
  textEditor.setText(d.text); textDirty = false;
  const msg = v.mode === 'netlist' ? tr('text.appliedNetlist') : tr('text.appliedLayout', {placed: v.layout?.placed ?? 0, nets: v.layout?.netsRouted ?? 0});
  say(msg); log(msg); reportLayout(v);
  return {ok: true, message: msg};
}
/**
 * The text of the desktop's AI chat becomes the model, all or nothing: it is checked on the view of the new text before
 * the document keeps it (syntax, a drawing that would break a hard rule, the model's own check), so a refusal leaves the
 * document, its revisions and undo/redo, the Text tab, the netlist and the drawing exactly as they were.
 */
function applyTextStrict(text) {
  if (refuseLocked()) return {ok: false, message: tr('lock.refusedLong')};
  if (!/^(\s|%[^\n]*\n)*evlm\b/.test(text) && /^(\s|%[^\n]*\n)*model\b/.test(text)) return {ok: false, message: tr('text.oldForm')};
  const drawn = doc.state.components.length > 0;
  const problem = v => drawn && v.layout?.refused ? tr('layout.kept')
    : v.stale || !v.model ? (v.problems.syntax[0] ? tr('text.item', v.problems.syntax[0]) : tr('text.staleDiagram'))
      : (r => r.ok ? null : tr('run.invalid', {message: r.message}))(checkModel(v.model));
  // What loadModel would refuse (a diagram the editor cannot build with these submodels) is found here, on a registry
  // put back at once, before the document or the page changes.
  const loadable = m => {
    const kept = registry.submodels;
    try {
      registry.setSubmodels(Object.fromEntries(Object.entries(m.submodels ?? {}).map(([k, sub]) => [k, normalizeSub(sub)])));
      if (m.diagram) fromJSON(structuredClone(m.diagram), registry);
      return null;
    } catch (e) { return String(e?.message ?? e); } finally { registry.setSubmodels(kept); }
  };
  const refusal = v => problem(v) ?? loadable(checkModel(v.model).model);
  const previous = evlmDoc, wasGenerated = evlmGenerated;
  const d = evlmDoc ?? createLayoutDocument(text, {lang});
  let why = null;
  const v = d.setText(text, {accept: next => !(why = refusal(next))});
  why ??= refusal(v);   // the same text: nothing was drawn anew, check it as it is
  if (why) { say(why); return {ok: false, message: why}; }
  const r = checkModel(v.model);
  evlmDoc = d; evlmGenerated = false;
  try { loadModel(r.model, tr('file.openUndo')); }
  catch (e) {
    // Not expected after the checks above (the same model, the same registry). If it happens, the text goes back with the
    // document's undo; its redo list, emptied by the new text, is not brought back.
    if (d === previous && d.canUndo && d.text === text) d.undo();
    evlmDoc = previous; evlmGenerated = wasGenerated;
    say(String(e?.message ?? e)); return {ok: false, message: String(e?.message ?? e)};
  }
  startScenarios();
  if (d.view === v) try { writeDrawnWires(d, {lang}); } catch (e) { if (!(e instanceof EvlmEditError)) throw e; log(tr('text.notWritten', {message: e.message}), 'warn'); }
  textEditor.setText(d.text); textDirty = false;
  const msg = v.mode === 'netlist' ? tr('text.appliedNetlist') : tr('text.appliedLayout', {placed: v.layout?.placed ?? 0, nets: v.layout?.netsRouted ?? 0});
  say(msg); log(msg); reportLayout(v);
  return {ok: true, message: msg};
}
/** What the automatic layout could not keep (docs/VISUAL-EDITOR.md, "Diagnósticos"), in the output and in the interface language. */
function reportLayout(v) {
  if (devLayout) for (const {where, trial} of v.layout?.hierarchyTrials ?? []) {
    log(`${where}: ${tr(!trial || trial.skipped ? 'layout.devSkipped' : trial.selected ? 'layout.devSelected' : 'layout.devRejected')}${trial ? ` — ${JSON.stringify(trial)}` : ''}`, 'info');
  }
  for (const d of v.layout?.diagnostics ?? []) log(layoutText(d), {info: 'info', error: 'error'}[d.severity] ?? 'warn');
}
/** An edit made by hand on the Canvas keeps the rules of the domains (docs/VISUAL-EDITOR.md): the wires it leaves against a rule are routed again, or it is taken back. */
const settleEdit = createSettleEdit({registry, tr: (k, p) => tr(k, p), log: (text) => log(text, 'error'), toState: (document) => fromJSON(document, registry).state});
const layoutText = (d) => `${d.where}: ${tr(`layout.${d.code}`, d.params)}`;
/** Errors of the drawing for the list of the Text tab, at the line of the first component involved. The netlist is right: they never stop Simulate. */
function layoutErrors(v) {
  return (v.layout?.diagnostics ?? []).filter((d) => d.severity === 'error').map((d) => {
    const level = d.where.startsWith('submodel ') ? d.where.slice(9) : v.root, src = v.sources?.[level]?.[String(d.params.components ?? '').split(', ')[0]];
    return {line: src?.line ?? 1, col: src?.col ?? 1, message: layoutText(d)};
  });
}
/** A document that was drawn again on its own (a structural parameter, a block of a library): what the page shows is what it holds. */
function loadView(v) {
  const c = checkModel(v.model);
  if (c.ok) { loadModel(c.model, tr('file.openUndo')); showViewProblems(v); reportLayout(v); }
}
/** The Text tab shows the document as it is now, unless it holds text not applied: that text is the person's and is never replaced. */
function showDocumentText() {
  if (!textEditor || textDirty || path.length || !evlmDoc) return;
  if (textEditor.getText() !== evlmDoc.text) { textEditor.setText(evlmDoc.text); showViewProblems(evlmDoc.view); }
}
/** Download of the Text tab: text not applied as typed; otherwise the document, with the diagram's pending changes written into it first. */
function saveText() {
  const name = fileStem(model) + '.evlm';
  let text = textEditor.getText();
  if (!textDirty && !path.length) { text = modelEvlmText({withDraft: false}); if (text === null) return; showDocumentText(); }
  download(name, 'text/plain', text); say(tr('file.saved', {name}));
}

// ---------- simulation (module Worker) ----------
let worker = null, runId = 0, shownFigs = [], nextFig = 1;
const LIVE_KEY = 'eevl-fast-sim-live', CONT_KEY = 'eevl-fast-sim-continuous', WIN_KEY = 'eevl-fast-sim-window', RT_KEY = 'eevl-fast-sim-realtime';
/** How the reader last chose to see a run, kept in the browser. */
const readerRun = () => ({live: store.get(LIVE_KEY) === '1', continuous: store.get(CONT_KEY) === '1', realtime: store.get(RT_KEY) === '1', window: Number(store.get(WIN_KEY)) > 0 ? Number(store.get(WIN_KEY)) : 1});
let {live: liveOn, continuous: contOn, realtime: realtimeOn, window: windowSec} = readerRun();
// An example with commands says how it runs (`run` in examples.js): this holds for its tab only, and what is changed there is not kept as the choice of the reader.
let tabHasRun = false, readerAnalysis = 'tran', readerMode = 'edit';
const keepRun = (key, value) => { if (!tabHasRun) store.set(key, value); };
/** {live, continuous, realtime, window, mode, analysis} of this tab, or null: the choices of the reader again, as they were before the first tab with its own. */
function setTabRun(run) {
  if (!run && !tabHasRun) return;
  if (!tabHasRun) { readerAnalysis = an.type; readerMode = canvasMode; }
  tabHasRun = !!run;
  an.type = run ? run.analysis ?? 'tran' : readerAnalysis;
  const r = {...readerRun(), ...run};
  liveOn = r.live; contOn = r.continuous; realtimeOn = r.realtime; windowSec = r.window;
  showSimFields(); syncSimIcon();
  modeToggle.setMode(run ? run.mode ?? 'interact' : readerMode);
}
const captureTabRun = () => (tabHasRun ? {live: liveOn, continuous: contOn, realtime: realtimeOn, window: windowSec, mode: canvasMode, analysis: an.type} : null);
let paused = false;
/** Analysis type (same four as the circuit editor: op, dc, ac, tran) and the settings of the DC and AC sweeps; kept in the browser, not in the model. */
const AN_KEY = 'eevl-fast-sim-analysis';
const AN_DEFAULT = {type: 'tran', dc: {param: '', start: 0, stop: 1, points: 11, out: ''}, ac: {input: '', amp: 0.01, out: '', fstart: 0.1, fstop: 10, points: 20, settle: 5, measure: 5}};
let an = (() => { try { const s = JSON.parse(store.get(AN_KEY) ?? 'null'); return {...AN_DEFAULT, ...s, dc: {...AN_DEFAULT.dc, ...s?.dc}, ac: {...AN_DEFAULT.ac, ...s?.ac}}; } catch { return structuredClone(AN_DEFAULT); } })();
const saveAn = () => store.set(AN_KEY, JSON.stringify(tabHasRun ? {...an, type: readerAnalysis} : an));
const AN_TYPES = ['op', 'dc', 'ac', 'tran'];
/** Analyses disabled for now: parameter sweep and AC (future work: with PWM switching they must work on average values). Empty the set to re-enable them; engine code and tests stay.
 *  The operating point is the power flow of the SEP regions (docs/SEP-FLOW-CANVAS.md): it needs one in the diagram and is not kept for the next visit. */
const FUTURE_ANALYSES = new Set(['dc', 'ac']);
if (an.type === 'op' || FUTURE_ANALYSES.has(an.type)) { an.type = 'tran'; saveAn(); }
function syncSimIcon() {
  const b = $('#sim-config'), name = `${tr('tb.simConfigTip')}: ${tr('an.' + an.type)}`;
  b.replaceChildren(strokeIcon('sim-' + an.type, {className: 'ce-icon'})); b.title = name; b.setAttribute('aria-label', name);
}
/** Visualization widgets of the Canvas that take part in a run (a disabled component is not in the circuit that runs). */
const widgetSinks = () => doc.state.components.filter((c) => isFastSimWidget(c.type) && !isFastSimCommand(c.type) && c.disabled !== true);
/** The widgets show what the finished run recorded (the last value; the scope, the whole series: it draws the window it asks for). */
function feedWidgets(result) { widgetRunState.setMany(Object.fromEntries(widgetSinks().filter((c) => !scopes.has(c.id)).map((c) => [c.id, sinkState(c.type, seriesFromResult(result, c.id))]))); }
/* Commands of the widgets (W3): Interact mode of the shared Canvas; the commands go to the Worker of a LIVE run that is not paused (docs/WIDGETS-CANVAS-PLANO.md, 7). */
let canvasMode = 'edit', replaying = false;   // replaying: the run repeats the commands recorded in a scenario, and takes no others
/** The commands of the last live run, for a scenario to keep: {rows: [[t, id, value]], n, end, continuous}. A run stopped by hand has the ones of its chunks.
 *  Past MAX_COMMANDS only the count `n` goes on: such a recording is not offered, for a part of it would pass for the whole. */
let recorded = null;
const recordedRows = (log) => log.map((e) => [e.t, e.id, e.value]);
function record(inputs) {
  const before = recorded.n; recorded.n += inputs.length;
  if (recorded.n <= MAX_COMMANDS) { recorded.rows.push(...recordedRows(inputs)); return; }
  recorded.rows = [];
  if (before <= MAX_COMMANDS) { const m = tr('scn.cmdFull', {max: MAX_COMMANDS}); say(m); log(m, 'warn'); }
}
/** The faces show the commands being repeated: an axis of an XY control changes only its half of the value. */
function showReplayed(inputs) {
  const next = {};
  for (const e of inputs) {
    const {id, axis} = channelOf(e.id), c = axis && doc.state.components.find((x) => x.id === id);
    next[id] = {value: axis ? {...(next[id]?.value ?? widgetRunState.get(id)?.value ?? (c && initialValue(contractTypeOf(c.type), widgetParamsOf(c, widgetRunState.paramsOf(id))))), [axis]: e.value} : e.value, pressed: e.kind === 'event' && e.value !== 0, enabled: false};
  }
  widgetRunState.setMany(next);
}
/** Oscilloscopes of the run (W5a): the Worker samples at every step and sends what each screen shows; a held screen keeps its picture while the acquisition goes on. */
const scopes = new Map();   // id -> {view: the last {traces, t0, t1, trigger} received, state, frozen, warned}
let scopeData = null;   // the raw samples of the finished run, {id: {channels, stored, capture, memory}}
const showScopes = (ids) => widgetRunState.setMany(Object.fromEntries(ids.map((id) => { const s = scopes.get(id); return [id, {scope: s.frozen ? s.still : s.view && {...s.view, state: s.state}, frozen: s.frozen, live: !!worker}]; })));
function onInstruments(list) {
  for (const i of list) {
    const s = scopes.get(i.id) ?? {frozen: false}; scopes.set(i.id, s);
    s.view = i.capture ?? i.rolling ?? s.view; s.state = i.state;
    if (i.memory.limitedBy && !s.warned) { s.warned = true; log(tr(`scope.limit.${i.memory.limitedBy}`, {name: i.id, n: i.memory.maxRows, time: Number((i.memory.to - i.memory.from).toPrecision(3))}), 'warn'); }
  }
  showScopes(list.map((i) => i.id).filter((id) => !scopes.get(id).frozen));
}
/** The button of a scope: arms a stopped Single again, else holds the screen or lets it go on. */
function holdScope(id) {
  const s = scopes.get(id);
  if (!s || !worker) return;
  if (s.frozen) s.frozen = false;
  else if (s.state === 'stopped') { worker.postMessage({type: 'instrument', id, action: 'arm'}); s.state = 'waiting'; }
  else { s.frozen = true; s.still = s.view && {...s.view, state: s.state}; }
  showScopes([id]);
}
let acquiring = null;   // the Worker of the run with oscilloscopes: it has samples from the first step, before its first report
let collecting = null;   // {worker, timer}: a stopped run whose Worker still has to hand over its raw samples
const COLLECT_MS = 3000, ASK_MS = 5000;
function endCollect() { if (!collecting) return; clearTimeout(collecting.timer); collecting.worker.terminate(); collecting.done(); collecting = null; }
/** Stop: the page is free at once, and the Worker `w` ends as soon as it gives the samples of the oscilloscopes (or after COLLECT_MS, when it is busy). */
function collectScopes(w) {
  let done; const ready = new Promise((r) => { done = r; });
  collecting = {worker: w, done, ready, timer: setTimeout(endCollect, COLLECT_MS)};
  w.onerror = (e) => { e.preventDefault?.(); if (collecting?.worker === w) endCollect(); };
  w.onmessage = ({data: msg}) => { if (collecting?.worker !== w || (msg?.type !== 'collected' && msg?.type !== 'result')) return; scopeData = msg.instruments ?? null; if (msg.list) onInstruments(msg.list); endCollect(); };
  w.postMessage({type: 'collect'});
}
let asked = 0;
/** What the oscilloscope `id` keeps, {channels, stored, capture, memory}, from the run in progress or from the last one; null when there is nothing. */
async function scopeSamples(id) {
  if (collecting) await collecting.ready;
  const w = worker;
  if (!w || w !== acquiring) return scopeData?.[id] ?? null;
  const request = ++asked;
  const data = await new Promise((resolve) => {
    const end = (v) => { clearTimeout(timer); w.removeEventListener('message', on); resolve(v); }, timer = setTimeout(end, ASK_MS, null);
    const on = ({data: msg}) => { if (msg?.type === 'instrumentReply' && msg.request === request) end(msg.data ?? null); else if (msg?.type === 'result' || msg?.type === 'error') end(null); };
    w.addEventListener('message', on); w.postMessage({type: 'instrument', id, action: 'all', request});
  });
  return data ?? scopeData?.[id] ?? null;   // the run ended meanwhile: its samples came with the result
}
const scopeTitle = (id) => String(doc.getComponent(id)?.params.caption || '').trim() || id;
/** The interval on the screen of a scope as a figure, with every stored sample: the zoom and the cursors are the ones of the figures. */
async function openScopeFigure(id) {
  const s = scopes.get(id), view = s?.frozen ? s.still : s?.view, n = runId, data = await scopeSamples(id), seen = data && screenCurves(data, view);
  if (n !== runId) return;
  if (!seen) { say(tr('scope.noData')); return; }
  if (seen.reduced) log(tr('scope.reduced', {name: id}), 'warn');
  const fig = Math.max(nextFig, ...shownFigs.map((k) => k + 1)); nextFig = fig + 1; shownFigs.push(fig);
  const c = doc.getComponent(id), title = scopeTitle(id), spec = c?.type === 'xyscope'
    ? curvesSpec([pathCurve(seen.curves, title)], {id: fig, xunit: null, equal: [true, 1, '1', 'true'].includes(c.params.equal), labels: {x: String(c.params.xlabel ?? 'x'), y: String(c.params.ylabel ?? 'y'), title}})
    : curvesSpec(seen.curves, {id: fig, xlim: [seen.t0, seen.t1], labels: {x: tr('run.timeAxis'), y: String(c?.params.unit ?? ''), title}});
  figures.apply({type: 'fig', ops: [{op: 'set', id: fig, spec}], current: fig});
  try { shell.expand('right'); } catch { /* the pane is already open */ }
  if (mobile?.isPhone()) mobile.showPanel('ws');
}
/** CSV of all the samples a scope keeps (its "stored time"), not only of the screen. */
async function saveScopeCsv(id) {
  const n = runId, data = await scopeSamples(id), text = data && n === runId ? samplesCsv(data) : null;
  if (n !== runId) return;
  if (!text) { say(tr('scope.noData')); return; }
  download(`${fileStem(model)}-${id}.csv`.replace(/[^\p{L}\p{N} ._-]+/gu, '_'), 'text/csv', text);
  document.dispatchEvent(new CustomEvent('eevl-export'));
}
function buildScopePanel(comp, {h, t}) {
  if (!isScope(comp.type) || path.length) return null;
  const button = (act, key, run) => { const b = h('button', {type: 'button', class: 'eev-btn', 'data-act': act, title: t(`${key}Tip`), text: t(key)}); b.addEventListener('click', () => run(comp.id)); return b; };
  return h('div', {class: 'eev-actions'}, button('scope-figure', 'scope.figure', openScopeFigure), button('scope-csv', 'scope.csv', saveScopeCsv));
}
let commandsKnown = false;   // the Worker already told the values the run uses for the parameters of the widgets: before that a face could show, and step from, another initial value
const commandsOn = () => !!(worker && liveRun && commandsKnown && !paused && !replaying);
const faceCtl = attachFaceController({
  root: $('#canvas'), container: $('#canvas'), runState: widgetRunState, tr, lang: () => document.documentElement.lang || 'en', mode: () => canvasMode, enabled: commandsOn,
  widgetOf: (id) => { const c = doc.state.components.find((x) => x.id === id); return c && (isFastSimCommand(c.type) || isScope(c.type)) ? {type: contractTypeOf(c.type), params: widgetParamsOf(c, widgetRunState.paramsOf(c.id)), disabled: c.disabled === true} : null; },
  onCommand: (c) => worker?.postMessage({type: 'input', kind: c.kind, channels: c.channels ?? [{id: c.id, value: c.value}]}),
  onHold: ({id}) => holdScope(id),
  onBlocked: (b) => { if (lessonPartName && b.reason === 'disabled') { say(tr('lesson.widgetStopped')); showLessonBar(); } else say(tr(b.reason === 'disabled' ? 'widget.blocked' : b.reason === 'component-disabled' ? 'widget.blockedComponent' : 'widget.err.typed.format')); },
});
/** Development only: the regenerated drawings as images beside the report, in a temporary read-only layer over the page. Nothing here reaches the document, the autosave or the history. */
async function showRegenerationPreview(result, regenerationReport, current = () => true) {
  const {previewModel} = await import('../../assets/js/fastsim/layout-regeneration.js');
  const {circuitImage} = await import('../../assets/js/editor/view/circuit-image.js');
  const layer = document.createElement('div');
  layer.id = 'layout-dev-preview';
  layer.setAttribute('role', 'dialog');
  layer.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:auto;background:#fff;padding:12px;font:13px sans-serif';
  const head = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = tr('layout.devPreviewTitle');
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'ce-btn'; close.textContent = tr('layout.devPreviewClose'); close.style.marginLeft = '12px';
  close.addEventListener('click', () => layer.remove());
  head.append(title, close);
  layer.append(head);
  for (const name of Object.keys(result.profiles)) {
    const fig = document.createElement('figure');
    fig.dataset.profile = name;
    const cap = document.createElement('figcaption');
    const p = result.profiles[name];
    cap.textContent = regenerationReport({...result, profiles: {[name]: p}, published: null}, tr).slice(1).join(' ');
    const m = previewModel(result, name);
    const box = document.createElement('div');
    if (m) { try { box.innerHTML = await circuitImage(printEvlmModel(m).text, {name: `${name}.evlm`, kind: 'fastsim', lang: document.documentElement.lang || 'en'}); } catch (e) { box.textContent = String(e?.message ?? e); } }
    fig.append(cap, box);
    layer.append(fig);
  }
  if (current()) { document.getElementById('layout-dev-preview')?.remove(); document.body.append(layer); }   // a result that the document or a later click has overtaken is dropped, and never takes the newer preview away
}
if (devLayout) {
  $('#layout-dev').hidden = false;
  const select = $('#layout-dev-profile');
  select.value = devHierarchy ? 'hierarchy' : 'conventional';
  select.addEventListener('change', () => { devHierarchy = select.value === 'hierarchy'; });
  // Development only: draws the open model again on a temporary copy, with both profiles from the same connectivity, and reports what each gave. Nothing is installed.
  const functionalState = () => JSON.stringify([wholeModel(), path.length, symbolView, doc.toJSON()]);   // model, context and drawing, with unsaved changes
  // the guard of the asynchronous action (assets/js/fastsim/layout-regeneration.js, regenerationSession): loaded at once, so that EVERY click, even a refused one, takes its turn
  const regenReady = import('../../assets/js/fastsim/layout-regeneration.js').then((mod) => ({mod, session: mod.regenerationSession(functionalState)}));
  $('#layout-dev-regen').addEventListener('click', async () => {
    try {
      // The snapshot is taken before any await: the model and the drawing on screen, with unsaved changes, in one coherent copy. Contexts that are not the root model are refused.
      const contextRefused = path.length > 0 || symbolView;
      const snapshot = contextRefused ? null : structuredClone(wholeModel()), before = contextRefused ? '' : functionalState();
      const {mod, session} = await regenReady;
      const token = session.begin(before);   // a refused click also invalidates the earlier ones
      const current = () => session.isCurrent(token) && !contextRefused;
      const result = contextRefused ? {ok: false, refused: [{code: 'context'}], timings: {}} : mod.regenerateLayout(snapshot);
      if (!contextRefused && !current()) { log(tr('layout.devRefusal.stale'), 'warn'); return; }
      window.__devLayoutRegeneration = result;   // for the browser checks; never read by the application
      for (const line of mod.regenerationReport(result, tr)) log(line, result.ok ? 'info' : 'warn');
      say(tr(!result.ok ? 'layout.devRegenRefusedShort' : result.valid ? 'layout.devRegenDone' : 'layout.devRegenInvalidShort'));
      if (result.ok) await showRegenerationPreview(result, mod.regenerationReport, () => session.isCurrent(token));
    } catch (e) { log(String(e?.message ?? e), 'error'); }
  });
}
const modeToggle = mountModeToggle($('#canvas-mode'), {tr, onChange: (m) => { canvasMode = m; $('#canvas').dataset.canvasMode = m; faceCtl.releaseAll(); refreshWidgetFaces($('#canvas'), doc.state.components); }});
document.addEventListener('languagechange', modeToggle.repaint);   // also after the first load of the texts
/** Command widgets follow the run: enabled during a live run that is not paused (a pause freezes the value); a restart or the end of the run returns them to the Inspector's initial value. */
function syncCommandWidgets() {
  const cmds = doc.state.components.filter((c) => isFastSimCommand(c.type)), live = !!(worker && liveRun) && !replaying;
  if (!worker) { commandsKnown = false; if (scopes.size) showScopes([...scopes.keys()]); }   // the run ended: the pictures stay, without the button
  if (!live || paused) faceCtl.releaseAll();
  widgetRunState.setMany(Object.fromEntries(cmds.map((c) => [c.id, live ? {...(widgetRunState.get(c.id) ?? {}), enabled: commandsOn() && c.disabled !== true} : {enabled: false}])));
}
widgetRunState.subscribe((ids) => { try { refreshWidgetFaces($('#canvas'), doc.state.components, ids); } catch (e) { console.error('widgets', e.message); } });
/** Live mode state of the current run: chunks are appended to `buf` and the figure `fig` is redrawn at most once per animation frame. */
function startLive(selected) {
  const sinks = widgetSinks();
  let names = selected.length ? [...selected] : probeList().flatMap(probeSignalNames);
  // Without a choice the Worker picks the first recorded signals, but it takes the widgets of the diagram for one: then the Probe blocks are asked for by name.
  if (!names.length && sinks.length && !path.length) names = [...new Set(doc.state.components.filter((c) => c.type === 'probe' && c.disabled !== true).map((c) => String(c.params?.name || c.id)))].slice(0, 4);
  if (shownFigs.length) figures.apply({type: 'fig', ops: shownFigs.map((id) => ({op: 'close', id})), current: 0});
  const fig = nextFig++; shownFigs = [fig]; wsFig = fig;
  const L = {buf: createLiveBuffer({maxPoints: 2000, windowSec: contOn ? windowSec : 0}), fig, names, raf: 0, widgets: sinks, wbuf: null, wraf: 0};
  // the widgets' own buffer is independent of the figure's window: it keeps what the widest scope asks for (a display or LED reads the last raw value)
  const scopeWindow = Math.max(0, ...L.widgets.filter((c) => c.type === 'scope').map((c) => Number(widgetParamsOf(c).window) || 0));
  L.wbuf = createLiveBuffer({maxPoints: 2000, windowSec: contOn ? (scopeWindow || 1) : 0});
  L.widgetIds = new Set(L.widgets.flatMap(widgetSignalNames));
  L.draw = () => {
    L.raf = 0;
    const snap = L.buf.snapshot(), nodes = Object.keys(snap.series);
    if (!nodes.length) return;
    const {spec} = tranWaveformSpec({nodes, time: snap.time, nodeVoltages: snap.series, nodeTimes: snap.times}, {id: fig, labels: {time: tr('run.timeAxis'), volt: '', title: tr('run.liveTitle', {names: L.names.join(', ')})}});
    figures.apply({type: 'fig', ops: [{op: 'set', id: fig, spec: {...spec, id: fig}}], current: fig});
    shareLessonLive();
  };
  // the visualization widgets of the Canvas read their own buffer (their signals are not curves of the figure) and are redrawn at most once per animation frame
  L.drawWidgets = () => {
    L.wraf = 0;
    const snap = L.wbuf.snapshot();
    widgetRunState.setMany(Object.fromEntries(L.widgets.filter((c) => !isScope(c.type)).map((c) => { const st = sinkState(c.type, seriesFromSnapshot(snap, c.id)), v = L.wbuf.lastValue(c.id); return [c.id, Number.isFinite(v) ? {...st, value: v} : st]; })));
  };
  const pick = (obj, inside) => Object.fromEntries(Object.entries(obj ?? {}).filter(([k]) => L.widgetIds.has(k) === inside));
  L.push = (msg) => {
    L.buf.append(msg.t, pick(msg.signals, false), pick(msg.times, false)); if (!L.raf) L.raf = requestAnimationFrame(L.draw);
    if (L.widgets.length) { L.wbuf.append(msg.t, pick(msg.signals, true), pick(msg.times, true)); if (!L.wraf) L.wraf = requestAnimationFrame(L.drawWidgets); }
  };
  L.stop = () => { if (L.raf) { cancelAnimationFrame(L.raf); L.raf = 0; } if (L.wraf) { cancelAnimationFrame(L.wraf); L.wraf = 0; } };
  /** Draws what came since the last frame: the last thing before a run that is stopped ends. */
  L.flush = () => { if (L.raf) { cancelAnimationFrame(L.raf); L.draw(); } if (L.wraf) { cancelAnimationFrame(L.wraf); L.drawWidgets(); } };
  return L;
}
const running = () => worker !== null;
const DISPLAY_CUT = /^(série|superfície|series|surface|serie|superficie)\b.*(reduzid|reduced|reducid)/i;   // EEVL Scripts' per-series "reduced for display" warnings (emitted by the figure runtime)
const REC_LINE = /^(mechanical|thermal|electrical): τmin=/;
/** Numeric kernels for the Worker: `?engine=js|wasm` in the URL (comparison and diagnosis); default 'auto' (docs/WASM-KERNELS.md). */
function kernelEngine() { const e = new URLSearchParams(location.search).get('engine'); return e === 'js' || e === 'wasm' ? e : 'auto'; }
/** Fills the results panel with the engine's recommendation lines and final statistics. */
function showStats(stats, recs) {
  lastStatsArgs = [stats, recs];
  const box = $('#run-stats'), body = $('#run-stats-body'); body.replaceChildren();
  const nf = new Intl.NumberFormat('en', {useGrouping: false}), s = stats ?? {};
  const rows = [];
  if (Number.isFinite(s.steps)) rows.push(['stats.steps', nf.format(s.steps)]);
  if (Number.isFinite(s.wallMs)) rows.push(['stats.wall', `${nf.format(Math.round(s.wallMs) / 1000)} s`]);
  if (Number.isFinite(s.steps) && s.wallMs > 0) rows.push(['stats.rate', nf.format(Math.round(s.steps / (s.wallMs / 1000)))]);
  if (Number.isFinite(s.topologies)) rows.push(['stats.topologies', nf.format(s.topologies)]);
  if (Number.isFinite(s.cacheHits)) rows.push(['stats.cacheHits', nf.format(s.cacheHits) + (Number.isFinite(s.cacheMisses) ? ` / ${nf.format(s.cacheMisses)}` : '')]);
  if (Number.isFinite(s.scriptCalls)) rows.push(['stats.scripts', nf.format(s.scriptCalls)]);
  if (Number.isFinite(s.mechDecimation)) rows.push(['stats.decimations', tr('stats.decimationsValue', {m: s.mechDecimation, t: s.thermalDecimation, d: s.recordingDecimation ?? model.simulation.decimation})]);
  if (s.eventDivisions) rows.push(['sim.resolution', 'dt / ' + s.eventDivisions]);
  if (s.clockCuts) rows.push(['stats.clockCuts', nf.format(s.clockCuts)]);
  if (s.recoverySplits) rows.push(['stats.recoverySplits', nf.format(s.recoverySplits)]);
  if ('switchingEvents' in s) rows.push(['stats.events', s.switchingEvents ? tr('stats.eventsValue', {n: nf.format(s.events ?? 0)}) : tr('stats.off')]);
  for (const [k, v] of rows) { const tr0 = el('tr'); tr0.append(el('th', {scope: 'row'}, tr(k)), el('td', {}, v)); body.append(tr0); }
  const list = $('#run-recs-list'); list.replaceChildren(...recs.map((t) => el('li', {}, t)));
  $('#run-recs').hidden = !recs.length;
  box.hidden = !rows.length && !recs.length;
}
function setRunning(on) {
  refreshScenarios();
  $('#run-sim').disabled = on; $('#stop-sim').hidden = !on; $('#pause-sim').hidden = !on; $('#sim-config').disabled = on; $('#run-progress').hidden = !on || runContinuous;
  paused = false; syncPause(); syncSaveRun(); syncScriptRun(); syncCommandWidgets();
  if (on) $('#run-progress').value = 0;
  if (lessonPartName) { if (on) { lessonRunRev = lessonRev; lessonRunModel = modelEvlmText(); } syncLessonBar(on); }
}
let liveRun = null, runContinuous = false;
function syncPause() {
  const b = $('#pause-sim'), name = tr(paused ? 'tb.resume' : 'tb.pause');
  b.setAttribute('aria-pressed', String(paused)); b.setAttribute('aria-label', name); b.title = name;
  b.replaceChildren(); b.append(strokeIcon(paused ? 'play' : 'pause', {className: 'ce-icon'}));
}
function togglePause() { if (!running()) return; paused = !paused; worker.postMessage({type: paused ? 'pause' : 'resume'}); if (paused) stallWatch?.requestPause(); else stallWatch?.resume(); syncPause(); syncCommandWidgets(); say(tr(paused ? 'run.paused' : 'run.resumed')); }
let stallWatch = null;   // heartbeat supervisor of the run's Worker (workers/heartbeat.js), only for models with code blocks
const CODE_BLOCKS = ['simple_c', 'c_function', 'blackbox', 'sim_dsp'], STALL_MS = 5000;
function endRun() { stallWatch?.stop(); stallWatch = null; liveRun?.stop(); if (worker) { worker.terminate(); worker = null; } setRunning(false); }
/** Figures from the worker (messages {type:'fig',ops,current}, bare ops, or specs) or, without any, one figure of the recorded scalar signals. */
function showResults(result) {
  const ops = [], close = shownFigs.map((id) => ({op: 'close', id}));
  const direct = [];
  for (const f of Array.isArray(result.figures) ? result.figures : []) {
    if (f?.type === 'fig') direct.push(f);
    else if (f?.op) ops.push(f);
    else if (f?.axes) { const id = f.id ?? nextFig++; ops.push({op: 'set', id, spec: {...f, id}}); }
  }
  let any = direct.length > 0 || ops.length > 0;
  if (close.length) figures.apply({type: 'fig', ops: close, current: 0});
  shownFigs = []; wsFig = 0;
  for (const m of direct) { figures.apply(m); for (const o of m.ops ?? []) if (o.op === 'set') shownFigs.push(o.id); }
  if (ops.length) { figures.apply({type: 'fig', ops, current: ops.findLast((o) => o.op === 'set')?.id ?? 0}); for (const o of ops) if (o.op === 'set') shownFigs.push(o.id); }
  if (!any && result.t && result.signals) {
    const scalars = Object.keys(result.signals).filter((k) => result.signals[k] && typeof result.signals[k][0] === 'number');
    const onCanvas = new Set(widgetSinks().flatMap(widgetSignalNames)), others = scalars.filter((k) => !onCanvas.has(k)), nodes = others.length ? others : scalars;   // what a gauge or a scope shows on the diagram is not repeated here
    if (nodes.length) {
      const id = nextFig++;
      const {spec} = tranWaveformSpec({nodes, time: result.t, nodeVoltages: result.signals, nodeTimes: result.times}, {id, labels: {time: tr('run.timeAxis'), volt: '', title: tr('run.signalsFig')}});
      figures.apply({type: 'fig', ops: [{op: 'set', id, spec: {...spec, id}}], current: id}); shownFigs.push(id); any = true;
      log(tr('run.noFigures'));
    }
  }
  return any;
}
function showReferenceError(msg) {
  if (msg.code !== 'FASTSIM_MISSING_REFERENCE') return;
  const regions = msg.regions ?? [];
  const ids = new Set(regions.flatMap((r) => r.elements));
  view.selectComponents(doc.state.components.filter((c) => [...ids].some((id) => id === c.id || id.startsWith(c.id + '_') || id.startsWith(c.id + '/'))).map((c) => c.id));
  const dialog = el('dialog', {class: 'ce-win', 'aria-labelledby': 'reference-error-title'});
  const title = el('h2', {id: 'reference-error-title'}, tr('reference.title'));
  const body = el('div', {class: 'ce-win-body'});
  body.append(el('p', {}, tr('reference.help')));
  const list = el('ul');
  for (const r of regions) list.append(el('li', {}, r.elements.join(', ') || r.nodes.join(', ')));
  body.append(list);
  const close = el('button', {type: 'button'}, tr('reference.back'));
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), {once: true});
  const foot = el('div', {class: 'ce-win-foot'}); foot.append(close);
  dialog.append(title, body, foot); document.body.append(dialog); dialog.showModal(); close.focus();
}

/**
 * The model Simulate runs, or null with the reason said:
 * a tab with an .evlm document runs what the document compiles to (assets/js/evlm/fastsim-run.js): the diagram's pending changes go into
 * it first, and text not applied, a change that cannot be written, an error or a line the FastSim does not run yet stop Simulate with
 * the reason; an older model never runs in their place. A .json tab runs the editor's model.
 */
function prepareOpenModel() {
  let m = buildModel();
  const applied = appliedUndrawn();
  if (applied) {   // applied, valid, only not drawn: its netlist runs, and the drawing on the screen is the earlier one
    const blocked = simulateBlock(applied, {lang});
    if (blocked) { const text = tr('run.invalid', {message: tr('text.item', blocked)}); say(text); log(text, 'error'); return null; }
    log(tr('layout.runsText'), 'warn');
    return structuredClone(applied.model);
  }
  if (evlmDoc) {
    const r = prepareDocumentRun({doc: evlmDoc, generated: evlmGenerated, textDirty, model: m, lang, create: (t) => createLayoutDocument(t, {lang}),
      print: (x) => printEvlmModel(x).text, last: lastRuns.get(evlmDoc) ?? null});
    evlmDoc = r.doc; evlmGenerated = r.generated;
    showDocumentText();   // the diagram's changes went into the document: the Text tab shows what runs (or what was refused)
    if (!r.ok) { const text = tr('run.invalid', {message: r.reason.line ? tr('text.item', r.reason) : r.reason.message}); say(text); log(text, 'error'); return null; }
    for (const n of r.notes) log(n, 'warn');
    if (r.redraw && evlmDoc.view.model) loadView(evlmDoc.view);
    lastRuns.set(evlmDoc, {ir: r.ir, model: r.model});
    if (r.kind === 'numeric') log(tr('run.numeric', {names: r.numeric.map((x) => x.path.slice(1).join('.')).join(', ')}));
    m = structuredClone(r.model);
  }
  return m;
}

/** The view of the text applied in this tab whose drawing was refused, while the Text tab still holds that text; the Canvas shows the earlier drawing. */
const appliedUndrawn = () => (undrawn && textDirty && textEditor.getText() === undrawn.text ? undrawn.view : null);
/** The model Simulate would run without a drawing of it (a text applied and refused, or a file opened in netlist mode), or null. */
const undrawnRevision = () => appliedUndrawn()?.model ?? (model.netlist && !model.diagram ? model : null);
/** The SEP regions of what will run: of the drawing on the screen or, for a revision without one, of its text and of its submodels. */
function regionFacts(bare) {
  if (!bare) return {flow: flowRegions(), rms: rmsRegions(), onlyFlow: onlyFlowRegions()};
  const regions = [bare, ...Object.values(bare.submodels ?? {})].flatMap((m) => regionsOfState({components: m.diagram?.components ?? m.drawings ?? []}).regions), flow = regions.filter(isFlowRegion);
  return {flow, rms: regions.filter(isRmsRegion), onlyFlow: onlyFlowRegionsOf([...(bare.netlist?.components ?? []), ...(bare.drawings ?? [])], flow)};
}
/** An analysis of the regions reads the drawing: without one it is refused with the reason, never replaced by another analysis. */
function needsDrawing({rms, onlyFlow}) {
  if (!(an.type === 'op' || (an.type === 'tran' && (rms.length || (onlyFlow && !analysisPicked))))) return false;
  say(tr('layout.needsDrawing')); log(tr('layout.needsDrawing'), 'error');
  return true;
}
/** The scenarios on the screen are of the earlier model: they do not run while the text applied has no drawing. */
function scenariosWait() {
  if (!appliedUndrawn()) return false;
  say(tr('layout.noScenarios')); log(tr('layout.noScenarios'), 'error');
  return true;
}
async function runSimulation() {
  if (running()) return;
  consolePanel.clearWarnings();   // the messages of an earlier run are not this run's
  if (!scnBusy && comparePanel) comparePanel.state.showCurrent = true;
  if (FUTURE_ANALYSES.has(an.type)) { const m = tr('an.futureTip'); say(m); log(m, 'warn'); return; }
  if (modelPanel.hasErrors() || !simValid()) { const m = tr('run.invalid', {message: modelPanel.hasErrors() ? tr('tab.model') : tr('tab.sim')}); say(m); log(m, 'error'); return; }
  if (path.length) { const m = tr('sub.runInRoot'); say(m); log(m, 'warn'); return; }
  // the analysis follows the regions of what will run, which is not what the Canvas shows while a text has no drawing
  const bare = undrawnRevision(), detached = !!appliedUndrawn(), facts = regionFacts(bare);
  if (bare && needsDrawing(facts)) return;
  if (!bare && an.type === 'tran' && !analysisPicked && facts.onlyFlow) { setAnalysisType('op'); autoOp = true; log(tr('an.opAuto')); }
  leaveAutoOp();
  coldStart = {picked: an.type === 'tran' && analysisPicked, onlyFlow: facts.onlyFlow, faultStudy: facts.flow.some(isFaultStudy)};   // chosen by the person: it runs, and says after the run if it started cold (needsColdStartNotice)
  if (an.type === 'op' && !flowRegions().length) { const m = tr('an.opNeedsRegion'); say(m); log(m, 'warn'); return; }
  if (!doc.state.components.length && !model.netlist?.components?.length) { say(tr('run.empty')); log(tr('run.empty'), 'warn'); return; }
  const m = prepareOpenModel(); if (!m) return;
  const check = checkModel(m);
  if (!check.ok) { const text = tr('run.invalid', {message: check.message}); say(text); log(text, 'error'); return; }
  if (an.type === 'op') return runRegionFlow(m);
  if (an.type === 'tran' && facts.rms.length) return runRegionRms(m);   // o que está fora da região só pode ser controle (sep-rms-control.js); o resto é recusado com o motivo
  if (!await compileSimpleCBlocks(m)) return;
  if (an.type === 'dc' || an.type === 'ac') return runSweep(m);
  const prevSel = wsPanel.selected();
  clearSimulationResults({silent: true});
  const id = ++runId, t0 = performance.now(), recs = [], cut = {count: 0, max: 0};

  setRunning(true); say(tr('run.starting')); log(tr('run.starting'));
  // GET, not HEAD: the offline service worker answers GET only, and a HEAD probe made every run fail with the network off
  try { const head = await fetch(WORKER_URL, {cache: 'no-cache'}); if (!head.ok) throw new Error(`HTTP ${head.status}`); await head.arrayBuffer(); }
  catch (e) { if (id !== runId) return; const text = tr('run.noWorker', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); setRunning(false); return; }
  if (id !== runId) return;
  let w;
  try { w = new Worker(WORKER_URL, {type: 'module'}); }
  catch (e) { if (id !== runId) return; const text = tr('run.noWorker', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); setRunning(false); return; }
  worker = w;
  const fail = (text) => { if (worker !== w) return; endRun(); say(text); log(text, 'error'); };
  w.onerror = (e) => { e.preventDefault?.(); fail(tr('run.noWorker', {message: e.message || e.filename || '?'})); };
  w.onmessageerror = () => fail(tr('run.error', {message: 'message error'}));
  const codeBlocks = [...programmableBlocks(m, CODE_BLOCKS)].map((c) => c.id);
  if (codeBlocks.length) {   // a loop that never ends in the user's code cannot be interrupted from inside the Worker: the page watches its messages
    let pct = 0;
    stallWatch = superviseWorker(w, {stallMs: STALL_MS, onStall: () => fail(tr('run.stalled', {seconds: STALL_MS / 1000, pct, blocks: codeBlocks.join(', ')}))});
    w.addEventListener('message', (ev) => { if (ev.data?.type === 'progress') pct = Math.round((ev.data.fraction ?? 0) * 100); });
  }
  w.onmessage = (ev) => {
    if (worker !== w) return;
    const msg = ev.data ?? {};
    if (msg.type === 'progress') { const pct = Math.max(0, Math.min(100, Math.round((msg.fraction ?? 0) * 100))); $('#run-progress').value = pct; say(tr('run.progress', {pct})); }
    else if (msg.type === 'log') {
      const text = String(msg.text ?? '');
      if (REC_LINE.test(text)) recs.push(text);
      const m1 = DISPLAY_CUT.test(text) ? /(\d+)\D+?(\d+)/.exec(text) : null;
      if (m1) { cut.count++; cut.max = Math.max(cut.max, Number(m1[1])); } else log(text, /^aviso: (sonda |partida em regime |máquina )/.test(text) ? 'warn' : 'info');   // a probe that recorded nothing, a steady-state start that was not applied and a machine that may diverge are said in Warnings
    }
    else if (msg.type === 'widgets') { widgetRunState.setParams(msg.params); commandsKnown = true; syncCommandWidgets(); }
    else if (msg.type === 'instruments') onInstruments(msg.list);
    else if (msg.type === 'pausedWait') { if (paused) stallWatch?.confirmPause(); }
    else if (msg.type === 'live') { if (liveRun) liveRun.names = msg.names.filter((n) => !liveRun.widgetIds.has(n)); }
    else if (msg.type === 'chunk') {
      if (liveRun) liveRun.push(msg);
      if (msg.inputs && replaying) showReplayed(msg.inputs);
      else if (msg.inputs && recorded) record(msg.inputs);
      if (recorded && !replaying && msg.t?.length) recorded.end = msg.t[msg.t.length - 1];
    }
    else if (msg.type === 'error') { fail(engineError(msg)); showReferenceError(msg); }
    else if (msg.type === 'result') {
      scopeData = msg.instruments ?? null; delete msg.instruments;   // apart from the result: a scenario kept for comparison does not carry the raw buffers
      endRun();
      if (msg.sigInfo && !detached) { sigInfo = msg.sigInfo; netMemo.state = null; try { view.refresh(); } catch (e) { console.error('RF', e.message); } }
      const points = msg.t?.length ?? 0, ms = Math.round(performance.now() - t0);
      const L = liveRun; liveRun = null;
      if (L && !replay && recorded && recorded.n <= MAX_COMMANDS) { recorded.rows = []; recorded.n = 0; record(msg.inputLog ?? []); }   // the whole log, with what came after the last chunk
      if (!detached) feedWidgets(msg);   // the widgets on the screen are of the earlier drawing
      try { if (L && !(msg.figures?.length)) { showWorkspace(msg); wsFig = L.fig; plotSignals(L.names); } else showResults(msg); } catch (e) { log(tr('run.error', {message: String(e?.message ?? e)}), 'error'); }
      if (cut.count) log(tr('run.decimatedSummary', cut), 'warn');
      showStats(msg.stats, recs);
      tourEvent('sim:finished');
      if (msg.stats && 'minTs' in msg.stats) { minTsExact = msg.stats.minTs?.Ts ?? null; simulationSummary?.refresh(); }
      say(tr('run.done', {ms, points})); log(tr('run.done', {ms, points}));
      if (needsColdStartNotice(coldStart ?? {}, msg.stats)) { const m = tr('an.tranColdStart'); say(m); log(m, 'warn'); }   // the settings actually in effect: with a steady-state start applied there is no cold start
      coldStart = null;
      if (msg.stats) log(tr('run.stats', {stats: JSON.stringify(msg.stats)}));
      if (msg.inputRefused || msg.inputDiscarded) log(tr('run.inputsLost', {refused: msg.inputRefused ?? 0, discarded: msg.inputDiscarded ?? 0}), 'warn');   // commands the run could not apply: never silent
      if (!L || msg.figures?.length) showWorkspace(msg); if (mobile?.isPhone()) mobile.showPanel('ws');
      lessonRunEnded();
      showChecks(msg.checks); logChecks(msg.checks);
      window.__fastSimLastResult = msg;
      const byHand = !replay && (msg.inputLog?.length || (ran?.commands && replayOn(ran)));   // commands given by hand, or the ones of the scenario left out: not the result of the scenario
      const ofScenario = !byHand && !(ran?.commands && !replay);   // a file with the name of the scenario is only for a run that did all it says
      if (!path.length) { saveRunFiles(msg, m.diagram?.components ?? m.netlist?.components ?? []); saveScenarioFiles(msg, ofScenario ? ranScenario : ''); if (ran?.save && !ofScenario) log(tr('scn.csvByHand', {name: ran.label}), 'warn'); }
      if (ranScenario && tranRun && !runContinuous && msg.t && !byHand) { keepScenario(ranScenario, {msg, recs, sign: ranSign, origin: ranOrigin}); scnShown = ranScenario; }
      refreshScenarios();
      if (msg.postError) { const text = tr('run.postFailed', {message: msg.postError}); say(text); log(text, 'error'); }
      runReader();
    }
  };
  const tranRun = an.type === 'tran';
  // a text without a drawing runs as written: the scenarios, the widgets and the recorded commands on the screen belong to the earlier model
  const ran = detached ? null : activeScenario(scenarioList(), currentValues(), scnLast), ranScenario = ran?.name ?? '', replay = tranRun && ran && scnPicked === ran.name && replayOn(ran) ? replayOf(ran, m) : null, ranSign = ran ? scenarioSign(ran) : '', ranOrigin = ran ? originOf(ran) : null;
  const out = runMessage(m, m.diagram); out.scenario = ranScenario;
  replaying = !!replay; if (replay) out.commands = replay;
  runContinuous = tranRun && contOn && !detached;
  liveRun = tranRun && (liveOn || contOn) && !detached ? startLive(prevSel) : null;   // the scope (continuous) always plots live
  if (liveRun && !replay) recorded = {rows: [], n: 0, end: 0, continuous: contOn};
  if (liveRun) out.live = {names: [...liveRun.names, ...liveRun.widgetIds], chunkMs: 100};
  queueMicrotask(syncCommandWidgets);   // the Worker is created by the caller right after this: enable the commands once it exists
  if (runContinuous) { out.continuous = true; out.realtime = realtimeOn; }
  if (tranRun && !detached && widgetSinks().some((c) => isScope(c.type))) { out.scopes = true; acquiring = w; }
  out.engine = kernelEngine();
  w.postMessage(out);
}
/**
 * Whether a field of the inspector is shown: a submodel instance's field follows the condition of its param (when=, fastsim/param-when.js),
 * evaluated with the values in the window (the instance's, else the submodel's); any other field follows the `when` of its type.
 */
function fieldActive(c, name) {
  const d = registry.getType(c.type), s = d?.params?.[name];
  if (!s?.whenExpr) return paramActiveByWhen(d, c.params, name);
  const values = Object.fromEntries(Object.entries(d.params).map(([k, p]) => [k, c.params?.[k] ?? p.default]));
  return whenActive(s.whenExpr, values);
}
/** Simple C blocks whose code changed since they were compiled (a document holds only their code) are compiled before the run. */
async function compileSimpleCBlocks(m) {
  let compiler = null;
  try { const compile = (job) => (compiler ??= createCCompiler()).compile(job); const {modules} = await resolveFolderSources(m, folder?.hasFolder?.() ? folder : null); for (const x of modules) log(tr(x.changed ? 'bb.changedRun' : 'bb.ranWith', {id: x.id, file: x.file, sha: x.sha.slice(0, 16), old: x.chosen.slice(0, 16)}), x.changed ? 'warn' : 'info'); await buildSimpleC(m, compile); await buildCFunction(m, compile); return true; }
  catch (e) { const text = tr('run.invalid', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); return false; }
  finally { compiler?.dispose(); }
}
/** Operating point: the power flow of every SEP region set to it, solved in the Worker; the results are annotations of the diagram and a panel, not signals. */
function runRegionFlow(m) {
  const regions = flowRegions(), signs = regionFlow.signatures(regions), id = ++runId, t0 = performance.now();
  runContinuous = false; liveRun = null; setRunning(true); $('#pause-sim').hidden = true; say(tr('run.starting')); log(tr('run.starting'));
  let w;
  const fail = (text) => { if (worker === w) endRun(); else setRunning(false); say(text); log(text, 'error'); };
  try { w = new Worker(WORKER_URL, {type: 'module'}); } catch (e) { fail(tr('run.noWorker', {message: String(e?.message ?? e)})); return; }
  worker = w;
  w.onerror = (e) => { e.preventDefault?.(); if (worker === w) fail(tr('run.noWorker', {message: e.message || e.filename || '?'})); };
  w.onmessage = ({data}) => {
    if (worker !== w || id !== runId) return;
    if (data.type === 'log') log(data.text);
    else if (data.type === 'error') { regionFlow.clear(); syncRegionFlow(); fail(engineError(data)); }
    else if (data.type === 'flowResult') {
      endRun(); regionFlow.set(data.results, signs);
      for (const r of data.results) for (const x of regionFlow.messages(r)) log(`${r.region}: ${x.text}`, x.severity === 'error' ? 'error' : 'warn');
      const faults = regions.filter(isFaultStudy).length, kind = !faults ? 'flow' : faults === regions.length ? 'sc' : 'op', ok = data.results.filter((r) => r.ok), text = ok.length === data.results.length ? tr(kind + '.done', {ms: Math.round(performance.now() - t0), regions: ok.map((r) => r.region).join(', ')}) : tr(kind + '.doneFailed', {regions: data.results.filter((r) => !r.ok).map((r) => r.region).join(', ')});
      say(text); log(text, ok.length === data.results.length ? 'info' : 'error');
      $('#sep-flow').open = true; syncRegionFlow(); tourEvent('sim:finished');
      lessonRunEnded();
    }
  };
  w.postMessage({...runMessage(m, m.diagram), type: 'flow', regions, engine: kernelEngine()});
}
/** Dinâmica RMS das regiões desenhadas (sep-rms.js no Worker): uma figura por grandeza (ângulo, frequência, potência e tensão). */
function runRegionRms(m) {
  clearSimulationResults({silent: true});
  const regions = rmsRegions(), id = ++runId, t0 = performance.now();
  runContinuous = false; liveRun = null; setRunning(true); $('#pause-sim').hidden = true; say(tr('run.starting')); log(tr('run.starting'));
  let w;
  const fail = (text) => { if (worker === w) endRun(); else setRunning(false); say(text); log(text, 'error'); };
  try { w = new Worker(WORKER_URL, {type: 'module'}); } catch (e) { fail(tr('run.noWorker', {message: String(e?.message ?? e)})); return; }
  worker = w;
  w.onerror = (e) => { e.preventDefault?.(); if (worker === w) fail(tr('run.noWorker', {message: e.message || e.filename || '?'})); };
  w.onmessage = ({data}) => {
    if (worker !== w || id !== runId) return;
    if (data.type === 'log') log(data.text);
    else if (data.type === 'error') fail(engineError(data));
    else if (data.type === 'rmsResult') {
      endRun();
      for (const r of data.results) for (const d of r.diagnostics) log(`${r.region}: ${regionMessage(d, lang)}`, d.severity === 'error' ? 'error' : 'warn');
      const ok = data.results.filter((r) => r.ok);
      showRmsFigures(ok);
      const run = rmsRunResult(ok, regions); if (run) showWorkspace(run);
      if (run?.gridLimited) log({'pt-BR': 'Regiões RMS com muitos instantes: a região mais densa foi decimada para salvar e comparar.', en: 'RMS regions with many instants: the densest region was thinned for saving and comparing.', es: 'Regiones RMS con muchos instantes: la región más densa se diezmó para guardar y comparar.'}[lang] ?? 'RMS: grid thinned.', 'warn');   // Salvar execução e Comparar tratam a RMS como uma execução qualquer
      const text = ok.length === data.results.length ? tr('rms.done', {ms: Math.round(performance.now() - t0), regions: ok.map((r) => r.region).join(', ')}) : tr('rms.doneFailed', {regions: data.results.filter((r) => !r.ok).map((r) => r.region).join(', ')});
      say(text); log(text, ok.length === data.results.length ? 'info' : 'error'); tourEvent('sim:finished');
      lessonRunEnded();
    }
  };
  w.postMessage({...runMessage(m, m.diagram), type: 'rms', regions, engine: kernelEngine()});
}
function showRmsFigures(results) {
  // fecha as figuras antigas uma só vez; depois cada região cria as suas, com a própria base de tempo
  const close = shownFigs.map((id) => ({op: 'close', id})), ops = [];
  if (close.length) figures.apply({type: 'fig', ops: close, current: 0});
  shownFigs = []; wsFig = 0;
  const several = results.length > 1;
  for (const p of planRmsFigures(results, nextFig)) {
    nextFig = p.id + 1;
    const title = tr('rms.fig.' + p.key) + (several ? ` — ${p.region}` : '');
    const {spec} = tranWaveformSpec({nodes: p.names, time: p.time, nodeVoltages: p.signals, nodeTimes: {}}, {id: p.id, labels: {time: tr('run.timeAxis'), volt: '', title}});
    ops.push({op: 'set', id: p.id, spec: {...spec, id: p.id}}); shownFigs.push(p.id);
  }
  if (ops.length) figures.apply({type: 'fig', ops, current: ops.at(-1).id});
}
const csv = (t) => String(t ?? '').split(/[,\s;]+/).filter(Boolean);
/** DC and AC sweeps: the Worker runs the model many times (analysis.js) and answers with the curves. */
async function runSweep(m) {
  if (FUTURE_ANALYSES.has(an.type)) return;
  const kind = an.type, s = an[kind], out = csv(s.out).length ? csv(s.out) : probeList().flatMap(probeSignalNames);
  const numeric = (value, unit = '') => { try { return parseEngineeringQuantity(value, unit); } catch { return NaN; } };
  const spec = kind === 'dc' ? {param: s.param, start: numeric(s.start), stop: numeric(s.stop), points: numeric(s.points), out}
    : {input: s.input, amp: numeric(s.amp), out, fstart: numeric(s.fstart, 'Hz'), fstop: numeric(s.fstop, 'Hz'), points: numeric(s.points), settle: numeric(s.settle), measure: numeric(s.measure)};
  const bad = [];
  if (!out.length) bad.push(tr('an.noOut'));
  if (kind === 'dc' && !s.param) bad.push(tr('an.noParam'));
  if (kind === 'ac' && !s.input) bad.push(tr('an.noInput'));
  if (!bad.length && (kind === 'dc' ? !(Number.isInteger(spec.points) && spec.points >= 1 && spec.points <= 2000 && Number.isFinite(spec.start) && Number.isFinite(spec.stop))
    : !(spec.amp > 0 && spec.fstart > 0 && spec.fstop >= spec.fstart && Number.isInteger(spec.points) && spec.points >= 1 && spec.points <= 500))) bad.push(tr('an.badRange'));
  if (bad.length) { const text = tr('run.invalid', {message: bad.join('; ')}); say(text); log(text, 'error'); return; }
  clearSimulationResults({silent: true});
  const id = ++runId, t0 = performance.now();
  runContinuous = false; liveRun = null; setRunning(true); $('#pause-sim').hidden = true; say(tr('run.starting')); log(tr('run.starting'));
  let w;
  try { w = new Worker(WORKER_URL, {type: 'module'}); } catch (e) { const text = tr('run.noWorker', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); setRunning(false); return; }
  worker = w;
  const fail = (text) => { if (worker !== w) return; endRun(); say(text); log(text, 'error'); };
  w.onerror = (e) => { e.preventDefault?.(); fail(tr('run.noWorker', {message: e.message || e.filename || '?'})); };
  w.onmessage = (ev) => {
    if (worker !== w || id !== runId) return;
    const msg = ev.data ?? {};
    if (msg.type === 'progress') { const pct = Math.max(0, Math.min(100, Math.round((msg.fraction ?? 0) * 100))); $('#run-progress').value = pct; say(tr('run.progress', {pct})); }
    else if (msg.type === 'log') log(String(msg.text ?? ''));
    else if (msg.type === 'error') { fail(tr('run.error', {message: msg.message ?? '?'})); showReferenceError(msg); }
    else if (msg.type === 'sweepResult') {
      endRun();
      const r = msg.result, fig = nextFig++;
      if (shownFigs.length) figures.apply({type: 'fig', ops: shownFigs.map((i) => ({op: 'close', id: i})), current: 0});
      shownFigs = [fig]; wsFig = fig;
      const built = kind === 'dc' ? tranWaveformSpec({nodes: spec.out, time: r.x, nodeVoltages: r.series}, {id: fig, xunit: null, labels: {time: spec.param, volt: '', title: tr('an.dcTitle')}})
        : acBodeSpec(r, {id: fig, labels: {freq: tr('an.freq'), mag: tr('an.mag'), phase: tr('an.phase'), title: tr('an.acTitle', {input: spec.input})}});
      figures.apply({type: 'fig', ops: [{op: 'set', id: fig, spec: {...built.spec, id: fig}}], current: fig});
      const ms = Math.round(performance.now() - t0); say(tr('run.sweepDone', {ms})); log(tr('run.sweepDone', {ms}));
      lessonRunEnded();
    }
  };
  const out0 = runMessage(m, m.diagram);
  w.postMessage({type: 'sweep', kind, spec, model: out0.model, params: out0.params, engine: kernelEngine()});
}
function stopSimulation() { queueMicrotask(refreshScenarios); if (!running() && !$('#run-sim').disabled) return;   // also in the moment between the press and its Worker
  runId++;
  const L = running() ? liveRun : null; L?.flush();
  if (worker && worker === acquiring) { collectScopes(worker); worker = null; }   // endRun does not end it: collectScopes does
  endRun(); say(tr('run.cancelled')); log(tr('run.cancelled'), 'warn'); if (L) lessonLiveStopped(L); }

// ---------- tabs (WAI-ARIA tablist, arrow keys) ----------
const tabLists = {};
function initTabs(name, list, onSelect) {
  const tabs = [...list.querySelectorAll('[role=tab]')];
  const select = (tab, focus = false) => {
    for (const t of tabs) {
      const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      const pane = document.getElementById(t.getAttribute('aria-controls')); if (pane && pane.getAttribute('role') === 'tabpanel' && !tabs.every((x) => x.getAttribute('aria-controls') === t.getAttribute('aria-controls'))) pane.hidden = !on;
    }
    if (focus) tab.focus();
    onSelect?.(tab);
  };
  list.addEventListener('click', (e) => { const t = e.target.closest('[role=tab]'); if (t) select(t); });
  list.addEventListener('keydown', (e) => {
    const shown = tabs.filter((t) => !t.hidden), i = shown.indexOf(document.activeElement); if (i < 0) return;
    const to = e.key === 'ArrowRight' ? (i + 1) % shown.length : e.key === 'ArrowLeft' ? (i + shown.length - 1) % shown.length : e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : -1;
    if (to >= 0) { e.preventDefault(); select(shown[to], true); }
  });
  tabLists[name] = {tabs, select};
}
function selectTab(group, key) {
  const t = tabLists[group]?.tabs.find((x) => x.id === `tab-${key}`);
  if (t) tabLists[group].select(t);
}

/** Phone: one selected component offers its parameters in the bottom bar (same behaviour as the Spice page); drawing items use the selection bar's own settings. */
function syncPropbar() {
  const comps = selectedKeys.filter((k) => k.startsWith('c:'));
  const wire = selectedLineWire();
  $('#propbar').hidden = !(view?.getTool() === 'select' && (comps.length === 1 || wire) && selectedKeys.length === 1 && !view.getDrawingProperties?.().selected);
}
/** Impedância da linha (line-impedance.js): o fio agrupado de uma Região SEP, configurado ao selecioná-lo. */
const lineImpedance = createLineImpedance({doc, stack, tr, say, el, atRoot: () => !path.length, refuse: () => refuseLocked(), reportOf, onInserted: (id) => view.selectComponents([id]), onEdit: (id) => { view.selectComponents([id]); view.editParams(id); }});
/** O fio selecionado, se for o único e aceitar impedância; senão null. */
function selectedLineWire() {
  const k = selectedKeys.length === 1 && selectedKeys[0].startsWith('w:') ? selectedKeys[0].slice(2) : null;
  return k && lineImpedance.target(k)?.ok ? k : null;
}

/** Where a name written in a block field is defined (inspector line "Vdc → 48 V"): a parameter or constant of the model open now, or a variable of its init script. */
function resolveParamName(name) {
  const t = modelPanel.getTables(ctxModel());
  const table = (section, source) => {
    const e = t[section]?.[name]; if (e === undefined) return null;
    const v = section === 'parameters' ? e.value : e;
    return {value: typeof v === 'number' ? v : (Array.isArray(v) ? `matrix ${v.length}×${v[0]?.length ?? 1}` : v), unit: section === 'parameters' ? e.unit : undefined, source: tr(source),
      go: () => { if (mobile?.isPhone()) view.inspector.hide(); shell.expand('left'); mobile?.showPanel('model'); selectTab('edit', 'model'); if (!modelPanel.focusRow(section, name)) say(tr('origin.missing', {name})); }};
  };
  const hit = table('parameters', 'origin.parameter') ?? table('constants', 'origin.constant');
  if (hit) return hit;
  const init = script === 'init' && codeEditor ? codeEditor.getText() : (ctxModel().scripts?.init ?? ''), def = findDefinition(init, name);
  if (!def) return null;
  const row = !path.length ? lastResult?.workspace?.find((r) => r.name === name && r.kind === 'var') : null;
  return {value: row && row.rows === 1 && row.cols === 1 ? row.value : undefined, source: tr('origin.script'),
    go: () => { if (mobile?.isPhone()) view.inspector.hide(); shell.expand('left'); mobile?.showPanel('model'); selectTab('edit', 'scripts'); const list = tabLists.scripts; list.select(list.tabs.find((x) => x.dataset.script === 'init')); codeEditor.refresh(); codeEditor.reveal(def.from, def.to); codeEditor.focus?.(); }};
}
const paramOrigin = (comp, name, raw) => describeOrigin(raw, resolveParamName, {format: formatScientificNumber});
/** Base address of this app's help page (help.html, beside the editor): the inspector's Help button opens it on the component's page and variation. Labels, notes and drawings have no page. */
const HELP_PAGE = 'help.html';
const helpUrl = (comp) => { const d = registry.getType(comp.type); return d.netLabel || d.annotation || d.fixedLabel ? null : componentHelpUrl(HELP_PAGE, comp); };

// ---------- inspector window (floating non-modal dialog on the selected component) ----------
function mountInspector() {
  const insp = view.inspector, root = insp.element, win = el('dialog', {class: 'ce-win ce-insp-win', 'aria-label': tr('inspector.title')});
  let winPos = null;   // where the person moved the window; kept for the next components
  win.append(root); document.body.append(win);
  // Keeps the whole window inside the viewport: its height is capped by CSS (.ce-win), so the top is clamped against the real height.
  const place = () => {
    if (!win.open) return;
    const r = win.getBoundingClientRect(), cv = $('#canvas').getBoundingClientRect();
    const left = Math.max(4, Math.min(innerWidth - r.width - 4, winPos?.x ?? cv.right - r.width - 14));
    const top = Math.max(4, Math.min(innerHeight - Math.min(r.height, 120) - 4, winPos?.y ?? cv.top + 14));
    win.style.left = `${left}px`; win.style.top = `${top}px`;
  };
  addEventListener('resize', place);
  dragWindow(win, '.eev-inspector-head', (p) => { winPos = p; });
  const show = insp.show;
  insp.show = (id) => { if (!win.open) { const was = document.activeElement; win.show(); was?.focus?.({preventScroll: true}); } show(id); if (root.hidden) win.close(); else place(); };
  new MutationObserver(() => { const open = !root.hidden; if (open && !win.open) win.show(); else if (!open && win.open) win.close(); if (open) place(); }).observe(root, {attributes: true, attributeFilter: ['hidden']});
  win.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); win.querySelector('.eev-inspector-x')?.click(); } });
}

// ---------- workspace: init variables and recorded signals; click plots ----------
/** Plots the named signals of the last run in the Figures panel: replaces the workspace figure (or opens a new one). */
function plotSignals(names, {fresh = false} = {}) {
  const r = lastResult; if (!r?.signals) return;
  const nodes = [], volts = {}, times = {};
  for (const n of names) for (const {label, y} of signalSeries(n, r.signals[n])) { nodes.push(label); volts[label] = y; if (r.times?.[n]) times[label] = r.times[n]; }   // discrete signals: points at their own instants
  if (!nodes.length) return;
  const open = shownFigs.length ? Math.max(...shownFigs) : 0;
  if (fresh || !wsFig) { wsFig = Math.max(open, nextFig - 1) + 1; nextFig = wsFig + 1; shownFigs.push(wsFig); }
  const id = wsFig; lastPlotNames = [...names];
  const {spec} = tranWaveformSpec({nodes, time: r.t, nodeVoltages: volts, nodeTimes: times}, {id, labels: {time: tr('run.timeAxis'), volt: '', title: names.join(', ')}});
  overlayRuns(spec, savedRuns.list().filter((x) => runsPanel?.selected().includes(x.id)));   // dashed curves of the saved runs ticked in the list
  figures.apply({type: 'fig', ops: [{op: 'set', id, spec: simStale ? staleSpec({...spec, id}) : {...spec, id}}], current: id});
  tourEvent('figure:created');
  if (mobile?.isPhone()) mobile.showPanel('ws');
}
/** "Ver Bode" of a Filtros block: a Bode figure of its own (it is closed with the other figures when the results are cleared). */
function showFilterBode(spec) {
  const id = nextFig++;
  figures.apply({type: 'fig', ops: [{op: 'set', id, spec: {...spec, id}}], current: id});
  shownFigs.push(id);
  try { shell.expand('right'); } catch { /* the pane is already open */ }
  if (mobile?.isPhone()) mobile.showPanel('ws');
}
/** Wire colour classes: physical domain, signal or gate command (wire-style.js), with the dtype of the last run for signals; vectors are thicker. */
let netMemo = {state: null, byWire: new Map()}, sigInfo = {};
// Script block: names of its inputs / outputs (from the signature of its function) and which signals are vectors (widths of the last run)
let fnRefresh = 0, pinMemo = {state: null, driver: new Map()};
setScriptPinInfo((component) => {
  if (component.type !== 'script') return null;
  if (pinMemo.state !== doc.state) {
    const driver = new Map();
    for (const n of doc.nets()) {
      const drv = n.ports.find((p) => doc.ports(p.componentId).find((q) => q.id === p.portId)?.kind === 'signal-out');
      if (drv) for (const p of n.ports) driver.set(p.componentId + '.' + p.portId, drv.componentId + '.' + drv.portId);
    }
    pinMemo = {state: doc.state, driver};
  }
  const widths = {};
  if (!path.length) for (const id of [...Array(16).keys()].flatMap((i) => ['u' + (i + 1), 'y' + (i + 1)])) {
    const key = component.id + '.' + id, w = sigInfo[id[0] === 'y' ? key : pinMemo.driver.get(key)]?.width;
    if (w) widths[id] = w;
  }
  return {functions: ctxModel().scripts?.functions ?? '', widths};
});
function wireInfo(wireId) {
  if (netMemo.state !== doc.state) {
    const byWire = new Map(), names = commandNames(doc.state.components);
    for (const n of doc.nets()) {
      const pd = n.ports.map((p) => ({p, d: doc.ports(p.componentId).find((q) => q.id === p.portId), label: LABEL_TYPES.includes(doc.getComponent(p.componentId)?.type)}));
      const real = pd.filter((x) => x.d && x.d.kind !== 'any');
      const bundle = n.kind === 'bundle', domain = bundle ? 'bundle' : (n.domain ?? real[0]?.d?.domain ?? 'signal');
      const drv = domain === 'signal' ? pd.find((x) => x.d?.kind === 'signal-out' && !x.label)?.p : null;   // the real driver, not a `from` label
      const info = drv && !path.length ? sigInfo[drv.componentId + '.' + drv.portId] : null;
      const command = domain === 'signal' && isCommandNet(n.ports.map((p) => ({component: doc.getComponent(p.componentId), port: p.portId})), names);
      // pins that always carry a vector (Clarke / Park) are drawn thick before any run
      const vectorPin = n.ports.some((p) => vectorPinsOf(doc.getComponent(p.componentId)?.type).includes(p.portId));
      for (const w of n.wires) byWire.set(w, {...(vectorPin ? {'data-vec': '1'} : {}), 'data-dom': domain, ...(command ? {'data-cmd': '1'} : {}), ...(bundle ? {'data-vec': '1', 'data-bundle': '1', ...(parseBundleDomain(n.domain)?.identified ? {'data-conductors': parseBundleDomain(n.domain).set} : {})} : {}), ...(info ? {'data-sig': info.dtype, ...(info.width > 1 ? {'data-vec': '1'} : {})} : {})});
    }
    netMemo = {state: doc.state, byWire};
  }
  return netMemo.byWire.get(wireId);
}
// ---------- scenarios (assets/js/fastsim/scenarios.js, docs/FAST-SIM.md "Cenários"): sets of values of the root parameters, kept in the model ----------
// `scnBase`: the values when a scenario was last opened or saved (or the model was opened): what changed since then; `scnLast`: the scenario last opened.
let contingencyPanel = null, scenarioPanel = null, scnBase = null, scnLast = null, scnBusy = false, scnFrame = 0, scnShown = null;
/** Recorded commands are repeated only in a scenario the person chose (opened or simulated by its name), never because the values happen to match; and not in the ones of `scnByHand`. */
let scnPicked = null, scnByHand = new Set();
const replayOn = (s) => !!s.commands?.length && !scnByHand.has(s.name);
function replayOf(s, m) {
  const {commands, missing} = scenarioCommands(s.commands, [...(m.diagram?.components ?? []), ...(m.netlist?.components ?? [])]);
  log(tr('scn.replaying', {name: s.label, n: commands.length}));
  if (missing.length) log(tr('scn.cmdMissing', {name: s.label, names: missing.join(', ')}), 'warn');
  return commands;
}
/** The result of each scenario, and `scnShown`: the one whose result is on screen. */
const scnResults = createScenarioResults({budget: resultsBudget(navigator)});
const reservedWord = (n) => /^(end|for|if|while|function|case|variant|variants|model|true|false|inf|pi|none|inherit|continuous|auto|gnd)$/.test(n);
const partOf = (c) => registry.hasType(c.type) && canDisable(registry.getType(c.type), c);
/** What can be in or out of the simulation in the root model, as it is now. */
const rootParts = (diagram = path.length ? model.diagram : doc.state) => partsOf(diagram, partOf, evlmDoc?.view?.ids?.[evlmDoc.view.root]);
const currentValues = () => snapshot({parameters: path.length ? model.parameters : modelPanel.getTables(model).parameters, simulation: model.simulation}, rootParts());
const scenarioList = () => unfold(model.scenarios, rootParts());
/** A model came from a file or from the Text tab: what a scenario leaves out is the value in the model as written. */
function startScenarios() { scnPicked = null; scnByHand = new Set(); recorded = null; scnResults.clear(); scnShown = null; scnBase = currentValues(); if (model.scenarios) model.scenarios = complete(model.scenarios, scnBase); scnLast = activeScenario(scenarioList(), scnBase)?.name ?? null; scenarioPanel?.reset(); refreshScenarios(); }
function refreshScenarios() { syncLockSoon(); contingencyPanel?.refresh(); if (!scenarioPanel || $('#pane-scenarios').hidden) return; cancelAnimationFrame(scnFrame); scnFrame = requestAnimationFrame(() => scenarioPanel.render()); }
function scenarioState() {
  const parts = rootParts(), scenarios = unfold(model.scenarios, parts), current = currentValues(), shared = scnResults.size && !path.length ? modelSign() : '', active = activeScenario(scenarios, current, scnLast), known = new Set(controlled(scenarios));
  return {scenarios, parts, rows: rowsOf(scenarios, parts), groups: groupState(), unknown: [...new Set(scenarios.flatMap((s) => s.unknown ?? []))], active: active?.name ?? null, preferred: scnLast, modified: scenarios.length > 0 && !active, shared: scenarios.length ? changedFrom(scnBase, current).filter((k) => !known.has(k)) : [],
    locked: !!lock, inSub: path.length > 0, errors: modelPanel.hasErrors(), running: running() || scnBusy,
    results: Object.fromEntries(scenarios.map((s) => [s.name, shared ? scnResults.kind(s.name, scenarioSign(s, shared, current)) : ''])), shown: scnShown, picker: canPickFolder(), recorded: recorded?.n ?? 0, recordedMax: MAX_COMMANDS, byHand: scnByHand,
    checks: Object.fromEntries(scenarios.map((s) => { const c = scnResults.get(s.name)?.msg?.checks ?? []; return [s.name, {n: c.length, ok: c.filter((x) => x.passed).length}]; }))};
}
/**
 * The scenarios changed (nothing of the circuit did): the file has something to save, and the results on screen stay good. `took`: the current values went into a
 * scenario, so what changes is counted from here on; a new name, the CSV box or a removal leave the changes still to be saved as they were.
 */
function setScenarios(list, said = '', {took = false} = {}) {
  if (list.length) model.scenarios = fold(list, rootParts()); else delete model.scenarios;
  if (took) scnBase = currentValues();
  projectTabs.markDirty(); if (said) say(said); refreshScenarios();
}
/** Puts the values of a scenario in the model. In a protected model too: the author wrote them. */
function openScenario(name) {
  const s = scenarioList().find((x) => x.name === name); if (!s || path.length) return false;
  const all = valuesOf(s), settings = settingsIn(all), before = currentValues(), parts = Object.entries(all).filter(([k]) => isOff(k)), values = Object.fromEntries(Object.entries(all).filter(([k]) => !isOff(k) && !(k in RUN_SETTINGS)));
  // a structural value draws the circuit again from the text: what was changed in the drawing goes into it before
  const redraws = Object.keys(model.parameters ?? {}).filter((k) => model.parameters[k].structural), written = evlmDoc?.view?.model?.parameters ?? {};
  if (evlmDoc && !textDirty && changedFrom(before, values).some((k) => redraws.includes(k)) && redraws.every((k) => sameValue(before[k], written[k]?.value))) modelEvlmText();
  try { whileLoading(() => setParts(parts.filter(([, off]) => off).map(([k]) => offId(k)), parts.filter(([, off]) => !off).map(([k]) => offId(k)))); }
  catch (e) { say(tr('scn.notOpened', {name: s.label, message: String(e?.message ?? e)})); return false; }
  modelPanel.setValues(values); Object.assign(model.parameters, modelPanel.getTables(model).parameters);
  if (Object.keys(settings).length) { model.simulation = {...model.simulation, ...settings}; showSimFields(); }
  scnBase = currentValues(); scnLast = scnPicked = name;
  if (changedFrom(before, scnBase).length) { invalidateSimulationResults(); if (!lock) projectTabs.markDirty(); }
  // the result goes with the scenario: its own, or none when the one on screen was of another scenario
  const own = showScenarioResult(name); if (own) setWsTab('ws'); else if (scnShown && scnShown !== name) { clearSimulationResults({silent: true}); regionFlow.clear(); syncRegionFlow(); }
  say(tr(own ? 'scn.openedResult' : 'scn.opened', {name: s.label})); refreshScenarios();
  return true;
}
/** Takes components out of the simulation and puts others back, in one step of undo. Out first: one that comes back may take the place of one that leaves. */
function setParts(off, on) {
  if (off.some((id) => doc.getComponent(id)?.disabled !== true) || on.some((id) => doc.getComponent(id)?.disabled === true)) stack.transaction(tr('grp.undo'), (s) => { if (off.length) s.setDisabled(off, true); if (on.length) s.setDisabled(on, false); });
}
/** Groups of components of the open level: [{name, ids, on: number of components in the simulation}]. */
function groupState() { const p = partsOf(doc.state, partOf); return [...p.groups].map(([name, ids]) => ({name, ids, on: ids.filter((id) => !p.off.has(id)).length})).sort((a, b) => a.name.localeCompare(b.name, lang)); }
const groupIds = (name) => doc.state.components.filter((c) => c.group === name).map((c) => c.id);
/** Puts the components in a group; '' takes them out of theirs. */
function putInGroup(ids, name) { if (refuseLocked() || !ids.length) return; try { if (stack.setGroup(ids, name)) say(name ? tr('grp.put', {name, n: groupIds(name).length}) : tr('grp.out')); } catch (e) { say(String(e?.message ?? e)); } refreshScenarios(); }
const groupActions = {
  toggle(name, on) { if (refuseLocked()) return; const ids = groupIds(name); try { if (on) setParts([], ids); else setParts(ids, []); say(tr(on ? 'grp.isOn' : 'grp.isOff', {name})); } catch (e) { say(String(e?.message ?? e)); } refreshScenarios(); },
  select(name) { if (mobile?.isPhone()) mobile.showPanel('canvas'); view.selectComponents(groupIds(name)); },
  rename(name, next) {
    const to = next.trim(); if (refuseLocked() || !isGroupName(to) || to === name) return refreshScenarios();
    if (groupTaken(to)) { say(tr('grp.taken', {name: to})); return refreshScenarios(); }
    putInGroup(groupIds(name), to);
  },
  remove(name) { putInGroup(groupIds(name), ''); },
};
const groupTaken = (name) => doc.state.components.some((c) => c.id === name || c.group === name);
/** The items of the context menu for the selection: put in a group that exists, in a new one, or take out. */
function groupMenu(ids) {
  const parts = ids.filter((id) => { const c = doc.getComponent(id); return c && partOf(c); }); if (lock || !parts.length) return [];
  const mine = new Set(parts.map((id) => doc.getComponent(id).group ?? '')), names = groupState().map((g) => g.name).filter((n) => !(mine.size === 1 && mine.has(n)));
  return [{id: 'fs-group', label: tr('grp.menu'), children: [
    ...names.map((name, i) => ({id: `fs-group-${i}`, label: tr('grp.menuPut', {name}), run: () => putInGroup(parts, name)})),
    {id: 'fs-group-new', label: tr('grp.menuNew'), run: () => { let n = 1; while (groupTaken(tr('grp.default', {n}))) n++; const name = tr('grp.default', {n}); putInGroup(parts, name); shell.expand('left'); mobile?.showPanel('model'); selectTab('edit', 'scenarios'); scenarioPanel.nameGroup(name); }},
    ...(mine.size === 1 && !mine.has('') ? [{id: 'fs-group-select', label: tr('grp.menuSelect', {name: [...mine][0]}), run: () => groupActions.select([...mine][0])}] : []),
    ...(mine.size > 1 || !mine.has('') ? [{id: 'fs-group-out', label: tr('grp.menuOut'), run: () => putInGroup(parts, '')}] : []),
  ]}];
}
const scenarioActions = {
  add(label, {commands = false} = {}) {
    if (refuseLocked() || modelPanel.hasErrors()) return;
    if ((model.scenarios?.length ?? 0) >= MAX_SCENARIOS) { say(tr('scn.tooMany', {max: MAX_SCENARIOS})); return; }
    const rows = commands && recorded ? recorded.rows : [];
    if (rows.length && recorded.continuous && recorded.end > 0) { model.simulation = {...model.simulation, tStop: Math.max(Number(recorded.end.toPrecision(6)), rows.at(-1)[0])}; showSimFields(); invalidateSimulationResults(); }   // a continuous run has no stop time: the scenario ends where it was stopped
    const r = addScenario(scenarioList(), {label, current: currentValues(), base: scnBase, reserved: reservedWord}); r.scenarios = setCommands(r.scenarios, r.name, rows); const same = twin(r.scenarios, r.scenarios.at(-1));
    scnLast = r.name; setScenarios(r.scenarios, tr('scn.added', {name: label.trim()}) + (same ? ' ' + tr('scn.twin', {name: same.label}) : ''), {took: true});
  },
  open: openScenario,
  update(name) { if (refuseLocked() || modelPanel.hasErrors()) return; scnLast = name; setScenarios(updateScenario(scenarioList(), name, {current: currentValues(), base: scnBase}), tr('scn.updated', {name: model.scenarios.find((s) => s.name === name).label}), {took: true}); },
  rename(name, label) { if (!refuseLocked()) setScenarios(renameScenario(scenarioList(), name, label)); },
  remove(name) { if (refuseLocked()) return; scnResults.remove(name); setScenarios(removeScenario(scenarioList(), name)); },
  release(key) { if (!refuseLocked()) setScenarios(releaseKey(scenarioList(), key)); },
  replay(name, on) { if (on) scnByHand.delete(name); else scnByHand.add(name); refreshScenarios(); },
  dropCommands(name) { if (!refuseLocked()) setScenarios(setCommands(scenarioList(), name, [])); },
  save(name, on) { if (!refuseLocked()) setScenarios(setSave(scenarioList(), name, on)); },
  show(name) { if (openScenario(name) && mobile?.isPhone()) mobile.showPanel('ws'); }, run: runScenario, runSelected: runSelectedScenarios, compare: compareScenarios, saveResults: saveScenarioResults, groups: groupActions,
};
/** The model of one scenario: the text as it is, compiled with the values of the scenario as a run with other parameters is (`whole`: the open model, for a tab without a document). */
function scenarioModel(s, whole) {
  const own = valuesOf(s), values = Object.fromEntries(Object.entries(own).filter(([k]) => whole.parameters?.[k])), out = new Map(Object.entries(own).filter(([k]) => isOff(k)).map(([k, off]) => [offId(k), off]));
  const done = (m, ids) => {
    Object.assign(m.simulation, settingsIn(own));
    // what is off comes from the names the scenario keeps, read in the drawing this scenario compiles (a count or a group can differ from the open one)
    const mine = ids ? unfold(model.scenarios ?? [], partsOf(m.diagram, partOf, ids)).find((x) => x.name === s.name) : null;
    const off = mine ? new Map(Object.entries(mine.values).filter(([k]) => isOff(k)).map(([k, v]) => [offId(k), v])) : out;
    if (!m.diagram && [...out.values()].some(Boolean)) return {error: tr('layout.needsDrawing')};   // what is off is read in the drawing: never left on in silence
    for (const c of [...(m.diagram?.components ?? []), ...(m.netlist?.components ?? [])]) if (off.has(c.id)) { if (off.get(c.id)) c.disabled = true; else delete c.disabled; }
    return {model: m};
  };
  if (!evlmDoc) { const m = structuredClone(whole); for (const [k, v] of Object.entries(values)) m.parameters[k].value = v; return done(m); }
  const plain = (v) => (typeof v === 'string' && /^'[\s\S]*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v);
  const {view: v} = createLayoutDocument(evlmDoc.text, {lang, values: Object.fromEntries(Object.entries(values).map(([k, x]) => [k, plain(x)]))}), blocked = simulateBlock(v, {lang});
  return blocked ? {error: blocked.line ? tr('text.item', blocked) : blocked.message} : done(structuredClone(v.model), v.ids?.[v.root]);
}
/** The figures a result brings, as the Figures panel would hold them. */
function figureSpecs(msg) {
  const specs = new Map();
  for (const f of msg.figures ?? []) for (const o of f?.type === 'fig' ? f.ops ?? [] : []) { if (o.op === 'set') specs.set(o.id, o.spec); else if (o.op === 'close') specs.delete(o.id); }
  return [...specs.values()];
}
/** Which model and which values: a result with another sign is outdated. Where things are in the drawing does not count (`scnRev`, a change of the circuit). */
let scnRev = 0;
function modelSign() {
  const {tStop, dt, decimation, open, ...simulation} = model.simulation ?? {}; void tStop; void dt; void decimation; void open;
  return JSON.stringify([scnRev, simulation, model.constants, Object.keys(model.parameters ?? {}), model.states, model.scripts, model.files, model.submodels]);
}
const scenarioSign = (s, shared = modelSign(), current = currentValues()) => shared + valuesSign({...current, ...valuesOf(s)}) + (replayOn(s) ? JSON.stringify(s.commands) : '');
/** Keeps the result of a scenario; what left for lack of room is said, and so is a result that does not fit at all (false). */
function keepScenario(name, run) {
  const {out, kept} = scnResults.set(name, run), label = (names) => scenarioList().filter((s) => names.includes(s.name)).map((s) => s.label).join(', ');
  const text = !kept ? tr('scn.tooBig', {name: label([name]), mb: Math.round(resultsBudget(navigator) / 1048576)}) : out.length ? tr('scn.dropped', {names: label(out)}) : '';
  if (text) { say(text); log(text, 'warn'); }
  return kept;
}
/** Puts the result of a scenario on screen, as when it ended: signals, figures, statistics and checks. The figure being seen stays the one in front. */
function showScenarioResult(name, run = scnResults.get(name)) {
  const s = scenarioList().find((x) => x.name === name); if (!run?.msg || !s || running()) return false;
  const old = run.sign !== scenarioSign(s), at = shownFigs.indexOf(figures.exportState().active), {msg} = run;
  clearSimulationResults({silent: true});
  if (msg.type === 'flowResult') {
    // A stale algebraic solution must not be painted as the current network state.
    regionFlow.clear();
    if (!old) regionFlow.set(msg.results, regionFlow.signatures(flowRegions()));
    syncRegionFlow(); $('#sep-flow').open = true; scnShown = name;
    return !old;
  }
  if (msg.sigInfo) { sigInfo = msg.sigInfo; netMemo.state = null; view.refresh(); }
  showResults(old ? {...msg, figures: figureSpecs(msg).map(staleSpec)} : msg); simStale = old;
  if (shownFigs[at] !== undefined) figures.select(shownFigs[at]);
  showStats(msg.stats, run.recs ?? []); showWorkspace(msg); showChecks(msg.checks); window.__fastSimLastResult = msg; scnShown = name; runReader();
  return true;
}
/** Runs one scenario as Simulate does. */
function runScenario(name) {
  if (running() || scnBusy || scenariosWait()) return;
  if (scenarioState().active !== name && !openScenario(name)) return;
  scnLast = scnPicked = name; runSimulation();
}
/**
 * Runs the scenarios `names` at the same time, one Worker each (scenario-runs.js), and keeps the result of each: opening a scenario shows its own. The model stays
 * in the scenario it was, when that is one of them; else the first one opens. A scenario that fails does not stop the others.
 */
async function runSelectedScenarios(names, {threads} = {}) {
  if (running() || scnBusy) return;
  const st = scenarioState(), list = st.scenarios.filter((s) => names.includes(s.name)); if (st.inSub || !list.length || scenariosWait()) return;
  const bare = undrawnRevision(); if (bare && needsDrawing(regionFacts(bare))) return;
  if (!bare && an.type === 'tran' && !analysisPicked && onlyFlowRegions()) { setAnalysisType('op'); autoOp = true; log(tr('an.opAuto')); }
  leaveAutoOp();
  const flowBatch = an.type === 'op';
  if ((!flowBatch && an.type !== 'tran') || (!flowBatch && contOn)) { say(tr('scn.onlyTime')); return; }
  if (flowBatch && !flowRegions().length) { say(tr('an.opNeedsRegion')); return; }
  if (!flowBatch && rmsRegions().length) { say(tr('scn.noRms')); return; }   // Simulate sends it to another solver (runRegionRms)
  if (st.modified && !lock) { say(tr('scn.saveFirst')); return; }
  if (st.errors || !simValid()) { say(tr('run.invalid', {message: tr(st.errors ? 'tab.model' : 'tab.sim')})); return; }
  const shown = list.some((s) => s.name === st.active) ? st.active : list[0].name;
  if (shown !== st.active && !openScenario(shown)) return;
  scnLast = scnPicked = shown;
  const failed = [], t0 = performance.now(); let ended = 0, onlyShown = null;   // onlyShown: the result of the open scenario when it is too big to keep
  clearSimulationResults({silent: true}); if (flowBatch) { regionFlow.clear(); syncRegionFlow(); } consolePanel.clearWarnings(); scnBusy = true;
  const fail = (s, message) => { failed.push(s.label); log(`${s.label}: ${message}`, 'error'); scnResults.set(s.name, {failed: true, flow: flowBatch, sign: scenarioSign(s)}); refreshScenarios(); };
  try {
    const jobs = [], diagrams = new Map(), whole = prepareOpenModel(); if (!whole) return;   // what is pending goes into the text first, as in Simulate
    for (const s of list) {
      const r = scenarioModel(s, whole), check = r.error ? null : checkModel(r.model);
      if (r.error || !check.ok) { fail(s, tr('run.invalid', {message: r.error ?? check.message})); continue; }
      const regions = flowBatch ? regionsOfState(r.model.diagram).regions.filter(isFlowRegion) : [];
      if (flowBatch && !regions.length) { fail(s, tr('an.opNeedsRegion')); continue; }
      if (!flowBatch && !await compileSimpleCBlocks(r.model)) { fail(s, tr('scn.notCompiled')); continue; }   // the reason is already in the console
      diagrams.set(s.name, r.model.diagram?.components ?? r.model.netlist?.components ?? []);
      jobs.push({scenario: s, origin: originOf(s), message: {...runMessage(r.model, r.model.diagram), scenario: s.name, engine: kernelEngine(), ...(flowBatch ? {type: 'flow', regions} : replayOn(s) ? {commands: replayOf(s, r.model)} : {})}});
    }
    if (jobs.length) {
      runContinuous = false; liveRun = null; setRunning(true);
      if (flowBatch) $('#pause-sim').hidden = true;
      const all = runScenarios(jobs, {
        makeWorker: () => new Worker(WORKER_URL, {type: 'module'}), limit: threadsToUse(navigator, threads), reuse: flowBatch, timeoutMs: flowBatch ? 120000 : 0,
        onProgress: ({done, fraction}) => { const pct = Math.round(fraction * 100); $('#run-progress').value = pct; say(tr('scn.progress', {done, n: jobs.length, pct})); },
        onLog: (s, text) => { if (!REC_LINE.test(text) && !DISPLAY_CUT.test(text)) log(`${s.label}: ${text}`, /^aviso: (sonda |partida em regime |máquina )/.test(text) ? 'warn' : 'info'); },
        onResult: (s, msg) => {
          if (flowBatch) {
            for (const r of msg.results) for (const x of regionFlow.messages(r)) log(`${s.label}: ${r.region}: ${x.text}`, x.severity === 'error' ? 'error' : 'warn');
            if (msg.results.some(r => !r.ok)) { fail(s, tr('flow.doneFailed', {regions: msg.results.filter(r=>!r.ok).map(r=>r.region).join(', ')})); return; }
          }
          if (msg.postError) log(`${s.label}: ${tr('run.postFailed', {message: msg.postError})}`, 'error');
          logChecks(msg.checks, `${s.label}: `);
          const run = {msg, sign: scenarioSign(s), origin: jobs.find((x) => x.scenario === s).origin}; ended++; if (!keepScenario(s.name, run) && s.name === shown) onlyShown = run; refreshScenarios();
          if (flowBatch) return;
          saveRunFiles(msg, diagrams.get(s.name) ?? [], s.name); saveScenarioFiles(msg, s.commands && !replayOn(s) ? '' : s.name); if (s.save && s.commands && !replayOn(s)) log(tr('scn.csvByHand', {name: s.label}), 'warn');
        },
        onError: (s, msg) => fail(s, engineError(msg)),
      });
      worker = all;
      await all.finished;
      if (worker !== all) return;   // stopped, or the model changed
      endRun();
    }
    if (showScenarioResult(shown, scnResults.get(shown) ?? onlyShown)) { setWsTab('ws'); tourEvent('sim:finished'); }
    const text = [tr(ended === 1 ? 'scn.oneDone' : 'scn.allDone', {n: ended, ms: Math.round(performance.now() - t0)}), ...(failed.length ? [tr('scn.failed', {names: failed.join(', ')})] : [])].join(' ');
    say(text); log(text, failed.length ? 'warn' : 'info');
  } catch (e) { const text = tr('run.error', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); if (running()) endRun(); }
  finally { scnBusy = false; refreshScenarios(); }
}
/** Whether a scenario sets values other than openings (parameters, run settings) differently from the reference: its load may differ from the reference's too. */
function valuesChanged(s, reference) {
  const a = valuesOf(s), b = valuesOf(reference ?? {values: {}}), keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !isOff(k)));
  return [...keys].some((k) => !sameValue(a[k], b[k]));
}
/** The scenarios of the open project for the N-1 panel: what each solved as an operating point (the flow of every region) or failed as one; the panel decides what is a contingency study (sep-contingency.js, studyOf). */
function contingencyEntries() {
  if (path.length) return [];
  const st = scenarioState(), reference = st.scenarios.find((s) => s.name === 'base') ?? st.scenarios[0];
  return st.scenarios.map((s) => {
    const run = scnResults.get(s.name), kind = st.results[s.name], flow = run?.msg?.type === 'flowResult' && kind === 'done', failed = run?.failed && run.flow && kind === 'failed';
    return {name: s.name, label: s.label, open: openedBy(s, reference), changed: valuesChanged(s, reference), failed: !!failed, results: flow ? run.msg.results : null, ms: flow ? run.msg.ms : null};
  });
}
/** Puts the results of these scenarios among the saved runs and opens Compare with them. Only when the person asks. */
function compareScenarios(names) {
  const list = scenarioList().filter((s) => names.includes(s.name) && scnResults.get(s.name)?.msg), lost = []; if (list.length < 2 || running()) return;
  if (list.some(s => scnResults.get(s.name).msg.type === 'flowResult')) { say(tr('scn.flowCompare')); return; }
  for (const s of list) { const {msg} = scnResults.get(s.name), saved = savedRuns.save({...runDataOf(msg), figures: figureSpecs(msg)}, s.label, {origin: `scenario:${s.name}`}); lost.push(...saved.dropped, ...(saved.run ? [] : [s.label])); }
  const mine = new Set(list.map((s) => `scenario:${s.name}`)); comparePanel.state.showCurrent = !list.some((s) => s.name === scnShown);
  for (const r of savedRuns.list()) if (r.origin?.startsWith('scenario:') && !mine.has(r.origin)) savedRuns.remove(r.id);
  setWsTab('cmp'); if (mobile?.isPhone()) mobile.showPanel('ws');
  if (lost.length) { const text = tr('scn.cmpDropped', {names: [...new Set(lost)].join(', ')}); say(text); log(text, 'warn'); }
}
/**
 * Of which model, from where, in which state, with which EEVL and which values a scenario is simulated. Taken when the run starts and kept with its result (`origin`): what changes
 * in the model later is not said of a result from before.
 */
function originOf(s) {
  const w = model.work, p = w?.publication, values = {...currentValues(), ...valuesOf(s)};
  const from = lock?.kind === 'link' ? `${lock.origin}${lock.sha256 ? ` sha256=${lock.sha256}` : ''}` : lock?.kind === 'example' ? tr('origin.example') : /^[ \t]*%[ \t]*(?:Cópia de|Copy of|Copia de)[ \t]+(https:\S+(?: sha256=[0-9a-f]{64})?)/m.exec(evlmDoc?.text ?? '')?.[1];
  return {states: lockStates(values), rows: [['model', model.title?.[lang] || Object.values(model.title ?? {})[0] || model.name], ['authors', (w?.authors ?? []).map(personName).join('; ')], ['license', w?.license], ['paper', [p?.title, p?.doi && `https://doi.org/${p.doi}`].filter(Boolean).join('. ')],
    [from && !lock ? 'copyOf' : 'from', from], ['tested', testedLabel(model.tested)], ['eevl', `${EEVL_VERSION}, ${localDay()}`], ['scenario', s.label],
    ['values', Object.entries(values).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => `${k} = ${valueText(v)}`).join('; ')]]};
}
/** The file that goes with the saved results of a scenario. */
function originFile(s) {
  const {origin: o, sign} = scnResults.get(s.name); if (!o) return null;
  const state = [...o.states.map((x) => tr(`state.${x}`)), ...(sign !== scenarioSign(s) ? [tr('origin.old')] : [])].join(' ');
  return {name: `${tr('origin.file')}.txt`, data: new TextEncoder().encode(originText([...o.rows.map(([k, v]) => [tr(`origin.${k}`), v]), [tr('origin.state'), state]]))};
}
/** The files of the result of a scenario: `parts` 'signals' (CSV, and what its output script wrote), 'figures' (PNG and SVG). */
async function scenarioFiles(name, parts) {
  const {msg} = scnResults.get(name), text = (t) => new TextEncoder().encode(t), files = [];
  if (parts.includes('signals')) {
    if (msg.type === 'flowResult') {
      files.push({name: 'power-flow.json', data: text(JSON.stringify(msg.results, null, 2))});
      const csv = ['region,bus,energized,V_V,V_pu,angle_deg', ...msg.results.flatMap(r => r.buses.map(b => [r.region,b.id,b.live,b.live?b.V:'',b.live?b.V/b.Vnom:'',b.live?b.angle:''].map(x => '"' + String(x).replaceAll('"','""') + '"').join(',')))].join('\n');
      files.push({name: 'power-flow-buses.csv', data: text(csv+'\n')});
    }
    const columns = signalColumns(msg, false); if (msg.t && columns.length) files.push({name: tr('scn.fileSignals') + '.csv', data: text(signalCsv(msg.t, columns))});
    for (const [file, t] of Object.entries(msg.files ?? {})) files.push({name: fileName(file.split('/').at(-1), 'file.csv'), data: text(t)});
  }
  if (parts.includes('figures')) for (const [i, spec] of figureSpecs(msg).entries()) for (const format of parts.includes('svg') ? ['png', 'svg'] : ['png']) {
    const blob = await figures.exportSnapshot({spec: structuredClone(spec), format, resolution: 200, background: '#ffffff'});
    files.push({name: `${tr('scn.fileFigure')}-${i + 1}.${format}`, data: new Uint8Array(await blob.arrayBuffer())});
  }
  const names = uniqueNames(files.map((f) => f.name)); return files.map((f, i) => ({...f, name: names[i]}));
}
/** Saves what the scenarios gave. One file goes out as it is; several, in a folder the person chooses (`folder`) or in a .zip. */
async function saveScenarioResults(names, {parts = ['signals', 'figures', 'svg'], folder: wanted = false} = {}) {
  const list = scenarioList().filter((s) => names.includes(s.name) && scnResults.get(s.name)?.msg); if (!list.length) return;
  let root = null;
  if (wanted && canPickFolder()) { try { root = await window.showDirectoryPicker({id: 'eevl-results', mode: 'readwrite'}); } catch (e) { if (e?.name === 'AbortError') return; log(String(e?.message ?? e), 'warn'); } }   // asked first: it needs the press; refused, a .zip goes out
  say(tr('scn.saving'));
  try {
    const folders = uniqueNames(list.map((s) => fileName(s.label))), sets = [];
    for (const [i, s] of list.entries()) sets.push({folder: folders[i], files: await scenarioFiles(s.name, parts)});
    let all = sets.flatMap((s) => s.files); if (!all.length) { say(tr('scn.nothingToSave')); return; }
    if (root || all.length > 1) { for (const [i, s] of list.entries()) if (sets[i].files.length) { const o = originFile(s); if (o) sets[i].files.push({...o, name: uniqueNames([...sets[i].files.map((f) => f.name), o.name]).at(-1)}); } all = sets.flatMap((s) => s.files); }
    if (root) { const made = await writeFolders(root, sets); say(tr('scn.savedFolder', {folder: root.name, names: made.join(', ')})); }
    else if (all.length === 1) { const f = all[0]; downloadBlob(new Blob([f.data]), `${sets.find((s) => s.files.length).folder} - ${f.name}`, 2000); say(tr('scn.savedFile')); }
    else { downloadBlob(new Blob([zipStore(sets.flatMap((s) => s.files.map((f) => ({name: `${s.folder}/${f.name}`, data: f.data}))))], {type: 'application/zip'}), `${list.length === 1 ? sets[0].folder : fileStem(model)}.zip`, 5000); say(tr('scn.savedFile')); }
    document.dispatchEvent(new CustomEvent('eevl-export'));
  } catch (e) { const text = tr('scn.notSaved', {message: String(e?.message ?? e)}); say(text); log(text, 'error'); }
}
const canPickFolder = () => typeof window.showDirectoryPicker === 'function' && !mobile?.isPhone();
/** The recorded signals as columns: the probes, or without any (`probes` false: in every case) all of the root model. */
function signalColumns(msg, probes = true) {
  const probed = probes ? probeList().flatMap(probeSignalNames).filter((n) => msg.signals?.[n]) : [], names = probed.length ? probed : Object.keys(msg.signals ?? {}).filter((n) => !n.includes('.'));
  return names.flatMap((n) => signalSeries(n, msg.signals[n]).map(({label, y}) => ({label, y, t: msg.times?.[n]})));
}
/** After a run: the files its output script wrote, and the results of the scenario when it asks for them. */
function saveScenarioFiles(msg, name) {
  for (const [file, text] of Object.entries(msg.files ?? {})) download(file.split('/').at(-1), 'text/csv', text);
  if (!model.scenarios?.find((s) => s.name === name)?.save || !msg.t) return;
  const columns = signalColumns(msg);
  if (columns.length) download(`${fileStem(model)}-${name}.csv`, 'text/csv', signalCsv(msg.t, columns));
}

// ---------- saved runs (in memory, per tab): snapshots of a finished run to overlay on later ones ----------
const savedRuns = createSavedRuns({onChange: () => { runsPanel?.render(); syncSaveRun(); renderCompare(); }});
let runsPanel = null, comparePanel = null, wsTab = 'ws';
onTabsChanged = () => renderCompare();
function syncSaveRun() { const b = $('#ws-saverun'); if (b) b.disabled = !lastResult?.signals || running(); }
/** Series, workspace and flat parameters of the current result, as saved-runs.js takes them to save or to compare. */
const currentRunData = () => (lastResult?.signals ? runDataOf(lastResult) : null);
function runDataOf(r) {
  const series = Object.keys(r.signals).flatMap((n) => signalSeries(n, r.signals[n]).map(({label, y}) => ({label, y, x: r.times?.[n] ?? r.t, discrete: !!r.times?.[n]})));
  const params = {};
  for (const w of r.workspace ?? []) if (w.kind === 'var' && w.rows === 1 && w.cols === 1 && Number.isFinite(w.last)) params[w.name] = w.last;
  for (const [k, v] of Object.entries(an)) if (typeof v === 'number' || typeof v === 'string') params['sim.' + k] = v;
  return {series, workspace: r.workspace ?? [], params};
}
function saveCurrentRun() {
  const data = running() ? null : currentRunData();
  if (!data) { say(tr('runs.noResult')); return; }
  const {run, dropped} = savedRuns.save(data);
  if (!run) { say(tr('runs.tooBig')); return; }
  say(tr('runs.saved', {name: run.name}) + (dropped.length ? ' ' + tr('runs.dropped', {names: dropped.join(', ')}) : ''));
  tourEvent('run:saved');
}
/** Workspace | Compare tabs of the right panel. The Compare tab is drawn only while it is visible (it copies the current result). */
function setWsTab(tab) {
  wsTab = tab;
  for (const b of document.querySelectorAll('#ws-tabs [role=tab]')) { const on = b.dataset.tab === tab; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  $('#ws-scroll').hidden = tab !== 'ws'; $('#compare-pane').hidden = tab !== 'cmp'; $('#dock-right-body').classList.toggle('fs-cmp-on', tab === 'cmp'); $('#ws-filter').style.display = tab === 'cmp' ? 'none' : '';
  renderCompare();
}
function renderCompare() {
  if (wsTab !== 'cmp' || !comparePanel) return;
  comparePanel.render();
}
/** Ticking or unticking a saved run redraws the figure of the workspace with the new set of dashed curves. */
function replotOverlay() { if (wsFig && lastPlotNames.length && lastResult?.signals) plotSignals(lastPlotNames); }
function showWorkspace(msg) {
  lastResult = msg; wsFig = 0; lastPlotNames = [];
  syncSaveRun(); renderCompare(); syncScriptRun();
  drawRows(msg);
}

/** Compilation errors must remain readable even when the inspector is re-rendered. */
function showSimpleCError(message) {
  const dialog=el('dialog',{class:'ce-win fs-simple-c-errors','aria-labelledby':'simple-c-error-title'});
  const head=el('div',{class:'ce-win-head'}), title=el('h2',{id:'simple-c-error-title'},tr('simpleC.errorTitle'));
  const body=el('div',{class:'ce-win-body'}), details=el('pre',{},message);
  const foot=el('div',{class:'ce-win-foot'}), close=el('button',{type:'button',class:'ce-btn'},tr('inspector.close'));
  head.append(title);body.append(details);foot.append(close);dialog.append(head,body,foot);
  close.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();close.focus();
}

const cFunctionPanel = (comp, api) => (cFunctionPanelBuilder ??= createCFunctionPanel({doc, stack, view, tr, say, log, createCCompiler, folder, showError: showSimpleCError}))(comp, api);
let cFunctionPanelBuilder = null;
const blackBoxPanel = (comp, api) => (blackBoxPanelBuilder ??= createBlackBoxPanel({doc, stack, tr, say, log, folder, showError: showSimpleCError}))(comp, api);
let blackBoxPanelBuilder = null;
// Simple C Function: the editor supplies the function body, while the wrapper supplies the aliases (x1.. / y1.. or the custom names of the ports).
// The body is edited in a CodeMirror editor (C highlighting, indentation) that can also be opened in a larger resizable window; the text always lives in the
// inspector's `cSource` field, so Apply / OK / Compile treat it as before.
function buildSimpleCPanel(comp, {h,t,get,set,apply}) {
  if (comp.type !== 'simple_c') return null;
  const status=h('p',{class:'eev-field-hint',role:'status'});
  const button=h('button',{type:'button',class:'eev-btn',text:t('simpleC.compile')});
  const setStatus=(text)=>{ status.textContent=text; };
  const compile=async(onStatus=()=>{})=>{
    const source=String(get('cSource') ?? '');
    if (!apply()) return;
    const current=doc.getComponent(comp.id); if(!current || current.type!=='simple_c') return;
    const nin=Number(current.params.nin), nout=Number(current.params.nout), inNames=String(current.params.inNames ?? ''), outNames=String(current.params.outNames ?? ''), parNames=String(current.params.parNames ?? '');
    const signature=simpleCSignature(source,nin,nout,inNames,outNames,parNames);
    const compiler=createCCompiler(); button.disabled=true; setStatus(t('simpleC.compiling')); onStatus(status.textContent);
    try {
      const result=await compiler.compile({files:{'controller.c':simpleCSource(source,nin,nout,inNames,outNames,parNames)},entryPoints:simpleCEntryPoints,noMain:true});
      if(result.exitCode!==0 || !result.wasm) throw new Error(result.stderr || result.stdout || 'Compilation failed');
      const latest=doc.getComponent(comp.id);
      const live=view.inspector.componentId===comp.id ? view.inspector.element : null;
      const field=(n)=>live?.querySelector(`[data-param=${n}]`)?.value;
      const edited=live && (field('cSource') !== source || Number(field('nin')) !== nin || Number(field('nout')) !== nout || String(field('inNames') ?? '').trim() !== inNames.trim() || String(field('outNames') ?? '').trim() !== outNames.trim());
      if(edited || !latest || latest.type!=='simple_c' || simpleCSignature(latest.params.cSource,latest.params.nin,latest.params.nout,latest.params.inNames,latest.params.outNames,latest.params.parNames)!==signature) throw new Error(t('simpleC.changed'));
      stack.transaction('Compile Simple C Function', tx => { tx.setParam(comp.id,'cWasm',bytesToBase64(result.wasm)); tx.setParam(comp.id,'cStamp',signature); });
      setStatus(t('simpleC.success')); say(t('simpleC.success'));
    } catch(e) { const message=simpleCDiagnostics(String(e?.message ?? e),source,nin,nout); setStatus(t('simpleC.error',{message})); say(status.textContent); log(status.textContent,'error'); showSimpleCError(message); }
    finally {compiler.dispose();button.disabled=false;onStatus(status.textContent);}
  };
  button.addEventListener('click',()=>compile());

  // inline editor + "enlarge" button; the field of the inspector stays the single source of the text (and is hidden: the editor replaces it)
  const mount=h('div',{class:'fs-simple-c-host'});
  const expand=h('button',{type:'button',class:'eev-btn',text:t('simpleC.expand')});
  let inline=null, big=null;
  const push=(text,except)=>{ set('cSource',text); if (except!==inline) inline?.setText(text); if (except!==big) big?.setText(text); };
  createCodeEditor({host:mount,label:t('simpleC.code'),language:'c',text:String(get('cSource') ?? ''),onChange:()=>push(inline.getText(),inline)}).then((ed)=>{ inline=ed; });
  expand.addEventListener('click',async()=>{
    const dialog=el('dialog',{class:'ce-win fs-simple-c-editor','aria-labelledby':'simple-c-editor-title'});
    const head=el('div',{class:'ce-win-head'}), title=el('h2',{id:'simple-c-editor-title'},`${t('simpleC.code')} — ${comp.id}`);
    const body=el('div',{class:'ce-win-body'}), host=el('div',{class:'fs-simple-c-big'});
    const foot=el('div',{class:'ce-win-foot'}), dstatus=el('span',{class:'fs-simple-c-status',role:'status'}), compileBtn=el('button',{type:'button',class:'ce-btn'},t('simpleC.compile')), close=el('button',{type:'button',class:'ce-btn'},t('inspector.close'));
    head.append(title);body.append(host);foot.append(dstatus,compileBtn,close);dialog.append(head,body,foot);
    document.body.append(dialog);dialog.showModal();
    big=await createCodeEditor({host,label:t('simpleC.code'),language:'c',text:String(get('cSource') ?? ''),onChange:()=>push(big.getText(),big)});
    compileBtn.addEventListener('click',()=>compile((m)=>{dstatus.textContent=m;}));
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{ big?.destroy(); big=null; dialog.remove(); inline?.refresh(); expand.focus(); },{once:true});
    big.focus();
  });
  const names=h('p',{class:'eev-field-hint',text:t('simpleC.namesHint')});
  return h('div',{class:'fs-simple-c-panel'},mount,h('div',{class:'fs-simple-c-actions'},expand,button),names,status);
}


// ---------- Workspace > "Show origin" (as the Highlight of Simulink) ----------
/** Selects `keys` in the diagram and scrolls the view to the components `ids` when they are off screen. */
function revealInDiagram(keys, ids) {
  mobile?.showPanel('canvas');
  view.setSelection(keys);
  const next = viewBoxToShow(view.getViewBox(), sceneBox(view.getScene(), ids));
  if (next) view.setViewBox(next);
}
/** Takes the person to where the Workspace row `row` came from: the meter / probe / block of a signal, the script line or the model entry of a variable. */
function showOrigin(row) {
  const m = captureContext();   // tables, the script on screen and the diagram as they are now
  const o = fastSimOrigin(row.name, {components: doc.state.components, probes: probeList(), constants: m.constants, parameters: m.parameters, scripts: m.scripts}, {kind: row.kind, group: row.group});
  if (!o) { say(tr('ws.originNone', {name: row.name})); return; }
  if (o.kind === 'component') { revealInDiagram([`c:${o.id}`], [o.id]); say(tr('ws.originComponent', {name: row.name, id: o.id})); return; }
  if (o.kind === 'wire-probe') {
    const dot = o.net.lastIndexOf('.'), cid = dot > 0 && doc.getComponent(o.net.slice(0, dot)) ? o.net.slice(0, dot) : null;
    const net = cid ? null : doc.nets().find((n) => n.id === o.net);
    if (cid) revealInDiagram([`c:${cid}`], [cid]);
    else if (net) revealInDiagram(net.wires.map((w) => `w:${w}`), []);
    else { say(tr('ws.originNone', {name: row.name})); return; }
    say(tr('ws.originProbe', {name: row.name, net: o.net})); return;
  }
  if (o.kind === 'model') {
    shell.expand('left'); mobile?.showPanel('model'); selectTab('edit', 'model');
    modelPanel.focusRow(o.section, o.name); say(tr('ws.originModel', {name: o.name})); return;
  }
  shell.expand('left'); mobile?.showPanel('model'); selectTab('edit', 'scripts');
  const list = tabLists.scripts; list.select(list.tabs.find((t) => t.dataset.script === o.role));
  codeEditor.refresh(); codeEditor.reveal(o.from, o.to); codeEditor.focus?.();
  say(tr('ws.originScript', {name: row.name, script: tr(o.role === 'init' ? 'script.init' : 'script.post')}));
}

// ---------- script block -> its function definition ----------
const SAMPLED_FN = new Set(['nl_resistor', 'sat_inductor', 'nl_capacitor']);
/** Name of the user function a block calls (script blocks; sampled nonlinear blocks in `fn` mode), or null. */
function scriptFnAt(key) {
  const c = key?.startsWith('c:') ? doc.getComponent(key.slice(2)) : null;
  if (!c) return null;
  if (c.type === 'script' || (SAMPLED_FN.has(c.type) && c.params.mode === 'fn')) return String(c.params.fn ?? 'myfn');
  if (c.type === 'nlss') return String(c.params.fn || 'f');   // f(x,u,t); g (params.gn) is next to it in scripts.functions
  return null;
}
/** Opens Model > Scripts > functions, scrolled to `function ... fn(` with the name selected and the editor focused.
 *  `skeleton` (optional): text of a new function appended to the script when `fn` is not defined yet. */
function openScriptFunction(fn, skeleton = null) {
  shell.expand('left'); mobile?.showPanel('model');
  selectTab('edit', 'scripts');
  const list = tabLists.scripts; list.select(list.tabs.find((t) => t.dataset.script === 'functions'));
  const cur = codeEditor.getText();
  if (!skeleton && !findFunction(cur, fn)) { say(tr('script.fnMissing', {name: fn})); return false; }
  const r = ensureFunction(cur, fn, skeleton ?? '');
  if (r.created && refuseLocked()) return false;
  if (r.created) { codeEditor.setText(r.text); ctxModel().scripts.functions = r.text; projectTabs.markDirty(); invalidateSimulationResults(); }
  codeEditor.refresh(); codeEditor.reveal(r.from, r.to); codeEditor.focus?.();
  say(tr(r.created ? 'script.fnCreated' : 'script.fnOpened', {name: fn}));
  return true;
}
/** Buttons "go to the function" beside the f and g fields of the Non-linear state space block (creates the skeleton if missing). */
function buildNlssPanel(comp, {t, get, h, fieldLine, apply}) {
  if (comp.type !== 'nlss') return null;
  for (const [param, kind, fallback] of [['fn', 'f', 'f'], ['gn', 'g', 'g']]) {
    const line = fieldLine(param); if (!line) continue;
    const label = t(kind === 'f' ? 'nlss.openF' : 'nlss.openG');
    const b = h('button', {type: 'button', class: 'eev-btn eev-icon-btn', title: label, 'aria-label': label, 'data-field': 'open-' + kind}, strokeIcon('code', {className: 'ce-icon'}));
    b.addEventListener('click', () => {
      const name = String(get(param) ?? '').trim() || fallback, disc = String(get('domain') ?? comp.params.domain) === 'discrete';
      const args = get('args') ?? comp.params.args;
      apply();   // commits the fields (as OK would) so the name just typed is the one the block calls
      openScriptFunction(name, nlssSkeleton(kind, name, {discrete: disc, args}));
      if (matchMedia('(max-width: 900px)').matches) view.inspector.hide();   // on a phone the properties window covers the editor
    });
    line.insertBefore(b, line.querySelector('.eev-show-param'));   // between the field and its "show on screen" checkbox (append when there is none)
  }
  return null;
}
/** Herdar box beside Ts (inherit-ts-panel.js): the inherited period is estimated on the model being edited (root or open submodel), before simulating. */
const inheritTsOptions = {
  estimate: (comp) => estimateInheritedTs(captureContext(), model.submodels).get(comp.id),
  defaultTs: (type) => registry.getType(type)?.params?.Ts?.default,
};
/** What the Folder panel saves: always the .evlm text (a .json opened from the folder is saved as .evlm next to it). */
function saveText4Folder(name) {
  const text = modelEvlmText();
  if (text === null) return null;   // the reason is already said and logged
  return {name: name && /\.evlm$/i.test(name) ? name : fileStem(model) + '.evlm', text};
}

// ---------- layout: folder / components / model on the left, canvas + console in the middle, workspace / figures on the right ----------
const LAYOUT_SPEC = Object.freeze({
  sizes: {left: {def: 320, min: 220, max: 760}, right: {def: 360, min: 240, max: 820}, console: {def: 180, min: 70, max: 620}, ws: {def: 210, min: 90, max: 640}},
  panels: ['left', 'right', 'console'],
  collapsed: {console: true},   // the Warnings / Output panel starts minimized to its tab bar
});
function initFastSimShell() {
  const MIN_CENTER = 320, RAIL = 44, SPLIT = 8, FIG_MIN = 140, layout = $('#ce-layout');
  const side = (name) => (st) => (st.collapsed[name] ? RAIL : st.sizes[name]);
  return initDockShell({layout, store, tr, storageKey: 'eevl-fast-sim-layout-v3', spec: LAYOUT_SPEC,
    splits: {
      left: {axis: 'x', sign: 1, cssVar: '--ce-w-left', el: $('#split-left'), total: () => layout.clientWidth, reserved: (st) => side('right')(st) + MIN_CENTER + 2 * SPLIT, disabled: (st) => st.collapsed.left},
      right: {axis: 'x', sign: -1, cssVar: '--ce-w-right', el: $('#split-right'), total: () => layout.clientWidth, reserved: (st) => side('left')(st) + MIN_CENTER + 2 * SPLIT, disabled: (st) => st.collapsed.right},
      console: {axis: 'y', sign: -1, cssVar: '--ce-h-console', el: $('#split-console'), total: () => $('#col-center').clientHeight, reserved: () => 300 + SPLIT, disabled: (st) => st.collapsed.console},
      ws: {axis: 'y', sign: 1, cssVar: '--ce-h-ws', el: $('#split-ws'), total: () => $('#dock-right-body').clientHeight, reserved: () => stackChromePx($('#dock-right-body'), [$('#panel-workspace'), $('#fig-host')]) + FIG_MIN},
    },
    panels: Object.fromEntries([
      ['left', 'dock-left', 'leftDock', ['chevron-left', 'chevron-right']], ['right', 'dock-right', 'rightDock', ['chevron-right', 'chevron-left']],
      ['console', 'panel-console', 'console.title', ['down', 'chevron-up']],
    ].map(([n, id, titleKey, icons]) => [n, {button: $('#collapse-' + n), el: $('#' + id), titleKey, icons, layoutClass: n + '-collapsed'}])),
    onResize: () => codeEditor?.refresh(),
  });
}

// ---------- guided tour: invitation, menu entry and URL here; the engine, steps and texts load on demand (tour/, assets/js/ui/guided-tour*.js) ----------
const TOUR_KEY = 'eevl-fastsim-tour-v1', TOUR_VERSION = 1;   // the same values as tour/launcher.js (tests/fastsim-tour.test.mjs keeps them equal)
const tourRecord = () => parseRecord(store.get(TOUR_KEY));
const saveTourRecord = (action, extra = {}) => store.set(TOUR_KEY, serializeRecord(reduceRecord(tourRecord(), action, {version: TOUR_VERSION, now: new Date().toISOString(), ...extra})));
const projectIsEmpty = () => !path.length && !doc.state.components.length && !model.netlist && !textDirty;
/** The tutorial does not open by itself when the URL carries a model, the presenter is on, or the open project has content. */
const tourBlocked = () => devLayout || !!lessonStart || !!requestedExample(location.href, EXAMPLES) || new URLSearchParams(location.search).has('model') || !!window.__presenterHost?.active?.() || !projectIsEmpty() || new URLSearchParams(location.search).get('test') === '1';
function syncTourInvite() {
  const banner = $('#tour-banner'); if (!banner) return;
  const kind = inviteKind(tourRecord(), TOUR_VERSION, {blocked: tourBlocked()});
  const rec = tourRecord(), resume = kind === 'resume' && rec?.version === TOUR_VERSION;
  banner.hidden = !(kind === 'banner' || resume);
  if (banner.hidden) return;
  $('#tour-banner-text').textContent = tr(resume ? 'tour.resumeText' : 'tour.bannerText');
  $('#tour-banner-go').textContent = tr(resume ? 'tour.resumeGo' : 'tour.bannerGo');
  $('#tour-banner-no').textContent = tr('tour.bannerNo');
}
/** What the tour needs from the app (tour/adapter.js is the only consumer). */
function tourHost() {
  return {
    store, tr, lang: () => lang, say, stack, doc, view, shell, selectTab, projectTabs, mobile,
    isTourTab: () => activeOrigin === 'tour',
    openModelText: (text, name, tabName, origin) => {
      const res = openModelText(text, name, tabName, origin);
      if (origin === 'tour' && res?.ok !== false) tourTabId = projectTabs.activeId;
      return res;
    },
    /** The tutorial's own tab, if it is still open (resuming goes back to it instead of reloading the model over the student's work). */
    tourTab: () => (tourTabId != null && projectTabs.list().some((t) => t.id === tourTabId) ? tourTabId : null),
    selectProjectTab: (id) => projectTabs.switchTo(id),
    reloadHere: (text, name) => openModelTextHere(text, name),
    closeActiveTab: () => projectTabs.close(projectTabs.activeId),
    selectScriptTab: (role) => { const list = tabLists.scripts; list.select(list.tabs.find((t) => t.dataset.script === role)); },
    setWsTab: (tab) => setWsTab(tab === 'compare' ? 'cmp' : 'ws'),
    openSimDialog, runSimulation, plotSignals, saveCurrentRun,
    hasResult: () => !!lastResult?.signals && !running(),
    probes: () => probeList(),
    setProbes: (list) => { model.probes = list; probeLayer.redraw(); projectTabs.markDirty(); },
    addProbe: (ref, name) => { model.probes = [...probeList(), {net: ref, name}]; probeLayer.redraw(); projectTabs.markDirty(); tourEvent('probe:added'); },
    sameNet: (a, b) => { const x = netOfRef(a, doc), y = netOfRef(b, doc); return !!x && !!y && x.id === y.id; },
    onTourClosed: () => { filterPalette(); syncTourInvite(); },   // a group shown for a step goes back to how the user left it
  };
}
async function startTour(opts = {}) {
  $('#tour-banner').hidden = true;
  try { const {openFastSimTour} = await import('./tour/launcher.js'); return await openFastSimTour(tourHost(), opts); }
  catch (e) { const message = String(e?.message ?? e); log(`tour: ${message}`, 'error'); say(message); return null; }
}
/** Menu «Comece por aqui» and the invitation: continue a paused tour of the current roteiro, otherwise start at the welcome. */
function openTourFromUi() {
  const rec = tourRecord();
  return startTour(rec?.status === 'paused' && rec.version === TOUR_VERSION ? {stepId: rec.step, path: rec.path} : {});
}
function mountTourInvite() {
  const go = $('#tour-banner-go'), no = $('#tour-banner-no'), menu = $('#menu-tour');
  go.addEventListener('click', openTourFromUi);
  no.addEventListener('click', () => { saveTourRecord('invited'); $('#tour-banner').hidden = true; });
  menu.addEventListener('click', openTourFromUi);
  matchMedia('(max-width: 900px)').addEventListener('change', syncTourInvite);
  syncTourInvite();
  stack.subscribe((e) => { if (e.type === 'do' && !$('#tour-banner').hidden && tourRecord()?.status !== 'paused') { saveTourRecord('invited'); $('#tour-banner').hidden = true; } });
  const at = parseTourLocation(location.search, location.hash);
  if (at.open) startTour(at.step ? {stepId: at.step} : {});
}

// ---------- in a slide of EEVL Lecture (lesson-start.js) ----------
/**
 * The lean view: the diagram, the figures and Run; Back to the start reopens the model and the figures that the lesson keeps. In the editor
 * of the lesson (setup=1) the whole application stays, so that the teacher builds and runs the model, and Save as the start of the slide
 * gives the lesson the model and the figures on the screen. What is changed in the slide during the class does not reach the lesson.
 */
let lesson = null, lessonGroup = null, lessonModel = null, lessonQuiet = false, lessonShareTimer = 0, lessonModelTimer = 0, lessonRows = null;
// lessonRev counts what replaced the part's model or results from outside (a start, Back to the start, what another part sent); a run
// shares its result only when none came between its start and its end, and only with the model that it ran.
let lessonRev = 0, lessonRunRev = -1, lessonRunModel = null, lessonEditPending = false;
// lessonChanged: this part shows something else than the start (a run, an edit, what another part sent). lessonAsk: the question of
// this part, when it opens after the others.
let lessonChanged = false;
const lessonAsk = createLessonAsk({send: (message) => lessonGroup.send(message)});
function setupLessonStart() {
  const root = document.documentElement;
  root.dataset.lessonStart = '';
  if (lessonStart.setup) root.dataset.lessonSetup = '';
  else root.dataset.lessonPart = lessonPartName;
  // The workspace of a slide shows the rows that the teacher picked; the other parts still get every row.
  if (lessonPartName === 'workspace' && lessonStart.vars) {
    const set = wsPanel.setRows, keep = new Set(lessonStart.vars);
    lessonRows = [];
    wsPanel.setRows = (rows) => { lessonRows = [...rows]; set(rows.filter((r) => keep.has(r.name))); };
    wsPanel.rows = () => [...lessonRows];
  }
  lesson = connectLesson({
    apply(state, {others} = {}) {
      applyLessonState(state);
      lessonChanged = false;
      // The first start: a part that opens after the others (on a later slide) asks them what they show now.
      if (lessonGroup) lessonAsk.start(others);
    },
    capture() {
      const text = modelEvlmText();
      if (text === null) return null;
      // The part of the diagram on the screen of the editor of the lesson is the one that the slide shows.
      return {app: 'fast-sim', model: text, figures: lessonFigures(figures.exportState()), workspace: wsPanel.rows(), flow: lessonFlow(regionFlow?.capture()), run: lessonRun({live: liveOn, continuous: contOn, window: windowSec, realtime: realtimeOn}), ...(lessonStart.setup ? {view: view.getViewBox()} : {})};
    },
  });
  const restore = document.createElement('button');
  restore.type = 'button'; restore.className = 'ce-btn fs-lesson-act'; restore.id = 'lesson-restore';
  restore.addEventListener('click', () => {
    if (running()) stopSimulation();
    const back = lesson.restore();
    if (back) lessonGroup?.send({type: 'restore'});
    say(tr(back ? 'lesson.restored' : 'lesson.noStart'));
  });
  if (lessonStart.setup) {
    const bar = document.createElement('span');
    bar.className = 'fs-lesson-bar';
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'ce-btn ce-primary fs-lesson-act'; save.id = 'lesson-save';
    save.addEventListener('click', () => { if (running()) { say(tr('lesson.waitRun')); return; } say(tr(lesson.save() ? 'lesson.saved' : 'lesson.notSaved')); syncLessonBar(); });
    bar.append(restore, save);
    $('#run-progress').after(bar);
  } else {
    // In the slide: ▶, ■ and ↺ over the part, shown while the pointer is on it (a touch shows them for a while), as in a video.
    const bar = document.createElement('div');
    bar.className = 'fs-part-bar'; bar.id = 'lesson-bar'; bar.setAttribute('role', 'toolbar');
    const act = (id, text, onClick) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ce-btn fs-lesson-act'; b.id = id; b.textContent = text; b.addEventListener('click', onClick); return b; };
    bar.append(act('lesson-run', '▶', () => { if (!running()) $('#run-sim').click(); }), act('lesson-stop', '■', () => stopSimulation()), restore);
    document.body.append(bar);
    addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') showLessonBar(); }, {capture: true});
    modeToggle.setMode('interact');   // a slide is for operating the widgets: the button that edits the drawing stays in the editor of the lesson
    lessonGroup = joinLessonGroup(lessonStart.group, (message) => {
      if (message.type === 'ask') { answerLessonAsk(message.id); return; }
      // Back to the start wins over an edit being typed here.
      if (message.type === 'restore') { clearTimeout(lessonModelTimer); lessonEditPending = false; if (running()) stopSimulation(); lesson.restore(); return; }
      // The answer to a question of a part opened later: only that part takes it, once, if nothing changed in it meanwhile.
      if (message.to !== undefined) {
        if (!lessonAsk.takes(message) || lessonChanged) return;
      }
      // A result or a model of another part does not cover an edit being typed here: the edit goes first.
      if (lessonEditPending && flushLessonEdit()) return;
      if (message.type === 'state' && message.state && typeof message.state === 'object') { if (running()) stopSimulation(); applyLessonState(message.state); }
      else if (message.type === 'model') takeLessonModel(message.model);
      else if (message.type === 'live') takeLessonLive(message);
    });
    addEventListener('resize', fitLessonView);
  }
  syncLessonBar();
  lesson.ready({parts: LESSON_PARTS});
}
/** A part opened later asks what the others show: one that shows something else than the start answers (soon, so that the parts
 *  that took the same state do not all answer at once; the first answer goes). One with nothing to send says so. */
function answerLessonAsk(id) {
  if (!lesson?.start || typeof id !== 'string' || !id) return;
  lessonAsk.answer(lessonChanged, () => setTimeout(() => {
    const state = lessonChanged && !running() && !lessonEditPending ? lesson.capture() : null;
    if (state) lessonGroup.send({type: 'state', state, to: id}); else lessonAsk.same(id);
  }, Math.random() * 200));
}
let lessonBarTimer = 0;
/** Shows ▶, ■ and ↺ for a while. */
function showLessonBar() {
  const root = document.documentElement;
  root.classList.add('fs-part-shown'); clearTimeout(lessonBarTimer);
  lessonBarTimer = setTimeout(() => root.classList.remove('fs-part-shown'), 4000);
}
/** The slide runs as the teacher saved it (lessonRunOf), not as the reader last chose in FastSim; nothing is kept in the browser. The editor of the lesson keeps the teacher's choices until a start brings its own. */
function applyLessonRun(state) {
  if (!lessonPartName && !state?.run) return;
  const r = lessonRunOf(state, doc.state.components.some((c) => isFastSimCommand(c.type) && c.disabled !== true));
  liveOn = r.live; contOn = r.continuous; windowSec = r.window; realtimeOn = r.realtime;
  showSimFields();   // the fields were drawn with the model, before these choices
}
/** Opens a start of the slide, or what another part of the same simulation shows after its run. */
function applyLessonState(state) {
  lessonRev++; clearTimeout(lessonShareTimer);
  lessonQuiet = true;
  try {
    if (typeof state.model === 'string' && !openModelTextHere(state.model, 'lesson.evlm').ok) return;
    // As a project tab coming back (restoreSim): the figures of the start, which the next run replaces.
    clearSimulationResults({silent: true});
    figures.importState(state.figures ?? null);
    shownFigs = (state.figures?.figures ?? []).map((f) => f.id).filter(Number.isFinite);
    nextFig = Math.max(0, ...shownFigs) + 1; wsFig = 0;
    wsPanel.setRows(Array.isArray(state.workspace) ? state.workspace : []);
    // The power flow or short circuit of the regions, over the diagram.
    regionFlow?.restore(flowFromLesson(state.flow)); syncRegionFlow();
  } finally { lessonQuiet = false; }
  applyLessonRun(state.run ? state : lesson?.start);
  lessonModel = modelEvlmText();
  lessonChanged = true;   // the start and Back to the start set it back (connectLesson's apply)
  showLessonFigure(); syncLessonBar(); fitLessonView();
}
/** Another part changed the model (a parameter, a component): this one takes it, and its graph shows that it is older than the model. */
function takeLessonModel(text) {
  if (typeof text !== 'string' || text === lessonModel) return;
  lessonRev++; clearTimeout(lessonShareTimer);
  const shown = figures.exportState(), rows = wsPanel.rows(), flow = regionFlow?.capture() ?? null;
  lessonQuiet = true;
  try {
    if (!openModelTextHere(text, 'lesson.evlm').ok) return;
    clearSimulationResults({silent: true});
    figures.importState(shown);
    shownFigs = (shown?.figures ?? []).map((f) => f.id).filter(Number.isFinite);
    nextFig = Math.max(nextFig, ...shownFigs.map((id) => id + 1)); wsFig = 0;
    wsPanel.setRows(rows);
    regionFlow?.restore(flow); syncRegionFlow();
    applyLessonRun(lesson?.start);
    lessonModel = modelEvlmText() ?? text;
    lessonChanged = true;
    invalidateSimulationResults();
  } finally { lessonQuiet = false; }
  showLessonFigure(); fitLessonView();
}
/** An edit in this part goes to the others of the group, once the person stops typing. */
function lessonModelEdited() {
  // Nothing is sent before the part took its start: what it shows until then is not the simulation of the lesson.
  if (!lessonGroup || lessonQuiet || !lesson?.start) return;
  // The moment of the edit counts now, before it is sent: what the others sent before it is left out. (A result of this part waiting
  // to be shared checks the model itself: an edit here leaves it out.)
  lessonGroup.touch(); lessonEditPending = true; lessonChanged = true;
  clearTimeout(lessonModelTimer);
  lessonModelTimer = setTimeout(flushLessonEdit, 400);
}
/** Sends the edit typed here, if the model changed: true when it went. */
function flushLessonEdit() {
  clearTimeout(lessonModelTimer); lessonEditPending = false;
  const text = modelEvlmText();
  if (text === null || text === lessonModel) return false;
  lessonModel = text;
  lessonGroup.send({type: 'model', model: text});
  return true;
}
/** A run of this part ended (a sweep, the RMS dynamics, the power flow of the regions, the analysis after a run): the others show its result. */
function lessonRunEnded() {
  if (!lessonPartName) return;
  lessonChanged = true;
  showLessonFigure();
  if (!lessonGroup) return;
  clearTimeout(lessonShareTimer);
  const rev = lessonRev;
  lessonShareTimer = setTimeout(() => {
    // Something changed since the run started or ended (an edit, Back to the start, another part's result): its result is not shared.
    if (running() || rev !== lessonRev || lessonRunRev !== lessonRev) return;
    const state = lesson.capture();
    if (!state || state.model !== lessonRunModel) return;
    lessonModel = state.model;
    lessonGroup.send({type: 'state', state});
  }, 300);
}
let lessonLiveAt = 0;
/** During a live run the other parts show its figures, a few times per second; the workspace and the widgets stay with the part that runs. */
function shareLessonLive() {
  if (!lessonGroup || performance.now() - lessonLiveAt < 250) return;
  lessonLiveAt = performance.now();
  lessonGroup.send({type: 'live', model: lessonRunModel, figures: lessonFigures(figures.exportState())});
}
/** The figures of a run in progress in another part. Only the figures change: the model is the same here (with an edit made meanwhile it is not, and they are left out). */
function takeLessonLive({model: text, figures: shown}) {
  if (running() || text !== lessonModel || !Array.isArray(shown?.figures)) return;
  clearTimeout(lessonShareTimer);
  figures.importState(shown);
  shownFigs = shown.figures.map((f) => f.id).filter(Number.isFinite);
  nextFig = Math.max(nextFig, ...shownFigs.map((id) => id + 1)); wsFig = 0; simStale = false;
  lessonChanged = true;
  showLessonFigure();
}
/** A live run stopped by the person has no result (a continuous one never has): what it recorded until then, as the figure shows it, goes to the workspace and to the other parts. */
function lessonLiveStopped(L) {
  if (!lessonPartName) return;
  const a = liveSignals(L.buf), b = liveSignals(L.wbuf);
  if (!Object.keys(a.signals).length && !Object.keys(b.signals).length) return;   // not by the common `t`: a model with only discrete signals has none
  wsPanel.setRows([...wsPanel.rows().filter((r) => r.kind !== 'signal'), ...summarizeSignals(a.t, a.signals), ...summarizeSignals(b.t, b.signals)]);
  lessonRunEnded();
}
/** The figure part shows the figure of its number (figure=2: the second), whatever its number on the screen after a run. */
function showLessonFigure() {
  if (lessonPartName !== 'figure') return;
  const f = figures.exportState()?.figures?.[lessonStart.figure - 1];
  document.documentElement.toggleAttribute('data-lesson-nofig', !f);
  if (f) figures.select(f.id);
}
/** The circuit part shows the part of the diagram that the teacher had on the screen when saving, or the whole diagram. */
function fitLessonView() {
  if (lessonPartName !== 'circuit') return;
  requestAnimationFrame(() => {
    const v = lesson?.start?.view;
    try {
      if (!(v && [v.x, v.y, v.w, v.h].every(Number.isFinite) && v.w > 0 && v.h > 0)) { view.fit(); return; }
      // The frame has a shape of its own: the whole of the teacher's part, around the same middle.
      const r = view.svg.getBoundingClientRect(), w = r.width > 1 && r.height > 1 ? Math.max(v.w, v.h * r.width / r.height) : v.w;
      view.setViewBox({x: v.x + (v.w - w) / 2, y: v.y, w, h: v.h});
    } catch { /* the drawing fits at the next change */ }
  });
}
/** `on`: a run is on. setRunning passes it, because a run starts before its Worker exists. */
function syncLessonBar(on = running()) {
  const restore = $('#lesson-restore'), save = $('#lesson-save'), run = $('#lesson-run'), stop = $('#lesson-stop');
  if (restore) { restore.textContent = '↺'; restore.title = tr('lesson.restoreTip'); restore.setAttribute('aria-label', tr('lesson.restore')); restore.disabled = !lesson?.start; }
  if (lessonStart?.setup && restore) restore.textContent = '↺ ' + tr('lesson.restore');
  if (save) { save.textContent = tr('lesson.save'); save.title = tr('lesson.saveTip'); }
  if (run) { run.hidden = on; stop.hidden = !on; run.title = tr('tb.run'); run.setAttribute('aria-label', tr('tb.run')); stop.title = tr('tb.stop'); stop.setAttribute('aria-label', tr('tb.stop')); $('#lesson-bar').classList.toggle('is-running', on); }
}

// ---------- boot ----------
async function boot() {
  document.documentElement.dataset.loadingPhase = 'translations';
  try { locales = await (await fetch('locales.json', {cache: 'no-cache'})).json(); } catch { locales = {en: {}}; }
  document.documentElement.dataset.loadingPhase = 'interface';
  // In a slide, the language and the theme of the lesson, without changing the ones that the reader chose on the site.
  const lessonLang = LANGS.find((l) => l.toLowerCase() === lessonStart?.lang.toLowerCase()) ?? LANGS.find((l) => l.split('-')[0] === lessonStart?.lang.split('-')[0]);
  lang = lessonLang ?? resolveLanguage(); $('#language').value = lang;
  let theme = lessonStart?.theme || store.get('eevl-theme'); if (!['auto', 'light', 'dark'].includes(theme)) theme = 'auto';
  $('#theme').value = theme; applyTheme(theme);
  system.addEventListener('change', () => { if (theme === 'auto') applyTheme(theme); });
  $('#theme').addEventListener('change', (e) => { theme = e.target.value; if (!lessonStart) store.set('eevl-theme', theme); applyTheme(theme); });
  for (const n of document.querySelectorAll('[data-icon]')) n.prepend(strokeIcon(n.dataset.icon, {className: 'ce-icon'}));
  mountConsole(); translateStatic(); syncSimIcon();

  // insertParams: a new Sample and Hold / flip-flop follows the rate of its inputs (domain auto); saved models keep their own domain
  view = createEditorView($('#canvas'), {settleEdit, doc, stack, registry, symbolRenderer: fastsimSymbolRenderer, i18n, grid: 10, paramOrigin, helpUrl, paramActive: fieldActive, numbers: {parseExpression: (raw, schema) => { if (!schema.unit) return raw; try { return String(parseEngineeringQuantity(raw, schema.unit)); } catch { return raw; } }}, onSelection: (keys) => { selectedKeys = keys; syncPropbar(); if (selectedLineWire()) say(tr(mobile?.isPhone() ? 'limp.hintPhone' : 'limp.hint')); }, onWireOpen: (id) => lineImpedance.open(id), onActiveRegion: () => syncSepContext(), extraPanel: (comp, api) => attachInheritTs(comp, api, inheritTsOptions) ?? buildIntegratorPanel(comp, api) ?? buildFilterPanel(comp, api, {showFigure: showFilterBode}) ?? buildSimpleCPanel(comp, api) ?? cFunctionPanel(comp, api) ?? blackBoxPanel(comp, api) ?? buildNlssPanel(comp, api) ?? buildLutPanel(comp, api) ?? buildFsmPanel(comp, api) ?? buildFilePanel(comp, api) ?? buildScopePanel(comp, api) ?? subInfoPanel(comp) ?? lineImpedance.panel(comp, api) ?? buildThermalPanel(comp, api) ?? buildBusbarBasePanel(comp, api),
    insertParams: (type) => (pendingModel?.type === type ? pendingModel.params : AUTO_DOMAIN.has(type) ? {domain: 'auto'} : undefined), searchModel: (id, type) => openModelSearch({id, kind: type}),
    wireInfo: wireInfo,
    menuExtras: (seg) => {
      if (!seg) {
        const ids = view.getSelection().filter((k) => k[0] === 'c').map((k) => k.slice(2)), one = ids.length === 1 && !path.length && isScope(doc.getComponent(ids[0])?.type) ? ids[0] : null;
        return [...(one ? [{id: 'fs-scope-figure', label: tr('scope.figure'), run: () => openScopeFigure(one)}, {id: 'fs-scope-csv', label: tr('scope.csv'), run: () => saveScopeCsv(one)}] : []), ...groupMenu(ids)];
      }
      const net = seg && !path.length ? doc.nets().find((n) => n.wires.includes(seg.wireId)) : null;
      if (!net) return [];
      const has = probeList().some((p) => !p.vars && netOfRef(probePin(p), doc)?.id === net.id);
      const line = lineImpedance.target(seg.wireId)?.ok ? [{id: 'fs-line-impedance', label: tr('limp.menu'), run: () => lineImpedance.open(seg.wireId)}] : [];
      return [...line, {id: 'fs-probe', label: tr(has ? 'probe.menuRemove' : 'probe.menu'), run: () => toggleProbeAt(net.id)}];
    }});
  mountCanvasToolbar($('#canvas-actions'), {view});
  drawingToolbar = mountDrawingToolbar($('#tool-drawing'), $('#tool-text'), view, {onImage: () => pickCanvasImage(view, lang)});
  workspaceToolbar = mountCanvasWorkspace({view, getLang:() => lang, getName:() => projectTabs.activeName || fileStem(buildModel()), onNew:newModelAction, onClose:() => projectTabs.close(projectTabs.activeId), onSaveAs:()=>saveModelFile(true), projectTabs, onError:(error) => say(error.message)});
  projectTabs.setActiveName(tr('tabs.untitled'));
  // Same toolbar slot as EEVL Scripts: presenter mode, offline, then Settings (shared assets/js/presenter and assets/js/offline.js).
  const settingsSlot = document.querySelector('.canvas-settings');
  bindAppsMenu($('#apps-btn'), 'fast-sim', tr);
  // One entry per category; each opens, to the side, the examples of that category.
  bindHeaderMenu($('#examples-btn'), () => EXAMPLE_CATEGORIES.map(cat => ({
    id: 'cat-' + cat, label: tr('example.cat.' + cat),
    submenu: EXAMPLES.filter(e => e.category === cat).map(e => ({id: e.id, label: tr('example.name.' + e.id), onSelect: () => openExample(e.id)})),
  })).filter(c => c.submenu.length), () => tr('examplesMenu'));
  const sizeSelect = $('#font-size');
  const fontPicker = createFontPicker({button: $('#font-size-button'), select: sizeSelect, value: fontKey, tr});
  sizeSelect.addEventListener('change', () => {
    fontKey = parseFont(sizeSelect.value);
    store.set(FONT_KEY, fontKey);
    applyFont();
    fontPicker.setValue(fontKey);
    codeEditor?.refresh();
    textEditor?.refresh();
    say(tr('fontChanged', {size: tr(FONT_LABEL[fontKey])}));
  });
  document.addEventListener('languagechange', () => fontPicker.setValue(fontKey));
  // In a slide, no service worker: an update would load the page again during the class.
  if (!lessonStart) registerPWA();
  setupOfflineButton({before: settingsSlot, translate: tr});
  setupCiteButton({parent: document.querySelector('.ce-brand'), works: worksToCite, work: () => citedModel()}).catch(() => {});
  translateStatic();
  baseLabelLayer = createBaseLabelLayer({svg: view.svg});
  regionFlow = createRegionFlow({svg: view.svg, doc, registry, tr, lang: () => lang, regions: () => (path.length ? [] : flowRegions()), reportOf, model: () => model,
    netlist: () => { if (!netlistMemo || netlistMemo.state !== doc.state) netlistMemo = {state: doc.state, netlist: toNetlist({diagram: doc.toJSON()}, registry, {live: true})}; return netlistMemo.netlist; },
    onResults: () => voltageColors?.refresh(),
    setParam: (id, name, value) => { try { stack.setParam(id, name, value); } catch (e) { say(e.message); } }});
  voltageColors = createVoltageColors({svg: view.svg, doc, tr, regions: () => (path.length ? [] : regionsOfState(doc.state).regions), voltageOf: regionVoltage});
  probeLayer = createProbeLayer({svg: view.svg, doc, getProbes: () => { syncLockSoon(); return probeList(); }, onRemove: removeProbe, title: (name) => tr('probe.aria', {name})});
  view.svg.addEventListener('eev-tool', syncToolButtons);
  mobile = initMobile({layout: $('#ce-layout'), view, secondary: ['act-undo', 'act-redo'], runButton: 'run-sim',
    views: ['canvas', 'parts', 'model', 'ws', 'console'], runView: 'ws'});
  mountInspector();
  // botão direito (ou toque longo) numa barra desenhada: define a tensão de base dela, que é o campo das propriedades da barra
  view.addContextMenuProvider(({selection}) => {
    const keys = selection.filter((k) => k.startsWith('c:'));
    const c = keys.length === 1 && selection.length === 1 ? doc.getComponent(keys[0].slice(2)) : null;
    if (c?.type !== 'busbar') return [];
    return [{id: 'bus-base', label: tr('bus.base.menu'), run: () => { view.inspector.show(c.id); view.inspector.focus?.(); setTimeout(() => document.getElementById(`bus-base-${c.id}`)?.focus(), 80); }}];
  });
  // menu de contexto dentro de um submodelo aberto: criar/mudar/remover a porta de controle (Enable ou Trigger; editor/control-port-commands.js)
  view.addContextMenuProvider(({selection, world}) => (path.length && !symbolView && !lock ? controlPortItems({stack, doc, selection, world, tr, say}) : []));
  shell = initFastSimShell();
  buildPalette();

  modelPanel = createModelPanel({host: $('#pane-model'), tr, onChange: () => { projectTabs.markDirty(); invalidateSimulationResults(); },
    getLock: () => (lock ? {param: (name) => mayEditParam(lock, model, path, name)} : null),
    getRelease: () => (lock || path.length ? null : {simulation: model.simulation?.open === true, setSimulation: (on) => { const {open, ...rest} = model.simulation; model.simulation = on ? {...rest, open: true} : rest; }})});
  subPanel = createSubmodelPanel({host: $('#pane-model'), tr, getSubs: () => model.submodels, getPath: () => path, getContext: ctxModel, getDiagram: () => (symbolView ? ctxModel().diagram ?? null : doc.toJSON()),
    getSymbol: () => (symbolView ? doc.state.meta.symbol : null), setExternal: (patch) => { if (symbolView) symbolMode.change(patch, 'sym.frameUndo'); else projectTabs.markDirty(); },
    actions: {sepChanged: () => { projectTabs.markDirty(); applyPaletteContext(); }, create: createSubmodel, fromSelection: submodelFromSelection, open: openSub, openSelected, rename: renameSub, remove: deleteSub, toLibrary: addToLibrary, users: (k) => submodelUsers(model, k)}, isLocked: () => !!lock});
  scenarioPanel = createScenarioPanel({host: $('#pane-scenarios'), tr, getState: scenarioState, actions: scenarioActions});
  contingencyPanel = createContingencyPanel({box: $('#sep-n1'), body: $('#sep-n1-body'), tr, lang: () => lang, entries: contingencyEntries, download});
  startScenarios();
  symbolMode = createSymbolMode({view, doc, stack, tr, active: () => symbolView, locked: () => !!lock, key: () => path.at(-1), sub: ctxModel});
  lockBar = createLockBar({host: $('#lock-bar'), tr, onCopy: copyLocked, onRestore: restoreLocked, onUnlock: toggleOwnLock});
  $('#menu-lock').addEventListener('click', toggleOwnLock); syncLock();
  mountLibraries();
  renderCrumb();
  showSimFields();
  simulationSummary = mountSimulationSummary($('#run-sim'), {root:$('#sim-dialog'),config:$('#sim-config'),read:()=>{
    const field=id=>{const e=$(id);return e?.getAttribute('aria-invalid')==='true'?'':e?.value;};
    const type=field('#sim-type');
    const dt=field('#sim-dt'), events=!!$('#sim-switchingEvents')?.checked, mode=$('#sim-resolution')?.value;
    const resolution=formatEventResolution({events,auto:mode==='auto',quant:mode==='custom'?field('#sim-eventQuant'):1/Number(mode)});
    const minTs=minTsExact??minTsEstimate;
    return {type,minTs,end:type==='ac'?field('#sim-ac-fstop'):field('#sim-tStop'),source:field('#sim-dc-param'),start:type==='ac'?field('#sim-ac-fstart'):field('#sim-dc-start'),stop:field('#sim-dc-stop'),points:field('#sim-dc-points'),continuous:$('#sim-continuous')?.checked,dt,resolution,
      title:type==='tran'&&dt?[tr('sim.summaryStep'),minTs>0&&tr('sim.summaryMinTs'),resolution&&tr(mode==='auto'?'sim.summaryEventsAuto':'sim.summaryEvents')].filter(Boolean).join('\n'):undefined};
  }});
  scheduleMinTs();
  initTabs('edit', $('[data-tabs=edit]'), (t) => { if (t.id === 'tab-scripts') codeEditor?.refresh(); if (t.id === 'tab-scenarios') scenarioPanel?.render(); if (t.id === 'tab-model') { if (!textDirty && !path.length && textEditor) { const text = modelEvlmText(); if (text !== null) textEditor.setText(text); } textEditor?.refresh?.(); } });
  $('#tab-parts')?.addEventListener('click', () => selectTab('edit', 'components'));   // phone navigation: Components / Model open that tab of the left column
  $('#tab-netlist')?.addEventListener('click', () => selectTab('edit', 'model'));
  initTabs('scripts', $('[data-tabs=scripts]'), (t) => selectScript(t.dataset.script));
  document.documentElement.dataset.loadingPhase = 'editors';
  codeEditor = await createCodeEditor({host: $('#script-host'), label: tr('script.init'), text: model.scripts.init, onChange: () => { keepScript(); if (script === 'reader') { projectTabs.markDirty(); return; } if (script === 'functions') { clearTimeout(fnRefresh); fnRefresh = setTimeout(() => { try { view.refresh(); } catch {} }, 400); } projectTabs.markDirty(); if (script !== 'post') invalidateSimulationResults(); }});
  // "Análises ▾" (post script only): FFT, harmonics/THD, measures in a window, frequency; writes ready code at the cursor or at the end.
  analysisMenu = createAnalysisMenu({host: $('#analysis-host'), tr, hasEditorFocus: () => !!codeEditor?.hasFocus?.(),
    getTime: () => (lastResult?.t?.length ? 't' : null),
    getSignals: () => Object.entries(lastResult?.signals ?? {}).filter(([n, v]) => !lastResult.times?.[n] && v?.length === lastResult.t?.length)   // same length as t: sampled on the main time vector
      .map(([n]) => ({id: n.replace(/[^A-Za-z0-9_]/g, '_'), label: n})),
    onInsert: (lines, {atCursor}) => {
      if (script !== 'reader' && (script !== 'post' || refuseLocked())) return;
      if (atCursor && codeEditor.insertLines) codeEditor.insertLines(lines);   // user edit: onChange stores it in the model
      else { const text = appendScriptLines(codeEditor.getText(), lines); codeEditor.setText(text); keepScript(); projectTabs.markDirty(); }
      say(tr('analysis.inserted'));
    }});
  showScript();
  $('#script-run').addEventListener('click', runScriptTab);
  textEditor = await createCodeEditor({host: $('#text-host'), label: tr('text.label'), text: '', onChange: () => { textDirty = true; textConfirm = null; if (undrawn && textEditor?.getText() !== undrawn.text) undrawn = null; projectTabs.markDirty(); invalidateSimulationResults(); }});
  document.documentElement.dataset.loadingPhase = 'interface';
  refreshTextState();
  figures = createFigurePanel({layout: $('#fig-host'), nav: null, channelName: 'eevl-fast-sim-figures'});
  projectTabs.registerState('run', {capture: captureTabRun, restore: setTabRun});
  projectTabs.registerState('sim', {capture: captureSim, restore: restoreSim, size: estimateBytes, budget: SIM_STATE_BUDGET, onEvict: (name) => say(tr('run.evicted', {name}))});
  wsPanel = createWorkspacePanel({body: $('#ws-body'), table: $('#ws-table'), empty: $('#ws-empty'), newFig: $('#ws-newfig'), filterHost: $('#ws-filter'), tr, getLang: () => lang, onPlot: plotSignals, menu: (row) => {
    const sig = row.kind === 'signal', id = row.name.replace(/[^A-Za-z0-9_]/g, '_');
    const lines = sig ? ['figure;', `plot(t, ${id});`, `title('${row.name}'); grid on;`] : ['figure;', `plot(${row.name});`, `title('${row.name}'); grid on;`];
    return [
      {id: 'origin', label: tr('ws.menuOrigin'), run: () => showOrigin(row)},
      ...(!path.length && lastResult?.signals ? [{id: 'save-run', label: tr('ws.menuSaveRun'), run: saveCurrentRun}] : []),
      ...(sig ? [{id: 'plot', label: tr('ws.menuPlot'), run: () => plotSignals([row.name])}, {id: 'plot-new', label: tr('ws.menuPlotNew'), run: () => plotSignals([row.name], {fresh: true})}] : []),
      {id: 'write', label: tr('ws.menuWrite'), run: () => {
        if (refuseLocked()) return;
        if (codeEditor) keepScript();
        const sc = ctxModel().scripts; sc.post = appendScriptLines(sc.post, lines);
        shell.expand('left'); mobile?.showPanel('model'); selectTab('edit', 'scripts');
        const list = tabLists.scripts; list.select(list.tabs.find((t) => t.dataset.script === 'post'));
        projectTabs.markDirty(); say(tr('ws.menuWritten'));
      }},
    ];
  }});
  comparePanel = createComparePanel({host: $('#compare-body'), store: createSharedRunsView(savedRuns, () => projectTabs.peekStates('savedRuns')), getCurrent: () => { const d = currentRunData(); return d && snapshotRun(d); }, getFigures: () => figures.exportState().figures.map((f) => ({id: f.id, spec: f.spec})), createGallery: (h) => createFigureGallery({host: h, label: tr('cmp.figure')}), tr});
  for (const b of document.querySelectorAll('#ws-tabs [role=tab]')) b.addEventListener('click', () => setWsTab(b.dataset.tab));
  runsPanel = createSavedRunsPanel({host: $('#saved-runs'), store: savedRuns, tr, selectable: false});
  $('#ws-saverun').addEventListener('click', saveCurrentRun);
  projectTabs.registerState('scenarios', {capture: () => ({base: scnBase, last: scnLast, picked: scnPicked, byHand: scnByHand, recorded}), restore: (st) => { if (st) { scnBase = st.base; scnLast = st.last; scnPicked = st.picked ?? null; scnByHand = new Set(st.byHand ?? []); recorded = st.recorded ?? null; scenarioPanel?.reset(); refreshScenarios(); } else startScenarios(); }});
  projectTabs.registerState('scenarioResults', {capture: () => { const s = scnResults.exportState(); return s && {...s, shown: scnShown, rev: scnRev}; }, restore: (st) => { scnResults.importState(st); scnShown = st?.shown ?? null; if (st) scnRev = st.rev; refreshScenarios(); },
    clone: (v) => ({...v}), size: estimateBytes, budget: SIM_STATE_BUDGET, onEvict: (name) => say(tr('run.evicted', {name}))});   // a result is never written on: a copy of the project shares them
  projectTabs.registerState('reader', {capture: () => (readerCode ? {code: readerCode} : null), restore: (st) => { readerCode = st?.code ?? ''; syncReaderTab(); if (script === 'reader') codeEditor?.setText(readerCode); runReader(); }});
  projectTabs.registerState('savedRuns', {capture: () => savedRuns.exportState(), restore: (st) => { savedRuns.importState(st); }, size: estimateBytes});
  folder = createFolderPanel({host: $('#folder-body'), tr, extensions: ['.json', '.evlm'], getLang: () => lang, dbName: 'eevl-fast-sim', onOpen: (text, name, where, path) => (where === 'disk' ? openFolderModel(text, name, path) : openModelText(text, name)), getSave: saveText4Folder});

  // Collapsed rail: the small folder button picks (or reopens) a folder, then unfolds the dock on the Folder tab, as the rail of EEVL Scripts does.
  $('#dock-folder-pick').addEventListener('click', async () => { await folder.pick(); if (folder.hasFolder()) { shell.expand('left'); selectTab('edit', 'folder'); } });
  $('#palette-folder-search').addEventListener('click', () => openModelSearch());
  $('#palette-search').addEventListener('input', filterPalette); $('#cats-toggle').addEventListener('click', toggleAllCats);
  stack.subscribe((e) => { if (path.length || !['do', 'undo', 'redo'].includes(e.type)) return; const next = followNames(model.scenarios, e.previous, e.state); if (next) model.scenarios = next; });
  stack.subscribe((e) => { const lost = e.type === 'do' ? portsLost(e.previous, e.state, registry) : []; if (lost.length) say(tr('sub.portsLost', {ports: lost.join(', ')})); });   // another type of a submodel's instance
  stack.subscribe(() => probeLayer.redraw()); stack.subscribe(() => projectTabs.markDirty()); stack.subscribe((e) => { if (!loading && !path.length && e?.previous !== e?.state && circuitSign(e?.previous) !== circuitSign(e?.state)) scnRev++; invalidateSimulationResults(); });
  stack.subscribe(() => subPanel.renderExternal()); stack.subscribe(() => syncSepContext());
  $('#sep-bases').addEventListener('toggle', () => syncSepBases(true)); $('#sep-flow').addEventListener('toggle', () => syncRegionFlow());
  $('#prop-open').addEventListener('click', () => { const k = selectedKeys.find((x) => x.startsWith('c:')); if (k) { view.inspector.show(k.slice(2)); view.inspector.focus(); } else { const w = selectedLineWire(); if (w) lineImpedance.open(w); } });
  view.svg.addEventListener('eev-tool', syncPropbar);
  view.svg.addEventListener('dblclick', () => {
    if (selectedKeys.length !== 1) return;
    const k = instanceKeyAt(selectedKeys[0]), fn = scriptFnAt(selectedKeys[0]);
    if (k) openSub(k); else if (fn) openScriptFunction(fn);
  });
  $('#language').addEventListener('change', (e) => {
    lang = e.target.value; if (!lessonStart) store.set('eevl-language', lang); translateStatic(); syncLessonBar(); syncSepBases(true); syncRegionFlow(); syncPuIssues(); syncSimIcon(); shell.refreshLabels(); renderCompare(); refreshScenarios(); folderSearch?.refreshLabels(); libraryPanel?.refreshLabels(); folder.refreshLabels(); wsPanel.refreshLabels(); buildPalette(); view.refresh(); probeLayer.redraw(); modelPanel.refreshLabels(); showSimFields(); syncLock(); simulationSummary?.refresh(); showScript(); subPanel.refreshLabels(); renderCrumb(); textEditor?.setLabel(tr('text.label')); refreshTextState();
  });
  const on = (id, fn) => $(id).addEventListener('click', fn);
  on('#tool-select', () => view.setTool('select'));
  addEventListener('resize', placeSimDialog);
  dragWindow($('#sim-dialog'), '.ce-win-head', (p) => { simWinPos = p; });
  on('#pause-sim', togglePause); on('#sim-config', openSimDialog); on('#sim-close', () => $('#sim-dialog').close()); on('#sim-done', () => $('#sim-dialog').close());
  $('#sim-config').addEventListener('contextmenu', (e) => { e.preventDefault(); openSimDialog(); });
  on('#tool-wire', () => view.setTool('wire')); on('#tool-erase', () => view.setTool('erase'));
  on('#act-new', newModelAction); on('#act-save-file', saveModelFile); on('#act-open-file', () => $('#file-input').click()); on('#menu-open-link', () => openLinkDialog.show()); on('#menu-tested', recordTested); on('#menu-work', editWork); on('#menu-share-link', () => shareLinkDialog.show());
  on('#text-generate', generateText); on('#text-apply', applyText); on('#text-save', saveText);
  on('#run-sim', runSimulation); on('#stop-sim', stopSimulation);
  $('#file-input').addEventListener('change', async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) { say(tr('file.error', {name: f.name, message: tr('file.tooBig', {mb: MAX_FILE_BYTES / 1048576})})); return; }
    openModelText(await f.text(), f.name);
  });
  // EEVL Desktop (desktop/): a model or library the system asked to open (file association), read by the host, opened as Open does.
  if (typeof globalThis.eevlDesktop?.launchFiles === 'function') globalThis.eevlDesktop.launchFiles().then((files) => {
    for (const f of files) {
      if (f.error === 'too-big' || (!f.error && f.size > MAX_FILE_BYTES)) say(tr('file.error', {name: f.name, message: tr('file.tooBig', {mb: MAX_FILE_BYTES / 1048576})}));
      else if (f.error) say(tr('file.error', {name: f.name, message: {missing: 'not found', denied: 'permission denied'}[f.error] ?? 'could not be read'}));
      else openModelText(f.text, f.name);
    }
  }).catch(() => {});
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); runSimulation(); return; }   // as in EEVL Scripts
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); saveModelFile(e.shiftKey); }
    else if (k === 'o' && !e.shiftKey) { e.preventDefault(); $('#file-input').click(); }
    else if (k === 'enter') { e.preventDefault(); runSimulation(); }
  });
  if (new URLSearchParams(location.search).get('test') === '1') {
    window.__fastSimTest = {get scopes() { return scopes; }, get scopeData() { return scopeData; }, get recorded() { return recorded; }, scnResults, clearSimulationResults, get commandsOn() { return commandsOn(); }, get liveOn() { return !!liveRun; }, getScript: () => codeEditor.getText(), setScript: (text) => { codeEditor.setText(text); keepScript(); syncScriptRun(); }, reader: {get code() { return readerCode; }, get rows() { return readerRows; }, get figs() { return readerFigs; }, get busy() { return !!readerWorker; }}, libraries, get libraryPanel() { return libraryPanel; }, addToLibrary, projectTabs, invalidateSimulationResults, folder, wsPanel, plotSignals, openScriptFunction, mobile, doc, stack, view, registry, shell, figures, buildModel, openModelText, openExample, addReaderProbe: (ref) => { const [componentId, portId] = ref.split("."); toggleProbeAt(netOfHit({kind: "port", componentId, portId}).id, pinProbe({componentId, portId})); }, toggleOwnLock, openScenario, scenarioActions, scenarioState, get savedRuns() { return savedRuns; }, copyLocked, restoreLocked, get lock() { return lock; }, runSimulation, loadModel, tr, get model() { return model; }, get path() { return path; }, ctxModel, openSub, goToDepth, createSubmodel, submodelFromSelection, renameSub, deleteSub, subPanel, modelPanel, codeEditor, get textEditor() { return textEditor; }, generateText, modelEvlmText, applyText, printEvlmModel, createEvlmDocument, reportLayout, get evlmDoc() { return evlmDoc; }};
  }
  // EEVL Desktop's AI chat (D8, desktop/src/chat): the open model as .evlm text, read, and replaced as one step of the
  // undo (Ctrl+Z takes it back), only when the person approved it in the panel. Only in the desktop; the web page has none.
  if (globalThis.eevlDesktop?.host === 'electron') window.eevlFastSim = Object.freeze({
    version: 1,
    // `revision`: which model this is (its tab), how many changes it has had (every edit, undo, redo and setting counts)
    // and how many models were loaded into the page; the same text after an edit and its undo, or another model with
    // the same text, is another revision.
    getModelText() {
      if (path.length) return {ok: false, message: tr('text.inSubmodel')};
      const text = modelEvlmText({withDraft: false});
      return text === null ? {ok: false, message: tr('text.staleDiagram')} : {ok: true, text, revision: modelRevision()};
    },
    // `base` and `revision`: the text and the revision the person reviewed the differences against. If the model is not
    // that one any more (an edit, even one undone, another model opened), nothing changes ({code: 'changed'}). A draft
    // not applied in the Text tab is never replaced.
    applyModelText(text, {base = null, revision = null} = {}) {
      if (typeof text !== 'string' || !text.trim() || text.length > 524288) return {ok: false, message: 'invalid text'};
      if (lock) return {ok: false, message: tr('lock.refusedLong')};
      if (path.length) return {ok: false, message: tr('text.inSubmodel')};
      if (textDirty) return {ok: false, code: 'draft', message: tr('text.draftPending')};
      if ((revision !== null && revision !== modelRevision()) || (base !== null && modelEvlmText({withDraft: false}) !== base)) return {ok: false, code: 'changed', message: tr('text.changedSinceReview')};
      return applyTextStrict(text);
    },
  });
  window.__presenterHost = createMirrorPresenter({button: $('#presenter-btn'), announce: say});
  exampleLinks = createExampleLinks({anchor: $('#examples-btn'), className: 'ce-btn ce-icon-btn', tr, notify: key => say(tr(key))});
  document.documentElement.dataset.loadingPhase = 'model';
  const linkedExample = requestedExample(location.href, EXAMPLES);
  if (lessonStart) setupLessonStart();
  else if (linkedExample) await openExample(linkedExample); else await openPageLink();
  mountTourInvite();
  document.documentElement.dataset.ready = '1';
}
boot().catch((e) => { document.documentElement.dataset.error = String(e?.message ?? e); console.error(e); });
