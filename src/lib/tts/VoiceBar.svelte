<script lang="ts">
  import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
  import { VOICES } from './supertonic';
  import {
    cancelDownload, checkModel, downloadModel, hasSystemVoice, model, MODEL_MB, modelBase, DEFAULT_MODEL_URL, narr, pause, removeModel,
    resume, settingsChanged, skip, start, stop, systemVoices, voiceCfg, type Position
  } from './voice.svelte';

  /** Barra de leitura em voz alta do leitor de PDF (etapa 5, fase 7). */
  let { owner, doc, at, hint, onclose }: { owner: string; doc: PDFDocumentProxy | null; at: () => Position; hint: string; onclose: () => void } = $props();

  let cfgOpen = $state(false);
  let sysList = $state<{ pt: SpeechSynthesisVoice[]; en: SpeechSynthesisVoice[] }>({ pt: [], en: [] });

  const mine = $derived(narr.owner === owner);
  const playing = $derived(mine && narr.playing);
  const neural = $derived(voiceCfg.engine === 'neural');
  const needModel = $derived(neural && (model.state === 'missing' || model.state === 'downloading' || model.state === 'error' || model.state === 'unknown'));
  const pct = $derived(model.total ? Math.round((model.loaded / model.total) * 100) : 0);
  const mirror = $derived(modelBase() !== DEFAULT_MODEL_URL);

  $effect(() => {
    void checkModel();
  });
  $effect(() => {
    if (!hasSystemVoice()) return;
    const load = () => (sysList = { pt: systemVoices('pt'), en: systemVoices('en') });
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  });

  function play() {
    if (playing && narr.paused) return resume();
    if (playing) return pause();
    if (!doc) return;
    void start({ owner, doc, at: at() });
  }
  function change(restart = false) {
    settingsChanged();
    if (restart && playing && narr.cur && doc) void start({ owner, doc, at: { page: narr.cur.page, index: narr.cur.index } });
  }
  function useSystem() {
    voiceCfg.engine = 'system';
    change();
  }
  const voiceName = (v: string) => `${v[0] === 'F' ? 'Feminina' : 'Masculina'} ${v.slice(1)}`;
</script>

