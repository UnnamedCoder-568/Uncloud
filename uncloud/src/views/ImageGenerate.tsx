import { open } from '@tauri-apps/plugin-dialog';
import AutoGrowTextarea from "../components/AutoGrowTextarea";
import { useDismiss } from '../lib/useDismiss';
import ActivityOrb from '../components/ActivityOrb';
import ImageNavigation from '../components/ImageNavigation';
import ImagePreview from '../components/ImagePreview';
import { usePaneVisible } from '../components/Panes';
import AutoImageEnhancement, { useAutoImageEnhancement } from '../components/AutoImageEnhancement';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Shuffle, SlidersHorizontal, Sparkles, Square, UserRound, UserRoundPlus } from 'lucide-react';
import { getLibrary, generateImage, editImage, getImageJob, fetchImageBlobUrl,
         listCharacters, saveCharacter, stopImage, saveImageDefaults } from '../lib/sidecar';
import Dictate from '../components/Dictate';
import SaveActions from '../components/SaveActions';
import AddFromDisk from '../components/AddFromDisk';
import { libraryChanged, useLibraryVersion } from '../lib/library-changed';
import { onWake, remember, remembered } from '../lib/awake';
import type { LocalModel, ImageJob, Character } from '../lib/sidecar';
import { onCharacterListChange } from '../lib/characters-changed';
import { isNarrow } from '../lib/platform';

// Models that carry their own settings win: a distilled checkpoint run at the
// 25-step default is a minute of work for a picture it makes in four.
function defaultsFor(model: LocalModel | null | undefined) {
  return {
    steps: model?.defaults?.steps ?? 25,
    guidance: model?.defaults?.guidance ?? 3.5,
    width: model?.defaults?.width ?? 1024,
    height: model?.defaults?.height ?? 768,
  };
}

// Engines with a generation path behind them. The rest are listed so it's clear
// they were found, rather than hidden as though they were never there.
const USABLE = new Set(['mflux', 'diffusers', 'flux2-profile', 'gguf-diffusion']);

// What to call an engine in the picker. "gguf-diffusion" is the engine's own
// name for a lone transformer completed from a pipeline already on the disk;
// what matters to the person choosing is that it was put together, not how.
const ENGINE_LABEL: Record<string, string> = { 'gguf-diffusion': 'assembled' };

//: Where the ids of the last press are kept. A phone browser discards a
//  background tab and reloads it on return; the render carries on regardless,
//  and this is what lets the page find it again.
const REMEMBERED = 'uncloud.image.jobs';

