<script lang="ts">
  import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
  import { isDesktop } from '../core/google.svelte';
  import {
    cancelDownload, checkModel, defaultVoice, downloadModel, engineNow, hasSystemVoice, importModel, importModelDesktop, model, MODEL_MB, modelSource, narr, neuralOk, onlyLocalNow, pause, removeModel,
    resume, settingsChanged, skip, start, stop, systemVoices, voiceCfg, type Position
  } from './voice.svelte';
  import type { Adjust } from './skips.svelte';
  import { ONLINE_VOICE_WARNING, voiceOptionLabel } from './vozes';
  import { COMMERCIAL_NOTICE, PHONON_ATTRIBUTION, PHONON_NOTICE } from './licenca';
  import { ask } from '../ui/dialogs.svelte';

  /** Barra de leitura em voz alta do leitor de PDF (etapa 5, fase 7). */
  let { owner, doc, at, hint, onclose, adjust }: { owner: string; doc: PDFDocumentProxy | null; at: () => Position; hint: string; onclose: () => void; adjust?: Adjust } = $props();

  let cfgOpen = $state(false);
  let sysList = $state<{ pt: SpeechSynthesisVoice[]; en: SpeechSynthesisVoice[] }>({ pt: [], en: [] });

  const mine = $derived(narr.owner === owner);
  const playing = $derived(mine && narr.playing);
  /** Num servidor comercial a voz neural (CC BY-NC 4.0) fica desligada: só vozes locais. */
  const allowed = $derived(neuralOk());
  const neural = $derived(engineNow() === 'neural');
  const needModel = $derived(neural && (model.state === 'missing' || model.state === 'downloading' || model.state === 'error' || model.state === 'unknown'));
  const pct = $derived(model.total ? Math.round((model.loaded / model.total) * 100) : 0);
  const source = $derived(modelSource());
  const ptVoices = $derived(model.voices.filter((v) => v.lang === 'pt'));
  const enVoices = $derived(model.voices.filter((v) => v.lang === 'en'));
  let picker = $state<HTMLInputElement>();
  const voiceLabel = (v: { name: string; locale: string; gender: string }) =>
    `${v.name}${v.locale && v.locale !== 'pt-br' ? ` (${v.locale.toUpperCase().replace('EN-', '')})` : ''}${v.gender ? ` · ${/^f/i.test(v.gender) ? 'feminina' : 'masculina'}` : ''}`;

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
    void start({ owner, doc, at: at(), adjust });
  }
  function change(restart = false) {
    settingsChanged();
    if (restart && playing && narr.cur && doc) void start({ owner, doc, at: { page: narr.cur.page, index: narr.cur.index }, adjust });
  }
  /** Desligar "Só vozes locais" pede confirmação: as vozes online enviam o texto. */
  async function toggleLocal(ev: Event) {
    const box = ev.currentTarget as HTMLInputElement;
    if (box.checked) {
      voiceCfg.onlyLocal = true;
      return change(true);
    }
    box.checked = true;
    const r = await ask('Vozes online', ONLINE_VOICE_WARNING, [['ok', 'Liberar vozes online', 'pri'], ['', 'Manter só as locais']]);
    if (r !== 'ok') return;
    voiceCfg.onlyLocal = false;
    change(true);
  }
  function useSystem() {
    voiceCfg.engine = 'system';
    change();
  }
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
      {:else if playing && narr.cur}<span class="muted">p. {narr.cur.page} ·</span> {narr.cur.text}{#if narr.waiting && !narr.paused}<span class="muted"> (gerando…)</span>{/if}
      {:else}<span class="muted">Começa {hint}.</span>{/if}
    </span>
    <button class="btn" type="button" aria-expanded={cfgOpen} onclick={() => (cfgOpen = !cfgOpen)}>Voz…</button>
    <button class="btn ic" type="button" aria-label="Fechar a leitura em voz alta" onclick={() => { if (mine) stop(); onclose(); }}>✕</button>
  </div>

  {#if needModel}
    <div class="box">
      {#if model.state === 'downloading'}
        <div class="row">
          <progress max="100" value={pct} aria-label="Guardando a voz"></progress>
          <span class="muted">{pct}% de ~{MODEL_MB} MB</span>
          <button class="btn" type="button" onclick={cancelDownload}>Cancelar</button>
        </div>
      {:else}
        <p>A voz neural (Phonon 40M, em português e inglês) roda neste dispositivo, sem enviar o texto para fora. Ela precisa dos arquivos do modelo uma vez: cerca de {MODEL_MB} MB{source ? `, ${source.label}` : ''}.</p>
        {#if !source}<p class="muted small">Sem servidor com a voz: baixe a pasta com <code>scripts/baixar-voz.sh</code> (veja "Como compilar") e importe a pasta <code>phonon</code>.</p>{/if}
        {#if model.error}<p class="err" role="alert">{model.error}</p>{/if}
        <div class="row">
          {#if source}<button class="btn pri" type="button" onclick={downloadModel}>Baixar a voz</button>{/if}
          <button class="btn" class:pri={!source} type="button" onclick={() => (isDesktop() ? importModelDesktop() : picker?.click())}>Importar do disco…</button>
          {#if hasSystemVoice()}<button class="btn" type="button" onclick={useSystem}>Usar a voz do sistema</button>{/if}
          <input type="file" hidden webkitdirectory multiple bind:this={picker} aria-label="Pasta da voz" onchange={(e) => { const f = e.currentTarget.files; if (f?.length) void importModel(f); e.currentTarget.value = ''; }} />
        </div>
        <p class="muted small">{PHONON_NOTICE} <a href={PHONON_ATTRIBUTION.licenseUrl} target="_blank" rel="noopener noreferrer">Licença</a> · <a href={PHONON_ATTRIBUTION.modelUrl} target="_blank" rel="noopener noreferrer">modelo</a></p>
      {/if}
    </div>
  {:else if neural && model.state === 'error'}
    <p class="err box" role="alert">{model.error}</p>
  {/if}

  {#if cfgOpen}
    <div class="box cfg">
      <fieldset>
        <legend>Motor</legend>
        {#if allowed}
          <label><input type="radio" name="vb-eng-{owner}" value="neural" bind:group={voiceCfg.engine} onchange={() => change()} /> Voz neural (neste dispositivo)</label>
          <label class:off={!hasSystemVoice()}><input type="radio" name="vb-eng-{owner}" value="system" disabled={!hasSystemVoice()} bind:group={voiceCfg.engine} onchange={() => change()} /> Voz do sistema{hasSystemVoice() ? '' : ' (indisponível aqui)'}</label>
        {:else}
          <p class="muted small" role="note">{COMMERCIAL_NOTICE}</p>
        {/if}
      </fieldset>
      {#if neural}
        <label>Voz em português
          <select class="btn" bind:value={voiceCfg.voicePt} onchange={() => change(true)}>
            <option value="">{defaultVoice('pt')?.name ?? 'Padrão do modelo'}</option>
            {#each ptVoices as v (v.id)}<option value={v.id}>{voiceLabel(v)}</option>{/each}
          </select>
        </label>
        <label>Voz em inglês
          <select class="btn" bind:value={voiceCfg.voiceEn} onchange={() => change(true)}>
            <option value="">{defaultVoice('en')?.name ?? 'Padrão do modelo'}</option>
            {#each enVoices as v (v.id)}<option value={v.id}>{voiceLabel(v)}</option>{/each}
          </select>
        </label>
      {:else}
        <label>Voz em português
          <select class="btn" bind:value={voiceCfg.sysPt} onchange={() => change(true)}>
            <option value="">Padrão do sistema</option>
            {#each sysList.pt as v (v.voiceURI)}<option value={v.voiceURI}>{voiceOptionLabel(v)}</option>{/each}
          </select>
        </label>
        <label>Voz em inglês
          <select class="btn" bind:value={voiceCfg.sysEn} onchange={() => change(true)}>
            <option value="">Padrão do sistema</option>
            {#each sysList.en as v (v.voiceURI)}<option value={v.voiceURI}>{voiceOptionLabel(v)}</option>{/each}
          </select>
        </label>
        <label class="chk" title="As vozes online enviam o texto lido ao fornecedor da voz (Google ou Microsoft)"><input type="checkbox" checked={onlyLocalNow()} disabled={!allowed} onchange={toggleLocal} /> Só vozes locais (o texto não sai do dispositivo)</label>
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
      <label class="chk" title="O que se repete no alto e no pé das páginas, e os números de página. Itens pulados aparecem esmaecidos no PDF; um clique devolve à leitura."><input type="checkbox" bind:checked={voiceCfg.skipHead} onchange={() => change(true)} /> Pular cabeçalho, rodapé e número de página</label>
      <label class="chk" title="Notas no pé da página e chamadas de nota no texto"><input type="checkbox" bind:checked={voiceCfg.skipNotes} onchange={() => change(true)} /> Pular notas de rodapé</label>
      {#if neural && (model.state === 'stored' || model.state === 'ready')}
        <p class="muted small">
          Voz neural guardada neste dispositivo (~{MODEL_MB} MB){model.provider ? ` · rodando em ${model.provider}` : ''}.
          <button class="linkbtn" type="button" onclick={removeModel}>Remover do dispositivo</button>
        </p>
      {/if}
      {#if neural}
        <p class="muted small">{PHONON_NOTICE} <a href={PHONON_ATTRIBUTION.licenseUrl} target="_blank" rel="noopener noreferrer">Licença</a></p>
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
  .cfg { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); align-items: center; gap: 8px 14px; }
  .cfg label { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
  .cfg label select { flex: 1; min-width: 0; }
  .cfg fieldset { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 2px; grid-column: 1 / -1; }
  .cfg legend { font-weight: 600; padding: 0; margin-bottom: 2px; }
  .cfg .small { grid-column: 1 / -1; }
  .off { opacity: 0.55; }
  .small { font-size: 12px; }
  .err { color: var(--warn); }
  progress { flex: 1; min-width: 120px; }
  input[type='range'] { flex: 1; min-width: 80px; }
</style>