<div class="vb" role="region" aria-label="Leitura em voz alta">
  <div class="row">
    <button class="btn pri" type="button" disabled={!doc || (neural && (needModel || model.state === 'loading'))} onclick={play}>
      {playing ? (narr.paused ? '▶ Continuar' : '⏸ Pausar') : '▶ Ler em voz alta'}
    </button>
    <button class="btn ic" type="button" aria-label="Frase anterior" title="Frase anterior" disabled={!playing || !narr.cur} onclick={() => skip(-1)}>⏮</button>
    <button class="btn ic" type="button" aria-label="Próxima frase" title="Próxima frase" disabled={!playing || !narr.cur} onclick={() => skip(1)}>⏭</button>
    <button class="btn ic" type="button" aria-label="Parar" title="Parar" disabled={!playing} onclick={stop}>⏹</button>
    <span class="cap" aria-live="polite">
      {#if mine && narr.error}<span class="err">{narr.error}</span>
      {:else if neural && model.state === 'loading'}<span class="muted">Carregando o modelo de voz…</span>
      {:else if playing && narr.waiting && !narr.cur}<span class="muted">Preparando a voz…</span>
      {:else if playing && narr.cur}<span class="muted">p. {narr.cur.page} ·</span> {narr.cur.text}{#if narr.waiting}<span class="muted"> (gerando…)</span>{/if}
      {:else}<span class="muted">Começa {hint}.</span>{/if}
    </span>
    <button class="btn" type="button" aria-expanded={cfgOpen} onclick={() => (cfgOpen = !cfgOpen)}>Voz…</button>
    <button class="btn ic" type="button" aria-label="Fechar a leitura em voz alta" onclick={() => { if (mine) stop(); onclose(); }}>✕</button>
  </div>

  {#if needModel}
    <div class="box">
      {#if model.state === 'downloading'}
        <div class="row">
          <progress max="100" value={pct} aria-label="Baixando o modelo de voz"></progress>
          <span class="muted">{pct}% de ~{MODEL_MB} MB</span>
          <button class="btn" type="button" onclick={cancelDownload}>Cancelar</button>
        </div>
      {:else}
        <p>A voz neural (Supertonic 3, em português e inglês) roda neste dispositivo, sem enviar o texto para fora. Ela precisa baixar o modelo uma vez: cerca de {MODEL_MB} MB{mirror ? ', do espelho do servidor' : ', do Hugging Face'}.</p>
        {#if model.error}<p class="err" role="alert">{model.error}</p>{/if}
        <div class="row">
          <button class="btn pri" type="button" onclick={downloadModel}>Baixar o modelo</button>
          {#if hasSystemVoice()}<button class="btn" type="button" onclick={useSystem}>Usar a voz do sistema</button>{/if}
        </div>
        <p class="muted small">Modelo da Supertone sob a licença Open RAIL-M (uso pessoal permitido; não use para imitar a voz de alguém).</p>
      {/if}
    </div>
  {:else if neural && model.state === 'error'}
    <p class="err box" role="alert">{model.error}</p>
  {/if}

  {#if cfgOpen}
    <div class="box cfg">
      <fieldset>
        <legend>Motor</legend>
        <label><input type="radio" name="vb-eng-{owner}" value="neural" bind:group={voiceCfg.engine} onchange={() => change()} /> Voz neural (neste dispositivo)</label>
        <label class:off={!hasSystemVoice()}><input type="radio" name="vb-eng-{owner}" value="system" disabled={!hasSystemVoice()} bind:group={voiceCfg.engine} onchange={() => change()} /> Voz do sistema{hasSystemVoice() ? '' : ' (indisponível aqui)'}</label>
      </fieldset>
      {#if neural}
        <label>Voz
          <select class="btn" bind:value={voiceCfg.voice} onchange={() => change(true)}>
            {#each VOICES as v (v)}<option value={v}>{voiceName(v)}</option>{/each}
          </select>
        </label>
        <label title="Mais passos deixam a voz mais limpa, mas demoram mais para gerar">Qualidade
          <select class="btn" bind:value={voiceCfg.steps} onchange={() => change()}>
            <option value={4}>Rápida</option>
            <option value={8}>Padrão</option>
            <option value={12}>Melhor</option>
          </select>
        </label>
      {:else}
        <label>Voz em português
          <select class="btn" bind:value={voiceCfg.sysPt} onchange={() => change(true)}>
            <option value="">Padrão do sistema</option>
            {#each sysList.pt as v (v.voiceURI)}<option value={v.voiceURI}>{v.name}</option>{/each}
          </select>
        </label>
        <label>Voz em inglês
          <select class="btn" bind:value={voiceCfg.sysEn} onchange={() => change(true)}>
            <option value="">Padrão do sistema</option>
            {#each sysList.en as v (v.voiceURI)}<option value={v.voiceURI}>{v.name}</option>{/each}
          </select>
        </label>
      {/if}
      <label>Velocidade <input type="range" min="0.7" max="1.6" step="0.05" bind:value={voiceCfg.speed} onchange={() => change()} /> <span class="muted">{voiceCfg.speed.toFixed(2).replace('.', ',')}×</span></label>
      <label>Idioma
        <select class="btn" bind:value={voiceCfg.lang} onchange={() => change(true)}>
          <option value="auto">Automático (por frase)</option>
          <option value="pt">Português</option>
          <option value="en">Inglês</option>
        </select>
      </label>
      <label class="chk"><input type="checkbox" bind:checked={voiceCfg.follow} onchange={() => change()} /> Acompanhar a leitura no PDF</label>
      {#if neural && (model.state === 'stored' || model.state === 'ready')}
        <p class="muted small">
          Modelo guardado neste dispositivo (~{MODEL_MB} MB){model.provider ? ` · rodando com ${model.provider === 'webgpu' ? 'WebGPU' : 'WebAssembly'}` : ''}.
          <button class="linkbtn" type="button" onclick={removeModel}>Remover do dispositivo</button>
        </p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .vb { display: flex; flex-direction: column; gap: 6px; padding: 6px 8px; background: var(--panel); border-bottom: 1px solid var(--line); font-size: 13px; }
  .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .cap { flex: 1; min-width: 160px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.35; }
  .box { margin: 0; padding: 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-2); display: flex; flex-direction: column; gap: 6px; }
  .box p { margin: 0; }
  .cfg { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); align-items: center; gap: 8px 14px; }
  .cfg label { display: flex; align-items: center; gap: 6px; }
  .cfg fieldset { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 2px; grid-column: 1 / -1; }
  .cfg legend { font-weight: 600; padding: 0; margin-bottom: 2px; }
  .cfg .small { grid-column: 1 / -1; }
  .off { opacity: 0.55; }
  .small { font-size: 12px; }
  .err { color: var(--warn); }
  progress { flex: 1; min-width: 120px; }
  input[type='range'] { flex: 1; min-width: 80px; }
</style>