export default function ImageGenerate({ onEdit }: { onEdit?: () => void }) {
  const visible = usePaneVisible();
  const [autoEnhance] = useAutoImageEnhancement();
  const [hasEditors, setHasEditors] = useState(false);
  const [models, setModels] = useState<LocalModel[]>([]);
  const libraryVersion = useLibraryVersion();
  const [model, setModel] = useState<LocalModel | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useDismiss(pickerOpen, () => setPickerOpen(false));
  // Open beside the canvas on a desktop. On a phone it would take two thirds
  // of the width, so there it starts closed and opens over the canvas instead.
  const [optionsOpen, setOptionsOpen] = useState(() => !isNarrow());
  const [defaultsError, setDefaultsError] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [loraPath, setLoraPath] = useState('');
  const [loraScale, setLoraScale] = useState(1);
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [steps, setSteps] = useState(8);
  const [guidance, setGuidance] = useState(1.0);
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(768);
  const [aspect, setAspect] = useState('4:3');
  const [seed, setSeed] = useState('');
  //: How many images one press makes. Remembered: people who want four
  //  options want four every time.
  const [count, setCount] = useState(() => {
    try { return Math.min(8, Math.max(1, Number(localStorage.getItem('uncloud.image.count')) || 1)); }
    catch { return 1; }
  });
  useEffect(() => {
    try { localStorage.setItem('uncloud.image.count', String(count)); } catch { /* storage refused */ }
  }, [count]);
  //: Every job the last press started, and the pictures that have finished.
  const [batch, setBatch] = useState<ImageJob[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  //: The image shown large. In a batch, none until one is chosen from the grid.
  const [focus, setFocus] = useState<string | null>(null);
  //: Between pressing Stop and the render noticing. A diffusion step cannot be
  //  interrupted halfway, so on a slow model there are a few seconds where
  //  nothing has changed yet and the button must not look ignored.
  const [stopping, setStopping] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const job = batch.find((j) => j.id === focus) ?? (batch.length === 1 ? batch[0] : null);
  const imageUrl = job ? urls[job.id] ?? null : null;
  const imageIndex = batch.findIndex(j => j.id === job?.id);
  const previousImage = batch.slice(0, imageIndex).findLast(j => urls[j.id]);
  const nextImage = batch.slice(imageIndex + 1).find(j => urls[j.id]);
  const navigation = batch.length > 1 ? {
    index: imageIndex, total: batch.length,
    previous: previousImage ? () => setFocus(previousImage.id) : undefined,
    next: nextImage ? () => setFocus(nextImage.id) : undefined,
    all: () => setFocus(null),
  } : undefined;

  const inlineBatchOpen = visible && batch.length > 1 && !!imageUrl;
  useEffect(() => {
    if (!inlineBatchOpen) return;
    const dismiss = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest('.image-viewer-backdrop')) return;
      // Keep the preview and its controls usable. Background clicks return
      // to the batch grid, including the space around a fitted image.
      const control = target.closest('button, a, input, select, textarea');
      if (control && resultRef.current?.contains(control)) return;
      setFocus(null);
    };
    document.addEventListener('click', dismiss, true);
    return () => document.removeEventListener('click', dismiss, true);
  }, [inlineBatchOpen]);

  //: The subject to keep consistent across generations. Creating a character
  //  was already possible; using one was not, which made the feature a filing
  //  cabinet rather than a tool.
  const [characters, setCharacters] = useState<Character[]>([]);
  const [characterSlug, setCharacterSlug] = useState('');
  const character = characters.find((c) => c.slug === characterSlug) ?? null;

  useEffect(() => {
    getLibrary().then((list) => {
      // Not-ready models stay in the list, disabled: the picker shows their
      // note, which says what is missing. Filtering them out leaves someone
      // hunting for a model the app can see and they cannot.
      setHasEditors(list.some((m) => m.category === 'image' && m.capabilities.includes('edit')));
      const images = list
        .filter((m) => m.category === 'image' && m.capabilities.includes('text2img'))
        .sort((a, b) => Number(b.ready) - Number(a.ready));
      setModels(images);
      setModel((prev) => {
        const next = images.find((m) => m.path === prev?.path) ?? images.find((m) => m.ready && USABLE.has(m.engine)) ?? null;
        const d = defaultsFor(next);
        setSteps(d.steps);
        setGuidance(d.guidance);
        setWidth(d.width); setHeight(d.height); setAspect(d.width === 1024 && d.height === 768 ? '4:3' : 'custom');
        return next;
      });
    });
  }, [libraryVersion]);

  // Read through refs by the loop below, which is built once and lives for as
  // long as the view: an interval rebuilt on every progress tick is an
  // interval that never actually elapses.
  const batchRef = useRef(batch);
  const urlsRef = useRef(urls);
  useEffect(() => { batchRef.current = batch; }, [batch]);
  useEffect(() => { urlsRef.current = urls; }, [urls]);

  useEffect(() => {
    let stopped = false;

    const sync = async () => {
      if (stopped) return;
      const pending = batchRef.current.filter((j) => !j.done);
      if (pending.length) {
        const updated = await Promise.all(pending.map((j) => getImageJob(j.id).catch(() => j)));
        const byId = new Map(updated.map((j) => [j.id, j]));
        if (!stopped) setBatch((current) => current.map((j) => byId.get(j.id) ?? j));
      }
      // Any finished picture not collected yet — tried again on every pass
      // rather than only in the tick where the job turned done. On a phone
      // that one fetch is often the request the browser cancelled on its way
      // into the background, and the picture then never appeared at all.
      for (const j of batchRef.current) {
        if (stopped) return;
        if (j.done && j.status === 'done' && !urlsRef.current[j.id]) {
          const url = await fetchImageBlobUrl(j.id).catch(() => null);
          if (url && !stopped) setUrls((m) => (m[j.id] ? m : { ...m, [j.id]: url }));
        }
      }
    };

    const t = setInterval(() => { void sync(); }, 800);
    // Back from a background tab: catch up now rather than at the next tick,
    // which on a phone may be a tick that has not run since you left.
    const wake = onWake(() => { void sync(); });
    return () => { stopped = true; clearInterval(t); wake(); };
  }, []);

  // The render this view started before the browser put the page away. The
  // engine kept going; this is how the page finds its way back to it.
  useEffect(() => {
    const ids = remembered(REMEMBERED);
    if (!ids.length) return;
    let dead = false;
    // Bounded: a batch is at most eight, and a stored list longer than that is
    // something corrupted rather than work worth chasing.
    void Promise.all(ids.slice(0, 8).map((id) => getImageJob(id).catch(() => null)))
      .then((found) => {
        const jobs = found.filter((j): j is ImageJob => !!j);
        if (dead || !jobs.length) return;
        setBatch(jobs);
        setFocus(jobs.length === 1 ? jobs[0].id : null);
      });
    return () => { dead = true; };
  }, []);

  /** Forget one image — it was discarded, file and all. */
  function forget(id: string) {
    setUrls((m) => {
      if (m[id]) URL.revokeObjectURL(m[id]);
      const next = { ...m };
      delete next[id];
      return next;
    });
    setBatch((b) => {
      const left = b.filter((j) => j.id !== id);
      remember(REMEMBERED, left.map((j) => j.id));
      return left;
    });
    setFocus(null);
  }

  function selectModel(m: LocalModel) {
    setModel(m);
    setLoraPath('');
    setPickerOpen(false);
    const d = defaultsFor(m);
    setSteps(d.steps);
    setGuidance(d.guidance);
    setWidth(d.width); setHeight(d.height); setAspect(d.width === 1024 && d.height === 768 ? '4:3' : 'custom');
  }

  const loadCharacters = useCallback(
    () => listCharacters().then(setCharacters).catch(() => undefined), []);
  useEffect(() => {
    loadCharacters();
    // Saved in the Characters tab, chosen here. Without this the picker only
    // caught up after a restart, which made the feature look broken to anyone
    // who used it in the obvious order.
    return onCharacterListChange(loadCharacters);
  }, [loadCharacters]);

  // Identity carries far more strongly from a reference image than from a
  // description, but only a model that can edit from a reference can use one.
  const canUseReference =
    !!character?.has_reference && !!model?.capabilities.includes('edit');

  function begin(started: ImageJob) {
    Object.values(urls).forEach((u) => URL.revokeObjectURL(u));
    setUrls({});
    setStopping(false);
    const jobs = started.batch?.length ? started.batch : [started];
    setBatch(jobs);
    setFocus(jobs.length === 1 ? jobs[0].id : null);
    remember(REMEMBERED, jobs.map((j) => j.id));
  }

  async function generate() {
    if (!model || !prompt.trim() || running) return;
    setStarting(true); setStartError('');
    try {

    // A character's description goes into the prompt either way; the reference
    // image is what actually holds the likeness, so use it when we can.
    const described = character?.description
      ? `${character.description.trim()}. ${prompt.trim()}`
      : prompt.trim();

    if (canUseReference && character?.reference_path) {
      begin(await editImage(model.path, described, character.reference_path,
                            model.catalog_id, {
        steps, guidance, width, height, count, auto_enhance: autoEnhance,
        seed: seed.trim() ? Number(seed.trim()) : undefined,
      }));
      return;
    }

    const newJob = await generateImage(model.path, model.engine, described, model.catalog_id, {
      negative_prompt: negativePrompt.trim() || undefined,
      steps, guidance, width, height, count, auto_enhance: autoEnhance,
      seed: seed.trim() ? Number(seed.trim()) : undefined,
      // Set for MLX checkpoints found on disk; catalog models leave these
      // unset and the engine falls back to the catalog's own entry point.
      mflux_cli: model.mflux_cli ?? undefined,
      mflux_base: model.mflux_base ?? undefined,
      lora_paths: loraPath ? [...(model.lora_paths ?? []), loraPath] : model.lora_paths,
      lora_scales: loraPath ? [...(model.lora_paths ?? []).map((_, i) => model.lora_scales?.[i] ?? 1), loraScale] : model.lora_scales,
    });
    begin(newJob);
    } catch (error) {
      setStartError(String(error));
    } finally {
      setStarting(false);
    }
  }

  const running = starting || batch.some((j) => !j.done);
  //: The one rendering now, for the progress line.
  const current = batch.find((j) => j.status === 'running') ?? batch.find((j) => !j.done) ?? null;

  async function stopBatch() {
    setStopping(true);
    setStartError('');
    const pending = batch.filter(j => !j.done);
    const results = await Promise.allSettled(pending.map(j => stopImage(j.id)));
    if (results.some(result => result.status === 'rejected')) {
      setStartError('Could not stop every image. Use Stop to retry.');
      setStopping(false);
    }
  }

  /** Promote the picture on screen into a reusable subject.
   *
   *  This is the other half of the loop: generate someone you like, keep them,
   *  and every later generation can be of the same person. Without it a
   *  character could only ever be a photograph you already had. */
  const [savingCharacter, setSavingCharacter] = useState(false);
  async function keepAsCharacter(existing: Character | null) {
    const path = job?.output_path;
    if (!path) return;
    const name = existing?.name
      ?? window.prompt('Name this character')?.trim();
    if (!name) return;
    setSavingCharacter(true);
    try {
      const saved = await saveCharacter({
        name,
        description: existing?.description ?? '',
        tags: existing?.tags ?? [],
        reference_path: path,
        slug: existing?.slug ?? null,
      });
      await loadCharacters();
      setCharacterSlug(saved.slug);
    } finally {
      setSavingCharacter(false);
    }
  }

  return (
    <div className="h-full flex">
      <div className="flex-1 flex flex-col min-w-0">
        {hasEditors && !model && (
          <div className="px-5 py-2 text-xs text-[var(--text-dim)]">
            A reference-image model is installed.{' '}
            <button className="underline" onClick={onEdit}>Open Edit to use it with a photo.</button>
          </div>
        )}
        <header ref={pickerRef} className="h-14 shrink-0 border-b border-[var(--border-soft)] flex items-center px-5 relative">
          <button
            className="flex items-center gap-2 text-sm px-3 py-1.5 rounded-lg hover:bg-[var(--bg-raised)] transition"
            onClick={() => setPickerOpen((v) => !v)}
          >
            {model ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>{model.name}</span>
              </>
            ) : (
              <span className="text-[var(--text-faint)]">No text-to-image model selected</span>
            )}
            <ChevronDown size={14} className="text-[var(--text-faint)]" />
          </button>

          {pickerOpen && (
            <div className="absolute top-14 left-5 w-96 max-w-[calc(100vw-2.5rem)] card p-1.5 z-10 shadow-2xl max-h-80 overflow-y-auto">
              {models.length === 0 && (
                <div className="text-xs text-[var(--text-faint)] px-3 py-4 text-center">
                  No text-to-image models found. Reference-image models such as Kontext are in Edit.
                  Download a generation model from Models, or add one you already have.
                </div>
              )}
              {models.map((m) => {
                const usable = USABLE.has(m.engine) && m.ready;
                return (
                  <button
                    key={m.id}
                    onClick={() => usable && selectModel(m)}
                    disabled={!usable}
                    title={m.note || undefined}
                    className={`w-full text-left px-3 py-2 rounded-lg transition ${
                      usable ? 'hover:bg-[var(--bg-inset)]' : 'opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm truncate">{m.name}</span>
                      <span className="text-[10px] font-mono text-[var(--text-faint)] uppercase shrink-0">
                        {usable ? ENGINE_LABEL[m.engine] ?? m.engine : 'unsupported'}
                      </span>
                    </span>
                    {(!usable || m.engine === 'gguf-diffusion') && m.note && (
                      <span className={`block text-[10px] mt-0.5 leading-snug ${
                        usable ? 'text-[var(--text-faint)]' : 'text-amber-400/70'
                      }`}>
                        {m.note}
                      </span>
                    )}
                  </button>
                );
              })}
              {/* Pinned: the list scrolls, and an option below the fold is one nobody finds. */}
              <div className="sticky -bottom-1.5 -mx-1.5 -mb-1.5 px-1.5 pb-1.5 bg-inherit border-t border-[var(--border-soft)] mt-1 pt-1">
                <AddFromDisk onOpen={() => setPickerOpen(false)} />
              </div>
            </div>
          )}

          <button
            onClick={() => setOptionsOpen((v) => !v)}
            title="Generation options"
            className={`ml-auto flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition ${
              optionsOpen ? 'bg-[var(--bg-raised)] text-white' : 'text-[var(--text-faint)] hover:text-[var(--text-dim)] hover:bg-[var(--bg-raised)]/50'
            }`}
          >
            <SlidersHorizontal size={13} /> Options
          </button>
        </header>

        {starting && <p role="status" className="px-5 py-2 text-xs text-[var(--text-dim)]">Preparing image…</p>}
        {startError && <p role="alert" className="px-5 py-2 text-xs text-rose-400">{startError}</p>}

        <div className="image-generation-canvas flex-1 min-h-0 flex items-center justify-center p-6 overflow-hidden">
          {batch.length > 1 && !focus ? (
            <div className="w-full h-full overflow-y-auto">
              <div className={`grid gap-3 ${batch.length <= 4 ? 'grid-cols-2' : 'grid-cols-4 max-lg:grid-cols-3'} max-md:grid-cols-2`}>
                {batch.map((j) => (
                  <button key={j.id} onClick={() => urls[j.id] && setFocus(j.id)}
                          disabled={!urls[j.id]}
                          className="relative aspect-square rounded-xl border border-[var(--border)] bg-[var(--bg-inset)] overflow-hidden flex items-center justify-center">
                    {urls[j.id] ? (
                      <img src={urls[j.id]} alt={j.label ?? prompt} className="w-full h-full object-cover" />
                    ) : j.status === 'cancelled' ? (
                      <span className="text-xs text-[var(--text-faint)]">Stopped</span>
                    ) : j.status === 'error' ? (
                      <span className="text-[11px] text-rose-400 px-3 text-center">{j.error}</span>
                    ) : (
                      <span className="flex flex-col items-center gap-2 text-[11px] text-[var(--text-faint)]">
                        {j.status === 'running' && <ActivityOrb state="working" size={20} label="Working…" />}
                        {j.status === 'running'
                          ? (j.original_path ? j.phase : j.total_steps ? `Step ${j.step}/${j.total_steps}` : j.phase || 'Starting…')
                          : 'Waiting its turn'}
                      </span>
                    )}
                    <span className="absolute left-2 top-2 text-[10px] px-1.5 py-0.5 rounded-md bg-black/50 text-white/80 tabular-nums">
                      {j.label}
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-[var(--text-faint)] text-center">
                {running
                  ? `Making ${batch.length} images, one after another. Choose one to save it or keep it as a character.`
                  : 'Choose an image to save it or keep it as a character.'}
              </p>
            </div>
          ) : imageUrl ? (
            <div className="image-generation-result" ref={resultRef}>
              {navigation && <ImageNavigation {...navigation} />}
              <ImagePreview
                src={imageUrl}
                navigation={navigation}
                buttonClassName="image-generation-preview"
                alt={prompt}
                name={job?.output_path?.split(/[\\/]/).pop()}
                sourcePath={job?.output_path ?? undefined}
                job={job ?? undefined}
                className="rounded-xl border border-[var(--border)]"
              />
              <div className="image-generation-actions">
                <button
                  onClick={() => keepAsCharacter(null)}
                  disabled={savingCharacter || !job?.output_path}
                  className="text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text-dim)] hover:text-white hover:bg-[var(--bg-raised)] transition disabled:opacity-40"
                >
                  <UserRoundPlus size={13} className="inline mr-1.5 -mt-0.5" />
                  Save as character
                </button>
                {character && (
                  <button
                    onClick={() => keepAsCharacter(character)}
                    disabled={savingCharacter}
                    className="text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] text-[var(--text-dim)] hover:text-white hover:bg-[var(--bg-raised)] transition disabled:opacity-40"
                    title={`Replace ${character.name}'s reference with this picture`}
                  >
                    Use as {character.name}'s reference
                  </button>
                )}
              </div>
              <SaveActions
                path={job?.output_path ?? null}
                onDiscarded={() => job && forget(job.id)}
              />
              {job?.enhancement_error && <p role="status" className="text-xs text-[var(--text-dim)] max-w-md text-center">{job.enhancement_error}</p>}
            </div>
          ) : running && current ? (
            <div className="relative w-full max-w-2xl min-h-80 rounded-2xl overflow-hidden flex flex-col items-center justify-center gap-3 bg-black/40 text-[var(--text-dim)] p-8">
              <ActivityOrb state="shaping" size={64} label="Generating image…" />
              <span className="text-sm">
                {current.original_path || ['Loading model', 'Reading prompt', 'Decoding image', 'Saving image'].includes(current.phase ?? '')
                  ? `${current.phase}…`
                  : current.total_steps ? `Generating — step ${current.step}/${current.total_steps}` : 'Generating…'}
                {current.elapsed_seconds != null ? ` · ${Math.round(current.elapsed_seconds)}s` : ''}
              </span>
              {model?.engine === 'mflux' && !current.original_path && !['Decoding image', 'Saving image'].includes(current.phase ?? '') && (
                <span className="text-[11px] text-[var(--text-faint)]">
                  {current.step > 0
                    ? 'Model is loaded — rendering.'
                    : 'Loading the model into memory. It stays loaded, so the next generation with this model skips this.'}
                </span>
              )}
              {/* An assembled pipeline has two halves that do not fit in memory
                  together, so a new prompt means loading the encoder, then
                  swapping it for the image model. Saying "it stays loaded"
                  here would be a lie the timer immediately exposes. */}
              {model?.engine === 'flux2-profile' && !current.original_path && (
                <span className="text-[11px] text-[var(--text-faint)] max-w-sm text-center leading-relaxed">
                  {current.step > 0
                    ? 'Rendering.'
                    : 'Reading your prompt, then loading the image model — this pipeline is '
                      + 'too big to hold both at once, so a new prompt costs one swap. '
                      + 'Same prompt on a new seed skips straight to rendering.'}
                </span>
              )}
            </div>
          ) : job?.status === 'cancelled' ? (
            <div className="text-sm text-[var(--text-faint)]">Stopped.</div>
          ) : job?.status === 'error' ? (
            <div className="text-sm text-rose-400 max-w-md text-center">{job.error}</div>
          ) : (
            <div className="text-sm text-[var(--text-faint)]">Describe an image below to get started.</div>
          )}
        </div>

        <div className="p-4 border-t border-[var(--border-soft)]">
          <div className="max-w-2xl mx-auto flex flex-col gap-2">
            <div className="flex items-end gap-2 card px-3 py-2 focus-within:border-[#3a3a42]">
              <AutoGrowTextarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={model
                  ? 'A cabin in the woods at dusk, cinematic lighting…'
                  : 'Describe your image — install a model from Models to render it'}
                // Not disabled: a prompt is worth writing before the model that
                // will render it exists. Only the render button is gated.
                rows={2}
                className="flex-1 bg-transparent outline-none resize-none text-sm py-1 placeholder:text-[var(--text-faint)]"
              />
              <Dictate
                title="Dictate the prompt"
                onText={(t) => setPrompt((v) => (v ? v.trimEnd() + ' ' + t : t))}
                className="mb-0.5"
              />
              {current ? <button type="button" onClick={() => void stopBatch()} disabled={stopping}
                className="pill shrink-0" title="Stop remaining images">
                <Square size={13} /> {stopping ? 'Stopping…' : 'Stop'}
              </button> : <button
                onClick={generate}
                disabled={!model || !prompt.trim() || !!running}
                className="w-8 h-8 max-md:w-11 max-md:h-11 rounded-full btn-accent flex items-center justify-center disabled:opacity-30 transition shrink-0"
              >
                {running ? <ActivityOrb state="working" size={20} label="Working…" /> : <Sparkles size={14} />}
              </button>}
            </div>
            {/* Who this is of. Sits with the prompt because it is part of
                describing the picture, not a generation setting. */}
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[var(--text-faint)]">
                <UserRound size={13} />
                <select
                  value={characterSlug}
                  onChange={(e) => setCharacterSlug(e.target.value)}
                  className="bg-transparent outline-none text-xs text-[var(--text-dim)] cursor-pointer"
                >
                  <option value="">No character</option>
                  {characters.map((c) => (
                    <option key={c.slug} value={c.slug}>{c.name}</option>
                  ))}
                </select>
              </label>
              {character && (
                <span className="text-[11px] text-[var(--text-faint)]">
                  {canUseReference
                    ? 'Using their reference image — likeness carries.'
                    : character.has_reference
                      ? 'This model cannot generate from a reference, so only the description is used. The likeness will drift.'
                      : 'No reference image saved, so only the description is used. Generate one and keep it below.'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              <input
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
                placeholder="Negative prompt (optional)"
                className="flex-1 bg-transparent outline-none text-xs px-1 text-[var(--text-dim)] placeholder:text-[var(--text-faint)]"
              />
              <Dictate
                title="Dictate what to avoid"
                onText={(t) => setNegativePrompt((v) => (v ? v.trimEnd() + ' ' + t : t))}
              />
            </div>
          </div>
        </div>
      </div>

      {optionsOpen && (
        <div className="w-64 shrink-0 border-l border-[var(--border-soft)] p-4 overflow-y-auto flex flex-col gap-4
                        max-md:fixed max-md:inset-0 max-md:z-40 max-md:w-auto max-md:border-0
                        max-md:bg-[var(--bg)] max-md:pt-[calc(1rem+env(safe-area-inset-top))]
                        max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between">
            <h3 className="text-[10px] uppercase tracking-[0.18em] text-[var(--text-faint)]">Generation options</h3>
            <button onClick={() => setOptionsOpen(false)}
                    className="md:hidden min-h-11 px-4 rounded-lg bg-[var(--bg-raised)] text-sm">
              Done
            </button>
          </div>

          <AutoImageEnhancement disabled={running} />

          {model?.engine === 'mflux' && <div className="flex flex-col gap-2">
            <span className="text-xs text-[var(--text-dim)]">LoRA adapter</span>
            <button className="input text-left text-xs" disabled={running} onClick={async () => {
              const selected = await open({ multiple: false, filters: [{ name: 'LoRA weights', extensions: ['safetensors'] }] });
              if (typeof selected === 'string') setLoraPath(selected);
            }}>{loraPath ? loraPath.split(/[\\/]/).pop() : 'Choose a LoRA file…'}</button>
            <span className="text-[10px] text-[var(--text-faint)]">Choose an adapter trained for this image model. Text adapters use Models → Train.</span>
            {loraPath && <>
              <label className="text-xs flex flex-col gap-1">Adapter strength
                <input className="input" type="number" min="0" max="2" step="0.1" value={loraScale}
                  disabled={running} onChange={e => setLoraScale(Number(e.target.value))} />
              </label>
              <button className="pill text-xs" disabled={running} onClick={() => setLoraPath('')}>Remove adapter</button>
            </>}
          </div>}

          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-[var(--text-dim)]">Images</span>
            <div className="flex gap-1">
              {[1, 2, 4, 6, 8].map((n) => (
                <button key={n} onClick={() => setCount(n)}
                        className={`flex-1 text-xs py-1.5 rounded-lg tabular-nums transition ${
                          count === n ? 'bg-[var(--bg-raised)] text-white' : 'card text-[var(--text-faint)] hover:text-[var(--text-dim)]'}`}>
                  {n}
                </button>
              ))}
            </div>
            {count > 1 && (
              <span className="text-[10px] text-[var(--text-faint)] leading-snug">
                Made one after another on consecutive seeds{seed ? ` from ${seed}` : ''}, so each can be made again.
              </span>
            )}
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-[var(--text-dim)]">Steps</span>
            <input
              type="number" min={1} max={100} value={steps}
              onChange={(e) => setSteps(Math.max(1, Number(e.target.value) || 1))}
              className="card px-2.5 py-1.5 text-sm bg-transparent outline-none focus:border-[#3a3a42]"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-[var(--text-dim)]">Guidance</span>
            <input
              type="number" min={0} max={20} step={0.1} value={guidance}
              onChange={(e) => setGuidance(Number(e.target.value) || 0)}
              className="card px-2.5 py-1.5 text-sm bg-transparent outline-none focus:border-[#3a3a42]"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-[var(--text-dim)]">Image format</span>
            <select value={aspect} onChange={(e) => {
              setAspect(e.target.value);
              const sizes: Record<string, [number, number]> = {
                '4:3': [1024, 768], '3:4': [768, 1024], '1:1': [1024, 1024],
                '16:9': [1024, 576], '9:16': [576, 1024],
              };
              const size = sizes[e.target.value];
              if (size) { setWidth(size[0]); setHeight(size[1]); }
            }} className="card px-2.5 py-1.5 text-sm">
              <option value="4:3">4:3 — Landscape (default)</option>
              <option value="3:4">3:4 — Portrait</option>
              <option value="1:1">1:1 — Square</option>
              <option value="16:9">16:9 — Wide</option>
              <option value="9:16">9:16 — Tall</option>
              <option value="custom">Custom dimensions</option>
            </select>
          </label>
          {aspect !== 'custom' && <p className="text-xs">{width} × {height} pixels</p>}
          {aspect === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--text-dim)]">Width</span>
              <input
                type="number" min={256} max={2048} step={64} value={width}
                onChange={(e) => setWidth(Number(e.target.value) || 1024)}
                className="card px-2.5 py-1.5 text-sm bg-transparent outline-none focus:border-[#3a3a42]"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs text-[var(--text-dim)]">Height</span>
              <input
                type="number" min={256} max={2048} step={64} value={height}
                onChange={(e) => setHeight(Number(e.target.value) || 1024)}
                className="card px-2.5 py-1.5 text-sm bg-transparent outline-none focus:border-[#3a3a42]"
              />
            </label>
          </div>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-[var(--text-dim)]">Seed</span>
            <div className="flex gap-1.5">
              <input
                type="text" value={seed} placeholder="random"
                onChange={(e) => setSeed(e.target.value.replace(/[^0-9]/g, ''))}
                className="card flex-1 min-w-0 px-2.5 py-1.5 text-sm bg-transparent outline-none focus:border-[#3a3a42]"
              />
              <button
                title="Clear seed (random each time)"
                onClick={() => setSeed('')}
                className="card w-8 shrink-0 flex items-center justify-center hover:border-[#3a3a42] transition"
              >
                <Shuffle size={13} className="text-[var(--text-faint)]" />
              </button>
            </div>
          </label>

          {defaultsError && <p role="alert" className="text-xs text-rose-400">{defaultsError}</p>}
          {model && <p className="text-xs text-[var(--text-faint)]">{model.defaults_source}</p>}
          {model && <button className="text-xs text-left underline" onClick={async () => {
            try { setDefaultsError(''); await saveImageDefaults(model.path, { steps, guidance, width, height }); libraryChanged(); }
            catch (e) { setDefaultsError(String(e)); }
          }}>Save these settings as this model’s defaults</button>}
          {model?.defaults_source?.startsWith('Your saved') && <button className="text-xs text-left underline" onClick={async () => {
            try { setDefaultsError(''); await saveImageDefaults(model.path, {}); libraryChanged(); }
            catch (e) { setDefaultsError(String(e)); }
          }}>Restore model recommendations</button>}
          {model && (
            <button
              onClick={() => { const d = defaultsFor(model); setSteps(d.steps); setGuidance(d.guidance); setWidth(d.width); setHeight(d.height); setAspect(d.width === 1024 && d.height === 768 ? '4:3' : 'custom'); setSeed(''); }}
              className="text-xs text-[var(--text-faint)] hover:text-[var(--text-dim)] transition text-left"
            >
              Reset to defaults
            </button>
          )}
        </div>
      )}
    </div>
  );
}
